import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import {
  Braces, Check, ChevronRight, CircleAlert, Copy, Eye, FileDiff, FileQuestion, History, Layers,
  List, LoaderCircle, LockKeyhole, Pencil, Plus, RefreshCw, RotateCcw, Search, Unplug, X,
} from 'lucide-react'
import Editor, { type OnMount } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { DocumentComparison } from './DocumentDiffView'
import { documentLanguage, registerDocumentLanguage } from './documentLanguage'
import { formatDocId, sortObjectKeys } from './documentPresentation'
import { loadSettings } from './Settings'
import { useDocumentEditorOptions } from './useDocumentEditorOptions'
import { hasModal } from '../hooks/useDialogFocus'
import { QueryPopover } from './QueryPopover'
import DocumentCloseDialog from './DocumentCloseDialog'
import { useNotification } from './NotificationContext'
import { useConnection } from './contexts/ConnectionContext'
import { useTab, type Tab } from './contexts/TabContext'
import ConfirmDialog from './ConfirmDialog'
import MonacoErrorBoundary from './MonacoErrorBoundary'
import { getErrorSummary } from '../utils/errorParser'
import { shellToJson } from '../utils/queryParser'
import { stringifyExtendedJsonShell } from '../utils/ejsonShell'

// =============================================================================
// Type Definitions
// =============================================================================

/**
 * MongoDB document ID can be various types
 */
export type MongoDocumentId =
  | string
  | { $oid: string }
  | { $binary: { base64: string; subType?: string } }
  | { $uuid: string }
  | Record<string, unknown>

/**
 * Props for the DocumentEditView component
 */
export interface DocumentEditViewProps {
  /** Connection ID */
  connectionId: string
  /** Database name */
  database: string
  /** Collection name */
  collection: string
  /** The document to edit (null for insert mode) */
  document?: Record<string, unknown> | null
  /** Document ID (for edit mode) */
  documentId?: MongoDocumentId | null
  /** Callback after successful save */
  onSave?: () => void
  /** View mode: 'edit', 'insert', or 'view' */
  mode?: 'edit' | 'insert' | 'view'
  /** Callback after successful insert with new document and ID */
  onInsertComplete?: (document: Record<string, unknown>, documentId: string) => void
  /** Tab ID for dirty state tracking */
  tabId?: string
  /** Whether the view is read-only */
  readOnly?: boolean
}

/**
 * Edit history entry structure
 */
interface HistoryEntry {
  /** Content at this history point */
  content: string
  /** Timestamp when saved */
  timestamp: number
  /** Whether this is the baseline (original) entry */
  isBaseline?: boolean
}

/**
 * Formatted timestamp result
 */
interface FormattedTimestamp {
  /** Relative time string (e.g., "5m ago") */
  relative: string
  /** Exact date/time string */
  exact: string
}

interface StaleConflictState {
  pendingContent: string
  latestContent: string
  deleted?: boolean
}

/**
 * Go App bindings for document operations.
 * Note: window.go is declared in ConnectionContext.tsx.
 * We use type assertion here to access document-specific methods.
 */
interface DocumentGoBindings {
  GetDocument?: (connectionId: string, database: string, collection: string, documentId: MongoDocumentId) => Promise<string>
  UpdateDocument?: (connectionId: string, database: string, collection: string, documentId: MongoDocumentId, content: string) => Promise<void>
  InsertDocument?: (connectionId: string, database: string, collection: string, content: string) => Promise<string>
}

// =============================================================================
// Constants
// =============================================================================

// Access window.go lazily so tests and restored sessions can install bindings after module load.
const getGo = (): DocumentGoBindings | undefined =>
  (window as { go?: { main?: { App?: DocumentGoBindings } } }).go?.main?.App

/** Maximum number of history entries to keep */
const MAX_HISTORY_ENTRIES = 50

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Sort JSON string keys for consistent diff comparison.
 * Returns original string if parsing fails (invalid JSON).
 */
function sortJsonString(jsonStr: string): string {
  try {
    const parsed = parseDocumentText(jsonStr)
    return stringifyExtendedJsonShell(sortObjectKeys(parsed), 2)
  } catch {
    return jsonStr
  }
}

function canonicalizeJsonDocument(jsonStr: string): string {
  const parsed = parseDocumentText(jsonStr)
  return JSON.stringify(sortObjectKeys(parsed))
}

const hasOwn = (obj: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key)

function canonicalizeDocumentId(id: unknown): string {
  return JSON.stringify(sortObjectKeys(id))
}

function parseDocumentText(documentText: string): unknown {
  return JSON.parse(shellToJson(documentText)) as unknown
}

function normalizeDocumentForBackend(documentText: string): string {
  const json = shellToJson(documentText)
  const parsed: unknown = JSON.parse(json)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a document object')
  }
  return json
}

function formatDocumentForEditor(document: unknown, autoFormat = true): string {
  if (!autoFormat) return JSON.stringify(document)
  try {
    return stringifyExtendedJsonShell(document, 2)
  } catch {
    // BSON dates can exceed the range supported by Date.toISOString().
    return JSON.stringify(document, null, 2)
  }
}

function getDocumentIdChange(originalJson: string, currentDoc: Record<string, unknown>): boolean {
  const originalDoc = parseDocumentText(originalJson) as Record<string, unknown>
  const originalHasId = hasOwn(originalDoc, '_id')
  const currentHasId = hasOwn(currentDoc, '_id')

  if (originalHasId !== currentHasId) {
    return true
  }
  if (!originalHasId) {
    return false
  }

  return canonicalizeDocumentId(originalDoc._id) !== canonicalizeDocumentId(currentDoc._id)
}

function restoreOriginalDocumentId(originalJson: string, currentJson: string): string {
  const originalDoc = parseDocumentText(originalJson) as Record<string, unknown>
  const currentDoc = parseDocumentText(currentJson) as Record<string, unknown>

  if (hasOwn(originalDoc, '_id')) {
    currentDoc._id = originalDoc._id
  } else {
    delete currentDoc._id
  }

  return formatDocumentForEditor(sortObjectKeys(currentDoc))
}

