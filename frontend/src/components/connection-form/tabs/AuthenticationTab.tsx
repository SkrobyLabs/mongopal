import type { ConnectionFormData, AuthMechanism, ValidationError } from '../ConnectionFormTypes'
import { FieldWithError } from '../components/FieldWithError'
import { PasswordField } from '../components/PasswordField'
import { Notice } from '../components/ConnectionControls'

interface AuthenticationTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  onChange: (updates: Partial<ConnectionFormData>) => void
  passwordExists?: boolean
  onLoadPassword?: () => Promise<string>
  showAdvanced?: boolean
}

export function AuthenticationTab({ data, errors, onChange, passwordExists, onLoadPassword, showAdvanced }: AuthenticationTabProps) {
  function changeMechanism(authMechanism: AuthMechanism) {
    const external = authMechanism === 'mongodb-aws' || authMechanism === 'x509'
    const updates: Partial<ConnectionFormData> = { authMechanism }
    if (external) updates.authDatabase = '$external'
    else if (data.authDatabase === '$external') updates.authDatabase = 'admin'
    if (authMechanism === 'none' || authMechanism === 'mongodb-aws') updates.username = ''
    if (external || authMechanism === 'none') updates.password = ''
    onChange(updates)
  }
  return (
    <div className="connection-stack">
      <FieldWithError field="authMechanism" label="Authentication Mechanism" errors={errors} required>
        <select value={data.authMechanism} className="input" data-testid="auth-mechanism"
          onChange={event => changeMechanism(event.target.value as AuthMechanism)}>
          <option value="none">None</option>
          <option value="scram-sha-1">SCRAM-SHA-1</option>
          <option value="scram-sha-256">SCRAM-SHA-256</option>
          <option value="x509">X.509 Certificate</option>
          <option value="mongodb-aws">MongoDB AWS (IAM)</option>
          <option value="kerberos">Kerberos (GSSAPI)</option>
        </select>
      </FieldWithError>
      {data.authMechanism === 'none' ? (
        <Notice>MongoPal will connect without credentials. Choose a mechanism if your server requires sign-in.</Notice>
      ) : data.authMechanism === 'mongodb-aws' ? (
        <Notice>MongoDB AWS uses IAM roles or the AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY environment variables.</Notice>
      ) : (
        <>
          <div className="connection-grid">
            <FieldWithError field="username" label="Username" errors={errors} required>
              <input className="input" value={data.username ?? ''} onChange={event => onChange({ username: event.target.value })}
                placeholder="admin" autoComplete="off" spellCheck={false} data-testid="username" />
            </FieldWithError>
            {data.authMechanism !== 'x509' && (
              <FieldWithError field="password" label="Password" errors={errors}
                helpText={passwordExists ? 'Leave blank to keep the saved password.' : undefined}>
                <PasswordField value={data.password || ''} onChange={password => onChange({ password })}
                  passwordExists={passwordExists} onLoadPassword={onLoadPassword} />
              </FieldWithError>
            )}
            {showAdvanced && (
              <FieldWithError field="authDatabase" label="Authentication Database" errors={errors}
                helpText="Database used to authenticate this user.">
                <input className="input" value={data.authDatabase ?? ''} onChange={event => onChange({ authDatabase: event.target.value })}
                  placeholder="admin" disabled={data.authMechanism === 'x509'} />
              </FieldWithError>
            )}
          </div>
          {data.authMechanism === 'x509'
            ? <Notice tone={data.tlsEnabled ? 'info' : 'warning'}>Configure the TLS client certificate and private key in the Network tab.</Notice>
            : <Notice tone="private">Revealing a password requires identity verification. It hides again after 30 seconds.</Notice>}
        </>
      )}
    </div>
  )
}
