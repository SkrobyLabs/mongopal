import type { ArchivePreviewDatabase, ImportResult } from '../../types/wails'
import type { ImportOutcome } from '../contexts/ExportQueueContext'

export interface TransferProgressData {
  exportId?: string
  phase?: string
  database?: string
  databaseIndex?: number
  databaseTotal?: number
  collection?: string
  collectionIndex?: number
  collectionTotal?: number
  current?: number
  total?: number
  processedDocs?: number
  totalDocs?: number
  filePath?: string
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

// Mirror the native dump output location, including names entered without a suffix.
export function dumpDestination(path: string, directory = false): string {
  if (directory) return path.replace(/\.(archive|gz)$/i, '')
  return !path || /\.archive$/i.test(path) ? path : path + '.archive'
}

export function selectArchive(databases: ArchivePreviewDatabase[]): Map<string, Set<string>> {
  return new Map(databases.filter(db => db.collections.length)
    .map(db => [db.name, new Set(db.collections.map(coll => coll.name))]))
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  const index = bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0
  return Number((bytes / 1024 ** index).toFixed(1)) + ' ' + units[index]
}

export function elapsedTime(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours ? hours + 'h' : '', minutes || hours ? minutes + 'm' : '', seconds % 60 + 's'].filter(Boolean).join(' ')
}

export function percent(current: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, Math.round(current * 100 / total))) : 0
}

export function progressItems(data: TransferProgressData) {
  if ((data.databaseTotal ?? 0) > 1 || !data.collectionTotal) {
    return { index: data.databaseIndex ?? 0, total: data.databaseTotal ?? 0 }
  }
  return { index: data.collectionIndex ?? 0, total: data.collectionTotal }
}

// Only cumulative counts describe the overall progress of a multi-item transfer.
// When the total is unknown, use completed items instead of the current collection's count.
export function overallPercent(data: TransferProgressData): number {
  if (data.totalDocs && data.totalDocs > 0) return percent(data.processedDocs ?? 0, data.totalDocs)
  const items = progressItems(data)
  if (items.total > 1) return percent(items.index - 1, items.total)
  return percent(data.current ?? 0, data.total ?? 0)
}

export function transferError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[MongoDB connection]')
}

export function importDiagnostics(result: ImportResult): string[] {
  const errors = (result.errors ?? []).map(transferError)
  for (const db of result.databases ?? []) {
    for (const coll of db.collections ?? []) {
      for (const message of coll.indexErrors ?? []) {
        errors.push(db.name + '.' + coll.name + ' · ' + transferError(message))
      }
    }
  }
  return errors
}

export function getImportOutcome(result: ImportResult): ImportOutcome {
  if (result.cancelled) return 'cancelled'
  if (importDiagnostics(result).length || result.documentsFailed || result.documentsParseError) {
    return result.documentsInserted > 0 || result.documentsSkipped > 0 ? 'partial' : 'failed'
  }
  return 'success'
}

export interface ImportReport {
  canReopen?: () => boolean
  outcome?: ImportOutcome
  connection: string
  source: string
  target: string
  action: string
  result?: ImportResult
  error?: string
  elapsed?: number
}
