import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotificationProvider } from './NotificationContext'
import { useConnection, ConnectionContextValue } from './contexts/ConnectionContext'
import IndexView, { MongoIndex } from './IndexView'

// Mock the ConnectionContext
vi.mock('./contexts/ConnectionContext', async () => {
  const actual = await vi.importActual('./contexts/ConnectionContext')
  return {
    ...actual,
    useConnection: vi.fn(),
  }
})

// Type for mocked useConnection
const mockedUseConnection = useConnection as Mock

// Mock the go object with dynamic implementation
let mockListIndexes: Mock
let mockCreateIndex: Mock
let mockDropIndex: Mock

interface DefaultConnectionContext {
  activeConnections: string[]
  connectingIds: Set<string>
  connect: Mock
  getConnectionById: Mock
}

const defaultConnectionContext: DefaultConnectionContext = {
  activeConnections: ['conn1'],
  connectingIds: new Set(),
  connect: vi.fn(),
  getConnectionById: vi.fn(() => ({ name: 'Test connection' })),
}

beforeEach(() => {
  mockListIndexes = vi.fn()
  mockCreateIndex = vi.fn()
  mockDropIndex = vi.fn()
  // Use window.go from the test setup and override specific methods
  if (window.go?.main?.App) {
    window.go.main.App.ListIndexes = mockListIndexes
    window.go.main.App.CreateIndex = mockCreateIndex
    window.go.main.App.DropIndex = mockDropIndex
  }
  mockedUseConnection.mockReturnValue(defaultConnectionContext as unknown as ConnectionContextValue)
})

afterEach(() => {
  vi.clearAllMocks()
})

const renderWithProvider = (component: React.ReactElement): ReturnType<typeof render> => {
  return render(<NotificationProvider>{component}</NotificationProvider>)
}

