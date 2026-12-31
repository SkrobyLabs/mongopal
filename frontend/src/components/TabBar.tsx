import React, { useState, useRef, useEffect, KeyboardEvent, DragEvent, MouseEvent } from 'react'
import { useConnection } from './contexts/ConnectionContext'
import { useTab, Tab } from './contexts/TabContext'

import {
  CopyX, Eye as EyeIcon, FileJson as DocumentIcon, FolderTree as IndexIcon, Home,
  Layers, PanelTopClose, Pencil as EditIcon, Pin, PinOff, Plus as PlusIcon,
  Waypoints as SchemaIcon, X as CloseIcon, XSquare,
} from 'lucide-react'
import { ContextMenu } from './sidebar/ContextMenu'

interface ContextMenuState {
  x: number
  y: number
  tabId: string
  pinned: boolean
}

// =============================================================================
// TabBar Component
// =============================================================================

export default function TabBar(): React.JSX.Element {
  const { getConnectionById } = useConnection()
  const {
    tabs,
    activeTab,
    setActiveTab,
    closeTab,
    closeTabs,
    openNewQueryTab,
    pinTab,
    renameTab,
    reorderTabs,
    convertViewOnlyToEditable,
    reopenClosedTab,
    canReopenClosedTab,
  } = useTab()

  const [draggedTab, setDraggedTab] = useState<Tab | null>(null)
  const [dragOverTab, setDragOverTab] = useState<string | null>(null)
  const [editingTabId, setEditingTabId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState<string>('')
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const editInputRef = useRef<HTMLInputElement | null>(null)
  const tabRefs = useRef<Record<string, HTMLDivElement | null>>({})

  // Scroll active tab into view
  useEffect(() => {
    if (activeTab && tabRefs.current[activeTab]) {
      const tab = tabRefs.current[activeTab]
      const container = tab?.parentElement
      if (tab && container) {
        const tabLeft = tab.offsetLeft
        const tabRight = tabLeft + tab.offsetWidth
        const containerLeft = container.scrollLeft
        const containerRight = containerLeft + container.clientWidth

        if (tabLeft < containerLeft) {
          container.scrollTo({ left: tabLeft - 8, behavior: 'smooth' })
        } else if (tabRight > containerRight) {
          container.scrollTo({ left: tabRight - container.clientWidth + 8, behavior: 'smooth' })
        }
      }
    }
  }, [activeTab])

  // Focus input when editing
  useEffect(() => {
    if (editingTabId && editInputRef.current) {
      editInputRef.current.focus()
      editInputRef.current.select()
    }
  }, [editingTabId])

  if (tabs.length === 0) {
    return (
      <div className="workspace-strip titlebar-drag">
        <span className="tab active welcome-tab"><Home size={14}/>Welcome</span>
        <span className="sr-only">No open tabs</span>
        {canReopenClosedTab && (
          <button className="ml-3 text-xs text-primary titlebar-no-drag" onClick={reopenClosedTab}>Reopen Closed Tab</button>
        )}
      </div>
    )
  }

  // Sort tabs: pinned first, then by order
  const sortedTabs = [...tabs].sort((a, b) => {
    if (a.pinned && !b.pinned) return -1
    if (!a.pinned && b.pinned) return 1
    return 0
  })
  const sameCollectionTabs = new Set(
    tabs.filter(tab => tab.type === 'collection').map(tab => tab.collection).filter((collection, _index, values) => values.filter(value => value === collection).length > 1)
  )
  const tabNamespace = (tab: Tab): string => `${getConnectionById(tab.connectionId)?.name || tab.connectionId} / ${tab.database} / ${tab.collection}`
  const tabLabel = (tab: Tab): string => {
    if (tab.type === 'collection' && tab.label === tab.collection && sameCollectionTabs.has(tab.collection)) {
      return `${tab.collection} · ${tab.database} · ${getConnectionById(tab.connectionId)?.name || tab.connectionId}`
    }
    return tab.label
  }

  const handleDragStart = (e: DragEvent<HTMLDivElement>, tab: Tab): void => {
    setDraggedTab(tab)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', tab.id)
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>, tab: Tab): void => {
    e.preventDefault()
    if (draggedTab && draggedTab.id !== tab.id) {
      if (draggedTab.pinned === tab.pinned) {
        setDragOverTab(tab.id)
      }
    }
  }

  const handleDragLeave = (): void => {
    setDragOverTab(null)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>, targetTab: Tab): void => {
    e.preventDefault()
    if (draggedTab && draggedTab.id !== targetTab.id && reorderTabs) {
      if (draggedTab.pinned === targetTab.pinned) {
        reorderTabs(draggedTab.id, targetTab.id)
      }
    }
    setDraggedTab(null)
    setDragOverTab(null)
  }

  const handleDragEnd = (): void => {
    setDraggedTab(null)
    setDragOverTab(null)
  }

  const handleContextMenu = (e: MouseEvent<HTMLDivElement>, tab: Tab): void => {
    e.preventDefault()
    e.currentTarget.querySelector<HTMLButtonElement>('.tab-trigger')?.focus({ preventScroll: true })
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      tabId: tab.id,
      pinned: tab.pinned
    })
  }

  const handleDoubleClick = (tab: Tab): void => {
    setEditingTabId(tab.id)
    setEditValue(tab.label)
  }

  const handleEditSubmit = (tabId: string): void => {
    if (editValue.trim() && renameTab) {
      renameTab(tabId, editValue.trim())
    }
    setEditingTabId(null)
    setEditValue('')
  }

  const handleEditKeyDown = (e: KeyboardEvent<HTMLInputElement>, tabId: string): void => {
    if (e.key === 'Enter') {
      handleEditSubmit(tabId)
    } else if (e.key === 'Escape') {
      setEditingTabId(null)
      setEditValue('')
    }
  }

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, tabId: string): void => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const bounds = e.currentTarget.getBoundingClientRect()
      setContextMenu({ tabId, x: bounds.left, y: bounds.bottom, pinned: !!tabs.find(tab => tab.id === tabId)?.pinned })
    } else if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      const index = sortedTabs.findIndex(tab => tab.id === tabId)
      const next = e.key === 'Home' ? sortedTabs[0] : e.key === 'End' ? sortedTabs[sortedTabs.length - 1]
        : sortedTabs[(index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
      tabRefs.current[next.id]?.querySelector<HTMLButtonElement>('.tab-trigger')?.focus()
      setActiveTab(next.id)
    }
  }

  return (
    <div className="workspace-strip titlebar-drag" role="navigation" aria-label="Open tabs">
      {sortedTabs.map(tab => (
        <div
          key={tab.id}
          ref={el => { tabRefs.current[tab.id] = el }}
          className={`tab titlebar-no-drag ${activeTab === tab.id ? 'active' : ''} group ${
            dragOverTab === tab.id ? 'ring-2 ring-primary ring-inset' : ''
          } ${draggedTab?.id === tab.id ? 'opacity-50' : ''}`}
          onClick={() => setActiveTab(tab.id)}
          onContextMenu={(e) => handleContextMenu(e, tab)}
          onDoubleClick={() => handleDoubleClick(tab)}
          draggable={editingTabId !== tab.id}
          onDragStart={(e) => handleDragStart(e, tab)}
          onDragOver={(e) => handleDragOver(e, tab)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(e, tab)}
          onDragEnd={handleDragEnd}
          title={tabNamespace(tab)}
        >
          {/* Connection color indicator */}
          {tab.color && (
            <span
              className="tab-color"
              style={{ backgroundColor: tab.color }}
            />
          )}

          {/* Pin indicator */}
          {tab.pinned && (
            <Pin size={12} className="text-primary" fill="currentColor"/>
          )}

          {/* Tab type icon */}
          {tab.type === 'document' && tab.viewOnly ? (
            <EyeIcon className="w-3.5 h-3.5 text-info flex-shrink-0" />
          ) : tab.type === 'document' ? (
            <DocumentIcon className="w-3.5 h-3.5 text-warning flex-shrink-0" />
          ) : tab.type === 'insert' ? (
            <PlusIcon className="w-3.5 h-3.5 text-primary flex-shrink-0" />
          ) : tab.type === 'schema' ? (
            <SchemaIcon size={14} className="text-primary" />
          ) : tab.type === 'indexes' ? (
            <IndexIcon size={14} className="text-primary" />
          ) : (
            <Layers size={15} className="tab-collection"/>
          )}

          {/* Tab label - editable or static */}
          {editingTabId === tab.id ? (
            <input
              ref={editInputRef}
              type="text"
              aria-label="Rename tab"
              className="bg-surface-hover text-text-light text-xs px-2 py-0.5 rounded w-48 outline-none"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={(e) => handleEditKeyDown(e, tab.id)}
              onBlur={() => handleEditSubmit(tab.id)}
              onClick={(e) => e.stopPropagation()}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          ) : (
            <button
              type="button"
              className="tab-trigger truncate max-w-[150px]"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onKeyDown={event => handleTabKeyDown(event, tab.id)}
              title={tabNamespace(tab)}
            >
              {tabLabel(tab)}
            </button>
          )}

          {/* Dirty indicator dot - show when document has unsaved changes */}
          {tab.dirty && !tab.pinned && editingTabId !== tab.id && (
            <span
              className="w-2 h-2 rounded-full bg-amber-400 flex-shrink-0"
              title="Unsaved changes"
            />
          )}

          {tab.type === 'document' && tab.viewOnly && !getConnectionById(tab.connectionId)?.readOnly && editingTabId !== tab.id && (
            <button
              className="icon-btn p-0.5 hover:bg-surface-active rounded text-info flex-shrink-0"
              onClick={(e) => {
                e.stopPropagation()
                convertViewOnlyToEditable(tab.id)
              }}
              title="Make editable"
              aria-label={`Make ${tab.label} editable`}
            >
              <EditIcon className="w-3 h-3" />
            </button>
          )}

          {/* Close button - always visible on active tab, hover on others, hidden for pinned */}
          {!tab.pinned && editingTabId !== tab.id && (
            <button
              className={`icon-btn p-0.5 hover:bg-surface-active rounded transition-opacity ${
                activeTab === tab.id
                  ? 'opacity-60 hover:opacity-100'
                  : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              }`}
              onClick={(e) => {
                e.stopPropagation()
                closeTab(tab.id)
              }}
              title="Close tab"
              aria-label={`Close ${tab.label}`}
            >
              <CloseIcon className="w-3 h-3" />
            </button>
          )}
        </div>
      ))}

      {/* Add tab button */}
      <button
        className="icon-btn p-1.5 mx-1 hover:bg-surface-hover text-text-muted hover:text-text-light titlebar-no-drag"
        onClick={openNewQueryTab}
        title="New Query Tab"
      >
        <PlusIcon className="w-4 h-4" />
      </button>

      {contextMenu && (
        <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={() => setContextMenu(null)}
          items={[
            { label: 'Rename', icon: EditIcon, onClick: () => {
              const tab = tabs.find(t => t.id === contextMenu.tabId)
              if (tab) handleDoubleClick(tab)
            }},
            { label: contextMenu.pinned ? 'Unpin' : 'Pin', icon: contextMenu.pinned ? PinOff : Pin,
              onClick: () => pinTab?.(contextMenu.tabId) },
            { type: 'separator' },
            { label: 'Close Others', icon: CopyX,
              onClick: () => closeTabs(tabs.filter(t => !t.pinned && t.id !== contextMenu.tabId).map(t => t.id)) },
            { label: 'Close All', icon: PanelTopClose,
              onClick: () => closeTabs(tabs.filter(t => !t.pinned).map(t => t.id)) },
            { type: 'separator' },
            { label: 'Close Tab', icon: XSquare, onClick: () => closeTab(contextMenu.tabId) },
          ]}/>
      )}
    </div>
  )
}
