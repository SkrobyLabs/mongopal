import type { ReactNode } from 'react'
import { Download, Link2, LockKeyhole, Upload, X } from 'lucide-react'

export type Format = 'uri' | 'encrypted'

export function FormatPicker({ format, onChange, bulk = false, disabled }: {
  format: Format
  onChange: (format: Format) => void
  bulk?: boolean
  disabled?: boolean
}) {
  return (
    <div className="segmented connection-format" role="radiogroup" aria-label="Format">
      <label>
        <input type="radio" name="connection-format" checked={format === 'uri'} onChange={() => onChange('uri')} disabled={disabled} />
        <Link2 size={14} /> {bulk ? 'URI List' : 'Connection URI'}
      </label>
      <label>
        <input type="radio" name="connection-format" checked={format === 'encrypted'} onChange={() => onChange('encrypted')} disabled={disabled} />
        <LockKeyhole size={14} /> Encrypted Bundle
      </label>
    </div>
  )
}

export function ShareSheet({ children, title, onClose, busy, importing, footer }: {
  children: ReactNode
  title: string
  onClose: () => void
  busy?: boolean
  importing?: boolean
  footer: ReactNode
}) {
  const Icon = importing ? Download : Upload
  return (
    <div className="dialog-backdrop connection-backdrop fixed inset-0 z-[60] flex items-center justify-center">
      <section className="dialog-panel connection-panel connection-share" role="dialog" aria-modal="true"
        aria-labelledby="connection-share-title" onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!busy) onClose()
          }
        }}>
        <header className="dialog-header">
          <span className="dialog-mark"><Icon size={16} /></span>
          <h3 className="dialog-title flex-1 truncate" id="connection-share-title" title={title}>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={busy}><X size={16} /></button>
        </header>
        <div className="connection-share-body">{children}</div>
        <footer className="dialog-footer">{footer}</footer>
      </section>
    </div>
  )
}
