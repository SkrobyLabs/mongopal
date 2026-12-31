import { useEffect, useState, type ReactNode } from 'react'
import { Clock3, File, Layers, Pause, Play } from 'lucide-react'
import { TransferMessage } from './TransferDialog'
import { elapsedTime, fileName, overallPercent, percent, progressItems, type TransferProgressData } from './transferUtils'

export function ProgressBar({ label, value, paused }: { label: string, value?: number, paused?: boolean }) {
  return (
    <div
      className="transfer-progress-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      data-paused={paused}
    >
      <div style={value == null ? undefined : { width: value + '%' }} />
    </div>
  )
}

export function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])
  return <span>{elapsedTime(Math.max(0, Math.floor((now - start) / 1000)))} elapsed</span>
}

export function TransferProgress({
  direction, data, source, target, startedAt, status, eta, paused, overall, multi = false,
}: {
  direction: 'import' | 'export'
  data?: TransferProgressData | null
  source: string
  target: string
  startedAt: number
  status: ReactNode
  eta?: string | null
  paused: boolean
  overall?: number
  multi?: boolean
}) {
  const exporting = direction === 'export'
  const hasTotal = (data?.total ?? 0) > 0
  const hasOverall = (data?.totalDocs ?? 0) > 0
  const items = progressItems(data ?? {})
  const currentItem = [data?.database, data?.collection].filter(Boolean).join('.')
  const overallKnown = hasOverall || (items.total > 1 ? !!items.index : hasTotal)
  const value = overallKnown ? overall ?? overallPercent(data ?? {}) : undefined
  const current = hasOverall || items.total > 1 ? data?.processedDocs : data?.current
  const total = hasOverall || items.total > 1 ? data?.totalDocs : data?.total
  const showItem = multi && currentItem && data?.phase !== 'finalizing'
  const filename = exporting ? target : source
  return (
    <>
      {paused && <TransferMessage tone="warning">{exporting ? 'Export paused' : 'Import paused'}</TransferMessage>}
      {showItem && (
        <div className="transfer-current">
          <div className="transfer-inline">
            <Layers size={15} />
            <strong className="transfer-name" title={currentItem}>{currentItem}</strong>
            {hasTotal && (
              <span className="transfer-caption ml-auto">
                {(data?.current ?? 0).toLocaleString()} / {data?.total?.toLocaleString()} docs
              </span>
            )}
          </div>
          {hasTotal && <ProgressBar label="Current collection" value={percent(data?.current ?? 0, data?.total ?? 0)} paused={paused} />}
        </div>
      )}
      <div className="transfer-progress">
        <div className="transfer-inline">
          <strong>{multi ? 'Overall Progress' : status}</strong>
          {multi && <span className="transfer-caption">{status}</span>}
          {value != null && <strong className="transfer-percent">{value}%</strong>}
        </div>
        <ProgressBar label="Overall Progress" value={value} paused={paused} />
        <div className="transfer-inline transfer-caption">
          {total && total > 0 ? (
            <span>{(current ?? 0).toLocaleString()} / {total.toLocaleString()} documents</span>
          ) : (current ?? 0) > 0 && !multi ? (
            <span>{current?.toLocaleString()} documents</span>
          ) : null}
          <span className="transfer-inline ml-auto">
            {!paused && eta && <span className="text-primary">{eta} left</span>}
            <Clock3 size={13} />
            <Elapsed start={startedAt} />
          </span>
        </div>
      </div>
      <dl className="transfer-details">
        <div>
          <dt><Layers size={15} />{exporting ? 'Source' : 'Target'}</dt>
          <dd>{exporting ? source : target}</dd>
        </div>
        <div>
          <dt><File size={15} />{exporting ? 'Destination' : 'Source'}</dt>
          <dd title={filename}>{fileName(filename)}</dd>
        </div>
      </dl>
    </>
  )
}

export function ProgressActions({
  direction, paused, onTogglePause, onCancel, onHide, cancelLabel = 'Cancel', pausingAll = false,
}: {
  direction: 'export' | 'import'
  paused: boolean
  onTogglePause?: () => void
  onCancel: () => void
  onHide?: () => void
  cancelLabel?: string
  pausingAll?: boolean
}) {
  return (
    <>
      <button className="btn btn-ghost transfer-cancel mr-auto" onClick={onCancel}>{cancelLabel}</button>
      {onTogglePause && (
        <button
          className="btn btn-secondary"
          onClick={onTogglePause}
          title={(paused ? 'Resume ' : 'Pause ') + (pausingAll ? 'all supported exports' : direction)}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {paused ? 'Resume' : 'Pause'}{pausingAll && ' all'}
        </button>
      )}
      {!paused && onHide && (
        <button className="btn btn-primary" onClick={onHide} title="Hide this dialog and continue in background">
          Hide
        </button>
      )}
    </>
  )
}
