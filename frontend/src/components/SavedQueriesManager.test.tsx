import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SavedQueriesManager from './SavedQueriesManager'
import { NotificationProvider } from './NotificationContext'
import type { SavedQuery } from '../types/wails.d'

const query: SavedQuery = {
  id: 'sql-query', name: 'Saved SQL', query: ' SELECT * FROM users\n',
  queryMode: 'sql', formatVersion: 1, connectionId: 'connection',
  database: 'database', collection: 'users', createdAt: '', updatedAt: '',
}

function setup(entries: SavedQuery[]) {
  vi.mocked(window.go!.main!.App!.ListSavedQueries!).mockResolvedValue(entries)
  const onQuerySelected = vi.fn()
  render(<NotificationProvider><SavedQueriesManager isOpen onClose={vi.fn()} connectionId="connection" database="database" collection="users" onQuerySelected={onQuerySelected} /></NotificationProvider>)
  return { onQuerySelected, user: userEvent.setup() }
}

describe('SavedQueriesManager context', () => {
  beforeEach(() => vi.clearAllMocks())

  it('loads complete saved state without executing', async () => {
    const { user, onQuerySelected } = setup([query])
    await user.click(await screen.findByTitle('Use this query'))
    expect(onQuerySelected).toHaveBeenCalledWith(query)
    expect(window.go!.main!.App!.FindDocuments).not.toHaveBeenCalled()
  })

  it('requires opening the saved namespace before using a different-context query', async () => {
    const { user, onQuerySelected } = setup([{ ...query, database: 'other' }])
    const button = await screen.findByTitle('Open other.users to use this query')
    expect(button).toBeDisabled()
    await user.click(button)
    expect(onQuerySelected).not.toHaveBeenCalled()
    expect(window.go!.main!.App!.FindDocuments).not.toHaveBeenCalled()
    expect(screen.getByText('Saved SQL')).toBeInTheDocument()
    expect(screen.getByTitle('Edit query')).toBeEnabled()
    expect(screen.getByTitle('Delete query')).toBeEnabled()
  })
})