/**
 * Compute a human-readable diff summary between two JSON documents.
 * Returns a string like "updated name", "added 2 fields", "removed status, updated count".
 * Exported for testing.
 */
export function computeDiffSummary(oldContent: unknown, newContent: unknown): string {
  try {
    const oldDoc = typeof oldContent === 'string' ? parseDocumentText(oldContent) as Record<string, unknown> : oldContent as Record<string, unknown>
    const newDoc = typeof newContent === 'string' ? parseDocumentText(newContent) as Record<string, unknown> : newContent as Record<string, unknown>

    const added: string[] = []
    const removed: string[] = []
    const updated: string[] = []

    // Get all keys from both documents (excluding _id which shouldn't change)
    const oldKeys = new Set(Object.keys(oldDoc).filter(k => k !== '_id'))
    const newKeys = new Set(Object.keys(newDoc).filter(k => k !== '_id'))

    // Find added fields (in new but not in old)
    for (const key of newKeys) {
      if (!oldKeys.has(key)) {
        added.push(key)
      }
    }

    // Find removed fields (in old but not in new)
    for (const key of oldKeys) {
      if (!newKeys.has(key)) {
        removed.push(key)
      }
    }

    // Find updated fields (in both but with different values)
    for (const key of oldKeys) {
      if (newKeys.has(key)) {
        const oldVal = JSON.stringify(sortObjectKeys(oldDoc[key]))
        const newVal = JSON.stringify(sortObjectKeys(newDoc[key]))
        if (oldVal !== newVal) {
          updated.push(key)
        }
      }
    }

    // No changes
    if (added.length === 0 && removed.length === 0 && updated.length === 0) {
      return 'no changes'
    }

    // Build summary parts
    const parts: string[] = []

    // If total changes are small (<=2), show field names
    const totalChanges = added.length + removed.length + updated.length
    if (totalChanges <= 2) {
      if (updated.length > 0) parts.push(`updated ${updated.join(', ')}`)
      if (added.length > 0) parts.push(`added ${added.join(', ')}`)
      if (removed.length > 0) parts.push(`removed ${removed.join(', ')}`)
    } else {
      // Many changes - show counts
      if (updated.length > 0) parts.push(`${updated.length} updated`)
      if (added.length > 0) parts.push(`${added.length} added`)
      if (removed.length > 0) parts.push(`${removed.length} removed`)
    }

    return parts.join(', ')
  } catch {
    return 'changes detected'
  }
}

const mac = navigator.platform.toUpperCase().includes('MAC')
const modifier = mac ? 'Cmd' : 'Ctrl'

function DocumentStatus({ content, insert }: { content: string; insert: boolean }) {
  const deferred = useDeferredValue(content)
  const result = useMemo(() => {
    try {
      const parsed = parseDocumentText(deferred)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { error: 'Expected a document object' }
      }
      return { generatedId: !hasOwn(parsed as Record<string, unknown>, '_id') }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }, [deferred])

  return (
    <footer className="document-status">
      {deferred !== content ? (
        <span role="status">Checking syntax…</span>
      ) : result.error ? (
        <span className="text-error" role="status" title={result.error}>
          <CircleAlert size={14} /><span className="truncate">Invalid JSON — {result.error}</span>
        </span>
      ) : (
        <span className="text-success" role="status">
          <Check size={15} />Valid syntax
          {insert && result.generatedId && <span className="ml-3 text-text-muted">MongoDB will assign _id</span>}
        </span>
      )}
      <span>2 spaces</span>
    </footer>
  )
}

// =============================================================================
// Main Component
// =============================================================================

