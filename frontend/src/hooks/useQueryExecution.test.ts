import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useQueryExecution } from './useQueryExecution'

const connectionState = vi.hoisted(() => ({ connected: false, readOnly: false }))

// Mock all context hooks that useQueryExecution depends on
vi.mock('../components/NotificationContext', () => ({
  useNotification: () => ({
    notify: {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    },
  }),
}))

vi.mock('../components/contexts/ConnectionContext', () => ({
  useConnection: () => ({
    getConnectionById: vi.fn(() => connectionState.readOnly ? { readOnly: true } : undefined),
    activeConnections: connectionState.connected ? ['conn-1'] : [],
    connectingIds: new Set(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    connections: [],
  }),
  SavedConnection: {},
}))

vi.mock('../components/contexts/StatusContext', () => ({
  useStatus: () => ({
    updateDocumentStatus: vi.fn(),
    clearStatus: vi.fn(),
    documentCount: null,
    queryTime: null,
  }),
}))

vi.mock('../components/contexts/DebugContext', () => ({
  useDebugLog: () => ({
    log: vi.fn(),
  }),
  DEBUG_CATEGORIES: { QUERY: 'query' },
}))

vi.mock('../components/contexts/SchemaContext', () => ({
  useSchema: () => ({
    getCachedSchema: vi.fn(() => null),
    getFieldNames: vi.fn(() => null),
    prefetchSchema: vi.fn(),
    mergeFieldNames: vi.fn(),
    fetchCollectionProfile: vi.fn().mockResolvedValue(null),
    getCollectionProfile: vi.fn(() => null),
    isSchemaLoading: vi.fn(() => false),
  }),
}))

vi.mock('../components/Settings', () => ({
  loadSettings: () => ({
    queryTimeout: 30,
    queryLimit: Number(localStorage.getItem('mock-query-limit')),
    ldhWarningThresholdKB: 100,
    ldhFieldCountThreshold: 50,
    ldhMaxVisibleColumns: 30,
    ldhMaxPagePayloadMB: 10,
    ldhResponseSizeWarningMB: 10,
  }),
  AppSettings: {},
}))

describe('useQueryExecution', () => {
  const defaultOptions = {
    connectionId: 'conn-1',
    database: 'testdb',
    collection: 'users',
    tabId: 'tab-1',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    connectionState.connected = false
    connectionState.readOnly = false
  })

  describe('initialization', () => {
    it('should initialize with default query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.query).toContain('users')
      expect(result.current.query).toContain('find')
    })

    it('uses the configured page size for new tabs without replacing an existing tab’s choice', () => {
      localStorage.setItem('mock-query-limit', '25')
      const active = renderHook(() => useQueryExecution(defaultOptions))
      expect(active.result.current.limit).toBe(25)
      localStorage.setItem('mock-query-limit', '200')
      active.rerender()
      expect(active.result.current.limit).toBe(25)
      const next = renderHook(() => useQueryExecution(defaultOptions))
      expect(next.result.current.limit).toBe(200)
    })

    it('ignores an invalid persisted page size', () => {
      localStorage.setItem('mock-query-limit', '-1')
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.limit).toBe(50)
    })

    it('should start with empty documents', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.documents).toEqual([])
    })

    it('should not be loading initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.loading).toBe(false)
    })

    it('should have no error initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.error).toBeNull()
    })

    it('should start on page 1', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.skip).toBe(0)
      expect(result.current.currentPage).toBe(1)
    })

    it('should default to 50 items per page', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.userLimit).toBe(50)
    })

    it('should start with no query time', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.queryTime).toBeNull()
    })

    it('should not be connected initially (mocked)', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isConnected).toBe(false)
    })

    it('should not be connecting initially (mocked)', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isConnecting).toBe(false)
    })
  })

  describe('restored tab', () => {
    it('should track restored state from prop', () => {
      const { result } = renderHook(() =>
        useQueryExecution({ ...defaultOptions, restored: true })
      )
      expect(result.current.isRestoredTab).toBe(true)
    })

    it('should default to not restored', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isRestoredTab).toBe(false)
    })

    it('hydrates query buffers without executing them', async () => {
      connectionState.connected = true
      const save = vi.fn().mockResolvedValue(undefined)
      const get = vi.fn(() => ({
        query: 'db.users.find({ status: "draft" })',
        sqlQuery: 'SELECT * FROM users WHERE status = \'draft\'',
        queryMode: 'sql' as const,
      }))
      const find = vi.fn()
      window.go = { main: { App: { FindDocuments: find } } } as unknown as typeof window.go

      const { result } = renderHook(() => useQueryExecution({
        ...defaultOptions,
        restored: true,
        drafts: { loaded: true, get, save },
      }))

      await waitFor(() => expect(result.current.queryMode).toBe('sql'))
      expect(result.current.query).toBe('db.users.find({ status: "draft" })')
      expect(result.current.sqlQuery).toBe("SELECT * FROM users WHERE status = 'draft'")
      expect(find).not.toHaveBeenCalled()
    })
  })

  describe('pagination', () => {
    it('should compute totalPages correctly', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      // total=0, limit=50 => Math.ceil(0/50) = 0
      expect(result.current.totalPages).toBe(0)
    })
  })

  describe('health warnings', () => {
    it('should have no health warnings initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.healthWarnings).toEqual([])
    })

    it('should have no large doc warning initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.hasLargeDocWarning).toBe(false)
    })
  })

  describe('auto-projection', () => {
    it('should have no auto-projection info initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.autoProjectionInfo).toBeNull()
    })
  })

  describe('response size warning', () => {
    it('should have no response size warning initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.responseSizeWarning).toBeNull()
    })
  })

  describe('explain', () => {
    it('should not be explaining initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.explaining).toBe(false)
    })

    it('should have no explain result initially', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.explainResult).toBeNull()
    })
  })

  describe('isWriteQuery', () => {
    it('should detect insertOne as write query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isWriteQuery('db.users.insertOne({ name: "test" })')).toBe(true)
    })

    it('should detect deleteMany as write query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isWriteQuery('db.users.deleteMany({})')).toBe(true)
    })

    it('should detect updateOne as write query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isWriteQuery('db.users.updateOne({}, { $set: {} })')).toBe(true)
    })

    it('should not detect find as write query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isWriteQuery('db.users.find({})')).toBe(false)
    })

    it('should not detect aggregate as write query', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.isWriteQuery('db.users.aggregate([])')).toBe(false)
    })
  })

  describe('query history', () => {
    it('should initialize with empty query history', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.queryHistory).toEqual([])
    })

    it('should load existing query history from localStorage', () => {
      const items = [
        { query: '{ status: "active" }', collection: 'testdb.users', timestamp: 1000 },
      ]
      localStorage.setItem('mongopal_query_history', JSON.stringify(items))
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      expect(result.current.queryHistory).toEqual(items)
    })
  })

  describe('return shape', () => {
    it('should return all expected properties', () => {
      const { result } = renderHook(() => useQueryExecution(defaultOptions))
      const value = result.current

      // Query state
      expect(value).toHaveProperty('query')
      expect(value).toHaveProperty('setQuery')
      expect(value).toHaveProperty('documents')
      expect(value).toHaveProperty('loading')
      expect(value).toHaveProperty('error')
      expect(value).toHaveProperty('queryTime')

      // Pagination
      expect(value).toHaveProperty('skip')
      expect(value).toHaveProperty('setSkip')
      expect(value).toHaveProperty('userLimit')
      expect(value).toHaveProperty('setUserLimit')
      expect(value).toHaveProperty('limit')
      expect(value).toHaveProperty('total')
      expect(value).toHaveProperty('currentPage')
      expect(value).toHaveProperty('totalPages')

      // Actions
      expect(value).toHaveProperty('executeQuery')
      expect(value).toHaveProperty('cancelQuery')

      // Connection
      expect(value).toHaveProperty('isConnected')
      expect(value).toHaveProperty('isConnecting')
      expect(value).toHaveProperty('readOnly')

      // Health
      expect(value).toHaveProperty('healthWarnings')
      expect(value).toHaveProperty('hasLargeDocWarning')

      // Schema access
      expect(value).toHaveProperty('getCachedSchema')
      expect(value).toHaveProperty('getFieldNames')
    })
  })
  describe('executed query snapshots', () => {
    const first = 'db.getCollection("users").find({"status":"active"}).sort({"name":1})'
    const edited = 'db.getCollection("users").find({"status":"pending"})'

    function setup() {
      connectionState.connected = true
      const find = vi.fn().mockResolvedValue({ documents: ['{"_id":1}'], total: 200 })
      const script = vi.fn().mockResolvedValue({ output: '[]', exitCode: 0 })
      window.go = { main: { App: { FindDocuments: find, ExecuteScriptWithDatabase: script } } } as unknown as typeof window.go
      const hook = renderHook(() => useQueryExecution({ ...defaultOptions, restored: true }))
      return { ...hook, find, script }
    }

    async function runFirst(result: ReturnType<typeof setup>['result']) {
      act(() => result.current.setQuery(first))
      await act(() => result.current.executeQuery())
      act(() => result.current.setIsRestoredTab(false))
    }

    it('pages the executed filter and sort without running edited text, then resets changed Run once', async () => {
      const { result, find } = setup()
      await runFirst(result)
      expect(result.current.hasUnrunChanges).toBe(false)
      act(() => result.current.setQuery(edited))
      expect(result.current.hasUnrunChanges).toBe(true)
      act(() => result.current.setSkip(50))
      await waitFor(() => expect(find).toHaveBeenCalledTimes(2))
      expect(find.mock.calls[1][3]).toBe('{"status":"active"}')
      expect(find.mock.calls[1][4]).toMatchObject({ skip: 50, sort: '{"name":1}' })
      expect(result.current.hasUnrunChanges).toBe(true)
      await act(() => result.current.executeQuery())
      expect(find).toHaveBeenCalledTimes(3)
      expect(find.mock.calls[2][3]).toBe('{"status":"pending"}')
      expect(find.mock.calls[2][4]).toMatchObject({ skip: 0 })
      expect(result.current.skip).toBe(0)
      expect(result.current.hasUnrunChanges).toBe(false)
    })

    it('shows all fields for the current results without overwriting or executing a new draft', async () => {
      const { result, find } = setup()
      window.go!.main!.App!.GetCollectionProfile = vi.fn().mockResolvedValue({
        fieldCount: 80, topFields: ['_id', 'status', 'name'], avgDocSizeBytes: 1200,
      })
      await runFirst(result)
      expect(find.mock.calls[0][4].projection).toBe('{"status":1,"name":1}')
      expect(result.current.autoProjectionInfo).toEqual({ fieldCount: 2, totalFields: 80 })
      act(() => result.current.setQuery(edited))
      act(() => result.current.handleShowAllFields())
      await waitFor(() => expect(result.current.autoProjectionInfo).toBeNull())
      expect(find).toHaveBeenCalledTimes(2)
      expect(find.mock.calls[1][3]).toBe('{"status":"active"}')
      expect(find.mock.calls[1][4]).toMatchObject({ projection: '', sort: '{"name":1}' })
      expect(result.current.query).toBe(edited)
      expect(result.current.hasUnrunChanges).toBe(true)
    })

    it('executes an explicit table action snapshot at page zero', async () => {
      const { result, find } = setup()
      const sorted = 'db.getCollection("users").find({"status":"pending"}).sort({"name":-1})'

      act(() => {
        result.current.setQuery(sorted)
        result.current.setSkip(50)
      })
      await act(() => result.current.executeQuery({ text: sorted, resetPage: true }))

      expect(find).toHaveBeenCalledTimes(1)
      expect(find.mock.calls[0][3]).toBe('{"status":"pending"}')
      expect(find.mock.calls[0][4]).toMatchObject({ skip: 0, sort: '{"name":-1}' })
      expect(result.current.skip).toBe(0)
    })

    it('executes the supplied SQL Show all snapshot at page zero', async () => {
      const { result, find } = setup()
      const showAll = 'SELECT * FROM users'

      act(() => {
        result.current.setQueryMode('sql')
        result.current.setSqlQuery(showAll)
        result.current.setSkip(50)
      })
      await act(() => result.current.executeQuery({ text: showAll, resetPage: true }))

      expect(find).toHaveBeenCalledTimes(1)
      expect(find.mock.calls[0][3]).toBe('{}')
      expect(find.mock.calls[0][4]).toMatchObject({ skip: 0 })
      expect(result.current.skip).toBe(0)
    })

    it('keeps executed SQL and Mongo modes distinct when paging', async () => {
      const { result, find } = setup()
      act(() => {
        result.current.setQueryMode('sql')
        result.current.setSqlQuery("SELECT * FROM users WHERE status = 'active' ORDER BY name DESC")
      })
      await act(() => result.current.executeQuery())
      act(() => result.current.setIsRestoredTab(false))
      act(() => {
        result.current.setQueryMode('mongo')
        result.current.setQuery(edited)
        result.current.setSkip(50)
      })
      await waitFor(() => expect(find).toHaveBeenCalledTimes(2))
      expect(JSON.parse(find.mock.calls[1][3])).toEqual({ status: 'active' })
      expect(JSON.parse(find.mock.calls[1][4].sort)).toEqual({ name: -1 })
      expect(find.mock.calls[1][4].skip).toBe(50)
      expect(result.current.hasUnrunChanges).toBe(true)
    })

    it('does not replay restored writes or execute an edited write when page size changes', async () => {
      const { result, find, script } = setup()
      act(() => result.current.setQuery('db.users.deleteMany({})'))
      expect(find).not.toHaveBeenCalled()
      expect(script).not.toHaveBeenCalled()
      await runFirst(result)
      act(() => {
        result.current.setQuery('db.users.deleteMany({})')
        result.current.setUserLimit(25)
      })
      await waitFor(() => expect(find).toHaveBeenCalledTimes(2))
      expect(find.mock.calls[1][3]).toBe('{"status":"active"}')
      expect(script).not.toHaveBeenCalled()
    })

    it('does not replay an executed script on pagination or page-size changes', async () => {
      const { result, script } = setup()
      act(() => result.current.setQuery('db.users.insertOne({name:"test"})'))
      await act(() => result.current.executeQuery())
      act(() => {
        result.current.setIsRestoredTab(false)
        result.current.setUserLimit(25)
        result.current.setSkip(50)
      })
      expect(script).toHaveBeenCalledTimes(1)
      expect(result.current.resultKind).toBe('script')
    })

    it('keeps the successful snapshot after a failed or cancelled new Run', async () => {
      const { result, find } = setup()
      await runFirst(result)
      act(() => result.current.setQuery(edited))
      find.mockRejectedValueOnce(new Error('Query failed'))
      await act(() => result.current.executeQuery())
      expect(result.current.hasUnrunChanges).toBe(true)
      let finish!: (value: unknown) => void
      find.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      let pending!: Promise<void>
      act(() => { pending = result.current.executeQuery() })
      act(() => result.current.cancelQuery())
      await act(async () => {
        finish({ documents: ['{"_id":2}'], total: 1 })
        await pending
      })
      expect(result.current.hasUnrunChanges).toBe(true)
      act(() => result.current.setSkip(50))
      await waitFor(() => expect(find).toHaveBeenCalledTimes(4))
      expect(find.mock.calls[3][3]).toBe('{"status":"active"}')
      expect(result.current.documents).toEqual([{ _id: 1 }])
    })

    it('retains read-only protection on explicit writes', async () => {
      connectionState.readOnly = true
      const { result, script } = setup()
      act(() => result.current.setQuery('db.users.deleteMany({})'))
      await act(() => result.current.executeQuery())
      expect(script).not.toHaveBeenCalled()
    })
  })

})
