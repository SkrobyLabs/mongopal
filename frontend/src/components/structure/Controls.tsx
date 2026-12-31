import { useEffect, useState, type ReactNode } from 'react'
import { Check, CircleAlert, Copy, LoaderCircle, RefreshCw, Unplug } from 'lucide-react'
import { useNotification } from '../NotificationContext'
import './structure.css'

interface CopyProps {
  label: string
  content: () => string
  compact?: boolean
}

export function CopyButton({ label, content, compact }: CopyProps) {
  const [copied, setCopied] = useState(false)
  const { notify } = useNotification()
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const caption = copied ? 'Copied!' : label
  return (
    <button
      type="button"
      title={caption}
      aria-label={caption}
      className={compact ? 'icon-btn structure-icon' : 'btn btn-secondary structure-copy'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(content())
          setCopied(true)
        } catch {
          notify.error('Failed to copy to clipboard')
        }
      }}
    >
      {copied ? <Check size={15} className="text-primary" /> : <Copy size={15} />}
      {!compact && <span>{caption}</span>}
    </button>
  )
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="structure-message" role="status">
      <LoaderCircle size={20} className="animate-spin text-primary" />
      {children}
    </div>
  )
}

export function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="structure-message">
      <CircleAlert size={20} className="text-error" />
      <p role="alert" className="text-error select-text whitespace-pre-wrap">
        {error}
      </p>
      <button className="btn btn-secondary" onClick={retry}>
        <RefreshCw size={15} />
        Retry
      </button>
    </div>
  )
}

export function Disconnected({ connect }: { connect: () => void }) {
  return (
    <div className="structure-message">
      <Unplug size={24} />
      <p>Not connected to database</p>
      <button className="btn btn-primary" onClick={connect}>
        Connect
      </button>
    </div>
  )
}
