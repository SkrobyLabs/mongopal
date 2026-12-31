import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import DocumentEditView, { computeDiffSummary } from './DocumentEditView'
import { NotificationProvider } from './NotificationContext'
import { ConnectionProvider } from './contexts/ConnectionContext'
import { DebugProvider } from './contexts/DebugContext'
import { TabProvider } from './contexts/TabContext'

const tabMocks = vi.hoisted(() => ({
  closeHandler: null as null | (() => Promise<boolean>),
  clearContentDraft: vi.fn(() => Promise.resolve()),
  saveContentDraft: vi.fn(() => Promise.resolve()),
  registerCloseHandler: vi.fn(),
  registerDraftFlushHandler: vi.fn(),
  getContentDraft: vi.fn(),
}))

// =============================================================================
// Type Definitions for Mocks
// =============================================================================

interface MockEditor {
  getValue: () => string
  setValue: (v: string) => void
  getAction: () => { run: ReturnType<typeof vi.fn> }
  addCommand: ReturnType<typeof vi.fn>
  updateOptions: ReturnType<typeof vi.fn>
}

interface MockMonaco {
  editor: {
    defineTheme: ReturnType<typeof vi.fn>
    setTheme: ReturnType<typeof vi.fn>
  }
  KeyMod: { CtrlCmd: number }
  KeyCode: { KeyS: number; Enter: number }
}

interface MockGoApp {
  GetDocument: ReturnType<typeof vi.fn>
  UpdateDocument: ReturnType<typeof vi.fn>
  InsertDocument: ReturnType<typeof vi.fn>
}

interface MockEditorProps {
  value: string
  options: { readOnly?: boolean; wordWrap?: string; lineNumbers?: string; fontFamily?: string }
  onChange?: (value: string) => void
  onMount?: (editor: MockEditor, monaco: MockMonaco) => void
}

// =============================================================================
// Mocks
// =============================================================================

vi.mock('../monacoConfig', () => ({ regenerateMonacoThemes: vi.fn() }))
vi.mock('./contexts/ThemeContext', async () => {
  const actual = await vi.importActual<typeof import('./contexts/ThemeContext')>('./contexts/ThemeContext')
  return { ...actual, useTheme: () => ({ monoFontId: 'menlo' }) }
})

const connection = {
  activeConnections: ['test-conn'],
  connectingIds: new Set<string>(),
  connect: vi.fn(),
  getConnectionById: vi.fn(() => ({ id: 'test-conn', name: 'Test connection', readOnly: false })),
}

// A Monaco command is added only once, even when text or permissions change.
let mockEditorValue = ''
let mockEditorOptions: MockEditorProps['options']
const commands = new Map<number, () => void>()
const runFind = vi.fn()
vi.mock('@monaco-editor/react', async () => {
  const { useEffect, useRef } = await import('react')
  return {
    default: function MockEditor({ value, onChange, onMount, options }: MockEditorProps) {
      mockEditorValue = value
      mockEditorOptions = options
      const mount = useRef(onMount)
      useEffect(() => {
        mount.current?.({
          getValue: () => mockEditorValue,
          setValue: (v: string) => { mockEditorValue = v },
          getAction: () => ({ run: runFind }),
          addCommand: vi.fn((binding, callback) => commands.set(binding, callback)),
          updateOptions: vi.fn(),
        }, {
          editor: { defineTheme: vi.fn(), setTheme: vi.fn() },
          KeyMod: { CtrlCmd: 4 },
          KeyCode: { KeyS: 1, Enter: 2 },
        })
      }, [])
      return (
        <textarea
          data-testid="mock-editor"
          value={value}
          readOnly={options.readOnly}
          onChange={(e) => {
            mockEditorValue = e.target.value
            onChange?.(e.target.value)
          }}
        />
      )
    },
  }
})

vi.mock('./MonacoDiffEditor', () => ({
  default: ({ original, modified }: { original: string; modified: string }) => (
    <div data-testid="mock-diff-editor">
      <div data-testid="diff-original">{original}</div>
      <div data-testid="diff-modified">{modified}</div>
    </div>
  ),
}))

// Mock window.go
const mockGo: MockGoApp = {
  GetDocument: vi.fn(),
  UpdateDocument: vi.fn(),
  InsertDocument: vi.fn(),
}
const mockConvertViewOnlyToEditable = vi.fn()

beforeEach(() => {
  // Use type assertion to bypass the stricter GoAppBindings type from ConnectionContext
  (window as unknown as { go?: { main?: { App?: MockGoApp } } }).go = { main: { App: mockGo } }
  mockGo.GetDocument.mockResolvedValue(JSON.stringify({ _id: 'doc123', name: 'Test User', age: 25 }))
  mockGo.UpdateDocument.mockResolvedValue(undefined)
  mockGo.InsertDocument.mockResolvedValue('new-doc-id')
  connection.activeConnections = ['test-conn']
  connection.connectingIds.clear()
  connection.getConnectionById.mockReturnValue({ id: 'test-conn', name: 'Test connection', readOnly: false })
  commands.clear()
  localStorage.clear()
  sessionStorage.clear()
  mockEditorValue = '' // Reset mock editor value
  vi.useFakeTimers()
})

afterEach(() => {
  delete (window as { go?: unknown }).go
  vi.useRealTimers()
  vi.clearAllMocks()
})

// =============================================================================
// Test Utilities
// =============================================================================

interface AllProvidersProps {
  children: ReactNode
}

