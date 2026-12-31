import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { WailsAppBindings } from '../types/wails'
import ConnectionManager from './ConnectionManager'

const saved = [
  { id: 'prod', name: 'Production', folderId: 'nested', color: '#fac812', readOnly: true,
    uri: 'mongodb://holder:private@db.a:27018,db.b:27018/payments?replicaSet=rs&password=secret' },
  { id: 'dev', name: 'Development', uri: 'mongodb+srv://dev.example.test/' },
  { id: 'v6', name: 'IPv6', folderId: 'group', uri: 'mongodb://[::1]:27017/test' },
]

const folders = [
  { id: 'group', name: 'Team' },
  { id: 'nested', name: 'East', parentId: 'group' },
]

const context = {
  connections: saved, folders,
  activeConnections: ['prod'], connectingIds: new Set(['v6']),
  connect: vi.fn(), disconnect: vi.fn(), duplicateConnection: vi.fn(), deleteConnection: vi.fn(),
  loadConnections: vi.fn(), moveConnectionToFolder: vi.fn(), moveFolderToFolder: vi.fn(),
  deleteFolder: vi.fn(), createFolder: vi.fn(),
}
const notify = { error: vi.fn(), success: vi.fn(), warning: vi.fn() }
const closeTabsForConnection = vi.fn()
vi.mock('./contexts/ConnectionContext', () => ({ useConnection: () => context }))
vi.mock('./contexts/TabContext', () => ({ useTab: () => ({ closeTabsForConnection }) }))
vi.mock('./NotificationContext', () => ({ useNotification: () => ({ notify }) }))

function setup() {
  const props = { onAddConnection: vi.fn(), onEditConnection: vi.fn(), onPasteUri: vi.fn(), onClose: vi.fn() }
  render(<ConnectionManager {...props} />)
  return props
}

beforeEach(() => {
  vi.clearAllMocks()
  context.connections = saved
  context.folders = folders
  context.disconnect.mockResolvedValue(true)
})

