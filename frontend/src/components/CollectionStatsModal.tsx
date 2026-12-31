import { useCallback } from 'react'
import { ChartColumn, Info } from 'lucide-react'
import type { CollectionStats } from '../types/wails'
import { Bytes, Metric, MetricGroup, MetricsDialog } from './structure/MetricsDialog'
import { formatBytes, useInspection } from './structure/useInspection'

export type { CollectionStats }

export interface CollectionStatsModalProps {
  connectionId: string
  database: string
  collection: string
  onClose: () => void
}

function statsSummary(target: string, stats: CollectionStats) {
  return `Collection: ${target}
Documents: ${stats.count.toLocaleString()}
Avg Document Size: ${formatBytes(stats.avgObjSize)}
Data Size: ${formatBytes(stats.size)}
Storage Size: ${formatBytes(stats.storageSize)}
Index Count: ${stats.indexCount}
Total Index Size: ${formatBytes(stats.totalIndexSize)}${stats.capped ? '\nCapped: Yes' : ''}`
}

export default function CollectionStatsModal({
  connectionId,
  database,
  collection,
  onClose,
}: CollectionStatsModalProps) {
  const load = useCallback(async () => {
    const result = await window.go?.main?.App?.GetCollectionStats(
      connectionId,
      database,
      collection
    )
    if (!result) throw new Error('Collection statistics unavailable')
    return result
  }, [connectionId, database, collection])
  const { result: stats, loading, error, refresh } = useInspection(load, 'Failed to load stats')
  const target = `${database}.${collection}`

  return (
    <MetricsDialog
      title="Collection Statistics"
      target={target}
      icon={ChartColumn}
      onClose={onClose}
      refresh={refresh}
      loading={loading}
      error={error}
      copyLabel="Copy Stats"
      copyContent={stats && (() => statsSummary(target, stats))}
    >
      {stats && (
        <div className="space-y-3">
          <MetricGroup title="Documents">
            <Metric label="Count">{stats.count.toLocaleString()}</Metric>
            <Metric label="Average size">
              <Bytes value={stats.avgObjSize} />
            </Metric>
          </MetricGroup>
          <MetricGroup title="Storage">
            <Metric label="Data Size">
              <Bytes value={stats.size} />
            </Metric>
            <Metric label="Storage Size">
              <Bytes value={stats.storageSize} />
            </Metric>
          </MetricGroup>
          <MetricGroup title="Indexes">
            <Metric label="Index Count">{stats.indexCount.toLocaleString()}</Metric>
            <Metric label="Total Index Size">
              <Bytes value={stats.totalIndexSize} />
            </Metric>
          </MetricGroup>
          {stats.capped && (
            <p className="structure-note">
              <Info size={15} />
              This is a capped collection
            </p>
          )}
        </div>
      )}
    </MetricsDialog>
  )
}
