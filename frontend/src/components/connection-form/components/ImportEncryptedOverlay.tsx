import { useState } from 'react'
import { Check, CircleAlert, Download, LoaderCircle } from 'lucide-react'
import { displayError } from '../connectionData'
import { importURIs, type ImportOutcome } from '../connectionImport'
import { Notice } from './ConnectionControls'
import { FormatPicker, ShareSheet, type Format } from './ShareSheet'

interface ImportProps {
  initialFormat?: Format
  onImport: (bundle: string, key: string) => Promise<ImportOutcome[] | null | void>
  onImported?: (multiple?: boolean) => void
  onClose: () => void
}

export default function ImportEncryptedOverlay({ onImport, onImported, onClose, initialFormat = 'encrypted' }: ImportProps) {
  const [format, setFormat] = useState<Format>(initialFormat)
  const [uris, setURIs] = useState('')
  const [bundle, setBundle] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [outcomes, setOutcomes] = useState<ImportOutcome[]>([])
  const [busy, setBusy] = useState(false)
  const encrypted = format === 'encrypted'
  const ready = encrypted ? !!bundle.trim() && !!key.trim() : !!uris.trim()
  const succeeded = outcomes.filter(item => !item.error).length

  async function submit() {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    try {
      const results = encrypted ? await onImport(bundle.trim(), key.trim()) : await importURIs(uris.trim())
      if (results && (encrypted || results.length > 1)) {
        setOutcomes(results)
        if (results.some(item => !item.error)) onImported?.(true)
      } else if (results?.[0]?.error) {
        setError(results[0].error)
      } else {
        onImported?.(false)
      }
    } catch (reason) {
      setError(displayError(reason, encrypted ? 'Could not import the bundle. Check its key and contents.' : 'Could not import the connection. Check the URI.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ShareSheet title="Import Connections" onClose={onClose} busy={busy} importing footer={
      outcomes.length ? (
        <>
          <button className="btn btn-secondary" onClick={() => {
            setURIs(''); setKey(''); setBundle(''); setOutcomes([])
          }}>Import more</button>
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </>
      ) : (
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={!ready || busy}>
            {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Download size={15} />}
            {encrypted ? busy ? 'Decrypting...' : 'Decrypt & Import' : busy ? 'Importing...' : 'Import from URI'}
          </button>
        </>
      )
    }>
      {outcomes.length ? (
        <div className="connection-outcomes" role="status">
          <strong>Imported {succeeded} of {outcomes.length} connections</strong>
          <ul className="connection-section">
            {outcomes.map((item, index) => (
              <li key={index}>
                {item.error ? <CircleAlert size={15} className="text-error" /> : <Check size={15} className="text-primary" />}
                <span>{item.name}{item.error && ` · ${item.error}`}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <FormatPicker format={format} onChange={next => { setError(''); setFormat(next) }} disabled={busy} />
          {encrypted ? (
            <>
              <label className="connection-field">
                Encrypted Bundle
                <textarea className="input font-mono" rows={4} data-dialog-initial disabled={busy} spellCheck={false}
                  value={bundle} onChange={event => { setError(''); setBundle(event.target.value) }}
                  placeholder="Paste a single bundle or a bulk export JSON..." />
              </label>
              <label className="connection-field">
                Decryption Key(s)
                <textarea className="input font-mono connection-masked" rows={2} autoComplete="off" disabled={busy}
                  value={key} onChange={event => { setError(''); setKey(event.target.value) }}
                  placeholder="Single key, or one per line: Name: key" spellCheck={false} />
              </label>
              <Notice tone="private">Use the key sent separately from the bundle. Each imported connection is saved with a new ID.</Notice>
            </>
          ) : (
            <>
              <label className="connection-field">
                Connection URI
                <textarea className="input font-mono connection-masked" rows={4} data-dialog-initial autoComplete="off" spellCheck={false}
                  placeholder="mongodb://localhost:27017 or paste multiple URIs..." disabled={busy}
                  value={uris} onChange={event => { setError(''); setURIs(event.target.value) }} />
                <p className="text-text-muted">Paste one URI per line. A preceding // comment supplies a name.</p>
              </label>
              <Notice tone="private">URIs can contain passwords. The input is masked and each connection is saved on import.</Notice>
            </>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </>
      )}
    </ShareSheet>
  )
}