describe('Connection manager', () => {
  it('shows the host list, topology, status and access separately without user info, paths or private options', () => {
    setup()
    const prod = within(screen.getByRole('group', { name: 'Production' }))
    expect(prod.getByText('db.a:27018, db.b:27018')).toBeInTheDocument()
    expect(prod.getByText('Replica')).toBeInTheDocument()
    expect(prod.getByText('Connected')).toBeInTheDocument()
    expect(prod.getByText('Read-only')).toBeInTheDocument()
    expect(screen.getByText('[::1]:27017')).toBeInTheDocument()
    expect(screen.getByText('Connecting')).toBeInTheDocument()
    expect(screen.getByText('SRV')).toBeInTheDocument()
    expect(screen.getByRole('dialog').innerHTML).not.toMatch(/mongodb:|\bholder\b|private|secret|payments/)
  })

  it('keeps folder paths while filtering by host, and clears search before closing', async () => {
    const user = userEvent.setup()
    const props = setup()
    await user.click(screen.getByRole('button', { name: /^Team/ }))
    expect(screen.queryByText('Production')).toBeNull()
    const input = screen.getByRole('textbox', { name: 'Find connections' })
    await user.type(input, 'DB.B')
    expect(screen.getByText('Team')).toBeVisible()
    expect(screen.getByText('East')).toBeVisible()
    expect(screen.getByText('Production')).toBeVisible()
    expect(screen.queryByText('Development')).toBeNull()
    await user.clear(input)
    await user.type(input, 'private')
    expect(screen.getByText(/No matching/)).toBeVisible()
    await user.keyboard('{Escape}')
    expect(input).toHaveValue('')
    expect(props.onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('uses the tab close guard before disconnecting and prevents connection while busy', async () => {
    const user = userEvent.setup()
    setup()
    const busy = within(screen.getByRole('group', { name: 'IPv6' }))
    expect(busy.getByRole('button', { name: 'Connect' })).toBeDisabled()
    await user.click(within(screen.getByRole('group', { name: 'Development' })).getByText('Connect'))
    expect(context.connect).toHaveBeenCalledWith('dev')
    await user.click(screen.getByText('Disconnect'))
    expect(context.disconnect).toHaveBeenCalledWith('prod', closeTabsForConnection)
  })

  it('supports the overflow menu and keyboard access without closing the manager', async () => {
    const user = userEvent.setup()
    const props = setup()
    const trigger = screen.getByRole('button', { name: 'More actions for Production' })
    await user.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(context.duplicateConnection).toHaveBeenCalledWith('prod')
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    await user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(props.onClose).not.toHaveBeenCalled()
    await user.dblClick(screen.getByText('Production'))
    expect(props.onEditConnection).toHaveBeenCalledWith(saved[0])
  })

  it('keeps a saved connection when the dirty tab confirmation is canceled', async () => {
    const user = userEvent.setup()
    setup()
    context.disconnect.mockResolvedValueOnce(false)
    fireEvent.contextMenu(screen.getByText('Production'), { clientX: 780, clientY: 580 })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Production')
    expect(screen.getByText('Cancel')).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Delete connection' }))
    expect(context.disconnect).toHaveBeenCalledWith('prod', closeTabsForConnection)
    expect(context.deleteConnection).not.toHaveBeenCalled()
  })

  it('creates a subfolder by keyboard, cancels drafts with Escape and preserves the parent on rename', async () => {
    const user = userEvent.setup()
    const update = vi.fn().mockResolvedValue(undefined)
    const original = window.go
    window.go = { main: { App: { UpdateFolder: update } as unknown as WailsAppBindings } }
    try {
      const props = setup()
      await user.click(screen.getByText('New Folder'))
      await user.keyboard('Delete me{Escape}')
      expect(props.onClose).not.toHaveBeenCalled()
      expect(context.createFolder).not.toHaveBeenCalled()
      fireEvent.contextMenu(screen.getByText('East'))
      await user.click(screen.getByText('New Subfolder'))
      await user.keyboard('  Local  {Enter}')
      expect(context.createFolder).toHaveBeenCalledWith('Local', 'nested')
      await user.click(screen.getByRole('button', { name: /More actions for folder East/ }))
      await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
      const name = screen.getByRole('textbox', { name: 'Rename folder' })
      await user.clear(name)
      await user.type(name, 'West{Enter}')
      expect(update).toHaveBeenCalledWith('nested', 'West', 'group')
      expect(context.loadConnections).toHaveBeenCalled()
    } finally {
      window.go = original
    }
  })

  it('guards folder cycles and accepts connection drops on folders and on the root', async () => {
    setup()
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
    fireEvent.dragStart(screen.getByText('Team'), { dataTransfer })
    fireEvent.dragOver(screen.getByText('East'), { dataTransfer })
    expect(dataTransfer.dropEffect).toBe('none')
    fireEvent.drop(screen.getByText('East'), { dataTransfer })
    expect(context.moveFolderToFolder).not.toHaveBeenCalled()
    fireEvent.dragStart(screen.getByText('Development'), { dataTransfer })
    fireEvent.dragOver(screen.getByText('East'), { dataTransfer })
    expect(dataTransfer.dropEffect).toBe('move')
    fireEvent.drop(screen.getByText('East'), { dataTransfer })
    expect(context.moveConnectionToFolder).toHaveBeenCalledWith('dev', 'nested')
    fireEvent.dragStart(screen.getByText('Production'), { dataTransfer })
    fireEvent.drop(screen.getByText('Drop here to move to root'), { dataTransfer })
    expect(context.moveConnectionToFolder).toHaveBeenCalledWith('prod', '')
    await waitFor(() => expect(notify.success).toHaveBeenCalledTimes(2))
  })

  it('keeps URI paste and first-run save and connect accessible with an empty profile', async () => {
    context.connections = []
    context.folders = []
    const props = setup()
    const user = userEvent.setup()
    await user.click(screen.getByText('Paste URI'))
    expect(props.onPasteUri).toHaveBeenCalled()
    await user.click(screen.getByText('Add and connect'))
    expect(props.onAddConnection).toHaveBeenCalledWith(true)
    expect(screen.getByText('Export')).toBeDisabled()
  })
})
