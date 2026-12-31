import type { WailsAppBindings } from '../../types/wails'
import { DEFAULT_FORM_DATA, type ConnectionFormData } from './ConnectionFormTypes'
import { generateURIFromForm, parseURIIntoForm } from './ConnectionFormURIUtils'
import { connectionEndpoint } from './connectionDirectory'

export type ExtendedConnection = Awaited<ReturnType<WailsAppBindings['GetExtendedConnection']>>

function storedFields(serialized?: string): Partial<ConnectionFormData> | undefined {
  if (!serialized) return
  try {
    const fields = JSON.parse(serialized)
    if (!fields || !Array.isArray(fields.hosts) || !fields.hosts.length ||
        !fields.hosts.every((item: unknown) => item && typeof item === 'object' &&
          'host' in item && typeof item.host === 'string' && 'port' in item && Number.isInteger(item.port)) ||
        !Array.isArray(fields.compressors) || !fields.compressors.every((value: unknown) => typeof value === 'string')) return
    // Shared bundles can contain snapshots from another version or client.
    // Reject malformed values and discard unrecognized properties on re-save.
    const snapshot: Record<string, unknown> = {}
    for (const [key, initial] of Object.entries(DEFAULT_FORM_DATA)) {
      const value = fields[key]
      if (value === undefined) continue
      if (typeof value !== typeof initial && !(key === 'writeConcernW' && typeof value === 'string')) return
      snapshot[key] = value
    }
    return snapshot
  } catch {
    // Some older connections have no usable form snapshot. Rebuild from their URI.
  }
}

/** A copied or moved connection can have an old id, name or folder in its snapshot. */
export function restoreConnection(connection: ExtendedConnection): ConnectionFormData {
  const snapshot = storedFields(connection.formData)
  const parsed = snapshot ?? parseURIIntoForm(connection.mongoUri)
  return {
    ...DEFAULT_FORM_DATA,
    ...parsed,
    id: connection.id,
    name: connection.name,
    folderId: connection.folderId || '',
    color: connection.color || DEFAULT_FORM_DATA.color,
    readOnly: !!connection.readOnly,
    password: '',
    sshEnabled: connection.sshEnabled ?? parsed.sshEnabled ?? false,
    sshHost: connection.sshHost ?? parsed.sshHost ?? '',
    sshPort: connection.sshPort ?? parsed.sshPort ?? 22,
    sshUser: connection.sshUser ?? parsed.sshUser ?? '',
    sshPassword: '',
    sshPrivateKey: connection.sshPrivateKey ?? parsed.sshPrivateKey ?? '',
    sshPassphrase: '',
    sshAuthMethod: snapshot?.sshAuthMethod ?? (connection.sshPrivateKey ? 'privatekey' : 'password'),
    tlsEnabled: connection.tlsEnabled ?? parsed.tlsEnabled ?? false,
    tlsInsecure: connection.tlsInsecure ?? parsed.tlsInsecure ?? false,
    tlsCACert: connection.tlsCAFile ?? parsed.tlsCACert ?? '',
    tlsClientCert: connection.tlsCertFile ?? parsed.tlsClientCert ?? '',
    tlsClientKey: connection.tlsKeyFile ?? parsed.tlsClientKey ?? '',
    tlsClientKeyPassword: '',
    socks5Enabled: connection.socks5Enabled ?? parsed.socks5Enabled ?? false,
    socks5Host: connection.socks5Host ?? parsed.socks5Host ?? '',
    socks5Port: connection.socks5Port ?? parsed.socks5Port ?? 1080,
    socks5User: connection.socks5User ?? parsed.socks5User ?? '',
    socks5Password: '',
    socks5RequiresAuth: snapshot?.socks5RequiresAuth ?? !!(connection.socks5User || connection.socks5Password),
    destructiveDelay: connection.destructiveDelay ?? parsed.destructiveDelay ?? 0,
    requireDeleteConfirmation: connection.requireDeleteConfirmation ?? parsed.requireDeleteConfirmation ?? false,
  }
}

export function buildExtendedConnection(data: ConnectionFormData, mongoUri: string, createdAt?: string | Date, lastAccessedAt?: string | Date): ExtendedConnection {
  return {
    id: data.id,
    name: data.name,
    folderId: data.folderId || '',
    color: data.color,
    readOnly: data.readOnly,
    createdAt: createdAt ? new Date(createdAt).toISOString() : new Date().toISOString(),
    lastAccessedAt: new Date(lastAccessedAt || 0).toISOString(),
    mongoUri,
    sshEnabled: data.sshEnabled,
    sshHost: data.sshHost || '',
    sshPort: data.sshPort,
    sshUser: data.sshUser || '',
    sshPassword: data.sshPassword || '',
    sshPrivateKey: data.sshPrivateKey || '',
    sshPassphrase: data.sshPassphrase || '',
    tlsEnabled: data.tlsEnabled,
    tlsInsecure: data.tlsInsecure,
    tlsCAFile: data.tlsCACert || '',
    tlsCertFile: data.tlsClientCert || '',
    tlsKeyFile: data.tlsClientKey || '',
    tlsKeyPassword: data.tlsClientKeyPassword || '',
    socks5Enabled: data.socks5Enabled,
    socks5Host: data.socks5Host || '',
    socks5Port: data.socks5Port,
    socks5User: data.socks5User || '',
    socks5Password: data.socks5Password || '',
    destructiveDelay: data.destructiveDelay,
    requireDeleteConfirmation: data.requireDeleteConfirmation,
    // Restore credentials from their dedicated fields only when explicitly revealed.
    formData: JSON.stringify({
      ...data, password: '', sshPassword: '', sshPassphrase: '', socks5Password: '', tlsClientKeyPassword: '',
      sshPrivateKey: '', tlsClientKey: '',
    }),
  }
}

/** Public previews must never inherit user info, key material, or vendor-specific credentials. */
export function publicURI(uri: string): string {
  if (!connectionEndpoint(uri)) return ''
  const [base, ...query] = uri.split('?')
  const clean = base.replace(/^(mongodb(?:\+srv)?:\/\/)[^/]*@/i, '$1')
  const options = new URLSearchParams(query.join('?'))
  for (const name of [...options.keys()]) {
    if (!/^(?:authSource|authMechanism|appName|compressors|connectTimeoutMS|directConnection|journal|maxPoolSize|readPreference|replicaSet|retryWrites|retryReads|serverSelectionTimeoutMS|socketTimeoutMS|ssl|tls|tlsAllowInvalidCertificates|tlsInsecure|w|wtimeout(?:MS)?|mongopal\.(?:ssh|socks5)\.(?:enabled|host|port|authMethod|requiresAuth))$/i.test(name)) {
      options.delete(name)
    }
  }
  const params = options.toString()
  return params ? `${clean}?${params}` : clean
}

export function storedURI(connection: { mongoUri?: string; formData?: string }): string {
  if (connection.mongoUri) return connection.mongoUri
  const fields = storedFields(connection.formData)
  if (!fields) throw new Error('No URI available')
  return generateURIFromForm({ ...DEFAULT_FORM_DATA, id: '', name: '', ...fields })
}

export function displayError(value: unknown, fallback: string): string {
  const message = value instanceof Error ? value.message : typeof value === 'string' ? value : ''
  if (!message || /mongodb(?:\+srv)?:|@|(?:password|secret|token|passphrase|privatekey)\s*[:=]|-----BEGIN/i.test(message)) {
    return fallback
  }
  return message
}
