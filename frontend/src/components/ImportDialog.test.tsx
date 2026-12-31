import { useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest'
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { NotificationProvider } from './NotificationContext'
import { ExportQueueProvider } from './contexts/ExportQueueContext'
import ExportManager from './ExportManager'
import ImportDialog, { type ImportDialogProps } from './ImportDialog'

// Event handlers storage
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
let mockGetImportFilePath: Mock
let mockDetectFileFormat: Mock
let mockPreviewJSONFile: Mock
let mockPreviewCSVFile: Mock
let mockImportJSON: Mock
let mockDryRunImportJSON: Mock
let mockImportCSV: Mock
let mockDryRunImportCSV: Mock
let mockCancelImport: Mock
let mockPauseImport: Mock
let mockResumeImport: Mock
let mockListDatabases: Mock
let mockListCollections: Mock
let mockCheckToolAvailability: Mock
let mockImportWithMongorestore: Mock
let mockGetBSONImportDirPath: Mock
let mockScanImportDir: Mock
let mockPreviewArchive: Mock

const makeArchivePreview = () => ({
  databases: [
    {
      name: 'testdb',
      collections: [
        { name: 'users', documents: 1000 },
        { name: 'orders', documents: 500 },
      ],
    },
    {
      name: 'analytics',
      collections: [
        { name: 'events', documents: 2000 },
      ],
    },
  ],
})

const makeImportResult = (overrides = {}) => ({
  databases: [{ name: 'testdb', collections: [{ name: 'users', documentsInserted: 1000, documentsSkipped: 0 }] }],
  documentsInserted: 1000,
  documentsSkipped: 0,
  documentsFailed: 0,
  errors: [],
  ...overrides,
})

const makeJSONPreview = () => ({
  filePath: '/tmp/data.json',
  format: 'jsonarray' as const,
  documentCount: 100,
  fileSize: 5000,
  sampleDoc: '{"_id": "1", "name": "test"}',
})

const makeCSVPreview = () => ({
  filePath: '/tmp/data.csv',
  headers: ['name', 'email'],
  sampleRows: [['Alice', 'alice@test.com'], ['Bob', 'bob@test.com']],
  totalRows: 50,
  fileSize: 2000,
  delimiter: ',',
})

beforeEach(() => {
  Object.keys(eventHandlerMap).forEach(key => delete eventHandlerMap[key])

  mockGetImportFilePath = vi.fn().mockResolvedValue('/tmp/data.json')
  mockDetectFileFormat = vi.fn().mockResolvedValue('ndjson')
  mockPreviewJSONFile = vi.fn().mockResolvedValue(makeJSONPreview())
  mockPreviewCSVFile = vi.fn().mockResolvedValue(makeCSVPreview())
  mockImportJSON = vi.fn().mockResolvedValue(makeImportResult())
  mockDryRunImportJSON = vi.fn().mockResolvedValue(makeImportResult())
  mockImportCSV = vi.fn().mockResolvedValue(makeImportResult())
  mockDryRunImportCSV = vi.fn().mockResolvedValue(makeImportResult())
  mockCancelImport = vi.fn()
  mockPauseImport = vi.fn()
  mockResumeImport = vi.fn()
  mockListDatabases = vi.fn().mockResolvedValue([{ name: 'testdb' }, { name: 'other' }])
  mockListCollections = vi.fn().mockResolvedValue([{ name: 'users', count: 100 }, { name: 'orders', count: 50 }])
  mockCheckToolAvailability = vi.fn().mockResolvedValue({ mongodump: true, mongorestore: true })
  mockImportWithMongorestore = vi.fn().mockResolvedValue(makeImportResult())
  mockGetBSONImportDirPath = vi.fn().mockResolvedValue('/tmp/dump')
  mockScanImportDir = vi.fn().mockResolvedValue([
    { name: 'testdb.archive', size: 1024000 },
    { name: 'analytics.archive', size: 512000 },
  ])
  mockPreviewArchive = vi.fn().mockImplementation((_connId: string, path: string) => {
    if (path.includes('testdb')) {
      return Promise.resolve({
        databases: [{ name: 'testdb', collections: [{ name: 'users', documents: 1000 }, { name: 'orders', documents: 500 }] }],
      })
    }
    if (path.includes('analytics')) {
      return Promise.resolve({
        databases: [{ name: 'analytics', collections: [{ name: 'events', documents: 2000 }] }],
      })
    }
    return Promise.resolve(makeArchivePreview())
  })

  ;(window as unknown as { go: unknown }).go = {
    main: {
      App: {
        GetImportFilePath: mockGetImportFilePath,
        DetectFileFormat: mockDetectFileFormat,
        PreviewJSONFile: mockPreviewJSONFile,
        PreviewCSVFile: mockPreviewCSVFile,
        ImportJSON: mockImportJSON,
        DryRunImportJSON: mockDryRunImportJSON,
        ImportCSV: mockImportCSV,
        DryRunImportCSV: mockDryRunImportCSV,
        CancelImport: mockCancelImport,
        PauseImport: mockPauseImport,
        ResumeImport: mockResumeImport,
        ListDatabases: mockListDatabases,
        ListCollections: mockListCollections,
        CheckToolAvailability: mockCheckToolAvailability,
        ImportWithMongorestore: mockImportWithMongorestore,
        GetBSONImportDirPath: mockGetBSONImportDirPath,
        ScanImportDir: mockScanImportDir,
        PreviewArchive: mockPreviewArchive,
      },
    },
  }
})

afterEach(() => {
  vi.clearAllMocks()
  delete (window as unknown as { go?: unknown }).go
})

const renderDialog = (props: Partial<ImportDialogProps> = {}) => {
  const defaultProps = {
    open: true,
    connectionId: 'conn1',
    connectionName: 'Test Connection',
    onClose: vi.fn(),
    ...props,
  }

  return {
    ...render(
      <NotificationProvider>
        <ExportQueueProvider>
          <ImportDialog {...defaultProps} />
        </ExportQueueProvider>
      </NotificationProvider>
    ),
    onClose: defaultProps.onClose,
  }
}

const ImportTransferHarness = (): React.ReactElement => {
  const [open, setOpen] = useState(true)

  return (
    <NotificationProvider>
      <ExportQueueProvider>
        <ImportDialog
          open={open}
          connectionId="conn1"
          connectionName="Test Connection"
          onClose={() => setOpen(false)}
          onHide={() => setOpen(false)}
          onShow={() => setOpen(true)}
        />
        <ExportManager />
      </ExportQueueProvider>
    </NotificationProvider>
  )
}

describe('ImportDialog', () => {
  describe('initial state', () => {
    it('renders the select step with file selection options', async () => {
      renderDialog()
      await screen.findByText('Select Folder...')
      expect(screen.getByText('Import')).toBeInTheDocument()
      expect(screen.getByText('Choose File...')).toBeInTheDocument()
    })

    it('shows mongorestore folder option when tools available', async () => {
      renderDialog()
      await waitFor(() => {
        expect(screen.getByText('Select Folder...')).toBeInTheDocument()
      })
    })

    it('does not show folder option when mongorestore unavailable', async () => {
      mockCheckToolAvailability.mockResolvedValue({ mongodump: false, mongorestore: false })
      renderDialog()
      await screen.findByText('BSON archives require mongorestore.')
      expect(screen.queryByText('Select Folder...')).not.toBeInTheDocument()
    })

    it('closes on Cancel click', async () => {
      const { onClose } = renderDialog()
      await screen.findByText('Select Folder...')
      fireEvent.click(screen.getByText('Cancel'))
      expect(onClose).toHaveBeenCalled()
    })

    it('closes on Escape key', async () => {
      const { onClose } = renderDialog()
      await screen.findByText('Select Folder...')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).toHaveBeenCalled()
    })

    it('ignores Escape while hidden', async () => {
      const { onClose } = renderDialog({ open: false })
      await act(async () => { await mockCheckToolAvailability.mock.results[0].value })
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).not.toHaveBeenCalled()
    })
  })

  describe('JSON import flow', () => {
    it('detects JSON and moves to configure step', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/data.json')
      mockDetectFileFormat.mockResolvedValue('ndjson')
      renderDialog()

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })

      await waitFor(() => {
        expect(screen.getByText('Target Database')).toBeInTheDocument()
        expect(screen.getByText('Target Collection')).toBeInTheDocument()
      })
    })

    it('delegates ZIP files to onZipDetected', async () => {
      const onZipDetected = vi.fn()
      const onClose = vi.fn()
      mockGetImportFilePath.mockResolvedValue('/tmp/export.zip')
      mockDetectFileFormat.mockResolvedValue('zip')
      renderDialog({ onZipDetected, onClose })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })

      await waitFor(() => {
        expect(onZipDetected).toHaveBeenCalledWith('/tmp/export.zip')
        expect(onClose).toHaveBeenCalled()
      })
    })
  })

  describe('BSON single archive flow', () => {
    const selectArchiveFile = async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())

      renderDialog()
      // Wait for tool availability check
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })

      // Wait for archive preview to load
      await waitFor(() => {
        expect(mockPreviewArchive).toHaveBeenCalledWith('conn1', '/tmp/dump.archive')
      })
      // Let the preview resolve
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })
    }

    it('loads archive preview and shows Next button', async () => {
      await selectArchiveFile()

      await waitFor(() => {
        expect(screen.getByText('Next')).toBeInTheDocument()
      })
    })

    it('navigates to bsonConfigure step on Next click', async () => {
      await selectArchiveFile()

      await waitFor(() => {
        expect(screen.getByText('Next')).toBeInTheDocument()
      })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Should show tree view with Select All / Deselect All
      expect(screen.getByText('Select All')).toBeInTheDocument()
      expect(screen.getByText('Deselect All')).toBeInTheDocument()
    })

    it('shows databases and collections in tree view', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Should show database names
      expect(screen.getByText('testdb')).toBeInTheDocument()
      expect(screen.getByText('analytics')).toBeInTheDocument()
    })

    it('pre-selects all databases and collections', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Should show full selection count
      expect(screen.getByText('3 collections in 2 databases')).toBeInTheDocument()
    })

    it('expands database to show collections', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Click on database name to expand
      fireEvent.click(screen.getByText('testdb'))

      // Should show collections
      expect(screen.getByText('users')).toBeInTheDocument()
      expect(screen.getByText('orders')).toBeInTheDocument()
    })

    it('deselects collection and updates count', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Expand testdb
      fireEvent.click(screen.getByText('testdb'))

      // Find and uncheck 'users' collection
      const usersCheckbox = screen.getByText('users').closest('label')?.querySelector('input[type="checkbox"]')
      expect(usersCheckbox).toBeTruthy()
      fireEvent.click(usersCheckbox!)

      // Count should update
      expect(screen.getByText('2 collections in 2 databases')).toBeInTheDocument()
    })

    it('deselects all collections in a database via database checkbox', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Find the testdb row's checkbox (the one next to the database name)
      const testdbRow = screen.getByText('testdb').closest('div[class*="flex items-center"]')
      const dbCheckbox = testdbRow?.querySelector('input[type="checkbox"]')
      expect(dbCheckbox).toBeTruthy()

      // Click to deselect entire database
      fireEvent.click(dbCheckbox!)

      // Count should update to only analytics
      expect(screen.getByText('1 collection in 1 database')).toBeInTheDocument()
    })

    it('Deselect All clears selection', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      fireEvent.click(screen.getByText('Deselect All'))
      expect(screen.getByText('0 collections in 0 databases')).toBeInTheDocument()

      // Import button should be disabled
      const importBtn = screen.getByRole('button', { name: 'Import' })
      expect(importBtn).toBeDisabled()
    })

    it('Select All restores full selection', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      fireEvent.click(screen.getByText('Deselect All'))
      fireEvent.click(screen.getByText('Select All'))
      expect(screen.getByText('3 collections in 2 databases')).toBeInTheDocument()
    })

    it('imports all selected with no nsInclude when fully selected', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      expect(mockImportWithMongorestore).toHaveBeenCalledWith('conn1', {
        inputPath: '/tmp/dump.archive',
        drop: false,
      })
    })

    it('passes nsInclude when partially selected', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Expand testdb and deselect 'orders'
      fireEvent.click(screen.getByText('testdb'))
      const ordersCheckbox = screen.getByText('orders').closest('label')?.querySelector('input[type="checkbox"]')
      fireEvent.click(ordersCheckbox!)

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      expect(mockImportWithMongorestore).toHaveBeenCalledWith('conn1', {
        inputPath: '/tmp/dump.archive',
        drop: false,
        nsInclude: expect.arrayContaining(['testdb.users', 'analytics.events']),
      })
      // Should NOT include testdb.orders
      const call = mockImportWithMongorestore.mock.calls[0][1]
      expect(call.nsInclude).not.toContain('testdb.orders')
    })

    it('Back button returns to select step', async () => {
      await selectArchiveFile()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      expect(screen.getByText('Select All')).toBeInTheDocument()

      fireEvent.click(screen.getByText('Back'))

      // Should be back on select step
      expect(screen.getByText('Choose File...')).toBeInTheDocument()
    })
  })

  describe('retained transfer details', () => {
    it('keeps BSON progress and partial results when reopened from Transfers', async () => {
      let resolveImport: (result: ReturnType<typeof makeImportResult>) => void = () => undefined
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockImplementationOnce(() => new Promise(resolve => {
        resolveImport = resolve
      }))

      render(<ImportTransferHarness />)

      await waitFor(() => expect(screen.getByText('Select Folder...')).toBeInTheDocument())

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await waitFor(() => expect(screen.getByText('Next')).toBeInTheDocument())

      fireEvent.click(screen.getByText('Next'))
      fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      await waitFor(() => expect(screen.getByText('Hide')).toBeInTheDocument())

      fireEvent.click(screen.getByText('Hide'))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await act(async () => {
        emitEvent('import:progress', { current: 25, total: 100, collection: 'users', phase: 'importing' })
      })

      fireEvent.click(screen.getByTitle('Transfer manager'))
      expect(screen.getByTitle('mongorestore (Test Connection)')).toBeInTheDocument()
      expect(screen.getByText('25 docs')).toBeInTheDocument()
      expect(screen.getAllByText('25%')).toHaveLength(2)

      fireEvent.click(screen.getByTitle('mongorestore (Test Connection)'))
      await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
      expect(screen.getAllByText('25%')).toHaveLength(2)

      await act(async () => {
        resolveImport(makeImportResult({ documentsInserted: 25, documentsFailed: 3, errors: ['invalid document'] }))
      })
      await waitFor(() => expect(screen.getByText('Import Completed with Errors')).toBeInTheDocument())
      expect(screen.getByText('25')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()

      fireEvent.click(screen.getByText('Done'))
      fireEvent.click(screen.getByTitle('Transfer manager'))
      fireEvent.click(screen.getByText('mongorestore (Test Connection)'))

      await waitFor(() => expect(screen.getByText('Import Completed with Errors')).toBeInTheDocument())
      expect(screen.getByText('25')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
    })
  })

  describe('BSON drop mode', () => {
    const goToBsonConfigure = async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())

      renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })
    }

    it('shows drop checkbox in bsonConfigure step', async () => {
      await goToBsonConfigure()
      expect(screen.getByText('Drop existing collections before import')).toBeInTheDocument()
    })

    it('shows confirmation dialog when drop is checked', async () => {
      await goToBsonConfigure()

      // Check the drop checkbox
      const dropCheckbox = screen.getByText('Drop existing collections before import').closest('label')?.querySelector('input[type="checkbox"]')
      fireEvent.click(dropCheckbox!)

      // Button should change to "Drop & Import"
      const importBtn = screen.getByRole('button', { name: 'Drop & Import' })
      expect(importBtn).toBeInTheDocument()

      // Click "Drop & Import" should show confirmation
      await act(async () => {
        fireEvent.click(importBtn)
      })

      expect(screen.getByText(/Selected collections will be/)).toBeInTheDocument()
    })

    it('confirms drop and starts import', async () => {
      await goToBsonConfigure()

      // Check drop
      const dropCheckbox = screen.getByText('Drop existing collections before import').closest('label')?.querySelector('input[type="checkbox"]')
      fireEvent.click(dropCheckbox!)

      // Click "Drop & Import"
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Drop & Import' }))
      })

      // Confirm in dialog — find the confirm button inside the ConfirmDialog
      const confirmButtons = screen.getAllByRole('button', { name: 'Drop & Import' })
      const dialogConfirm = confirmButtons[confirmButtons.length - 1]

      await act(async () => {
        fireEvent.click(dialogConfirm)
      })

      expect(mockImportWithMongorestore).toHaveBeenCalledWith('conn1', expect.objectContaining({
        drop: true,
      }))
    })

    it('shows warning text when drop is enabled', async () => {
      await goToBsonConfigure()

      const dropCheckbox = screen.getByText('Drop existing collections before import').closest('label')?.querySelector('input[type="checkbox"]')
      fireEvent.click(dropCheckbox!)

      expect(screen.getByText(/Target collections will be permanently deleted/)).toBeInTheDocument()
    })
  })

  describe('BSON directory flow', () => {
    const selectArchiveDirectory = async () => {
      renderDialog()
      // Wait for tool availability check
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Select Folder...'))
      })

      // Wait for scan and previews to resolve
      await act(async () => { await new Promise(r => setTimeout(r, 50)) })
    }

    it('shows archive files with checkboxes after folder selection', async () => {
      await selectArchiveDirectory()

      expect(screen.getByText('testdb.archive')).toBeInTheDocument()
      expect(screen.getByText('analytics.archive')).toBeInTheDocument()
    })

    it('pre-selects all archive files', async () => {
      await selectArchiveDirectory()

      expect(screen.getByText(/2 of 2 archive/)).toBeInTheDocument()
    })

    it('shows Next button for directory with archives', async () => {
      await selectArchiveDirectory()

      await waitFor(() => {
        expect(screen.getByText('Next')).toBeInTheDocument()
      })
    })

    it('aggregates tree from multiple archives', async () => {
      await selectArchiveDirectory()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Should show both databases from different archives
      expect(screen.getByText('testdb')).toBeInTheDocument()
      expect(screen.getByText('analytics')).toBeInTheDocument()
      expect(screen.getByText('3 collections in 2 databases')).toBeInTheDocument()
    })

    it('deselecting an archive file updates tree on Next', async () => {
      await selectArchiveDirectory()

      // Deselect analytics.archive
      const analyticsCheckbox = screen.getByText('analytics.archive').closest('label')?.querySelector('input[type="checkbox"]')
      fireEvent.click(analyticsCheckbox!)

      expect(screen.getByText(/1 of 2 archive/)).toBeInTheDocument()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      // Should only show testdb
      expect(screen.getByText('testdb')).toBeInTheDocument()
      expect(screen.queryByText('analytics')).not.toBeInTheDocument()
      expect(screen.getByText('2 collections in 1 database')).toBeInTheDocument()
    })

    it('passes files list when importing from directory', async () => {
      await selectArchiveDirectory()

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      expect(mockImportWithMongorestore).toHaveBeenCalledWith('conn1', expect.objectContaining({
        inputPath: '/tmp/dump',
        files: expect.arrayContaining(['testdb.archive', 'analytics.archive']),
      }))
    })

    it('Select All / Deselect All toggle archive files', async () => {
      await selectArchiveDirectory()

      // Click Deselect All for files
      const deselectButtons = screen.getAllByText('Deselect All')
      fireEvent.click(deselectButtons[0])

      expect(screen.getByText(/0 of 2 archive/)).toBeInTheDocument()

      // Click Select All for files
      const selectButtons = screen.getAllByText('Select All')
      fireEvent.click(selectButtons[0])

      expect(screen.getByText(/2 of 2 archive/)).toBeInTheDocument()
    })

    it('disables Next when no files selected', async () => {
      await selectArchiveDirectory()

      // Deselect all files
      const deselectButtons = screen.getAllByText('Deselect All')
      fireEvent.click(deselectButtons[0])

      const nextBtn = screen.getByText('Next')
      expect(nextBtn).toBeDisabled()
    })
  })

  describe('import progress and results', () => {
    const startBsonImport = async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockImplementation(() => new Promise(() => {})) // Never resolves

      renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })
    }

    it('shows importing step with progress', async () => {
      await startBsonImport()

      expect(screen.getByText(/Restoring from/)).toBeInTheDocument()
    })

    it('updates progress from events', async () => {
      await startBsonImport()

      act(() => {
        emitEvent('import:progress', { current: 500, total: 1000, collection: 'users', phase: 'importing' })
      })

      expect(screen.getByText('500 / 1,000 documents')).toBeInTheDocument()
      expect(screen.getByText('50%')).toBeInTheDocument()
    })

    it('shows done step on completion', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockResolvedValue(makeImportResult({ documentsInserted: 1500 }))

      renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      await waitFor(() => {
        expect(screen.getByText('Import Complete')).toBeInTheDocument()
        expect(screen.getByText('1,500')).toBeInTheDocument()
      })
    })

    it('shows error step on failure and retries to bsonConfigure', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockRejectedValue(new Error('Connection lost'))

      renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      await waitFor(() => {
        expect(screen.getByText('Import Failed')).toBeInTheDocument()
        expect(screen.getByText('Connection lost')).toBeInTheDocument()
      })

      // Retry should go to bsonConfigure
      fireEvent.click(screen.getByText('Retry'))
      expect(screen.getByText('Select All')).toBeInTheDocument()
    })

    it('handles cancellation', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockRejectedValue(new Error('import cancelled'))

      renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      await waitFor(() => {
        expect(screen.getByText('Import Cancelled')).toBeInTheDocument()
      })
    })
  })

  describe('CSV import flow', () => {
    it('detects CSV and moves to configure step', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/data.csv')
      mockDetectFileFormat.mockResolvedValue('csv')
      renderDialog()

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })

      await waitFor(() => {
        expect(screen.getByText('CSV')).toBeInTheDocument()
        expect(screen.getByText('Target Database')).toBeInTheDocument()
      })
    })
  })

  describe('does not close during active operations', () => {
    it('Escape does not close during importing', async () => {
      mockGetImportFilePath.mockResolvedValue('/tmp/dump.archive')
      mockDetectFileFormat.mockResolvedValue('archive')
      mockPreviewArchive.mockResolvedValue(makeArchivePreview())
      mockImportWithMongorestore.mockImplementation(() => new Promise(() => {}))

      const { onClose } = renderDialog()
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Choose File...'))
      })
      await act(async () => { await new Promise(r => setTimeout(r, 10)) })

      await act(async () => {
        fireEvent.click(screen.getByText('Next'))
      })

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))
      })

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).not.toHaveBeenCalled()
    })
  })
})

