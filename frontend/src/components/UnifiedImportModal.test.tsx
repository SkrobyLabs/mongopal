import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest'
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { NotificationProvider } from './NotificationContext'
import { ExportQueueProvider } from './contexts/ExportQueueContext'
import UnifiedImportModal, { type UnifiedImportModalProps } from './UnifiedImportModal'

// Event handlers storage - supports multiple handlers per event
const eventHandlerMap: Record<string, ((data: unknown) => void)[]> = {}

vi.mock('../events', () => ({
  EventsOn: vi.fn((event: string, handler: (data: unknown) => void) => {
    if (!eventHandlerMap[event]) {
      eventHandlerMap[event] = []
    }
    eventHandlerMap[event].push(handler)
    return () => {
      const idx = eventHandlerMap[event]?.indexOf(handler)
      if (idx >= 0) eventHandlerMap[event].splice(idx, 1)
    }
  }),
}))

const emitEvent = (eventName: string, data: unknown): void => {
  const handlers = eventHandlerMap[eventName] || []
  handlers.forEach(handler => handler(data))
}

// Mock Go bindings
let mockPreviewCollectionsImportFile: Mock
let mockPreviewCollectionsImportFilePath: Mock
let mockImportDatabases: Mock
let mockImportSelectiveDatabases: Mock
let mockDryRunImport: Mock
let mockDryRunSelectiveImport: Mock
let mockImportCollections: Mock
let mockDryRunImportCollections: Mock
let mockCancelImport: Mock
let mockPauseImport: Mock
let mockResumeImport: Mock

const makePreviewData = () => ({
  filePath: '/tmp/test-export.zip',
  exportedAt: '2024-01-15 10:00:00',
  databases: [
    {
      name: 'db1',
      collections: [
        { name: 'users', docCount: 1000 },
        { name: 'orders', docCount: 5000 },
      ],
    },
    {
      name: 'db2',
      collections: [
        { name: 'products', docCount: 500 },
        { name: 'categories', docCount: 50 },
      ],
    },
  ],
})

beforeEach(() => {
  Object.keys(eventHandlerMap).forEach(key => delete eventHandlerMap[key])
  mockPreviewCollectionsImportFile = vi.fn().mockResolvedValue(makePreviewData())
  mockPreviewCollectionsImportFilePath = vi.fn().mockResolvedValue(makePreviewData())
  mockImportDatabases = vi.fn().mockResolvedValue(undefined)
  mockImportSelectiveDatabases = vi.fn().mockResolvedValue(undefined)
  mockDryRunImport = vi.fn().mockResolvedValue(undefined)
  mockDryRunSelectiveImport = vi.fn().mockResolvedValue(undefined)
  mockImportCollections = vi.fn().mockResolvedValue(undefined)
  mockDryRunImportCollections = vi.fn().mockResolvedValue({
    databases: [{ name: 'db1', collections: [{ name: 'users', documentsInserted: 1000, documentsSkipped: 0 }] }],
    documentsInserted: 1000,
    documentsSkipped: 0,
    errors: [],
  })
  mockCancelImport = vi.fn()
  mockPauseImport = vi.fn()
  mockResumeImport = vi.fn()

  ;(window as unknown as { go: unknown }).go = {
    main: {
      App: {
        PreviewCollectionsImportFile: mockPreviewCollectionsImportFile,
        PreviewCollectionsImportFilePath: mockPreviewCollectionsImportFilePath,
        ImportDatabases: mockImportDatabases,
        ImportSelectiveDatabases: mockImportSelectiveDatabases,
        DryRunImport: mockDryRunImport,
        DryRunSelectiveImport: mockDryRunSelectiveImport,
        ImportCollections: mockImportCollections,
        DryRunImportCollections: mockDryRunImportCollections,
        CancelImport: mockCancelImport,
        PauseImport: mockPauseImport,
        ResumeImport: mockResumeImport,
      },
    },
  }
})

afterEach(() => {
  vi.clearAllMocks()
  delete (window as unknown as { go?: unknown }).go
})

const renderModal = (props: Partial<UnifiedImportModalProps> = {}) => {
  const defaultProps = {
    connectionId: 'conn1',
    connectionName: 'Test Connection',
    onClose: vi.fn(),
  }
  return render(
    <NotificationProvider>
      <ExportQueueProvider>
        <UnifiedImportModal {...defaultProps} {...props} />
      </ExportQueueProvider>
    </NotificationProvider>
  )
}

