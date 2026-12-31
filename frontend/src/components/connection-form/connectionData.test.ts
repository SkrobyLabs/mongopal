import { describe, expect, it } from 'vitest'
import { DEFAULT_FORM_DATA, type ConnectionFormData } from './ConnectionFormTypes'
import { generateURIFromForm, parseMultiURIText, parseURIIntoForm } from './ConnectionFormURIUtils'
import { buildExtendedConnection, publicURI, restoreConnection } from './connectionData'
import { connectionEndpoint } from './connectionDirectory'

describe('Connection URI handling', () => {
  it('distinguishes authority credentials from at signs in query values, with and without a path', () => {
    const uri = 'mongodb://dev:a%40b@[::1]:27018?appName=user@host&replicaSet=rs0'
    expect(parseURIIntoForm(uri)).toMatchObject({
      hosts: [{ host: '::1', port: 27018 }], username: 'dev', password: 'a@b',
      appName: 'user@host', replicaSetName: 'rs0',
    })
    expect(connectionEndpoint(uri)).toEqual({ host: '[::1]:27018', type: 'Replica' })
    expect(parseURIIntoForm('mongodb://db/list?appName=user@host').username).toBe('')
  })

  it('drops malformed user info and private options from share previews', () => {
    expect(publicURI('mongodb://user/password@host')).toBe('')
    expect(publicURI('mongodb://alice:s%2Fpass@db/a?tls=true&authMechanismProperties=credentials&mongopal.ssh.user=alice'))
      .toBe('mongodb://db/a?tls=true')
    expect(publicURI('mongodb://db:pw@db1:27017,db2:27018/admin?3t.sshPKPath=key&replicaSet=rs0'))
      .toBe('mongodb://db1:27017,db2:27018/admin?replicaSet=rs0')
  })

  it.each(['mongodb://u/p@db', 'mongodb://db:6500000', 'mongodb://db:port', 'mongodb://db1,,db2'])(
    'rejects malformed hosts in %s', uri => {
      expect(() => parseURIIntoForm(uri)).toThrow('Failed to parse URI')
    },
  )

  it('does not turn a URI in an import comment into a visible connection name', () => {
    expect(parseMultiURIText('// mongodb://someone:password@db\nmongodb://db')[0].connectionName).toBeUndefined()
    expect(parseMultiURIText('mongodb://db/?3t.connection.name=mongodb%3A%2F%2Fhidden')[0].connectionName).toBeUndefined()
  })
})

describe('Saved connection data', () => {
  const data: ConnectionFormData = {
    ...DEFAULT_FORM_DATA, id: 'new', name: 'Updated', username: 'user', password: 'db-secret',
    sshEnabled: true, sshAuthMethod: 'privatekey', sshPrivateKey: 'ssh-private', sshPassphrase: 'ssh-private-pass',
    tlsEnabled: true, tlsClientKey: 'tls-private', tlsClientKeyPassword: 'tls-private-pass',
  }
  it('keeps secrets in dedicated fields and omits them from snapshots and unauthenticated copies', () => {
    const stored = buildExtendedConnection(data, generateURIFromForm(data))
    expect(stored.formData).not.toMatch(/db-secret|ssh-private|tls-private/)
    expect(restoreConnection(stored)).toMatchObject({
      password: '', sshPassphrase: '', tlsClientKeyPassword: '', sshPrivateKey: 'ssh-private', tlsClientKey: 'tls-private',
    })
    const publicCopy = generateURIFromForm({ ...data, sshUser: 'tunnel-user' }, { includeCredentials: false })
    expect(publicCopy).not.toMatch(/user|db-secret|ssh-private|tls-private/)
  })

  it('rebuilds malformed snapshots from the URI and discards unknown fields', () => {
    const stored = buildExtendedConnection(data, 'mongodb://safe.example:27018')
    stored.formData = JSON.stringify({ ...data, connectionType: 'srv', srvHostname: { test: true } })
    expect(restoreConnection(stored).hosts).toEqual([{ host: 'safe.example', port: 27018 }])
    stored.formData = JSON.stringify({ ...data, secretVendorPassword: 'old' })
    expect(restoreConnection(stored)).not.toHaveProperty('secretVendorPassword')
  })
})
