import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  ReactNode,
} from 'react'
import Editor, { OnMount, BeforeMount } from '@monaco-editor/react'
import type { editor as MonacoEditor, editor } from 'monaco-editor'
import {
  BookmarkPlus, Check, ChevronRight, CircleAlert, Copy, Database, Download,
  History, Info, Play, SearchX, Sparkles, Square, TriangleAlert, Unplug, X,
} from 'lucide-react'
import TableView from './TableView'
import { documentActionId } from './queryCells'
import { QueryList } from './QueryPopover'
import QueryResultsToolbar, { type ViewMode } from './QueryResultsToolbar'
import QueryDeleteDialog from './QueryDeleteDialog'
import { MONO_FONTS, useTheme } from './contexts/ThemeContext'
import './QueryWorkspace.css'
import BulkActionBar from './BulkActionBar'
import ActionableError from './ActionableError'
import DocumentDiffView from './DocumentDiffView'
import ExplainPanel from './ExplainPanel'
import CollectionExportButton from './CollectionExportButton'
import MonacoErrorBoundary from './MonacoErrorBoundary'
import SavedQueriesDropdown, { getSavedQueryEditorState } from './SavedQueriesDropdown'
import type { SavedQuery } from '../types/wails.d'
import SaveQueryModal from './SaveQueryModal'
import { useNotification } from './NotificationContext'
import SavedQueriesManager from './SavedQueriesManager'
import ColumnVisibilityDropdown from './ColumnVisibilityDropdown'
import AIQueryPanel from './AIQueryPanel'
import { loadSettings, AppSettings } from './Settings'
import { useConnection } from './contexts/ConnectionContext'
import { useTab } from './contexts/TabContext'
// Debug context is used by extracted hooks (useQueryExecution)
import { loadHiddenColumns, saveHiddenColumns, MongoDocument } from '../utils/tableViewUtils'
import { buildFullQuery, parseFilterFromQuery, parseProjectionFromQuery, isSimpleFindQuery } from '../utils/queryParser'
import { validateQuery, toMonacoMarkers, QueryDiagnostic, MonacoInstance } from '../utils/queryValidator'
import { validateFilter, fieldWarningsToMonacoDiagnostics, FieldWarning, MonacoDiagnostic } from '../utils/fieldValidator'
import { createQueryCompletionProvider } from '../utils/queryCompletionProvider'
import { createSqlCompletionProvider } from '../utils/sqlConverter/sqlCompletionProvider'
import { convertSQL } from '../utils/sqlConverter'
import { useEditorLayout } from '../hooks/useEditorLayout'
import { hasModal } from '../hooks/useDialogFocus'
import { buildDefaultSql, useQueryExecution } from '../hooks/useQueryExecution'
import { useBulkActions } from '../hooks/useBulkActions'

// =============================================================================
// Type Definitions
// =============================================================================

/**
 * Props for CollectionView component
 */
export interface CollectionViewProps {
  /** Connection ID this view is associated with */
  connectionId: string
  /** Database name */
  database: string
  /** Collection name */
  collection: string
  /** Tab ID for this view */
  tabId: string
  /** Whether this tab was restored from session */
  restored?: boolean
  onImport?: () => void
}

interface MonacoLanguageInfo {
  id: string
}

const shortcut = navigator.platform.toUpperCase().includes('MAC') ? 'Cmd' : 'Ctrl'
const JSON_VIEW_LIMIT = 5 * 1024 * 1024

