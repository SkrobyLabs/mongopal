import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, ReactNode } from 'react'
import { EventsOn } from '../../events'
import { fileName, overallPercent, percent, progressItems, transferError, type TransferProgressData, type ImportReport } from '../transfers/transferUtils'
import { useNotification } from '../NotificationContext'

// Type definitions for CSV export options
export interface CSVExportOptions {
  delimiter?: string
  includeHeaders?: boolean
  flattenArrays?: boolean
  filter?: string
  filePath?: string
}

// Type definitions for JSON export options
export interface JSONExportOptions {
  filter?: string
  filePath?: string
  pretty?: boolean
  array?: boolean
}

// Export phase types
export type ExportPhase = 'queued' | 'starting' | 'downloading' | 'exporting' | 'writing' | 'finalizing' | 'complete' | 'error'

// Export type
export type ExportType = 'csv' | 'json' | 'zip' | 'bson'

// Transfer direction discriminator
export type TransferDirection = 'export' | 'import'

// Import phase types
export type ImportPhase = 'starting' | 'importing' | 'complete' | 'error' | 'cancelled'
export type ImportOutcome = 'success' | 'partial' | 'failed' | 'cancelled'

// Base export entry interface
export interface ExportEntry {
  id: string
  direction: 'export'
  type: ExportType
  connectionId: string
  database: string
  phase: ExportPhase
  current: number
  total: number
  progress: number
  startedAt: number
  label: string
  paused: boolean
  supportsPause: boolean
  backendExportId?: string
  warnings?: string[]
  detail?: TransferProgressData
  filePath?: string
  totalDocs?: number
  modalOpener?: () => void
}

// CSV-specific export entry
export interface CSVExportEntry extends ExportEntry {
  type: 'csv'
  collection: string
  options?: CSVExportOptions
}

// JSON-specific export entry
export interface JSONExportEntry extends ExportEntry {
  type: 'json'
  collection: string
  options?: JSONExportOptions
}

// ZIP-specific export entry
export interface ZipExportEntry extends ExportEntry {
  type: 'zip' | 'bson'
  collections: string[] | null
  itemIndex: number
  itemTotal: number
  currentItem: string | null
}

// Union type for all export entries
export type ExportEntryUnion = CSVExportEntry | JSONExportEntry | ZipExportEntry

// Import entry
export interface ImportEntry {
  id: string
  direction: 'import'
  connectionId: string
  database: string
  collections: string[] | null // null = database-level import
  phase: ImportPhase
  progress: number
  startedAt: number
  label: string
  paused: boolean
  modalOpener?: () => void
  currentItem: string | null
  itemIndex: number
  itemTotal: number
  processedDocs: number
  totalDocs: number
  outcome?: ImportOutcome
  supportsPause?: boolean
}

// Any active transfer (export or import)
export type TransferEntry = ExportEntryUnion | ImportEntry

// Completed transfer entry
export interface CompletedExport {
  id: string
  direction: TransferDirection
  type: ExportType | 'import'
  database: string
  collection: string
  label: string
  filePath: string | undefined
  completedAt: number
  warnings?: string[]
  error?: string
  report?: ImportReport
  outcome?: ImportOutcome
  processedDocs?: number
  totalDocs?: number
  modalOpener?: () => void
}

interface ExportEvent extends TransferProgressData {
  phase?: ExportPhase
  error?: string
  message?: string
}

// Context value interface
export interface ExportQueueContextValue {
  exports: ExportEntryUnion[]
  imports: ImportEntry[]
  allTransfers: TransferEntry[]
  completedExports: CompletedExport[]
  queuedCount: number
  activeCount: number
  queueCSVExport: (connectionId: string, database: string, collection: string, options?: CSVExportOptions) => void
  queueJSONExport: (connectionId: string, database: string, collection: string, options?: JSONExportOptions) => void
  trackZipExport: (connectionId: string, database: string, collections: string[] | null, label?: string, modalOpener?: () => void, supportsPause?: boolean, filePath?: string) => string
  updateTrackedExport: (exportId: string, updates: Partial<ExportEntryUnion>) => void
  completeTrackedExport: (exportId: string, filePath?: string, outcome?: ImportOutcome, error?: string) => void
  removeTrackedExport: (exportId: string) => void
  trackImport: (connectionId: string, database: string, collections: string[] | null, label: string, modalOpener?: () => void, supportsPause?: boolean) => string
  updateTrackedImport: (importId: string, updates: Partial<ImportEntry>) => void
  completeTrackedImport: (importId: string, outcome?: ImportOutcome, report?: ImportReport) => void
  removeTrackedImport: (importId: string) => void
  getLeadingExport: () => ExportEntryUnion | null
  cancelExport: (exportId: string) => void
  cancelAllExports: () => void
  clearHistory: () => void
}

