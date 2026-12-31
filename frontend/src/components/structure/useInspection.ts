import { useEffect, useRef, useState } from 'react'
import { useNotification } from '../NotificationContext'

/** A new target, refresh or disconnect invalidates the previous request. */
export function useInspection<T>(load: () => Promise<T>, failure: string, enabled = true) {
  const { notify } = useNotification()
  const notifier = useRef(notify)
  useEffect(() => {
    notifier.current = notify
  }, [notify])
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<{
    source: typeof load
    revision: number
    result?: T
    error?: string
  }>()

  useEffect(() => {
    if (!enabled) {
      setSnapshot(undefined)
      return
    }
    let current = true
    load().then(
      (result) => {
        if (current) setSnapshot({ source: load, revision, result })
      },
      (reason) => {
        if (!current) return
        const message = reason instanceof Error ? reason.message : String(reason)
        setSnapshot({ source: load, revision, error: message || failure })
        notifier.current.error(message ? `${failure}: ${message}` : failure)
      }
    )
    return () => {
      current = false
    }
  }, [load, failure, enabled, revision])

  const active =
    enabled && snapshot?.source === load && snapshot.revision === revision ? snapshot : undefined
  return {
    result: active?.result,
    error: active?.error,
    loading: enabled && !active,
    refresh: () => setRevision((previous) => previous + 1),
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  let index = 0
  let amount = bytes
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024
    index++
  }
  return `${Number(amount.toFixed(2))} ${units[index]}`
}
