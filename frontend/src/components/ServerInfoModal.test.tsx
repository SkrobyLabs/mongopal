import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerInfo } from '../types/wails'
import { NotificationProvider } from './NotificationContext'
import ServerInfoModal from './ServerInfoModal'

const info: ServerInfo = {
  serverVersion: '7.2.1',
  gitVersion: 'abc',
  modules: ['audit', 'analytics'],
  openSSLVersion: '3.1',
  topology: 'replicaset',
  maxBsonSize: 16777216,
  maxMsgSize: 48000000,
  maxWriteBatch: 100000,
  readOnly: true,
  fcv: '7.2',
  host: { hostname: 'dbhost', os: 'Linux', arch: 'arm64', cpus: 6, memoryMB: 3072 },
  status: {
    uptime: 86463,
    connsActive: 7,
    connsCurrent: 42,
    connsAvailable: 12,
    connsTotalCreated: 7720,
    opsInsert: 32,
    opsQuery: 804,
    opsDelete: 16,
    opsUpdate: 18,
    opsGetmore: 11,
    opsCommand: 25,
    memResident: 300,
    memVirtual: 700,
    networkBytesIn: 789,
    networkBytesOut: 0,
    networkRequests: 9355,
    storageEngine: 'wiredTiger',
  },
  replicaSet: {
    name: 'testRs',
    members: [
      {
        id: 1,
        name: 'host1',
        stateStr: 'PRIMARY',
        health: 1,
        self: true,
        uptime: 8,
        optimeDate: '2026-02-01T08:05:01Z',
      },
      {
        id: 2,
        name: 'host2',
        stateStr: 'SECONDARY',
        health: 0,
        self: false,
        uptime: 0,
        optimeDate: '',
        syncSource: 'remote1',
      },
    ],
  },
  rawServerStatus: JSON.stringify({
    ok: true,
    values: [{ x: 1 }, { delayMs: 0, example: null, html: '<img src=x>' }],
  }),
  rawReplStatus: JSON.stringify({ primary: 'remote1' }),
}

const onClose = vi.fn()
const getInfo = vi.fn()

function show() {
  return render(
    <NotificationProvider>
      <ServerInfoModal connectionId="dev" connectionName="Warehouse" onClose={onClose} />
    </NotificationProvider>
  )
}

beforeEach(() => {
  getInfo.mockReset().mockResolvedValue(info)
  window.go!.main!.App!.GetServerInfo = getInfo
})

describe('ServerInfoModal', () => {
  it('groups version, access, host, status, replica set and build details', async () => {
    show()
    const dialog = screen.getByRole('dialog', { name: 'Server Info' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Warehouse')
    expect(await screen.findByText('wiredTiger')).toBeVisible()
    expect(getInfo).toHaveBeenCalledWith('dev')
    for (const text of [
      '7.2.1',
      '7.2',
      'Read-only',
      '3 GB',
      '1d 1m 3s',
      '300 MB',
      '0 B',
      '16 MB',
      '9,355',
      'audit, analytics',
    ]) {
      expect(screen.getByText(text)).toBeVisible()
    }
    const table = screen.getByRole('table')
    expect(table).toHaveTextContent('host1 (self)')
    expect(table).toHaveTextContent('PRIMARY')
    expect(table).toHaveTextContent('DOWN')
    expect(table).toHaveTextContent('remote1')
    expect(table).toHaveTextContent('8s')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps partial diagnostics readable and shows precise command errors', async () => {
    getInfo.mockResolvedValue({
      ...info,
      host: null,
      status: null,
      modules: null,
      replicaSet: null,
      fcv: '',
      fcvError: 'No FCV access',
      errors: {
        serverStatus: 'Access denied',
        hostInfo: 'Timeout during hostInfo',
        replSetGetStatus: 'No primary',
      },
    })
    show()
    expect(await screen.findByText('Timeout during hostInfo')).toBeVisible()
    expect(screen.getByTitle('No FCV access')).toBeVisible()
    expect(screen.getByText('Access denied')).toBeVisible()
    expect(screen.getByText('No primary')).toBeVisible()
    expect(screen.queryByText('wiredTiger')).toBeNull()
    expect(screen.queryByText('Insufficient privileges')).toBeNull()
  })

  it('searches nested raw keys, preserves original array positions and copies data', async () => {
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText')
    show()
    await screen.findByText('wiredTiger')
    await user.click(screen.getByRole('button', { name: 'Raw' }))
    const search = screen.getByRole('searchbox', { name: 'Search keys' })
    await user.type(search, 'delay')
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('"delayMs":')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '0' }))
    expect(write).toHaveBeenCalledWith('0')
    await user.type(search, 'xxx')
    expect(screen.getByText('No matching keys')).toBeVisible()
    await user.clear(search)
    await user.click(screen.getByRole('button', { name: 'values' }))
    await user.click(screen.getByRole('button', { name: '1' }))
    expect(screen.getByText('"<img src=x>"')).toBeVisible()
    expect(document.querySelector('img')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Copy raw data' }))
    expect(write).toHaveBeenCalledWith(info.rawServerStatus)
    await user.type(search, 'missing')
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Raw data source' }),
      'replSetGetStatus'
    )
    expect(search).toHaveValue('')
    expect(screen.getByText('"remote1"')).toBeVisible()
  })

  it('keeps malformed raw output available as selectable text', async () => {
    getInfo.mockResolvedValue({
      ...info,
      rawServerStatus: '<unexpected>',
      rawReplStatus: undefined,
    })
    show()
    await screen.findByText('wiredTiger')
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(screen.getByText('<unexpected>')).toBeVisible()
    expect(screen.getByRole('searchbox')).toBeDisabled()
    expect(screen.queryByRole('option', { name: 'replSetGetStatus' })).toBeNull()
  })

  it('retries, refreshes and copies only the latest summary', async () => {
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText')
    getInfo
      .mockRejectedValueOnce(new Error('Disconnected'))
      .mockResolvedValueOnce(info)
      .mockResolvedValue({ ...info, serverVersion: '8.0.2' })
    show()
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText('Disconnected')).toBeVisible()
    expect(dialog.queryByText('Copy Summary')).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Retry' }))
    await dialog.findByText('7.2.1')
    await user.click(dialog.getByRole('button', { name: 'Refresh' }))
    await dialog.findByText('8.0.2')
    await user.click(dialog.getByRole('button', { name: 'Copy Summary' }))
    expect(write).toHaveBeenCalledWith(expect.stringContaining('Version: 8.0.2'))
    expect(write).toHaveBeenCalledWith(expect.stringContaining('Replica Set: testRs (2 members)'))
    expect(getInfo).toHaveBeenCalledTimes(3)
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
