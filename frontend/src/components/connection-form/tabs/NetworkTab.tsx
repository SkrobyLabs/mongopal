import { useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { Check, FolderOpen, X } from 'lucide-react'
import type { ConnectionFormData, ValidationError } from '../ConnectionFormTypes'
import { FieldWithError } from '../components/FieldWithError'
import { PasswordField } from '../components/PasswordField'
import { Notice, Toggle } from '../components/ConnectionControls'

interface NetworkTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  onChange: (updates: Partial<ConnectionFormData>) => void
  sshPasswordExists?: boolean
  onLoadSSHPassword?: () => Promise<string>
  sshPassphraseExists?: boolean
  onLoadSSHPassphrase?: () => Promise<string>
  socks5PasswordExists?: boolean
  onLoadSOCKS5Password?: () => Promise<string>
  tlsKeyPasswordExists?: boolean
  onLoadTLSKeyPassword?: () => Promise<string>
  showAdvanced?: boolean
  onEnableAdvanced?: () => void
}

interface FileFieldProps {
  field: 'tlsCACert' | 'tlsClientCert' | 'tlsClientKey' | 'sshPrivateKey'
  label: string
  value?: string
  onChange: (value: string) => void
  error?: string
}

function FileField({ field, label, value, onChange, error }: FileFieldProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [readError, setReadError] = useState(false)
  const key = field === 'tlsClientKey' || field === 'sshPrivateKey'
  const id = `field-${field}`
  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    setReadError(false)
    try {
      const text = await file.text()
      if (text.trim()) onChange(text)
      else setReadError(true)
    } catch {
      setReadError(true)
    }
  }
  return (
    <div className="connection-field">
      <label htmlFor={id}>{label}{field === 'sshPrivateKey' && <span className="text-error ml-1">*</span>}</label>
      <div className="flex items-center gap-2">
        <input type="file" className="hidden" ref={fileInput} onChange={read}
          accept={key ? '.pem,.key' : '.pem,.crt,.cer'} aria-label={label} />
        <button className="input connection-browse" id={id} onClick={() => fileInput.current?.click()}
          aria-label={`${value ? (key ? 'Key loaded' : 'Certificate loaded') : 'Choose file'} · ${label}`}>
          {value ? <><Check size={15} className="text-primary" />{key ? 'Key loaded' : 'Certificate loaded'}</>
            : <><FolderOpen size={15} /> Choose file</>}
        </button>
        {value && <button className="icon-btn" title={`Clear ${label}`} onClick={() => { setReadError(false); onChange('') }}>
          <X size={15} />
        </button>}
      </div>
      {(readError || error) && <p className="text-error" role="alert">{readError ? 'Could not read this file.' : error}</p>}
    </div>
  )
}

interface NetworkOptionProps {
  label: string
  description?: string
  field: string
  testId?: string
  checked: boolean
  onChange: (enabled: boolean) => void
  children: ReactNode
}

function NetworkOption({ label, description, checked, field, testId, onChange, children }: NetworkOptionProps) {
  return (
    <section className="connection-network-option">
      <label htmlFor={`field-${field}`}>
        <span>
          <strong>{label}</strong>
          {description && <span className="block text-xs text-text-muted">{description}</span>}
        </span>
        <Toggle field={field} checked={checked} label={`Enable ${label}`} testId={testId} onChange={onChange} />
      </label>
      {checked && <div className="connection-stack">{children}</div>}
    </section>
  )
}

const timeouts = [
  ['connectTimeout', 'Connect Timeout'],
  ['socketTimeout', 'Socket Timeout'],
  ['serverSelectionTimeout', 'Server Selection Timeout'],
] as const

