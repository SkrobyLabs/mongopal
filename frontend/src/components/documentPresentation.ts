// Keep BSON wrappers and user-supplied field names intact when ordering the two
// versions. A normal {} destination would consume a field called "__proto__".
export function sortObjectKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(sortObjectKeys)

  const sorted: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(value).sort((a, b) => {
    if (a === '_id') return -1
    if (b === '_id') return 1
    return a.localeCompare(b)
  })) {
    sorted[key] = sortObjectKeys((value as Record<string, unknown>)[key])
  }
  return sorted
}

// Truncate visually with CSS. ObjectIds in the same result commonly share
// their first twelve digits, so never discard the distinguishing suffix.
export function formatDocId(id: unknown): string {
  if (id === undefined) return 'No _id'
  if (typeof id === 'string') return id.trim() === '' ? JSON.stringify(id) : id
  if (id && typeof id === 'object' && Object.keys(id).length === 1) {
    if ('$oid' in id && typeof id.$oid === 'string') return id.$oid
    if ('$uuid' in id && typeof id.$uuid === 'string') return id.$uuid
  }
  return JSON.stringify(id)
}