export default function CollectionView({
  connectionId,
  database,
  collection,
  tabId,
  restored,
  onImport,
}: CollectionViewProps): ReactNode {
  const { connect } = useConnection()
  const { notify } = useNotification()
  const { activeTab, openDocumentTab, openViewDocumentTab, openInsertTab, markTabActivated, draftsLoaded, getContentDraft, saveContentDraft, registerDraftFlushHandler } = useTab()

  // --- Extracted Hooks ---

  const queryExec = useQueryExecution({
    connectionId,
    database,
    collection,
    tabId,
    restored,
    drafts: {
      loaded: draftsLoaded,
      get: getContentDraft,
      save: saveContentDraft,
      registerFlush: registerDraftFlushHandler,
    },
  })

  const [showHistory, setShowHistory] = useState(false)
  const historyAnchor = useRef<HTMLButtonElement>(null)
  const { monoFontId } = useTheme()
  const fontFamily = MONO_FONTS.find(font => font.id === monoFontId)?.value ?? MONO_FONTS[0].value
  const [settings, setSettings] = useState(() => loadSettings())
  const [availableHeight, setAvailableHeight] = useState(window.innerHeight)
  useEffect(() => {
    const reload = () => setSettings(loadSettings())
    window.addEventListener('mongopal-settings-changed', reload)
    return () => window.removeEventListener('mongopal-settings-changed', reload)
  }, [])
  useEffect(() => {
    const resize = () => setAvailableHeight(window.innerHeight)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const { editorHeight, resizerProps } = useEditorLayout({
    storageKey: 'mongopal_editor_height',
    defaultHeight: 72,
    maxHeight: Math.max(60, Math.min(500, availableHeight - (queryExec.queryMode === 'sql' ? 466 : 380))),
  })

  // Active editor buffer for the current mode (F076).
  const activeQueryText = queryExec.queryMode === 'sql' ? queryExec.sqlQuery : queryExec.query

  const canMutateTableQuery = queryExec.queryMode === 'mongo' && isSimpleFindQuery(queryExec.query)
  const tableQueryUnavailableReason = canMutateTableQuery
    ? undefined
    : 'Table sort and filter are available for simple Mongo find queries only.'
  const runTableQuery = useCallback((nextQuery: string): void => {
    queryExec.setQuery(nextQuery)
    queryExec.setSkip(0)
    void queryExec.executeQuery({ text: nextQuery, resetPage: true })
  }, [queryExec])
  const handleTableSort = useCallback((field: string, direction: 1 | -1): void => {
    if (!canMutateTableQuery) return
    const filter = parseFilterFromQuery(queryExec.query)
    const projection = parseProjectionFromQuery(queryExec.query) || undefined
    runTableQuery(`${buildFullQuery(collection, filter, projection)}.sort(${JSON.stringify({ [field]: direction })})`)
  }, [canMutateTableQuery, collection, queryExec.query, runTableQuery])
  const handleTableFilter = useCallback((field: string, value: unknown): void => {
    if (!canMutateTableQuery) return
    try {
      const currentFilter = JSON.parse(parseFilterFromQuery(queryExec.query)) as Record<string, unknown>
      const projection = parseProjectionFromQuery(queryExec.query) || undefined
      runTableQuery(buildFullQuery(collection, JSON.stringify({ ...currentFilter, [field]: value }), projection))
    } catch {
      notify.warning('Filter by value is unavailable because the current find filter cannot be safely updated.')
    }
  }, [canMutateTableQuery, collection, notify, queryExec.query, runTableQuery])

  const bulkActions = useBulkActions({
    connectionId,
    database,
    collection,
    documents: queryExec.documents,
    onRefresh: queryExec.executeQuery,
    query: activeQueryText,
    skip: queryExec.skip,
    limit: queryExec.limit,
  })

  // --- Remaining local state ---

  const [errorCollapsed, setErrorCollapsed] = useState(false)
  useEffect(() => {
    setErrorCollapsed(false)
  }, [queryExec.error, queryExec.loading])

  const [viewMode, setViewMode] = useState<ViewMode>('table')
  const [viewDraftHydrated, setViewDraftHydrated] = useState<boolean>(false)

  useEffect(() => {
    if (!draftsLoaded || viewDraftHydrated) return
    const savedView = getContentDraft(tabId)?.viewMode
    if (savedView === 'table' || savedView === 'json' || savedView === 'explain') setViewMode(savedView)
    setViewDraftHydrated(true)
  }, [draftsLoaded, getContentDraft, tabId, viewDraftHydrated])

  useEffect(() => {
    if (!draftsLoaded || !viewDraftHydrated) return
    void Promise.resolve(saveContentDraft(tabId, { viewMode })).catch((error) => {
      notify.error(`Draft recovery is unavailable: ${error instanceof Error ? error.message : String(error)}`)
    })
  }, [draftsLoaded, tabId, viewMode, viewDraftHydrated, saveContentDraft, notify])

  const [aiAssistOpen, setAiAssistOpen] = useState<boolean>(false)
  const closeAiAssist = useCallback((): void => {
    setAiAssistOpen(false)
  }, [])

  const toggleAiAssist = useCallback((): void => {
    setAiAssistOpen((open) => !open)
  }, [])

  // Monaco editor refs
  const [editorReady, setEditorReady] = useState(false)
  const monacoRef = useRef<MonacoInstance | null>(null)
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null)
  const validationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fullMonacoRef = useRef<any>(null)
  const completionDisposableRef = useRef<{ dispose(): void } | null>(null)
  const sqlCompletionDisposableRef = useRef<{ dispose(): void } | null>(null)

  // Preview, clipboard and export must always refer to the current SQL buffer.
  // Monaco diagnostics are debounced separately below.
  const { query, sqlQuery, queryMode, getCachedSchema, getFieldNames } = queryExec
  const sqlConversion = useMemo(() => queryMode === 'sql'
    ? convertSQL(sqlQuery, { getSchema: () => getCachedSchema(connectionId, database, collection) })
    : null, [sqlQuery, queryMode, getCachedSchema, connectionId, database, collection])
  const [previewCopied, setPreviewCopied] = useState<boolean>(false)
  const [previewExpanded, setPreviewExpanded] = useState<boolean>(true)

  const handleCopyPreview = useCallback(async (): Promise<void> => {
    if (!sqlConversion?.ok) return
    try {
      await navigator.clipboard.writeText(sqlConversion.preview)
      setPreviewCopied(true)
      setTimeout(() => setPreviewCopied(false), 1500)
    } catch (err) {
      console.error('Failed to copy:', err)
    }
  }, [sqlConversion])

  // Saved queries state
  const [showSaveQueryModal, setShowSaveQueryModal] = useState<boolean>(false)
  const [showSavedQueriesManager, setShowSavedQueriesManager] = useState<boolean>(false)
  const [savedQueriesRefreshKey, setSavedQueriesRefreshKey] = useState<number>(0)

  const handleSavedQuerySelected = (savedQuery: SavedQuery): void => {
    if (savedQuery.connectionId !== connectionId || savedQuery.database !== database || savedQuery.collection !== collection) {
      notify.warning(`Open ${savedQuery.database}.${savedQuery.collection} on the saved connection to load this query.`)
      return
    }
    const saved = getSavedQueryEditorState(savedQuery)
    queryExec.setQueryMode(saved.mode)
    if (saved.mode === 'sql') queryExec.setSqlQuery(saved.text)
    else queryExec.setQuery(saved.text)
  }

  // Hidden columns state - persisted per collection
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(() =>
    loadHiddenColumns(connectionId, database, collection)
  )
  // Track all available columns (for showing in visibility dropdown even when hidden)
  const columnCapAppliedRef = useRef<string>('')

  // Update hidden columns when collection changes
  useEffect(() => {
    setHiddenColumns(loadHiddenColumns(connectionId, database, collection))
  }, [connectionId, database, collection])

  // Handle hidden columns change
  const handleHiddenColumnsChange = useCallback(
    (newHiddenColumns: Set<string>) => {
      setHiddenColumns(newHiddenColumns)
      saveHiddenColumns(connectionId, database, collection, newHiddenColumns)
    },
    [connectionId, database, collection]
  )

  // Toggle single column visibility (for dropdown)
  const handleToggleColumn = useCallback(
    (column: string) => {
      const newHidden = new Set(hiddenColumns)
      if (newHidden.has(column)) {
        newHidden.delete(column)
      } else {
        newHidden.add(column)
      }
      handleHiddenColumnsChange(newHidden)
    },
    [hiddenColumns, handleHiddenColumnsChange]
  )

  // Show all columns (for dropdown "Show All" button)
  const handleShowAllColumns = useCallback(() => {
    handleHiddenColumnsChange(new Set())
  }, [handleHiddenColumnsChange])

  // Hide all columns (for dropdown "Hide All" button, LDH-07)
  const handleHideAllColumns = useCallback(
    (columns: string[]) => {
      handleHiddenColumnsChange(new Set(columns))
    },
    [handleHiddenColumnsChange]
  )

  // Columns for the visibility dropdown
  const dropdownColumns = queryExec.allAvailableColumns

  // Auto-hide columns beyond the cap when new data arrives (LDH-02)
  useEffect(() => {
    if (queryExec.allAvailableColumns.length === 0) return
    const collKey = `${connectionId}/${database}/${collection}`
    if (columnCapAppliedRef.current === collKey) return
    columnCapAppliedRef.current = collKey

    const settings: AppSettings = loadSettings()
    const maxVisible = settings.ldhMaxVisibleColumns || 30
    const visibleCount = queryExec.allAvailableColumns.filter((col) => !hiddenColumns.has(col)).length
    if (visibleCount > maxVisible) {
      const newHidden = new Set(hiddenColumns)
      let shown = 0
      for (const col of queryExec.allAvailableColumns) {
        if (newHidden.has(col)) continue
        shown++
        if (shown > maxVisible) {
          newHidden.add(col)
        }
      }
      handleHiddenColumnsChange(newHidden)
    }
  }, [queryExec.allAvailableColumns, hiddenColumns, connectionId, database, collection, handleHiddenColumnsChange])

  // Reset column cap when collection changes
  useEffect(() => {
    columnCapAppliedRef.current = ''
  }, [connectionId, database, collection])

  // Memoize JSON stringified documents for JSON view with size guard (LDH-06)
  const documentsJson = useMemo(() => {
    if (viewMode !== 'json') return ''
    const json = JSON.stringify(queryExec.documents, null, 2)
    if (json.length > JSON_VIEW_LIMIT) {
      return json.slice(0, JSON_VIEW_LIMIT) + '\n\n// ... Truncated (showing first 5 MB of ' + (json.length / 1024 / 1024).toFixed(1) + ' MB). Use table view for full navigation.'
    }
    return json
  }, [queryExec.documents, viewMode])

  // Field validation warnings (mongo mode only — computed from query and schema)
  const fieldWarnings = useMemo<FieldWarning[]>(() => {
    if (queryMode !== 'mongo') return []
    if (!isSimpleFindQuery(query)) return []
    const schemaFields = getFieldNames(connectionId, database, collection)
    if (!schemaFields || schemaFields.size === 0) return []
    const filter = parseFilterFromQuery(query)
    return validateFilter(filter, schemaFields)
  }, [query, queryMode, connectionId, database, collection, getFieldNames])

  // Debounced query validation for Monaco editor. Forks by mode: mongo mode
  // runs the existing syntax/field validator under the 'queryValidator' marker
  // owner. SQL mode uses 'sqlValidator'. Clear the other owner's markers
  // after a mode switch.
  useEffect(() => {
    if (validationTimeoutRef.current) {
      clearTimeout(validationTimeoutRef.current)
    }

    if (!monacoRef.current || !editorRef.current) {
      return
    }

    validationTimeoutRef.current = setTimeout(() => {
      const model = editorRef.current?.getModel()
      if (!model || !monacoRef.current) return
      const monacoEditorApi = (monacoRef.current as unknown as { editor: typeof MonacoEditor }).editor

      if (sqlConversion) {
        monacoEditorApi.setModelMarkers(model, 'queryValidator', [])
        const result = sqlConversion
        if (!result.ok) {
          const pos = result.position ?? 0
          const posObj = model.getPositionAt(pos)
          monacoEditorApi.setModelMarkers(model, 'sqlValidator', [{
            severity: 8, // Error
            message: result.error,
            startLineNumber: posObj.lineNumber,
            startColumn: posObj.column,
            endLineNumber: posObj.lineNumber,
            endColumn: posObj.column + 1,
          }])
        } else {
          monacoEditorApi.setModelMarkers(model, 'sqlValidator', [])
        }
        return
      }

      monacoEditorApi.setModelMarkers(model, 'sqlValidator', [])
      const syntaxDiagnostics = validateQuery(query)
      const fieldDiagnostics = fieldWarningsToMonacoDiagnostics(query, fieldWarnings)
      const allDiagnostics: (QueryDiagnostic | MonacoDiagnostic)[] = [...syntaxDiagnostics, ...fieldDiagnostics]
      const markers = toMonacoMarkers(monacoRef.current, allDiagnostics as QueryDiagnostic[])
      monacoEditorApi.setModelMarkers(model, 'queryValidator', markers)
    }, 300)

    return () => {
      if (validationTimeoutRef.current) {
        clearTimeout(validationTimeoutRef.current)
      }
    }
  }, [query, sqlConversion, fieldWarnings, editorReady])

  // Monaco's registerCompletionItemProvider is global per language id: every
  // open tab keeps its CollectionView mounted (App.tsx toggles display:none
  // rather than unmounting), so every tab registers its own provider for the
  // shared 'mongoquery'/'mongosql' languages, and Monaco merges suggestions
  // from ALL of them for the actively-focused editor — producing one duplicate
  // entry per open tab. Guard each provider so it only answers for its own
  // editor's model (the model Monaco actually passes is always the focused
  // editor's, regardless of which tab's provider is being invoked).
  function guardOwnModel<P extends { provideCompletionItems: (model: never, position: never) => { suggestions: unknown[] } }>(
    provider: P,
    ownModel: () => unknown
  ): P {
    return {
      ...provider,
      provideCompletionItems: ((model: never, position: never) => {
        if (model !== ownModel()) return { suggestions: [] }
        return provider.provideCompletionItems(model, position)
      }) as P['provideCompletionItems'],
    }
  }

  // Register query completion provider (re-registers when collection changes)
  useEffect(() => {
    if (!fullMonacoRef.current) return
    completionDisposableRef.current?.dispose()
    const provider = createQueryCompletionProvider({
      getSchema: () => getCachedSchema(connectionId, database, collection),
      getFieldNames: () => getFieldNames(connectionId, database, collection),
    })
    completionDisposableRef.current = fullMonacoRef.current.languages.registerCompletionItemProvider(
      'mongoquery',
      guardOwnModel(provider, () => editorRef.current?.getModel() ?? undefined)
    )
    return () => { completionDisposableRef.current?.dispose() }
  }, [connectionId, database, collection, getCachedSchema, getFieldNames, editorReady])

  // Register SQL completion provider (re-registers when collection changes)
  useEffect(() => {
    if (!fullMonacoRef.current) return
    sqlCompletionDisposableRef.current?.dispose()
    const provider = createSqlCompletionProvider({
      getSchema: () => getCachedSchema(connectionId, database, collection),
      getFieldNames: () => getFieldNames(connectionId, database, collection),
      getCurrentCollection: () => collection,
    })
    sqlCompletionDisposableRef.current = fullMonacoRef.current.languages.registerCompletionItemProvider(
      'mongosql',
      guardOwnModel(provider, () => editorRef.current?.getModel() ?? undefined)
    )
    return () => { sqlCompletionDisposableRef.current?.dispose() }
  }, [connectionId, database, collection, getCachedSchema, getFieldNames, editorReady])

  // Helper to open insert tab
  const handleInsertDocument = useCallback((): void => {
    if (queryExec.readOnly || !queryExec.isConnected) return
    openInsertTab(connectionId, database, collection)
  }, [queryExec.readOnly, queryExec.isConnected, openInsertTab, connectionId, database, collection])

  // Every open tab stays mounted. Only the active collection owns these shortcuts.
  useEffect(() => {
    if (activeTab !== tabId) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || hasModal()) return
      if (event.key === 'n' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        handleInsertDocument()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTab, tabId, handleInsertDocument])

  const { getDocIdForApi, setSelectedIds } = bulkActions

  // Open document in a new tab
  const handleEdit = useCallback(
    (doc: MongoDocument): void => {
      const docId = getDocIdForApi(doc)
      if (docId) {
        openDocumentTab(connectionId, database, collection, doc, docId)
      }
    },
    [getDocIdForApi, openDocumentTab, connectionId, database, collection]
  )

  // Open document in view-only mode
  const handleView = useCallback(
    (doc: MongoDocument): void => {
      const docId = getDocIdForApi(doc)
      if (docId) {
        openViewDocumentTab(connectionId, database, collection, doc, docId)
      }
    },
    [getDocIdForApi, openViewDocumentTab, connectionId, database, collection]
  )

  // Monaco editor mount handlers
  const handleEditorBeforeMount: BeforeMount = useCallback((monaco) => {
    if (!monaco.languages.getLanguages().some((lang: MonacoLanguageInfo) => lang.id === 'mongoquery')) {
      monaco.languages.register({ id: 'mongoquery' })

      monaco.languages.setMonarchTokensProvider('mongoquery', {
        defaultToken: '',
        tokenPostfix: '.mongoquery',
        keywords: ['db', 'true', 'false', 'null', 'new', 'Date', 'ObjectId', 'ISODate', 'NumberInt', 'NumberLong', 'NumberDecimal', 'UUID', 'Timestamp'],
        operators: [
          '=',
          '>',
          '<',
          '!',
          '~',
          '?',
          ':',
          '==',
          '<=',
          '>=',
          '!=',
          '&&',
          '||',
          '+',
          '-',
          '*',
          '/',
          '&',
          '|',
          '^',
          '%',
        ],
        symbols: /[=><!~?&|+\-*^%]+/,
        escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
        tokenizer: {
          root: [
            [/\$[a-zA-Z_][a-zA-Z0-9_]*/, 'keyword.operator'],
            [
              /[a-zA-Z_][a-zA-Z0-9_]*/,
              {
                cases: {
                  '@keywords': 'keyword',
                  '@default': 'identifier',
                },
              },
            ],
            { include: '@whitespace' },
            [/[{}()[\]]/, '@brackets'],
            [/:/, 'delimiter'],
            [/[<>](?!@symbols)/, '@brackets'],
            // Regex literal: / not followed by / or * (those are comments)
            [/\/(?![/*])/, { token: 'regexp.slash', bracket: '@open', next: '@regexp' }],
            [
              /@symbols/,
              {
                cases: {
                  '@operators': 'operator',
                  '@default': '',
                },
              },
            ],
            [/\d*\.\d+([eE][-+]?\d+)?/, 'number.float'],
            [/0[xX][0-9a-fA-F]+/, 'number.hex'],
            [/\d+/, 'number'],
            [/[;,.]/, 'delimiter'],
            [/"([^"\\]|\\.)*$/, 'string.invalid'],
            [/"/, { token: 'string.quote', bracket: '@open', next: '@string_double' }],
            [/'([^'\\]|\\.)*$/, 'string.invalid'],
            [/'/, { token: 'string.quote', bracket: '@open', next: '@string_single' }],
          ],
          string_double: [
            [/[^\\"]+/, 'string'],
            [/@escapes/, 'string.escape'],
            [/\\./, 'string.escape.invalid'],
            [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
          ],
          string_single: [
            [/[^\\']+/, 'string'],
            [/@escapes/, 'string.escape'],
            [/\\./, 'string.escape.invalid'],
            [/'/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
          ],
          regexp: [
            [/[^/\\]+/, 'regexp'],
            [/\\./, 'regexp.escape'],
            [/\/[gimsuy]*/, { token: 'regexp.slash', bracket: '@close', next: '@pop' }],
          ],
          whitespace: [
            [/[ \t\r\n]+/, 'white'],
            [/\/\*/, 'comment', '@comment'],
            [/\/\/.*$/, 'comment'],
          ],
          comment: [
            [/[^/*]+/, 'comment'],
            [/\/\*/, 'comment', '@push'],
            ['\\*/', 'comment', '@pop'],
            [/[/*]/, 'comment'],
          ],
        },
      })
    }

    // SQL mode (F076): independent registration — Monaco's built-in 'sql' is
    // highlight-only and doesn't know ObjectId()/ISODate() pseudo-functions.
    if (!monaco.languages.getLanguages().some((lang: MonacoLanguageInfo) => lang.id === 'mongosql')) {
      monaco.languages.register({ id: 'mongosql' })

      monaco.languages.setMonarchTokensProvider('mongosql', {
        defaultToken: '',
        tokenPostfix: '.mongosql',
        ignoreCase: true,
        keywords: [
          'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN',
          'IS', 'NULL', 'ORDER', 'BY', 'ASC', 'DESC', 'LIMIT', 'GROUP', 'HAVING',
          'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'DISTINCT', 'AS',
        ],
        typeFunctions: ['ObjectId', 'ISODate'],
        operators: ['=', '!=', '<>', '<', '>', '<=', '>='],
        symbols: /[=><!]+/,
        tokenizer: {
          root: [
            [/[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\()/, {
              cases: { '@typeFunctions': 'keyword.function', '@keywords': 'keyword', '@default': 'identifier' },
            }],
            [/[a-zA-Z_][a-zA-Z0-9_]*/, {
              cases: {
                '@keywords': 'keyword',
                'true|false': 'keyword.constant',
                '@default': 'identifier',
              },
            }],
            { include: '@whitespace' },
            [/[()]/, '@brackets'],
            [/,/, 'delimiter'],
            [/\*/, 'keyword.operator'],
            [/@symbols/, {
              cases: { '@operators': 'operator', '@default': '' },
            }],
            [/\d*\.\d+/, 'number.float'],
            [/\d+/, 'number'],
            [/"([^"\\]|\\.)*$/, 'string.invalid'],
            [/"/, { token: 'string.quote', bracket: '@open', next: '@string_double' }],
            [/'([^'\\]|\\.)*$/, 'string.invalid'],
            [/'/, { token: 'string.quote', bracket: '@open', next: '@string_single' }],
          ],
          string_double: [
            [/[^\\"]+/, 'string'],
            [/""/, 'string'],
            [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
          ],
          string_single: [
            [/[^\\']+/, 'string'],
            [/''/, 'string'],
            [/'/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
          ],
          whitespace: [
            [/[ \t\r\n]+/, 'white'],
          ],
        },
      })
    }
  }, [])

  // Monaco stores the command once on mount. Read the latest editor buffer and
  // connection state for the keyboard shortcut just as the Run button does.
  const run = () => {
    if (activeTab !== tabId || !queryExec.isConnected || queryExec.loading || hasModal()) return
    if (viewMode === 'explain') setViewMode('table')
    if (queryExec.isRestoredTab) {
      markTabActivated(tabId)
      queryExec.setIsRestoredTab(false)
    } else {
      void queryExec.executeQuery()
    }
  }
  const runRef = useRef(run)
  runRef.current = run
  const handleEditorMount: OnMount = useCallback((editorInstance, monaco) => {
    editorRef.current = editorInstance
    monacoRef.current = monaco as unknown as MonacoInstance
    fullMonacoRef.current = monaco
    editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current())
    setEditorReady(true)
  }, [])

  const copy = async (text: string, description: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify.success(`${description} copied to clipboard`)
    } catch {
      notify.error(`Could not copy ${description.toLowerCase()}`)
    }
  }

  const selected = useMemo(() => queryExec.documents.filter(doc => {
    const id = documentActionId(doc)
    return id !== null && bulkActions.selectedIds.has(id)
  }), [queryExec.documents, bulkActions.selectedIds])

  // A refreshed page may no longer contain previously selected documents.
  useEffect(() => {
    if (queryExec.loading || bulkActions.bulkDeleting || bulkActions.showBulkDeleteModal) return
    const visibleIds = new Set(selected.map(getDocIdForApi).filter((id): id is string => id !== null))
    if (visibleIds.size !== bulkActions.selectedIds.size) setSelectedIds(visibleIds)
  }, [selected, queryExec.loading, bulkActions.bulkDeleting, bulkActions.showBulkDeleteModal,
    bulkActions.selectedIds, setSelectedIds, getDocIdForApi])

  const isSql = queryExec.queryMode === 'sql'
  const jsonTruncated = documentsJson.length > JSON_VIEW_LIMIT
  const canResetFilter = isSql
    ? queryExec.sqlQuery.trim() !== buildDefaultSql(collection)
    : isSimpleFindQuery(queryExec.query) && parseFilterFromQuery(queryExec.query) !== '{}'
  const resetFilter = (execute: boolean) => {
    const text = isSql ? buildDefaultSql(collection) : buildFullQuery(collection, '{}')
    if (isSql) queryExec.setSqlQuery(text)
    else queryExec.setQuery(text)
    queryExec.setSkip(0)
    if (execute) void queryExec.executeQuery({ text, resetPage: true })
  }
  const { responseSizeWarning } = queryExec
  const showSelection = viewMode === 'table' && selected.length > 0 && queryExec.isConnected && !queryExec.loading && !queryExec.error
  const editorOptions: editor.IStandaloneEditorConstructionOptions = {
    minimap: { enabled: false },
    lineNumbers: settings.showLineNumbers ? 'on' : 'off',
    lineNumbersMinChars: 3,
    lineDecorationsWidth: 13,
    scrollBeyondLastLine: false,
    wordWrap: settings.wordWrap ? 'on' : 'off',
    fontFamily,
    fontSize: 13,
    lineHeight: 20,
    padding: { top: 10, bottom: 8 },
    renderLineHighlight: 'none',
    automaticLayout: true,
    overviewRulerBorder: false,
    links: false,
  }

  return (
    <div className="query-workspace">
      <section className="query-main" aria-label="Query workspace">
        <div className="query-composer">
          <div className="query-toolbar">
            <div className="segmented" role="tablist" aria-label="Query language">
              {(['mongo', 'sql'] as const).map(mode => (
                <button key={mode} role="tab" aria-selected={queryExec.queryMode === mode} onClick={() => queryExec.setQueryMode(mode)}>
                  {mode === 'mongo' ? 'MongoDB' : 'SQL'}
                </button>
              ))}
            </div>
            <span className="query-toolbar-rule" />
            <button
              ref={historyAnchor}
              className="btn btn-ghost query-toolbar-btn"
              onClick={() => setShowHistory(!showHistory)}
              aria-label="Query history"
              aria-expanded={showHistory}
              title="Query history"
            >
              <History size={15} />
              <span className="query-library-label">History</span>
            </button>
            {showHistory && (
              <QueryList
                history anchor={historyAnchor}
                label="Query history" placeholder="Filter recent queries"
                empty="No query history"
                onClose={() => setShowHistory(false)}
                choices={queryExec.queryHistory.map(item => ({
                  title: item.query,
                  detail: [item.collection, item.timestamp && new Date(item.timestamp).toLocaleString()].filter(Boolean).join(' · '),
                  language: item.mode === 'sql' ? 'SQL' : 'MongoDB',
                  onSelect: () => {
                    queryExec.setQueryMode(item.mode ?? 'mongo')
                    if (item.mode === 'sql') queryExec.setSqlQuery(item.query)
                    else queryExec.setQuery(item.query)
                  },
                }))}
              />
            )}
            <SavedQueriesDropdown
              connectionId={connectionId}
              database={database}
              collection={collection}
              onSelectQuery={handleSavedQuerySelected}
              onManageQueries={() => setShowSavedQueriesManager(true)}
              refreshTrigger={savedQueriesRefreshKey}
            />
            <div className="query-toolbar-spacer" />
            {!queryExec.readOnly && onImport && (
              <button
                className="btn btn-ghost query-toolbar-btn"
                onClick={onImport}
                disabled={!queryExec.isConnected}
                aria-label="Import into this database"
                title={!queryExec.isConnected ? 'Connect to database first' : 'Import into this database'}
              >
                <Download size={15} />
                <span className="query-transfer-label">Import</span>
              </button>
            )}
            <CollectionExportButton
              connectionId={connectionId}
              connectionName={queryExec.connection?.name}
              database={database}
              collection={collection}
              currentFilter={isSql
                ? (sqlConversion?.ok && sqlConversion.kind === 'find' ? sqlConversion.filter : '{}')
                : parseFilterFromQuery(queryExec.query)}
              disabled={!queryExec.isConnected}
            />
            <span className="query-toolbar-rule" />
            {settings.aiEnabled && (
              <button
                className="btn btn-ghost query-toolbar-btn"
                onClick={toggleAiAssist}
                disabled={!queryExec.isConnected}
                aria-pressed={aiAssistOpen}
                aria-label="Ask AI to generate a query"
                title={!queryExec.isConnected ? 'Connect to database first' : 'Generate query with AI'}
              >
                <Sparkles size={16} className="text-primary" />
                <span className="query-assistant-label">Ask AI</span>
              </button>
            )}
            <button className="icon-btn query-toolbar-btn" onClick={() => copy(activeQueryText, 'Query')}
              aria-label="Copy query" title="Copy query">
              <Copy size={15} />
            </button>
            <button className="icon-btn query-toolbar-btn" onClick={() => setShowSaveQueryModal(true)}
              aria-label="Save current query" title="Save current query">
              <BookmarkPlus size={16} />
            </button>
            {queryExec.loading ? (
              <button className="btn btn-secondary query-run" onClick={queryExec.cancelQuery} title="Cancel query">
                <Square size={12} className="text-error" fill="currentColor" /> Cancel
              </button>
            ) : (
              <button className="btn btn-primary query-run" onClick={run} disabled={!queryExec.isConnected}
                aria-label="Run"
                title={!queryExec.isConnected ? 'Connect to database first' : `Run query (${shortcut}+Enter)`}>
                <Play size={13} fill="currentColor" />
                Run
                <kbd aria-hidden="true">{shortcut === 'Cmd' ? '⌘ ↵' : 'Ctrl ↵'}</kbd>
              </button>
            )}
          </div>
          <div className="query-editor">
            <Editor
              height={editorHeight}
              language={isSql ? 'mongosql' : 'mongoquery'}
              theme="mongopal-dark"
              value={activeQueryText}
              onChange={value => {
                if (isSql) queryExec.setSqlQuery(value || '')
                else queryExec.setQuery(value || '')
              }}
              options={{
                ...editorOptions,
                ariaLabel: isSql ? 'SQL query' : 'MongoDB query',
                folding: false,
                overviewRulerLanes: 1,
                hideCursorInOverviewRuler: true,
                fixedOverflowWidgets: true,
                hover: { enabled: true, delay: 300 },
                quickSuggestions: { other: true, comments: false, strings: true },
                suggestOnTriggerCharacters: true,
                codeLens: false,
                lightbulb: { enabled: 'off' as editor.ShowLightbulbIconMode },
                inlayHints: { enabled: 'off' },
                scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
              }}
              beforeMount={handleEditorBeforeMount}
              onMount={handleEditorMount}
            />
          </div>
          <div {...resizerProps} className="query-editor-grip" aria-label="Query editor height" title="Drag to resize editor" />
          {isSql && (
            <div className="query-sql-preview">
              <button className="flex items-center gap-1 shrink-0" onClick={() => setPreviewExpanded(!previewExpanded)}
                aria-expanded={previewExpanded} title={previewExpanded ? 'Collapse generated query' : 'Expand generated query'}>
                <ChevronRight size={13} className={previewExpanded ? 'rotate-90' : ''} />
                Generated MongoDB
              </button>
              {previewExpanded && (
                sqlConversion?.ok ? (
                  <>
                    <pre className="flex-1 min-w-0 select-text overflow-auto font-mono text-text">{sqlConversion.preview}</pre>
                    <button className="icon-btn" onClick={handleCopyPreview} title={previewCopied ? 'Copied!' : 'Copy generated query'}>
                      {previewCopied ? <Check size={15} /> : <Copy size={15} />}
                    </button>
                  </>
                ) : sqlConversion ? (
                  <div className="text-error min-w-0 break-words">{sqlConversion.error}</div>
                ) : <span>Enter SQL to preview the MongoDB query.</span>
              )}
            </div>
          )}
        </div>

        <div className="query-notices">
          {queryExec.hasUnrunChanges && !queryExec.loading && !queryExec.error && queryExec.isConnected && !queryExec.isRestoredTab && (
            <div className="query-notice text-warning" role="status" title="Run to update results with the edited query">
              <CircleAlert size={14} /> Changes not run
            </div>
          )}
          {isSql && previewExpanded && sqlConversion?.ok && sqlConversion.warnings.map((warning, i) => (
            <div className="query-notice text-warning" key={i}><TriangleAlert size={14} /> {warning}</div>
          ))}
          {queryExec.healthWarnings.length > 0 && (
            <div className="query-notice text-warning">
              <TriangleAlert size={15} />
              <div className="flex-1">
                <strong>Large Collection Warning</strong>
                {queryExec.healthWarnings.map((w, i) => <p key={i}>{w}</p>)}
              </div>
              <button className="icon-btn" onClick={() => queryExec.setHealthWarningDismissed(true)} title="Dismiss warning for this session"><X size={15} /></button>
            </div>
          )}
          {!isSql && queryExec.autoProjectionInfo && (
            <div className="query-notice text-info">
              <Info size={14} />
              <span>Showing {queryExec.autoProjectionInfo.fieldCount} of {queryExec.autoProjectionInfo.totalFields} fields (auto-projected). Edit the query to change.</span>
              <button className="underline shrink-0" onClick={queryExec.handleShowAllFields} disabled={queryExec.loading || !queryExec.isConnected}>Show All Fields</button>
            </div>
          )}
          {queryExec.isAdaptive && (
            <div className="query-notice text-info">
              <Info size={14} /> {queryExec.adaptiveInfo} Adjust in pagination controls.
            </div>
          )}
          {responseSizeWarning && (
            <div className="query-notice text-warning">
              <TriangleAlert size={15} />
              <div>
                <p>Estimated response of ~{responseSizeWarning.estimatedMB} MB for {queryExec.limit} documents. This may cause slowness.</p>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button className="btn btn-secondary" onClick={() => {
                    queryExec.responseSizeBypassRef.current = true
                    queryExec.setResponseSizeWarning(null)
                    void queryExec.executeQuery()
                  }}>Continue Anyway</button>
                  <button className="btn btn-primary" onClick={() => {
                    queryExec.setResponseSizeWarning(null)
                    queryExec.setUserLimit(responseSizeWarning.suggestedPageSize)
                    queryExec.setSkip(0)
                  }}>Reduce to {responseSizeWarning.suggestedPageSize} docs</button>
                  <button className="btn btn-ghost" onClick={() => queryExec.setResponseSizeWarning(null)}>Cancel</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {showSelection ? (
          <BulkActionBar
            selectedCount={bulkActions.selectedIds.size}
            active={activeTab === tabId}
            readOnly={queryExec.readOnly}
            onClear={() => setSelectedIds(new Set())}
            onDelete={() => !queryExec.readOnly && bulkActions.setShowBulkDeleteModal(true)}
            onCompare={selected.length === 2 ? () => {
              bulkActions.setCompareSourceDoc(selected[0])
              bulkActions.setDiffTargetDoc(selected[1])
              bulkActions.setShowDiffView(true)
            } : undefined}
            onExport={bulkActions.handleExport}
            isDeleting={bulkActions.bulkDeleting}
            isExporting={bulkActions.exporting}
          />
        ) : (
          <QueryResultsToolbar
            query={queryExec}
            mode={viewMode}
            setMode={setViewMode}
            insert={handleInsertDocument}
            shortcut={shortcut}
            copyJson={() => void copy(documentsJson, jsonTruncated ? 'JSON preview' : 'JSON')}
            jsonTruncated={jsonTruncated}
            columns={
              <ColumnVisibilityDropdown
                allColumns={dropdownColumns}
                hiddenColumns={hiddenColumns}
                onToggleColumn={handleToggleColumn}
                onShowAll={handleShowAllColumns}
                onHideAll={handleHideAllColumns}
              />
            }
          />
        )}

        <div className={`query-results ${viewMode === 'explain' ? 'query-plan' : ''}`}>
          {!queryExec.isConnected && !queryExec.isConnecting ? (
            <div className="query-empty">
              <Unplug size={24} />
              <h3>Not connected to database</h3>
              <button onClick={() => connect(connectionId)} className="btn btn-primary">Connect</button>
            </div>
          ) : queryExec.isConnecting || queryExec.loading ? (
            <div className="query-empty" role="status">
              <div className="spinner" />
              <span>{queryExec.isConnecting ? 'Connecting to database...' : 'Loading documents...'}</span>
            </div>
          ) : queryExec.isRestoredTab && !queryExec.documents.length && !queryExec.error ? (
            <div className="query-empty">
              <Database size={25} />
              <h3>Session restored</h3>
              <button onClick={run} className="btn btn-secondary"><Play size={15} /> Run Query</button>
            </div>
          ) : viewMode === 'explain' ? (
            <ExplainPanel result={queryExec.explainResult} explaining={queryExec.explaining} />
          ) : queryExec.error ? (
            <div className="query-empty">
              {errorCollapsed ? (
                <button className="btn btn-secondary" onClick={() => setErrorCollapsed(false)}>Show query error</button>
              ) : (
                <ActionableError error={queryExec.error} onDismiss={() => setErrorCollapsed(true)} queryResult />
              )}
            </div>
          ) : !queryExec.documents.length ? (
            <div className="query-empty">
              <SearchX size={26} />
              <h3>{queryExec.hasUnrunChanges ? 'Query changes have not been run' :
                activeQueryText === (isSql ? buildDefaultSql(collection) : buildFullQuery(collection, '{}')) ?
                  'This collection is empty' : 'No documents match this query'}</h3>
              {!queryExec.hasUnrunChanges && canResetFilter && (
                <div className="flex gap-2">
                  <button className="btn btn-secondary" onClick={() => resetFilter(false)}>Clear filter</button>
                  <button className="btn btn-primary" onClick={() => resetFilter(true)}>Show all</button>
                </div>
              )}
            </div>
          ) : viewMode === 'table' ? (
            <TableView
              documents={queryExec.documents}
              onView={handleView}
              onEdit={handleEdit}
              onDelete={bulkActions.handleDelete}
              selectedIds={bulkActions.selectedIds}
              onSelectionChange={setSelectedIds}
              onCompareSource={bulkActions.setCompareSourceDoc}
              onCompareTo={(doc: MongoDocument) => {
                bulkActions.setDiffTargetDoc(doc)
                bulkActions.setShowDiffView(true)
              }}
              compareSourceDoc={bulkActions.compareSourceDoc}
              readOnly={queryExec.readOnly}
              connectionId={connectionId}
              database={database}
              collection={collection}
              hiddenColumns={hiddenColumns}
              onHiddenColumnsChange={handleHiddenColumnsChange}
              allAvailableColumns={queryExec.allAvailableColumns}
              onSort={canMutateTableQuery ? handleTableSort : undefined}
              onFilterByValue={canMutateTableQuery ? handleTableFilter : undefined}
              queryActionsUnavailableReason={tableQueryUnavailableReason}
            />
          ) : (
            <MonacoErrorBoundary>
              <Editor
                height="100%"
                language="json"
                theme="mongopal-dark"
                value={documentsJson}
                options={{ ...editorOptions, readOnly: true, folding: true, tabSize: 2, ariaLabel: 'JSON results' }}
              />
            </MonacoErrorBoundary>
          )}
        </div>
      </section>
      {settings.aiEnabled && aiAssistOpen && queryExec.isConnected && (
        <aside className="query-assistant">
          <AIQueryPanel
            key={`${connectionId}:${database}:${collection}:${queryExec.queryMode}`}
            connectionId={connectionId}
            database={database}
            collection={collection}
            queryMode={queryExec.queryMode}
            model={settings.aiModel}
            onUseQuery={isSql ? queryExec.setSqlQuery : queryExec.setQuery}
            onClose={closeAiAssist}
          />
        </aside>
      )}

      {!queryExec.readOnly && queryExec.isConnected && (
        <QueryDeleteDialog
          connectionId={connectionId}
          connection={queryExec.connection?.name || connectionId}
          database={database}
          collection={collection}
          selected={selected}
          actions={bulkActions}
        />
      )}

      {/* Document Diff View */}
      {bulkActions.showDiffView && bulkActions.compareSourceDoc && bulkActions.diffTargetDoc && (
        <DocumentDiffView
          sourceDocument={bulkActions.compareSourceDoc}
          targetDocument={bulkActions.diffTargetDoc}
          onClose={() => {
            bulkActions.setShowDiffView(false)
            bulkActions.setDiffTargetDoc(null)
          }}
          onSwap={() => {
            const temp = bulkActions.compareSourceDoc
            bulkActions.setCompareSourceDoc(bulkActions.diffTargetDoc)
            bulkActions.setDiffTargetDoc(temp)
          }}
        />
      )}

      {/* Save Query Modal */}
      <SaveQueryModal
        isOpen={showSaveQueryModal}
        onClose={() => setShowSaveQueryModal(false)}
        connectionId={connectionId}
        database={database}
        collection={collection}
        query={activeQueryText}
        queryMode={queryExec.queryMode}
        onSaved={() => setSavedQueriesRefreshKey((k) => k + 1)}
      />

      {/* Saved Queries Manager Modal */}
      <SavedQueriesManager
        isOpen={showSavedQueriesManager}
        onClose={() => setShowSavedQueriesManager(false)}
        connectionId={connectionId}
        database={database}
        collection={collection}
        onQuerySelected={handleSavedQuerySelected}
        onQueriesChanged={() => setSavedQueriesRefreshKey((k) => k + 1)}
      />
    </div>
  )
}
