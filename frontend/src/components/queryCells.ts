import { getDocId, formatValue, type FormattedValueType, type MongoDocument } from '../utils/tableViewUtils'
import { formatExtendedJsonValue } from '../utils/ejsonShell'

export type CellType = FormattedValueType | 'decimal' | 'timestamp' | 'bson' | 'mixed'

interface Cell {
  type: CellType
  display: string
  title?: string
}

// The current document API accepts one string. Avoid targeting a different
// document if an untyped value would be parsed as an ObjectId or constructor,
// or a number/boolean would instead be read as a string. Copy and comparison
// still operate directly on the row and do not need this check.
export function documentActionId(doc: MongoDocument): string | null {
  const id = doc._id
  if (typeof id === 'string') {
    if (/^[a-f\d]{24}$/i.test(id) || id.startsWith('{') ||
      /^(?:ObjectId|ISODate|NumberInt|NumberLong|NumberDouble|NumberDecimal|UUID|Timestamp|MinKey|MaxKey|new Date)\s*\(/.test(id)) return null
  } else if (!id || typeof id !== 'object' || Array.isArray(id)) {
    return null
  } else if ('$oid' in id && (Object.keys(id).length !== 1 || typeof id.$oid !== 'string' || !/^[a-f\d]{24}$/i.test(id.$oid))) {
    return null
  }
  return getDocId(doc)
}

// MongoDB permits literal dots and property names inherited by JS objects.
// Only descend through a path for a column produced by expanding an object.
export function readCell(doc: MongoDocument, column: string, nested: boolean): unknown {
  const parts = nested ? column.split('.') : [column]
  let value: unknown = doc
  for (const part of parts) {
    if (!value || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, part)) return undefined
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

export function isNumeric(type: CellType): boolean {
  return type === 'number' || type === 'numberLong' || type === 'numberInt' || type === 'numberDouble' || type === 'decimal'
}

// Keep large arrays and objects compact. The row menu copies the actual document.
// Never coerce decimal or 64-bit integer payloads to JS numbers for presentation.
export function describeCell(value: unknown, arrayLimit?: number): Cell {
  if (value === undefined) return { type: 'undefined', display: 'missing', title: 'Field is missing' }
  if (typeof value === 'string') {
    const preview = value.length > 512 ? value.slice(0, 512) + '…' : value
    return { type: 'string', display: preview.replace(/\r\n?|\n/g, '\\n') || '""', title: preview || 'Empty string' }
  }
  if (Array.isArray(value)) {
    const cell: Cell = { type: 'array', display: `[${value.length} ${value.length === 1 ? 'item' : 'items'}]` }
    if (arrayLimit && arrayLimit > 0) {
      // Do not serialize deeply nested data (or all values just to size a
      // column). Preview a single level with bounded work and tooltip size.
      let preview = ''
      let i = 0
      for (; i < Math.min(value.length, arrayLimit) && preview.length < 512; i++) {
        const item = value[i]
        const part = typeof item === 'string' ? JSON.stringify(item.slice(0, 512)) : describeCell(item).display
        preview += (i ? ', ' : '') + part
      }
      cell.title = '[' + preview.slice(0, 512) + (i < value.length || preview.length > 512 ? '…' : '') + ']'
    }
    return cell
  }
  if (!value || typeof value !== 'object') return formatValue(value)

  const object = value as Record<string, unknown>
  const keys = Object.keys(object)
  const summary: Cell = { type: 'object', display: `{${keys.length} ${keys.length === 1 ? 'field' : 'fields'}}` }
  if (keys.length !== 1 || !keys[0].startsWith('$')) return summary
  const key = keys[0]
  const raw = object[key]
  if (key === '$binary') {
    if (!raw || typeof raw !== 'object' || !('base64' in raw) || typeof raw.base64 !== 'string') return summary
    const prefix = raw.base64.slice(0, 12)
    return { type: 'binary', display: `Binary("${prefix}${prefix.length < raw.base64.length ? '…' : ''}")` }
  }
  if (key === '$date') {
    if (typeof raw !== 'string' && typeof raw !== 'number' &&
      !(raw && typeof raw === 'object' && '$numberLong' in raw && typeof raw.$numberLong === 'string')) return summary
    const date = formatValue(value)
    // Canonical dates outside JS's supported date range are still valid BSON.
    if (date.type === 'date' && date.invalid) return { type: 'date', display: JSON.stringify(value).slice(0, 128) }
    return { type: 'date', display: typeof raw === 'string' ? raw : date.display, title: JSON.stringify(value) }
  }
  if (key === '$regularExpression' && raw && typeof raw === 'object' && 'pattern' in raw && typeof raw.pattern === 'string') {
    const options = 'options' in raw && typeof raw.options === 'string' ? raw.options : ''
    return { type: 'bson', display: `/${raw.pattern}/${options}` }
  }
  const shell = formatExtendedJsonValue(object)
  if (!shell) return summary
  if (key === '$timestamp') return { type: 'timestamp', display: shell }
  if (typeof raw === 'string') {
    if (key === '$oid') {
      return { type: 'objectId', display: raw.length > 13 ? `${raw.slice(0, 6)}…${raw.slice(-6)}` : raw, title: shell }
    }
    if (key === '$numberDecimal') return { type: 'decimal', display: raw, title: shell }
    const parsed = formatValue(value)
    if (isNumeric(parsed.type)) return { type: parsed.type, display: raw, title: shell }
    if (key === '$uuid') return { type: 'uuid', display: raw, title: shell }
  }
  return { type: 'bson', display: shell }
}

export function columnProfile(name: string, docs: MongoDocument[], nested: boolean) {
  let type: CellType | undefined
  let expandable = false
  let width = Math.max(82, name.length * 8 + (nested ? 68 : 46))
  for (const doc of docs) {
    const value = readCell(doc, name, nested)
    if (value === undefined || value === null) continue
    const cell = describeCell(value)
    type = !type || type === cell.type ? cell.type : 'mixed'
    expandable ||= cell.type === 'object' && Object.keys(value as object).length > 0
    const chars = cell.display.length
    width = Math.max(width, cell.type === 'date' ? 209 : cell.type === 'objectId' ? 132 : Math.min(248, chars * 8 + 26))
    if (type === 'mixed' && width >= 248 && expandable) break
  }
  return { type: type ?? 'unknown', expandable, width: Math.min(350, width) }
}
