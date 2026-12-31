import { useEffect, useMemo, useRef, useState } from 'react'
import { Folder as FolderIcon, LoaderCircle, LockKeyhole, Upload } from 'lucide-react'
import type { Folder } from '../../contexts/ConnectionContext'
import { displayError, publicURI, storedURI } from '../connectionData'
import { folderPath } from '../connectionDirectory'
import { importBundle } from '../connectionImport'
import { Notice } from './ConnectionControls'
import { CopyButton } from './CopyButton'
import ExportEncryptedOverlay, { BundleResult, ExportSource, ReadOnlyWarning } from './ExportEncryptedOverlay'
import ImportEncryptedOverlay from './ImportEncryptedOverlay'
import { FormatPicker, ShareSheet, type Format } from './ShareSheet'
import { URIDisplay } from './URIDisplay'
import '../connections.css'

interface ExportProps {
  mode: 'export'
  connectionId: string
  connectionName: string
  connectionURI?: string
  folder?: string
  readOnly?: boolean
  initialFormat?: Format
  onClose: () => void
}

interface ImportProps {
  mode: 'import'
  initialFormat?: Format
  onImported: (multiple?: boolean) => void
  onClose: () => void
}

interface BulkConnection {
  id: string
  name: string
  folderId?: string
  readOnly?: boolean
  color?: string
}

interface BulkExportProps {
  mode: 'bulk-export'
  connections: BulkConnection[]
  folders: Folder[]
  onClose: () => void
}

export type ConnectionShareOverlayProps = ExportProps | ImportProps | BulkExportProps

