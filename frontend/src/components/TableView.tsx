import { useMemo, useState, useEffect, useLayoutEffect, useRef, useCallback, MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpNarrowWide, ArrowDownWideNarrow, Braces, Brackets, CalendarClock,
  Check, ChevronDown, ChevronRight, Columns2, Copy, Ellipsis, Eye, EyeOff,
  Filter, Hash, KeyRound, Layers, LockKeyhole, Pencil, Pin, PinOff,
  ShieldOff, ToggleLeft, Trash2, Type, X, type LucideIcon,
} from 'lucide-react'
import { columnProfile, describeCell, documentActionId, isNumeric, readCell, type CellType } from './queryCells'
import './QueryTable.css'
import {
  getRawValue,
  extractColumns,
  MongoDocument,
} from '../utils/tableViewUtils'
import { loadSettings, AppSettings } from './Settings'

// =============================================================================
// Type Definitions
// =============================================================================

/**
 * Context menu state for document actions
 */
interface DocumentContextMenu {
  x: number
  y: number
  doc: MongoDocument
  cellKey: string | null
  cellValue: unknown
  rowNumber: number
}

/**
 * Viewport-aware render position for document context menu
 */
interface MenuPlacement {
  left: number
  top: number
  maxHeight?: number
}

/**
 * Context menu state for header/column actions
 */
interface HeaderContextMenu {
  x: number
  y: number
  column: string
}

/**
 * Column resize tracking state
 */
interface ResizeState {
  column: string
  startX: number
  startWidth: number
}

/**
 * Column widths mapping
 */
interface ColumnWidths {
  [column: string]: number
}

/**
 * Storage structure for frozen/masked columns
 */
interface ColumnStorageData {
  [key: string]: string[]
}

/**
 * Props for the TableView component
 */
export interface TableViewProps {
  /** Array of MongoDB documents to display */
  documents: MongoDocument[]
  /** Callback when viewing a document (read-only) */
  onView?: (doc: MongoDocument) => void
  /** Callback when editing a document */
  onEdit?: (doc: MongoDocument) => void
  /** Callback when deleting a document */
  onDelete?: (doc: MongoDocument) => void
  /** Set of selected document IDs */
  selectedIds?: Set<string>
  /** Callback when selection changes */
  onSelectionChange?: (ids: Set<string>) => void
  /** Callback to set compare source document */
  onCompareSource?: (doc: MongoDocument | null) => void
  /** Callback when selecting a compare target document */
  onCompareTo?: (doc: MongoDocument) => void
  /** Current compare source document */
  compareSourceDoc?: MongoDocument | null
  /** Whether the connection is in read-only mode */
  readOnly?: boolean
  /** Connection ID for persistence */
  connectionId?: string
  /** Database name for persistence */
  database?: string
  /** Collection name for persistence */
  collection?: string
  /** Set of hidden column names */
  hiddenColumns?: Set<string>
  /** Callback when hidden columns change */
  onHiddenColumnsChange?: (columns: Set<string>) => void
  /** All available columns (including hidden) */
  allAvailableColumns?: string[]
  /** Run a server-side sort for a column. */
  onSort?: (column: string, direction: 1 | -1) => void
  /** Add a typed value filter for a field. */
  onFilterByValue?: (field: string, value: unknown) => void
  /** Explains why query-changing table actions are unavailable. */
  queryActionsUnavailableReason?: string
}

// =============================================================================
// Constants
// =============================================================================

// Virtual scrolling constants
const ROW_HEIGHT = 30
const HEADER_HEIGHT = 32
const CHECKBOX_WIDTH = 38
const MENU_WIDTH = 36
const EMPTY_COLUMNS = new Set<string>()
const BUFFER_ROWS = 10 // Number of rows to render above/below viewport

// localStorage key for frozen columns per collection
const FROZEN_COLUMNS_KEY = 'mongopal-frozen-columns'

// localStorage key for masked columns per collection
const MASKED_COLUMNS_KEY = 'mongopal-masked-columns'

// Viewport margin used when clamping fixed-position menus
const MENU_VIEWPORT_MARGIN = 8


// Masked value display constant
const MASKED_VALUE_DISPLAY = '\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF\u25CF' // 8 filled circles

// =============================================================================
// Storage Functions
// =============================================================================

/**
 * Load frozen columns from localStorage for a specific collection
 */
function loadFrozenColumns(connectionId: string, database: string, collection: string): Set<string> {
  try {
    const stored = localStorage.getItem(FROZEN_COLUMNS_KEY)
    if (stored) {
      const data: ColumnStorageData = JSON.parse(stored)
      const key = `${connectionId}:${database}:${collection}`
      return new Set(data[key] || [])
    }
  } catch (err) {
    console.error('Failed to load frozen columns:', err)
  }
  return new Set()
}

/**
 * Save frozen columns to localStorage for a specific collection
 */
function saveFrozenColumns(connectionId: string, database: string, collection: string, frozenColumns: Set<string>): void {
  try {
    const stored = localStorage.getItem(FROZEN_COLUMNS_KEY)
    const data: ColumnStorageData = stored ? JSON.parse(stored) : {}
    const key = `${connectionId}:${database}:${collection}`
    data[key] = Array.from(frozenColumns)
    localStorage.setItem(FROZEN_COLUMNS_KEY, JSON.stringify(data))
  } catch (err) {
    console.error('Failed to save frozen columns:', err)
  }
}

