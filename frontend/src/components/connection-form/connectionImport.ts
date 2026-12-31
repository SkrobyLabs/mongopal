import { buildExtendedConnection, displayError } from './connectionData'
import { parseMultiURIText, stripVendorParams } from './ConnectionFormURIUtils'
import { DEFAULT_FORM_DATA } from './ConnectionFormTypes'

export interface ImportOutcome {
  name: string
  error?: string
}

async function importEntries<T>(entries: T[], nameFor: (item: T) => string, save: (item: T, name: string) => Promise<void>) {
  const outcomes: ImportOutcome[] = []
  for (const item of entries) {
    const name = nameFor(item)
    try {
      await save(item, name)
      outcomes.push({ name })
    } catch (error) {
      outcomes.push({ name, error: displayError(error, 'Could not import this connection.') })
    }
  }
  return outcomes
}

export async function importURIs(value: string) {
  const go = window.go?.main?.App
  if (!go?.SaveExtendedConnection) throw new Error('Backend bindings not available')
  const entries = parseMultiURIText(value)
  if (!entries.length) throw new Error('No valid MongoDB URIs found in the input')
  return importEntries(entries, ({ parsed, connectionName }) =>
    connectionName || parsed.srvHostname || parsed.hosts?.[0]?.host || 'Imported Connection',
  async ({ uri, parsed }, name) => {
    const data = { ...DEFAULT_FORM_DATA, ...parsed, id: crypto.randomUUID(), name }
    await go.SaveExtendedConnection(buildExtendedConnection(data, stripVendorParams(uri)))
  })
}

interface BundleEntry {
  name: string
  bundle: string
}

function parseBundle(bundle: string): BundleEntry[] | null {
  let parsed
  try {
    parsed = JSON.parse(bundle)
  } catch {
    // Older opaque single bundles are accepted by the native importer.
    return null
  }
  if (parsed?.version !== 1 || !Array.isArray(parsed.connections)) return null
  if (!parsed.connections.length || !parsed.connections.every((entry: BundleEntry) =>
    typeof entry?.name === 'string' && typeof entry.bundle === 'string')) {
    throw new Error('Invalid connection bundle.')
  }
  return parsed.connections
}

export async function importBundle(bundle: string, key: string) {
  const go = window.go?.main?.App
  if (!go?.DecryptConnectionImport || !go.SaveExtendedConnection) throw new Error('Backend bindings not available')

  async function decryptAndSave(value: string, secret: string) {
    if (!go || !secret) throw new Error('No matching decryption key found')
    const decrypted = await go.DecryptConnectionImport(value, secret)
    let data
    try {
      data = JSON.parse(decrypted)
    } catch {
      throw new Error('Invalid connection data.')
    }
    if (!data || typeof data.name !== 'string' || !data.name || typeof data.mongoUri !== 'string' ||
        !/^mongodb(?:\+srv)?:\/\//.test(data.mongoUri)) throw new Error('Invalid connection data.')
    // Imported IDs must never overwrite local connections or refer to local folders.
    await go.SaveExtendedConnection({ ...data, id: '', folderId: '' })
  }

  const entries = parseBundle(bundle)
  if (!entries) {
    await decryptAndSave(bundle, key)
    return null
  }
  // Current exports use a shared key. Keep accepting older named keys as well.
  const keys = new Map<string, string>()
  for (const line of key.split('\n')) {
    const colon = line.lastIndexOf(':')
    if (colon > 0) keys.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim())
  }
  return importEntries(entries, entry => entry.name, entry =>
    decryptAndSave(entry.bundle, keys.size ? keys.get(entry.name) || '' : key))
}
