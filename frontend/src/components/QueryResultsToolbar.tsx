import {
  Braces, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock3,
  Copy, ListTree, Plus, Table2, TriangleAlert,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { UseQueryExecutionReturn } from '../hooks/useQueryExecution'

export type ViewMode = 'table' | 'json' | 'explain'

const modes = [
  { id: 'table', name: 'Table', Icon: Table2 },
  { id: 'json', name: 'JSON', Icon: Braces },
  { id: 'explain', name: 'Explain', Icon: ListTree },
] as const

interface ToolbarProps {
  query: UseQueryExecutionReturn
  mode: ViewMode
  setMode: (mode: ViewMode) => void
  columns: ReactNode
  insert: () => void
  copyJson: () => void
  shortcut: string
  jsonTruncated: boolean
}

function Pagination({ query }: Pick<ToolbarProps, 'query'>) {
  const [editingPage, setEditingPage] = useState(false)
  const { skip, setSkip, total, limit, userLimit, totalPages, currentPage, setGoToPage } = query
  if (query.resultKind !== 'find') {
    return (
      <span className="query-range">
        {total} {query.resultKind === 'aggregate' ? 'group' : 'result'}{total === 1 ? '' : 's'}
        {query.resultKind === 'aggregate' && total >= limit && ' (more groups may exist)'}
      </span>
    )
  }
  const sizes = query.hasLargeDocWarning ? [1, 2, 5, 10, 25, 50, 100] : [10, 25, 50, 100]
  if (!sizes.includes(userLimit)) sizes.push(userLimit)
  const range = query.documents.length && skip < total ? `${skip + 1}–${Math.min(skip + query.documents.length, total)}` : '0'
  return (
    <div className={`query-pager ${query.paginationResetHighlight ? 'pagination-reset-highlight' : ''}`}>
      <span className="query-range" title={`${range} of ${total} documents`}>{range} of {total}</span>
      <select
        aria-label="Documents per page"
        title="Documents per page"
        value={userLimit}
        onChange={event => {
          query.setUserLimit(Number(event.target.value))
          setSkip(0)
        }}
      >
        {sizes.map(size => <option key={size} value={size}>{size}</option>)}
      </select>
      <span className="query-page-size-label">per page</span>
      <div className="query-page-steps">
        <button className="icon-btn" title="First page" aria-label="First page" disabled={!skip} onClick={() => setSkip(0)}>
          <ChevronsLeft size={16} />
        </button>
        <button className="icon-btn" title="Previous page" aria-label="Previous page" disabled={!skip} onClick={() => setSkip(Math.max(0, skip - limit))}>
          <ChevronLeft size={16} />
        </button>
        <input
          type="text"
          inputMode="numeric"
          title="Go to page"
          aria-label="Go to page"
          value={editingPage ? query.goToPage : currentPage}
          onFocus={event => {
            setGoToPage(String(currentPage))
            setEditingPage(true)
            event.target.select()
          }}
          onChange={e => setGoToPage(e.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              const page = Number(query.goToPage)
              if (Number.isInteger(page) && page >= 1 && page <= totalPages) setSkip((page - 1) * limit)
              event.currentTarget.blur()
            } else if (event.key === 'Escape') event.currentTarget.blur()
          }}
          onBlur={() => {
            setEditingPage(false)
            setGoToPage('')
          }}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="query-total-pages">/ {totalPages || 1}</span>
        <button className="icon-btn" title="Next page" aria-label="Next page" disabled={skip + limit >= total} onClick={() => setSkip(skip + limit)}>
          <ChevronRight size={16} />
        </button>
        <button className="icon-btn" title="Last page" aria-label="Last page" disabled={skip + limit >= total} onClick={() => setSkip((totalPages - 1) * limit)}>
          <ChevronsRight size={16} />
        </button>
      </div>
    </div>
  )
}

export default function QueryResultsToolbar({ query, mode, setMode, columns, insert, copyJson, shortcut, jsonTruncated }: ToolbarProps) {
  const canPage = query.isConnected && !query.isRestoredTab && mode !== 'explain' && !query.error
  return (
    <div className="query-results-toolbar">
      <div className="segmented" role="tablist" aria-label="View mode">
        {modes.map(({ id, name, Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={mode === id}
            onClick={() => {
              setMode(id)
              if (id === 'explain') void query.explainQuery()
            }}
            disabled={id === 'explain' && (!query.isConnected || query.explaining)}
            title={name}
            aria-label={name}
          >
            <Icon size={14} />
            <span>{name}</span>
          </button>
        ))}
      </div>
      {query.error && mode !== 'explain' ? (
        <span className="query-timing text-error"><TriangleAlert size={14} /> Query failed</span>
      ) : canPage && !query.loading && query.queryTime !== null && (
        <span className="query-timing" title="Query duration"><Clock3 size={13} />{query.queryTime} ms</span>
      )}
      {canPage && <Pagination query={query} />}
      <div className="query-result-actions">
        {mode === 'table' && columns}
        {mode === 'json' && canPage && (
          <button
            className="btn btn-secondary query-toolbar-btn"
            title={jsonTruncated ? 'Copy visible JSON preview' : 'Copy this page as JSON'}
            aria-label={jsonTruncated ? 'Copy preview of visible JSON' : 'Copy JSON for this page'}
            onClick={copyJson}
            disabled={query.loading}
          >
            <Copy size={15} /> <span className="query-result-label">{jsonTruncated ? 'Copy preview' : 'Copy JSON'}</span>
          </button>
        )}
        {!query.readOnly && (
          <button className="btn btn-secondary query-toolbar-btn" onClick={insert} disabled={!query.isConnected}
            aria-label="Insert new document" title={`Insert new document (${shortcut}+N)`}>
            <Plus size={16} /> <span className="query-result-label">Insert</span>
          </button>
        )}
      </div>
    </div>
  )
}
