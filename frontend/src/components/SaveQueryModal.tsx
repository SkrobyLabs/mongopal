import { useState, useEffect, useRef, FormEvent, KeyboardEvent, ChangeEvent } from 'react'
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
  const nameInputRef = useRef<HTMLInputElement>(null)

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
      // Focus name input after modal renders
      setTimeout(() => nameInputRef.current?.focus(), 100)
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

  return (
    <div
      className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
      onKeyDown={handleKeyDown}
    >
      <div className="bg-surface text-text border border-border rounded-lg shadow-xl w-full max-w-md">
        <div className="px-4 py-3 border-b border-border">
          <h3 className="text-lg font-medium text-text">
            {existingQuery ? 'Edit Saved Query' : 'Save Query'}
          </h3>
          <p className="text-sm text-text-muted mt-0.5">
            {database} &gt; {collection}
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-4 space-y-4">
            {/* Name input */}
            <div>
              <label htmlFor="query-name" className="block text-sm font-medium text-text-secondary mb-1">
                Name <span className="text-error">*</span>
              </label>
              <input
                ref={nameInputRef}
                id="query-name"
                type="text"
                className="input w-full"
                placeholder="e.g., Active Users"
                value={name}
                onChange={handleNameChange}
                disabled={saving}
                maxLength={100}
                autoComplete="off"
              />
            </div>

            {/* Description input */}
            <div>
              <label htmlFor="query-description" className="block text-sm font-medium text-text-secondary mb-1">
                Description <span className="text-text-dim">(optional)</span>
              </label>
              <textarea
                id="query-description"
                className="input w-full resize-none"
                placeholder="e.g., Users who logged in last 7 days"
                value={description}
                onChange={handleDescriptionChange}
                disabled={saving}
                rows={2}
                maxLength={500}
                autoComplete="off"
              />
            </div>

            {/* Query preview */}
            <div>
              <label className="block text-sm font-medium text-text-secondary mb-1">
                Query
              </label>
              <pre className="bg-background border border-border rounded p-2 text-xs text-text-muted font-mono overflow-auto max-h-24">
                {query}
              </pre>
            </div>
          </div>

          <div className="px-4 py-3 border-t border-border flex justify-end gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || !name.trim()}
            >
              {saving ? 'Saving...' : existingQuery ? 'Update' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