export default function DocumentEditView({
  connectionId,
  database,
  collection,
  document,
  documentId,
  onSave,
  mode = 'edit',
  onInsertComplete,
  tabId,
  readOnly: readOnlyProp = false,
}: DocumentEditViewProps): ReactElement {
  const { notify } = useNotification()
  const { activeConnections, connectingIds, connect, getConnectionById } = useConnection()
  const connection = getConnectionById(connectionId)
  const readOnly = readOnlyProp || !!connection?.readOnly
  const editorOptions = useDocumentEditorOptions()
  // A settings change must never reinitialize a live buffer or a recovered draft.
  const [autoFormat] = useState(() => loadSettings().autoFormat)
  const { setTabDirty, updateTabDocument, convertViewOnlyToEditable, tabs, draftsLoaded, getContentDraft, saveContentDraft, clearContentDraft, registerCloseHandler, registerDraftFlushHandler } = useTab()
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const workspace = useRef<HTMLDivElement>(null)
  const historyButton = useRef<HTMLButtonElement>(null)

  // Get current tab to check if it was restored from session
  const currentTab = tabs.find((t: Tab) => t.id === tabId)
  const isRestoredTab = currentTab?.restored === true

  // Connection state
  const isConnected = activeConnections.includes(connectionId)
  const isConnecting = connectingIds.has(connectionId)

  const isInsertMode = mode === 'insert'
  const isViewMode = mode === 'view'
  const [content, setContent] = useState<string>('')
  const [saving, setSaving] = useState<boolean>(false)
  const [saved, setSaved] = useState<boolean>(false)
  const [inserting, setInserting] = useState<boolean>(false)
  const [insertedId, setInsertedId] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [originalContent, setOriginalContent] = useState<string>('')
  const hasChanges = !isViewMode && content !== originalContent
  const writeBlocked = readOnly || isViewMode || !isConnected || isConnecting || insertedId !== null
  const busy = saving || inserting || refreshing || discarding
  const writeBlockedRef = useRef(writeBlocked)
  writeBlockedRef.current = writeBlocked
  const [lastKnownDbContent, setLastKnownDbContent] = useState<string>('')
  const [showRefreshConfirm, setShowRefreshConfirm] = useState<boolean>(false)
  const [pendingIdChangeContent, setPendingIdChangeContent] = useState<string | null>(null)
  const [staleConflict, setStaleConflict] = useState<StaleConflictState | null>(null)
  const [showClosePrompt, setShowClosePrompt] = useState<boolean>(false)
  const [hasRecoveredDraft, setHasRecoveredDraft] = useState<boolean>(false)
  const closeResolverRef = useRef<((mayClose: boolean) => void) | null>(null)
  const draftHydratedRef = useRef<boolean>(false)
  const recoveredDraftRef = useRef<boolean>(false)
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const draftWriteRef = useRef<Promise<void> | null>(null)

  // Document loading state (for restored sessions)
  const [loadingDocument, setLoadingDocument] = useState<boolean>(false)
  const [loadedDocument, setLoadedDocument] = useState<Record<string, unknown> | null>(null)
  const [documentNotFound, setDocumentNotFound] = useState<boolean>(false)

  // Edit history state
  const [editHistory, setEditHistory] = useState<HistoryEntry[]>([])
  const [baselineEntry, setBaselineEntry] = useState<HistoryEntry | null>(null)
  const [hasSavedOnce, setHasSavedOnce] = useState<boolean>(false)
  const [showHistoryDropdown, setShowHistoryDropdown] = useState<boolean>(false)
  const [previewHistoryIndex, setPreviewHistoryIndex] = useState<number | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const baselineSetRef = useRef<boolean>(false)
  const lastDocumentIdRef = useRef<MongoDocumentId | null | undefined>(documentId)

  // Reset baseline tracking when document ID changes (different document opened)
  useEffect(() => {
    if (documentId !== lastDocumentIdRef.current) {
      baselineSetRef.current = false
      lastDocumentIdRef.current = documentId
    }
  }, [documentId])

  // Generate storage key for document history
  const historyStorageKey = useMemo(() => {
    if (!connectionId || !database || !collection || !documentId) return null
    const docIdStr = typeof documentId === 'object'
      ? JSON.stringify(documentId)
      : String(documentId)
    return `mongopal:history:${connectionId}:${database}:${collection}:${docIdStr}`
  }, [connectionId, database, collection, documentId])

  // Load history from storage on mount
  useEffect(() => {
    if (!historyStorageKey) return

    try {
      const stored = sessionStorage.getItem(historyStorageKey)
      if (stored) {
        const parsed: unknown = JSON.parse(stored)
        const entries = Array.isArray(parsed) ? parsed.filter((entry): entry is HistoryEntry =>
          !!entry && typeof entry.content === 'string' && Number.isFinite(entry.timestamp)
        ).slice(0, MAX_HISTORY_ENTRIES - 1) : []
        if (entries.length > 0) {
          setEditHistory(entries)
          setHasSavedOnce(true)
        }
      }
    } catch (err) {
      console.warn('[DocumentEditView] Failed to load history from storage:', err)
    }
  }, [historyStorageKey])

  // Save history to storage when it changes
  useEffect(() => {
    if (!historyStorageKey) return
    if (editHistory.length === 0) return

    try {
      sessionStorage.setItem(historyStorageKey, JSON.stringify(editHistory))
    } catch (err) {
      console.warn('[DocumentEditView] Failed to save history to storage:', err)
    }
  }, [editHistory, historyStorageKey])

  // Add saved content to history (called from handleSave after successful save)
  const addToHistory = (savedContent: string): void => {
    if (!savedContent) return

    setEditHistory(prev => {
      // Don't add duplicate entries (same content as most recent save)
      if (prev.length > 0 && prev[0].content === savedContent) {
        return prev
      }
      const newEntry: HistoryEntry = {
        content: savedContent,
        timestamp: Date.now(),
      }
      // Keep one slot for baseline, so limit to MAX_HISTORY_ENTRIES - 1
      return [newEntry, ...prev].slice(0, MAX_HISTORY_ENTRIES - 1)
    })
  }

  // Format timestamp for display - returns { relative, exact } for tooltip support
  const formatTimestamp = (ts: number): FormattedTimestamp => {
    const date = new Date(ts)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    const diffDays = Math.floor(diffMs / 86400000)

    let relative: string
    if (diffMins < 1) relative = 'Just now'
    else if (diffMins < 60) relative = `${diffMins}m ago`
    else if (diffHours < 24) relative = `${diffHours}h ago`
    else if (diffDays < 7) relative = `${diffDays}d ago`
    else relative = date.toLocaleDateString()

    const exact = date.toLocaleString()
    return { relative, exact }
  }

  // Get version label for history entry (V2, V3, etc. - Baseline is handled separately)
  const getVersionLabel = (index: number, total: number): string => {
    const version = total - index
    return `V${version}`
  }

  // Combined history entries - only include baseline if there are saved versions
  const allHistoryEntries = useMemo((): HistoryEntry[] => {
    if (!baselineEntry) return editHistory
    if (!hasSavedOnce) return []
    return [...editHistory, baselineEntry]
  }, [editHistory, baselineEntry, hasSavedOnce])

  // Revert to a history entry
  const revertToHistory = (index: number): void => {
    if (readOnly || busy) return
    const entry = allHistoryEntries[index]
    if (entry) {
      setContent(entry.content)
      editorRef.current?.setValue(entry.content)
      setShowHistoryDropdown(false)
      setPreviewHistoryIndex(null)
      notify.info(entry.isBaseline ? 'Reverted to baseline' : 'Reverted to previous state')
    }
  }

  // Load document from database (for restored sessions or when connection restored)
  const loadDocument = async (): Promise<void> => {
    const go = getGo()
    if (!documentId || !go?.GetDocument) return

    setLoadingDocument(true)
    setDocumentNotFound(false)
    try {
      const jsonStr = await go.GetDocument(connectionId, database, collection, documentId)
      const doc = JSON.parse(jsonStr) as Record<string, unknown>
      setLastKnownDbContent(formatDocumentForEditor(doc, autoFormat))
      setLoadedDocument(doc)
      // Store in tab context so it persists across tab switches
      if (updateTabDocument && tabId) updateTabDocument(tabId, doc)
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      if (errorMsg.toLowerCase().includes('not found') || errorMsg.toLowerCase().includes('no document')) {
        setDocumentNotFound(true)
        notify.error('Document not found in database')
      } else {
        notify.error(getErrorSummary(errorMsg))
      }
    } finally {
      setLoadingDocument(false)
    }
  }

  // Format the document ID for display
  const displayId = insertedId ?? (isInsertMode ? 'New Document' : formatDocId(documentId ?? document?._id))

  // Use the document from props, or loaded document for restored sessions
  const effectiveDocument = document || loadedDocument

  // Do not let the normal document/default initializer overwrite a recovered
  // buffer after the desktop draft store has finished loading.
  useEffect(() => {
    if (!draftsLoaded || draftHydratedRef.current || !tabId) return
    const draft = getContentDraft(tabId)
    if (draft && typeof draft.content === 'string') {
      setContent(draft.content)
      setOriginalContent(typeof draft.baseline === 'string' ? draft.baseline : '')
      setLastKnownDbContent(typeof draft.baseline === 'string' ? draft.baseline : '')
      setHasRecoveredDraft(true)
      baselineSetRef.current = true
      recoveredDraftRef.current = true
    }
    draftHydratedRef.current = true
  }, [draftsLoaded, getContentDraft, tabId])

  // Initialize content from document or empty for insert mode
  useEffect(() => {
    if (recoveredDraftRef.current) return
    if (isInsertMode) {
      const initial = '{\n  \n}'
      setContent(initial)
      setOriginalContent(initial)
      setLastKnownDbContent('')
      // Set baseline only once for insert mode
      if (!baselineSetRef.current) {
        setBaselineEntry({ content: initial, timestamp: Date.now(), isBaseline: true })
        baselineSetRef.current = true
      }
    } else if (effectiveDocument) {
      const formatted = formatDocumentForEditor(effectiveDocument, autoFormat)
      setContent(formatted)
      setOriginalContent(formatted)
      setLastKnownDbContent(formatted)
      // Set baseline only once when document first loads
      if (!baselineSetRef.current) {
        setBaselineEntry({ content: formatted, timestamp: Date.now(), isBaseline: true })
        baselineSetRef.current = true
      }
    }
  }, [effectiveDocument, isInsertMode, autoFormat])

  // Track changes and update tab dirty state (skip in view mode)
  useEffect(() => {
    if (isViewMode) return
    // Update tab dirty indicator if tabId is provided
    if (tabId && setTabDirty) {
      setTabDirty(tabId, hasChanges)
    }
  }, [hasChanges, tabId, setTabDirty, isViewMode])

  const persistDocumentDraft = useCallback(async (draftContent: string, draftBaseline: string): Promise<void> => {
    if (!tabId) return
    try {
      if (draftContent === draftBaseline) {
        await Promise.resolve(clearContentDraft(tabId))
        return
      }
      await Promise.resolve(saveContentDraft(tabId, { content: draftContent, baseline: draftBaseline }))
    } catch (error) {
      notify.error(`Draft recovery is unavailable: ${error instanceof Error ? error.message : String(error)}`)
    }
  }, [tabId, saveContentDraft, clearContentDraft, notify])

  const writeDocumentDraft = useCallback((draftContent: string, draftBaseline: string): Promise<void> => {
    const write = persistDocumentDraft(draftContent, draftBaseline)
    draftWriteRef.current = write
    void write.finally(() => {
      if (draftWriteRef.current === write) draftWriteRef.current = null
    })
    return write
  }, [persistDocumentDraft])

  useEffect(() => {
    if (!draftsLoaded || !draftHydratedRef.current || !tabId || isViewMode) return
    const timer = setTimeout(() => {
      draftSaveTimerRef.current = null
      void writeDocumentDraft(content, originalContent)
    }, 250)
    draftSaveTimerRef.current = timer
    return () => {
      clearTimeout(timer)
      if (draftSaveTimerRef.current === timer) draftSaveTimerRef.current = null
    }
  }, [draftsLoaded, tabId, content, originalContent, isViewMode, writeDocumentDraft])

  const flushPendingDocumentDraft = useCallback(async (): Promise<void> => {
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current)
      draftSaveTimerRef.current = null
      await writeDocumentDraft(content, originalContent)
      return
    }
    await draftWriteRef.current
  }, [content, originalContent, writeDocumentDraft])

  useEffect(() => {
    if (!draftsLoaded || !draftHydratedRef.current || !tabId || isViewMode) return
    const flushPendingDraft = (): void => { void flushPendingDocumentDraft() }
    window.addEventListener('beforeunload', flushPendingDraft)
    return () => window.removeEventListener('beforeunload', flushPendingDraft)
  }, [draftsLoaded, tabId, isViewMode, flushPendingDocumentDraft])

  useEffect(() => {
    if (!draftsLoaded || !draftHydratedRef.current || !tabId || isViewMode) return
    return registerDraftFlushHandler(flushPendingDocumentDraft)
  }, [draftsLoaded, tabId, isViewMode, registerDraftFlushHandler, flushPendingDocumentDraft])

  useEffect(() => {
    if (!saved) return
    if (hasChanges) {
      setSaved(false)
      return
    }
    const timeout = setTimeout(() => setSaved(false), 1500)
    return () => clearTimeout(timeout)
  }, [hasChanges, saved])

  const performUpdateSave = async (contentToSave: string): Promise<boolean> => {
    const go = getGo()

    if (writeBlockedRef.current || !go?.UpdateDocument || !documentId) {
      return false
    }
    try {
      setSaving(true)
      await go.UpdateDocument(connectionId, database, collection, documentId, contentToSave)
      notify.success('Document saved')
      // Add the PREVIOUS saved version to history (what we're replacing)
      if (originalContent && originalContent !== baselineEntry?.content) {
        addToHistory(originalContent)
      }
      setHasSavedOnce(true)
      // The closing tab will be unmounted as soon as its draft is cleared.
      // Resetting Monaco's cursor here queues a word-highlight pass against a
      // disposed model. Only normalize the buffer when it will remain open.
      if (!closeResolverRef.current) {
        const editorContent = formatDocumentForEditor(JSON.parse(contentToSave) as unknown, autoFormat)
        setContent(editorContent)
        editorRef.current?.setValue(editorContent)
        setOriginalContent(editorContent)
        setLastKnownDbContent(editorContent)
        setSaved(true)
      }
      if (onSave) onSave()
      return true
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      notify.error(getErrorSummary(errorMsg))
      return false
    } finally {
      setSaving(false)
    }
  }

  // Insertion and reopening are separate operations. If only the read fails,
  // keep the submitted buffer visible and retry that read without a second write.
  const openInsertedDocument = async (id: string): Promise<void> => {
    const go = getGo()
    if (!go?.GetDocument || !onInsertComplete) return
    setLoadingDocument(true)
    try {
      const docJson = await go.GetDocument(connectionId, database, collection, id)
      // The user can close a clean insert tab while Retry open is pending.
      if (!workspace.current) return
      onInsertComplete(JSON.parse(docJson) as Record<string, unknown>, id)
    } catch (error) {
      if (!workspace.current) return
      setInsertedId(id)
      setOriginalContent(content)
      notify.error(`Document inserted, but reopening failed. ${getErrorSummary(error instanceof Error ? error.message : String(error))}`)
    } finally {
      setLoadingDocument(false)
    }
  }

  const performInsert = async (contentToInsert: string): Promise<boolean> => {
    const go = getGo()
    if (writeBlockedRef.current || busy || !go?.InsertDocument) {
      return false
    }
    setInserting(true)
    try {
      const newId = await go.InsertDocument(connectionId, database, collection, contentToInsert)
      notify.success(`Document inserted: ${newId}`)

      if (!closeResolverRef.current) await openInsertedDocument(newId)
      return true
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      notify.error(getErrorSummary(errorMsg))
      return false
    } finally {
      setInserting(false)
    }
  }

  const fetchLatestDbContent = async (): Promise<string | null> => {
    const go = getGo()
    if (!go?.GetDocument || !documentId) {
      return null
    }

    const jsonStr = await go.GetDocument(connectionId, database, collection, documentId)
    return formatDocumentForEditor(JSON.parse(jsonStr) as unknown, autoFormat)
  }

  const isNotFoundError = (err: unknown): boolean => {
    const errorMsg = err instanceof Error ? err.message : String(err)
    const normalized = errorMsg.toLowerCase()
    return normalized.includes('not found') || normalized.includes('no document')
  }

  const saveWithConflictCheck = async (contentToSave: string): Promise<boolean> => {
    if (writeBlocked || busy) return false
    if (lastKnownDbContent) {
      setSaving(true)
      try {
        const latestContent = await fetchLatestDbContent()
        if (latestContent && canonicalizeJsonDocument(latestContent) !== canonicalizeJsonDocument(lastKnownDbContent)) {
          setStaleConflict({ pendingContent: contentToSave, latestContent })
          return false
        }
      } catch (err) {
        if (isNotFoundError(err)) {
          setStaleConflict({ pendingContent: contentToSave, latestContent: '', deleted: true })
          return false
        }

        const errorMsg = err instanceof Error ? err.message : String(err)
        notify.error(getErrorSummary(errorMsg))
        return false
      } finally {
        setSaving(false)
      }
    }

    return performUpdateSave(contentToSave)
  }

  const clearDraft = async (): Promise<void> => {
    if (!tabId) return
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current)
      draftSaveTimerRef.current = null
    }
    await draftWriteRef.current
    await clearContentDraft(tabId)
  }

  const finishSave = async (succeeded: boolean): Promise<boolean> => {
    if (!succeeded) return false
    // The write has committed. Don't let the close prompt submit it again
    // while the desktop draft store is still clearing the old buffer.
    const closing = !!closeResolverRef.current
    if (closing) setSaving(true)
    try {
      await clearDraft()
    } catch (error) {
      notify.error(`Saved, but could not remove the local draft: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (closing) {
      setSaving(false)
      resolveClosePrompt(true)
    }
    return true
  }

  const handleSave = async (): Promise<boolean> => {
    if (writeBlocked || busy || !hasChanges) return false
    const currentContent = editorRef.current?.getValue() ?? content
    let parsedDoc: Record<string, unknown>

    try {
      const contentToSave = normalizeDocumentForBackend(currentContent)
      parsedDoc = JSON.parse(contentToSave) as Record<string, unknown>
      if (!isInsertMode && originalContent && getDocumentIdChange(originalContent, parsedDoc)) {
        setPendingIdChangeContent(currentContent)
        return false
      }

      return finishSave(await saveWithConflictCheck(contentToSave))
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      notify.error(`Invalid JSON: ${errorMsg}`)
      return false
    }
  }

  const handleInsert = async (): Promise<boolean> => {
    if (writeBlocked || busy) return false
    const currentContent = editorRef.current?.getValue() ?? content

    try {
      const contentToInsert = normalizeDocumentForBackend(currentContent)
      return finishSave(await performInsert(contentToInsert))
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      notify.error(`Invalid JSON: ${errorMsg}`)
      return false
    }
  }

  const requestClose = useCallback(async (): Promise<boolean> => {
    if (closeResolverRef.current || busy) return false
    if (!hasChanges) return true
    return new Promise((resolve) => {
      setShowHistoryDropdown(false)
      setPreviewHistoryIndex(null)
      setReviewing(false)
      closeResolverRef.current = resolve
      setShowClosePrompt(true)
    })
  }, [hasChanges, busy])

  useEffect(() => {
    if (!tabId || isViewMode) return
    return registerCloseHandler(tabId, requestClose)
  }, [tabId, isViewMode, registerCloseHandler, requestClose])

  const resolveClosePrompt = (mayClose: boolean): void => {
    setShowClosePrompt(false)
    closeResolverRef.current?.(mayClose)
    closeResolverRef.current = null
  }

  const discardAndClose = async (): Promise<void> => {
    setDiscarding(true)
    try {
      await clearDraft()
      resolveClosePrompt(true)
    } catch (error) {
      notify.error(`Could not discard the draft: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setDiscarding(false)
    }
  }

  const cancelIdChangeSave = (): void => {
    setPendingIdChangeContent(null)
  }

  const saveWithOriginalId = async (): Promise<void> => {
    if (!pendingIdChangeContent || busy || writeBlocked) return

    const restoredContent = restoreOriginalDocumentId(originalContent, pendingIdChangeContent)
    setPendingIdChangeContent(null)
    await finishSave(await saveWithConflictCheck(normalizeDocumentForBackend(restoredContent)))
  }

  const insertChangedIdAsNew = async (): Promise<void> => {
    if (!pendingIdChangeContent || busy || writeBlocked) return

    const contentToInsert = normalizeDocumentForBackend(pendingIdChangeContent)
    setPendingIdChangeContent(null)
    const inserted = await performInsert(contentToInsert)
    if (closeResolverRef.current) await finishSave(inserted)
  }

  const cancelStaleConflict = (): void => {
    setStaleConflict(null)
  }

  const reloadLatestFromConflict = (): void => {
    if (!staleConflict || staleConflict.deleted) return

    setContent(staleConflict.latestContent)
    setOriginalContent(staleConflict.latestContent)
    setLastKnownDbContent(staleConflict.latestContent)
    editorRef.current?.setValue(staleConflict.latestContent)
    setStaleConflict(null)
    if (closeResolverRef.current) resolveClosePrompt(false)
    notify.info('Latest document loaded')
  }

  const overwriteStaleConflict = async (): Promise<void> => {
    if (!staleConflict || staleConflict.deleted || writeBlocked || busy) {
      setStaleConflict(null)
      return
    }

    const contentToSave = staleConflict.pendingContent
    setStaleConflict(null)
    await finishSave(await performUpdateSave(contentToSave))
  }

  const handleFormat = (): void => {
    const currentContent = editorRef.current?.getValue() ?? content
    try {
      const parsed = parseDocumentText(currentContent)
      const formatted = formatDocumentForEditor(parsed)
      if (readOnly && !hasChanges) setOriginalContent(formatted)
      setContent(formatted)
      editorRef.current?.setValue(formatted)
    } catch {
      notify.error(`Cannot format: Invalid JSON`)
    }
  }

  const doRefresh = async (): Promise<void> => {
    const go = getGo()
    setRefreshing(true)
    try {
      if (go?.GetDocument && documentId) {
        const jsonStr = await go.GetDocument(connectionId, database, collection, documentId)
        const formatted = formatDocumentForEditor(JSON.parse(jsonStr) as unknown, autoFormat)
        setContent(formatted)
        setOriginalContent(formatted)
        setLastKnownDbContent(formatted)
        editorRef.current?.setValue(formatted)
        notify.success('Document refreshed')
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      notify.error(getErrorSummary(errorMsg))
    } finally {
      setRefreshing(false)
    }
  }

  const handleRefresh = (): void => {
    if (hasChanges) {
      setShowRefreshConfirm(true)
    } else {
      doRefresh()
    }
  }

  const handleCopy = async (): Promise<void> => {
    const currentContent = editorRef.current?.getValue() ?? content
    try {
      await navigator.clipboard.writeText(currentContent)
      notify.success('Copied to clipboard')
    } catch {
      notify.error('Failed to copy')
    }
  }

  const openFind = (): void => {
    // Trigger Monaco's built-in find widget
    editorRef.current?.getAction('actions.find')?.run()
  }

  // Monaco keeps each command for the editor's lifetime, including when a
  // view-only tab becomes editable. Check the latest mode and state on every run.
  const saveCommand = useRef<() => void>(() => {})
  saveCommand.current = () => {
    if (hasModal() || writeBlocked || busy) return
    if (isInsertMode) void handleInsert()
    else void handleSave()
  }
  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    const key = isInsertMode ? monaco.KeyCode.Enter : monaco.KeyCode.KeyS
    editor.addCommand(monaco.KeyMod.CtrlCmd | key, () => saveCommand.current())
  }

  const blockedByConnection = !isConnected || isConnecting
  const editorReady = isInsertMode || (!blockedByConnection && !documentNotFound && !loadingDocument &&
    (!!effectiveDocument || hasRecoveredDraft))
  const editorReadOnly = readOnly || isViewMode || busy || insertedId !== null
  const canEdit = !readOnly && !isViewMode && insertedId === null
  const preview = previewHistoryIndex === null ? null : allHistoryEntries[previewHistoryIndex]
  const previewTime = preview && !preview.isBaseline ? formatTimestamp(preview.timestamp) : null
  const namespace = `${database}.${collection}`
  const viewAction = isViewMode && tabId && !readOnly
  const savedIndicator = saved && !hasChanges
  const titleForWrite = readOnly ? 'Read-only mode' : blockedByConnection ? 'Connect to database first'
    : isInsertMode ? `Insert document (${modifier}+Enter)` : `Save (${modifier}+S)`

  return (
    <div ref={workspace} className="document-workspace">
      <header className="document-header">
        <div className="document-identity">
          <Layers size={16} />
          <span title={database}>{database}</span>
          <ChevronRight size={13} />
          <span title={collection}>{collection}</span>
          <h1 title={displayId} data-insert={isInsertMode && insertedId === null}>{displayId}</h1>
        </div>
        {readOnly ? (
          <span className="document-mode" data-readonly="true"><LockKeyhole size={14} />Read-only</span>
        ) : isViewMode ? (
          <span className="document-mode"><Eye size={15} />View only</span>
        ) : null}
        {hasChanges && (
          <span className="document-unsaved" aria-label="Unsaved changes" title="Unsaved changes">
            <span className="document-optional">Unsaved changes</span>
          </span>
        )}
        {viewAction && (
          <button className="btn btn-primary" onClick={() => convertViewOnlyToEditable(tabId)}
            title="Make editable" aria-label="Make editable" disabled={!editorReady}>
            <Pencil size={15} />Make editable
          </button>
        )}
        {insertedId !== null && (
          <>
            <span className="document-mode"><Check size={15} />Inserted</span>
            <button className="btn btn-secondary" disabled={blockedByConnection || loadingDocument}
              onClick={() => openInsertedDocument(insertedId)} title="Retry opening the inserted document">
              <RefreshCw size={15} className={loadingDocument ? 'animate-spin' : undefined} />Retry open
            </button>
          </>
        )}
        {canEdit && (
          <button className="btn btn-primary" title={titleForWrite}
            disabled={busy || writeBlocked || !editorReady || (!isInsertMode && !hasChanges)}
            onClick={isInsertMode ? handleInsert : handleSave}>
            {busy && !refreshing ? <LoaderCircle size={15} className="animate-spin" />
              : isInsertMode ? <Plus size={16} /> : <Check size={16} />}
            {isInsertMode ? (inserting ? 'Inserting...' : 'Insert') : saving ? 'Saving...' : savedIndicator ? 'Saved' : 'Save'}
            {!busy && !savedIndicator && !writeBlocked && (
              <kbd aria-hidden="true">{mac ? '⌘ ' : 'Ctrl '}{isInsertMode ? '↵' : 'S'}</kbd>
            )}
          </button>
        )}
      </header>

      <section className="document-panel" aria-label="Document editor">
        {editorReady ? (
          <>
            <div className="document-toolbar">
              <strong><Braces size={16} /><span>Extended JSON</span></strong>
              {isInsertMode && blockedByConnection && (
                <button className="btn btn-secondary" disabled={isConnecting} onClick={() => connect(connectionId)}>
                  <Unplug size={15} />{isConnecting ? 'Connecting...' : 'Connect'}
                </button>
              )}
              <button className="btn btn-ghost" onClick={openFind} title={`Find (${modifier}+F)`} aria-label="Find">
                <Search size={15} /><span className="document-optional">Find</span>
              </button>
              <button className="btn btn-ghost" onClick={handleCopy} title="Copy to clipboard" aria-label="Copy to clipboard">
                <Copy size={15} /><span className="document-optional">Copy</span>
              </button>
              <button className="btn btn-ghost" onClick={handleFormat} title="Format JSON" aria-label="Format JSON" disabled={busy || insertedId !== null}>
                <List size={16} /><span className="document-optional">Format</span>
              </button>
              {!isInsertMode && !isViewMode && (
                <>
                  <button className="btn btn-ghost" ref={historyButton} aria-label="Edit history" aria-expanded={showHistoryDropdown}
                    onClick={() => setShowHistoryDropdown(!showHistoryDropdown)}
                    disabled={busy || allHistoryEntries.length === 0}
                    title={allHistoryEntries.length ? `${allHistoryEntries.length} history entries` : 'No history yet'}>
                    <History size={15} /><span className="document-optional">History</span>
                    {!!allHistoryEntries.length && <span className="text-xs">{allHistoryEntries.length}</span>}
                  </button>
                  <button className="btn btn-ghost" onClick={handleRefresh} disabled={busy}
                    title="Reload from database" aria-label="Reload from database">
                    <RefreshCw size={15} className={refreshing ? 'animate-spin' : undefined} />
                    <span className="document-optional">Reload</span>
                  </button>
                  {hasChanges && lastKnownDbContent && (
                    <button className="btn btn-secondary ml-1" onClick={() => setReviewing(true)}
                      disabled={busy} title="Review changes">
                      <FileDiff size={15} />Review changes
                    </button>
                  )}
                </>
              )}
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <MonacoErrorBoundary value={content} readOnly={editorReadOnly} onChange={setContent}>
                <Editor
                  height="100%"
                  language={documentLanguage}
                  theme="mongopal-dark"
                  value={content}
                  onChange={value => { if (!editorReadOnly) setContent(value ?? '') }}
                  beforeMount={registerDocumentLanguage}
                  onMount={handleEditorDidMount}
                  options={{
                    ...editorOptions,
                    ariaLabel: isInsertMode ? 'New document' : isViewMode ? 'View document' : 'Edit document',
                    folding: true,
                    tabSize: 2,
                    detectIndentation: false,
                    insertSpaces: true,
                    formatOnPaste: autoFormat,
                    readOnly: editorReadOnly,
                    renderLineHighlight: editorReadOnly ? 'none' : 'line',
                  }}
                />
              </MonacoErrorBoundary>
            </div>
            <DocumentStatus content={content} insert={isInsertMode && insertedId === null} />
          </>
        ) : (
          <div className="document-message" role="status">
            {isConnecting || loadingDocument ? (
              <>
                <LoaderCircle size={24} className="animate-spin text-primary" />
                <span>{isConnecting ? 'Connecting to database...' : 'Loading document...'}</span>
              </>
            ) : !isConnected ? (
              <>
                <Unplug size={32} />
                <h2>Not connected to database</h2>
                <button className="btn btn-primary" onClick={() => connect(connectionId)}>Connect</button>
              </>
            ) : documentNotFound ? (
              <>
                <FileQuestion size={32} className="text-error" />
                <h2>Document not found</h2>
                <p>The document may have been deleted.</p>
                <button className="btn btn-secondary" onClick={loadDocument}><RefreshCw size={15} />Try again</button>
              </>
            ) : (
              <>
                <FileQuestion size={32} />
                <h2>{isRestoredTab ? 'Session restored' : 'Document not loaded'}</h2>
                <button className="btn btn-primary" onClick={loadDocument}><RefreshCw size={15} />Load Document</button>
              </>
            )}
          </div>
        )}
      </section>

      {showHistoryDropdown && (
        <QueryPopover label="Edit History" anchor={historyButton} onClose={() => setShowHistoryDropdown(false)} width={328} align="right">
          <div className="document-history-title">
            <History size={15} />Edit History
            <button className="icon-btn ml-auto" aria-label="Close history" onClick={() => setShowHistoryDropdown(false)}>
              <X size={15} />
            </button>
          </div>
          <div className="overflow-auto max-h-72">
            {allHistoryEntries.map((entry, idx) => {
              const ts = entry.isBaseline ? null : formatTimestamp(entry.timestamp)
              const versionLabel = entry.isBaseline ? 'Baseline' : getVersionLabel(idx, allHistoryEntries.length)
              return (
                <button key={idx} data-query-initial={idx === 0 || undefined} className="document-history-entry"
                  onClick={() => {
                    setPreviewHistoryIndex(idx)
                    setShowHistoryDropdown(false)
                  }}
                  onDoubleClick={() => revertToHistory(idx)}
                  title={ts ? ts.exact : 'Original document state'}>
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{versionLabel}</span>
                    {ts && <span className="text-xs text-text-muted">{ts.relative}</span>}
                    <ChevronRight size={14} className="ml-auto text-text-muted" />
                  </span>
                  <span className="block text-xs text-text-muted truncate mt-0.5">{computeDiffSummary(entry.content, content)}</span>
                </button>
              )
            })}
          </div>
        </QueryPopover>
      )}

      {previewHistoryIndex !== null && preview && (
        <DocumentComparison
          title="History Preview" context={displayId} preview
          original={sortJsonString(preview.content)}
          modified={sortJsonString(content)}
          originalLabel={preview.isBaseline ? 'Baseline' : getVersionLabel(previewHistoryIndex, allHistoryEntries.length)}
          originalDetail={previewTime?.exact}
          modifiedLabel={hasChanges ? 'Local changes' : 'Current version'}
          language={documentLanguage}
          onClose={() => setPreviewHistoryIndex(null)}
          action={
            <button className="btn btn-primary" onClick={() => revertToHistory(previewHistoryIndex)} disabled={readOnly || busy}>
              <RotateCcw size={15} />Restore this version
            </button>
          }
        />
      )}

      {reviewing && (
        <DocumentComparison
          title="Review changes" context={displayId} preview
          original={sortJsonString(lastKnownDbContent)}
          modified={sortJsonString(content)}
          originalLabel="Database version" originalDetail="Last loaded"
          modifiedLabel="Local changes"
          language={documentLanguage}
          onClose={() => setReviewing(false)}
          action={
            <button className="btn btn-primary" onClick={() => { setReviewing(false); void handleSave() }}
              disabled={writeBlocked || busy || !hasChanges}>
              <Check size={15} />Save
            </button>
          }
        />
      )}

      {createPortal(<>
        {/* Refresh confirmation dialog */}
        <ConfirmDialog
          open={showRefreshConfirm}
          title="Discard Changes?"
          message="You have unsaved changes. Refreshing will discard them."
          confirmLabel="Refresh"
          cancelLabel="Cancel"
          danger={true}
          onConfirm={() => {
            setShowRefreshConfirm(false)
            doRefresh()
          }}
          onCancel={() => setShowRefreshConfirm(false)}
        />

        {showClosePrompt && !pendingIdChangeContent && !staleConflict && (
          <DocumentCloseDialog
            connection={connection?.name || connectionId}
            namespace={namespace}
            documentId={displayId}
            isInsert={isInsertMode}
            busy={busy}
            discarding={discarding}
            writeBlocked={writeBlocked}
            onCancel={() => resolveClosePrompt(false)}
            onDiscard={discardAndClose}
            onSave={isInsertMode ? handleInsert : handleSave}
          />
        )}

        <ConfirmDialog
          open={pendingIdChangeContent !== null}
          title="Document _id Changed"
          message={
            <div className="space-y-3">
              <p>
                The document _id has changed. MongoDB cannot update an existing document to a different _id.
              </p>
              <p>
                Restore the original _id to save changes to this document, insert the edited content as a new document, or cancel.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={insertChangedIdAsNew}
                  disabled={writeBlocked || busy}
                >
                  {inserting ? 'Inserting...' : 'Insert as New Document'}
                </button>
              </div>
            </div>
          }
          confirmLabel={saving ? 'Saving...' : 'Restore Original _id and Save'}
          cancelLabel="Cancel"
          onConfirm={saveWithOriginalId}
          onCancel={cancelIdChangeSave}
        />

        <ConfirmDialog
          open={staleConflict !== null}
          title={staleConflict?.deleted ? 'Document Not Found' : 'Document Changed in Database'}
          message={
            staleConflict?.deleted ? (
              <p>
                This document no longer exists in the database. MongoPal will not recreate it from this editor tab automatically.
              </p>
            ) : (
              <div className="space-y-3">
                <p>
                  This document changed in the database after you opened it. Saving now would overwrite those newer changes.
                </p>
                <p>
                  Reload the latest database version, overwrite it with your editor content, or cancel and keep editing.
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={reloadLatestFromConflict}
                  >
                    Reload Latest from Database
                  </button>
                </div>
              </div>
            )
          }
          confirmLabel={staleConflict?.deleted ? 'Keep Editing' : saving ? 'Saving...' : 'Overwrite Anyway'}
          cancelLabel="Cancel"
          danger={!staleConflict?.deleted}
          onConfirm={overwriteStaleConflict}
          onCancel={cancelStaleConflict}
        />
      </>, window.document.body)}
    </div>
  )
}
