import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Database, FileArchive, Server, Upload } from 'lucide-react'
import type { MongodumpOptions } from '../types/wails'
import { DestinationPicker, TransferDialog, TransferLoading, TransferMessage } from './transfers/TransferDialog'
import { CollectionRow, DatabaseRow, SelectActions } from './transfers/TransferSelection'
import { ProgressActions, TransferProgress } from './transfers/TransferProgress'
import { CancelExportDialog } from './transfers/CancelExportDialog'
import { useArchiveExport } from './transfers/useArchiveExport'
import { dumpDestination, formatBytes, transferError } from './transfers/transferUtils'

interface DatabaseInfo {
  name: string
  sizeOnDisk: number
}

interface CollectionInfo extends DatabaseInfo {
  count: number
}

interface GoApp {
  GetDatabasesForExport: (connectionId: string) => Promise<DatabaseInfo[]>
  GetCollectionsForExport: (connectionId: string, databaseName: string) => Promise<CollectionInfo[]>
  ExportDatabases: (connectionId: string, databases: string[], savePath: string) => Promise<void>
  ExportSelectiveDatabases: (connectionId: string, dbCollections: Record<string, string[]>, savePath: string) => Promise<void>
  ExportWithMongodump: (connectionId: string, options: MongodumpOptions) => Promise<void>
  GetZipSavePath: (defaultFilename: string) => Promise<string | null>
  GetBSONSavePath: (defaultFilename: string) => Promise<string | null>
  CheckToolAvailability?: () => Promise<{ mongodump: boolean, mongodumpVersion?: string }>
}