function ExportSection({ connectionId, connectionName, connectionURI, initialFormat = 'uri', folder, readOnly, onClose }: ExportProps) {
  const [format, setFormat] = useState<Format>(initialFormat)
  const [includeCredentials, setIncludeCredentials] = useState(false)
  const [uri, setURI] = useState(() => connectionURI ? publicURI(connectionURI) : '')
  const [bundle, setBundle] = useState<{ bundle: string; key: string } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!connectionURI && initialFormat === 'uri')

  useEffect(() => {
    if (initialFormat !== 'uri' || connectionURI) return
    let cancelled = false
    async function load() {
      try {
        const saved = await window.go?.main?.App?.GetExtendedConnection(connectionId)
        if (!cancelled && saved) setURI(publicURI(storedURI(saved)))
      } catch (reason) {
        if (!cancelled) setError(displayError(reason, 'Could not load the connection.'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [connectionId, initialFormat, connectionURI])

  async function prepareBundle() {
    setError('')
    setLoading(true)
    try {
      // The native export verifies identity before it loads credentials.
      const result = await window.go?.main?.App?.ExportEncryptedConnection(connectionId)
      if (!result?.bundle || !result.key) throw new Error('No bundle returned.')
      setBundle(result)
    } catch (reason) {
      setError(displayError(reason, 'Could not export the connection.'))
    } finally {
      setLoading(false)
    }
  }

  async function copyCredentials() {
    const go = window.go?.main?.App
    if (!go?.GetExtendedConnection || !go.AuthenticateForPasswordReveal) throw new Error('Authentication unavailable')
    await go.AuthenticateForPasswordReveal()
    return storedURI(await go.GetExtendedConnection(connectionId))
  }

  const picker = initialFormat === 'uri' && (
    <FormatPicker format={format} disabled={loading}
      onChange={next => { setError(''); setIncludeCredentials(false); setFormat(next) }} />
  )
  if (format === 'encrypted' && bundle) {
    return (
      <ExportEncryptedOverlay bundle={bundle.bundle} decryptionKey={bundle.key} connectionName={connectionName}
        folder={folder} readOnly={readOnly} formatPicker={picker} onClose={onClose} />
    )
  }

  return (
    <ShareSheet title="Export Connection" onClose={onClose} footer={
      <>
        <button className="btn btn-secondary" onClick={onClose}>Done</button>
        {format === 'uri' ? (
          <CopyButton primary key={String(includeCredentials)} label="Copy URI" value={includeCredentials ? copyCredentials : uri}
            disabled={!uri || loading} />
        ) : (
          <button className="btn btn-primary" onClick={prepareBundle} disabled={loading}>
            {loading ? <LoaderCircle className="animate-spin" size={15} /> : <LockKeyhole size={15} />}
            {loading ? 'Exporting...' : 'Export Encrypted'}
          </button>
        )}
      </>
    }>
      <ExportSource connectionName={connectionName} folder={folder} />
      {picker}
      {format === 'uri' ? loading ? <p role="status">Loading connection data...</p> : uri ? (
        <>
          <div className="connection-field">
            <strong>Connection URI</strong>
            <URIDisplay preview={uri} />
          </div>
          <label className="connection-check">
            <input type="checkbox" checked={includeCredentials} onChange={event => setIncludeCredentials(event.target.checked)} />
            Include credentials
          </label>
          {includeCredentials ? (
            <Notice tone="warning">Copying verifies your identity and includes credentials in plain text. The preview hides them.</Notice>
          ) : (
            <Notice tone="private">Credentials are excluded. To share them, use an encrypted bundle and send the key separately.</Notice>
          )}
        </>
      ) : !error && <Notice tone="error">No valid connection URI available.</Notice> : <Notice tone="private">Verify your identity to export the saved credentials, SSH, TLS and proxy settings in an encrypted bundle. Send its key separately.</Notice>}
      {readOnly && <ReadOnlyWarning />}
      {error && <Notice tone="error">{error}</Notice>}
    </ShareSheet>
  )
}

interface BulkResult {
  preview: string
  content: string
  key?: string
  count: number
}

function BulkExportSection({ connections, folders, onClose }: BulkExportProps) {
  const [selected, setSelected] = useState(() => new Set(connections.map(connection => connection.id)))
  const [format, setFormat] = useState<Format>('encrypted')
  const [progress, setProgress] = useState<number | null>(null)
  const [result, setResult] = useState<BulkResult | null>(null)
  const [error, setError] = useState('')
  const all = useRef<HTMLInputElement>(null)
  const selection = connections.filter(connection => selected.has(connection.id))
  const allSelected = selection.length === connections.length
  const busy = progress !== null
  const encrypted = format === 'encrypted'

  useEffect(() => {
    if (all.current) all.current.indeterminate = !!selection.length && !allSelected
  }, [selection.length, allSelected])

  const groups = useMemo(() => {
    const byId = new Map(folders.map(folder => [folder.id, folder]))
    const groups = new Map<string, BulkConnection[]>()
    for (const item of connections) {
      const folderId = item.folderId || ''
      if (!groups.has(folderId)) groups.set(folderId, [])
      groups.get(folderId)?.push(item)
    }
    return [...groups.entries()].map(([id, items]) => ({ id, items, path: folderPath(byId, id) }))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }))
  }, [connections, folders])

  async function submit() {
    if (busy || !selection.length) return
    const go = window.go?.main?.App
    setProgress(0)
    setError('')
    try {
      if (encrypted) {
        const output = await go?.ExportEncryptedConnections(selection.map(item => item.id))
        if (!output?.key || !output.connections?.length) throw new Error('No bundle returned.')
        const content = JSON.stringify({ version: output.version, connections: output.connections }, null, 2)
        setResult({ preview: content, content, key: output.key, count: output.connections.length })
      } else {
        if (!go?.GetExtendedConnection || !go.AuthenticateForPasswordReveal) throw new Error('Authentication unavailable')
        await go.AuthenticateForPasswordReveal()
        const content: string[] = []
        const preview: string[] = []
        for (const item of selection) {
          const uri = storedURI(await go.GetExtendedConnection(item.id))
          const label = `// ${item.name.replace(/[\r\n]/g, ' ')}\n`
          content.push(label + uri)
          preview.push(label + (publicURI(uri) || 'URI hidden'))
          setProgress(content.length)
        }
        setResult({ preview: preview.join('\n\n'), content: content.join('\n\n'), count: selection.length })
      }
    } catch (reason) {
      setError(displayError(reason, 'Could not export the selected connections.'))
    } finally {
      setProgress(null)
    }
  }

  if (result) {
    return (
      <ShareSheet title="Export Connections" onClose={onClose} footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Done</button>
          <CopyButton primary label={encrypted ? 'Copy Bundle' : 'Copy to Clipboard'} value={result.content} />
        </>
      }>
        <strong role="status">Exported {result.count} connection{result.count !== 1 && 's'}</strong>
        {result.key ? <BundleResult bundle={result.content} secret={result.key} /> : <>
          <div className="connection-field">
            <strong>URI List</strong>
            <URIDisplay preview={result.preview} label="URI List" />
          </div>
          <Notice tone="warning">Copied URIs contain credentials in plain text. The preview hides them.</Notice>
        </>}
        {selection.some(item => item.readOnly) && <ReadOnlyWarning />}
      </ShareSheet>
    )
  }

  return (
    <ShareSheet title="Export Connections" onClose={onClose} busy={busy} footer={
      <>
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" disabled={!selection.length || busy} onClick={submit}>
          {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
          {busy ? 'Exporting...' : `Export ${selection.length}`}
        </button>
      </>
    }>
      <FormatPicker bulk format={format} onChange={next => { setError(''); setFormat(next) }} disabled={busy} />
      <div className="connection-section connection-selection">
        <div className="connection-select-all">
          <label>
            <input ref={all} type="checkbox" checked={allSelected} disabled={busy}
              onChange={() => setSelected(new Set(allSelected ? [] : connections.map(item => item.id)))} />
            Select All ({connections.length} connection{connections.length !== 1 && 's'})
          </label>
          <span>{selection.length} selected</span>
        </div>
        <div className="connection-selection-list">
          {groups.map(group => (
            <div key={group.id}>
              {group.path && <h4><FolderIcon size={14} /><span className="truncate" title={group.path}>{group.path}</span></h4>}
              {group.items.map(item => (
                <label key={item.id}>
                  <input type="checkbox" checked={selected.has(item.id)} disabled={busy} onChange={() => setSelected(current => {
                    const next = new Set(current)
                    if (next.has(item.id)) next.delete(item.id)
                    else next.add(item.id)
                    return next
                  })} />
                  <span className="connection-swatch" style={{ backgroundColor: item.color }} />
                  <span className="flex-1 truncate" title={item.name}>{item.name}</span>
                  {item.readOnly && <span className="connection-access"><LockKeyhole size={12} />Read-only</span>}
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
      {encrypted ? (
        <Notice tone="private">The encrypted bundle includes credentials. Send the decryption key through a separate channel.</Notice>
      ) : (
        <Notice tone="warning">URIs contain credentials in plain text. Export requires identity verification.</Notice>
      )}
      {selection.some(item => item.readOnly) && <ReadOnlyWarning />}
      {busy && <p role="status">Exporting {progress} of {selection.length}...</p>}
      {error && <Notice tone="error">{error}</Notice>}
    </ShareSheet>
  )
}

export default function ConnectionShareOverlay(props: ConnectionShareOverlayProps) {
  switch (props.mode) {
    case 'import': return <ImportEncryptedOverlay onImport={importBundle} initialFormat={props.initialFormat ?? 'uri'}
      onImported={props.onImported} onClose={props.onClose} />
    case 'export': return <ExportSection {...props} />
    case 'bulk-export': return <BulkExportSection {...props} />
  }
}
