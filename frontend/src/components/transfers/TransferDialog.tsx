import { useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight, Check, ChevronRight, CircleAlert, File, FolderOpen, Info, LoaderCircle,
  LockKeyhole, Server, ShieldCheck, TriangleAlert, Unplug, X, type LucideIcon,
} from 'lucide-react'
import { fileName } from './transferUtils'
import ConfirmDialog, { type ConfirmDialogProps } from '../ConfirmDialog'
import './transfers.css'

// Keep the confirmation after its portaled parent in keyboard and reading order.
export function TransferConfirm(props: ConfirmDialogProps) {
  return createPortal(<ConfirmDialog {...props} />, document.body)
}

interface TransferDialogProps {
  title: string
  icon: LucideIcon
  onClose?: () => void
  closeLabel?: string
  children: ReactNode
  footer: ReactNode
  step?: string
  tone?: 'normal' | 'danger' | 'warning'
}

export function TransferDialog({
  title, icon: Icon, onClose, closeLabel = 'Close', children, footer, step, tone = 'normal',
}: TransferDialogProps): React.ReactElement {
  const headingId = useId()
  return createPortal(
    <div className="dialog-backdrop transfer-backdrop">
      <section role="dialog" aria-modal="true" aria-labelledby={headingId} className="dialog-panel transfer-dialog">
        <header className="dialog-header">
          <span className="dialog-mark" data-tone={tone}><Icon size={16} /></span>
          <h2 className="dialog-title" id={headingId}>{title}</h2>
          {onClose && (
            <button className="icon-btn ml-auto" onClick={onClose} title={closeLabel} aria-label={closeLabel}>
              <X size={16} />
            </button>
          )}
        </header>
        <div key={step} className="transfer-body">{children}</div>
        <footer className="dialog-footer">{footer}</footer>
      </section>
    </div>,
    document.body
  )
}

export function ImportSteps({ active, bson = false }: { active: number, bson?: boolean }) {
  const labels = bson ? ['Source', 'Options', 'Restore'] : ['Source', 'Options', 'Preview', 'Import data']
  return (
    <ol className="transfer-steps" aria-label="Import steps">
      {labels.map((label, i) => (
        <li key={label} aria-current={i === active ? 'step' : undefined}>
          {i > 0 && <ChevronRight size={13} />}
          {i < active ? <Check size={13} aria-label="Completed" /> : <b>{i + 1}</b>}
          {label}
        </li>
      ))}
    </ol>
  )
}

export function TransferMessage({
  tone = 'info', children,
}: { tone?: 'info' | 'success' | 'warning' | 'danger', children: ReactNode }) {
  const Icon = { info: Info, success: Check, warning: TriangleAlert, danger: CircleAlert }[tone]
  return (
    <div className="transfer-message" data-tone={tone} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={16} />
      <div>{children}</div>
    </div>
  )
}

export function TransferLoading({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-5 text-text-muted">
      <LoaderCircle size={16} className="motion-safe:animate-spin text-primary" />
      {children}
    </div>
  )
}

interface ImportAccess {
  readOnly?: boolean
  connected?: boolean
}

export function ImportTarget({
  connection, readOnly = false, connected = true,
}: ImportAccess & { connection: string }) {
  const Access = !connected ? Unplug : readOnly ? LockKeyhole : ShieldCheck
  return (
    <div className="transfer-target">
      <Server size={15} />
      <strong className="transfer-name" title={connection}>{connection}</strong>
      <span className={readOnly || !connected ? 'text-warning' : 'text-text-muted'}>
        <Access size={14} />
        {!connected ? 'Disconnected' : readOnly ? 'Read-only' : 'Read & write'}
      </span>
    </div>
  )
}

export function TransferRoute({
  source, target, extra,
}: { source: string, target: string, extra?: ReactNode }) {
  return (
    <div className="transfer-route">
      <File size={15} />
      <span className="transfer-name" title={source}>{fileName(source)}</span>
      <ArrowRight size={15} />
      <strong className="transfer-name" title={target}>{target}</strong>
      {extra && <span className="transfer-caption ml-auto">{extra}</span>}
    </div>
  )
}

export function DestinationPicker({
  path, onBrowse, busy, hint,
}: { path: string, onBrowse: () => void, busy: boolean, hint?: ReactNode }) {
  return (
    <div className="transfer-field">
      <div className="flex items-center justify-between gap-2">
        <span>Destination</span>
        {hint && <span className="transfer-caption">{hint}</span>}
      </div>
      <button className="transfer-picker" onClick={onBrowse} disabled={busy} title={path || 'Choose location...'}>
        <FolderOpen size={15} />
        {path ? <span className="transfer-name" title={path}>{fileName(path)}</span> : (
          <span className="text-text-muted">Choose location...</span>
        )}
        <span className="ml-auto text-primary font-medium">{busy ? 'Opening...' : 'Browse...'}</span>
      </button>
      {path && <p className="transfer-caption select-text truncate" title={path}>{path}</p>}
    </div>
  )
}

export function CsvDelimiter({ value, onChange, busy }: {
  value: string
  onChange: (value: string) => void
  busy?: boolean
}) {
  return (
    <label className="transfer-field">
      <span>Delimiter</span>
      <select className="input w-full" value={value} disabled={busy} onChange={event => onChange(event.target.value)}>
        <option value=",">Comma (,)</option>
        <option value=";">Semicolon (;)</option>
        <option value={'\t'}>Tab</option>
        <option value="|">Pipe (|)</option>
      </select>
    </label>
  )
}