describe('UnifiedImportModal', () => {
  describe('connection scope (no databaseName)', () => {
    it('should render with Import Databases title', () => {
      renderModal()
      expect(screen.getByText('Import Databases')).toBeInTheDocument()
    })

    it('should show connection name in subtitle', () => {
      renderModal()
      expect(screen.getByText('Test Connection')).toBeInTheDocument()
    })

    it('should show file selection step initially', () => {
      renderModal()
      expect(screen.getByText('Select File')).toBeInTheDocument()
    })

    it('should show configure step after selecting file', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Exported: 2024-01-15 10:00:00')).toBeInTheDocument()
      })
    })

    it('should show databases with expandable collections', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('db1')).toBeInTheDocument()
        expect(screen.getByText('db2')).toBeInTheDocument()
      })
    })

    it('should pre-select all databases and collections', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        // Should show total selection count (specific text in the selection counter)
        expect(screen.getByText('4 collections in 2 databases')).toBeInTheDocument()
      })
    })

    it('should show collection checkboxes when database is expanded', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('db1')).toBeInTheDocument()
      })

      // Databases auto-expand when <= 5, so collections should be visible
      expect(screen.getByText('users')).toBeInTheDocument()
      expect(screen.getByText('orders')).toBeInTheDocument()
    })

    it('should toggle individual collection selection', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('users')).toBeInTheDocument()
      })

      // Find the checkbox for 'users' collection (it's in a label)
      const usersLabel = screen.getByText('users').closest('label')!
      const usersCheckbox = usersLabel.querySelector('input[type="checkbox"]')!

      await act(async () => {
        fireEvent.click(usersCheckbox)
      })

      // Should now show 3 collections selected
      expect(screen.getByText(/3 collection/)).toBeInTheDocument()
    })

    it('should deselect all with Deselect All button', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Deselect All')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Deselect All'))
      })

      expect(screen.getByText(/0 collection/)).toBeInTheDocument()
    })

    it('should disable Preview Changes when nothing selected', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Deselect All')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Deselect All'))
      })

      const previewButton = screen.getByText('Preview Changes')
      expect(previewButton).toBeDisabled()
    })

    it('should call DryRunImport when all databases fully selected', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      expect(mockDryRunImport).toHaveBeenCalledWith('conn1', {
        filePath: '/tmp/test-export.zip',
        databases: expect.arrayContaining(['db1', 'db2']),
        mode: 'skip',
      })
    })

    it('should call DryRunSelectiveImport when partially selected', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('users')).toBeInTheDocument()
      })

      // Deselect one collection to make partial selection
      const usersLabel = screen.getByText('users').closest('label')!
      const usersCheckbox = usersLabel.querySelector('input[type="checkbox"]')!
      await act(async () => {
        fireEvent.click(usersCheckbox)
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      expect(mockDryRunSelectiveImport).toHaveBeenCalledWith(
        'conn1',
        expect.objectContaining({
          db1: ['orders'],
          db2: expect.arrayContaining(['products', 'categories']),
        }),
        'skip',
        '/tmp/test-export.zip'
      )
    })

    it('should show preview step when dry-run completes', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // Emit dry-run complete event
      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [
            { name: 'db1', collections: [{ name: 'users', documentsInserted: 1000, documentsSkipped: 0 }, { name: 'orders', documentsInserted: 5000, documentsSkipped: 0 }] },
            { name: 'db2', collections: [{ name: 'products', documentsInserted: 500, documentsSkipped: 0 }] },
          ],
          documentsInserted: 6500,
          documentsSkipped: 0,
          errors: [],
        })
      })

      expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      expect(screen.getByText(/6,500/)).toBeInTheDocument()
    })

    it('should show import mode options', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Keep Existing (Skip)')).toBeInTheDocument()
        expect(screen.getByText('Override (Drop & Replace)')).toBeInTheDocument()
      })
    })

    it('should call ImportDatabases when all fully selected on import', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // Emit dry-run complete
      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }, { name: 'db2', collections: [] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      expect(mockImportDatabases).toHaveBeenCalledWith('conn1', {
        filePath: '/tmp/test-export.zip',
        databases: expect.arrayContaining(['db1', 'db2']),
        mode: 'skip',
      })
    })

    it('should show done step when import completes', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('import:complete', {
          databases: [{ name: 'db1', collections: [{ name: 'users', documentsInserted: 100, documentsSkipped: 0 }] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      expect(screen.getByText('Import Complete')).toBeInTheDocument()
      expect(screen.getByText('Done')).toBeInTheDocument()
    })

    it('should auto-preview when initialFilePath is provided', async () => {
      renderModal({ initialFilePath: '/tmp/pre-selected.zip' })

      await waitFor(() => {
        expect(mockPreviewCollectionsImportFilePath).toHaveBeenCalledWith('/tmp/pre-selected.zip')
      })

      await waitFor(() => {
        expect(screen.getByText('Exported: 2024-01-15 10:00:00')).toBeInTheDocument()
      })
    })

    it('should show error step with skip & continue option', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }, { name: 'db2', collections: [] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('import:error', {
          error: 'Connection timeout',
          partialResult: { databases: [], documentsInserted: 50, documentsSkipped: 0, errors: [] },
          failedDatabase: 'db1',
          failedCollection: 'users',
          remainingDatabases: ['db2'],
        })
      })

      expect(screen.getByText('Import Failed')).toBeInTheDocument()
      expect(screen.getByText('Skip & Continue')).toBeInTheDocument()
      expect(screen.getByText('Retry')).toBeInTheDocument()
    })

    it('should call CancelImport on cancel button during import', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      fireEvent.click(screen.getByText('Cancel'))
      expect(mockCancelImport).toHaveBeenCalled()
    })

    it('should show override confirmation for override mode', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Override (Drop & Replace)')).toBeInTheDocument()
      })

      // Select override mode
      fireEvent.click(screen.getByText('Override (Drop & Replace)'))

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [{ name: 'users', documentsInserted: 1000, documentsSkipped: 0 }] }],
          documentsInserted: 1000,
          documentsDropped: 500,
          documentsSkipped: 0,
          errors: [],
        })
      })

      // Should show Drop & Import button instead of Import
      expect(screen.getByText('Drop & Import')).toBeInTheDocument()
    })
  })

  describe('database scope (with databaseName)', () => {
    it('should render with Import Collections title', () => {
      renderModal({ databaseName: 'testdb' })
      expect(screen.getByText('Import Collections')).toBeInTheDocument()
    })

    it('should show database name in subtitle', () => {
      renderModal({ databaseName: 'testdb' })
      expect(screen.getByText(/Test Connection \/ testdb/)).toBeInTheDocument()
    })

    it('should show source database dropdown after file selection', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Import from database')).toBeInTheDocument()
      })
    })

    it('should auto-select matching database from archive', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        // Should show flat collection list from db1
        expect(screen.getByText('users')).toBeInTheDocument()
        expect(screen.getByText('orders')).toBeInTheDocument()
      })
    })

    it('should show flat collection list (not expandable tree)', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('users')).toBeInTheDocument()
      })

      // Should show simple count (not "X collections in Y databases")
      expect(screen.getByText('2 selected')).toBeInTheDocument()
    })

    it('should toggle individual collection', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('users')).toBeInTheDocument()
      })

      const usersLabel = screen.getByText('users').closest('label')!
      const usersCheckbox = usersLabel.querySelector('input[type="checkbox"]')!

      await act(async () => {
        fireEvent.click(usersCheckbox)
      })

      expect(screen.getByText('1 selected')).toBeInTheDocument()
    })

    it('should call DryRunImportCollections for database scope preview', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      expect(mockDryRunImportCollections).toHaveBeenCalledWith('conn1', 'db1', {
        filePath: '/tmp/test-export.zip',
        sourceDatabase: 'db1',
        collections: expect.arrayContaining(['users', 'orders']),
        mode: 'skip',
      })
    })

    it('should call ImportCollections on import start', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // DryRunImportCollections returns result synchronously (Promise-based, not event-based)
      await waitFor(() => {
        expect(screen.getByText('Import')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      expect(mockImportCollections).toHaveBeenCalledWith('conn1', 'db1', {
        filePath: '/tmp/test-export.zip',
        sourceDatabase: 'db1',
        collections: expect.arrayContaining(['users', 'orders']),
        mode: 'skip',
      })
    })

    it('should show cross-database warning', async () => {
      renderModal({ databaseName: 'other_db' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // No matching database, so first one is selected (db1)
      await waitFor(() => {
        expect(screen.getByText(/will be imported into "other_db"/)).toBeInTheDocument()
      })
    })

    it('should show "Select a source database" when none selected', async () => {
      // Use a preview with no matching database and override auto-select
      mockPreviewCollectionsImportFile.mockResolvedValue({
        filePath: '/tmp/test.zip',
        exportedAt: '2024-01-15 10:00:00',
        databases: [],
      })

      renderModal({ databaseName: 'testdb' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Select a source database to view its collections')).toBeInTheDocument()
      })
    })

    it('should not show skip & continue in error state (database scope)', async () => {
      renderModal({ databaseName: 'db1' })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Import')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('import:error', {
          error: 'Connection timeout',
          partialResult: { databases: [], documentsInserted: 0, documentsSkipped: 0, errors: [] },
          failedDatabase: 'db1',
          failedCollection: 'users',
        })
      })

      expect(screen.getByText('Import Failed')).toBeInTheDocument()
      expect(screen.getByText('Retry')).toBeInTheDocument()
      // No Skip & Continue for database scope
      expect(screen.queryByText('Skip & Continue')).not.toBeInTheDocument()
    })
  })

  describe('shared behavior', () => {
    it('should handle pause and resume', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 0,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // Click pause
      fireEvent.click(screen.getByText('Pause'))
      expect(mockPauseImport).toHaveBeenCalled()

      // Simulate pause event
      await act(async () => {
        emitEvent('import:paused', null)
      })
      expect(screen.getByText('Import paused')).toBeInTheDocument()
      expect(screen.getByText('Resume')).toBeInTheDocument()

      // Click resume
      fireEvent.click(screen.getByText('Resume'))
      expect(mockResumeImport).toHaveBeenCalled()
    })

    it('should handle cancellation result', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 0,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('import:cancelled', {
          databases: [{ name: 'db1', collections: [{ name: 'users', documentsInserted: 50, documentsSkipped: 0 }] }],
          documentsInserted: 50,
          documentsSkipped: 0,
          errors: [],
        })
      })

      expect(screen.getByText('Import Cancelled')).toBeInTheDocument()
    })

    it('should close on Escape in select step', () => {
      const onClose = vi.fn()
      renderModal({ onClose })

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).toHaveBeenCalled()
    })

    it('ignores Escape while hidden', () => {
      const onClose = vi.fn()
      renderModal({ open: false, onClose })

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).not.toHaveBeenCalled()
    })

    it('should cancel import on Escape during importing', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 0,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(mockCancelImport).toHaveBeenCalled()
    })

    it('should go back to configure from preview', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 0,
          documentsSkipped: 0,
          errors: [],
        })
      })

      fireEvent.click(screen.getByText('Back'))
      // Should be back in configure step
      expect(screen.getByText('Import Mode')).toBeInTheDocument()
    })

    it('should handle cancel analysis during previewing', async () => {
      renderModal()

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      // Should be in previewing step
      expect(screen.getByText('Analyzing changes...')).toBeInTheDocument()
      expect(screen.getByText('Cancel Analysis')).toBeInTheDocument()

      fireEvent.click(screen.getByText('Cancel Analysis'))
      // Should be back in configure step
      expect(screen.getByText('Import Mode')).toBeInTheDocument()
    })

    it('should call onComplete when done and results exist', async () => {
      const onComplete = vi.fn()
      const onClose = vi.fn()
      renderModal({ onComplete, onClose })

      await act(async () => {
        fireEvent.click(screen.getByText('Select File'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await waitFor(() => {
        expect(screen.getByText('Preview Changes')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Preview Changes'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('dryrun:complete', {
          databases: [{ name: 'db1', collections: [] }],
          documentsInserted: 0,
          documentsSkipped: 0,
          errors: [],
        })
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Import'))
        await new Promise(resolve => setTimeout(resolve, 10))
      })

      await act(async () => {
        emitEvent('import:complete', {
          databases: [{ name: 'db1', collections: [{ name: 'users', documentsInserted: 100, documentsSkipped: 0 }] }],
          documentsInserted: 100,
          documentsSkipped: 0,
          errors: [],
        })
      })

      fireEvent.click(screen.getByText('Done'))
      expect(onComplete).toHaveBeenCalled()
      expect(onClose).toHaveBeenCalled()
    })
  })
})

