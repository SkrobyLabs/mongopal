import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleAlert, Download, Eye, FileArchive, FileJson, FileSpreadsheet, FolderOpen, TriangleAlert } from 'lucide-react'
import { EventsOn } from '../events'
import type { DeletePolicy } from './DeleteConfirmation'
import { ArchiveSelection } from './transfers/ArchiveSelection'
import { ImportSummary } from './transfers/ImportSummary'
import { ImportModeOptions, SelectActions, CollectionRow } from './transfers/TransferSelection'
import { ProgressActions, TransferProgress } from './transfers/TransferProgress'
import { CsvDelimiter, ImportSteps, ImportTarget, TransferConfirm, TransferDialog, TransferLoading, TransferMessage } from './transfers/TransferDialog'
import { fileName, formatBytes, getImportOutcome, selectArchive, transferError } from './transfers/transferUtils'
import { useImportTransfer } from './transfers/useImportTransfer'
import type { ImportResult, JSONImportPreview, CSVImportPreview, CSVImportPreviewOptions, CSVImportOptions, ToolAvailability, MongorestoreOptions, ImportDirEntry, ArchivePreview } from '../types/wails.d'

// Go bindings type
interface GoApp {
  GetImportFilePath?: () => Promise<string>
  DetectFileFormat?: (filePath: string) => Promise<string>
  PreviewJSONFile?: (filePath: string) => Promise<JSONImportPreview>
  ImportJSON?: (connId: string, dbName: string, collName: string, opts: { filePath: string; mode: string }) => Promise<ImportResult>
  DryRunImportJSON?: (connId: string, dbName: string, collName: string, opts: { filePath: string; mode: string }) => Promise<ImportResult>
  PreviewCSVFile?: (opts: CSVImportPreviewOptions) => Promise<CSVImportPreview>
  ImportCSV?: (connId: string, dbName: string, collName: string, opts: CSVImportOptions) => Promise<ImportResult>
  DryRunImportCSV?: (connId: string, dbName: string, collName: string, opts: CSVImportOptions) => Promise<ImportResult>
  CancelImport?: () => void
  PauseImport?: () => void
  ResumeImport?: () => void
  IsImportPaused?: () => Promise<boolean>
  ListDatabases?: (connId: string) => Promise<Array<{ name: string }>>
  ListCollections?: (connId: string, dbName: string) => Promise<Array<{ name: string; count: number }>>
  CheckToolAvailability?: () => Promise<ToolAvailability>
  ImportWithMongorestore?: (connId: string, opts: MongorestoreOptions) => Promise<ImportResult>
  GetBSONImportDirPath?: () => Promise<string>
  ScanImportDir?: (dirPath: string) => Promise<ImportDirEntry[]>
  PreviewArchive?: (connectionId: string, archivePath: string) => Promise<ArchivePreview>
}

