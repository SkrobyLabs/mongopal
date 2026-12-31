import React, { useRef } from 'react'
import type { TreeNodeProps } from './types'
import { ChevronDown, ChevronRight, Star } from 'lucide-react'
import { HighlightedText } from './HighlightedText'

export function TreeNode({
  label,
  icon,
  count,
  expanded,
  onToggle,
  selected,
  onClick,
  onDoubleClick,
  onContextMenu,
  children,
  level = 0,
  color,
  connectionStatus,
  statusTooltip,
  isFavorite,
  onToggleFavorite,
  nodeId,
  isFocused,
  onFocus,
  draggable,
  onDragStart,
  onDragEnd,
  isDropTarget,
  onDragOver,
  onDragLeave,
  onDrop,
  isDragOver,
  dropIndicator,
  searchQuery,
  highlightLabel = false,
}: TreeNodeProps): React.ReactElement {
  const nodeRef = useRef<HTMLDivElement>(null)
  const hasChildren = children && (Array.isArray(children) ? children.length > 0 : React.Children.count(children) > 0)
  const showChevron = hasChildren || onToggle

  const getStatusDot = (): React.ReactElement | null => {
    if (!connectionStatus) {
      return null
    }

    if (connectionStatus === 'connected') {
      return (
        <span
          className="tree-status w-2 h-2 rounded-full flex-shrink-0"
          title={statusTooltip || "Connected - Right-click for options"}
        />
      )
    } else if (connectionStatus === 'connecting') {
      return (
        <span
          className="w-2 h-2 rounded-full flex-shrink-0 bg-yellow-500 animate-pulse"
          title={statusTooltip || "Connecting... Please wait"}
        />
      )
    } else {
      return (
        <span
          className="w-2 h-2 rounded-full flex-shrink-0 border border-text-dim"
          title={statusTooltip || "Disconnected - Click to connect"}
        />
      )
    }
  }

  const handleClick = (e: React.MouseEvent): void => {
    onFocus?.()
    onClick?.(e)
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const row = e.currentTarget
      const rect = row.getBoundingClientRect()
      row.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: rect.left + 35, clientY: rect.bottom,
      }))
    }
  }

  const dropProps = isDropTarget ? {
    onDragOver,
    onDragLeave,
    onDrop,
  } : {}

  return (
    <div>
      <div
        ref={nodeRef}
        tabIndex={isFocused ? 0 : -1}
        role="treeitem"
        aria-level={level + 1}
        aria-expanded={showChevron ? expanded : undefined}
        aria-selected={selected}
        data-status={connectionStatus}
        data-node-id={nodeId}
        data-expanded={hasChildren ? expanded : undefined}
        data-selected={selected}
        data-level={level + 1}
        className={`tree-item group relative ${selected ? 'selected' : ''} ${isFocused ? 'focused' : ''} ${isDragOver ? 'drag-over' : ''} ${dropIndicator === 'above' ? 'drop-indicator-above' : ''} ${dropIndicator === 'below' ? 'drop-indicator-below' : ''}`}
        style={{ paddingLeft: `min(${level * 15 + 5}px, 35%)` }}
        onClick={handleClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={event => {
          event.currentTarget.focus({ preventScroll: true })
          onContextMenu?.(event)
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => onFocus?.()}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        {...dropProps}
      >
        {showChevron ? (
          <button
            className="tree-chevron"
            tabIndex={-1}
            aria-hidden="true"
            draggable="false"
            onClick={(e) => {
              e.stopPropagation()
              onToggle?.()
            }}
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
        ) : (
          <span className="w-4 flex-shrink-0" aria-hidden="true" />
        )}
        <span
          className="tree-glyph"
          style={{ color: connectionStatus ? color : undefined }}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span className="tree-label" title={typeof label === 'string' ? label : undefined}>
          {highlightLabel && searchQuery ? (
            <HighlightedText text={typeof label === 'string' ? label : ''} searchQuery={searchQuery} />
          ) : (
            label
          )}
        </span>
        {onToggleFavorite !== undefined && (
          <button
            className={`tree-favorite ${isFavorite ? 'is-favorite' : ''}`}
            tabIndex={-1}
            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={(e) => {
              e.stopPropagation()
              onToggleFavorite?.()
            }}
          >
            <Star size={13} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        )}
        {getStatusDot()}
        {count !== undefined && (
          <span className="tree-count" aria-label={`${count} documents`}>{count.toLocaleString()}</span>
        )}
      </div>
      {expanded && hasChildren && (
        <div className="tree-group" role="group" style={{ '--indent': `${level * 15 + 13}px` } as React.CSSProperties}>{children}</div>
      )}
    </div>
  )
}