/**
 * Load masked columns from localStorage for a specific collection
 */
export function loadMaskedColumns(connectionId: string, database: string, collection: string): Set<string> {
  try {
    const stored = localStorage.getItem(MASKED_COLUMNS_KEY)
    if (stored) {
      const data: ColumnStorageData = JSON.parse(stored)
      const key = `${connectionId}:${database}:${collection}`
      return new Set(data[key] || [])
    }
  } catch (err) {
    console.error('Failed to load masked columns:', err)
  }
  return new Set()
}

/**
 * Save masked columns to localStorage for a specific collection
 */
export function saveMaskedColumns(connectionId: string, database: string, collection: string, maskedColumns: Set<string>): void {
  try {
    const stored = localStorage.getItem(MASKED_COLUMNS_KEY)
    const data: ColumnStorageData = stored ? JSON.parse(stored) : {}
    const key = `${connectionId}:${database}:${collection}`
    data[key] = Array.from(maskedColumns)
    localStorage.setItem(MASKED_COLUMNS_KEY, JSON.stringify(data))
  } catch (err) {
    console.error('Failed to save masked columns:', err)
  }
}

// =============================================================================
// Column icons describe observed BSON types. Mixed fields keep a neutral icon.
const columnIcons: Partial<Record<CellType, LucideIcon>> = {
  objectId: KeyRound,
  string: Type,
  boolean: ToggleLeft,
  array: Brackets,
  object: Braces,
  date: CalendarClock,
  timestamp: CalendarClock,
}

function CellContent({ value, arrayLimit }: { value: unknown; arrayLimit: number }) {
  const cell = describeCell(value, arrayLimit)
  return (
    <span
      className={`query-cell-value query-cell-${cell.type}${isNumeric(cell.type) ? ' query-cell-number' : ''}`}
      title={cell.title ?? cell.display}
    >
      {cell.display}
    </span>
  )
}

// Main Component
// =============================================================================