describe('ZIP preview and execution safeguards', () => {
  const result = { databases: [], documentsInserted: 12, documentsSkipped: 1, errors: null }
  const button = (name: string) => screen.getByRole('button', { name })
  const choose = async () => {
    fireEvent.click(button('Select File'))
    await screen.findByText('test-export.zip')
  }
  const preview = async () => {
    await act(async () => { fireEvent.click(button('Preview Changes')) })
    act(() => emitEvent('dryrun:complete', result))
  }

  it('disables replacement and skip imports when a preselected archive targets a read-only connection', async () => {
    renderModal({ initialFilePath: '/tmp/test-export.zip', readOnly: true })
    expect(await screen.findByText('test-export.zip')).toBeVisible()
    expect(button('Preview Changes')).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    expect(button('Preview Changes')).toBeDisabled()
    expect(mockDryRunImport).not.toHaveBeenCalled()
    expect(mockImportDatabases).not.toHaveBeenCalled()
  })

  it('ignores late preview and import events without a matching active request', async () => {
    renderModal()
    await choose()
    await act(async () => { fireEvent.click(button('Preview Changes')) })
    fireEvent.click(button('Cancel Analysis'))
    act(() => {
      emitEvent('dryrun:complete', result)
      emitEvent('import:complete', result)
    })
    expect(button('Preview Changes')).toBeEnabled()
    expect(screen.queryByText('Will Insert')).not.toBeInTheDocument()
    expect(screen.queryByText('Import Complete')).not.toBeInTheDocument()
  })

  it('warns about collections absent from a whole-database archive and requires DELETE before proceeding', async () => {
    renderModal({ protection: { requireDeleteConfirmation: true } })
    await choose()
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    await preview()
    expect(screen.getByText(/including collections missing from the archive/)).toBeVisible()
    fireEvent.click(button('Drop & Import'))
    const modal = within(screen.getByRole('alertdialog'))
    expect(modal.getByText('db1')).toBeVisible()
    expect(modal.getByText('db2')).toBeVisible()
    expect(modal.getByText(/missing from the archive/)).toBeVisible()
    const confirm = modal.getByRole('button', { name: 'Drop & Import' })
    expect(confirm).toBeDisabled()
    expect(mockImportDatabases).not.toHaveBeenCalled()
    fireEvent.change(modal.getByRole('textbox'), { target: { value: 'DELETE' } })
    fireEvent.click(confirm)
    expect(mockImportDatabases).toHaveBeenCalledWith('conn1', {
      databases: ['db1', 'db2'], mode: 'override', filePath: '/tmp/test-export.zip',
    })
  })

  it('retains the selective scope and confirms only the remaining namespaces when skipping a failure', async () => {
    renderModal()
    await choose()
    fireEvent.click(screen.getByLabelText('users'))
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    await preview()
    fireEvent.click(button('Drop & Import'))
    const first = within(screen.getByRole('alertdialog'))
    expect(first.getByText('db1.orders')).toBeVisible()
    expect(first.queryByText('db1.users')).not.toBeInTheDocument()
    fireEvent.click(first.getByRole('button', { name: 'Drop & Import' }))
    expect(mockImportSelectiveDatabases).toHaveBeenCalledWith('conn1', {
      db1: ['orders'], db2: ['products', 'categories'],
    }, 'override', '/tmp/test-export.zip')
    act(() => emitEvent('import:error', {
      error: 'Could not drop collection',
      failedDatabase: 'db1', failedCollection: 'orders',
      remainingDatabases: ['db2'], partialResult: result,
    }))
    expect(screen.getByText(/Stopped at db1.orders/)).toBeVisible()
    fireEvent.click(button('Skip & Continue'))
    const next = within(screen.getByRole('alertdialog'))
    expect(next.queryByText('db1.orders')).not.toBeInTheDocument()
    expect(next.getByText('db2.products')).toBeVisible()
    expect(next.getByText('db2.categories')).toBeVisible()
    expect(mockImportSelectiveDatabases).toHaveBeenCalledOnce()
    fireEvent.click(next.getByRole('button', { name: 'Drop & Import' }))
    expect(mockImportSelectiveDatabases).toHaveBeenLastCalledWith('conn1', {
      db2: ['products', 'categories'],
    }, 'override', '/tmp/test-export.zip')
    expect(mockImportDatabases).not.toHaveBeenCalled()
  })

  it.each(['event', 'promise'])('records cancellation once when the %s arrives first', async first => {
    const onComplete = vi.fn()
    const cancelled = { ...result, cancelled: true }
    let resolve!: (value: typeof cancelled) => void
    mockImportDatabases.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    renderModal({ onComplete })
    await choose()
    await preview()
    fireEvent.click(button('Import'))
    fireEvent.click(button('Cancel'))
    expect(mockCancelImport).toHaveBeenCalledOnce()

    const event = () => emitEvent('import:cancelled', cancelled)
    const promise = () => resolve(cancelled)
    const [early, late] = first === 'event' ? [event, promise] : [promise, event]
    await act(async () => { early() })
    expect(screen.getByText('Import Cancelled')).toBeVisible()
    expect(screen.getByText('12')).toBeVisible()
    await act(async () => { late() })
    expect(screen.queryByText('Import Complete')).not.toBeInTheDocument()
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it('retries just the last failed database when its error reaches the promise first', async () => {
    const failure = {
      errorId: 'attempt-1', error: 'Connection closed', failedDatabase: 'db2',
      failedCollection: 'products', partialResult: result,
    }
    const onComplete = vi.fn()
    mockImportDatabases.mockRejectedValueOnce(Object.assign(new Error(failure.error), {
      cause: { importFailure: failure },
    }))
    renderModal({ onComplete })
    await choose()
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    await preview()
    fireEvent.click(button('Drop & Import'))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Drop & Import' }))
    expect(await screen.findByText('Stopped at db2.products.')).toBeVisible()
    expect(screen.queryByText('Skip & Continue')).not.toBeInTheDocument()
    expect(onComplete).toHaveBeenCalledOnce()

    fireEvent.click(button('Retry'))
    const confirm = within(screen.getByRole('alertdialog'))
    expect(confirm.getByText('db2')).toBeVisible()
    expect(confirm.queryByText('db1')).not.toBeInTheDocument()
    fireEvent.click(confirm.getByRole('button', { name: 'Drop & Import' }))
    expect(mockImportDatabases).toHaveBeenLastCalledWith('conn1', {
      databases: ['db2'], mode: 'override', filePath: '/tmp/test-export.zip',
    })
    act(() => emitEvent('import:error', failure))
    expect(screen.getByText('Import progress')).toBeVisible()
    expect(onComplete).toHaveBeenCalledOnce()
    act(() => emitEvent('import:complete', result))
    expect(screen.getByText('Import Complete')).toBeVisible()
    expect(onComplete).toHaveBeenCalledTimes(2)
  })

  it('retries the failed and unattempted selections when the event precedes the rejection', async () => {
    const failure = {
      errorId: 'attempt-1', error: 'Connection closed', failedDatabase: 'db1',
      failedCollection: 'orders', remainingDatabases: ['db2'], partialResult: result,
    }
    let reject!: (reason: Error) => void
    mockImportSelectiveDatabases.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    const onComplete = vi.fn()
    renderModal({ onComplete })
    await choose()
    fireEvent.click(screen.getByLabelText('users'))
    await preview()
    fireEvent.click(button('Import'))
    act(() => emitEvent('import:error', failure))
    expect(screen.getByText('Remaining databases: db2')).toBeVisible()
    fireEvent.click(button('Retry'))
    expect(mockImportSelectiveDatabases).toHaveBeenLastCalledWith('conn1', {
      db1: ['orders'], db2: ['products', 'categories'],
    }, 'skip', '/tmp/test-export.zip')
    await act(async () => { reject(new Error(failure.error)) })
    expect(screen.getByText('Import progress')).toBeVisible()
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it('resets replacement mode and collection choices when the source changes', async () => {
    renderModal({ databaseName: 'db1' })
    await choose()
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'db2' } })
    expect(screen.getByLabelText('Keep Existing (Skip)')).toBeChecked()
    expect(screen.queryByText('orders')).not.toBeInTheDocument()
    expect(screen.getByLabelText('products')).toBeChecked()
    fireEvent.click(button('Preview Changes'))
    await screen.findByText('Will Insert')
    expect(mockDryRunImportCollections).toHaveBeenCalledWith('conn1', 'db1', {
      sourceDatabase: 'db2', collections: ['products', 'categories'], mode: 'skip', filePath: '/tmp/test-export.zip',
    })
  })

  it('handles promise and event completion once and keeps the first report intact', async () => {
    const onComplete = vi.fn()
    mockDryRunImport.mockResolvedValue(result)
    mockImportDatabases.mockResolvedValue(result)
    renderModal({ onComplete })
    await choose()
    fireEvent.click(button('Preview Changes'))
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }))
    await screen.findByText('Import Complete')
    act(() => emitEvent('import:complete', { ...result, documentsInserted: 999 }))
    expect(screen.queryByText('999')).not.toBeInTheDocument()
    expect(screen.getByText('12')).toBeVisible()
    expect(onComplete).toHaveBeenCalledOnce()
  })
})
