import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CircleAlert, Download, Eye, FileArchive, TriangleAlert } from 'lucide-react'
import { EventsOn } from '../events'
import type { ImportResult, ArchivePreviewDatabase } from '../types/wails'
import type { DeletePolicy } from './DeleteConfirmation'
import { ArchiveSelection } from './transfers/ArchiveSelection'
import { ImportSteps, ImportTarget, TransferConfirm, TransferDialog, TransferLoading, TransferMessage } from './transfers/TransferDialog'
import { ProgressActions, ProgressBar, TransferProgress } from './transfers/TransferProgress'
import { ImportModeOptions } from './transfers/TransferSelection'
import { ImportSummary } from './transfers/ImportSummary'
import { useImportTransfer } from './transfers/useImportTransfer'
import { fileName, getImportOutcome, overallPercent, selectArchive, transferError, type TransferProgressData } from './transfers/transferUtils'

type ImportMode = 'skip' | 'override'
type ModalStep = 'select' | 'configure' | 'previewing' | 'preview' | 'importing' | 'done' | 'error'
type Selection = Map<string, Set<string>>

interface ImportOptions {
  filePath: string
  databases: string[]
  mode: ImportMode
}

interface CollectionOptions {
  filePath: string
  sourceDatabase: string
  collections: string[]
  mode: ImportMode
}

interface ArchiveData {
  filePath: string
  exportedAt: string
  databases: Array<{ name: string, collections: Array<{ name: string, docCount: number }> }>
}

interface GoApp {
  PreviewCollectionsImportFile: () => Promise<ArchiveData | null>
  PreviewCollectionsImportFilePath: (path: string) => Promise<ArchiveData | null>
  ImportDatabases: (connectionId: string, options: ImportOptions) => Promise<ImportResult>
  DryRunImport: (connectionId: string, options: ImportOptions) => Promise<ImportResult>
  ImportSelectiveDatabases: (connectionId: string, dbCollections: Record<string, string[]>, mode: string, filePath: string) => Promise<void>
  DryRunSelectiveImport: (connectionId: string, dbCollections: Record<string, string[]>, mode: string, filePath: string) => Promise<void>
  ImportCollections: (connectionId: string, db: string, options: CollectionOptions) => Promise<ImportResult>
  DryRunImportCollections: (connectionId: string, db: string, options: CollectionOptions) => Promise<ImportResult>
  CancelImport?: () => void
  PauseImport?: () => void
  ResumeImport?: () => void
}

interface ImportError {
  errorId?: string
  error: string
  partialResult?: ImportResult
  failedDatabase?: string
  failedCollection?: string
  remainingDatabases?: string[]
}

export interface UnifiedImportModalProps {
  protection?: DeletePolicy
  readOnly?: boolean
  connected?: boolean
  connectionId: string
  connectionName: string
  databaseName?: string
  initialFilePath?: string
  open?: boolean
  onClose: () => void
  onHide?: () => void
  onShow?: () => void
  onComplete?: () => void
}

