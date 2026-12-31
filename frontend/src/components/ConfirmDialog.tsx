import { useEffect, useId, useRef, ReactNode } from 'react'
import { CircleHelp, TriangleAlert } from 'lucide-react'
import { DeleteConfirmation, useDeleteConfirmation, type DeletePolicy } from './DeleteConfirmation'

export interface ConfirmDialogProps {
  /** Whether the dialog is open */
  open: boolean
  /** Dialog title */
  title: string
  /** Dialog message - can be a string or JSX */
  message: string | ReactNode
  /** Label for the confirm button */
  confirmLabel?: string
  /** Label for the cancel button */
  cancelLabel?: string
  /** Whether this is a dangerous action (affects styling and focus behavior) */
  danger?: boolean
  protection?: DeletePolicy
  /** Callback when user confirms the action */
  onConfirm: () => void
  /** Callback when user cancels the action */
  onCancel: () => void
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  protection,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): ReactNode {
  const heading = useId()
  const description = useId()
  const state = useDeleteConfirmation(open, protection)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) {
      // For danger dialogs, focus Cancel button to prevent accidental confirmation
      if (danger && cancelRef.current) {
        cancelRef.current.focus()
      } else if (confirmRef.current) {
        confirmRef.current.focus()
      }
    }
  }, [open, danger])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        onCancel()
      } else if (e.key === 'Enter' && !danger && state.allowed && !(e.target instanceof HTMLElement)) {
        // Only auto-confirm on Enter for non-danger dialogs
        onConfirm()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, danger, onConfirm, onCancel, state.allowed])

  if (!open) return null

  const Icon = danger ? TriangleAlert : CircleHelp
  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center z-[60] p-6">
      <section role="alertdialog" aria-modal="true" aria-labelledby={heading} aria-describedby={description}
        className="dialog-panel w-full max-w-[432px] flex flex-col max-h-full">
        <header className="dialog-header">
          <span className={danger ? 'inline-grid place-items-center rounded-lg w-8 h-8 shrink-0 bg-error-dark text-error' : 'dialog-mark'}>
            <Icon size={17}/>
          </span>
          <h2 id={heading} className="dialog-title break-all">{title}</h2>
        </header>
        <div className="overflow-y-auto space-y-4 p-5 text-text-secondary select-text">
          <div id={description} className="break-words leading-relaxed">
            {typeof message === 'string' ? <p className="whitespace-pre-line">{message}</p> : message}
          </div>
          <DeleteConfirmation state={state}/>
        </div>
        <footer className="dialog-footer">
          <button ref={cancelRef} className="btn btn-secondary" data-dialog-initial={danger || undefined} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button ref={confirmRef} className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={!state.allowed} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  )
}
