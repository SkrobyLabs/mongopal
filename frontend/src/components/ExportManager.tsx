import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDownUp, Ban, Check, CircleAlert, Clock3, Download, FolderOpen, Pause, Play, TriangleAlert, Upload, X,
} from 'lucide-react'
import { useExportQueue, type TransferEntry, type CompletedExport } from './contexts/ExportQueueContext'
import { useNotification } from './NotificationContext'
import { Elapsed, ProgressBar } from './transfers/TransferProgress'
import { TransferConfirm, TransferDialog } from './transfers/TransferDialog'
import { CancelExportDialog } from './transfers/CancelExportDialog'
import { ImportSummary } from './transfers/ImportSummary'
import { fileName, transferError, type ImportReport } from './transfers/transferUtils'

interface GoApp {
  RevealInFinder?: (filePath: string) => Promise<void>
  CancelImport?: () => void
  PauseExport?: () => void
  ResumeExport?: () => void
  PauseImport?: () => void
  ResumeImport?: () => void
}

const getGo = (): GoApp | undefined =>
  (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App

function formatTimeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return minutes + 'm ago'
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + 'h ago'
  return Math.floor(hours / 24) + 'd ago'
}

function phaseLabel(entry: TransferEntry) {
  if (entry.paused) return 'Paused'
  switch (entry.phase) {
    case 'queued': return 'Queued'
    case 'starting': return 'Starting…'
    case 'writing': return 'Writing'
    case 'finalizing': return 'Finalizing'
    case 'complete': return 'Completed'
    case 'error': return 'Failed'
    case 'cancelled': return 'Cancelled'
    case 'importing': return 'Importing'
    default: return 'Exporting'
  }
}

const outcomes = {
  success: { icon: Check, color: 'text-primary', label: 'Completed' },
  partial: { icon: TriangleAlert, color: 'text-warning', label: 'Partially completed' },
  failed: { icon: CircleAlert, color: 'text-error', label: 'Failed' },
  cancelled: { icon: Ban, color: 'text-text-muted', label: 'Cancelled' },
}

function entryLabel(entry: TransferEntry) {
  return entry.direction === 'export' && entry.filePath ? fileName(entry.filePath) : entry.label
}