// Wrapper with all providers
function AllProviders({ children }: AllProvidersProps): ReactNode {
  return (
    <DebugProvider>
      <NotificationProvider>
        <ConnectionProvider>
          <TabProvider>
            {children}
          </TabProvider>
        </ConnectionProvider>
      </NotificationProvider>
    </DebugProvider>
  )
}

// Mock connection context with custom state
vi.mock('./contexts/ConnectionContext', async () => {
  const actual = await vi.importActual('./contexts/ConnectionContext')
  return {
    ...actual,
    useConnection: () => connection,
  }
})

// Mock tab context
vi.mock('./contexts/TabContext', async () => {
  const actual = await vi.importActual('./contexts/TabContext')
  return {
    ...actual,
    useTab: () => ({
      tabs: [{ id: 'test-tab', restored: false }],
      setTabDirty: vi.fn(),
      markTabActivated: vi.fn(),
      updateTabDocument: vi.fn(),
      draftsLoaded: true,
      getContentDraft: tabMocks.getContentDraft,
      saveContentDraft: tabMocks.saveContentDraft,
      clearContentDraft: tabMocks.clearContentDraft,
      registerCloseHandler: tabMocks.registerCloseHandler,
      registerDraftFlushHandler: tabMocks.registerDraftFlushHandler,
      convertViewOnlyToEditable: mockConvertViewOnlyToEditable,
    }),
  }
})

// =============================================================================
// Test Suites
// =============================================================================

