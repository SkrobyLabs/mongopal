import { useEffect, useState } from 'react'
import { Check, Copy, LoaderCircle } from 'lucide-react'

export function CopyButton({ label, value, primary, disabled }: {
  label: string
  value: string | (() => Promise<string>)
  primary?: boolean
  disabled?: boolean
}) {
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'failed'>('ready')
  useEffect(() => {
    if (status !== 'copied' && status !== 'failed') return
    const timer = setTimeout(() => setStatus('ready'), 3000)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    try {
      setStatus('copying')
      const text = typeof value === 'string' ? value : await value()
      if (!text) throw new Error('No value to copy')
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }
  const Icon = status === 'copying' ? LoaderCircle : status === 'copied' ? Check : Copy
  return (
    <button className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`}
      onClick={copy} disabled={disabled || status === 'copying'} aria-live="polite">
      <Icon size={14} className={status === 'copying' ? 'animate-spin' : ''} />
      {status === 'copied' ? 'Copied!' : status === 'failed' ? 'Copy failed' : label}
    </button>
  )
}
