import { useEffect, useState, type AriaAttributes } from 'react'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'

interface PasswordFieldProps extends AriaAttributes {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoComplete?: string
  testId?: string
  passwordExists?: boolean
  onLoadPassword?: () => Promise<string>
}

export function PasswordField({
  value,
  onChange,
  placeholder = '••••••••',
  autoComplete = 'new-password',
  testId,
  passwordExists = false,
  onLoadPassword,
  ...field
}: PasswordFieldProps) {
  const [revealed, setRevealed] = useState(false)
  const [authenticating, setAuthenticating] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!revealed) return
    const timer = setTimeout(() => setRevealed(false), 30000)
    return () => clearTimeout(timer)
  }, [revealed])

  async function toggleReveal() {
    if (revealed) return setRevealed(false)
    setAuthenticating(true)
    setError(false)
    try {
      const go = window.go?.main?.App
      if (!go?.AuthenticateForPasswordReveal) throw new Error('Authentication unavailable')
      if (!await go.IsAuthenticatedForPasswordReveal?.()) await go.AuthenticateForPasswordReveal()
      if (passwordExists && !value && onLoadPassword) {
        const loaded = await onLoadPassword()
        if (!loaded) throw new Error('Password unavailable')
        onChange(loaded)
      }
      setRevealed(true)
    } catch {
      setError(true)
    } finally {
      setAuthenticating(false)
    }
  }

  const Icon = authenticating ? LoaderCircle : revealed ? EyeOff : Eye
  const title = revealed ? 'Hide password' : 'Reveal password (requires authentication)'
  return (
    <>
      <div className="connection-password">
        <input {...field} className="input" type={revealed ? 'text' : 'password'} value={value}
          onChange={event => { setError(false); onChange(event.target.value) }}
          autoComplete={autoComplete} placeholder={placeholder} data-testid={testId} spellCheck={false} />
        <button className="icon-btn" type="button" title={title} aria-label={title}
          disabled={authenticating || (!value && !passwordExists)} onClick={toggleReveal}>
          <Icon size={15} className={authenticating ? 'animate-spin' : ''} />
        </button>
      </div>
      {error && <p role="alert" className="text-error">Could not verify your identity or load the password.</p>}
    </>
  )
}