describe('DocumentEditView', () => {
  const defaultProps = {
    connectionId: 'test-conn',
    database: 'testdb',
    collection: 'users',
    document: { _id: 'doc123', name: 'Test User', age: 25 },
    documentId: 'doc123',
    tabId: 'test-tab',
  }

  beforeEach(() => {
    tabMocks.closeHandler = null
    tabMocks.clearContentDraft.mockClear()
    tabMocks.saveContentDraft.mockClear()
    tabMocks.getContentDraft.mockReset()
    tabMocks.registerCloseHandler.mockImplementation((_tabId, handler) => {
      tabMocks.closeHandler = handler as () => Promise<boolean>
      return vi.fn()
    })
    tabMocks.registerDraftFlushHandler.mockImplementation(() => vi.fn())
  })

  describe('rendering', () => {
    it('renders the editor with document content', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByTestId('mock-editor')).toBeInTheDocument()
    })

    it('renders Extended JSON number wrappers in shell style', () => {
      render(
        <AllProviders>
          <DocumentEditView
            {...defaultProps}
            document={{ _id: 'doc123', ClusterSize: { $numberInt: '3' } }}
          />
        </AllProviders>
      )

      expect(screen.getByTestId('mock-editor')).toHaveValue(
        '{\n  "_id": "doc123",\n  "ClusterSize": NumberInt(3)\n}'
      )
    })

    it('displays database, collection, and document ID in header', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByText('testdb')).toBeInTheDocument()
      expect(screen.getByText('users')).toBeInTheDocument()
      expect(screen.getByText('doc123')).toBeInTheDocument()
    })

    it('shows New Document label in insert mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} document={null} mode="insert" />
        </AllProviders>
      )

      expect(screen.getByText('New Document')).toBeInTheDocument()
    })
  })

  describe('toolbar buttons', () => {
    it.each(['edit', 'view'] as const)('opens compact Extended JSON with auto-format off in %s mode', mode => {
      localStorage.setItem('mongopal-settings', JSON.stringify({ autoFormat: false }))
      const doc = { _id: 'doc123', age: { $numberInt: '4' } }
      render(<AllProviders><DocumentEditView {...defaultProps} document={doc} mode={mode} /></AllProviders>)
      expect(screen.getByTestId('mock-editor')).toHaveValue(JSON.stringify(doc))
      expect(mockEditorOptions.fontFamily).toContain('Menlo')
      fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }))
      expect(screen.getByTestId('mock-editor')).toHaveValue('{\n  "_id": "doc123",\n  "age": NumberInt(4)\n}')
      if (mode === 'view') expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    })

    it('updates display options without replacing a live buffer or changing the save target', () => {
      render(<AllProviders><DocumentEditView {...defaultProps} /></AllProviders>)
      const draft = '{"_id":"doc123","notes":"unformatted"}'
      fireEvent.change(screen.getByTestId('mock-editor'), { target: { value: draft } })
      localStorage.setItem('mongopal-settings', JSON.stringify({ wordWrap: false, showLineNumbers: false, autoFormat: false }))
      fireEvent(window, new Event('mongopal-settings-changed'))

      expect(mockEditorOptions).toMatchObject({ wordWrap: 'off', lineNumbers: 'off' })
      expect(screen.getByTestId('mock-editor')).toHaveValue(draft)
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('shows an out-of-range BSON date without changing its value', () => {
      const stamp = { $date: { $numberLong: '9223372036854775807' } }
      const doc = { ...defaultProps.document, stamp }
      render(<AllProviders><DocumentEditView {...defaultProps} document={doc} /></AllProviders>)
      expect(screen.getByTestId('mock-editor')).toHaveValue(JSON.stringify(doc, null, 2))
    })

    it('renders Find button', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      fireEvent.click(screen.getByTitle(/Find \((Cmd|Ctrl)\+F\)/))
      expect(runFind).toHaveBeenCalledOnce()
    })

    it('renders Copy button', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByTitle('Copy to clipboard')).toBeInTheDocument()
    })

    it('renders Format button', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByTitle('Format JSON')).toBeInTheDocument()
    })

    it('renders History button with count', async () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      // Wait for baseline to be set
      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // History button should exist (may have 0 or 1 entries for baseline)
      const historyButton = screen.getByTitle(/history/i)
      expect(historyButton).toBeInTheDocument()
    })

    it('renders Refresh button in edit mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByTitle('Reload from database')).toBeInTheDocument()
    })

    it('does not render Refresh button in insert mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} document={null} mode="insert" />
        </AllProviders>
      )

      expect(screen.queryByTitle('Reload from database')).not.toBeInTheDocument()
    })
  })

  describe('save functionality', () => {
    const renderEditor = (props = {}) => {
      return render(
        <AllProviders>
          <DocumentEditView {...defaultProps} {...props} />
        </AllProviders>
      )
    }

    const changeEditor = async (value: string): Promise<void> => {
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value } })
      })
    }

    const clickSave = async (): Promise<void> => {
      const saveButton = screen.getByRole('button', { name: /save/i })
      expect(saveButton).not.toBeDisabled()
      await act(async () => {
        fireEvent.click(saveButton)
        await Promise.resolve()
        vi.advanceTimersByTime(2000)
      })
    }

    it('shows Save button in edit mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.getByText('Save')).toBeInTheDocument()
    })

    it('shows Insert button in insert mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} document={null} mode="insert" />
        </AllProviders>
      )

      expect(screen.getByText('Insert')).toBeInTheDocument()
    })

    it('disables Save button when there are no changes', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      const saveButton = screen.getByText('Save').closest('button')
      expect(saveButton).toBeDisabled()
    })

    it('shows Read-only label when readOnly is true', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} readOnly={true} />
        </AllProviders>
      )

      expect(screen.getByText('Read-only')).toBeInTheDocument()
    })

    it('shows syntax and generated ID feedback for the current draft', async () => {
      renderEditor({ mode: 'insert', document: null, documentId: null })
      expect(screen.getByText('MongoDB will assign _id')).toBeInTheDocument()
      await changeEditor('{_id: 0, count: NumberLong("9223372036854775807")}')
      expect(screen.getByText('Valid syntax')).toBeInTheDocument()
      expect(screen.queryByText('MongoDB will assign _id')).not.toBeInTheDocument()
      await changeEditor('[{"name":"not a document"}]')
      expect(screen.getByText(/Invalid JSON.*Expected a document object/)).toBeInTheDocument()
      await act(async () => { commands.get(6)!() })
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('opens a comparison before saving and keeps the draft unchanged on Escape', async () => {
      renderEditor()
      const draft = '{"_id":"doc123","name":"Draft"}'
      await changeEditor(draft)
      fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
      const dialog = screen.getByRole('dialog', { name: 'Review changes' })
      expect(within(dialog).getByText('Database version')).toBeInTheDocument()
      expect(within(dialog).getByText('Local changes')).toBeInTheDocument()
      expect(within(dialog).getByTestId('diff-original')).toHaveTextContent('Test User')
      expect(within(dialog).getByTestId('diff-modified')).toHaveTextContent('Draft')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveValue(draft)
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('uses the same conflict check when applying a reviewed change', async () => {
      mockGo.GetDocument.mockResolvedValueOnce('{"_id":"doc123","name":"Newer"}')
      renderEditor()
      await changeEditor('{"_id":"doc123","name":"Draft"}')
      fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
      await act(async () => {
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
      })
      expect(screen.getByRole('alertdialog', { name: 'Document Changed in Database' })).toBeInTheDocument()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('honors saved read-only access even without a readOnly prop or an enabled toolbar', async () => {
      connection.getConnectionById.mockReturnValue({ id: 'test-conn', name: 'Accounts', readOnly: true })
      renderEditor({ mode: 'insert', document: null, documentId: null })
      expect(screen.getByText('Read-only')).toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveAttribute('readonly')
      await act(async () => { commands.get(6)!() })
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('checks _id with the current buffer on the keyboard shortcut, including after making a view editable', async () => {
      const { rerender } = render(<AllProviders><DocumentEditView {...defaultProps} mode="view" /></AllProviders>)
      const shortcut = commands.get(5)!
      await act(async () => { shortcut() })
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
      rerender(<AllProviders><DocumentEditView {...defaultProps} mode="edit" /></AllProviders>)
      await changeEditor('{"_id":"new-id","name":"Local"}')
      await act(async () => { shortcut() })
      expect(screen.getByText('Document _id Changed')).toBeInTheDocument()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('locks editing across a pending conflict check and refuses a write if access changes', async () => {
      let finishCheck!: (text: string) => void
      mockGo.GetDocument.mockImplementationOnce(() => new Promise<string>(resolve => { finishCheck = resolve }))
      const { rerender } = render(<AllProviders><DocumentEditView {...defaultProps} /></AllProviders>)
      await changeEditor('{"_id":"doc123","name":"Changed"}')
      await act(async () => { commands.get(5)!() })
      expect(screen.getByTestId('mock-editor')).toHaveAttribute('readonly')
      await act(async () => { commands.get(5)!() })
      expect(mockGo.GetDocument).toHaveBeenCalledTimes(1)

      rerender(<AllProviders><DocumentEditView {...defaultProps} readOnly /></AllProviders>)
      await act(async () => { finishCheck(JSON.stringify(defaultProps.document)) })
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    })

    it('protects a recovered draft on a read-only connection from dirty-close saves', async () => {
      tabMocks.getContentDraft.mockReturnValue({ content: '{"_id":"doc123","name":"Draft"}', baseline: '{"_id":"doc123"}' })
      renderEditor({ readOnly: true })
      let pending!: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      const dialog = screen.getByRole('alertdialog')
      expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveAttribute('data-dialog-initial')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(await pending).toBe(false)
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('finishes the original close request after a changed _id is restored and saved', async () => {
      renderEditor()
      await changeEditor('{"_id":"other","name":"Changed"}')
      let pending!: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Save' })) })
      expect(screen.getByRole('alertdialog', { name: 'Document _id Changed' })).toBeInTheDocument()
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restore Original _id and Save' })) })
      expect(await pending).toBe(true)
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(mockGo.UpdateDocument).toHaveBeenCalledTimes(1)
    })

    it('keeps insert-on-close locked through draft cleanup without opening a replacement tab', async () => {
      let finishCleanup!: () => void
      tabMocks.clearContentDraft.mockImplementationOnce(() => new Promise<void>(resolve => { finishCleanup = resolve }))
      const onInsertComplete = vi.fn()
      renderEditor({ document: null, documentId: null, mode: 'insert', onInsertComplete })
      await changeEditor('{"name":"New"}')
      let pending!: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      const prompt = screen.getByRole('alertdialog')
      const save = within(prompt).getByRole('button', { name: 'Save' })
      await act(async () => { fireEvent.click(save) })
      expect(tabMocks.clearContentDraft).toHaveBeenCalledWith('test-tab')
      expect(save).toBeDisabled()
      expect(within(prompt).getByRole('button', { name: 'Cancel' })).toBeDisabled()
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(prompt).toBeInTheDocument()
      await act(async () => { finishCleanup() })
      expect(await pending).toBe(true)
      expect(mockGo.InsertDocument).toHaveBeenCalledTimes(1)
      expect(mockGo.GetDocument).not.toHaveBeenCalled()
      expect(onInsertComplete).not.toHaveBeenCalled()
    })

    it('saves an existing document when _id is unchanged', async () => {
      renderEditor()

      await changeEditor('{"_id": "doc123", "name": "Updated User", "age": 25}')
      await clickSave()

      expect(mockGo.UpdateDocument).toHaveBeenCalledTimes(1)
      expect(mockGo.GetDocument).toHaveBeenCalledWith('test-conn', 'testdb', 'users', 'doc123')
      expect(mockGo.UpdateDocument).toHaveBeenCalledWith(
        'test-conn',
        'testdb',
        'users',
        'doc123',
        '{"_id": "doc123", "name": "Updated User", "age": 25}'
      )
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('normalizes shell-style NumberInt before saving', async () => {
      const originalDocument = { _id: 'doc123', ClusterSize: { $numberInt: '3' } }
      mockGo.GetDocument.mockResolvedValue(JSON.stringify(originalDocument))
      renderEditor({ document: originalDocument })

      await changeEditor('{\n  "_id": "doc123",\n  "ClusterSize": NumberInt(4)\n}')
      await clickSave()

      expect(mockGo.UpdateDocument).toHaveBeenCalledTimes(1)
      expect(JSON.parse(mockGo.UpdateDocument.mock.calls[0][4] as string)).toEqual({
        _id: 'doc123',
        ClusterSize: { $numberInt: '4' },
      })
      expect(screen.getByTestId('mock-editor')).toHaveValue(
        '{\n  "_id": "doc123",\n  "ClusterSize": NumberInt(4)\n}'
      )
    })

    it('blocks normal save and shows choices when _id changes', async () => {
      renderEditor()

      await changeEditor('{"_id": "doc456", "name": "Updated User", "age": 25}')
      await clickSave()

      expect(screen.getByText('Document _id Changed')).toBeInTheDocument()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('cancels changed _id save without changing editor content', async () => {
      renderEditor()

      await changeEditor('{"_id": "doc456", "name": "Updated User", "age": 25}')
      await clickSave()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByText('Document _id Changed')).not.toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveValue('{"_id": "doc456", "name": "Updated User", "age": 25}')
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('restores original _id and saves the existing document', async () => {
      renderEditor()

      await changeEditor('{"_id": "doc456", "name": "Updated User", "age": 25}')
      await clickSave()

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Restore Original _id and Save' }))
        await Promise.resolve()
        vi.advanceTimersByTime(2000)
      })

      expect(mockGo.UpdateDocument).toHaveBeenCalledTimes(1)
      const savedPayload = mockGo.UpdateDocument.mock.calls[0][4] as string
      expect(JSON.parse(savedPayload)).toEqual({
        _id: 'doc123',
        age: 25,
        name: 'Updated User',
      })
      expect(screen.getByTestId('mock-editor')).toHaveValue(savedPayload)
      expect(mockGo.InsertDocument).not.toHaveBeenCalled()
    })

    it('inserts changed _id content as a new document', async () => {
      mockGo.InsertDocument.mockResolvedValueOnce('doc456')
      renderEditor()

      const changedContent = '{"_id": "doc456", "name": "Updated User", "age": 25}'
      await changeEditor(changedContent)
      await clickSave()

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Insert as New Document' }))
        await Promise.resolve()
      })

      expect(mockGo.InsertDocument).toHaveBeenCalledTimes(1)
      expect(mockGo.InsertDocument).toHaveBeenCalledWith('test-conn', 'testdb', 'users', changedContent)
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('allows user-provided _id in insert mode', async () => {
      mockGo.InsertDocument.mockResolvedValueOnce('custom-id')
      renderEditor({ document: null, mode: 'insert' })

      const newContent = '{"_id": "custom-id", "name": "New User"}'
      await changeEditor(newContent)

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /insert/i }))
        await Promise.resolve()
      })

      expect(mockGo.InsertDocument).toHaveBeenCalledWith('test-conn', 'testdb', 'users', newContent)
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('retries only the read if a successful insert could not be reopened', async () => {
      const onInsertComplete = vi.fn()
      const created = { _id: 'new-doc-id', name: 'New' }
      mockGo.GetDocument.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce(JSON.stringify(created))
      renderEditor({ mode: 'insert', document: null, documentId: null, onInsertComplete })
      await changeEditor('{"name":"New"}')
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Insert' })) })

      expect(screen.getByText('Inserted')).toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveValue('{"name":"New"}')
      expect(screen.getByTestId('mock-editor')).toHaveAttribute('readonly')
      expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Insert' })).not.toBeInTheDocument()
      expect(onInsertComplete).not.toHaveBeenCalled()

      await act(async () => { commands.get(6)!() })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry open' })) })
      expect(mockGo.InsertDocument).toHaveBeenCalledTimes(1)
      expect(mockGo.GetDocument).toHaveBeenCalledTimes(2)
      expect(onInsertComplete).toHaveBeenCalledWith(created, 'new-doc-id')
    })

    it('ignores a retry that finishes after the insert tab is closed', async () => {
      const onInsertComplete = vi.fn()
      let finishRetry!: (text: string) => void
      mockGo.GetDocument.mockRejectedValueOnce(new Error('connection lost'))
        .mockImplementationOnce(() => new Promise<string>(resolve => { finishRetry = resolve }))
      const { unmount } = renderEditor({ mode: 'insert', document: null, documentId: null, onInsertComplete })
      await changeEditor('{"name":"New"}')
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Insert' })) })
      fireEvent.click(screen.getByRole('button', { name: 'Retry open' }))
      expect(await tabMocks.closeHandler!()).toBe(true)
      unmount()
      await act(async () => { finishRetry('{"_id":"new-doc-id","name":"New"}') })
      expect(onInsertComplete).not.toHaveBeenCalled()
      expect(mockGo.InsertDocument).toHaveBeenCalledTimes(1)
    })

    it('blocks stale save when the database document changed', async () => {
      mockGo.GetDocument.mockResolvedValueOnce(JSON.stringify({ _id: 'doc123', name: 'Remote User', age: 25 }))
      renderEditor()

      await changeEditor('{"_id": "doc123", "name": "Local User", "age": 25}')
      await clickSave()

      expect(screen.getByText('Document Changed in Database')).toBeInTheDocument()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('reloads latest database content from stale conflict', async () => {
      mockGo.GetDocument.mockResolvedValueOnce(JSON.stringify({ _id: 'doc123', name: 'Remote User', age: 26 }))
      renderEditor()

      await changeEditor('{"_id": "doc123", "name": "Local User", "age": 25}')
      await clickSave()

      fireEvent.click(screen.getByRole('button', { name: 'Reload Latest from Database' }))

      expect(screen.queryByText('Document Changed in Database')).not.toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveValue(JSON.stringify({ _id: 'doc123', name: 'Remote User', age: 26 }, null, 2))
      expect(screen.getByRole('button', { name: /save/i })).toBeDisabled()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('overwrites database content after stale conflict confirmation', async () => {
      mockGo.GetDocument.mockResolvedValueOnce(JSON.stringify({ _id: 'doc123', name: 'Remote User', age: 25 }))
      renderEditor()

      const localContent = '{"_id": "doc123", "name": "Local User", "age": 25}'
      await changeEditor(localContent)
      await clickSave()

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Overwrite Anyway' }))
        await Promise.resolve()
        vi.advanceTimersByTime(2000)
      })

      expect(mockGo.UpdateDocument).toHaveBeenCalledTimes(1)
      expect(mockGo.UpdateDocument).toHaveBeenCalledWith('test-conn', 'testdb', 'users', 'doc123', localContent)
    })

    it('cancels stale conflict without saving', async () => {
      mockGo.GetDocument.mockResolvedValueOnce(JSON.stringify({ _id: 'doc123', name: 'Remote User', age: 25 }))
      renderEditor()

      const localContent = '{"_id": "doc123", "name": "Local User", "age": 25}'
      await changeEditor(localContent)
      await clickSave()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByText('Document Changed in Database')).not.toBeInTheDocument()
      expect(screen.getByTestId('mock-editor')).toHaveValue(localContent)
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('does not save when the database document was deleted', async () => {
      mockGo.GetDocument.mockRejectedValueOnce(new Error('document not found'))
      renderEditor()

      await changeEditor('{"_id": "doc123", "name": "Local User", "age": 25}')
      await clickSave()

      expect(screen.getByText('Document Not Found')).toBeInTheDocument()
      expect(mockGo.UpdateDocument).not.toHaveBeenCalled()
    })

    it('cancels a dirty close without losing the tab', async () => {
      renderEditor()
      await changeEditor('{ invalid')
      let pending: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })) })
      const mayClose = await pending!
      expect(mayClose).toBe(false)
      expect(screen.getByTestId('mock-editor')).toHaveValue('{ invalid')
    })

    it('discards a dirty close and clears its recovered draft', async () => {
      renderEditor()
      await changeEditor('{ invalid')
      let pending: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Discard' })) })
      const mayClose = await pending!
      expect(mayClose).toBe(true)
      expect(tabMocks.clearContentDraft).toHaveBeenCalledWith('test-tab')
    })

    it('shows a recovery error when draft storage fails', async () => {
      tabMocks.saveContentDraft.mockRejectedValueOnce(new Error('disk full'))
      renderEditor()
      await changeEditor('{ invalid')

      await act(async () => {
        vi.advanceTimersByTime(300)
        await Promise.resolve()
      })

      expect(screen.getByText('Draft recovery is unavailable: disk full')).toBeInTheDocument()
    })

    it('keeps recovered content when the document initializer runs in the same effect pass', async () => {
      tabMocks.getContentDraft.mockReturnValue({ content: '{ invalid', baseline: '{"_id":"doc123"}' })
      renderEditor()

      await act(async () => { await Promise.resolve() })

      expect(screen.getByTestId('mock-editor')).toHaveValue('{ invalid')
    })

    it('flushes a pending document draft through the desktop close handshake', async () => {
      let flush: (() => Promise<void>) | undefined
      tabMocks.registerDraftFlushHandler.mockImplementation((handler: () => Promise<void>) => {
        flush = handler
        return vi.fn()
      })
      renderEditor()
      await changeEditor('{ invalid')

      await act(async () => { await flush!() })

      expect(tabMocks.saveContentDraft).toHaveBeenCalledWith('test-tab', {
        content: '{ invalid',
        baseline: '{\n  "_id": "doc123",\n  "name": "Test User",\n  "age": 25\n}',
      })
    })

    it('saves before allowing a dirty close', async () => {
      renderEditor()
      const content = '{"_id":"doc123","name":"changed"}'
      await changeEditor(content)
      let pending: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).slice(-1)[0]) })
      await pending!
      expect(mockGo.UpdateDocument).toHaveBeenCalledWith('test-conn', 'testdb', 'users', 'doc123', content)
    })

    it('keeps the dirty-close prompt open when saving fails', async () => {
      renderEditor()
      mockGo.UpdateDocument.mockRejectedValueOnce(new Error('write failed'))
      await changeEditor('{"_id":"doc123","name":"failed"}')
      let pending: Promise<boolean>
      await act(async () => { pending = tabMocks.closeHandler!() })
      await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).slice(-1)[0]) })
      const prompt = screen.getByRole('alertdialog', { name: 'Save changes before closing?' })
      expect(within(prompt).getByText('doc123')).toBeInTheDocument()
      expect(within(prompt).getByText('testdb.users')).toBeInTheDocument()
      expect(within(prompt).getByText('Test connection')).toBeInTheDocument()
      await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' }).slice(-1)[0]) })
      await pending!
    })

    it('shows view-only label and make editable control in view mode', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} mode="view" />
        </AllProviders>
      )

      expect(screen.getByText('View only')).toBeInTheDocument()
      expect(screen.getByLabelText('Make editable')).toBeInTheDocument()
    })

    it('converts the current view-only tab to editable from the header control', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} mode="view" />
        </AllProviders>
      )

      fireEvent.click(screen.getByLabelText('Make editable'))

      expect(mockConvertViewOnlyToEditable).toHaveBeenCalledWith('test-tab')
    })

    it('hides make editable control for read-only connections', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} mode="view" readOnly={true} />
        </AllProviders>
      )

      expect(screen.getByText('Read-only')).toBeInTheDocument()
      expect(screen.queryByLabelText('Make editable')).not.toBeInTheDocument()
    })
  })

  describe('document ID formatting', () => {
    it('displays ObjectId correctly', () => {
      render(
        <AllProviders>
          <DocumentEditView
            {...defaultProps}
            documentId={{ $oid: '507f1f77bcf86cd799439011' }}
          />
        </AllProviders>
      )

      expect(screen.getByText('507f1f77bcf86cd799439011')).toBeInTheDocument()
    })

    it('displays Binary ID correctly', () => {
      render(
        <AllProviders>
          <DocumentEditView
            {...defaultProps}
            documentId={{ $binary: { base64: 'dGVzdA==', subType: '03' } }}
          />
        </AllProviders>
      )

      expect(screen.getByText('{"$binary":{"base64":"dGVzdA==","subType":"03"}}')).toBeInTheDocument()
    })

    it('displays UUID correctly', () => {
      render(
        <AllProviders>
          <DocumentEditView
            {...defaultProps}
            documentId={{ $uuid: '550e8400-e29b-41d4-a716-446655440000' }}
          />
        </AllProviders>
      )

      expect(screen.getByText('550e8400-e29b-41d4-a716-446655440000')).toBeInTheDocument()
    })
  })

  describe('edit history', () => {
    it('initializes with no history entries', async () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      // Advance timers to allow component to settle
      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // The history button should be disabled with 0 entries (no saves yet)
      const historyButton = screen.getByTitle(/No history yet/i)
      expect(historyButton).toBeInTheDocument()
      expect(historyButton).toBeDisabled()
    })

    it('opens history dropdown on click after save', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Make a change and save to create history
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })

      const saveButton = screen.getByText('Save')
      await act(async () => {
        fireEvent.click(saveButton)
        vi.advanceTimersByTime(100)
      })

      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      expect(screen.getByText(/Edit History/)).toBeInTheDocument()
    })

    it('shows Baseline label after first save', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Make a change and save to create history
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })

      const saveButton = screen.getByText('Save')
      await act(async () => {
        fireEvent.click(saveButton)
        vi.advanceTimersByTime(100)
      })

      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      // After first save, baseline should appear
      expect(screen.getByText('Baseline')).toBeInTheDocument()
    })

    it('shows diff preview when history entry is clicked', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Make a change and save to create history (baseline appears after first save)
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })

      const saveButton = screen.getByText('Save')
      await act(async () => {
        fireEvent.click(saveButton)
        vi.advanceTimersByTime(100)
      })

      // Open history dropdown
      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      // Click on baseline entry to preview
      const baselineButton = screen.getByText('Baseline').closest('button')
      if (baselineButton) {
        fireEvent.click(baselineButton)
      }

      // Should show diff preview when entry is clicked
      expect(screen.getByTestId('mock-diff-editor')).toBeInTheDocument()
    })

    it('diff preview shows baseline content vs current content', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Make a change and save
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "First Save"}' } })
      })

      const saveButton = screen.getByText('Save')
      await act(async () => {
        fireEvent.click(saveButton)
        vi.advanceTimersByTime(100)
      })

      // Make another change (unsaved)
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Current Edit"}' } })
      })

      // Open history dropdown and click baseline
      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      const baselineButton = screen.getByText('Baseline').closest('button')
      if (baselineButton) {
        fireEvent.click(baselineButton)
      }

      // The diff should show baseline (original document) vs current (unsaved changes)
      const diffOriginal = screen.getByTestId('diff-original')
      const diffModified = screen.getByTestId('diff-modified')

      expect(diffOriginal).toHaveTextContent('Test User') // Baseline document content
      expect(diffModified).toHaveTextContent('Current Edit') // Current unsaved content
    })

    it('closes diff preview when clicking close button', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Make a change and save to create history
      const editor = screen.getByTestId('mock-editor')
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })

      const saveButton = screen.getByText('Save')
      await act(async () => {
        fireEvent.click(saveButton)
        vi.advanceTimersByTime(100)
      })

      // Open history dropdown
      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      // Click baseline to open preview (this also closes dropdown)
      const baselineButton = screen.getByText('Baseline').closest('button')
      if (baselineButton) {
        fireEvent.click(baselineButton)
      }

      expect(screen.getByTestId('mock-diff-editor')).toBeInTheDocument()

      // Click the close button in the preview modal
      const closeButton = screen.getByTitle('Close preview (Escape)')
      fireEvent.click(closeButton)

      expect(screen.queryByTestId('mock-diff-editor')).not.toBeInTheDocument()
    })

    it('shows baseline after save', async () => {
      // After a save, history should show at least the baseline
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      const editor = screen.getByTestId('mock-editor')

      // Make a change and save
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })
      await act(async () => {
        const saveBtn = screen.getByRole('button', { name: /save/i })
        fireEvent.click(saveBtn)
        vi.advanceTimersByTime(2000)
      })

      // After save, history should be enabled (showing at least baseline)
      const historyButton = screen.getByTitle(/history/i)
      expect(historyButton).not.toBeDisabled()

      // Open dropdown and verify baseline is present
      fireEvent.click(historyButton)
      expect(screen.getByText('Baseline')).toBeInTheDocument()
    })

    it('history contains only previous saves, not current', async () => {
      // This test verifies the core behavior: history shows previous saves,
      // not the current content (which is what's in the editor)
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      const editor = screen.getByTestId('mock-editor')

      // First save - previous content was baseline, so only baseline shows
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "First Save"}' } })
      })
      await act(async () => {
        const saveBtn = screen.getByRole('button', { name: /save/i })
        fireEvent.click(saveBtn)
        vi.advanceTimersByTime(2000)
      })

      // After first save, history shows just baseline (the "previous" before first save)
      // The current "First Save" content is NOT in history - it's what you're editing
      const historyButton = screen.getByTitle(/1 history/i)
      expect(historyButton).toBeInTheDocument()

      // Open dropdown and verify baseline is shown
      fireEvent.click(historyButton)
      expect(screen.getByText('Baseline')).toBeInTheDocument()
    })

    it('displays version labels (V2, V3, etc.) after multiple saves', async () => {
      // Pre-populate history via sessionStorage to simulate multiple saves
      const storageKey = 'mongopal:history:test-conn:testdb:users:doc123'
      const existingHistory = [
        { content: '{"_id": "doc123", "name": "Second Save"}', timestamp: Date.now() - 30000 },
        { content: '{"_id": "doc123", "name": "First Save"}', timestamp: Date.now() - 60000 }
      ]
      sessionStorage.setItem(storageKey, JSON.stringify(existingHistory))

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Should have 3 entries: V3 (Second Save), V2 (First Save), and Baseline
      const historyButton = screen.getByTitle(/3 history/i)
      fireEvent.click(historyButton)

      // Verify version labels are shown
      expect(screen.getByText('V3')).toBeInTheDocument()
      expect(screen.getByText('V2')).toBeInTheDocument()
      expect(screen.getByText('Baseline')).toBeInTheDocument()
    })

    it('restores content when clicking Restore button', async () => {
      mockGo.UpdateDocument.mockResolvedValue(undefined)

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      const editor = screen.getByTestId('mock-editor') as HTMLTextAreaElement

      // Save a version to enable history
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Modified"}' } })
      })
      await act(async () => {
        const saveBtn = screen.getByRole('button', { name: /save/i })
        fireEvent.click(saveBtn)
        vi.advanceTimersByTime(2000)
      })

      // Make unsaved changes
      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Unsaved"}' } })
      })

      // Open history and click on baseline to preview
      const historyButton = screen.getByTitle(/history/i)
      fireEvent.click(historyButton)

      // Click baseline to preview and restore original content
      const baselineButton = screen.getByText('Baseline').closest('button')
      if (baselineButton) {
        fireEvent.click(baselineButton)
      }

      // Click restore button
      const restoreButton = screen.getByText('Restore this version')
      fireEvent.click(restoreButton)

      // Editor should now have the baseline (original) content
      expect(editor.value).toContain('Test User')
    })

    it('loads hasSavedOnce from history in sessionStorage', async () => {
      // This test verifies that when history is loaded from sessionStorage,
      // the baseline is shown (indicating saves have occurred)
      const storageKey = 'mongopal:history:test-conn:testdb:users:doc123'
      const existingHistory = [
        { content: '{"_id": "doc123", "name": "Previous Save"}', timestamp: Date.now() - 60000 }
      ]
      sessionStorage.setItem(storageKey, JSON.stringify(existingHistory))

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Should show 2 entries: 1 from storage + baseline
      const historyButton = screen.getByTitle(/2 history/i)
      expect(historyButton).toBeInTheDocument()
    })

    it('loads history from sessionStorage on mount', async () => {
      const storageKey = 'mongopal:history:test-conn:testdb:users:doc123'
      const existingHistory = [
        { content: '{"_id": "doc123", "name": "Preloaded"}', timestamp: Date.now() - 60000 }
      ]
      sessionStorage.setItem(storageKey, JSON.stringify(existingHistory))

      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      await act(async () => {
        vi.advanceTimersByTime(100)
      })

      // Should show the loaded history entry + baseline = 2 entries
      const historyButton = screen.getByTitle(/2 history/i)
      expect(historyButton).toBeInTheDocument()

      // Open dropdown and verify content
      fireEvent.click(historyButton)
      expect(screen.getByText('Baseline')).toBeInTheDocument()
    })
  })

  describe('modified indicator', () => {
    it('shows modified indicator when content changes', async () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      const editor = screen.getByTestId('mock-editor')

      await act(async () => {
        fireEvent.change(editor, { target: { value: '{"_id": "doc123", "name": "Changed"}' } })
      })

      expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    })

    it('does not show modified indicator when content matches original', () => {
      render(
        <AllProviders>
          <DocumentEditView {...defaultProps} />
        </AllProviders>
      )

      expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    })
  })
})

