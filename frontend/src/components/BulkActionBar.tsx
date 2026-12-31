import { useEffect } from 'react'
import { hasModal } from '../hooks/useDialogFocus'
import { Columns2, Trash2, Upload, X } from 'lucide-react'

// Detect platform for keyboard shortcut display
const isMac: boolean = typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0

/**
 * Props for the BulkActionBar component
 */
export interface BulkActionBarProps {
  /** Number of selected documents */
  selectedCount: number
  readOnly?: boolean
  active?: boolean
  onCompare?: () => void
  /** Callback when clear selection is triggered */
  onClear: () => void
  /** Callback when delete action is triggered */
  onDelete: () => void
  /** Callback when export action is triggered */
  onExport: () => void
  /** Whether a delete operation is in progress */
  isDeleting?: boolean
  /** Whether an export operation is in progress */
  isExporting?: boolean
}

export default function BulkActionBar({
  selectedCount,
  readOnly = false,
  active = true,
  onCompare,
  onClear,
  onDelete,
  onExport,
  isDeleting = false,
  isExporting = false
}: BulkActionBarProps): JSX.Element {
  // Handle keyboard shortcuts when the bar is visible
  useEffect(() => {
    if (!active) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || hasModal() || document.querySelector('.query-popover, .query-context-menu')) return
      // Don't handle if user is typing in an input/textarea
      const target = e.target as HTMLElement
      if ((target instanceof HTMLInputElement && target.type !== 'checkbox') ||
          target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) {
        return
      }

      // Escape: Clear selection
      if (e.key === 'Escape') {
        e.preventDefault()
        onClear()
        return
      }

      // Delete/Backspace: Trigger delete confirmation
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isDeleting && !readOnly) {
        e.preventDefault()
        onDelete()
        return
      }

      // Cmd/Ctrl+E: Trigger export
      if ((e.metaKey || e.ctrlKey) && e.key === 'e' && !isExporting) {
        e.preventDefault()
        onExport()
        return
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClear, onDelete, onExport, isDeleting, isExporting, active, readOnly])

  const count = `${selectedCount} document${selectedCount !== 1 ? 's' : ''}`

  return (
    <div role="toolbar" aria-label={`Bulk actions for ${selectedCount} selected document${selectedCount !== 1 ? 's' : ''}`}
      className="query-bulk-actions">
      <span role="status" className="font-semibold text-primary">{count} selected</span>
      <span className="text-xs text-text-muted query-selection-scope">Current page</span>
      <button className="btn btn-ghost query-toolbar-btn" onClick={onClear}
        aria-label="Clear selection (Escape)" title="Clear selection (Escape)">
        <X size={15} /> <span className="query-result-label">Clear</span>
      </button>
      <div className="query-result-actions" role="group" aria-label="Bulk actions">
        {selectedCount === 2 && onCompare && (
          <button className="btn btn-secondary query-toolbar-btn" onClick={onCompare}
            aria-label="Compare selected documents" title="Compare selected documents">
            <Columns2 size={15} /> <span>Compare</span>
          </button>
        )}
        <button className="btn btn-secondary query-toolbar-btn" onClick={onExport} disabled={isExporting}
          aria-label={`Export ${count} (${isMac ? 'Cmd' : 'Ctrl'}+E)`}
          title={`Export selected (${isMac ? 'Cmd' : 'Ctrl'}+E)`}>
          <Upload size={15} /> <span>{isExporting ? 'Exporting...' : 'Export'}</span>
        </button>
        {!readOnly && (
          <button className="btn btn-secondary query-toolbar-btn query-delete-button" onClick={onDelete} disabled={isDeleting}
            aria-label={`Delete ${count} (Delete key)`} title="Delete selected (Delete)">
            <Trash2 size={15} /> <span>{isDeleting ? 'Deleting...' : 'Delete'}</span>
          </button>
        )}
      </div>
    </div>
  )
}
