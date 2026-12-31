import { useEffect, useId } from 'react'
import { FileText, Layers, Pencil, Server, TriangleAlert, X } from 'lucide-react'

interface DocumentCloseDialogProps {
  connection: string
  namespace: string
  documentId: string
  isInsert: boolean
  busy: boolean
  discarding: boolean
  writeBlocked: boolean
  onCancel: () => void
  onDiscard: () => void
  onSave: () => void
}

export default function DocumentCloseDialog({
  connection, namespace, documentId, isInsert, busy, discarding, writeBlocked, onCancel, onDiscard, onSave,
}: DocumentCloseDialogProps) {
  const headingId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy && !event.defaultPrevented) {
        event.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [busy, onCancel])

  return (
    <div className="dialog-backdrop fixed inset-0 z-[60] flex items-center justify-center p-6">
      <section className="dialog-panel document-close" role="alertdialog" aria-modal="true"
        aria-labelledby={headingId} aria-describedby={descriptionId}>
        <header className="dialog-header">
          <span className="dialog-mark"><Pencil size={16} /></span>
          <h2 className="dialog-title" id={headingId}>Save changes before closing?</h2>
          <button className="icon-btn ml-auto" disabled={busy} aria-label="Close prompt" title="Close prompt (Escape)" onClick={onCancel}>
            <X size={16} />
          </button>
        </header>
        <div id={descriptionId} className="p-5 overflow-auto">
          <dl>
            <div><dt><FileText size={15} />Document</dt><dd className="font-mono">{documentId}</dd></div>
            <div><dt><Layers size={15} />Collection</dt><dd>{namespace}</dd></div>
            <div><dt><Server size={15} />Connection</dt><dd>{connection}</dd></div>
          </dl>
          <p>
            <TriangleAlert size={16} />
            {writeBlocked
              ? 'Saving requires a writable connection. Discarding removes your unsaved changes.'
              : isInsert
                ? 'Saving inserts a new document. Discarding removes this draft.'
                : 'Discarding removes your unsaved changes to this document.'}
          </p>
        </div>
        <footer className="dialog-footer">
          <button className="btn btn-secondary" data-dialog-initial onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="btn btn-ghost" onClick={onDiscard} disabled={busy}>
            {discarding ? 'Discarding...' : 'Discard'}
          </button>
          <button className="btn btn-primary" onClick={onSave} disabled={busy || writeBlocked}>
            {busy && !discarding ? 'Saving...' : 'Save'}
          </button>
        </footer>
      </section>
    </div>
  )
}