describe('DocumentEditView connection states', () => {
  it('offers to reconnect and prevents saving when disconnected', () => {
    connection.activeConnections = []
    render(
      <AllProviders>
        <DocumentEditView connectionId="test-conn" database="testdb" collection="users" documentId="doc123" />
      </AllProviders>
    )
    expect(screen.getByText('Not connected to database')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(connection.connect).toHaveBeenCalledWith('test-conn')
  })
})

describe('computeDiffSummary', () => {
  it('returns "no changes" for identical documents', () => {
    const doc = { _id: 'doc1', name: 'Test', count: 5 }
    expect(computeDiffSummary(doc, doc)).toBe('no changes')
  })

  it('detects a single updated field', () => {
    const old = { _id: 'doc1', name: 'Old', count: 5 }
    const current = { _id: 'doc1', name: 'New', count: 5 }
    expect(computeDiffSummary(old, current)).toBe('updated name')
  })

  it('detects a single added field', () => {
    const old = { _id: 'doc1', name: 'Test' }
    const current = { _id: 'doc1', name: 'Test', status: 'active' }
    expect(computeDiffSummary(old, current)).toBe('added status')
  })

  it('detects a single removed field', () => {
    const old = { _id: 'doc1', name: 'Test', status: 'active' }
    const current = { _id: 'doc1', name: 'Test' }
    expect(computeDiffSummary(old, current)).toBe('removed status')
  })

  it('detects multiple changes with field names when <= 2 total', () => {
    const old = { _id: 'doc1', name: 'Old', count: 5 }
    const current = { _id: 'doc1', name: 'New', count: 10 }
    expect(computeDiffSummary(old, current)).toBe('updated name, count')
  })

  it('shows counts for many changes (> 2 fields)', () => {
    const old = { _id: 'doc1', a: 1, b: 2, c: 3 }
    const current = { _id: 'doc1', a: 10, b: 20, c: 30 }
    expect(computeDiffSummary(old, current)).toBe('3 updated')
  })

  it('handles mixed changes (add + update + remove)', () => {
    const old = { _id: 'doc1', a: 1, b: 2, c: 3 }
    const current = { _id: 'doc1', a: 10, d: 4 }
    // a updated, b removed, c removed, d added = 4 changes total
    expect(computeDiffSummary(old, current)).toBe('1 updated, 1 added, 2 removed')
  })

  it('works with JSON strings', () => {
    const old = JSON.stringify({ _id: 'doc1', name: 'Old' })
    const current = JSON.stringify({ _id: 'doc1', name: 'New' })
    expect(computeDiffSummary(old, current)).toBe('updated name')
  })

  it('ignores _id field changes', () => {
    // _id shouldn't be counted as a change (it identifies the document)
    const old = { _id: 'doc1', name: 'Test' }
    const current = { _id: 'doc2', name: 'Test' }
    expect(computeDiffSummary(old, current)).toBe('no changes')
  })

  it('handles nested object changes', () => {
    const old = { _id: 'doc1', meta: { version: 1 } }
    const current = { _id: 'doc1', meta: { version: 2 } }
    expect(computeDiffSummary(old, current)).toBe('updated meta')
  })

  it('returns "changes detected" for invalid JSON', () => {
    expect(computeDiffSummary('invalid json', '{}')).toBe('changes detected')
  })
})
