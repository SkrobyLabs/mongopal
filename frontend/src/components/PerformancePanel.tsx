import { useEffect, useRef, useState } from 'react'
import { Activity, Clock3, LoaderCircle, Pause, Play, TriangleAlert } from 'lucide-react'
import type { WailsAppBindings } from '../types/wails'
import PreferencesDialog from './PreferencesDialog'

export type PerformanceMetrics = NonNullable<Awaited<ReturnType<WailsAppBindings['GetPerformanceMetrics']>>>

export interface PerformancePanelProps {
  onClose: () => void
}

const intervals = [500, 1000, 1500, 3000, 5000]
const historySize = 60

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return Number((bytes / Math.pow(1024, index)).toFixed(2)) + ' ' + units[index]
}

function formatNanoseconds(ns: number): string {
  if (ns < 1000) return ns + ' ns'
  if (ns < 1e6) return (ns / 1000).toFixed(2) + ' µs'
  if (ns < 1e9) return (ns / 1e6).toFixed(2) + ' ms'
  return (ns / 1e9).toFixed(2) + ' s'
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const parts = []
  if (days) parts.push(days + 'd')
  if (hours) parts.push(hours + 'h')
  if (minutes) parts.push(minutes + 'm')
  parts.push(seconds % 60 + 's')
  return parts.join(' ')
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const span = Math.max(...values) - min
  const points = values.map((value, i) => {
    const x = i * 60 / (values.length - 1)
    const y = span ? 17 - (value - min) / span * 14 : 10
    return x + ',' + y
  })
  return (
    <svg width="60" height="20" viewBox="0 0 60 20" preserveAspectRatio="none" className="text-primary" aria-hidden="true">
      <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function Metrics({ history }: { history: PerformanceMetrics[] }) {
  const metrics = history[history.length - 1]
  return (
    <>
      <dl className="performance-highlights">
        <div>
          <dt>Heap Used</dt>
          <dd title={metrics.heapAlloc.toLocaleString() + ' B'}>
            {formatBytes(metrics.heapAlloc)}<Sparkline values={history.map(item => item.heapAlloc)} />
          </dd>
        </div>
        <div>
          <dt>Goroutines</dt>
          <dd>{metrics.goroutines.toLocaleString()}<Sparkline values={history.map(item => item.goroutines)} /></dd>
        </div>
        <div>
          <dt>Active connections</dt>
          <dd>{metrics.activeConnections.toLocaleString()}</dd>
        </div>
      </dl>
      <dl className="performance-rows settings-group">
        {([
          ['Heap from OS', metrics.heapSys],
          ['Heap in use', metrics.heapInuse],
          ['Stack in use', metrics.stackInuse],
          ['System memory', metrics.sys],
          ['Total allocated (cumulative)', metrics.totalAllocated],
        ] as const).map(([label, bytes]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd title={bytes.toLocaleString() + ' B'}>{formatBytes(bytes)}</dd>
          </div>
        ))}
        <div><dt>GC cycles</dt><dd>{metrics.numGC.toLocaleString()}</dd></div>
        <div>
          <dt>Last GC pause</dt>
          <dd title={metrics.lastGCPauseNs.toLocaleString() + ' ns'}>
            <Sparkline values={history.map(item => item.lastGCPauseNs)} />
            {formatNanoseconds(metrics.lastGCPauseNs)}
          </dd>
        </div>
      </dl>
    </>
  )
}

export default function PerformancePanel({ onClose }: PerformancePanelProps) {
  const [history, setHistory] = useState<PerformanceMetrics[]>([])
  const [paused, setPaused] = useState(false)
  const [interval, setIntervalMs] = useState(1500)
  const [error, setError] = useState('')
  const [gcError, setGCError] = useState('')
  const [collecting, setCollecting] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const lastRefresh = useRef(refresh)
  const latest = history[history.length - 1]

  useEffect(() => {
    // Force GC takes one fresh reading even when periodic sampling is paused.
    if (paused && lastRefresh.current === refresh) return
    lastRefresh.current = refresh
    let active = true
    let pending = false
    async function sample() {
      if (pending) return
      pending = true
      try {
        const data = await window.go?.main?.App?.GetPerformanceMetrics?.()
        if (!active) return
        if (!data) throw new Error('Performance metrics are unavailable.')
        setHistory(previous => [...previous, data].slice(-historySize))
        setError('')
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : typeof err === 'string' ? err : 'Could not load metrics.')
      } finally {
        pending = false
      }
    }
    void sample()
    const timer = paused ? undefined : setInterval(sample, interval)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [paused, interval, refresh])

  async function forceGC() {
    const app = window.go?.main?.App
    if (!app?.ForceGC || collecting) return
    setCollecting(true)
    setGCError('')
    try {
      await app.ForceGC()
      setRefresh(value => value + 1)
    } catch {
      setGCError('Could not trigger garbage collection.')
    } finally {
      setCollecting(false)
    }
  }

  return (
    <PreferencesDialog title="Performance" icon={Activity} className="performance-dialog" onClose={onClose}
      footer={(
        <>
          <button className="btn btn-ghost mr-auto" onClick={forceGC} disabled={collecting || !window.go?.main?.App?.ForceGC}
            title="Trigger garbage collection">
            {collecting && <LoaderCircle className="animate-spin" size={15} />} Force GC
          </button>
          <button className="btn btn-secondary" title={paused ? 'Resume polling' : 'Pause polling'}
            onClick={() => setPaused(!paused)}>
            {paused ? <Play size={15} /> : <Pause size={15} />} {paused ? 'Resume' : 'Pause'}
          </button>
          <button className="btn btn-primary" data-dialog-initial onClick={onClose}>Close</button>
        </>
      )}>
      <div className="performance-body">
        <div className="flex justify-between items-center gap-2 flex-wrap">
          <span className="flex items-center gap-2 font-semibold">
            <span className="performance-indicator" data-live={!!latest && !paused && !error} />
            MongoPal
            {paused && <span className="settings-help" role="status">Paused</span>}
          </span>
          {latest && !error && <span className="settings-help">Uptime {formatUptime(latest.uptimeSeconds)}</span>}
        </div>
        {error || gcError ? (
          <div className="flex gap-2 text-error break-words" role="alert">
            <TriangleAlert size={16} />
            <div className="min-w-0 select-text">{error || gcError}</div>
          </div>
        ) : null}
        {!error && (latest ? <Metrics history={history} /> : (
          <p className="text-text-muted py-6 text-center" role="status">
            {paused ? 'Resume to load metrics.' : 'Loading metrics…'}
          </p>
        ))}
        <label className="flex gap-2 items-center">
          <Clock3 size={15} className="text-text-muted" /> Refresh interval
          <select className="input ml-auto" aria-label="Refresh interval" value={interval}
            onChange={event => setIntervalMs(Number(event.target.value))}>
            {intervals.map(ms => <option key={ms} value={ms}>{ms < 1000 ? ms + ' ms' : ms / 1000 + ' s'}</option>)}
          </select>
        </label>
      </div>
    </PreferencesDialog>
  )
}