describe('IndexView', () => {
  const defaultProps = {
    connectionId: 'conn1',
    database: 'testdb',
    collection: 'testcoll',
  }

  const mockIndexes: MongoIndex[] = [
    {
      name: '_id_',
      keys: { _id: 1 },
      unique: false,
      sparse: false,
      ttl: 0,
      size: 4096,
      usageCount: 100,
    },
    {
      name: 'email_1',
      keys: { email: 1 },
      unique: true,
      sparse: false,
      ttl: 0,
      size: 8192,
      usageCount: 50,
    },
    {
      name: 'createdAt_1',
      keys: { createdAt: -1 },
      unique: false,
      sparse: true,
      ttl: 3600,
      size: 2048,
      usageCount: 25,
    },
  ]

  describe('loading state', () => {
    it('displays loading spinner while loading indexes', () => {
      mockListIndexes.mockImplementation(() => new Promise(() => {})) // Never resolves
      renderWithProvider(<IndexView {...defaultProps} />)

      expect(document.querySelector('.animate-spin')).toBeInTheDocument()
    })
  })

  describe('not connected state', () => {
    it('displays connect button when not connected', () => {
      mockedUseConnection.mockReturnValue({
        ...defaultConnectionContext,
        activeConnections: [],
      } as unknown as ConnectionContextValue)
      renderWithProvider(<IndexView {...defaultProps} />)

      expect(screen.getByText('Not connected to database')).toBeInTheDocument()
      expect(screen.getByText('Connect')).toBeInTheDocument()
    })

    it('calls connect when Connect button is clicked', () => {
      const mockConnect = vi.fn()
      mockedUseConnection.mockReturnValue({
        ...defaultConnectionContext,
        activeConnections: [],
        connect: mockConnect,
      } as unknown as ConnectionContextValue)
      renderWithProvider(<IndexView {...defaultProps} />)

      fireEvent.click(screen.getByText('Connect'))
      expect(mockConnect).toHaveBeenCalledWith('conn1')
    })
  })

  describe('connecting state', () => {
    it('displays connecting message', () => {
      mockedUseConnection.mockReturnValue({
        ...defaultConnectionContext,
        connectingIds: new Set(['conn1']),
      } as unknown as ConnectionContextValue)
      renderWithProvider(<IndexView {...defaultProps} />)

      expect(screen.getByText('Connecting to database...')).toBeInTheDocument()
    })
  })

  describe('header', () => {
    it('displays Index Manager header', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      expect(await screen.findByText('3 indexes')).toBeInTheDocument()
      expect(screen.getByText('Index Manager')).toBeInTheDocument()
      expect(screen.getByText('testdb.testcoll')).toBeInTheDocument()
    })

    it('displays Create Index button', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Create Index')).toBeInTheDocument()
      })
    })

    it('displays Refresh button', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByTitle('Refresh indexes')).toBeInTheDocument()
      })
    })
  })

  describe('index list', () => {
    it('displays all indexes', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('_id_')).toBeInTheDocument()
        expect(screen.getByText('email_1')).toBeInTheDocument()
        expect(screen.getByText('createdAt_1')).toBeInTheDocument()
      })
    })

    it('displays unique badge for unique indexes', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('unique')).toBeInTheDocument()
      })
    })

    it('displays sparse badge for sparse indexes', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('sparse')).toBeInTheDocument()
      })
    })

    it('displays TTL badge for TTL indexes', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('TTL: 3600s')).toBeInTheDocument()
      })
    })

    it('displays default badge for _id index', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('default')).toBeInTheDocument()
      })
    })

    it('displays empty state when no indexes', async () => {
      mockListIndexes.mockResolvedValue([])
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('No indexes found')).toBeInTheDocument()
      })
    })
  })

  describe('error handling', () => {
    it('displays error message when loading fails', async () => {
      mockListIndexes.mockRejectedValue(new Error('Connection failed'))
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Connection failed')).toBeInTheDocument()
      })
    })

    it('displays retry button on error', async () => {
      mockListIndexes.mockRejectedValue(new Error('Failed'))
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Retry')).toBeInTheDocument()
      })
    })

    it('retries loading when Retry button is clicked', async () => {
      mockListIndexes.mockRejectedValueOnce(new Error('Failed'))
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Retry')).toBeInTheDocument()
      })

      mockListIndexes.mockResolvedValue(mockIndexes)
      fireEvent.click(screen.getByText('Retry'))

      await waitFor(() => {
        expect(screen.getByText('_id_')).toBeInTheDocument()
      })
    })
  })

  describe('expand/collapse', () => {
    it('expands index details when clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('email_1')).toBeInTheDocument()
      })

      // Click to expand
      const indexCard = screen.getByRole('button', { name: 'email_1' })
      fireEvent.click(indexCard)
      expect(indexCard).toHaveAttribute('aria-expanded', 'true')

      // Should show expanded details
      await waitFor(() => {
        expect(screen.getByText('Index Keys')).toBeInTheDocument()
        expect(screen.getByText('Configuration')).toBeInTheDocument()
        expect(screen.getByText('Statistics')).toBeInTheDocument()
      })
    })
  })

  describe('copy index details', () => {
    it('displays copy button for each index', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        const copyButtons = screen.getAllByTitle('Copy index details')
        expect(copyButtons).toHaveLength(3) // All 3 indexes
      })
    })

    it('copies index details to clipboard when copy button is clicked', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined)
      Object.assign(navigator, {
        clipboard: {
          writeText: writeTextMock,
        },
      })

      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('email_1')).toBeInTheDocument()
      })

      // Click copy button for email_1 index
      const copyButtons = screen.getAllByTitle('Copy index details')
      fireEvent.click(copyButtons[1]) // email_1 is second index

      await waitFor(() => {
        expect(writeTextMock).toHaveBeenCalled()
      })

      // Verify the copied text includes index info
      const copiedText = writeTextMock.mock.calls[0][0] as string
      expect(copiedText).toContain('Index: email_1')
      expect(copiedText).toContain('testdb.testcoll')
      expect(copiedText).toContain('email: 1 (ASC)')
      expect(copiedText).toContain('Unique: Yes')
    })

    it('shows Copied! feedback after successful copy', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined)
      Object.assign(navigator, {
        clipboard: {
          writeText: writeTextMock,
        },
      })

      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('email_1')).toBeInTheDocument()
      })

      const copyButtons = screen.getAllByTitle('Copy index details')
      fireEvent.click(copyButtons[1])

      await waitFor(() => {
        expect(screen.getByTitle('Copied!')).toBeInTheDocument()
      })
    })
  })

  describe('delete index', () => {
    it('does not show delete button for _id index', async () => {
      mockListIndexes.mockResolvedValue([mockIndexes[0]]) // Only _id_ index
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('_id_')).toBeInTheDocument()
      })

      expect(screen.queryByTitle('Drop index')).not.toBeInTheDocument()
    })

    it('shows delete button for non-default indexes', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        const deleteButtons = screen.getAllByTitle('Drop index')
        expect(deleteButtons).toHaveLength(2) // email_1 and createdAt_1
      })
    })

    it('shows confirmation dialog when delete button is clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('email_1')).toBeInTheDocument()
      })

      const deleteButtons = screen.getAllByTitle('Drop index')
      fireEvent.click(deleteButtons[0])

      await waitFor(() => {
        expect(screen.getByText('Drop Index?')).toBeInTheDocument()
      })
      // Verify the confirmation message mentions the index name
      expect(
        screen.getByText(/Are you sure you want to drop the index "email_1"/)
      ).toBeInTheDocument()
    })
  })

  describe('create index form', () => {
    it('shows create form when Create Index button is clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Create Index')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Create Index'))

      await waitFor(() => {
        expect(screen.getByText('Index Keys')).toBeInTheDocument()
        expect(screen.getByPlaceholderText('field.path')).toBeInTheDocument()
        expect(screen.getByText('Unique')).toBeInTheDocument()
        expect(screen.getByText('Sparse')).toBeInTheDocument()
        expect(screen.getByText('Background')).toBeInTheDocument()
      })
    })

    it('hides create form when Hide Form button is clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Create Index')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Create Index'))

      await waitFor(() => {
        expect(screen.getByText('Hide Form')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Hide Form'))

      await waitFor(() => {
        expect(screen.getByText('Create Index')).toBeInTheDocument()
      })
    })

    it('hides create form when Cancel button is clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('Create Index')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Create Index'))

      await waitFor(() => {
        expect(screen.getByText('Cancel')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Cancel'))

      await waitFor(() => {
        expect(screen.queryByPlaceholderText('field.path')).not.toBeInTheDocument()
      })
    })
  })

  describe('refresh', () => {
    it('reloads indexes when refresh button is clicked', async () => {
      mockListIndexes.mockResolvedValue(mockIndexes)
      renderWithProvider(<IndexView {...defaultProps} />)

      await waitFor(() => {
        expect(screen.getByText('_id_')).toBeInTheDocument()
      })

      expect(mockListIndexes).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByTitle('Refresh indexes'))

      await waitFor(() => {
        expect(mockListIndexes).toHaveBeenCalledTimes(2)
      })
    })
  })
})

