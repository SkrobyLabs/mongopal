import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SaveQueryModal, { SaveQueryModalProps, ExistingQuery } from './SaveQueryModal'
import { NotificationProvider } from './NotificationContext'
import { ReactElement } from 'react'

const renderWithProvider = (ui: ReactElement): ReturnType<typeof render> => {
  return render(<NotificationProvider>{ui}</NotificationProvider>)
}

describe('SaveQueryModal', () => {
  const defaultProps: SaveQueryModalProps = {
    isOpen: true,
    onClose: vi.fn(),
    connectionId: 'conn-123',
    database: 'testdb',
    collection: 'users',
    query: '{"active": true}',
    onSaved: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders when isOpen is true', () => {
    renderWithProvider(<SaveQueryModal {...defaultProps} />)
    expect(screen.getByText('Save Query')).toBeInTheDocument()
    expect(screen.getByText('testdb > users')).toBeInTheDocument()
  })

  it('does not render when isOpen is false', () => {
    renderWithProvider(<SaveQueryModal {...defaultProps} isOpen={false} />)
    expect(screen.queryByText('Save Query')).not.toBeInTheDocument()
  })

  it('displays query preview', () => {
    renderWithProvider(<SaveQueryModal {...defaultProps} />)
    expect(screen.getByText('{"active": true}')).toBeInTheDocument()
  })

  it('validates name is required', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SaveQueryModal {...defaultProps} />)

    // Try to save without name
    const saveButton = screen.getByRole('button', { name: /save/i })
    expect(saveButton).toBeDisabled()

    // Type a name
    const nameInput = screen.getByPlaceholderText(/active users/i)
    await user.type(nameInput, 'My Query')

    expect(saveButton).toBeEnabled()
  })

  it('shows Update button when editing existing query', () => {
    const existingQuery: ExistingQuery = {
      id: 'existing-id',
      name: 'Existing Query',
      description: 'Existing description',
    }

    renderWithProvider(
      <SaveQueryModal {...defaultProps} existingQuery={existingQuery} />
    )

    expect(screen.getByText('Edit Saved Query')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Existing Query')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Existing description')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /update/i })).toBeInTheDocument()
  })

  it('calls onClose when Cancel is clicked', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderWithProvider(<SaveQueryModal {...defaultProps} onClose={onClose} />)

    const cancelButton = screen.getByRole('button', { name: /cancel/i })
    await user.click(cancelButton)

    expect(onClose).toHaveBeenCalled()
  })

  it('shows correct form labels', () => {
    renderWithProvider(<SaveQueryModal {...defaultProps} />)

    expect(screen.getByLabelText(/name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/description/i)).toBeInTheDocument()
  })

  it('has correct input maxlength', () => {
    renderWithProvider(<SaveQueryModal {...defaultProps} />)

    const nameInput = screen.getByPlaceholderText(/active users/i)
    expect(nameInput).toHaveAttribute('maxlength', '100')

    const descInput = screen.getByPlaceholderText(/users who logged in/i)
    expect(descInput).toHaveAttribute('maxlength', '500')
  })
  it.each([
    ['mongo', '  db.getCollection("users").find({active:true}, {name:1}).sort({name:-1}).limit(20)\n'],
    ['mongo', 'db.users.aggregate([{ $match: {active: true}}, {$group: {_id:"$team"}}])'],
    ['sql', "  SELECT name FROM users WHERE active = true ORDER BY name DESC LIMIT 20\n"],
  ] as const)('saves exact %s editor text and context', async (mode, query) => {
    const save = vi.mocked(window.go!.main!.App!.SaveQuery!)
    save.mockImplementation(async input => ({ ...input, id: 'saved', createdAt: '', updatedAt: '' }))
    const user = userEvent.setup()
    renderWithProvider(<SaveQueryModal {...defaultProps} query={query} queryMode={mode} />)
    await user.type(screen.getByLabelText(/name/i), 'Full query')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      query, queryMode: mode, formatVersion: 1,
      connectionId: 'conn-123', database: 'testdb', collection: 'users',
    })))
  })

  it('keeps legacy filter metadata unchanged when renaming', async () => {
    const save = vi.mocked(window.go!.main!.App!.SaveQuery!)
    save.mockImplementation(async input => ({ ...input, id: 'legacy', createdAt: '', updatedAt: '' }))
    const user = userEvent.setup()
    renderWithProvider(<SaveQueryModal {...defaultProps} existingQuery={{ id: 'legacy', name: 'Old filter' }} />)
    await user.click(screen.getByRole('button', { name: 'Update' }))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ query: defaultProps.query, formatVersion: undefined, queryMode: undefined }))
  })

  it('preserves full-text SQL metadata when renaming', async () => {
    const save = vi.mocked(window.go!.main!.App!.SaveQuery!)
    save.mockImplementation(async input => ({ ...input, id: 'sql', createdAt: '', updatedAt: '' }))
    const user = userEvent.setup()
    renderWithProvider(<SaveQueryModal {...defaultProps} query="SELECT * FROM users" existingQuery={{ id: 'sql', name: 'SQL', queryMode: 'sql', formatVersion: 1 }} />)
    await user.click(screen.getByRole('button', { name: 'Update' }))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ query: 'SELECT * FROM users', formatVersion: 1, queryMode: 'sql' }))
  })

})
