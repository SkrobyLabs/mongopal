import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ConnectionFormV2 } from './ConnectionFormV2'
import type { WailsAppBindings } from '../../types/wails'
import { DEFAULT_FORM_DATA } from './ConnectionFormTypes'

// Mock connection type
interface MockSavedConnection {
  id: string
  name: string
  uri: string
  folderId: string
  color: string
  readOnly: boolean
  createdAt: string
  lastAccessedAt: string
}

// Mock window.go.main.App
const mockTestConnection = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  // Partial mock of Wails bindings for testing
  window.go = {
    main: {
      App: {
        TestConnection: mockTestConnection,
      } as unknown as WailsAppBindings,
    },
  }
})

const mockFolders = [
  { id: 'folder1', name: 'Folder 1' },
  { id: 'folder2', name: 'Folder 2' },
]

const mockConnection: MockSavedConnection = {
  id: 'conn1',
  name: 'Test Connection',
  uri: 'mongodb://localhost:27017',
  folderId: '',
  color: '#4CC38A',
  readOnly: false,
  createdAt: '2024-01-01T00:00:00Z',
  lastAccessedAt: '',
}

describe('ConnectionFormV2', () => {
  describe('Form Mode', () => {
    it('renders in Form mode by default', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      expect(screen.getByText('New Connection')).toBeInTheDocument()
      expect(screen.getByText('Connection')).toBeInTheDocument()
      expect(screen.getByText('Authentication')).toBeInTheDocument()
      expect(screen.getByText('Network')).toBeInTheDocument()
      expect(screen.getByText('Options')).toBeInTheDocument()
      expect(screen.getByText('Safety')).toBeInTheDocument()
      expect(screen.getByText('Appearance')).toBeInTheDocument()
    })

    it('shows Edit Connection when editing', async () => {
      window.go!.main!.App!.GetExtendedConnection = vi.fn().mockResolvedValue({ ...mockConnection, mongoUri: mockConnection.uri })
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 connection={mockConnection} folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      expect(screen.getByText('Edit Connection')).toBeInTheDocument()
      expect(await screen.findByTestId('connection-name')).toHaveValue(mockConnection.name)
    })

    it('displays form tabs', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Tab navigation should be present (6 tabs)
      expect(screen.getByText('Connection')).toBeInTheDocument()
      expect(screen.getByText('Authentication')).toBeInTheDocument()
      expect(screen.getByText('Network')).toBeInTheDocument()
      expect(screen.getByText('Options')).toBeInTheDocument()
      expect(screen.getByText('Safety')).toBeInTheDocument()
      expect(screen.getByText('Appearance')).toBeInTheDocument()
    })

    it('switches between tabs', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Enable advanced mode to see all sections
      const advancedToggle = screen.getByTestId('advanced-toggle')
      fireEvent.click(advancedToggle)

      // Click Authentication tab
      fireEvent.click(screen.getByText('Authentication'))
      expect(screen.getByText('Authentication Mechanism')).toBeInTheDocument()

      // Click Network tab
      fireEvent.click(screen.getByText('Network'))
      expect(screen.getByText('SSH Tunnel')).toBeInTheDocument()

      // Click Options tab
      fireEvent.click(screen.getByText('Options'))
      expect(screen.getByText('Connection Pool')).toBeInTheDocument()

      // Click Safety tab
      fireEvent.click(screen.getByText('Safety'))
      expect(screen.getByText('Destructive Operation Safety')).toBeInTheDocument()
    })

    it('updates form data when fields change', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Find connection name input by test ID
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: 'New Connection Name' } })

      expect(nameInput).toHaveValue('New Connection Name')
    })

    it('calls onCancel when Cancel button is clicked', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      const cancelButton = screen.getAllByText('Cancel')[0] // Get first Cancel button
      fireEvent.click(cancelButton)

      expect(onCancel).toHaveBeenCalledTimes(1)
    })
  })

  describe('URI Mode', () => {
    it('opens the URI importer for the first-run paste flow', () => {
      render(<ConnectionFormV2 folders={mockFolders} onSave={vi.fn()} onCancel={vi.fn()} openUriImport saveAndConnect />)

      expect(screen.getByText('Import from URI')).toBeInTheDocument()
      expect(screen.getByText('Save & Connect')).toBeInTheDocument()
    })

    it('switches to URI mode', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Find and click URI mode toggle
      const uriModeButton = screen.getByText('URI')
      fireEvent.click(uriModeButton)

      // Should show generated URI and action buttons
      expect(screen.getByText('Copy URI')).toBeInTheDocument()
      expect(screen.getByText('Import from URI...')).toBeInTheDocument()
    })

    it('parses URI into form fields', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Switch to URI mode
      fireEvent.click(screen.getByText('URI'))

      // Open import overlay
      fireEvent.click(screen.getByText('Import from URI...'))

      // Enter a URI in the overlay textarea
      const textarea = screen.getByPlaceholderText(/mongodb:\/\//)
      fireEvent.change(textarea, {
        target: { value: 'mongodb://user:pass@localhost:27017/mydb' }
      })

      // Click Parse
      fireEvent.click(screen.getByText('Parse into Form'))

      // Should switch back to Form mode
      await waitFor(() => {
        expect(screen.getByText('Connection')).toBeInTheDocument()
      })
    })

    it('shows error for invalid URI', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Switch to URI mode
      fireEvent.click(screen.getByText('URI'))

      // Open import overlay
      fireEvent.click(screen.getByText('Import from URI...'))

      // Enter an invalid URI
      const textarea = screen.getByPlaceholderText(/mongodb:\/\//)
      fireEvent.change(textarea, { target: { value: 'invalid-uri' } })

      // Click Parse
      fireEvent.click(screen.getByText('Parse into Form'))

      // Should show error in overlay
      await waitFor(() => {
        expect(screen.getByText(/Failed to parse URI/)).toBeInTheDocument()
      })
    })
  })

  describe('Connection Types', () => {
    it('renders standalone connection fields', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Should show host and port fields by default (standalone)
      expect(screen.getByPlaceholderText(/localhost/i)).toBeInTheDocument()
    })

    it('switches to replica set mode', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Select replica set from dropdown
      const connectionTypeSelect = screen.getByTestId('connection-type-select')
      fireEvent.change(connectionTypeSelect, { target: { value: 'replicaset' } })

      // Should show replica set name field
      await waitFor(() => {
        expect(screen.getByTestId('replica-set-name')).toBeInTheDocument()
      })
    })

    it('switches to SRV mode', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Select SRV from dropdown
      const connectionTypeSelect = screen.getByTestId('connection-type-select')
      fireEvent.change(connectionTypeSelect, { target: { value: 'srv' } })

      // Should show SRV hostname field
      await waitFor(() => {
        expect(screen.getByTestId('srv-hostname')).toBeInTheDocument()
      })
    })
  })

  describe('Validation', () => {
    it('shows validation errors for empty required fields', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Clear connection name
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: '' } })

      // Try to save (button should be disabled)
      const saveButton = screen.getByText('Save Connection')
      expect(saveButton).toBeDisabled()

      // Should show validation error (appears in multiple places - field and summary)
      await waitFor(() => {
        const errors = screen.getAllByText('Connection name is required')
        expect(errors.length).toBeGreaterThan(0)
      })

      expect(onSave).not.toHaveBeenCalled()
    })

    it('disables save button when there are errors', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Clear required field
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: '' } })

      // Save button should be disabled
      const saveButton = screen.getByText('Save Connection')
      expect(saveButton).toBeDisabled()
    })

    it('shows tab badges with error counts', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Clear connection name to trigger validation error
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: '' } })

      // Connection tab should show error badge
      await waitFor(() => {
        const connectionTab = screen.getByText('Connection').closest('button')
        expect(connectionTab).toHaveTextContent('1') // Error count
      })
    })
  })

  describe('Test Connection', () => {
    it('calls TestConnection API', async () => {
      mockTestConnection.mockResolvedValue({
        success: true,
        serverVersion: '7.0.4',
        topology: 'standalone',
        latency: 42,
      })

      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Click Test Connection
      const testButton = screen.getByText('Test Connection')
      fireEvent.click(testButton)

      // Should show testing state
      await waitFor(() => {
        expect(screen.getByText('Testing...')).toBeInTheDocument()
      })

      // Should call API
      expect(mockTestConnection).toHaveBeenCalledTimes(1)

      // Should show success message with server details
      await waitFor(() => {
        expect(screen.getByText(/Connection successful/i)).toBeInTheDocument()
        expect(screen.getByText(/MongoDB 7\.0\.4/)).toBeInTheDocument()
      })
    })

    it('shows error when test fails', async () => {
      mockTestConnection.mockResolvedValue({
        success: false,
        error: 'Connection refused',
        hint: 'Check that MongoDB is running',
      })

      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Click Test Connection
      const testButton = screen.getByText('Test Connection')
      fireEvent.click(testButton)

      // Should show error message with hint
      await waitFor(() => {
        expect(screen.getByText(/Connection failed/i)).toBeInTheDocument()
        expect(screen.getByText(/Connection refused/)).toBeInTheDocument()
      })
    })
  })

  describe('Keyboard Shortcuts', () => {
    it('closes on Escape key', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Press Escape
      fireEvent.keyDown(window, { key: 'Escape' })

      expect(onCancel).toHaveBeenCalledTimes(1)
    })

    it('navigates tabs with Cmd+[', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Go to Authentication tab
      fireEvent.click(screen.getByText('Authentication'))

      // Press Cmd+[ to go to previous tab
      fireEvent.keyDown(window, { key: '[', metaKey: true })

      // Should be back on Connection tab
      await waitFor(() => {
        const connectionTab = screen.getByText('Connection').closest('button')
        expect(connectionTab).toHaveClass('border-primary') // Active tab class
      })
    })

    it('navigates tabs with Cmd+]', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Press Cmd+] to go to next tab
      fireEvent.keyDown(window, { key: ']', metaKey: true })

      // Should be on Authentication tab
      await waitFor(() => {
        const authTab = screen.getByText('Authentication').closest('button')
        expect(authTab).toHaveClass('border-primary') // Active tab class
      })
    })
  })

  describe('Safety Tab', () => {
    it('allows configuring delay and confirmation settings', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Go to Safety tab
      fireEvent.click(screen.getByText('Safety'))

      // Delay slider should be present
      expect(screen.getByText('Delay Before Destructive Operations')).toBeInTheDocument()

      // Confirmation checkbox should be present
      expect(screen.getByText(/Require typing "DELETE"/)).toBeInTheDocument()
    })

    it('allows color selection on Appearance tab', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Go to Appearance tab (color picker moved from Safety)
      fireEvent.click(screen.getByText('Appearance'))

      // Should show color picker
      const colorButtons = screen.getAllByRole('button', { name: /Blue|Red|Green/ })
      expect(colorButtons.length).toBeGreaterThan(0)
    })
  })

  describe('Save Functionality', () => {
    it('keeps save failures generic when the backend error includes a URI', async () => {
      const onSave = vi.fn().mockRejectedValue(new Error('mongodb://user:secret@example.com:27017 failed'))
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={vi.fn()} saveAndConnect />)

      fireEvent.change(screen.getByTestId('connection-name'), { target: { value: 'Test Connection' } })
      fireEvent.click(screen.getByText('Save & Connect'))

      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unable to save this connection'))
      expect(screen.queryByText(/user:secret/)).not.toBeInTheDocument()
    })

    it('calls onSave with ExtendedConnection data', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Fill in connection name
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: 'Test Connection' } })

      // Click Save
      const saveButton = screen.getByText('Save Connection')
      fireEvent.click(saveButton)

      // Should call onSave with extended connection data
      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1)
        const savedData = onSave.mock.calls[0][0]
        expect(savedData).toHaveProperty('name', 'Test Connection')
        expect(savedData).toHaveProperty('mongoUri')
        expect(savedData).toHaveProperty('destructiveDelay')
        expect(savedData).toHaveProperty('requireDeleteConfirmation')
        expect(savedData).toHaveProperty('formData') // JSON blob
      })
    })

    it('includes SSH credentials when SSH is enabled', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Fill in connection name
      const nameInput = screen.getByTestId('connection-name')
      fireEvent.change(nameInput, { target: { value: 'SSH Connection' } })

      // Enable advanced mode to access SSH settings
      const advancedToggle = screen.getByTestId('advanced-toggle')
      fireEvent.click(advancedToggle)

      // Go to Network tab
      fireEvent.click(screen.getByText('Network'))

      // Enable SSH
      const sshCheckbox = screen.getByTestId('ssh-enabled')
      fireEvent.click(sshCheckbox)

      // Wait for SSH fields to appear
      await waitFor(() => {
        expect(screen.getByTestId('ssh-host')).toBeInTheDocument()
      })

      // Fill SSH fields (host, username, password for password auth method)
      const sshHostInput = screen.getByTestId('ssh-host')
      fireEvent.change(sshHostInput, { target: { value: 'ssh.example.com' } })

      const sshUserInput = screen.getByPlaceholderText('ubuntu')
      fireEvent.change(sshUserInput, { target: { value: 'testuser' } })

      const sshPasswordInput = screen.getByPlaceholderText('••••••••')
      fireEvent.change(sshPasswordInput, { target: { value: 'testpassword' } })

      // Click Save
      const saveButton = screen.getByText('Save Connection')
      fireEvent.click(saveButton)

      // Should include SSH data
      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1)
        const savedData = onSave.mock.calls[0][0]
        expect(savedData).toHaveProperty('sshEnabled', true)
        expect(savedData).toHaveProperty('sshHost', 'ssh.example.com')
        expect(savedData).toHaveProperty('sshUser', 'testuser')
      })
    })
  })

  describe('URI Generation', () => {
    it('generates correct standalone URI', () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Switch to URI mode
      fireEvent.click(screen.getByText('URI'))

      // Should display generated URI containing localhost
      expect(screen.getByText(/mongodb:\/\/localhost/)).toBeInTheDocument()
    })

    it('generates correct SRV URI', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Switch to SRV connection type
      const connectionTypeSelect = screen.getByTestId('connection-type-select')
      fireEvent.change(connectionTypeSelect, { target: { value: 'srv' } })

      // Switch to URI mode
      fireEvent.click(screen.getByText('URI'))

      // Should display SRV URI
      await waitFor(() => {
        expect(screen.getByText(/mongodb\+srv:\/\//)).toBeInTheDocument()
      })
    })

    it('includes authentication in URI', async () => {
      const onSave = vi.fn()
      const onCancel = vi.fn()
      render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)

      // Go to Authentication tab
      fireEvent.click(screen.getByText('Authentication'))

      // Change auth mechanism to SCRAM-SHA-256
      const authMechanismSelect = screen.getByTestId('auth-mechanism')
      fireEvent.change(authMechanismSelect, { target: { value: 'scram-sha-256' } })

      // Fill in username (should now be visible)
      await waitFor(() => {
        const usernameInput = screen.getByTestId('username')
        fireEvent.change(usernameInput, { target: { value: 'testuser' } })
      })

      // Switch to URI mode
      fireEvent.click(screen.getByText('URI'))

      // Enable credentials checkbox (off by default)
      fireEvent.click(screen.getByLabelText('Include credentials'))

      // URI should include username
      await waitFor(() => {
        expect(screen.getByText(/mongodb:\/\/testuser@/)).toBeInTheDocument()
      })
    })
  })
})

