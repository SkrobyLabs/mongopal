import { useState, useRef, useEffect, useCallback, type ChangeEvent } from 'react'

import { Columns3, ChevronDown, X } from 'lucide-react'
import { QueryPopover } from './QueryPopover'

// Virtual list constants
const ITEM_HEIGHT = 32 // px per column row
const VIEWPORT_HEIGHT = 256 // px visible area (8 items)
const BUFFER_ITEMS = 4 // extra items rendered above/below viewport

/**
 * Props for the ColumnVisibilityDropdown component.
 */
export interface ColumnVisibilityDropdownProps {
  /** List of all column names */
  allColumns?: string[]
  /** Set of hidden column names */
  hiddenColumns?: Set<string>
  /** Callback when a column is toggled */
  onToggleColumn: (column: string) => void
  /** Callback to show all columns */
  onShowAll: () => void
  /** Callback to hide all columns (optional, for bulk hide) */
  onHideAll?: (columns: string[]) => void
}

/**
 * Dropdown component for managing column visibility.
 * Uses virtual scrolling for performance with large column counts (LDH-07).
 */
export default function ColumnVisibilityDropdown({
  allColumns = [],
  hiddenColumns = new Set(),
  onToggleColumn,
  onShowAll,
  onHideAll,
}: ColumnVisibilityDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const anchor = useRef<HTMLButtonElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  // Only count hidden columns that actually exist in the current data
  const hiddenCount = allColumns.filter(col => hiddenColumns.has(col)).length
  const visibleCount = allColumns.length - hiddenCount

  // Filter columns based on search text
  const filteredColumns = filterText.trim()
    ? allColumns.filter(col => col.toLowerCase().includes(filterText.toLowerCase()))
    : allColumns

  // Virtual scrolling calculations
  const totalHeight = filteredColumns.length * ITEM_HEIGHT
  const useVirtualization = filteredColumns.length > 30
  const startIndex = useVirtualization
    ? Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - BUFFER_ITEMS)
    : 0
  const endIndex = useVirtualization
    ? Math.min(filteredColumns.length, Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ITEM_HEIGHT) + BUFFER_ITEMS)
    : filteredColumns.length
  const visibleItems = filteredColumns.slice(startIndex, endIndex)
  const offsetY = startIndex * ITEM_HEIGHT

  const handleScroll = useCallback(() => {
    if (scrollContainerRef.current) {
      setScrollTop(scrollContainerRef.current.scrollTop)
    }
  }, [])

  // Reset filter and scroll when dropdown closes
  useEffect(() => {
    if (!isOpen) {
      setFilterText('')
      setScrollTop(0)
    }
  }, [isOpen])

  const handleFilterChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFilterText(e.target.value)
    setScrollTop(0)
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0
    }
  }

  const handleHideAll = () => {
    if (onHideAll) {
      // Hide all visible (non-_id) columns
      const columnsToHide = allColumns.filter(col => col !== '_id')
      onHideAll(columnsToHide)
    }
  }

  return (
    <>
      <button
        ref={anchor}
        className="btn btn-secondary query-toolbar-btn"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Manage columns"
        aria-expanded={isOpen}
        title={hiddenCount > 0 ? `Manage columns (${hiddenCount} hidden)` : 'Manage columns'}
      >
        <Columns3 size={15} />
        <span className="query-result-label">Columns</span>
        {hiddenCount > 0 && <span className="text-xs text-primary">{visibleCount}/{allColumns.length}</span>}
        <ChevronDown className="query-result-label" size={13} />
      </button>
      {isOpen && (
        <QueryPopover label="Column Visibility" anchor={anchor} align="right" width={268} onClose={() => setIsOpen(false)}>
          <div className="query-popover-heading">
            <h3>Column Visibility</h3>
            <button className="icon-btn" title="Close column visibility" onClick={() => setIsOpen(false)}><X size={15} /></button>
          </div>
          {allColumns.length > 10 && (
            <div className="px-3 pb-2">
              <input
                data-query-initial
                type="text"
                className="input"
                aria-label="Filter columns"
                placeholder="Filter columns..."
                value={filterText}
                onChange={handleFilterChange}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}
          <div ref={scrollContainerRef} className="min-h-0 overflow-auto border-t border-border" style={{ maxHeight: VIEWPORT_HEIGHT }} onScroll={handleScroll}>
            {!filteredColumns.length ? (
              <div className="px-3 py-4 text-text-muted">{allColumns.length === 0 ? 'No columns' : 'No matching columns'}</div>
            ) : (
              <div style={{ height: totalHeight, paddingTop: offsetY }}>
                {visibleItems.map(column => (
                  <label key={column} className="flex items-center gap-3 px-3 hover:bg-surface-hover cursor-pointer" style={{ height: ITEM_HEIGHT }}>
                    <input type="checkbox" checked={!hiddenColumns.has(column)} onChange={() => onToggleColumn(column)} />
                    <span title={column} className={`truncate ${hiddenColumns.has(column) ? 'text-text-muted' : ''}`}>
                      {column || '""'}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="query-popover-footer">
            <span className="text-xs text-text-muted">{visibleCount} / {allColumns.length} visible</span>
            <div className="flex items-center gap-2">
              {onHideAll && visibleCount > 1 && (
                <button className="btn btn-ghost" title="Keep only _id visible" onClick={handleHideAll}>Hide All</button>
              )}
              {hiddenCount > 0 && (
                <button className="btn btn-secondary" onClick={() => { onShowAll(); setIsOpen(false) }}>Show All</button>
              )}
            </div>
          </div>
        </QueryPopover>
      )}
    </>
  )
}