const getGo = (): GoApp | undefined => (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App

type Step = 'select' | 'configure' | 'bsonConfigure' | 'previewing' | 'preview' | 'importing' | 'done' | 'error'

export interface ImportDialogProps {
  protection?: DeletePolicy
  readOnly?: boolean
  connected?: boolean
  open: boolean
  connectionId: string
  connectionName: string
  databaseName?: string // If provided, import to specific database
  onClose: () => void
  onHide?: () => void
  onShow?: () => void
  onComplete?: () => void
  /** Called when a ZIP file is detected — delegate to existing ZIP import modal */
  onZipDetected?: (filePath: string) => void
}

interface ArchiveScan {
  preview?: ArchivePreview
  error?: string
}

function CsvSample({ preview, hasHeaders }: { preview: CSVImportPreview, hasHeaders: boolean }) {
  const rows = preview.sampleRows ?? []
  const data = (hasHeaders ? rows : [preview.headers, ...rows]).slice(0, 5)
  const headers = hasHeaders ? preview.headers : preview.headers.map((_, index) => 'field_' + index)
  const count = preview.totalRows + (hasHeaders ? 0 : 1)
  return (
    <div className="transfer-field">
      <span>Preview ({data.length} of {count.toLocaleString()} rows)</span>
      <div className="transfer-sample" role="region" aria-label="CSV preview" tabIndex={0}>
        <table>
          <thead>
            <tr>{headers.map((name, index) => <th key={index} title={name}>{name}</th>)}</tr>
          </thead>
          <tbody>
            {data.map((row, i) => (
              <tr key={i}>{row.map((value, j) => <td key={j} title={value}>{value}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasHeaders && new Set(headers).size !== headers.length && (
        <TransferMessage tone="warning">Duplicate column names can overwrite earlier values in the same row.</TransferMessage>
      )}
    </div>
  )
}

export default function ImportDialog({
  open, connectionId, connectionName, databaseName, onClose, onHide, onShow, onComplete, onZipDetected,
  readOnly = false, connected = true, protection,
}: ImportDialogProps): React.JSX.Element | null {
  const transfer = useImportTransfer()
  const [step, setStep] = useState<Step>('select')
  const [path, setPath] = useState('')
  const [json, setJson] = useState<JSONImportPreview>()
  const [csv, setCsv] = useState<CSVImportPreview>()
  const [hasHeaders, setHasHeaders] = useState(true)
  const [inferTypes, setInferTypes] = useState(true)
  const [tool, setTool] = useState<ToolAvailability | false>()
  const [archives, setArchives] = useState<ImportDirEntry[]>([])
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set())
  const [scans, setScans] = useState<Map<string, ArchiveScan>>(new Map())
  const [bson, setBson] = useState(false)
  const [selection, setSelection] = useState<Map<string, Set<string>>>(new Map())
  const [databases, setDatabases] = useState<string[]>([])
  const [collections, setCollections] = useState<string[]>([])
  const [db, setDb] = useState(databaseName || '')
  const [collection, setCollection] = useState('')
  const [mode, setMode] = useState<'skip' | 'override'>('skip')
  const [preview, setPreview] = useState<ImportResult>()
  const [confirming, setConfirming] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const dryRun = useRef(0)
  const [checking, setChecking] = useState(false)
  const cancelled = useRef(false)
  const blocked = readOnly || !connected
  const dropping = mode === 'override'
  const target = bson ? connectionName : db + '.' + collection
  const action = dropping ? 'Drop & replace' : bson ? 'Restore' : 'Keep existing'
  const names = Array.from(selection).flatMap(([dbName, collections]) => Array.from(collections, name => dbName + '.' + name))
  const archiveFiles = useMemo(() => [...selectedFiles], [selectedFiles])
  const allScanned = archiveFiles.length > 0 && archiveFiles.every(name => scans.get(name)?.preview)
  const archiveTree = useMemo(() => {
    const tree = new Map<string, Map<string, number>>()
    for (const name of archiveFiles) {
      for (const database of scans.get(name)?.preview?.databases ?? []) {
        const contents = tree.get(database.name) || new Map<string, number>()
        for (const coll of database.collections ?? []) {
          contents.set(coll.name, (contents.get(coll.name) ?? 0) + coll.documents)
        }
        tree.set(database.name, contents)
      }
    }
    return [...tree].map(([name, contents]) => ({
      name, collections: [...contents].map(([name, documents]) => ({ name, documents })),
    }))
  }, [archiveFiles, scans])

  useEffect(() => {
    let current = true
    const invalidateRequests = () => {
      request.current++
      dryRun.current++
    }
    const check = async () => {
      try {
        const result = await getGo()?.CheckToolAvailability?.()
        if (current) setTool(result?.mongorestore ? result : false)
      } catch {
        if (current) setTool(false)
      }
    }
    void check()
    return () => {
      current = false
      invalidateRequests()
    }
  }, [])

  useEffect(() => {
    if (blocked) setConfirming(false)
  }, [blocked])

  useEffect(() => {
    if (!open || step !== 'configure' || !connected) return
    let current = true
    getGo()?.ListDatabases?.(connectionId).then(result => {
      if (current) setDatabases((result ?? []).map(item => item.name).filter(name => !['admin', 'local', 'config'].includes(name)))
    }).catch(() => { if (current) setDatabases([]) })
    return () => { current = false }
  }, [open, connected, step, connectionId])

  useEffect(() => {
    if (!open || step !== 'configure' || !connected || !db) return
    let current = true
    getGo()?.ListCollections?.(connectionId, db).then(result => {
      if (current) setCollections((result ?? []).map(item => item.name))
    }).catch(() => { if (current) setCollections([]) })
    return () => { current = false }
  }, [open, connected, step, connectionId, db])

  useEffect(() => {
    if (!open || confirming || step === 'importing' || step === 'previewing' || loading) return
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (step === 'done' || step === 'error') (onHide ?? onClose)()
      else onClose()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open, step, confirming, loading, onClose, onHide])

  useEffect(() => {
    const unsubscribe = EventsOn('import:cancelled', () => {
      if (transfer.active.current) cancelled.current = true
    })
    return () => unsubscribe?.()
  }, [transfer.active])

  const scan = async (name: string, fullPath: string, token: number) => {
    let result: ArchiveScan
    try {
      const preview = await getGo()?.PreviewArchive?.(connectionId, fullPath)
      if (!preview?.databases?.some(database => database.collections?.length)) {
        throw new Error('No collections found in this archive.')
      }
      result = { preview }
    } catch (err) {
      result = { error: transferError(err) }
    }
    if (request.current === token) setScans(previous => new Map(previous).set(name, result))
  }

  const choose = async (folder = false) => {
    if (loading || blocked) return
    setLoading(true)
    setError('')
    try {
      const go = getGo()
      const previous = request.current
      const file = folder ? await go?.GetBSONImportDirPath?.() : await go?.GetImportFilePath?.()
      if (!file || previous !== request.current) return
      const token = ++request.current
      setPath(file)
      setJson(undefined)
      setCsv(undefined)
      setBson(false)
      setHasHeaders(true)
      setInferTypes(true)
      setArchives([])
      setScans(new Map())
      setSelectedFiles(new Set())
      setSelection(new Map())
      setMode('skip')
      setPreview(undefined)
      const format = folder ? 'archive' : await go?.DetectFileFormat?.(file)
      if (token !== request.current) return
      if (format === 'zip') {
        if (!onZipDetected) throw new Error('ZIP import unavailable')
        onClose()
        onZipDetected(file)
      } else if (format === 'archive') {
        if (!tool) throw new Error(tool === false
          ? 'Install MongoDB Database Tools to use mongorestore with .archive files.'
          : 'Still checking for mongorestore. Please try again in a moment.')
        if (folder) {
          const entries = (await go?.ScanImportDir?.(file) ?? []).filter(item => item.name.endsWith('.archive'))
          if (!entries.length) throw new Error('No .archive files found. Choose a folder containing mongodump archives.')
          setBson(true)
          setArchives(entries)
          setSelectedFiles(new Set(entries.map(item => item.name)))
          const base = file.replace(/[\\/]$/, '')
          // Each preview launches mongorestore. Keep a large folder from starting
          // one process per file and stop scheduling work after changing sources.
          let index = 0
          const scanNext = async () => {
            while (token === request.current && index < entries.length) {
              const { name } = entries[index++]
              await scan(name, base + '/' + name, token)
            }
          }
          for (let worker = 0; worker < Math.min(2, entries.length); worker++) void scanNext()
        } else {
          setBson(true)
          setSelectedFiles(new Set([file]))
          void scan(file, file, token)
        }
      } else if (format === 'ndjson' || format === 'jsonarray') {
        const preview = await go?.PreviewJSONFile?.(file)
        if (!preview) throw new Error('No JSON preview returned')
        setJson(preview)
        setStep('configure')
      } else if (format === 'csv') {
        const preview = await go?.PreviewCSVFile?.({ filePath: file, maxRows: 10 })
        if (!preview) throw new Error('No CSV preview returned')
        setCsv(preview)
        setStep('configure')
      } else throw new Error('Unsupported file format')
    } catch (err) {
      setError(transferError(err))
    } finally {
      setLoading(false)
    }
  }

  const changeDelimiter = async (delimiter: string) => {
    const token = ++request.current
    setLoading(true)
    setError('')
    try {
      const preview = await getGo()?.PreviewCSVFile?.({ filePath: path, delimiter, maxRows: 10 })
      if (!preview) throw new Error('No CSV preview returned')
      if (token === request.current) setCsv({ ...preview, delimiter })
    } catch (err) {
      setError(transferError(err))
    } finally {
      if (token === request.current) setLoading(false)
    }
  }

  const runFileImport = async (dry: boolean) => {
    const go = getGo()
    if (csv) {
      const run = dry ? go?.DryRunImportCSV : go?.ImportCSV
      if (!run) throw new Error('CSV import unavailable')
      return run(connectionId, db, collection, {
        filePath: path, delimiter: csv.delimiter, hasHeaders, typeInference: inferTypes, mode,
      })
    }
    const run = dry ? go?.DryRunImportJSON : go?.ImportJSON
    if (!run) throw new Error('JSON import unavailable')
    return run(connectionId, db, collection, { filePath: path, mode })
  }

  const previewChanges = async () => {
    if (blocked || !db || !collection || checking || loading) return
    const token = ++dryRun.current
    setChecking(true)
    setStep('previewing')
    setError('')
    try {
      const result = await runFileImport(true)
      if (dryRun.current !== token) return
      if (!result) throw new Error('No preview returned')
      setPreview(result)
      setStep('preview')
    } catch (err) {
      if (dryRun.current !== token) return
      setError(transferError(err))
      setStep('configure')
    } finally {
      setChecking(false)
    }
  }

  const cancelPreview = () => {
    dryRun.current++
    setStep('configure')
    getGo()?.CancelImport?.()
  }

  const restore = async () => {
    const run = getGo()?.ImportWithMongorestore
    if (!run) throw new Error('mongorestore unavailable')
    const all = archiveTree.every(item => selection.get(item.name)?.size === item.collections.length)
    return run(connectionId, {
      inputPath: path, drop: dropping,
      ...(archives.length && { files: archiveFiles }),
      // Limit destructive restores to the exact namespaces the user reviewed.
      ...((dropping || !all) && { nsInclude: names }),
    })
  }

  const execute = async () => {
    if (blocked || !path || (bson ? !allScanned || !names.length : !preview || !db || !collection)) return
    const id = transfer.start({
      connectionId, database: bson ? connectionName : db,
      items: bson ? null : [collection],
      label: bson ? 'mongorestore (' + connectionName + ')' : collection + (csv ? ' (CSV)' : ' (JSON)'),
      onShow, supportsPause: !bson,
      report: { connection: connectionName, source: path, target, action },
    })
    if (!id) return
    setConfirming(false)
    setStep('importing')
    cancelled.current = false
    try {
      const result = bson ? await restore() : await runFileImport(false)
      if (!result) throw new Error('The import finished without a result. Check the target before retrying.')
      const outcome = cancelled.current ? 'cancelled' : getImportOutcome(result)
      transfer.finish(outcome, result)
      setStep('done')
      onComplete?.()
    } catch (err) {
      const message = transferError(err)
      const failure = (err as { cause?: { importFailure?: { partialResult?: ImportResult } } } | null)?.cause?.importFailure
      const partial = failure?.partialResult
      const aborted = cancelled.current || partial?.cancelled || (!failure && /cancel/i.test(message))
      const outcome = aborted ? 'cancelled' : partial?.documentsInserted ? 'partial' : 'failed'
      const diagnosed = partial?.errors?.some(error => transferError(error) === message)
      transfer.finish(outcome, partial, aborted || diagnosed ? undefined : message)
      setStep(outcome === 'failed' ? 'error' : 'done')
      if (partial?.documentsInserted) onComplete?.()
    }
  }

  if (!open) return null
  const back = () => {
    if (step !== 'preview') setMode('skip')
    setPreview(undefined)
    setError('')
    setStep(step === 'preview' ? 'configure' : 'select')
  }
  const hide = onHide ?? onClose
  const running = step === 'importing'
  const summary = step === 'done' || step === 'error'
  const close = running ? (transfer.paused ? undefined : onHide) : step === 'previewing' ? undefined : summary ? hide : onClose
  const title = {
    select: 'Import',
    configure: csv ? 'Import CSV' : 'Import JSON',
    bsonConfigure: 'Restore BSON',
    previewing: 'Import preview',
    preview: 'Import preview',
    importing: 'Import progress',
    done: 'Import results',
    error: 'Import results',
  }[step]
  const failed = transfer.report?.outcome === 'failed'
  const warning = transfer.report?.outcome === 'partial' || transfer.report?.outcome === 'cancelled'
  const icon = summary ? (failed ? CircleAlert : warning ? TriangleAlert : Check)
    : step === 'previewing' || step === 'preview' ? Eye : Download
  const config = step === 'configure' || step === 'bsonConfigure'
  const selectedCount = archiveFiles.length
  const showImport = step === 'preview' || step === 'bsonConfigure'
  const showTarget = !running && !summary
  const sourceConnection = step === 'select' && !bson && databaseName ? connectionName + ' / ' + databaseName : connectionName

  const footer = (
    <>
      {step === 'select' && (
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className={bson ? 'btn btn-secondary' : 'btn btn-primary'} disabled={loading || blocked} onClick={() => choose()}>
            {loading ? 'Loading...' : 'Choose File...'}
          </button>
          {bson && (
            <button
              className="btn btn-primary"
              disabled={!allScanned || blocked || loading}
              onClick={() => { setSelection(selectArchive(archiveTree)); setStep('bsonConfigure') }}
            >
              Next
            </button>
          )}
        </>
      )}
      {(config || step === 'preview') && <button className="btn btn-secondary" disabled={loading} onClick={back}>Back</button>}
      {step === 'configure' && (
        <button className="btn btn-primary" onClick={previewChanges} disabled={!db || !collection || loading || checking || blocked}>
          <Eye size={15} />Preview Changes
        </button>
      )}
      {step === 'previewing' && <button className="btn btn-secondary" onClick={cancelPreview}>Cancel</button>}
      {showImport && (
        <button
          className={dropping ? 'btn btn-danger' : 'btn btn-primary'}
          onClick={dropping ? () => setConfirming(true) : execute}
          disabled={blocked || (bson && !names.length)}
        >
          <Download size={15} />{dropping ? 'Drop & Import' : 'Import'}
        </button>
      )}
      {running && (
        <ProgressActions
          direction="import"
          paused={transfer.paused}
          onTogglePause={bson ? undefined : () => transfer.paused ? getGo()?.ResumeImport?.() : getGo()?.PauseImport?.()}
          onHide={onHide}
          onCancel={() => getGo()?.CancelImport?.()}
        />
      )}
      {step === 'done' && <button className="btn btn-primary" onClick={hide}>Done</button>}
      {step === 'error' && (
        <>
          <button className="btn btn-secondary" onClick={hide}>Close</button>
          <button className="btn btn-primary" onClick={() => {
            transfer.forget()
            setPreview(undefined)
            setStep(bson ? 'bsonConfigure' : 'configure')
          }}>Retry</button>
        </>
      )}
    </>
  )

  return (
    <>
      <TransferDialog
        title={title}
        icon={icon}
        step={step}
        tone={failed ? 'danger' : warning ? 'warning' : 'normal'}
        onClose={close}
        closeLabel={running ? 'Hide import progress' : 'Close dialog'}
        footer={footer}
      >
        {showTarget && (
          <>
            <ImportSteps active={step === 'select' ? 0 : config ? 1 : 2} bson={bson} />
            <ImportTarget connection={sourceConnection} readOnly={readOnly} connected={connected} />
            {blocked && <TransferMessage tone="warning">
              {readOnly ? 'This connection is read-only. Imports are disabled.' : 'Reconnect before importing.'}
            </TransferMessage>}
          </>
        )}
        {step === 'select' && (
          <>
            <div className="transfer-source">
              <span className="dialog-mark"><FolderOpen size={19} /></span>
              <strong>Select a file to import</strong>
              <p className="transfer-caption">JSON, NDJSON, CSV, ZIP{tool && ' or BSON (.archive)'}</p>
              {tool && (
                <button className="btn btn-secondary" onClick={() => choose(true)} disabled={loading || blocked} title="Import a folder of .archive files with mongorestore">
                  <FolderOpen size={15} />Select Folder...
                </button>
              )}
              {tool === false && <p className="transfer-caption">BSON archives require mongorestore.</p>}
            </div>
            {bson && (
              <>
                <div className="transfer-file">
                  <FileArchive size={16} />
                  <strong className="transfer-name" title={path}>{fileName(path)}</strong>
                  <span className="transfer-caption ml-auto">mongorestore</span>
                </div>
                {archives.length > 0 ? (
                  <>
                    <SelectActions
                      count={selectedCount + ' of ' + archives.length + ' archives'}
                      selectAll={() => setSelectedFiles(new Set(archives.map(entry => entry.name)))}
                      deselectAll={() => setSelectedFiles(new Set())}
                    />
                    <div className="transfer-list">
                      {archives.map(entry => {
                        const scan = scans.get(entry.name)
                        return (
                          <div key={entry.name}>
                            <CollectionRow
                              icon={FileArchive}
                              name={entry.name}
                              checked={selectedFiles.has(entry.name)}
                              onChange={event => {
                                const files = new Set(selectedFiles)
                                if (event.target.checked) files.add(entry.name)
                                else files.delete(entry.name)
                                setSelectedFiles(files)
                              }}
                              metadata={formatBytes(entry.size)}
                            />
                            <div className="transfer-caption pl-9 pr-3 pb-2">
                              {!scan && 'Scanning...'}
                              {scan?.error && <p className="text-error">{scan.error}</p>}
                              {scan?.preview?.databases.map(item => (
                                <p key={item.name}>{item.name} · {item.collections.map(coll => coll.name).join(', ')}</p>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </>
                ) : !scans.has(path) ? <TransferLoading>Scanning archive...</TransferLoading>
                  : scans.get(path)?.error ? <TransferMessage tone="danger">{scans.get(path)?.error}</TransferMessage>
                  : <p className="transfer-caption">{archiveTree.length} database{archiveTree.length === 1 ? '' : 's'} · {archiveTree.reduce((sum, item) => sum + item.collections.length, 0)} collections</p>}
              </>
            )}
          </>
        )}
        {config && (
          <div className="transfer-file">
            {bson ? <FileArchive size={16} /> : csv ? <FileSpreadsheet size={16} /> : <FileJson size={16} />}
            <div className="min-w-0">
              <strong className="transfer-name block" title={path}>{fileName(path)}</strong>
              <div className="transfer-caption">
                {bson && <span>mongorestore {tool && tool.mongorestoreVersion}</span>}
                {bson && archives.length > 0 && <span>{selectedCount} selected</span>}
                {csv && <>
                  <span>CSV</span>
                  <span>{(csv.totalRows + (hasHeaders ? 0 : 1)).toLocaleString()} rows</span>
                  <span>{csv.headers.length} columns</span>
                </>}
                {json && <>
                  <span>{json.format === 'ndjson' ? 'NDJSON' : 'JSON Array'}</span>
                  <span>{json.documentCount.toLocaleString()} documents</span>
                </>}
              </div>
            </div>
            {(json || csv) && <span className="transfer-caption ml-auto shrink-0">{formatBytes((json || csv)!.fileSize)}</span>}
          </div>
        )}
        {step === 'bsonConfigure' && (
          <>
            <ArchiveSelection databases={archiveTree} selection={selection} onSelect={setSelection} />
            <p className="transfer-caption">Restore to the original database and collection names on {connectionName}.</p>
            <label className="transfer-checkbox">
              <input type="checkbox" checked={dropping} onChange={event => setMode(event.target.checked ? 'override' : 'skip')} />
              Drop existing collections before import
            </label>
            {dropping && <TransferMessage tone="danger">Target collections will be permanently deleted before importing.</TransferMessage>}
          </>
        )}
        {step === 'configure' && (
          <>
            <div className="transfer-pair">
              <label className="transfer-field">
                <span>Target Database</span>
                <input
                  list="target-db-list"
                  className="input w-full"
                  value={db}
                  onChange={event => { setDb(event.target.value); setCollection(''); setCollections([]) }}
                  placeholder="Type or select database..."
                />
                <datalist id="target-db-list">
                  {databases.map(name => <option key={name} value={name} />)}
                </datalist>
              </label>
              <label className="transfer-field">
                <span>Target Collection</span>
                <input
                  list="target-coll-list"
                  className="input w-full"
                  value={collection}
                  onChange={event => setCollection(event.target.value)}
                  placeholder="Type or select collection..."
                />
                <datalist id="target-coll-list">
                  {collections.map(name => <option key={name} value={name} />)}
                </datalist>
              </label>
            </div>
            {csv && (
              <>
                <div className="flex items-end flex-wrap gap-4">
                  <div className="grow"><CsvDelimiter value={csv.delimiter} onChange={changeDelimiter} busy={loading} /></div>
                  <label className="transfer-checkbox h-8">
                    <input type="checkbox" checked={hasHeaders} onChange={event => setHasHeaders(event.target.checked)} />
                    First row is header
                  </label>
                  <label className="transfer-checkbox h-8">
                    <input type="checkbox" checked={inferTypes} onChange={event => setInferTypes(event.target.checked)} />
                    Infer types
                  </label>
                </div>
                {loading ? <TransferLoading>Reading columns…</TransferLoading> : <CsvSample preview={csv} hasHeaders={hasHeaders} />}
              </>
            )}
            {json?.sampleDoc && (
              <div className="transfer-field">
                <span>Sample Document</span>
                <pre className="transfer-sample" tabIndex={0}>{json.sampleDoc}</pre>
              </div>
            )}
            <ImportModeOptions
              value={mode}
              onChange={setMode}
              warning={'Drops ' + (db && collection ? target : 'the target collection') + ' before importing. This cannot be undone.'}
            />
          </>
        )}
        {error && <TransferMessage tone="danger">{error}</TransferMessage>}
        {step === 'previewing' && (
          <>
            <TransferLoading>Analyzing changes...</TransferLoading>
            <p className="transfer-caption text-center">Preview only · No data changed</p>
          </>
        )}
        {step === 'preview' && preview && (
          <ImportSummary
            report={{ connection: connectionName, source: path, target, action, result: preview }}
            preview
            warning={dropping ? 'The import will drop ' + target + ' and replace it with the file contents.' : undefined}
          />
        )}
        {running && (
          <TransferProgress
            direction="import"
            source={path}
            target={bson ? [connectionName, transfer.progress?.database, transfer.progress?.collection].filter(Boolean).join(' / ') : connectionName + ' / ' + target}
            startedAt={transfer.startedAt}
            data={transfer.progress}
            status={bson ? 'Restoring from ' + fileName(path) + '...' : 'Importing documents'}
            paused={transfer.paused}
            eta={transfer.eta}
          />
        )}
        {summary && transfer.report && (
          <>
            {!bson && <strong className="transfer-name" title={connectionName}>{connectionName}</strong>}
            <ImportSummary report={transfer.report} detail={bson && !!transfer.report.result?.databases?.length} />
          </>
        )}
      </TransferDialog>

      <TransferConfirm
        protection={protection}
        open={confirming && !blocked}
        title={bson ? 'Drop & Import' : 'Override Collection'}
        message={(
          <div className="space-y-3 [overflow-wrap:anywhere]">
            <p className="font-medium">{connectionName}</p>
            {bson ? (
              <>
                <p>Selected collections will be dropped before importing. Existing data in those collections will be permanently deleted.</p>
                <ul className="max-h-40 overflow-y-auto">{names.map(name => <li key={name}>{name}</li>)}</ul>
              </>
            ) : (
              <>
                <p>This will drop the collection <strong>{target}</strong> and replace it with data from {fileName(path)}.</p>
                {!!preview?.documentsDropped && <p>{preview.documentsDropped.toLocaleString()} documents will be permanently deleted.</p>}
              </>
            )}
            <p className="text-error">This action cannot be undone.</p>
          </div>
        )}
        confirmLabel="Drop & Import"
        danger
        onConfirm={execute}
        onCancel={() => setConfirming(false)}
      />
    </>
  )
}