describe('Index order and write controls', () => {
  const target = { connectionId: 'conn1', database: 'warehouse', collection: 'stock' }
  const index: MongoIndex = {
    name: 'stock_1', keys: { stock: 1 }, sparse: false, unique: false, size: 0,
  }

  function list(connection = {}) {
    mockedUseConnection.mockReturnValue({
      ...defaultConnectionContext,
      getConnectionById: () => ({ name: 'Dev store', ...connection }),
    })
    mockListIndexes.mockResolvedValue([index])
    renderWithProvider(<IndexView {...target}/>)
    return screen.findByText('stock_1')
  }

  async function form() {
    await list()
    fireEvent.click(screen.getByRole('button', { name: 'Create Index' }))
    return within(screen.getByRole('form', { name: 'Create index' }))
  }

  it('creates compound indexes in the displayed order with arbitrary own keys and all options', async () => {
    const user = userEvent.setup()
    const inputs = await form()
    const first = inputs.getByRole('textbox', { name: 'Field 1' })
    expect(first).toHaveFocus()
    await user.type(first, 'warehouse.code')
    await user.selectOptions(inputs.getByRole('combobox', { name: 'Direction 1' }), '-1')
    await user.click(inputs.getByRole('button', { name: 'Add key' }))
    await user.type(inputs.getByRole('textbox', { name: 'Field 2' }), '2')
    await user.click(inputs.getByRole('button', { name: 'Add key' }))
    await user.type(inputs.getByRole('textbox', { name: 'Field 3' }), '__proto__')
    await user.click(inputs.getByRole('button', { name: 'Move key 3 up' }))
    expect(inputs.getByRole('textbox', { name: 'Field 2' })).toHaveValue('__proto__')
    await user.type(inputs.getByPlaceholderText('Auto-generated if empty'), 'preserve-order')
    for (const name of ['Unique', 'Sparse', 'Background']) {
      await user.click(inputs.getByRole('checkbox', { name }))
    }
    await user.click(inputs.getByRole('button', { name: 'Create Index' }))
    expect(mockCreateIndex).toHaveBeenCalledWith('conn1', 'warehouse', 'stock',
      { 'warehouse.code': -1, ['__proto__']: 1, '2': 1 },
      {
        keyOrder: ['warehouse.code', '__proto__', '2'],
        unique: true, sparse: true, background: false, name: 'preserve-order', expireAfterSeconds: 0,
      })
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create Index' })).toHaveFocus()
    expect(mockListIndexes).toHaveBeenCalledTimes(2)
  })

  it('blocks duplicates, blank fields, fractional or oversized TTLs and compound expiration', async () => {
    const inputs = await form()
    const create = inputs.getByRole('button', { name: 'Create Index' })
    const ttl = inputs.getByRole('spinbutton', { name: 'TTL (seconds)' })
    expect(create).toBeDisabled()
    fireEvent.change(inputs.getByLabelText('Field 1'), { target: { value: 'expiresAt' } })
    fireEvent.click(inputs.getByText('Add key'))
    expect(create).toBeDisabled()
    fireEvent.change(inputs.getByLabelText('Field 2'), { target: { value: 'expiresAt' } })
    expect(inputs.getByRole('alert')).toHaveTextContent('appears more than once')
    expect(create).toBeDisabled()
    fireEvent.change(inputs.getByLabelText('Field 2'), { target: { value: 'tenant' } })
    expect(create).toBeEnabled()
    fireEvent.change(ttl, { target: { value: '60' } })
    expect(inputs.getByRole('alert')).toHaveTextContent('single date field')
    expect(create).toBeDisabled()
    fireEvent.click(inputs.getByRole('button', { name: 'Remove key 2' }))
    for (const value of ['-1', '0.9', '2147483648']) {
      fireEvent.change(ttl, { target: { value } })
      expect(create).toBeDisabled()
    }
    expect(mockCreateIndex).not.toHaveBeenCalled()
    fireEvent.change(ttl, { target: { value: '3600' } })
    expect(ttl).toHaveAccessibleDescription(/deletes expired documents automatically/)
    fireEvent.click(create)
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
    expect(mockCreateIndex).toHaveBeenCalledWith('conn1', 'warehouse', 'stock', { expiresAt: 1 },
      expect.objectContaining({ keyOrder: ['expiresAt'], expireAfterSeconds: 3600, background: true }))
  })

  it('retains a failed draft and returns focus to the opener on Escape', async () => {
    const inputs = await form()
    mockCreateIndex.mockRejectedValueOnce(new Error('Duplicate values'))
    fireEvent.change(inputs.getByLabelText('Field 1'), { target: { value: 'key' } })
    fireEvent.click(inputs.getByRole('button', { name: 'Create Index' }))
    expect(await inputs.findByRole('alert')).toHaveTextContent('Duplicate values')
    expect(inputs.getByLabelText('Field 1')).toHaveValue('key')
    fireEvent.keyDown(inputs.getByLabelText('Field 1'), { key: 'Escape' })
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create Index' })).toHaveFocus()
  })

  it('retains inspection and copy actions while withholding writes on read-only connections', async () => {
    await list({ readOnly: true })
    expect(screen.queryByText('Create Index')).toBeNull()
    expect(screen.queryByTitle('Drop index')).toBeNull()
    expect(screen.getByTitle('Copy index details')).toBeEnabled()
    expect(screen.getByTitle('Refresh indexes')).toBeEnabled()
  })

  it('names the target and requires both confirmation and the configured delay before dropping', async () => {
    await list({ requireDeleteConfirmation: true, destructiveDelay: 2 })
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByTitle('Drop index'))
      const dialog = within(screen.getByRole('alertdialog'))
      const drop = dialog.getByRole('button', { name: 'Drop Index' })
      expect(dialog.getByText('Dev store · warehouse.stock')).toBeVisible()
      expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus()
      expect(drop).toBeDisabled()
      fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'DELETE' } })
      expect(drop).toBeDisabled()
      act(() => vi.advanceTimersByTime(2000))
      expect(drop).toBeEnabled()
      fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'delete' } })
      expect(drop).toBeDisabled()
      expect(mockDropIndex).not.toHaveBeenCalled()
      fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'DELETE' } })
      await act(async () => { fireEvent.click(drop) })
      expect(mockDropIndex).toHaveBeenCalledWith('conn1', 'warehouse', 'stock', 'stock_1')
      expect(mockListIndexes).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('displays and copies BSON key order, special keys, zero TTL and missing statistics', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText')
    mockListIndexes.mockResolvedValue([{
      ...index, keys: { z: -1, 3: 1, coordinates: 0 }, keyOrder: ['z', 'coordinates', '3'],
      keyTypes: { coordinates: '2dsphere' }, hasTTL: true, sizeUnavailable: true, usageAvailable: true,
      version: 2, partialFilterExpression: { active: true },
    }])
    renderWithProvider(<IndexView {...target}/>)
    await user.click(await screen.findByRole('button', { name: 'stock_1' }))
    expect(screen.getByText('TTL: 0s')).toBeVisible()
    expect(screen.getByText('0 ops')).toBeVisible()
    expect(screen.getByText('Unavailable')).toBeVisible()
    expect(screen.getByText('Partial Filter Expression')).toBeVisible()
    expect(screen.getByText('Index Keys').parentElement).toHaveTextContent('zDESC (-1)coordinates2dsphere3ASC (1)')
    await user.click(screen.getByTitle('Copy index details'))
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('z: -1 (DESC)\n  coordinates: 2dsphere\n  3: 1 (ASC)'))
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('TTL: 0 seconds'))
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('Usage: 0 ops'))
  })
})