// Provider props interface
interface ExportQueueProviderProps {
  children: ReactNode
}

// Go bindings type
interface GoApp {
  ExportCollectionAsCSV?: (
    connectionId: string,
    database: string,
    collection: string,
    query: string,
    options: CSVExportOptions
  ) => Promise<void>
  ExportCollectionAsJSON?: (
    connectionId: string,
    database: string,
    collection: string,
    defaultFilename: string,
    options: JSONExportOptions
  ) => Promise<void>
  CancelExport?: () => void
  CancelImport?: () => void
  PauseExport?: () => void
  ResumeExport?: () => void
  PauseImport?: () => void
  ResumeImport?: () => void
}

// Access go at call time, not module load time (bindings may not be ready yet)
const getGo = (): GoApp | undefined => (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App

const ExportQueueContext = createContext<ExportQueueContextValue | undefined>(undefined)

const MAX_CONCURRENT_PER_CONNECTION = 3

// A progress event, the command promise, and a terminal event can all arrive
// before React renders. Keep the latest immutable list for those callbacks.
// Never launch a native operation or update another component in a state updater.
function useTransfers<T extends { id: string }>() {
  const [entries, setEntries] = useState<T[]>([])
  const live = useRef(entries)
  const set = useCallback((next: T[]) => {
    live.current = next
    setEntries(next)
  }, [])
  const update = useCallback((id: string, changes: Partial<T>) => {
    set(live.current.map(entry => entry.id === id ? { ...entry, ...changes } : entry))
  }, [set])
  const remove = useCallback((id: string) => {
    set(live.current.filter(entry => entry.id !== id))
  }, [set])
  return { entries, live, set, update, remove }
}

function isActive(entry: ExportEntryUnion): boolean {
  return entry.phase !== 'queued' && entry.phase !== 'complete' && entry.phase !== 'error'
}

function destinationKey({ filePath, type }: ExportEntryUnion): string | undefined {
  if (!filePath) return
  // BSON callers already resolve the final archive or folder. Other formats
  // have their extension appended by Go if the picker omitted it.
  const suffix = '.' + type
  const path = type === 'bson' || filePath.toLowerCase().endsWith(suffix) ? filePath : filePath + suffix
  if (/^win/i.test(navigator.platform)) return path.replace(/\\/g, '/').toLowerCase()
  if (/^mac/i.test(navigator.platform)) return path.normalize().toLowerCase()
  return path
}

function matchExport(entries: ExportEntryUnion[], data: ExportEvent): ExportEntryUnion | undefined {
  const id = data.exportId
  if (id) {
    const known = entries.find(entry => entry.backendExportId === id)
    if (known) return known
  }
  const active = entries.filter(entry => isActive(entry) && (!id || !entry.backendExportId))
  // The native ID is first announced by an event. Separate file exports
  // from archive exports even if both are reading the same collection.
  const format = id?.split('-', 1)[0]
  if (format === 'csv' || format === 'json' || (!id && data.database && data.collection)) {
    const match = active.find(entry =>
      (entry.type === 'csv' || entry.type === 'json') &&
      (!format || format === entry.type) &&
      entry.database === data.database && entry.collection === data.collection
    )
    if (match || format) return match
  }
  return active.find(entry => {
    if (format === 'db' || format === 'bson') {
      if (entry.type !== (format === 'db' ? 'zip' : 'bson')) return false
      // Native archive IDs include the connection ID and a nanosecond timestamp.
      return !id || !/-\d{15,}$/.test(id) || id.slice(format.length + 1, id.lastIndexOf('-')) === entry.connectionId
    }
    if (format === 'coll') return entry.type === 'zip'
    return entry.type === 'zip' || entry.type === 'bson'
  })
}

const generateId = (direction: TransferDirection) =>
  direction + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11)