describe('Editing safely', () => {
  it('uses current metadata after a move or duplicate and preserves stored secrets without revealing them', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const stored = {
      ...DEFAULT_FORM_DATA, id: 'old-id', name: 'Old', folderId: 'folder1',
      hosts: [{ host: 'cluster', port: 27017 }], username: 'owner', password: 'old-password',
      authMechanism: 'scram-sha-256', sshEnabled: true, sshHost: 'ssh', sshUser: 'admin',
      sshPassword: 'old-password', socks5Enabled: true, socks5RequiresAuth: true, socks5Host: 'proxy', socks5User: 'user',
    }
    window.go!.main!.App!.GetExtendedConnection = vi.fn().mockResolvedValue({
      ...mockConnection, readOnly: true, folderId: 'folder2', mongoUri: 'mongodb://owner:password@cluster/',
      sshEnabled: true, sshPassword: 'ssh-secret', socks5Enabled: true, socks5Password: 'proxy-secret',
      destructiveDelay: 5, requireDeleteConfirmation: true, formData: JSON.stringify(stored),
    })
    render(<ConnectionFormV2 folders={mockFolders} connection={mockConnection} onSave={onSave} onCancel={vi.fn()} />)
    expect(await screen.findByTestId('connection-name')).toHaveValue('Test Connection')
    expect(screen.getByLabelText('Folder')).toHaveValue('folder2')
    fireEvent.click(screen.getByText('Network'))
    expect(screen.getByLabelText('SSH Password')).toHaveValue('')
    expect(screen.getByLabelText('Proxy Password')).toHaveValue('')
    fireEvent.click(screen.getByText('Authentication'))
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(document.body.innerHTML).not.toMatch(/old-password|ssh-secret|proxy-secret/)
    fireEvent.click(screen.getByText('Save Connection'))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      id: 'conn1', name: 'Test Connection', folderId: 'folder2',
      sshPassword: '', socks5Password: '', readOnly: true, destructiveDelay: 5, requireDeleteConfirmation: true,
    })
  })

  it('keeps the save action disabled if an existing connection fails to load', async () => {
    const onSave = vi.fn()
    window.go!.main!.App!.GetExtendedConnection = vi.fn().mockRejectedValue(new Error('mongodb://admin:danger@host'))
    render(<ConnectionFormV2 folders={mockFolders} connection={mockConnection} onSave={onSave} onCancel={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load this connection')
    expect(document.body.textContent).not.toContain('danger')
    expect(screen.getByText('Save Connection')).toBeDisabled()
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    expect(onSave).not.toHaveBeenCalled()
  })

  it('keeps access controls synchronized and saves the selected safeguards', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByTestId('connection-name'), { target: { value: 'Read Replica' } })
    fireEvent.click(screen.getByText('Safety'))
    fireEvent.change(screen.getByLabelText('Connection access'), { target: { value: 'read' } })
    fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Require typing/ }))
    fireEvent.click(screen.getByText('Appearance'))
    expect(screen.getByRole('checkbox', { name: /Read-Only Mode/ })).toBeChecked()
    expect(screen.getByText('Read-only')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: 'folder2' } })
    fireEvent.click(screen.getByText('Save Connection'))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      color: '#3B82F6', readOnly: true, requireDeleteConfirmation: true, destructiveDelay: 4, folderId: 'folder2',
    })
  })

  it('does not test or save a canceled URI draft and only dismisses the nested overlay on Escape', async () => {
    const onCancel = vi.fn()
    const onSave = vi.fn()
    mockTestConnection.mockResolvedValue({ success: true })
    render(<ConnectionFormV2 folders={mockFolders} onSave={onSave} onCancel={onCancel} />)
    fireEvent.change(screen.getByTestId('connection-name'), { target: { value: 'Local' } })
    fireEvent.click(screen.getByText('URI'))
    fireEvent.click(screen.getByText('Import from URI...'))
    fireEvent.change(screen.getByPlaceholderText(/mongodb:\/\//), { target: { value: 'mongodb://remote' } })
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Test Connection'))
    await screen.findByText('Connection successful')
    expect(mockTestConnection).toHaveBeenCalledWith(expect.stringContaining('localhost'), '')
  })

  it('redacts URI-bearing test errors and hints and clears them on the next edit', async () => {
    mockTestConnection.mockResolvedValue({
      success: false, error: 'Failure mongodb://admin:bad-password@server', hint: 'password=hidden-value',
    })
    render(<ConnectionFormV2 folders={mockFolders} onSave={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByText('Test Connection'))
    await screen.findByText('Connection failed')
    expect(document.body.textContent).not.toMatch(/bad-password|hidden-value/)
    fireEvent.change(screen.getByTestId('connection-name'), { target: { value: 'Changed' } })
    expect(screen.queryByText('Connection failed')).not.toBeInTheDocument()
  })

  it('opens the relevant section and focuses a hidden field when reviewing validation', async () => {
    render(<ConnectionFormV2 folders={mockFolders} onSave={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByTestId('connection-name'), { target: { value: 'Local' } })
    fireEvent.click(screen.getByTestId('advanced-toggle'))
    fireEvent.click(screen.getByText('Network'))
    fireEvent.click(screen.getByTestId('ssh-enabled'))
    fireEvent.click(screen.getByTestId('advanced-toggle'))
    fireEvent.click(screen.getByText('Safety'))
    fireEvent.click(screen.getByText('Jump to first error'))
    await waitFor(() => expect(screen.getByTestId('ssh-host')).toHaveFocus())
    expect(screen.getByTestId('ssh-host')).toHaveAttribute('aria-invalid', 'true')
  })

  it('supports all six sections via Home, End and the arrow keys', () => {
    render(<ConnectionFormV2 folders={mockFolders} onSave={vi.fn()} onCancel={vi.fn()} />)
    const tabs = screen.getByRole('tablist')
    fireEvent.keyDown(tabs, { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Appearance' })).toHaveFocus()
    fireEvent.keyDown(tabs, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Safety' })).toHaveFocus()
    fireEvent.keyDown(tabs, { key: 'Home' })
    expect(screen.getByRole('tab', { name: /Connection/ })).toHaveFocus()
  })
})
