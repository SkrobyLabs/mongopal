import { useState, useEffect, useRef, useReducer } from 'react'
import { SavedQuery } from '../types/wails.d'
import { buildFullQuery } from '../utils/queryParser'

import { BookMarked } from 'lucide-react'
import { QueryList } from './QueryPopover'

const go = window.go?.main?.App

/** Decode old filter-only saves without changing full editor text. */
export function getSavedQueryEditorState(saved: SavedQuery): { text: string; mode: 'mongo' | 'sql' } {
  if (saved.formatVersion === 1) {
    return { text: saved.query, mode: saved.queryMode === 'sql' ? 'sql' : 'mongo' }
  }
  return { text: buildFullQuery(saved.collection, saved.query), mode: 'mongo' }
}

/**
 * Props for the SavedQueriesDropdown component.
 */
export interface SavedQueriesDropdownProps {
  /** Connection ID to filter queries */
  connectionId: string
  /** Database name to filter queries */
  database: string
  /** Collection name to filter queries */
  collection: string
  /** Callback when a query is selected */
  onSelectQuery?: (query: SavedQuery) => void
  /** Callback to open the queries manager */
  onManageQueries?: () => void
  /** Trigger to refresh the queries list */
  refreshTrigger?: number
}

/**
 * Dropdown showing saved queries for the current collection.
 */
export default function SavedQueriesDropdown({
  connectionId,
  database,
  collection,
  onSelectQuery,
  onManageQueries,
  refreshTrigger = 0,
}: SavedQueriesDropdownProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState<boolean>(false)
  const [queries, setQueries] = useState<SavedQuery[]>([])
  const [loading, setLoading] = useState<boolean>(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [menuRevision, refreshMenu] = useReducer((value: number) => value + 1, 0)

  // Opening the menu can refresh the list before its initial count has loaded.
  useEffect(() => {
    if (!connectionId || !database || !collection) {
      setQueries([])
      setLoading(false)
      return
    }

    let cancelled = false
    async function loadQueries() {
      setLoading(true)
      try {
        const result = await go?.ListSavedQueries?.(connectionId, database, collection)
        if (!cancelled) setQueries(result || [])
      } catch (err) {
        if (cancelled) return
        console.error('Failed to fetch saved queries:', err)
        setQueries([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadQueries()
    return () => { cancelled = true }
  }, [connectionId, database, collection, refreshTrigger, menuRevision])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost query-toolbar-btn"
        onClick={() => {
          if (!isOpen) refreshMenu()
          setIsOpen(!isOpen)
        }}
        aria-label={queries.length ? `Saved ${queries.length} ${queries.length === 1 ? 'query' : 'queries'}` : 'Saved queries'}
        aria-expanded={isOpen}
        title={queries.length ? 'Saved Queries' : 'No saved queries'}
      >
        <BookMarked size={15} />
        <span className="query-library-label">Saved</span>{' '}
        {queries.length > 0 && <span className="query-saved-count">{queries.length}</span>}
      </button>
      {isOpen && (
        <QueryList
          anchor={buttonRef}
          label="Saved Queries"
          placeholder="Search saved queries"
          empty={loading ? 'Loading...' : 'No saved queries for this collection'}
          onClose={() => setIsOpen(false)}
          choices={queries.map(query => ({
            title: query.name,
            detail: query.description || `${query.database}.${query.collection}`,
            language: query.queryMode === 'sql' ? 'SQL' : 'MongoDB',
            search: query.query,
            onSelect: () => onSelectQuery?.(query),
          }))}
          footer={
            <div className="flex flex-wrap items-center text-xs text-text-muted gap-x-2">
              <button type="button" className="font-medium text-primary" onClick={() => {
                setIsOpen(false)
                onManageQueries?.()
              }}>
                Manage All
              </button>
              <p>Load into editor, then Run when ready</p>
            </div>
          }
        />
      )}
    </>
  )
}
