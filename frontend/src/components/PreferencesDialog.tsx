import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import './Preferences.css'

interface PreferencesDialogProps {
  title: string
  icon: LucideIcon
  className: string
  children: ReactNode
  status?: ReactNode
  footer: ReactNode
  onClose: () => void
}

export default function PreferencesDialog({
  title, icon: Icon, className, children, status, footer, onClose,
}: PreferencesDialogProps) {
  const heading = useId()
  const panel = useRef<HTMLElement>(null)

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== 'Escape') return
      // A nested confirmation handles its own Escape.
      if (!panel.current?.querySelector('[aria-modal="true"]')) onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])

  return (
    <div className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center px-4 pt-9 pb-4">
      <section ref={panel} role="dialog" aria-modal="true" aria-labelledby={heading}
        className={`dialog-panel preferences-dialog ${className}`}>
        <header className="dialog-header">
          <span className="dialog-mark"><Icon size={16} /></span>
          <h2 className="dialog-title" id={heading}>{title}</h2>
          {status}
          <button className="icon-btn ml-auto" title="Close" aria-label={`Close ${title}`} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        {children}
        <footer className="dialog-footer">{footer}</footer>
      </section>
    </div>
  )
}
