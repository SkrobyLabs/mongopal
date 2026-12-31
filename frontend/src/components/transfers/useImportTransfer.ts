import { useCallback, useEffect, useRef, useState } from 'react'
import { EventsOn } from '../../events'
import { useProgressETA } from '../../hooks/useProgressETA'
import { useExportQueue, type ImportOutcome } from '../contexts/ExportQueueContext'
import { overallPercent, progressItems, type ImportReport, type TransferProgressData } from './transferUtils'
import type { ImportResult } from '../../types/wails'

interface ImportJob {
  connectionId: string
  database: string
  items: string[] | null
  label: string
  onShow?: () => void
  report: ImportReport
  supportsPause?: boolean
}

export function useImportTransfer() {
  const { imports, trackImport, updateTrackedImport, completeTrackedImport } = useExportQueue()
  const { recordProgress, getETA, reset } = useProgressETA()
  const [progress, setProgress] = useState<TransferProgressData>()
  const [report, setReport] = useState<ImportReport>()
  const active = useRef<string>()
  const latest = useRef<string>()
  const startedAt = useRef(0)
  const operation = useRef<ImportReport>()
  const entry = imports.find(item => item.id === active.current)

  useEffect(() => {
    const unsubscribe = EventsOn('import:progress', (data: TransferProgressData) => {
      const id = active.current
      if (!id || data.phase === 'previewing') return
      setProgress(data)
      const items = progressItems(data)
      const cumulative = (data.totalDocs ?? 0) > 0 || items.total > 1
      const processedDocs = cumulative ? data.processedDocs || 0 : data.current || 0
      const totalDocs = cumulative ? data.totalDocs || 0 : Math.max(data.total || 0, 0)
      recordProgress(processedDocs)
      updateTrackedImport(id, {
        phase: 'importing',
        progress: overallPercent(data),
        currentItem: [data.database, data.collection].filter(Boolean).join('.') || null,
        itemIndex: items.index,
        itemTotal: items.total,
        processedDocs,
        totalDocs,
      })
    })
    return () => { unsubscribe?.() }
  }, [recordProgress, updateTrackedImport])

  useEffect(() => () => { latest.current = undefined }, [])

  const start = (job: ImportJob) => {
    if (active.current || imports.length) return
    setProgress(undefined)
    setReport(undefined)
    reset()
    startedAt.current = Date.now()
    const id = trackImport(job.connectionId, job.database, job.items, job.label, job.onShow, job.supportsPause)
    active.current = latest.current = id
    operation.current = job.report
    return id
  }

  const finish = useCallback((outcome: ImportOutcome, result?: ImportResult, error?: string) => {
    const id = active.current
    if (!id || !operation.current) return
    active.current = undefined
    const snapshot: ImportReport = {
      ...operation.current, result, outcome, error,
      elapsed: Math.max(0, Math.floor((Date.now() - startedAt.current) / 1000)),
      canReopen: () => latest.current === id,
    }
    setReport(snapshot)
    completeTrackedImport(id, outcome, snapshot)
  }, [completeTrackedImport])

  const forget = () => {
    latest.current = undefined
    setReport(undefined)
  }

  return {
    active, start, finish, entry, progress, report, forget,
    eta: entry ? getETA(entry.processedDocs, entry.totalDocs) : undefined,
    paused: !!entry?.paused, startedAt: startedAt.current,
  }
}