function ActiveTransfer({
  entry, onOpen, onCancel, multiple, pausingAll,
}: {
  entry: TransferEntry
  onOpen: () => void
  onCancel: () => void
  multiple: boolean
  pausingAll: boolean
}) {
  const exporting = entry.direction === 'export'
  const queued = entry.phase === 'queued'
  const Icon = queued ? Clock3 : exporting ? Upload : Download
  const docs = exporting ? entry.current : entry.processedDocs
  const showDocs = !exporting || entry.type !== 'bson'
  const items = 'itemTotal' in entry && entry.itemTotal > 0 && entry.itemIndex > 0
    ? entry.itemIndex + '/' + entry.itemTotal + ' ' + (entry.itemTotal > 1 ? 'items' : 'item') : ''
  const namespace = 'collection' in entry ? entry.database + '.' + entry.collection : entry.currentItem || entry.database
  const label = entryLabel(entry)
  const cancellation = queued ? 'Remove from queue' : multiple ? 'Cancel all running exports' : 'Cancel ' + entry.direction
  const pause = (entry.paused ? 'Resume' : 'Pause') + (pausingAll ? ' all supported exports' : '')
  const percent = entry.progress > 0 || (entry.direction === 'export' && entry.total > 0) || (entry.totalDocs ?? 0) > 0
    ? entry.progress : undefined
  const toggle = () => {
    const go = getGo()
    if (exporting) return entry.paused ? go?.ResumeExport?.() : go?.PauseExport?.()
    return entry.paused ? go?.ResumeImport?.() : go?.PauseImport?.()
  }
  return (
    <article className="transfer-card">
      <div className="transfer-card-head">
        <Icon size={15} />
        {entry.modalOpener ? (
          <button className="transfer-name" title={entry.label} onClick={onOpen}>{label}</button>
        ) : (
          <strong className="transfer-name" title={exporting ? entry.filePath || entry.label : entry.label}>{label}</strong>
        )}
        <span className="ml-auto" />
        {queued && <span className="transfer-caption">Queued</span>}
        {!queued && entry.supportsPause && (
          <button className="icon-btn" title={pause} aria-label={pause} onClick={toggle}>
            {entry.paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
        )}
        <button className="icon-btn hover:text-error" title={cancellation} aria-label={cancellation} onClick={onCancel}>
          <X size={15} />
        </button>
      </div>
      {!queued && (
        <div className="transfer-card-body">
          <div className="transfer-inline">
            <span className={entry.paused ? 'text-warning' : ''}>{phaseLabel(entry)}</span>
            <span className="transfer-name transfer-caption" title={namespace}>{namespace}</span>
            {percent != null && <strong className="ml-auto">{percent}%</strong>}
          </div>
          <ProgressBar label={entry.label} value={percent} paused={entry.paused} />
          <div className="transfer-inline transfer-caption">
            {items && <span>{items}</span>}
            {showDocs && docs > 0 && <span title={entry.totalDocs ? entry.totalDocs.toLocaleString() + ' total' : undefined}>{docs.toLocaleString()} docs</span>}
            <span className="ml-auto"><Elapsed start={entry.startedAt} /></span>
          </div>
        </div>
      )}
    </article>
  )
}

function HistoryEntry({ entry, onOpen }: { entry: CompletedExport, onOpen: () => void }) {
  const { notify } = useNotification()
  const { icon: Icon, color, label } = outcomes[entry.outcome || 'success']
  const exporting = entry.direction === 'export'
  const name = exporting && entry.filePath ? fileName(entry.filePath) : entry.label
  const docs = entry.processedDocs ? ' - ' + entry.processedDocs.toLocaleString() + ' docs' : ''
  const reveal = async () => {
    if (!entry.filePath) return
    try {
      await getGo()?.RevealInFinder?.(entry.filePath)
    } catch (err) {
      notify.error('Could not show file: ' + transferError(err))
    }
  }
  return (
    <article className="transfer-card">
      <div className="transfer-card-head">
        <Icon size={16} className={color} />
        {entry.modalOpener || entry.report ? (
          <button className="transfer-name" onClick={onOpen} title={entry.label}>{name}</button>
        ) : (
          <strong className="transfer-name" title={entry.filePath || entry.label}>{name}</strong>
        )}
      </div>
      <div className="transfer-card-body">
        <span className="transfer-caption">{label} {entry.direction}{docs} - {formatTimeAgo(entry.completedAt)}</span>
        {exporting && (
          <span className="transfer-caption select-text">
            {entry.type === 'zip' || entry.type === 'bson' ? entry.label : entry.database + '.' + entry.collection}
          </span>
        )}
        {entry.error && <p className="text-error select-text">{entry.error}</p>}
        {entry.warnings?.map((warning, i) => <p key={i} className="text-warning select-text">{warning}</p>)}
        {exporting && entry.filePath && (entry.outcome === 'success' || entry.outcome === 'partial' || !entry.outcome) && (
          <button className="btn btn-ghost justify-self-start" onClick={reveal} title="Show in folder">
            <FolderOpen size={15} />Show in folder
          </button>
        )}
      </div>
    </article>
  )
}

interface ExportManagerProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export default function ExportManager({ open: controlled, onOpenChange }: ExportManagerProps): React.ReactElement {
  const { allTransfers, exports, imports, completedExports, getLeadingExport, cancelExport, cancelAllExports, clearHistory, activeCount, queuedCount } = useExportQueue()
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlled ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const [cancel, setCancel] = useState<TransferEntry | 'all'>()
  const [report, setReport] = useState<ImportReport>()
  const manager = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const leading = getLeadingExport() || imports[0] || exports[0]
  const active = exports.filter(entry => entry.phase !== 'queued')
  const pausable = active.filter(entry => entry.supportsPause)
  const hasWork = !!(allTransfers.length || completedExports.length)
  const close = () => {
    setOpen(false)
    returnFocus.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    returnFocus.current = document.activeElement as HTMLElement
    closeButton.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open || cancel) return
    const outside = (event: MouseEvent) => {
      if (manager.current?.contains(event.target as Node)) return
      if ((event.target as Element).closest?.('[aria-controls="transfer-manager"]')) return
      setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        returnFocus.current?.focus()
      }
    }
    window.addEventListener('keydown', escape)
    document.addEventListener('mousedown', outside)
    return () => {
      window.removeEventListener('keydown', escape)
      document.removeEventListener('mousedown', outside)
    }
  }, [open, setOpen, cancel])

  useEffect(() => {
    if (!report) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReport(undefined)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [report])

  const reopen = (entry: TransferEntry | CompletedExport) => {
    close()
    if ('report' in entry && entry.report && (!entry.modalOpener || !entry.report.canReopen?.())) setReport(entry.report)
    else entry.modalOpener?.()
  }

  const cancelEntry = (entry: TransferEntry) => {
    if (entry.phase === 'queued') cancelExport(entry.id)
    else setCancel(entry)
  }
  const cancelLive = cancel && cancel !== 'all' && allTransfers.some(entry => entry.id === cancel.id)

  useEffect(() => {
    if (cancel && (cancel === 'all' ? !exports.length : !cancelLive)) setCancel(undefined)
  }, [cancel, cancelLive, exports.length])

  return (
    <>
      <button
        className="transfer-indicator"
        title="Transfer manager"
        aria-expanded={open}
        aria-controls="transfer-manager"
        onClick={() => setOpen(!open)}
      >
        <span className="sr-only">Transfer manager</span>
        <ArrowDownUp size={14} className={leading ? 'text-primary' : ''} />
        {leading && (
          <>
            <span className="transfer-name">{entryLabel(leading)}</span>
            {leading.paused ? <span className="text-warning">Paused</span>
              : leading.progress > 0 ? <span className="text-primary">{leading.progress}%</span>
              : <span>{phaseLabel(leading)}</span>}
            {allTransfers.length > 1 && <span>+{allTransfers.length - 1}</span>}
          </>
        )}
      </button>
      {open && createPortal(
        <aside className="transfer-manager" id="transfer-manager" aria-label="Transfer manager" ref={manager}>
          <header className="dialog-header">
            <span className="dialog-mark"><ArrowDownUp size={16} /></span>
            <h2 className="dialog-title">Transfer manager</h2>
            <button ref={closeButton} className="icon-btn ml-auto" aria-label="Close transfer manager" onClick={close}>
              <X size={16} />
            </button>
          </header>
          <div className="transfer-manager-list">
            {!!allTransfers.length && (
              <>
                <div className="transfer-inline">
                  <strong>In progress</strong>
                  <span className="transfer-caption ml-auto">
                    {activeCount} active{queuedCount > 0 ? ', ' + queuedCount + ' queued' : ''}
                  </span>
                </div>
                {active.length > 1 && <p className="transfer-caption">Pause and Cancel apply to all running exports that support them.</p>}
                {allTransfers.map(entry => (
                  <ActiveTransfer
                    key={entry.id}
                    entry={entry}
                    multiple={entry.direction === 'export' && active.length > 1}
                    pausingAll={entry.direction === 'export' && pausable.length > 1}
                    onOpen={() => reopen(entry)}
                    onCancel={() => cancelEntry(entry)}
                  />
                ))}
              </>
            )}
            {!!completedExports.length && (
              <>
                <strong>History</strong>
                {completedExports.map(entry => <HistoryEntry key={entry.id} entry={entry} onOpen={() => reopen(entry)} />)}
              </>
            )}
            {!hasWork && (
              <div className="flex flex-col items-center py-8 gap-2">
                <span className="dialog-mark"><ArrowDownUp size={16} /></span>
                <strong>No transfers yet</strong>
                <p className="transfer-caption">Exports and imports will appear here.</p>
              </div>
            )}
          </div>
          {(exports.length > 1 || !!completedExports.length) && (
            <footer className="dialog-footer">
              {exports.length > 1 && (
                <button className="btn btn-ghost transfer-cancel mr-auto" onClick={() => setCancel('all')}>Cancel all exports</button>
              )}
              {!!completedExports.length && <button className="btn btn-ghost" onClick={clearHistory}>Clear history</button>}
            </footer>
          )}
        </aside>,
        document.body
      )}
      {cancel && cancel !== 'all' && cancel.direction === 'export' && (
        <CancelExportDialog
          open={!!cancelLive}
          count={active.length}
          destination={cancel.filePath || cancel.label}
          onConfirm={() => { cancelExport(cancel.id); setCancel(undefined) }}
          onCancel={() => setCancel(undefined)}
        />
      )}
      {cancel === 'all' && (
        <TransferConfirm
          open
          title="Cancel all exports?"
          message={'Stop all ' + active.length + ' running exports and remove ' + queuedCount + ' queued jobs? Imports will continue.'}
          confirmLabel="Cancel all exports"
          cancelLabel="Keep exports"
          danger
          onConfirm={() => { cancelAllExports(); setCancel(undefined) }}
          onCancel={() => setCancel(undefined)}
        />
      )}
      {cancel && cancel !== 'all' && cancel.direction === 'import' && (
        <TransferConfirm
          open={!!cancelLive}
          title="Cancel import?"
          message={'Stop ' + cancel.label + '? Any changes already made remain in the database.'}
          confirmLabel="Cancel import"
          cancelLabel="Continue import"
          danger
          onConfirm={() => { getGo()?.CancelImport?.(); setCancel(undefined) }}
          onCancel={() => setCancel(undefined)}
        />
      )}
      {report && (
        <TransferDialog
          title="Import results"
          icon={Download}
          onClose={() => setReport(undefined)}
          footer={<button className="btn btn-primary" onClick={() => setReport(undefined)}>Done</button>}
        >
          <strong>{report.connection}</strong>
          <ImportSummary report={report} detail />
        </TransferDialog>
      )}
    </>
  )
}
