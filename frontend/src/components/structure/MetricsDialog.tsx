import { useEffect, useId, type ReactNode } from 'react'
import { RefreshCw, X, type LucideIcon } from 'lucide-react'
import { CopyButton, LoadError, Loading } from './Controls'
import { formatBytes } from './useInspection'

export function Bytes({ value }: { value: number }) {
  return (
    <span title={Number.isFinite(value) ? `${value.toLocaleString()} B` : undefined}>
      {formatBytes(value)}
    </span>
  )
}

export function MetricGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="structure-metric-group">
      <h3 className="eyebrow">{title}</h3>
      <dl>{children}</dl>
    </section>
  )
}

export function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="structure-metric">
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  )
}

interface MetricsProps {
  title: string
  target: string
  icon: LucideIcon
  copyLabel: string
  copyContent?: () => string
  onClose: () => void
  refresh: () => void
  loading: boolean
  error?: string
  children: ReactNode
  modes?: ReactNode
}

export function MetricsDialog({
  title,
  target,
  icon: Icon,
  onClose,
  refresh,
  copyLabel,
  copyContent,
  loading,
  error,
  children,
  modes,
}: MetricsProps) {
  const heading = useId()
  const subject = useId()
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])

  return (
    <div className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center p-6 pt-9">
      <section
        className={`dialog-panel structure-metrics ${modes ? 'structure-server' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        aria-describedby={subject}
      >
        <header className="dialog-header">
          <span className="dialog-mark">
            <Icon size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="dialog-title" id={heading}>
              {title}
            </h2>
            <p className="truncate text-xs text-text-muted select-text" title={target} id={subject}>
              {target}
            </p>
          </div>
          {modes}
          <button
            className="icon-btn structure-icon"
            onClick={onClose}
            aria-label={`Dismiss ${title}`}
          >
            <X size={16} />
          </button>
        </header>
        <div
          className="structure-metrics-body select-text"
          role="region"
          tabIndex={0}
          aria-label={title + ' details'}
          aria-busy={loading}
        >
          {loading ? (
            <Loading>Loading…</Loading>
          ) : error ? (
            <LoadError error={error} retry={refresh} />
          ) : (
            children
          )}
        </div>
        <footer className="dialog-footer">
          {copyContent && <CopyButton label={copyLabel} content={copyContent} />}
          <div className="flex-1" />
          {!error && (
            <button className="btn btn-secondary" onClick={refresh} disabled={loading}>
              <RefreshCw size={15} /> Refresh
            </button>
          )}
          <button className="btn btn-primary" data-dialog-initial onClick={onClose}>
            Close
          </button>
        </footer>
      </section>
    </div>
  )
}