export function ExportQueueProvider({ children }: ExportQueueProviderProps): React.JSX.Element {
  const { notify } = useNotification()
  const { entries: exports, live: exportList, set: setExports, update: updateTrackedExport, remove: removeTrackedExport } = useTransfers<ExportEntryUnion>()
  const { entries: imports, live: importList, set: setImports, update: updateTrackedImport, remove: removeTrackedImport } = useTransfers<ImportEntry>()
  const [completedExports, setCompletedExports] = useState<CompletedExport[]>([])
  const addHistory = useCallback((entry: CompletedExport) => {
    setCompletedExports(history => [entry, ...history].slice(0, 20))
  }, [])

  const addExport = useCallback((entry: ExportEntryUnion) => {
    const destination = destinationKey(entry)
    if (destination && exportList.current.some(other => destinationKey(other) === destination)) {
      throw new Error('Another export is already using this destination. Choose a different name or wait for it to finish.')
    }
    setExports([...exportList.current, entry])
  }, [exportList, setExports])

  const queueCSVExport = useCallback((connectionId: string, database: string, collection: string, options?: CSVExportOptions) => {
    addExport({
      id: generateId('export'), direction: 'export', type: 'csv', connectionId, database, collection, options,
      phase: 'queued', current: 0, total: 0, progress: 0, startedAt: Date.now(),
      label: collection, filePath: options?.filePath, paused: false, supportsPause: true,
    })
  }, [addExport])

  const queueJSONExport = useCallback((connectionId: string, database: string, collection: string, options?: JSONExportOptions) => {
    addExport({
      id: generateId('export'), direction: 'export', type: 'json', connectionId, database, collection, options,
      phase: 'queued', current: 0, total: 0, progress: 0, startedAt: Date.now(),
      label: collection, filePath: options?.filePath, paused: false, supportsPause: true,
    })
  }, [addExport])

  const trackZipExport = useCallback((
    connectionId: string, database: string, collections: string[] | null, label?: string,
    modalOpener?: () => void, supportsPause = true, filePath?: string,
  ): string => {
    const id = generateId('export')
    addExport({
      id, direction: 'export', type: supportsPause ? 'zip' : 'bson', connectionId, database, collections,
      phase: 'starting', current: 0, total: 0, progress: 0, startedAt: Date.now(), label: label || database,
      paused: false, supportsPause, modalOpener, filePath, itemIndex: 0, itemTotal: collections?.length || 0, currentItem: null,
    })
    return id
  }, [addExport])

  const completeTrackedExport = useCallback((
    id: string, path?: string, outcome: ImportOutcome = 'success', error?: string,
  ) => {
    const entry = exportList.current.find(item => item.id === id)
    if (!entry) return
    removeTrackedExport(id)
    const filePath = path || entry.filePath
    const name = filePath ? fileName(filePath) : entry.label
    if (outcome === 'success' && entry.warnings?.length) outcome = 'partial'
    addHistory({
      id, direction: 'export', type: entry.type, database: entry.database,
      collection: 'collection' in entry ? entry.collection : entry.collections?.join(', ') || '',
      label: entry.label, filePath, completedAt: Date.now(), outcome, error, warnings: entry.warnings,
      processedDocs: entry.detail?.processedDocs, totalDocs: entry.totalDocs,
    })
    if (outcome === 'cancelled') notify.info('Export cancelled: ' + name)
    else if (outcome === 'failed') notify.error('Export failed: ' + name)
    else if (outcome === 'partial') notify.warning('Exported with warnings: ' + name)
    else notify.success('Exported ' + name)
  }, [addHistory, exportList, notify, removeTrackedExport])

  const trackImport = useCallback((
    connectionId: string, database: string, collections: string[] | null, label: string,
    modalOpener?: () => void, supportsPause = true,
  ): string => {
    const id = generateId('import')
    setImports([...importList.current, {
      id, direction: 'import', connectionId, database, collections, label, modalOpener, supportsPause,
      phase: 'starting', progress: 0, startedAt: Date.now(), paused: false, currentItem: null,
      itemIndex: 0, itemTotal: collections?.length || 0, processedDocs: 0, totalDocs: 0,
    }])
    return id
  }, [importList, setImports])

  const completeTrackedImport = useCallback((id: string, outcome: ImportOutcome = 'success', report?: ImportReport) => {
    const entry = importList.current.find(item => item.id === id)
    if (!entry) return
    removeTrackedImport(id)
    const result = report?.result
    const processed = result && (result.documentsInserted || 0) + (result.documentsSkipped || 0) +
      (result.documentsFailed || 0) + (result.documentsParseError || 0)
    addHistory({
      id, direction: 'import', type: 'import', database: entry.database,
      collection: entry.collections?.join(', ') || entry.database, label: entry.label, filePath: undefined,
      completedAt: Date.now(), outcome, processedDocs: processed ?? entry.processedDocs, totalDocs: entry.totalDocs,
      modalOpener: entry.modalOpener, report,
    })
  }, [addHistory, importList, removeTrackedImport])

  // Queue processing always reads the latest entries, including work submitted
  // during the short delay. A native call starts exactly once per queued entry.
  const runFile = useCallback(async (entry: CSVExportEntry | JSONExportEntry) => {
    const go = getGo()
    try {
      if (entry.type === 'csv') {
        if (!go?.ExportCollectionAsCSV) throw new Error('CSV export is unavailable')
        await go.ExportCollectionAsCSV(entry.connectionId, entry.database, entry.collection, '', {
          delimiter: ',', includeHeaders: true, flattenArrays: true, filter: '', ...entry.options,
        })
      } else {
        if (!go?.ExportCollectionAsJSON) throw new Error('JSON export is unavailable')
        await go.ExportCollectionAsJSON(entry.connectionId, entry.database, entry.collection, '', {
          pretty: false, array: false, filter: '', ...entry.options,
        })
      }
    } catch (err) {
      const message = transferError(err)
      completeTrackedExport(entry.id, undefined, /cancel/i.test(message) ? 'cancelled' : 'failed', message)
    }
  }, [completeTrackedExport])

  const queuedCount = exports.filter(entry => entry.phase === 'queued').length
  const activeCount = exports.filter(isActive).length + imports.length
  const awaitingId = exports.filter(entry => isActive(entry) && !entry.backendExportId).length
  const paused = exports.some(entry => entry.paused)
  useEffect(() => {
    if (!queuedCount || paused) return
    const timer = setTimeout(() => {
      for (const entry of exportList.current) {
        if (entry.phase !== 'queued' || !('collection' in entry)) continue
        const active = exportList.current.filter(isActive)
        if (active.filter(other => other.connectionId === entry.connectionId).length >= MAX_CONCURRENT_PER_CONNECTION) continue
        // Native CSV/JSON start events have no connection ID. Serialize equal
        // namespaces of the same format until their native IDs are unambiguous.
        if (active.some(other => other.type === entry.type && 'collection' in other &&
          other.database === entry.database && other.collection === entry.collection && !other.backendExportId)) continue
        updateTrackedExport(entry.id, { phase: 'starting', startedAt: Date.now() })
        void runFile(entry)
      }
    }, 50)
    return () => clearTimeout(timer)
  }, [activeCount, awaitingId, exportList, paused, queuedCount, runFile, updateTrackedExport])

  useEffect(() => {
    const progress = EventsOn('export:progress', (data: ExportEvent) => {
      const entry = matchExport(exportList.current, data)
      if (!entry) return
      const file = 'collection' in entry
      // Native CSV and JSON report current/total in hundredths of a percent,
      // and processedDocs is the only document count.
      const progress = file ? percent(data.current ?? 0, data.total ?? 0) : overallPercent(data)
      const current = data.processedDocs ?? (file ? 0 : data.current ?? 0)
      const items = progressItems(data)
      updateTrackedExport(entry.id, {
        backendExportId: data.exportId || entry.backendExportId,
        phase: data.phase || 'downloading',
        current: Math.max(current, entry.current),
        total: data.total ?? entry.total,
        totalDocs: data.totalDocs || entry.totalDocs,
        progress: Math.max(progress, entry.progress),
        detail: data,
        ...(!file && {
          currentItem: [data.database, data.collection].filter(Boolean).join('.') || null,
          itemIndex: items.index || entry.itemIndex,
          itemTotal: items.total || entry.itemTotal,
        }),
      })
    })
    const warning = EventsOn('export:warning', (data: ExportEvent) => {
      // ZIP warnings have a namespace but no native export ID.
      const entry = data.exportId
        ? matchExport(exportList.current, data)
        : exportList.current.find(item => item.type === 'zip' && isActive(item))
      const message = transferError(data.error || data.message || 'Export warning')
      if (!entry) {
        notify.warning(message)
        return
      }
      const target = [data.database, data.collection].filter(Boolean).join('.')
      updateTrackedExport(entry.id, {
        warnings: [...(entry.warnings || []), target ? target + ' · ' + message : message],
      })
    })
    const complete = EventsOn('export:complete', (data: ExportEvent) => {
      const entry = matchExport(exportList.current, data)
      if (entry) completeTrackedExport(entry.id, data.filePath)
    })
    const cancelled = EventsOn('export:cancelled', (data: ExportEvent | null) => {
      // nil is sent when a different native save picker was dismissed.
      if (!data) return
      const entry = matchExport(exportList.current, data)
      if (entry) completeTrackedExport(entry.id, undefined, 'cancelled')
    })
    const updateExports = (paused: boolean) => {
      setExports(exportList.current.map(entry => isActive(entry) && entry.supportsPause ? { ...entry, paused } : entry))
    }
    const updateImports = (paused: boolean) => {
      setImports(importList.current.map(entry => entry.supportsPause ? { ...entry, paused } : entry))
    }
    const subscriptions = [
      progress, warning, complete, cancelled,
      EventsOn('export:paused', () => updateExports(true)),
      EventsOn('export:resumed', () => updateExports(false)),
      EventsOn('import:paused', () => updateImports(true)),
      EventsOn('import:resumed', () => updateImports(false)),
    ]
    return () => subscriptions.forEach(unsubscribe => unsubscribe?.())
  }, [completeTrackedExport, exportList, importList, notify, setExports, setImports, updateTrackedExport])

  // Beforeunload protection for active imports (imports are destructive)
  useEffect(() => {
    const hasActiveImport = imports.some(e => e.phase === 'importing' || e.phase === 'starting')
    if (!hasActiveImport) return

    const handleBeforeUnload = (e: BeforeUnloadEvent): string | undefined => {
      e.preventDefault()
      e.returnValue = 'An import is in progress. Closing now may leave your data in an inconsistent state.'
      return e.returnValue
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [imports])

  // Get the export closest to finishing
  const getLeadingExport = useCallback((): ExportEntryUnion | null => {
    let leading: ExportEntryUnion | null = null
    let highestProgress = -1

    for (const entry of exports) {
      if (entry.phase !== 'queued' && entry.progress > highestProgress) {
        highestProgress = entry.progress
        leading = entry
      }
    }

    return leading
  }, [exports])

  const cancelExport = useCallback((id: string) => {
    const entry = exportList.current.find(item => item.id === id)
    if (!entry) return
    if (entry.phase === 'queued') {
      completeTrackedExport(id, undefined, 'cancelled')
    } else {
      // Native CancelExport targets every running export. The UI confirms that scope.
      getGo()?.CancelExport?.()
    }
  }, [completeTrackedExport, exportList])

  const cancelAllExports = useCallback(() => {
    const current = exportList.current
    for (const entry of current) {
      if (entry.phase === 'queued') completeTrackedExport(entry.id, undefined, 'cancelled')
    }
    if (current.some(isActive)) getGo()?.CancelExport?.()
  }, [completeTrackedExport, exportList])

  const clearHistory = useCallback(() => setCompletedExports([]), [])

  // Unified transfers list sorted by startedAt
  const allTransfers: TransferEntry[] = useMemo(
    () => [...exports, ...imports].sort((a, b) => a.startedAt - b.startedAt),
    [exports, imports]
  )

  const value: ExportQueueContextValue = useMemo(() => ({
    exports,
    imports,
    allTransfers,
    completedExports,
    queuedCount,
    activeCount,
    queueCSVExport,
    queueJSONExport,
    trackZipExport,
    updateTrackedExport,
    completeTrackedExport,
    removeTrackedExport,
    trackImport,
    updateTrackedImport,
    completeTrackedImport,
    removeTrackedImport,
    getLeadingExport,
    cancelExport,
    cancelAllExports,
    clearHistory,
  }), [
    exports, imports, allTransfers, completedExports, queuedCount, activeCount,
    queueCSVExport, queueJSONExport, trackZipExport, updateTrackedExport,
    completeTrackedExport, removeTrackedExport, trackImport, updateTrackedImport,
    completeTrackedImport, removeTrackedImport, getLeadingExport,
    cancelExport, cancelAllExports, clearHistory,
  ])

  return (
    <ExportQueueContext.Provider value={value}>
      {children}
    </ExportQueueContext.Provider>
  )
}

export function useExportQueue(): ExportQueueContextValue {
  const context = useContext(ExportQueueContext)
  if (context === undefined) {
    throw new Error('useExportQueue must be used within ExportQueueProvider')
  }
  return context
}

export default ExportQueueContext