const getGo = (): GoApp => {
  const go = (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App
  if (!go) throw new Error('Export unavailable')
  return go
}

interface DatabaseNode extends DatabaseInfo {
  collections?: CollectionInfo[]
  expanded?: boolean
  loading?: boolean
  error?: string
}

export interface UnifiedExportModalProps {
  connectionId: string
  connectionName: string
  databaseName?: string
  collectionName?: string
  open?: boolean
  onClose: () => void
  onHide?: () => void
  onShow?: () => void
}

const systemDatabases = new Set(['admin', 'local', 'config'])

// null selects the entire database before its collections have been loaded.
// Unlike a magic string it can't collide with a real MongoDB collection.
type Selection = Map<string, Set<string> | null>

function fullSelection(databases: DatabaseNode[]): Selection {
  const selection: Selection = new Map()
  for (const db of databases) {
    if (db.collections?.length === 0) continue
    selection.set(db.name, db.collections ? new Set(db.collections.map(coll => coll.name)) : null)
  }
  return selection
}

function documentCount(count: number) {
  if (!Number.isFinite(count) || count < 0) return 'Unknown count'
  const label = count >= 1e6 ? (count / 1e6).toFixed(1) + 'M' : count >= 1e3 ? (count / 1e3).toFixed(1) + 'K' : count
  return <span title={count.toLocaleString() + ' documents'}>{label} docs</span>
}

export default function UnifiedExportModal({
  connectionId, connectionName, databaseName, collectionName, open = true, onClose, onHide, onShow,
}: UnifiedExportModalProps): React.ReactElement | null {
  const [databases, setDatabases] = useState<DatabaseNode[]>([])
  const [selection, setSelection] = useState<Selection>(new Map())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [format, setFormat] = useState<'zip' | 'bson'>('zip')
  const [tool, setTool] = useState<{ mongodump: boolean, mongodumpVersion?: string }>()
  const [outputPath, setOutputPath] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const lastClicked = useRef<number>()
  const preparation = useRef(0)
  const job = useArchiveExport(open && !preparing, onClose)
  const { entry } = job
  const source = databaseName ? connectionName + ' / ' + databaseName : connectionName
  const selectedNames = databaseName ? [...(selection.get(databaseName) || [])] : [...selection.keys()]
  const selectedCount = selectedNames.length
  const multiBson = !databaseName && format === 'bson' && selectedCount > 1
  const destination = format === 'bson' ? dumpDestination(outputPath, multiBson) : outputPath

  useEffect(() => {
    let active = true
    const cancelPendingPreparation = () => { preparation.current++ }
    const load = async () => {
      try {
        if (databaseName) {
          const collections = await getGo().GetCollectionsForExport(connectionId, databaseName) || []
          if (!active) return
          const nodes = [{ name: databaseName, sizeOnDisk: 0, collections }]
          setDatabases(nodes)
          if (collectionName) {
            if (collections.some(coll => coll.name === collectionName)) {
              setSelection(new Map([[databaseName, new Set([collectionName])]]))
            } else {
              setLoadError('Collection unavailable: ' + collectionName)
            }
          } else setSelection(fullSelection(nodes))
        } else {
          const nodes = await getGo().GetDatabasesForExport(connectionId) || []
          if (!active) return
          setDatabases(nodes)
          setSelection(fullSelection(nodes.filter(db => !systemDatabases.has(db.name))))
        }
      } catch (err) {
        if (active) setLoadError(transferError(err))
      } finally {
        if (active) setLoading(false)
      }
    }
    const checkTools = async () => {
      try {
        const result = await getGo().CheckToolAvailability?.()
        if (!active) return
        setTool(result || { mongodump: false })
        if (result?.mongodump) setFormat('bson')
      } catch {
        if (active) setTool({ mongodump: false })
      }
    }
    void load()
    void checkTools()
    return () => {
      active = false
      cancelPendingPreparation()
    }
  }, [connectionId, databaseName, collectionName])

  const updateDatabase = (name: string, updates: Partial<DatabaseNode>) => {
    setDatabases(current => current.map(db => db.name === name ? { ...db, ...updates } : db))
  }

  const expand = async (db: DatabaseNode) => {
    if (db.expanded || db.loading || db.collections) {
      updateDatabase(db.name, { expanded: !db.expanded })
      return
    }
    updateDatabase(db.name, { expanded: true, loading: true, error: '' })
    try {
      const collections = await getGo().GetCollectionsForExport(connectionId, db.name) || []
      updateDatabase(db.name, { collections, loading: false })
      setSelection(current => {
        if (current.get(db.name) !== null) return current
        const next = new Map(current)
        if (collections.length) next.set(db.name, new Set(collections.map(coll => coll.name)))
        else next.delete(db.name)
        return next
      })
    } catch (err) {
      updateDatabase(db.name, { error: transferError(err), loading: false })
    }
  }

  const toggleDatabase = (db: DatabaseNode) => {
    const next = new Map(selection)
    if (next.has(db.name)) next.delete(db.name)
    else {
      next.set(db.name, db.collections ? new Set(db.collections.map(coll => coll.name)) : null)
      if (!db.collections && !db.expanded) void expand(db)
    }
    setSelection(next)
  }

  const toggleCollection = (db: DatabaseNode, index: number, event: ChangeEvent<HTMLInputElement>) => {
    if (!db.collections) return
    const range = databaseName && (event.nativeEvent as MouseEvent).shiftKey && lastClicked.current != null
    const from = range ? lastClicked.current! : index
    const selected = new Set(selection.get(db.name))
    for (const coll of db.collections.slice(Math.min(index, from), Math.max(index, from) + 1)) {
      if (event.target.checked) selected.add(coll.name)
      else selected.delete(coll.name)
    }
    const next = new Map(selection)
    if (selected.size) next.set(db.name, selected)
    else next.delete(db.name)
    setSelection(next)
    lastClicked.current = index
  }

  const browse = async () => {
    setBrowsing(true)
    job.setError('')
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const base = (databaseName || connectionName) + '_' + selectedCount + (databaseName ? 'coll_' : 'db_') + timestamp
      const path = format === 'bson'
        ? await getGo().GetBSONSavePath(base + '.archive')
        : await getGo().GetZipSavePath(base + '.zip')
      if (path) setOutputPath(path)
    } catch (err) {
      job.setError(transferError(err))
    } finally {
      setBrowsing(false)
    }
  }

  const start = async () => {
    if (!selectedCount || !outputPath || browsing || preparing) return
    const token = ++preparation.current
    const selected = databases.filter(db => selection.has(db.name))
    const full = selected.every(db => (selection.get(db.name)?.size ?? 0) === (db.collections?.length ?? 0))
    const unit = databaseName ? 'collection' : 'database'
    const label = (databaseName || connectionName) + ' (' + selectedCount + ' ' + unit +
      (selectedCount === 1 ? '' : 's') + ', ' + (format === 'bson' ? 'mongodump' : 'ZIP') + ')'
    job.setError('')
    // Selective ZIP requires explicit names, including for untouched databases.
    // An empty list would silently export nothing from a collapsed database.
    const include: Record<string, string[]> = Object.create(null)
    if (format === 'zip' && (databaseName || !full)) {
      setPreparing(true)
      try {
        for (const db of selected) {
          const names = selection.get(db.name)
          include[db.name] = names ? [...names] :
            (await getGo().GetCollectionsForExport(connectionId, db.name) || []).map(coll => coll.name)
          if (token !== preparation.current) return
        }
      } catch (err) {
        job.setError(transferError(err))
        return
      } finally {
        if (token === preparation.current) setPreparing(false)
      }
    }

    void job.start({
      connectionId, database: databaseName || connectionName, items: selectedNames, label, path: destination, format, onShow,
      run: async () => {
        const go = getGo()
        if (format === 'zip') {
          // ExportCollections opens a separate native dialog. This binding writes
          // the same manifest to the destination the user has already chosen.
          if (databaseName || !full) await go.ExportSelectiveDatabases(connectionId, include, outputPath)
          else await go.ExportDatabases(connectionId, selectedNames, outputPath)
          return
        }
        const exclude = (db: DatabaseNode) => db.collections?.filter(coll => !selection.get(db.name)?.has(coll.name)).map(coll => coll.name) || []
        const options: MongodumpOptions = { outputPath }
        if (databaseName) {
          options.database = databaseName
          if (!full) options.excludeCollections = exclude(selected[0])
        } else if (full) {
          options.databases = selectedNames
        } else {
          options.databaseCollections = Object.fromEntries(selected.map(db => [db.name, exclude(db)]))
        }
        await go.ExportWithMongodump(connectionId, options)
      },
    })
  }

  if (!open) return null

  const renderCollections = (db: DatabaseNode) => db.collections?.map((coll, index) => (
    <CollectionRow
      key={coll.name}
      name={coll.name}
      checked={!!selection.get(db.name)?.has(coll.name)}
      onChange={event => toggleCollection(db, index, event)}
      metadata={<>{documentCount(coll.count)}{databaseName && <span className="min-w-14">{formatBytes(coll.sizeOnDisk)}</span>}</>}
    />
  ))

  const data = entry?.detail
  const currentIndex = databaseName
    ? data?.collectionIndex || (data?.collection ? selectedNames.indexOf(data.collection) + 1 : 0)
    : data?.databaseIndex
  const totalItems = databaseName ? data?.collectionTotal || selectedCount : data?.databaseTotal || selectedCount
  const status = data?.phase === 'finalizing' ? 'Finalizing archive…'
    : currentIndex ? (databaseName ? 'Collection ' : 'Database ') + currentIndex + ' of ' + totalItems
    : data && format === 'bson' ? 'Exporting with mongodump…'
    : 'Preparing export...'
  const cancelPreparation = () => { preparation.current++; setPreparing(false) }
  const hide = onHide ?? onClose
  const close = entry ? (entry.paused ? undefined : hide) : preparing ? cancelPreparation : onClose
  const selectFormat = (next: 'bson' | 'zip') => {
    if (next === format) return
    setFormat(next)
    setOutputPath('')
    job.setError('')
  }

  return (
    <>
      <TransferDialog
        title={entry ? 'Export progress' : databaseName ? 'Export Collections' : 'Export Databases'}
        icon={Upload}
        onClose={close}
        closeLabel={entry ? 'Hide export progress' : 'Close'}
        step={entry?.id}
        footer={entry ? (
          <ProgressActions
            direction="export"
            paused={entry.paused}
            onTogglePause={entry.supportsPause ? job.togglePause : undefined}
            pausingAll={job.pausingAll}
            onCancel={() => job.setConfirming(true)}
            onHide={hide}
          />
        ) : (
          <>
            <button className="btn btn-secondary" onClick={preparing ? cancelPreparation : onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={start} disabled={loading || !selectedCount || !outputPath || browsing || preparing}>
              <Upload size={15} />Export
            </button>
          </>
        )}
      >
        {entry ? (
          <TransferProgress
            direction="export"
            data={data}
            source={source}
            target={destination}
            startedAt={entry.startedAt}
            status={status}
            paused={entry.paused}
            overall={entry.progress}
            eta={job.eta}
            multi
          />
        ) : (
          <>
            <div className="transfer-target">
              {databaseName ? <Database size={15} /> : <Server size={15} />}
              <strong title={source} className="transfer-name">{source}</strong>
            </div>
            {loading || preparing ? (
              <TransferLoading>{preparing ? 'Checking selected collections…' : 'Loading…'}</TransferLoading>
            ) : (
              <>
                {loadError && <TransferMessage tone="danger">{loadError}</TransferMessage>}
                {tool?.mongodump && (
                  <div className="segmented" role="group" aria-label="Archive format">
                    <button aria-pressed={format === 'bson'} disabled={browsing} onClick={() => selectFormat('bson')}>BSON (mongodump)</button>
                    <button aria-pressed={format === 'zip'} disabled={browsing} onClick={() => selectFormat('zip')}>JSON (ZIP)</button>
                  </div>
                )}
                <SelectActions
                  count={selectedCount + ' selected'}
                  selectAll={() => setSelection(fullSelection(databases))}
                  deselectAll={() => setSelection(new Map())}
                />
                <div className="transfer-list" aria-label={databaseName ? 'Collections' : 'Databases'}>
                  {databaseName ? (
                    databases[0]?.collections?.length ? renderCollections(databases[0]) : (
                      <p className="transfer-caption p-4">No collections found in this database</p>
                    )
                  ) : databases.length ? databases.map(db => {
                    const names = selection.get(db.name)
                    const status = names === undefined ? 'unchecked'
                      : names && names.size !== db.collections?.length ? 'indeterminate' : 'checked'
                    return (
                      <DatabaseRow
                        key={db.name}
                        name={db.name}
                        expanded={!!db.expanded}
                        status={status}
                        disabled={db.collections?.length === 0}
                        onToggle={() => toggleDatabase(db)}
                        onExpand={() => expand(db)}
                        metadata={<>
                          {systemDatabases.has(db.name) && <span>System database</span>}
                          {db.collections && <span>{names?.size ?? 0} / {db.collections.length} collections</span>}
                          <span>{formatBytes(db.sizeOnDisk)}</span>
                        </>}
                      >
                        {db.loading ? <TransferLoading>Loading collections...</TransferLoading>
                          : db.error ? <TransferMessage tone="danger">{db.error}</TransferMessage>
                          : db.collections?.length ? renderCollections(db)
                          : <p className="transfer-caption p-2">No collections</p>}
                      </DatabaseRow>
                    )
                  }) : <p className="transfer-caption p-4">No databases available</p>}
                </div>
                <DestinationPicker
                  path={destination}
                  onBrowse={browse}
                  busy={browsing || !tool}
                  hint={<span className="transfer-inline">
                    <FileArchive size={14} />
                    {format === 'zip' ? 'ZIP archive' : 'mongodump ' + (tool?.mongodumpVersion || '')}
                  </span>}
                />
                {multiBson && (
                  <p className="transfer-caption">Choose a new folder name. Each database will be saved as a separate .archive file.</p>
                )}
                {!multiBson && destination !== outputPath && (
                  <TransferMessage tone="warning">The .archive extension will be added. A file at this destination will be replaced.</TransferMessage>
                )}
                {job.error && <TransferMessage tone="danger">{job.error}</TransferMessage>}
              </>
            )}
          </>
        )}
      </TransferDialog>
      <CancelExportDialog
        open={job.confirming}
        count={job.runningCount}
        destination={destination}
        onConfirm={job.cancel}
        onCancel={() => job.setConfirming(false)}
      />
    </>
  )
}
