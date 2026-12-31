import { useState, useEffect, useCallback, ChangeEvent } from 'react'
import { ArrowRight, BookMarked, Check, Copy, Layers, Pencil, Search, Table2, Terminal, Trash2, X } from 'lucide-react'
import { useNotification } from './NotificationContext'
import ConfirmDialog from './ConfirmDialog'
import SaveQueryModal from './SaveQueryModal'
import { SavedQuery } from '../types/wails.d'

const go = window.go?.main?.App

/** Group by options for organizing queries */
export type GroupByOption = 'collection' | 'database' | 'none'

/**
 * Props for the SavedQueriesManager component.
 */
export interface SavedQueriesManagerProps {
  /** Whether the modal is open */
  isOpen: boolean
  /** Callback when the modal is closed */
  onClose: () => void
  /** Connection ID to filter queries */
  connectionId: string
  /** Optional database filter */
  database?: string
  /** Optional collection filter */
  collection?: string
  /** Callback when a query is selected to use */
  onQuerySelected?: (query: SavedQuery) => void
  /** Callback when queries are changed (added, updated, deleted) */
  onQueriesChanged?: () => void
}

/**
 * Modal for managing all saved queries (list, edit, delete).
 */
export default function SavedQueriesManager({
  isOpen,
  onClose,
  connectionId,
  database = '',
  collection = '',
  onQuerySelected,
  onQueriesChanged,
}: SavedQueriesManagerProps): React.ReactElement | null {
  const { notify } = useNotification()
  const [queries, setQueries] = useState<SavedQuery[]>([])
  const [loading, setLoading] = useState<boolean>(false)
  const [filter, setFilter] = useState<string>('')
  const [groupBy, setGroupBy] = useState<GroupByOption>('collection')

  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Edit modal state
  const [editingQuery, setEditingQuery] = useState<SavedQuery | null>(null)

  // Delete confirmation state
  const [queryToDelete, setQueryToDelete] = useState<SavedQuery | null>(null)
  const [deleting, setDeleting] = useState<boolean>(false)

  // Fetch all queries for the connection
  const fetchQueries = useCallback(async (): Promise<void> => {
    if (!connectionId) return

    setLoading(true)
    try {
      if (go?.ListSavedQueries) {
        // Fetch all queries for this connection
        const result = await go.ListSavedQueries(connectionId, '', '')
        setQueries(result || [])
      }
    } catch (err) {
      console.error('Failed to fetch saved queries:', err)
      notify.error('Failed to load saved queries')
      setQueries([])
    } finally {
      setLoading(false)
    }
  }, [connectionId, notify])

  useEffect(() => {
    if (isOpen) {
      setSelectedId(null)
      setFilter('')
      fetchQueries()
    }
  }, [isOpen, fetchQueries])

  // Filter queries based on search
  const filteredQueries = queries.filter((q) => {
    if (!filter) return true
    const searchLower = filter.toLowerCase()
    return (
      q.name.toLowerCase().includes(searchLower) ||
      q.description?.toLowerCase().includes(searchLower) ||
      q.database.toLowerCase().includes(searchLower) ||
      q.collection.toLowerCase().includes(searchLower) ||
      q.query.toLowerCase().includes(searchLower)
    )
  })

  // A database name may be an inherited JS property such as "constructor".
  const groups = new Map<string, SavedQuery[]>()
  for (const query of filteredQueries) {
    const key = groupBy === 'none' ? '' : groupBy === 'database' ? query.database : `${query.database}.${query.collection}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(query)
  }
  const groupedQueries = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  const selected = filteredQueries.find(query => query.id === selectedId) ?? groupedQueries[0]?.[1][0]

  const handleDelete = async (): Promise<void> => {
    if (!queryToDelete || deleting) return

    setDeleting(true)
    try {
      if (go?.DeleteSavedQuery) {
        await go.DeleteSavedQuery(queryToDelete.id)
        notify.success('Query deleted')
        setQueries((prev) => prev.filter((q) => q.id !== queryToDelete.id))
        onQueriesChanged?.()
      }
    } catch (err) {
      const error = err as Error
      notify.error(error?.message || 'Failed to delete query')
    } finally {
      setDeleting(false)
      setQueryToDelete(null)
    }
  }

  const handleCopyQuery = async (query: SavedQuery): Promise<void> => {
    try {
      await navigator.clipboard.writeText(query.query)
      notify.success('Query copied to clipboard')
    } catch {
      notify.error('Failed to copy query')
    }
  }

  const handleEditSaved = (savedQuery: SavedQuery): void => {
    // Update the query in the list
    setQueries((prev) =>
      prev.map((q) => (q.id === savedQuery.id ? savedQuery : q))
    )
    setEditingQuery(null)
    onQueriesChanged?.()
  }

  const matchesContext = (query: SavedQuery): boolean =>
    query.connectionId === connectionId && (!database || query.database === database) && (!collection || query.collection === collection)

  const handleSelectQuery = (query: SavedQuery): void => {
    if (!matchesContext(query)) return
    onQuerySelected?.(query)
    onClose()
  }

  const handleFilterChange = (e: ChangeEvent<HTMLInputElement>): void => {
    setFilter(e.target.value)
  }

  const handleGroupByChange = (e: ChangeEvent<HTMLSelectElement>): void => {
    setGroupBy(e.target.value as GroupByOption)
  }

  if (!isOpen) return null

  return (
    <>
      <div className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center p-5">
        <div className="dialog-panel w-full max-w-[640px] max-h-full flex flex-col" role="dialog"
          aria-modal="true" aria-label="Manage saved queries"
          onKeyDown={event => {
            if (event.key === 'Escape' && !editingQuery && !queryToDelete) {
              event.stopPropagation()
              onClose()
            }
          }}>
          <header className="dialog-header">
            <span className="dialog-mark"><BookMarked size={16} /></span>
            <h3 className="dialog-title">Manage saved queries</h3>
            <span className="text-xs text-text-muted">{queries.length} saved {queries.length === 1 ? 'query' : 'queries'}</span>
            <button className="icon-btn ml-auto" onClick={onClose} title="Close" aria-label="Close"><X size={16} /></button>
          </header>
          <div className="px-5 pt-4 pb-3 flex items-center gap-3">
            <div className="query-search flex-1">
              <Search size={15} />
              <input
                type="text"
                className="input"
                placeholder="Search queries..."
                aria-label="Search saved queries"
                data-dialog-initial
                value={filter}
                onChange={handleFilterChange}
                autoComplete="off"
              />
            </div>
            <select aria-label="Group saved queries" className="input !w-auto" value={groupBy} onChange={handleGroupByChange}>
              <option value="collection">Group by Collection</option>
              <option value="database">Group by Database</option>
              <option value="none">No Grouping</option>
            </select>
          </div>
          <div className="mx-5 overflow-y-auto min-h-[72px] max-h-[38vh]" aria-label="Saved queries">
            {loading ? (
              <div className="py-8 text-center text-text-muted" role="status">Loading...</div>
            ) : queries.length === 0 ? (
              <div className="py-8 text-center text-text-muted">
                <p>No saved queries yet</p>
                <p className="mt-1 text-xs">Save a query from the collection view to see it here</p>
              </div>
            ) : filteredQueries.length === 0 ? (
              <div className="py-8 text-center text-text-muted">No queries match your search</div>
            ) : (
              <div className="space-y-4">
                {groupedQueries.map(([name, items]) => (
                  <section key={name}>
                    {groupBy !== 'none' && (
                      <h4 className="mb-2 flex items-center gap-2 text-xs text-text-muted">
                        <Layers size={14} className="shrink-0" />
                        <span className="break-all">{name}</span>
                      </h4>
                    )}
                    <div className="border border-border rounded-lg overflow-hidden divide-y divide-border">
                      {items.map(query => {
                        const isSql = query.queryMode === 'sql'
                        const Icon = isSql ? Table2 : Terminal
                        return (
                          <button
                            key={query.id}
                            className="query-saved-row"
                            aria-pressed={selected?.id === query.id}
                            title={query.name}
                            onClick={() => setSelectedId(query.id)}
                            onDoubleClick={() => handleSelectQuery(query)}
                          >
                            <Icon size={15} className="shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{query.name}</span>
                              {groupBy !== 'collection' && <span className="block truncate text-text-muted text-xs">{query.database}.{query.collection}</span>}
                            </span>
                            <span className="text-xs text-text-muted">{isSql ? 'SQL' : 'MongoDB'}</span>
                            {selected?.id === query.id && <Check size={15} />}
                          </button>
                        )
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
          {!loading && selected && (
            <div className="px-5 pt-3 overflow-y-auto max-h-[32vh]">
              <div className="flex items-center justify-between mb-2 gap-2">
                <h4 className="font-medium">Query preview</h4>
                <button type="button" className="btn btn-ghost" title="Copy query" onClick={() => handleCopyQuery(selected)}>
                  <Copy size={14} /> Copy
                </button>
              </div>
              {selected.description && <p className="text-text-muted mb-2 break-words select-text">{selected.description}</p>}
              <pre className="query-code">{selected.query}</pre>
              {!matchesContext(selected) && (
                <p className="mt-2 text-xs text-text-muted break-all">Open {selected.database}.{selected.collection} to use this query.</p>
              )}
            </div>
          )}
          <footer className="dialog-footer mt-4">
            {selected && !loading ? (
              <>
                <button className="btn btn-ghost mr-auto !text-error" title="Delete query" onClick={() => setQueryToDelete(selected)}>
                  <Trash2 size={15} /> Delete
                </button>
                <button className="btn btn-secondary" title="Edit query" onClick={() => setEditingQuery(selected)}>
                  <Pencil size={15} /> Edit
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!matchesContext(selected)}
                  title={matchesContext(selected) ? 'Use this query' : `Open ${selected.database}.${selected.collection} to use this query`}
                  onClick={() => handleSelectQuery(selected)}
                >
                  <ArrowRight size={15} /> Load query
                </button>
              </>
            ) : <button className="btn btn-secondary" onClick={onClose}>Close</button>}
          </footer>
        </div>
      </div>

      {/* Edit Query Modal */}
      {editingQuery && (
        <SaveQueryModal
          isOpen={true}
          onClose={() => setEditingQuery(null)}
          connectionId={editingQuery.connectionId}
          database={editingQuery.database}
          collection={editingQuery.collection}
          query={editingQuery.query}
          existingQuery={editingQuery}
          onSaved={handleEditSaved}
        />
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!queryToDelete}
        title="Delete Saved Query"
        message={`Delete "${queryToDelete?.name}" from saved queries for ${queryToDelete?.database}.${queryToDelete?.collection}? This action cannot be undone.`}
        confirmLabel={deleting ? 'Deleting...' : 'Delete'}
        danger={true}
        onConfirm={handleDelete}
        onCancel={() => !deleting && setQueryToDelete(null)}
      />
    </>
  )
}