const getGo = (): GoApp => {
  const go = (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App
  if (!go) throw new Error('Import unavailable')
  return go
}

function collectionCount(selection: Selection): number {
  return [...selection.values()].reduce((sum, names) => sum + names.size, 0)
}

export default function UnifiedImportModal({
  connectionId, connectionName, databaseName, initialFilePath, open = true,
  connected = true, readOnly = false, protection, onClose, onHide, onShow, onComplete,
}: UnifiedImportModalProps): React.ReactElement | null {
  const [step, setStep] = useState<ModalStep>('select')
  const [path, setPath] = useState('')
  const [exportedAt, setExportedAt] = useState('')
  const [databases, setDatabases] = useState<ArchivePreviewDatabase[]>([])
  const [selection, setSelection] = useState<Selection>(new Map())
  const [sourceDb, setSourceDb] = useState('')
  const [mode, setMode] = useState<ImportMode>('skip')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [previewProgress, setPreviewProgress] = useState<TransferProgressData>()
  const [preview, setPreview] = useState<ImportResult>()
  const [failure, setFailure] = useState<ImportError>()
  const [confirm, setConfirm] = useState<Selection>()
  const [checking, setChecking] = useState(false)
  const previewActive = useRef(false)
  const wholeDatabases = useRef(false)
  const reportedFailures = useRef(new Set<string>())
  const request = useRef(0)
  const transfer = useImportTransfer()
  const { active, finish } = transfer
  const blocked = readOnly || !connected
  const count = collectionCount(selection)
  const target = databaseName ? connectionName + ' / ' + databaseName : connectionName
  const dropping = mode === 'override'
  const action = dropping ? 'Drop & replace' : 'Keep existing'
  const allSelected = !databaseName && databases.length > 0 &&
    databases.every(db => selection.get(db.name)?.size === db.collections.length)
  const warning = allSelected
    ? 'Drops entire selected databases, including collections missing from the archive.'
    : 'Drops the selected collections before importing. This cannot be undone.'
  const hide = onHide ?? onClose

  const choose = useCallback(async (selected?: string) => {
    const token = ++request.current
    setLoading(true)
    setError('')
    try {
      const file = selected
        ? await getGo().PreviewCollectionsImportFilePath(selected)
        : await getGo().PreviewCollectionsImportFile()
      if (!file || token !== request.current) return
      const databases = (file.databases ?? []).map(db => ({
        name: db.name,
        collections: (db.collections ?? []).map(coll => ({ name: coll.name, documents: coll.docCount })),
      }))
      const source = databases.find(db => db.name === databaseName) || databases[0]
      setDatabases(databases)
      setSourceDb(source?.name || '')
      setSelection(selectArchive(databaseName && source ? [source] : databases))
      setPath(file.filePath || selected || '')
      setExportedAt(file.exportedAt)
      setMode('skip')
      setStep('configure')
    } catch (err) {
      if (token === request.current) setError(transferError(err))
    } finally {
      if (token === request.current) setLoading(false)
    }
  }, [databaseName])

  useEffect(() => {
    const invalidate = () => { request.current++ }
    if (initialFilePath) void choose(initialFilePath)
    return invalidate
  }, [choose, initialFilePath])

  const previewComplete = useCallback((result: ImportResult) => {
    if (!previewActive.current) return
    previewActive.current = false
    setPreview(result)
    setStep('preview')
  }, [])

  const importComplete = useCallback((result: ImportResult) => {
    if (!active.current) return
    finish(getImportOutcome(result), result)
    setStep('done')
    onComplete?.()
  }, [active, finish, onComplete])

  const importFailed = useCallback((info: ImportError) => {
    if (!active.current) return
    // The same error may arrive through Wails after a retry has already started.
    if (info.errorId) {
      if (reportedFailures.current.has(info.errorId)) return
      reportedFailures.current.add(info.errorId)
    }
    const message = transferError(info.error)
    finish(info.partialResult?.documentsInserted ? 'partial' : 'failed', info.partialResult, message)
    setFailure({ ...info, error: message })
    setStep('error')
    if (info.partialResult?.documentsInserted) onComplete?.()
  }, [active, finish, onComplete])

  const importCancelled = useCallback((result?: ImportResult) => {
    if (!active.current) return
    finish('cancelled', result ? { ...result, cancelled: true } : undefined)
    setStep('done')
    onComplete?.()
  }, [active, finish, onComplete])

  // Only a job started in this dialog can change its progress or result. A
  // retained, hidden report must not be overwritten by later native events.
  useEffect(() => {
    const progress = (data: TransferProgressData) => {
      if (previewActive.current) setPreviewProgress(data)
    }
    const listeners = [
      EventsOn('dryrun:progress', progress),
      EventsOn('import:progress', progress),
      EventsOn('dryrun:complete', previewComplete),
      EventsOn('import:complete', importComplete),
      EventsOn('import:cancelled', importCancelled),
      EventsOn('import:error', importFailed),
    ]
    return () => listeners.forEach(unsubscribe => unsubscribe?.())
  }, [importComplete, importCancelled, importFailed, previewComplete])

  const cancelAnalysis = () => {
    previewActive.current = false
    setStep('configure')
  }

  useEffect(() => {
    if (!open || confirm) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (step === 'importing') getGo().CancelImport?.()
      else if (step === 'previewing') cancelAnalysis()
      else if (step === 'done' || step === 'error') hide()
      else onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, step, confirm, onClose, hide])

  // The selective and whole-database APIs have different destructive scopes.
  // A retry of a selective import must stay selective, even when all remaining
  // collections belong to a fully selected database.
  const run = async (chosen: Selection, dry: boolean) => {
    const go = getGo()
    if (databaseName) {
      const options = { filePath: path, sourceDatabase: sourceDb, collections: [...(chosen.get(sourceDb) || [])], mode }
      return dry
        ? go.DryRunImportCollections(connectionId, databaseName, options)
        : go.ImportCollections(connectionId, databaseName, options)
    }
    if (wholeDatabases.current) {
      const options = { filePath: path, databases: [...chosen.keys()], mode }
      return dry ? go.DryRunImport(connectionId, options) : go.ImportDatabases(connectionId, options)
    }
    const collections = Object.fromEntries([...chosen].map(([db, names]) => [db, [...names]]))
    return dry
      ? go.DryRunSelectiveImport(connectionId, collections, mode, path)
      : go.ImportSelectiveDatabases(connectionId, collections, mode, path)
  }

  const analyze = async () => {
    if (blocked || !count || !path || checking) return
    previewActive.current = true
    wholeDatabases.current = allSelected
    setError('')
    setChecking(true)
    setPreview(undefined)
    setPreviewProgress(undefined)
    setStep('previewing')
    try {
      const result = await run(selection, true)
      // Selective imports deliver only a dryrun:complete event.
      if (result) previewComplete(result)
      else if (databaseName && previewActive.current) throw new Error('No preview returned')
    } catch (err) {
      if (!previewActive.current) return
      previewActive.current = false
      setError(transferError(err))
      setStep('configure')
    } finally {
      setChecking(false)
    }
  }

  const execute = async (chosen: Selection) => {
    if (blocked || !preview || !path || !collectionCount(chosen)) return
    const items = databaseName ? [...(chosen.get(sourceDb) || [])] : [...chosen.keys()]
    if (!items.length) return
    const scope = databaseName ? 'collection' : 'database'
    const id = transfer.start({
      connectionId, database: databaseName || connectionName, items, onShow,
      label: 'Import to ' + (databaseName || connectionName) + ' (' + items.length + ' ' + scope + (items.length === 1 ? '' : 's') + ')',
      report: { connection: connectionName, source: path, target: databaseName || connectionName, action },
    })
    if (!id) return
    setSelection(chosen)
    setConfirm(undefined)
    setFailure(undefined)
    setStep('importing')
    try {
      const result = await run(chosen, false)
      if (result && active.current === id) importComplete(result)
    } catch (err) {
      if (active.current !== id) return
      const failure = (err as { cause?: { importFailure?: ImportError } } | null)?.cause?.importFailure
      if (failure) {
        importFailed(failure)
        return
      }
      const message = transferError(err)
      if (/^import cancell?ed$/i.test(message)) importCancelled()
      else importFailed({ error: message, failedDatabase: databaseName })
    }
  }

  const requestImport = (chosen: Selection) => {
    if (dropping) setConfirm(chosen)
    else void execute(chosen)
  }

  // Go lists only databases it has not attempted. Retry also includes the
  // failed database, even when it was the last one in the archive.
  const pending = failure?.remainingDatabases?.filter(name =>
    name !== failure.failedDatabase && selection.has(name)) ?? []
  const retry = (skip: boolean) => {
    if (databaseName || !failure?.failedDatabase) {
      requestImport(selection)
      return
    }
    const remaining = new Set(pending)
    if (!skip) remaining.add(failure.failedDatabase)
    requestImport(new Map([...selection].filter(([db]) => remaining.has(db))))
  }

  useEffect(() => {
    if (blocked) setConfirm(undefined)
  }, [blocked])

  if (!open) return null
  const running = step === 'importing'
  const summary = step === 'done' || step === 'error'
  const close = running ? (transfer.paused ? undefined : onHide) : step === 'previewing' ? undefined : summary ? hide : onClose
  const analyzing = step === 'previewing' || step === 'preview'
  const failed = step === 'error' || transfer.report?.outcome === 'failed'
  const incomplete = transfer.report?.outcome === 'partial' || transfer.report?.outcome === 'cancelled'
  const title = {
    select: databaseName ? 'Import Collections' : 'Import Databases',
    configure: databaseName ? 'Import Collections' : 'Import Databases',
    previewing: 'Import preview',
    preview: 'Preview Changes',
    importing: 'Import progress',
    done: 'Import results',
    error: 'Import Failed',
  }[step]
  const icon = summary ? (failed ? CircleAlert : incomplete ? TriangleAlert : Check) : analyzing ? Eye : Download
  const progress = transfer.progress
  const status = progress?.phase === 'dropping' ? <span className="text-error">Dropping existing data...</span>
    : !databaseName && progress?.databaseIndex && progress.databaseTotal ? 'Database ' + progress.databaseIndex + ' of ' + progress.databaseTotal
    : progress?.collectionIndex && progress.collectionTotal ? 'Collection ' + progress.collectionIndex + ' of ' + progress.collectionTotal
    : 'Importing...'

  const footer = (
    <>
      {(step === 'select' || step === 'configure') && (
        <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      )}
      {step === 'select' && (
        <button className="btn btn-primary" onClick={() => choose()} disabled={loading || blocked}>
          {loading ? 'Opening...' : 'Select File'}
        </button>
      )}
      {step === 'configure' && (
        <button
          className="btn btn-primary"
          onClick={analyze}
          disabled={blocked || !count || !path || checking || loading || (!!databaseName && !sourceDb)}
        >
          <Eye size={15} />Preview Changes
        </button>
      )}
      {step === 'previewing' && (
        <button className="btn btn-secondary" onClick={cancelAnalysis}>Cancel Analysis</button>
      )}
      {step === 'preview' && (
        <>
          <button className="btn btn-secondary" onClick={() => { setPreview(undefined); setStep('configure') }}>Back</button>
          <button
            className={dropping ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={() => requestImport(selection)}
            disabled={blocked || !preview}
          >
            <Download size={15} />{dropping ? 'Drop & Import' : 'Import'}
          </button>
        </>
      )}
      {running && (
        <ProgressActions
          direction="import"
          paused={transfer.paused}
          onTogglePause={() => transfer.paused ? getGo().ResumeImport?.() : getGo().PauseImport?.()}
          onHide={onHide}
          onCancel={() => getGo().CancelImport?.()}
        />
      )}
      {step === 'error' && (
        <>
          {failure?.partialResult ? (
            <button className="btn btn-secondary" onClick={() => setStep('done')}>View Results</button>
          ) : (
            <button className="btn btn-secondary" onClick={hide}>Close</button>
          )}
          {!databaseName && failure?.failedDatabase && pending.length > 0 && (
            <button className="btn btn-secondary" disabled={blocked} onClick={() => retry(true)}>Skip &amp; Continue</button>
          )}
          <button className="btn btn-primary" disabled={blocked} onClick={() => retry(false)}>Retry</button>
        </>
      )}
      {step === 'done' && <button className="btn btn-primary" onClick={hide}>Done</button>}
    </>
  )

  return (
    <>
      <TransferDialog
        title={title}
        icon={icon}
        step={step}
        tone={failed ? 'danger' : incomplete ? 'warning' : 'normal'}
        onClose={close}
        closeLabel={running ? 'Hide import progress' : 'Close dialog'}
        footer={footer}
      >
        {!running && !summary && (
          <>
            <ImportSteps active={step === 'select' ? 0 : step === 'configure' ? 1 : 2} />
            <ImportTarget connection={target} connected={connected} readOnly={readOnly} />
          </>
        )}
        {blocked && !running && step !== 'done' && <TransferMessage tone="warning">
          {readOnly ? 'This connection is read-only. Imports are disabled.' : 'Reconnect before importing.'}
        </TransferMessage>}
        {step === 'select' && (
          <div className="transfer-source">
            <span className="dialog-mark"><FileArchive size={19} /></span>
            <strong>Select a MongoPal ZIP export</strong>
            <p className="transfer-caption">Review the contents and choose collections before importing.</p>
          </div>
        )}
        {step === 'configure' && (
          <>
            <div className="transfer-file">
              <FileArchive size={16} />
              <div className="min-w-0">
                <strong className="transfer-name block" title={path}>{fileName(path)}</strong>
                <div className="transfer-caption">
                  <span>{databases.length} {databases.length === 1 ? 'database' : 'databases'}</span>
                  {exportedAt && <span>Exported: {exportedAt}</span>}
                </div>
              </div>
              <button className="btn btn-ghost ml-auto" disabled={loading || blocked} onClick={() => choose()}>
                {loading ? 'Opening...' : 'Change file'}
              </button>
            </div>
            {databaseName ? (
              <>
                <label className="transfer-field">
                  <span>Import from database</span>
                  <select
                    className="input w-full"
                    value={sourceDb}
                    disabled={!databases.length}
                    onChange={event => {
                      const next = event.target.value
                      setSourceDb(next)
                      setSelection(selectArchive(databases.filter(db => db.name === next)))
                      setMode('skip')
                    }}
                  >
                    {!sourceDb && <option value="">Select a database...</option>}
                    {databases.map(db => <option key={db.name} value={db.name}>{db.name}</option>)}
                  </select>
                </label>
                {sourceDb && sourceDb !== databaseName && (
                  <TransferMessage tone="warning">
                    Collections from "{sourceDb}" will be imported into "{databaseName}".
                  </TransferMessage>
                )}
                {sourceDb ? (
                  <ArchiveSelection
                    databases={databases.filter(db => db.name === sourceDb)}
                    selection={selection} onSelect={setSelection} single
                  />
                ) : <p className="transfer-caption">Select a source database to view its collections</p>}
              </>
            ) : (
              <ArchiveSelection databases={databases} selection={selection} onSelect={setSelection} expandSmall />
            )}
            <ImportModeOptions value={mode} onChange={setMode} warning={warning} />
          </>
        )}
        {error && <TransferMessage tone="danger">{error}</TransferMessage>}
        {step === 'previewing' && (
          <>
            <TransferLoading>Analyzing changes...</TransferLoading>
            <ProgressBar
              label="Import preview"
              value={previewProgress && (previewProgress.totalDocs || previewProgress.total || 0) > 0
                ? overallPercent(previewProgress) : undefined}
            />
            <p className="transfer-caption">
              {[previewProgress?.database, previewProgress?.collection].filter(Boolean).join('.') || 'Preview only'} · No data changed
            </p>
          </>
        )}
        {step === 'preview' && (
          <ImportSummary
            preview detail
            report={{ source: path, target: databaseName || connectionName, connection: connectionName, action, result: preview }}
            warning={dropping ? warning : undefined}
          />
        )}
        {running && (
          <TransferProgress
            direction="import" multi data={progress}
            source={path} target={target}
            startedAt={transfer.startedAt}
            status={status}
            paused={transfer.paused}
            eta={transfer.eta}
          />
        )}
        {summary && transfer.report && (
          <>
            {databaseName && <strong className="transfer-name" title={connectionName}>{connectionName}</strong>}
            <ImportSummary report={transfer.report} detail showStatus={step !== 'error'} />
          </>
        )}
        {step === 'error' && failure && (
          <div className="transfer-caption select-text">
            {(failure.failedDatabase || failure.failedCollection) && (
              <p>Stopped at {[failure.failedDatabase, failure.failedCollection].filter(Boolean).join('.')}.</p>
            )}
            {!!pending.length && (
              <p>Remaining databases: {pending.join(', ')}</p>
            )}
            <p>Changes already applied remain in the database.</p>
          </div>
        )}
      </TransferDialog>
      <TransferConfirm
        open={!!confirm && !blocked}
        protection={protection}
        danger
        title={wholeDatabases.current ? 'Override Databases' : 'Override Collections'}
        confirmLabel="Drop & Import"
        onConfirm={() => { if (confirm) void execute(confirm) }}
        onCancel={() => setConfirm(undefined)}
        message={confirm && <>
          <p>These {wholeDatabases.current ? 'databases' : 'collections'} on <strong>{connectionName}</strong> will be permanently deleted and replaced.</p>
          <div className="select-text max-h-28 my-2 overflow-auto font-mono text-xs">
            {[...confirm].map(([name, collections]) => (
              wholeDatabases.current ? <div key={name}>{name}</div> : [...collections].map(coll => (
                <div key={name + '.' + coll}>{databaseName || name}.{coll}</div>
              ))
            ))}
          </div>
          {wholeDatabases.current && <p>Collections missing from the archive will also be deleted.</p>}
          {step === 'preview' && !!preview?.documentsDropped && <p>{preview.documentsDropped.toLocaleString()} documents will be dropped.</p>}
          <p className="text-error">This cannot be undone.</p>
        </>}
      />
    </>
  )
}
