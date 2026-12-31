import { useEffect, useState } from 'react'
import { Download, KeyRound, Link2, LockKeyhole, Upload, X } from 'lucide-react'
import type { ConnectionFormData } from '../ConnectionFormTypes'
import { generateURIFromForm, parseURIIntoForm } from '../ConnectionFormURIUtils'
import { CopyButton } from './CopyButton'
import { URIDisplay } from './URIDisplay'
import { Notice } from './ConnectionControls'

interface ConnectionURIProps {
  data: ConnectionFormData
  saved: boolean
  passwordExists: boolean
  loadPassword: () => Promise<string>
  onParse: () => void
  onShare: (mode: 'export' | 'import') => void
}

export function ConnectionURI({ data, saved, passwordExists, loadPassword, onParse, onShare }: ConnectionURIProps) {
  const [credentials, setCredentials] = useState(false)
  const [properties, setProperties] = useState(true)
  const options = { includeCredentials: credentials, includeMongoPalParams: properties }
  const invalid = (data.connectionType === 'srv' ? [data.srvHostname] : data.hosts.map(host => host.host))
    .some(host => /[/?#@\s]/.test(host))
  let preview = ''
  if (!invalid) {
    try {
      preview = generateURIFromForm({ ...data, password: '' }, options)
      if (credentials && data.username && (data.password || passwordExists)) {
        preview = preview.replace('@', ':••••••••@')
      }
    } catch {
      // An incomplete form can be corrected in Form mode.
    }
  }

  async function copyUri() {
    let password = data.password
    if (credentials && (passwordExists || password)) {
      const go = window.go?.main?.App
      if (!go?.AuthenticateForPasswordReveal) throw new Error('Authentication unavailable')
      await go.AuthenticateForPasswordReveal()
      if (!password) password = await loadPassword()
    }
    return generateURIFromForm({ ...data, password }, options)
  }
  return (
    <div className="connection-stack">
      <section className="connection-stack">
        <h3 className="connection-section-title"><Link2 size={16} /> Connection URI</h3>
        <URIDisplay preview={preview || 'Check the host in Form mode to generate a URI.'} />
        <div className="flex items-center flex-wrap gap-x-5 gap-y-2">
          <label className="connection-check">
            <input type="checkbox" checked={credentials} onChange={event => setCredentials(event.target.checked)} />
            Include credentials
          </label>
          <label className="connection-check">
            <input type="checkbox" checked={properties} onChange={event => setProperties(event.target.checked)} />
            Include MongoPal properties
          </label>
        </div>
        {credentials && <Notice tone="warning">The copied URI can include credentials in plain text. Keep it private.</Notice>}
        <div className="flex gap-2">
          <CopyButton key={String(credentials) + String(properties)} label="Copy URI" value={copyUri} disabled={!preview} />
          <button className="btn btn-secondary" onClick={onParse}><Download size={15} />Import from URI...</button>
        </div>
      </section>
      <section className="connection-options">
        <h3 className="connection-section-title"><LockKeyhole size={16} /> Encrypted bundle</h3>
        <p className="text-xs text-text-muted">
          {saved ? 'Export the saved connection, including credentials, SSH, TLS and proxy settings. Share the key separately.'
            : 'Save this connection before exporting it with credentials. Share the key separately.'}
        </p>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={() => onShare('export')} disabled={!saved}>
            <Upload size={15} /> Export Encrypted...
          </button>
          <button className="btn btn-secondary" onClick={() => onShare('import')}><Download size={15} />Import Encrypted...</button>
        </div>
      </section>
    </div>
  )
}

export function ParseURI({ onCancel, onParse }: {
  onCancel: () => void
  onParse: (data: Partial<ConnectionFormData>) => void
}) {
  const [value, setValue] = useState('')
  const [valid, setValid] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!value.trim()) return
    const timer = setTimeout(() => {
      try {
        parseURIIntoForm(value.trim())
        setValid(true)
      } catch {
        setError('Failed to parse URI. Check the MongoDB scheme, host and credentials.')
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [value])
  return (
    <div className="dialog-backdrop connection-backdrop fixed inset-0 z-[60] flex items-center justify-center">
      <form className="dialog-panel connection-panel connection-share" role="dialog" aria-modal="true" aria-labelledby="parse-title"
        onSubmit={event => {
          event.preventDefault()
          try {
            onParse(parseURIIntoForm(value.trim()))
          } catch {
            setError('Failed to parse URI. Check the MongoDB scheme, host and credentials.')
          }
        }}>
        <header className="dialog-header">
          <span className="dialog-mark"><Link2 size={16} /></span>
          <h3 className="dialog-title flex-1" id="parse-title">Import from URI</h3>
          <button className="icon-btn" aria-label="Close URI import" type="button" onClick={onCancel}><X size={16} /></button>
        </header>
        <div className="connection-share-body">
          <label className="connection-field">
            Connection URI
            <input className="input font-mono" type="password" value={value} autoComplete="new-password" spellCheck={false}
              data-dialog-initial placeholder="mongodb://localhost:27017" onChange={event => {
                setValue(event.target.value)
                setValid(false)
                setError('')
              }} />
          </label>
          {error ? <Notice tone="error">{error}</Notice> :
            <Notice>{valid ? 'Valid URI. ' : ''}Review the parsed settings in the form before saving.</Notice>}
        </div>
        <footer className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}><KeyRound size={15} /> Parse into Form</button>
        </footer>
      </form>
    </div>
  )
}