export function NetworkTab({
  data, errors, onChange, sshPasswordExists, onLoadSSHPassword, sshPassphraseExists, onLoadSSHPassphrase,
  socks5PasswordExists, onLoadSOCKS5Password, tlsKeyPasswordExists, onLoadTLSKeyPassword, showAdvanced, onEnableAdvanced,
}: NetworkTabProps) {
  const issue = (field: string) => errors.find(error => error.field === field)?.message
  return (
    <div className="connection-stack">
      {!showAdvanced ? (
        <Notice>To configure TLS/SSL, SSH tunnels or a SOCKS5 proxy, enable{' '}
          <button className="underline font-semibold" onClick={onEnableAdvanced}>Advanced Options</button>.
        </Notice>
      ) : (
        <div className="connection-section">
          <NetworkOption field="tlsEnabled" label="TLS/SSL" testId="tls-enabled" checked={data.tlsEnabled}
            description="Encrypt traffic to the server. Use a PEM certificate and private key for mutual TLS." onChange={tlsEnabled => onChange({ tlsEnabled })}>
            <div className="connection-grid three">
              <FileField label="CA Certificate" field="tlsCACert" value={data.tlsCACert}
                onChange={tlsCACert => onChange({ tlsCACert })} />
              <FileField label="Client Certificate" field="tlsClientCert" value={data.tlsClientCert}
                onChange={tlsClientCert => onChange({ tlsClientCert })} />
              <FileField label="Client Key" field="tlsClientKey" value={data.tlsClientKey}
                onChange={tlsClientKey => onChange({ tlsClientKey })} />
            </div>
            {data.tlsClientKey && (
              <FieldWithError field="tlsClientKeyPassword" label="Client Key Password"
                helpText={tlsKeyPasswordExists ? 'Leave blank to keep the saved password.' : 'Required for an encrypted private key.'}>
                <PasswordField value={data.tlsClientKeyPassword || ''} onChange={tlsClientKeyPassword => onChange({ tlsClientKeyPassword })}
                  passwordExists={tlsKeyPasswordExists} onLoadPassword={onLoadTLSKeyPassword} />
              </FieldWithError>
            )}
            <label className="connection-check">
              <input type="checkbox" id="field-tlsInsecure" checked={data.tlsInsecure}
                onChange={event => onChange({ tlsInsecure: event.target.checked })} />
              Allow invalid certificates (insecure)
            </label>
            {issue('tlsInsecure') && <Notice tone="warning">{issue('tlsInsecure')}</Notice>}
          </NetworkOption>
          <NetworkOption field="sshEnabled" label="SSH Tunnel" testId="ssh-enabled" checked={data.sshEnabled}
            onChange={sshEnabled => onChange({ sshEnabled })}>
            {issue('sshEnabled') && <Notice tone="warning">{issue('sshEnabled')}</Notice>}
            <div className="connection-host">
              <FieldWithError field="sshHost" label="SSH Host" errors={errors} required>
                <input className="input" value={data.sshHost ?? ''} onChange={event => onChange({ sshHost: event.target.value })}
                  placeholder="ssh.example.com" data-testid="ssh-host" spellCheck={false} />
              </FieldWithError>
              <FieldWithError field="sshPort" label="SSH Port" errors={errors} required>
                <input className="input" type="number" min={1} max={65535} value={data.sshPort || ''}
                  onChange={event => onChange({ sshPort: Number(event.target.value) })} />
              </FieldWithError>
            </div>
            <div className="connection-grid">
              <FieldWithError field="sshUser" label="SSH Username" errors={errors} required>
                <input className="input" value={data.sshUser ?? ''} onChange={event => onChange({ sshUser: event.target.value })}
                  placeholder="ubuntu" autoComplete="off" spellCheck={false} />
              </FieldWithError>
              <FieldWithError field="sshAuthMethod" label="Authentication Method" required>
                <select className="input" value={data.sshAuthMethod}
                  onChange={event => onChange({ sshAuthMethod: event.target.value as ConnectionFormData['sshAuthMethod'] })}>
                  <option value="password">Password</option>
                  <option value="privatekey">Private Key</option>
                </select>
              </FieldWithError>
              {data.sshAuthMethod === 'password' ? (
                <FieldWithError field="sshPassword" label="SSH Password" errors={errors} required={!sshPasswordExists}
                  helpText={sshPasswordExists ? 'Leave blank to keep the saved password.' : undefined}>
                  <PasswordField value={data.sshPassword || ''} onChange={sshPassword => onChange({ sshPassword })}
                    passwordExists={sshPasswordExists} onLoadPassword={onLoadSSHPassword} />
                </FieldWithError>
              ) : (
                <>
                  <div className="connection-field">
                    <FileField field="sshPrivateKey" label="SSH Private Key" value={data.sshPrivateKey}
                      onChange={sshPrivateKey => onChange({ sshPrivateKey })} error={issue('sshPrivateKey')} />
                    <p className="text-xs text-text-muted">Choose an OpenSSH or PEM private key.</p>
                  </div>
                  {data.sshPrivateKey && (
                    <FieldWithError field="sshPassphrase" label="Key Passphrase"
                      helpText={sshPassphraseExists ? 'Leave blank to keep the saved passphrase.' : 'Required for an encrypted private key.'}>
                      <PasswordField value={data.sshPassphrase || ''} onChange={sshPassphrase => onChange({ sshPassphrase })}
                        passwordExists={sshPassphraseExists} onLoadPassword={onLoadSSHPassphrase} />
                    </FieldWithError>
                  )}
                </>
              )}
            </div>
          </NetworkOption>
          <NetworkOption field="socks5Enabled" label="SOCKS5 Proxy" checked={data.socks5Enabled}
            onChange={socks5Enabled => onChange({ socks5Enabled })}>
            <div className="connection-host">
              <FieldWithError field="socks5Host" label="Proxy Host" errors={errors} required>
                <input className="input" value={data.socks5Host ?? ''} onChange={event => onChange({ socks5Host: event.target.value })}
                  placeholder="proxy.example.com" spellCheck={false} />
              </FieldWithError>
              <FieldWithError field="socks5Port" label="Proxy Port" errors={errors} required>
                <input className="input" type="number" value={data.socks5Port || ''} min={1} max={65535}
                  onChange={event => onChange({ socks5Port: Number(event.target.value) })} />
              </FieldWithError>
            </div>
            <label className="connection-check">
              <input type="checkbox" checked={data.socks5RequiresAuth} onChange={event => onChange({ socks5RequiresAuth: event.target.checked })} />
              Proxy requires authentication
            </label>
            {data.socks5RequiresAuth && (
              <div className="connection-grid">
                <FieldWithError field="socks5User" label="Proxy Username" errors={errors} required>
                  <input className="input" value={data.socks5User ?? ''} onChange={event => onChange({ socks5User: event.target.value })}
                    placeholder="proxyuser" autoComplete="off" spellCheck={false} />
                </FieldWithError>
                <FieldWithError field="socks5Password" label="Proxy Password" errors={errors} required={!socks5PasswordExists}
                  helpText={socks5PasswordExists ? 'Leave blank to keep the saved password.' : undefined}>
                  <PasswordField value={data.socks5Password || ''} onChange={socks5Password => onChange({ socks5Password })}
                    passwordExists={socks5PasswordExists} onLoadPassword={onLoadSOCKS5Password} />
                </FieldWithError>
              </div>
            )}
          </NetworkOption>
        </div>
      )}
      <div>
        <h3 className="font-semibold mb-2">Timeouts <span className="text-text-muted text-xs font-normal">(seconds)</span></h3>
        <div className="connection-grid three">
          {timeouts.map(([field, label]) => (
            <FieldWithError key={field} field={field} label={label} errors={errors}>
              <input className="input" type="number" min={0} max={300} step="any" value={data[field]}
                onChange={event => onChange({ [field]: Number(event.target.value) })} />
            </FieldWithError>
          ))}
        </div>
      </div>
    </div>
  )
}