export default function TableView({
  documents,
  onView,
  onEdit,
  onDelete,
  selectedIds = new Set<string>(),
  onSelectionChange = () => {},
  onCompareSource,
  onCompareTo,
  compareSourceDoc,
  readOnly = false,
  connectionId = '',
  database = '',
  collection = '',
  hiddenColumns = EMPTY_COLUMNS,
  onHiddenColumnsChange = () => {},
  onSort,
  onFilterByValue,
  queryActionsUnavailableReason,
}: TableViewProps): React.JSX.Element {
  const [expandedColumns, setExpandedColumns] = useState<Set<string>>(new Set())
  const topLevelColumns = useMemo(() => new Set(extractColumns(documents)), [documents])
  const rawColumns = useMemo(() => [...new Set(extractColumns(documents, expandedColumns))], [documents, expandedColumns])
  const [contextMenu, setContextMenu] = useState<DocumentContextMenu | null>(null)
  const [documentMenuPlacement, setDocumentMenuPlacement] = useState<MenuPlacement | null>(null)
  const [headerContextMenu, setHeaderContextMenu] = useState<HeaderContextMenu | null>(null)
  const [headerMenuPlacement, setHeaderMenuPlacement] = useState<MenuPlacement | null>(null)
  const [copiedField, setCopiedField] = useState<'value' | 'json' | 'id' | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const headerMenuRef = useRef<HTMLDivElement>(null)
  const headerCheckboxRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Settings for sticky column
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  useEffect(() => {
    const syncSettings = () => setSettings(loadSettings())
    window.addEventListener('mongopal-settings-changed', syncSettings)
    return () => window.removeEventListener('mongopal-settings-changed', syncSettings)
  }, [])

  // Frozen columns state - per collection persistence
  const [frozenColumns, setFrozenColumns] = useState<Set<string>>(() => {
    const loaded = loadFrozenColumns(connectionId, database, collection)
    // If settings say freeze _id and it's not already frozen, add it
    if (settings.freezeIdColumn && !loaded.has('_id')) {
      loaded.add('_id')
    }
    return loaded
  })

  // Reload frozen columns when collection changes
  useEffect(() => {
    const loaded = loadFrozenColumns(connectionId, database, collection)
    // If settings say freeze _id and it's not already frozen, add it
    if (settings.freezeIdColumn && !loaded.has('_id')) {
      loaded.add('_id')
    }
    setFrozenColumns(loaded)
  }, [connectionId, database, collection, settings.freezeIdColumn])

  // Masked columns state - per collection persistence
  const [maskedColumns, setMaskedColumns] = useState<Set<string>>(() => {
    return loadMaskedColumns(connectionId, database, collection)
  })

  // Reload masked columns when collection changes
  useEffect(() => {
    setMaskedColumns(loadMaskedColumns(connectionId, database, collection))
  }, [connectionId, database, collection])

  // Toggle mask on a column
  const toggleMaskColumn = useCallback((column: string): void => {
    setMaskedColumns(prev => {
      const next = new Set(prev)
      if (next.has(column)) {
        next.delete(column)
      } else {
        next.add(column)
      }
      saveMaskedColumns(connectionId, database, collection, next)
      return next
    })
  }, [connectionId, database, collection])

  // Column order state (in-memory only, resets on remount)
  const [columnOrder, setColumnOrder] = useState<string[]>([])

  // Column drag state
  const [dragColumn, setDragColumn] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  // Reset column order when collection changes
  useEffect(() => {
    setColumnOrder([])
  }, [connectionId, database, collection])

  // Reorder columns: filter out hidden, apply custom order, then put frozen first (LDH-02)
  const columns = useMemo(() => {
    const visible = rawColumns.filter(col => !hiddenColumns.has(col) &&
      (topLevelColumns.has(col) || !hiddenColumns.has(col.split('.')[0])))
    // Apply custom column order if set
    let ordered = visible
    if (columnOrder.length > 0) {
      const orderIndex = new Map(columnOrder.map((col, i) => [col, i]))
      ordered = [...visible].sort((a, b) => {
        const ai = orderIndex.get(a) ?? Infinity
        const bi = orderIndex.get(b) ?? Infinity
        if (ai === Infinity && bi === Infinity) return 0
        return ai - bi
      })
    }
    const frozen = ordered.filter(col => frozenColumns.has(col))
    const unfrozen = ordered.filter(col => !frozenColumns.has(col))
    return [...frozen, ...unfrozen]
  }, [rawColumns, frozenColumns, hiddenColumns, columnOrder, topLevelColumns])

  // Toggle freeze on a column
  const toggleFreezeColumn = useCallback((column: string): void => {
    setFrozenColumns(prev => {
      const next = new Set(prev)
      if (next.has(column)) {
        next.delete(column)
      } else {
        next.add(column)
      }
      saveFrozenColumns(connectionId, database, collection, next)
      return next
    })
  }, [connectionId, database, collection])

  // Hide a column
  const hideColumn = useCallback((column: string): void => {
    const next = new Set(hiddenColumns)
    next.add(column)
    onHiddenColumnsChange(next)
  }, [hiddenColumns, onHiddenColumnsChange])

  // Column drag-reorder handlers
  const handleColumnDragStart = useCallback((e: React.DragEvent<HTMLTableCellElement>, col: string) => {
    setDragColumn(col)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', col)
  }, [])

  const handleColumnDragOver = useCallback((e: React.DragEvent<HTMLTableCellElement>, col: string) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (col !== dragColumn) {
      setDropTarget(col)
    }
  }, [dragColumn])

  const handleColumnDrop = useCallback((e: React.DragEvent<HTMLTableCellElement>, targetCol: string) => {
    e.preventDefault()
    if (dragColumn === null || dragColumn === targetCol) {
      setDragColumn(null)
      setDropTarget(null)
      return
    }
    // Build new order from current columns
    const newOrder = columns.filter(c => c !== dragColumn)
    const targetIndex = newOrder.indexOf(targetCol)
    newOrder.splice(targetIndex, 0, dragColumn)
    setColumnOrder(newOrder)
    setDragColumn(null)
    setDropTarget(null)
  }, [dragColumn, columns])

  const handleColumnDragEnd = useCallback(() => {
    setDragColumn(null)
    setDropTarget(null)
  }, [])

  // Virtual scrolling state
  const [scrollTop, setScrollTop] = useState<number>(0)
  const [containerHeight, setContainerHeight] = useState(0)
  const [containerWidth, setContainerWidth] = useState(0)

  // Column resizing state
  const [customWidths, setCustomWidths] = useState<ColumnWidths>({})
  const resizingRef = useRef<ResizeState | null>(null)

  // Calculate virtual scrolling bounds
  const startIndex = Math.max(0, Math.min(documents.length, Math.floor(scrollTop / ROW_HEIGHT)) - BUFFER_ROWS)
  const endIndex = Math.min(
    documents.length,
    Math.ceil((scrollTop + Math.max(0, containerHeight - HEADER_HEIGHT)) / ROW_HEIGHT) + BUFFER_ROWS
  )
  const visibleDocuments = documents.slice(startIndex, endIndex)
  const pendingFocus = useRef<number | null>(null)

  // Move focus after virtualization renders the destination, even across a whole page.
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container || pendingFocus.current === null) return
    // WebKit clamps scrollTop as the previously focused rows unmount.
    // The new spacer rows must be in the DOM before placing the viewport.
    container.scrollTop = scrollTop
    const row = container.querySelector<HTMLElement>(`[data-result-row="${pendingFocus.current}"]`)
    row?.focus({ preventScroll: true })
    pendingFocus.current = null
  }, [scrollTop])

  const focusRow = (index: number) => {
    const container = containerRef.current
    if (!container || index < 0 || index >= documents.length) return
    const top = index * ROW_HEIGHT
    const bottom = top + ROW_HEIGHT + HEADER_HEIGHT
    const nextScroll = Math.min(top, Math.max(container.scrollTop, bottom - container.clientHeight))
    if (nextScroll === scrollTop) {
      container.querySelector<HTMLElement>(`[data-result-row="${index}"]`)?.focus({ preventScroll: true })
    } else {
      pendingFocus.current = index
      setScrollTop(nextScroll)
    }
  }

  // Size the viewport after layout, including after a hidden tab is restored.
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return

    const updateHeight = (): void => {
      setContainerHeight(container.clientHeight)
      setContainerWidth(container.clientWidth)
    }

    updateHeight()
    const resizeObserver = new ResizeObserver(updateHeight)
    resizeObserver.observe(container)

    return () => resizeObserver.disconnect()
  }, [documents.length])

  // Handle scroll for virtual scrolling
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>): void => {
    setScrollTop(e.currentTarget.scrollTop)
  }, [])

  const profiles = useMemo(() => new Map(columns.map(col =>
    [col, columnProfile(col, documents, !topLevelColumns.has(col))]
  )), [columns, documents, topLevelColumns])

  // Share spare space among unresized fields, keeping frozen offsets in sync.
  const { columnWidths, totalTableWidth } = useMemo(() => {
    const widths: ColumnWidths = Object.create(null)
    const flexible: string[] = []
    let total = CHECKBOX_WIDTH + MENU_WIDTH
    for (const col of columns) {
      if (Object.prototype.hasOwnProperty.call(customWidths, col)) {
        widths[col] = customWidths[col]
      } else {
        widths[col] = profiles.get(col)!.width
        flexible.push(col)
      }
      total += widths[col]
    }
    if (flexible.length && total < containerWidth) {
      let extra = containerWidth - total
      flexible.forEach((col, i) => {
        const share = Math.floor(extra / (flexible.length - i))
        widths[col] += share
        extra -= share
      })
      total = containerWidth
    }
    return { columnWidths: widths, totalTableWidth: total }
  }, [columns, customWidths, profiles, containerWidth])

  // Handle column resize
  const handleResizeStart = (e: ReactMouseEvent<HTMLDivElement>, column: string): void => {
    e.preventDefault()
    resizingRef.current = {
      column,
      startX: e.clientX,
      startWidth: columnWidths[column] || 150
    }
    document.addEventListener('mousemove', handleResizeMove)
    document.addEventListener('mouseup', handleResizeEnd)
  }

  const handleResizeMove = useCallback((e: globalThis.MouseEvent): void => {
    if (!resizingRef.current) return
    const { column, startX, startWidth } = resizingRef.current
    const diff = e.clientX - startX
    const newWidth = Math.max(60, startWidth + diff)
    setCustomWidths(prev => ({ ...prev, [column]: newWidth }))
  }, [])

  const handleResizeEnd = useCallback((): void => {
    resizingRef.current = null
    document.removeEventListener('mousemove', handleResizeMove)
    document.removeEventListener('mouseup', handleResizeEnd)
  }, [handleResizeMove])

  // Cleanup resize listeners on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      // If component unmounts during resize, clean up listeners
      if (resizingRef.current) {
        document.removeEventListener('mousemove', handleResizeMove)
        document.removeEventListener('mouseup', handleResizeEnd)
        resizingRef.current = null
      }
    }
  }, [handleResizeMove, handleResizeEnd])

  // Toggle column expansion
  const toggleColumnExpansion = useCallback((columnPath: string): void => {
    setExpandedColumns(prev => {
      const next = new Set(prev)
      if (next.has(columnPath)) {
        // Collapse: remove this column and all sub-columns
        next.delete(columnPath)
        // Also remove any sub-expanded columns
        for (const col of prev) {
          if (col.startsWith(columnPath + '.')) {
            next.delete(col)
          }
        }
      } else {
        next.add(columnPath)
      }
      return next
    })
  }, [])

  // Check if column is expanded
  const isColumnExpanded = (columnPath: string): boolean => expandedColumns.has(columnPath)

  const isSubColumn = (columnPath: string): boolean => !topLevelColumns.has(columnPath)

  // Get parent column path
  const getParentColumn = (columnPath: string): string => {
    const parts = columnPath.split('.')
    parts.pop()
    return parts.join('.')
  }

  // Calculate selection state for header checkbox
  const selectionState = useMemo((): 'none' | 'some' | 'all' => {
    if (selectedIds.size === 0) return 'none'
    const visibleIds = documents.map(documentActionId).filter((id): id is string => id !== null)
    const selected = visibleIds.filter(id => selectedIds.has(id)).length
    if (!selected) return 'none'
    return selected === visibleIds.length ? 'all' : 'some'
  }, [selectedIds, documents])

  // Update header checkbox indeterminate state
  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = selectionState === 'some'
    }
  }, [selectionState])

  // Toggle single document selection
  const toggleSelection = useCallback((docId: string): void => {
    const newSet = new Set(selectedIds)
    if (newSet.has(docId)) {
      newSet.delete(docId)
    } else {
      newSet.add(docId)
    }
    onSelectionChange(newSet)
  }, [selectedIds, onSelectionChange])

  // Toggle all documents selection
  const toggleAllSelection = useCallback((): void => {
    if (selectionState === 'all') {
      // Deselect all
      onSelectionChange(new Set())
    } else {
      // Select all
      const newSet = new Set<string>()
      documents.forEach(doc => {
        const docId = documentActionId(doc)
        if (docId) newSet.add(docId)
      })
      onSelectionChange(newSet)
    }
  }, [selectionState, documents, onSelectionChange])

  // Close context menu on click outside or scroll
  useEffect(() => {
    if (!contextMenu) return

    const handleClickOutside = (e: globalThis.MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null)
      }
    }

    const handleScroll = (e: Event): void => {
      if (!(e.target instanceof Node) || !menuRef.current?.contains(e.target)) setContextMenu(null)
    }
    const handleResize = () => setContextMenu(null)
    const handleKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') setContextMenu(null)
    }

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('resize', handleResize)
    document.addEventListener('scroll', handleScroll, true)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('scroll', handleScroll, true)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [contextMenu])

  useLayoutEffect(() => {
    if (!contextMenu) {
      setDocumentMenuPlacement(null)
      return
    }

    const menu = menuRef.current
    if (!menu) {
      setDocumentMenuPlacement({ left: contextMenu.x, top: contextMenu.y })
      return
    }

    const rect = menu.getBoundingClientRect()
    const maxLeft = Math.max(MENU_VIEWPORT_MARGIN, window.innerWidth - rect.width - MENU_VIEWPORT_MARGIN)
    const left = Math.min(Math.max(contextMenu.x, MENU_VIEWPORT_MARGIN), maxLeft)

    let top = Math.max(contextMenu.y, MENU_VIEWPORT_MARGIN)
    let maxHeight: number | undefined

    if (contextMenu.y + rect.height + MENU_VIEWPORT_MARGIN <= window.innerHeight) {
      top = Math.max(contextMenu.y, MENU_VIEWPORT_MARGIN)
    } else if (contextMenu.y - rect.height >= MENU_VIEWPORT_MARGIN) {
      top = contextMenu.y - rect.height
    } else {
      top = MENU_VIEWPORT_MARGIN
      maxHeight = Math.max(0, window.innerHeight - MENU_VIEWPORT_MARGIN * 2)
    }

    setDocumentMenuPlacement(prev => {
      if (
        prev?.left === left &&
        prev.top === top &&
        prev.maxHeight === maxHeight
      ) {
        return prev
      }

      return { left, top, maxHeight }
    })
  }, [contextMenu, copiedField, readOnly, compareSourceDoc, onCompareSource, onCompareTo])

  useLayoutEffect(() => {
    if (!headerContextMenu || !headerMenuRef.current) {
      setHeaderMenuPlacement(null)
      return
    }

    const { width, height } = headerMenuRef.current.getBoundingClientRect()
    const maxLeft = Math.max(MENU_VIEWPORT_MARGIN, window.innerWidth - width - MENU_VIEWPORT_MARGIN)
    const left = Math.min(Math.max(headerContextMenu.x, MENU_VIEWPORT_MARGIN), maxLeft)
    let top = Math.max(headerContextMenu.y, MENU_VIEWPORT_MARGIN)
    let maxHeight: number | undefined
    if (top + height + MENU_VIEWPORT_MARGIN > window.innerHeight) {
      if (headerContextMenu.y - height >= MENU_VIEWPORT_MARGIN) {
        top = headerContextMenu.y - height
      } else {
        top = MENU_VIEWPORT_MARGIN
        maxHeight = Math.max(0, window.innerHeight - MENU_VIEWPORT_MARGIN * 2)
      }
    }
    setHeaderMenuPlacement({ left, top, maxHeight })
  }, [headerContextMenu])

  // Close header context menu on click outside or scroll
  useEffect(() => {
    if (!headerContextMenu) return

    const handleClickOutside = (e: globalThis.MouseEvent): void => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderContextMenu(null)
      }
    }

    const handleScroll = (e: Event): void => {
      if (e.target instanceof Node && headerMenuRef.current?.contains(e.target)) return
      setHeaderContextMenu(null)
    }
    const handleResize = (): void => setHeaderContextMenu(null)
    const handleKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') setHeaderContextMenu(null)
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('scroll', handleScroll, true)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleResize)

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('scroll', handleScroll, true)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleResize)
    }
  }, [headerContextMenu])

  // Handle header right-click
  const handleHeaderContextMenu = (e: ReactMouseEvent<HTMLTableCellElement>, column: string): void => {
    e.preventDefault()
    e.stopPropagation()
    setHeaderContextMenu({
      x: e.clientX,
      y: e.clientY,
      column,
    })
  }

  const openHeaderMenu = (column: string, anchor: HTMLElement): void => {
    const rect = anchor.getBoundingClientRect()
    setHeaderContextMenu({ x: rect.left, y: rect.bottom, column })
  }

  const openDocumentMenu = (doc: MongoDocument, anchor: HTMLElement): void => {
    const rect = anchor.getBoundingClientRect()
    setDocumentMenuPlacement({ left: rect.right, top: rect.bottom })
    setContextMenu({ x: rect.right, y: rect.bottom, doc, rowNumber: documents.indexOf(doc) + 1, cellKey: null, cellValue: undefined })
  }

  const handleContextMenu = (e: ReactMouseEvent<HTMLTableRowElement | HTMLTableCellElement>, doc: MongoDocument, cellKey: string | null = null, cellValue: unknown = null): void => {
    e.preventDefault()
    e.stopPropagation()
    setDocumentMenuPlacement({ left: e.clientX, top: e.clientY })
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      doc,
      rowNumber: documents.indexOf(doc) + 1,
      cellKey,
      cellValue,
    })
  }

  const handleCopy = async (kind: 'value' | 'json' | 'id') => {
    if (!contextMenu) return
    try {
      const value = kind === 'id' ? contextMenu.doc._id : contextMenu.cellValue
      let text: string
      if (kind === 'json') text = JSON.stringify(contextMenu.doc, null, 2)
      else {
        try {
          text = getRawValue(value)
        } catch {
          // A BSON date outside JS's range cannot be converted to ISODate.
          text = getRawValue(JSON.stringify(value))
        }
      }
      await navigator.clipboard.writeText(text)
      setCopiedField(kind)
      setTimeout(() => {
        setContextMenu(current => current === contextMenu ? null : current)
        setCopiedField(null)
      }, 600)
    } catch (err) {
      console.error('Failed to copy:', err)
    }
  }

  const handleView = (): void => {
    if (contextMenu?.doc && onView) {
      onView(contextMenu.doc)
    }
    setContextMenu(null)
  }

  const handleEdit = (): void => {
    if (contextMenu?.doc && onEdit) {
      onEdit(contextMenu.doc)
    }
    setContextMenu(null)
  }

  const handleDelete = (): void => {
    if (contextMenu?.doc && onDelete) {
      onDelete(contextMenu.doc)
    }
    setContextMenu(null)
  }

  // Calculate frozen columns in display order (based on columns array order)
  const frozenColumnsList = useMemo(() => {
    return columns.filter(col => frozenColumns.has(col))
  }, [columns, frozenColumns])

  // Calculate left offsets for each frozen column (checkbox width + cumulative frozen column widths)
  const frozenColumnOffsets = useMemo(() => {
    const offsets: ColumnWidths = Object.create(null)
    let currentOffset = CHECKBOX_WIDTH
    for (const col of frozenColumnsList) {
      // Keep a usable scroll lane even if too many columns are frozen in a narrow tab.
      if (containerWidth && currentOffset + columnWidths[col] + MENU_WIDTH + 60 > containerWidth) break
      offsets[col] = currentOffset
      currentOffset += columnWidths[col]
    }
    return offsets
  }, [frozenColumnsList, columnWidths, containerWidth])

  const menuFocus = useRef<HTMLElement | null>(null)
  const openMenu = contextMenu ? menuRef : headerContextMenu ? headerMenuRef : null
  useLayoutEffect(() => {
    if (!openMenu) return
    menuFocus.current = document.activeElement as HTMLElement
    openMenu.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    return () => menuFocus.current?.focus({ preventScroll: true })
  }, [openMenu])

  const navigateMenu = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.stopPropagation()
      event.preventDefault()
      setHeaderContextMenu(null)
      setContextMenu(null)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const index = items.findIndex(item => item === document.activeElement)
      items[(index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length]?.focus()
    }
  }

  if (!documents.length) {
    return <div className="query-empty">No documents to display</div>
  }

  const activeColumn = headerContextMenu?.column
  const maskedId = maskedColumns.has('_id')
  const menuId = contextMenu && documentActionId(contextMenu.doc)
  const noIdReason = 'This action needs a document ID that can be addressed unambiguously.'
  const compareId = compareSourceDoc && documentActionId(compareSourceDoc)
  const menuIsSource = compareSourceDoc === contextMenu?.doc || (compareId && compareId === menuId)
  const canFilter = contextMenu?.cellValue !== undefined && Boolean(onFilterByValue)

  return (
    <div ref={containerRef} className="query-table-scroll" onScroll={handleScroll}>
      <table
        className="query-table"
        role="grid"
        aria-label="Documents table"
        aria-rowcount={documents.length + 1}
        aria-multiselectable
        style={{ width: totalTableWidth }}
      >
        <colgroup>
          <col style={{ width: CHECKBOX_WIDTH }} />
          {columns.map(col => <col key={col} style={{ width: columnWidths[col] }} />)}
          <col style={{ width: MENU_WIDTH }} />
        </colgroup>
        <thead>
          <tr style={{ height: HEADER_HEIGHT }}>
            <th scope="col" className="query-row-check">
              <input
                ref={headerCheckboxRef}
                type="checkbox"
                checked={selectionState === 'all'}
                onChange={toggleAllSelection}
                aria-label={selectionState === 'all' ? 'Deselect all documents' : 'Select all documents'}
                title={selectionState === 'all' ? 'Deselect all on this page' : 'Select all on this page'}
                disabled={!documents.some(doc => documentActionId(doc))}
              />
            </th>
            {columns.map(col => {
              const nested = isSubColumn(col)
              const isMasked = maskedColumns.has(col)
              const isFrozen = frozenColumns.has(col)
              const frozenOffset = frozenColumnOffsets[col]
              const depth = col.split('.').length
              const canExpand = !isMasked && !isColumnExpanded(col) && profiles.get(col)!.expandable &&
                depth <= 3 && (nested || depth === 1)
              const type = profiles.get(col)!.type
              const Icon = isNumeric(type) ? Hash : columnIcons[type] || Layers
              return (
                <th
                  key={col}
                  scope="col"
                  className="query-column"
                  data-frozen={frozenOffset !== undefined}
                  data-drop={dropTarget === col}
                  data-dragging={dragColumn === col}
                  style={{ left: frozenOffset }}
                  draggable
                  onDragStart={e => handleColumnDragStart(e, col)}
                  onDragOver={e => handleColumnDragOver(e, col)}
                  onDrop={e => handleColumnDrop(e, col)}
                  onDragEnd={handleColumnDragEnd}
                  onContextMenu={e => handleHeaderContextMenu(e, col)}
                >
                  <div className={`query-column-content${isNumeric(type) ? ' justify-end' : ''}`}>
                    {nested && (
                      <button className="query-column-toggle" onClick={() => toggleColumnExpansion(getParentColumn(col))}
                        title={`Collapse ${getParentColumn(col)}`}>
                        <ChevronDown size={14} />
                      </button>
                    )}
                    {isMasked ? (
                      <span className="text-warning" title="Column is masked"><LockKeyhole size={13} /></span>
                    ) : isFrozen ? (
                      <span title={frozenOffset === undefined ? 'Unpin other columns or widen the view to freeze this column' : 'Frozen column'}>
                        <Pin size={13} />
                      </span>
                    ) : <Icon size={13} className="text-text-muted" />}
                    <span title={col} className={`truncate ${isMasked ? 'text-warning' : ''}`}>
                      {nested ? '↳ ' + col.split('.').pop() : col || '""'}
                    </span>
                    {canExpand && (
                      <button className="query-column-toggle" onClick={() => toggleColumnExpansion(col)} title={`Expand ${col}`}>
                        <ChevronRight size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="query-column-menu"
                      aria-label={`Column actions for ${col}`}
                      title={`Column actions for ${col}`}
                      aria-haspopup="menu"
                      aria-expanded={activeColumn === col}
                      onClick={e => { e.stopPropagation(); openHeaderMenu(col, e.currentTarget) }}
                    >
                      <ChevronDown size={13} />
                    </button>
                  </div>
                  <div className="query-column-resize" onMouseDown={e => handleResizeStart(e, col)} />
                </th>
              )
            })}
            <th scope="col" className="query-row-menu" aria-label="Document actions" />
          </tr>
        </thead>
        <tbody>
          <tr aria-hidden="true"><td colSpan={columns.length + 2} style={{ height: startIndex * ROW_HEIGHT }} /></tr>
          {visibleDocuments.map((doc, idx) => {
            const actualIndex = startIndex + idx
            const docId = documentActionId(doc)
            const isSelected = docId !== null && selectedIds.has(docId)
            const isCompareSource = doc === compareSourceDoc || Boolean(docId && docId === compareId)
            return (
              <tr
                key={actualIndex}
                className="query-result-row"
                style={{ height: ROW_HEIGHT }}
                data-result-row={actualIndex}
                data-source={isCompareSource}
                data-menu-open={contextMenu?.doc === doc}
                aria-rowindex={actualIndex + 2}
                aria-selected={isSelected}
                onContextMenu={e => handleContextMenu(e, doc)}
                onDoubleClick={() => { if (docId) onView?.(doc) }}
                tabIndex={0}
                onKeyDown={e => {
                  if (e.target !== e.currentTarget) return
                  switch (e.key) {
                    case 'Enter': if (docId) onView?.(doc); break
                    case ' ': if (docId) toggleSelection(docId); break
                    case 'ArrowDown': focusRow(actualIndex + 1); break
                    case 'ArrowUp': focusRow(actualIndex - 1); break
                    case 'Home': focusRow(0); break
                    case 'End': focusRow(documents.length - 1); break
                    case 'ContextMenu': openDocumentMenu(doc, e.currentTarget); break
                    default: return
                  }
                  e.preventDefault()
                }}
              >
                <td className="query-row-check" onDoubleClick={e => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => docId && toggleSelection(docId)}
                    disabled={!docId}
                    title={!docId ? noIdReason : undefined}
                    aria-label={`Select document ${!maskedId && docId ? docId : actualIndex + 1}`}
                  />
                </td>
                {columns.map(col => {
                  const value = readCell(doc, col, isSubColumn(col))
                  const frozenOffset = frozenColumnOffsets[col]
                  return (
                    <td
                      key={col}
                      data-frozen={frozenOffset !== undefined}
                      style={{ left: frozenOffset }}
                      onContextMenu={e => handleContextMenu(e, doc, col, value)}
                    >
                      {maskedColumns.has(col)
                        ? <span className="text-text-dim select-none" title="Value is masked">{MASKED_VALUE_DISPLAY}</span>
                        : <CellContent value={value} arrayLimit={settings.ldhArrayDisplayLimit} />}
                    </td>
                  )
                })}
                <td className="query-row-menu" onDoubleClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Document actions for row ${actualIndex + 1}`}
                    title="Document actions"
                    aria-haspopup="menu"
                    aria-expanded={contextMenu?.doc === doc}
                    onClick={e => openDocumentMenu(doc, e.currentTarget)}
                  >
                    <Ellipsis size={16} />
                  </button>
                </td>
              </tr>
            )
          })}
          <tr aria-hidden="true"><td colSpan={columns.length + 2} style={{ height: (documents.length - endIndex) * ROW_HEIGHT }} /></tr>
        </tbody>
      </table>
      {columns.length === 0 && <p className="query-no-columns">Use Columns to show fields</p>}

      {contextMenu && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="Document actions"
          className="popover-panel query-context-menu"
          onKeyDown={navigateMenu}
          style={{
            left: documentMenuPlacement?.left ?? contextMenu.x,
            top: documentMenuPlacement?.top ?? contextMenu.y,
            maxHeight: documentMenuPlacement?.maxHeight,
            overflowY: documentMenuPlacement?.maxHeight ? 'auto' : undefined,
          }}
        >
          <div className="query-menu-label font-mono truncate" title={maskedId ? undefined : menuId ?? undefined}>
            {!maskedId && menuId ? menuId : `Row ${contextMenu.rowNumber}`}
          </div>
          {contextMenu.cellKey !== null && (
            <>
              {contextMenu.cellValue !== undefined && (
                <button role="menuitem" onClick={() => handleCopy('value')} disabled={!!copiedField}>
                  {copiedField === 'value' ? <><Check size={15} />Copied!</> : (
                    <><Copy size={15} /><span className="truncate">Copy "{contextMenu.cellKey}" value</span></>
                  )}
                </button>
              )}
              <button
                role="menuitem" disabled={!canFilter}
                title={contextMenu.cellValue === undefined ? 'This field is missing' : queryActionsUnavailableReason}
                onClick={() => {
                  if (canFilter && contextMenu.cellKey !== null) onFilterByValue?.(contextMenu.cellKey, contextMenu.cellValue)
                  setContextMenu(null)
                }}
              >
                <Filter size={15} /> Filter by this value
              </button>
              <hr />
            </>
          )}
          <button role="menuitem" onClick={handleView} disabled={!menuId || !onView} title={!menuId ? noIdReason : undefined}>
            <Eye size={15} /> View Document
          </button>
          {!readOnly && (
            <button role="menuitem" onClick={handleEdit} disabled={!menuId || !onEdit} title={!menuId ? noIdReason : undefined}>
              <Pencil size={15} /> Edit Document
            </button>
          )}
          {onCompareSource && !compareSourceDoc && (
            <button role="menuitem" onClick={() => { onCompareSource(contextMenu.doc); setContextMenu(null) }}>
              <Columns2 size={15} /> Compare with...
            </button>
          )}
          {onCompareTo && compareSourceDoc && !menuIsSource && (
            <button role="menuitem" onClick={() => { onCompareTo(contextMenu.doc); setContextMenu(null) }}>
              <Columns2 size={15} /> Compare to source
            </button>
          )}
          {compareSourceDoc && (
            <button role="menuitem" onClick={() => { onCompareSource?.(null); setContextMenu(null) }}>
              <X size={15} /> Clear comparison source
            </button>
          )}
          <hr />
          <button role="menuitem" onClick={() => handleCopy('json')} disabled={!!copiedField}>
            {copiedField === 'json' ? <><Check size={15} />Copied!</> : <><Copy size={15} /> Copy Document JSON</>}
          </button>
          {contextMenu.doc._id !== undefined && (
            <button role="menuitem" onClick={() => handleCopy('id')} disabled={!!copiedField}>
              {copiedField === 'id' ? <><Check size={15} />Copied!</> : <><KeyRound size={15} /> Copy document ID</>}
            </button>
          )}
          <hr />
          <button
            role="menuitem" className="text-error"
            disabled={readOnly || !onDelete || !menuId}
            title={readOnly ? 'Read-only connection' : !menuId ? noIdReason : undefined}
            onClick={handleDelete}
          >
            <Trash2 size={15} /> Delete Document
          </button>
        </div>,
        document.body
      )}

      {headerContextMenu && activeColumn !== undefined && createPortal(
        <div
          ref={headerMenuRef}
          role="menu"
          aria-label="Column actions"
          className="popover-panel query-context-menu"
          onKeyDown={navigateMenu}
          style={{
            left: headerMenuPlacement?.left ?? headerContextMenu.x,
            top: headerMenuPlacement?.top ?? headerContextMenu.y,
            maxHeight: headerMenuPlacement?.maxHeight,
            overflowY: headerMenuPlacement?.maxHeight !== undefined ? 'auto' : undefined,
          }}
        >
          <div className="query-menu-label truncate" title={activeColumn}>{activeColumn || '""'}</div>
          <button role="menuitem" disabled={!onSort} title={queryActionsUnavailableReason}
            onClick={() => { onSort?.(activeColumn, 1); setHeaderContextMenu(null) }}>
            <ArrowUpNarrowWide size={15} /> Sort ascending
          </button>
          <button role="menuitem" disabled={!onSort} title={queryActionsUnavailableReason}
            onClick={() => { onSort?.(activeColumn, -1); setHeaderContextMenu(null) }}>
            <ArrowDownWideNarrow size={15} /> Sort descending
          </button>
          <hr />
          <button role="menuitem" onClick={() => { toggleMaskColumn(activeColumn); setHeaderContextMenu(null) }}>
            {maskedColumns.has(activeColumn)
              ? <><ShieldOff size={15} /> Unmask Column</>
              : <><LockKeyhole size={15} /> Mask Column</>}
          </button>
          <button role="menuitem" onClick={() => { hideColumn(activeColumn); setHeaderContextMenu(null) }}>
            <EyeOff size={15} /> Hide Column
          </button>
          <button role="menuitem" onClick={() => { toggleFreezeColumn(activeColumn); setHeaderContextMenu(null) }}>
            {frozenColumns.has(activeColumn)
              ? <><PinOff size={15} /> Unfreeze Column</>
              : <><Pin size={15} /> Freeze Column</>}
          </button>
          {(frozenColumnsList.length > 1 || maskedColumns.size > 1) && <hr />}
          {frozenColumnsList.length > 1 && (
            <button role="menuitem" onClick={() => {
              setFrozenColumns(new Set())
              saveFrozenColumns(connectionId, database, collection, new Set())
              setHeaderContextMenu(null)
            }}>
              <PinOff size={15} /> Unfreeze All Columns
            </button>
          )}
          {maskedColumns.size > 1 && (
            <button role="menuitem" onClick={() => {
              setMaskedColumns(new Set())
              saveMaskedColumns(connectionId, database, collection, new Set())
              setHeaderContextMenu(null)
            }}>
              <ShieldOff size={15} /> Unmask All Columns
            </button>
          )}
        </div>,
        document.body
      )}
    </div>
  )
}