describe('Import safety and file options', () => {
  const button = (name: string) => screen.getByRole('button', { name })
  const choose = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Choose File...' }))
    fireEvent.change(await screen.findByLabelText('Target Collection'), { target: { value: 'users' } })
  }

  it.each([
    { readOnly: true, status: 'Read-only' },
    { connected: false, status: 'Disconnected' },
  ])('blocks files and folders when $status', async ({ status, ...access }) => {
    renderDialog(access)
    expect(screen.getByText(status)).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Select Folder...' })).toBeDisabled()
    expect(button('Choose File...')).toBeDisabled()
    fireEvent.click(button('Choose File...'))
    expect(mockGetImportFilePath).not.toHaveBeenCalled()
  })

  it('rescans a CSV for the selected delimiter and passes identical options to preview and import', async () => {
    mockGetImportFilePath.mockResolvedValue('/tmp/data.csv')
    mockDetectFileFormat.mockResolvedValue('csv')
    mockPreviewCSVFile.mockResolvedValueOnce(makeCSVPreview()).mockResolvedValueOnce({
      ...makeCSVPreview(), headers: ['sku', 'quantity'], sampleRows: [['BOX', '3']], totalRows: 1,
    })
    renderDialog({ databaseName: 'testdb', protection: { requireDeleteConfirmation: true } })
    await choose()
    fireEvent.change(screen.getByLabelText('Delimiter'), { target: { value: ';' } })
    expect(await screen.findByRole('columnheader', { name: 'sku' })).toBeVisible()
    expect(mockPreviewCSVFile).toHaveBeenLastCalledWith({ filePath: '/tmp/data.csv', delimiter: ';', maxRows: 10 })
    fireEvent.click(screen.getByLabelText('First row is header'))
    fireEvent.click(screen.getByLabelText('Infer types'))
    expect(screen.getByRole('columnheader', { name: 'field_0' })).toBeVisible()
    expect(screen.getByRole('cell', { name: 'sku' })).toBeVisible()
    expect(screen.getByText('2 rows')).toBeVisible()
    fireEvent.click(button('Preview Changes'))
    expect(await screen.findByText('Will Insert')).toBeVisible()
    expect(screen.getByText(/No data changed/)).toBeVisible()
    const options = { filePath: '/tmp/data.csv', delimiter: ';', hasHeaders: false, typeInference: false, mode: 'skip' }
    expect(mockDryRunImportCSV).toHaveBeenCalledWith('conn1', 'testdb', 'users', options)
    expect(mockImportCSV).not.toHaveBeenCalled()
    fireEvent.click(button('Import'))
    expect(await screen.findByText('Import Complete')).toBeVisible()
    expect(mockImportCSV).toHaveBeenCalledWith('conn1', 'testdb', 'users', options)
  })

  it('does not permit a cancelled JSON preview to authorize a later write', async () => {
    let resolvePreview!: (result: unknown) => void
    mockDryRunImportJSON.mockImplementation(() => new Promise(resolve => { resolvePreview = resolve }))
    renderDialog({ databaseName: 'testdb' })
    await choose()
    fireEvent.click(button('Preview Changes'))
    fireEvent.click(button('Cancel'))
    expect(mockCancelImport).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByLabelText('Target Collection'), { target: { value: 'orders' } })
    expect(button('Preview Changes')).toBeDisabled()
    await act(async () => resolvePreview(makeImportResult()))
    expect(button('Preview Changes')).toBeEnabled()
    expect(screen.queryByText('Will Insert')).not.toBeInTheDocument()
    expect(mockImportJSON).not.toHaveBeenCalled()
  })

  it('requires the configured DELETE prompt for replacement and shows the reviewed namespace and count', async () => {
    mockDryRunImportJSON.mockResolvedValue(makeImportResult({ documentsDropped: 374 }))
    renderDialog({ databaseName: 'testdb', protection: { requireDeleteConfirmation: true } })
    await choose()
    fireEvent.click(screen.getByLabelText('Override (Drop & Replace)'))
    fireEvent.click(button('Preview Changes'))
    fireEvent.click(await screen.findByRole('button', { name: 'Drop & Import' }))
    const modal = within(screen.getByRole('alertdialog'))
    expect(modal.getByText('testdb.users')).toBeVisible()
    expect(modal.getByText(/374 documents/)).toBeVisible()
    const confirm = modal.getByRole('button', { name: 'Drop & Import' })
    expect(confirm).toBeDisabled()
    fireEvent.change(modal.getByRole('textbox'), { target: { value: 'delete' } })
    expect(confirm).toBeDisabled()
    expect(mockImportJSON).not.toHaveBeenCalled()
    fireEvent.change(modal.getByRole('textbox'), { target: { value: 'DELETE' } })
    fireEvent.click(confirm)
    expect(await screen.findByText('Import Complete')).toBeVisible()
    expect(mockImportJSON).toHaveBeenCalledWith('conn1', 'testdb', 'users', { filePath: '/tmp/data.json', mode: 'override' })
  })

  it('requires successful scans for selected archives and limits destructive restore to the reviewed names', async () => {
    mockPreviewArchive.mockRejectedValueOnce(new Error('Corrupt archive'))
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Select Folder...' }))
    expect(await screen.findByText('Corrupt archive')).toBeVisible()
    expect(button('Next')).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'testdb.archive' }))
    fireEvent.click(button('Next'))
    expect(screen.getByText('1 collection in 1 database')).toBeVisible()
    fireEvent.click(screen.getByLabelText('Drop existing collections before import'))
    fireEvent.click(button('Drop & Import'))
    const modal = within(screen.getByRole('alertdialog'))
    expect(modal.getByText('analytics.events')).toBeVisible()
    expect(mockImportWithMongorestore).not.toHaveBeenCalled()
    fireEvent.click(modal.getByRole('button', { name: 'Drop & Import' }))
    expect(await screen.findByText('Import Complete')).toBeVisible()
    expect(mockImportWithMongorestore).toHaveBeenCalledWith('conn1', {
      inputPath: '/tmp/dump', drop: true, files: ['analytics.archive'], nsInclude: ['analytics.events'],
    })
  })

  it('limits concurrent native archive previews and stops scheduling when the source changes', async () => {
    mockScanImportDir.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ name: i + '.archive', size: 200 })))
    const pending: ((value: unknown) => void)[] = []
    mockPreviewArchive.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Select Folder...' }))
    await screen.findByText('9.archive')
    expect(mockPreviewArchive).toHaveBeenCalledTimes(2)
    expect(button('Next')).toBeDisabled()
    await act(async () => { pending[0](makeArchivePreview()) })
    expect(mockPreviewArchive).toHaveBeenCalledTimes(3)
    fireEvent.click(button('Choose File...'))
    await screen.findByText('data.json')
    await act(async () => { pending.slice(1).forEach(resolve => resolve(makeArchivePreview())) })
    expect(mockPreviewArchive).toHaveBeenCalledTimes(3)
    expect(screen.queryByText('9.archive')).not.toBeInTheDocument()
  })

  it('retains confirmed inserts when the native service rejects a later batch', async () => {
    const message = 'Document failed validation'
    const partialResult = makeImportResult({ documentsInserted: 27, documentsFailed: 1, errors: [message] })
    mockImportJSON.mockRejectedValue(Object.assign(new Error(message), { cause: { importFailure: { partialResult } } }))
    renderDialog({ databaseName: 'testdb' })
    await choose()
    fireEvent.click(button('Preview Changes'))
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }))
    expect(await screen.findByText('Import Completed with Errors')).toBeVisible()
    expect(screen.getByText('27')).toBeVisible()
    expect(screen.getByText(message)).toBeVisible()
    expect(mockImportJSON).toHaveBeenCalledOnce()
  })

  it('retains partial results with missing error arrays and masks connection URIs in diagnostics', async () => {
    mockImportJSON.mockResolvedValue(makeImportResult({
      errors: null,
      databases: [{ name: 'testdb', collections: [{ name: 'users', indexErrors: ['mongodb://user:password@host failed'] }] }],
    }))
    renderDialog({ databaseName: 'testdb' })
    await choose()
    fireEvent.click(button('Preview Changes'))
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }))
    expect(await screen.findByText('Import Completed with Errors')).toBeVisible()
    expect(screen.getByText(/testdb.users · \[MongoDB connection\] failed/)).toBeVisible()
    expect(screen.queryByText(/password/)).not.toBeInTheDocument()
  })
})
