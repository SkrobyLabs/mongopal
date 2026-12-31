import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SavedQueriesDropdown, { SavedQueriesDropdownProps, getSavedQueryEditorState } from './SavedQueriesDropdown'
import { NotificationProvider } from './NotificationContext'
import { ReactElement } from 'react'
import type { SavedQuery } from '../types/wails.d'

const renderWithProvider = (ui: ReactElement): ReturnType<typeof render> => {
  return render(<NotificationProvider>{ui}</NotificationProvider>)
}

describe('SavedQueriesDropdown', () => {
  const defaultProps: SavedQueriesDropdownProps = {
    connectionId: 'conn-123',
    database: 'testdb',
    collection: 'users',
    onSelectQuery: vi.fn(),
    onManageQueries: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.go!.main!.App!.ListSavedQueries!).mockResolvedValue([])
  })

  it('renders the Saved button', async () => {
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)
    expect(await screen.findByRole('button', { name: 'Saved queries' })).toBeInTheDocument()
    expect(screen.getByText('Saved')).toBeInTheDocument()
  })

  it('has bookmark icon', async () => {
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)
    // Check SVG is present
    const button = await screen.findByRole('button', { name: 'Saved queries' })
    expect(button.querySelector('svg')).toBeInTheDocument()
  })

  it('keeps the latest saved queries when the initial load returns after a refresh', async () => {
    const user = userEvent.setup()
    let finish!: (rows: SavedQuery[]) => void
    const current: SavedQuery = {
      id: 'current', name: 'Current query', connectionId: 'conn-123', database: 'testdb',
      collection: 'users', query: '{}', createdAt: '', updatedAt: '',
    }
    vi.mocked(window.go!.main!.App!.ListSavedQueries!)
      .mockReturnValueOnce(new Promise<SavedQuery[]>(resolve => { finish = resolve }))
      .mockResolvedValueOnce([current])
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)

    await user.click(screen.getByRole('button', { name: 'Saved queries' }))
    expect(await screen.findByRole('button', { name: /^Current query/ })).toBeVisible()
    await act(async () => { finish([]) })
    expect(screen.getByRole('button', { name: /^Current query/ })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Saved 1 query' })).toBeVisible()
  })

  it('opens dropdown when clicked', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)

    const button = screen.getByRole('button')
    await user.click(button)

    await waitFor(() => {
      expect(screen.getByText('Saved Queries')).toBeInTheDocument()
    })
  })

  it('shows Manage All link in dropdown', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)

    const button = screen.getByRole('button')
    await user.click(button)

    await waitFor(() => {
      expect(screen.getByText('Manage All')).toBeInTheDocument()
    })
  })

  it('calls onManageQueries when Manage All is clicked', async () => {
    const user = userEvent.setup()
    const onManageQueries = vi.fn()
    renderWithProvider(
      <SavedQueriesDropdown {...defaultProps} onManageQueries={onManageQueries} />
    )

    const button = screen.getByRole('button')
    await user.click(button)

    await waitFor(() => {
      expect(screen.getByText('Manage All')).toBeInTheDocument()
    })

    await user.click(screen.getByText('Manage All'))

    expect(onManageQueries).toHaveBeenCalled()
  })

  it('shows help text in dropdown footer', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)

    const button = screen.getByRole('button')
    await user.click(button)

    await waitFor(() => {
      expect(screen.getByText('Load into editor, then Run when ready')).toBeInTheDocument()
    })
  })

  it('closes dropdown when toggle button is clicked again', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} />)

    const button = screen.getByRole('button')

    // Open
    await user.click(button)
    await waitFor(() => {
      expect(screen.getByText('Saved Queries')).toBeInTheDocument()
    })

    // Close
    await user.click(button)
    await waitFor(() => {
      expect(screen.queryByText('Saved Queries')).not.toBeInTheDocument()
    })
  })

  it('closes dropdown on click outside', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <div>
        <div data-testid="outside">Outside</div>
        <SavedQueriesDropdown {...defaultProps} />
      </div>
    )

    // Open dropdown
    const button = screen.getByRole('button')
    await user.click(button)

    await waitFor(() => {
      expect(screen.getByText('Saved Queries')).toBeInTheDocument()
    })

    // Click outside
    await user.click(screen.getByTestId('outside'))

    await waitFor(() => {
      expect(screen.queryByText('Saved Queries')).not.toBeInTheDocument()
    })
  })
  it.each([
    { query: '{"active":true}', expected: 'db.getCollection("users").find({"active":true})', mode: 'mongo' as const },
    { query: '  db.users.find({}).sort({age:-1}).limit(5)\n', formatVersion: 1, queryMode: 'mongo' as const, mode: 'mongo' as const },
    { query: '  SELECT name FROM users ORDER BY age DESC LIMIT 5\n', formatVersion: 1, queryMode: 'sql' as const, mode: 'sql' as const },
  ])('loads $mode saved text without executing', async entry => {
    const saved: SavedQuery = { id: 'saved', name: 'Stored query', connectionId: 'conn-123', database: 'testdb', collection: 'users', createdAt: '', updatedAt: '', ...entry }
    vi.mocked(window.go!.main!.App!.ListSavedQueries!).mockResolvedValue([saved])
    const onSelectQuery = vi.fn()
    const user = userEvent.setup()
    renderWithProvider(<SavedQueriesDropdown {...defaultProps} onSelectQuery={onSelectQuery} />)
    await user.click(screen.getByRole('button'))
    const choice = await screen.findByRole('button', { name: /^Stored query/ })
    expect(choice).toHaveTextContent(entry.mode === 'sql' ? 'SQL' : 'MongoDB')
    expect(choice).toHaveTextContent('testdb.users')
    await user.click(choice)
    expect(onSelectQuery).toHaveBeenCalledWith(saved)
    expect(getSavedQueryEditorState(onSelectQuery.mock.calls[0][0])).toEqual({ text: entry.expected ?? entry.query, mode: entry.mode })
    expect(window.go!.main!.App!.FindDocuments).not.toHaveBeenCalled()
  })

})
