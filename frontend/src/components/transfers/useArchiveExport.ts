import { useEffect, useRef, useState } from 'react'
import { useProgressETA } from '../../hooks/useProgressETA'
import { useExportQueue } from '../contexts/ExportQueueContext'
import { transferError } from './transferUtils'

interface ExportJob {
  connectionId: string
  database: string
  items: string[] | null
  label: string
  path: string
  format: 'bson' | 'zip'
  onShow?: () => void
  run: () => Promise<void>
}

interface Controls {
  CancelExport?: () => void
  PauseExport?: () => void
  ResumeExport?: () => void
}

function getControls(): Controls | undefined {
  return (window as { go?: { main?: { App?: Controls } } }).go?.main?.App
}

// Archive modals and the manager read the same, ID-matched native event stream.
// Hiding a dialog must not dispose of the operation or listen for background Escape.
export function useArchiveExport(open: boolean, onClose: () => void) {
  const { exports, completedExports, trackZipExport, completeTrackedExport } = useExportQueue()
  const { recordProgress, getETA, reset } = useProgressETA()
  const [id, setId] = useState<string>()
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const entry = id ? exports.find(item => item.id === id) : undefined
  const running = exports.filter(item => item.phase !== 'queued')
  const runningCount = running.length
  const live = useRef(false)

  useEffect(() => {
    if (entry?.detail?.processedDocs != null) recordProgress(entry.detail.processedDocs)
  }, [entry?.detail?.processedDocs, recordProgress])

  useEffect(() => {
    if (!id || entry || !live.current) return
    live.current = false
    setId(undefined)
    setConfirming(false)
    const result = completedExports.find(item => item.id === id)
    if (result?.outcome === 'failed') setError(result.error || 'Export failed')
    if (!open || (result?.outcome !== 'failed' && result?.outcome !== 'cancelled')) onClose()
  }, [id, entry, open, completedExports, onClose])

  useEffect(() => {
    if (!open || confirming) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (id) setConfirming(true)
      else onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirming, id, open, onClose])

  const start = async (job: ExportJob): Promise<void> => {
    if (live.current) return
    let exportId: string | undefined
    try {
      exportId = trackZipExport(
        job.connectionId, job.database, job.items, job.label, job.onShow, job.format === 'zip', job.path,
      )
      live.current = true
      setError('')
      reset()
      setId(exportId)
      await job.run()
    } catch (err) {
      const message = transferError(err)
      if (!exportId) setError(message)
      else completeTrackedExport(exportId, undefined, /cancel/i.test(message) ? 'cancelled' : 'failed', message)
    }
  }

  const togglePause = () => {
    if (entry?.paused) getControls()?.ResumeExport?.()
    else getControls()?.PauseExport?.()
  }

  return {
    entry, start, error, setError, confirming, setConfirming, togglePause,
    cancel: () => {
      setConfirming(false)
      if (entry) getControls()?.CancelExport?.()
    },
    runningCount,
    pausingAll: running.filter(item => item.supportsPause).length > 1,
    eta: entry ? getETA(entry.current, entry.totalDocs || 0) : undefined,
  }
}
