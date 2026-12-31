import { useState, useEffect, FormEvent, KeyboardEvent, ChangeEvent } from 'react'
import { Bookmark, Layers, X } from 'lucide-react'
import { useNotification } from './NotificationContext'
import { SavedQuery, SavedQueryInput } from '../types/wails.d'

const go = window.go?.main?.App

// Re-export SavedQuery for backward compatibility
export type { SavedQuery }

/**
 * Props for the existing query when editing.
 */
export interface ExistingQuery {
  id: string
  name: string
  description?: string
  queryMode?: SavedQuery['queryMode']
  formatVersion?: number
}

/**
 * Props for the SaveQueryModal component.
 */
export interface SaveQueryModalProps {
  /** Whether the modal is open */
  isOpen: boolean
  /** Callback when the modal is closed */
  onClose: () => void
  /** Connection ID for the query context */
  connectionId: string
  /** Database name for the query context */
  database: string
  /** Collection name for the query context */
  collection: string
  /** The query string to save */
  query: string
  queryMode?: 'mongo' | 'sql'
  /** If provided, we're editing an existing query */
  existingQuery?: ExistingQuery | null
  /** Callback when the query is saved */
  onSaved?: (saved: SavedQuery) => void
}

/**
 * Modal for saving or editing a query.
 */
export default function SaveQueryModal({
  isOpen,
  onClose,
  connectionId,
  database,
  collection,
  query,
  queryMode = 'mongo',
  existingQuery = null,
  onSaved,
}: SaveQueryModalProps): React.ReactElement | null {
  const { notify } = useNotification()
  const [name, setName] = useState<string>('')
  const [description, setDescription] = useState<string>('')
  const [saving, setSaving] = useState<boolean>(false)

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      if (existingQuery) {
        setName(existingQuery.name || '')
        setDescription(existingQuery.description || '')
      } else {
        setName('')
        setDescription('')
      }
    }
  }, [isOpen, existingQuery])

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()

    if (!name.trim()) {
      notify.error('Please enter a name for the query')
      return
    }

    setSaving(true)
    try {
      const queryData: SavedQueryInput = {
        id: existingQuery?.id,
        name: name.trim(),
        description: description.trim(),
        connectionId,
        database,
        collection,
        query,
        // Renaming old saves must not reinterpret their filter-only payload.
        queryMode: existingQuery ? existingQuery.queryMode : queryMode,
        formatVersion: existingQuery ? existingQuery.formatVersion : 1,
      }

      if (go?.SaveQuery) {
        const saved = await go.SaveQuery(queryData)
        notify.success(existingQuery ? 'Query updated' : 'Query saved')
        onSaved?.(saved)
        onClose()
      }
    } catch (err) {
      const error = err as Error
      notify.error(error?.message || 'Failed to save query')
    } finally {
      setSaving(false)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && !saving) {
      e.stopPropagation()
      onClose()
    }
  }

  const handleNameChange = (e: ChangeEvent<HTMLInputElement>): void => {
    setName(e.target.value)
  }

  const handleDescriptionChange = (e: ChangeEvent<HTMLTextAreaElement>): void => {
    setDescription(e.target.value)
  }

  if (!isOpen) return null

  const mode = existingQuery?.queryMode ?? queryMode
  const title = existingQuery ? 'Edit Saved Query' : 'Save Query'
  return (
    <div className="dialog-backdrop fixed inset-0 z-[60] flex items-center justify-center p-5" onKeyDown={handleKeyDown}>
      <form role="dialog" aria-modal="true" aria-label={title} onSubmit={handleSubmit}
        className="dialog-panel w-full max-w-[540px] max-h-full flex flex-col">
        <header className="dialog-header">
          <span className="dialog-mark"><Bookmark size={16} /></span>
          <h3 className="dialog-title">{title}</h3>
          <button type="button" className="icon-btn ml-auto" title="Close" aria-label="Close" onClick={onClose} disabled={saving}>
            <X size={16} />
          </button>
        </header>
        <div className="overflow-auto p-5 space-y-4">
          <div>
            <label htmlFor="query-name" className="block font-medium mb-1.5">
              Name <span className="text-error">*</span>
            </label>
            <input
              data-dialog-initial
              id="query-name"
              type="text"
              className="input"
              placeholder="e.g., Active Users"
              value={name}
              onChange={handleNameChange}
              disabled={saving}
              required
              maxLength={100}
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="query-description" className="block font-medium mb-1.5">
              Description <span className="text-text-muted font-normal">(optional)</span>
            </label>
            <textarea
              id="query-description"
              className="input block resize-y"
              placeholder="e.g., Users who logged in last 7 days"
              value={description}
              onChange={handleDescriptionChange}
              disabled={saving}
              rows={2}
              maxLength={500}
              autoComplete="off"
            />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Layers size={15} className="text-text-muted shrink-0" />
              <span className="font-medium break-all select-text">{database} &gt; {collection}</span>
              <span className="ml-auto text-text-muted text-xs">{mode === 'sql' ? 'SQL' : 'MongoDB'}</span>
            </div>
            <pre className="query-code max-h-28" aria-label="Query preview">{query}</pre>
          </div>
        </div>
        <footer className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
            <Bookmark size={15} />
            {saving ? 'Saving...' : existingQuery ? 'Update' : 'Save'}
          </button>
        </footer>
      </form>
    </div>
  )
}
