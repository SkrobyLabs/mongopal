import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import CollectionExportButton from '../CollectionExportButton'
import { NotificationProvider } from '../NotificationContext'
import { ExportQueueProvider, useExportQueue, type ExportQueueContextValue } from '../contexts/ExportQueueContext'

vi.mock('../../events', () => ({ EventsOn: vi.fn(() => () => undefined) }))

const native = {
  CheckToolAvailability: vi.fn(),
  GetCSVSavePath: vi.fn(),
  GetJSONSavePath: vi.fn(),
  GetBSONSavePath: vi.fn(),
  ExportCollectionAsCSV: vi.fn(),
  ExportCollectionAsJSON: vi.fn(),
  ExportWithMongodump: vi.fn(),
  CancelExport: vi.fn(),
}

const filter = '{"status":"paid"}'
const button = (name: string) => screen.getByRole('button', { name })
let queue: ExportQueueContextValue

function ExportButton() {
  queue = useExportQueue()
  return <CollectionExportButton connectionId="active" database="shop" collection="orders" currentFilter={filter} />
}

beforeEach(async () => {
  native.GetCSVSavePath.mockResolvedValue('/tmp/orders.csv')
  native.GetJSONSavePath.mockResolvedValue('/tmp/orders.json')
  native.GetBSONSavePath.mockResolvedValue('/tmp/orders')
  native.CheckToolAvailability.mockResolvedValue({ mongodump: true, mongodumpVersion: '100.11' })
  Object.assign(window.go!.main!.App!, native)
  render(
    <NotificationProvider>
      <ExportQueueProvider>
        <ExportButton />
      </ExportQueueProvider>
    </NotificationProvider>
  )
  fireEvent.click(button('Export collection'))
  await screen.findByText('Export with mongodump')
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('Collection export dialogs', () => {
  it('keeps CSV settings open when the destination is taken and accepts a different path', async () => {
    act(() => queue.queueCSVExport('other', 'db', 'items', { filePath: '/tmp/orders.csv' }))
    fireEvent.click(screen.getByText('Export as CSV'))
    fireEvent.click(screen.getByLabelText('Apply current filter'))
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('orders.csv')
    fireEvent.click(button('Add to Queue'))
    expect(screen.getByRole('alert')).toHaveTextContent(/choose a different name/i)
    expect(screen.getByLabelText('Apply current filter')).toBeChecked()
    expect(queue.exports).toHaveLength(1)

    native.GetCSVSavePath.mockResolvedValueOnce('/tmp/paid.csv')
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('paid.csv')
    fireEvent.click(button('Add to Queue'))
    expect(queue.exports.map(entry => entry.filePath)).toEqual(['/tmp/orders.csv', '/tmp/paid.csv'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('rejects a duplicate archive before starting mongodump and lets the user retry', async () => {
    act(() => { queue.trackZipExport('other', 'db', null, 'Dump', undefined, false, '/tmp/orders.archive') })
    fireEvent.click(screen.getByText('Export with mongodump'))
    await screen.findByText('mongodump 100.11')
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('orders.archive')
    fireEvent.click(button('Export'))
    expect(screen.getByRole('alert')).toHaveTextContent(/choose a different name/i)
    expect(native.ExportWithMongodump).not.toHaveBeenCalled()
    expect(queue.exports).toHaveLength(1)

    native.GetBSONSavePath.mockResolvedValueOnce('/tmp/other')
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('other.archive')
    fireEvent.click(button('Export'))
    expect(native.ExportWithMongodump).toHaveBeenCalledOnce()
    expect(screen.getByText('Export progress')).toBeVisible()
  })

  it('submits the selected JSON representation, filter and path exactly once', async () => {
    fireEvent.click(await screen.findByText('Export as JSON'))
    expect(screen.getByText('Entire collection')).toBeVisible()
    expect(button('Add to Queue')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'array' } })
    fireEvent.click(screen.getByLabelText('Pretty-print'))
    fireEvent.click(screen.getByLabelText('Apply current filter'))
    expect(screen.getByText('Filtered documents')).toBeVisible()
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('orders.json')
    expect(button('Add to Queue')).toHaveFocus()
    fireEvent.click(button('Add to Queue'))
    await waitFor(() => expect(native.ExportCollectionAsJSON).toHaveBeenCalledOnce())
    expect(native.ExportCollectionAsJSON).toHaveBeenCalledWith('active', 'shop', 'orders', '', {
      filePath: '/tmp/orders.json', pretty: true, array: true, filter,
    })
  })

  it('discards stale options and destinations on format switches and preserves CSV settings', async () => {
    fireEvent.click(screen.getByText('Export as JSON'))
    fireEvent.click(screen.getByLabelText('Apply current filter'))
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('orders.json')
    fireEvent.click(button('CSV'))
    expect(button('Add to Queue')).toBeDisabled()
    expect(screen.getByLabelText('Apply current filter')).not.toBeChecked()
    expect(screen.queryByText('orders.json')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Delimiter'), { target: { value: '\t' } })
    fireEvent.click(screen.getByLabelText('Include headers'))
    fireEvent.click(screen.getByLabelText('Flatten arrays'))
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('orders.csv')
    fireEvent.click(button('Add to Queue'))
    await waitFor(() => expect(native.ExportCollectionAsCSV).toHaveBeenCalledOnce())
    expect(native.ExportCollectionAsCSV).toHaveBeenCalledWith('active', 'shop', 'orders', '', {
      filePath: '/tmp/orders.csv', delimiter: '\t', includeHeaders: false, flattenArrays: false, filter: '',
    })
    expect(native.ExportCollectionAsJSON).not.toHaveBeenCalled()
  })

  it('does not queue a job when the native picker is cancelled', async () => {
    native.GetJSONSavePath.mockResolvedValueOnce(null)
    fireEvent.click(await screen.findByText('Export as JSON'))
    fireEvent.click(screen.getByText('Browse...'))
    await screen.findByText('Browse...')
    expect(button('Add to Queue')).toBeDisabled()
    fireEvent.click(button('Cancel'))
    expect(native.ExportCollectionAsJSON).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('checks the actual archive name and confirms cancellation without offering unsupported pause', async () => {
    fireEvent.click(await screen.findByText('Export with mongodump'))
    await screen.findByText('mongodump 100.11')
    fireEvent.click(screen.getByText('Browse...'))
    expect(await screen.findByText('orders.archive')).toBeVisible()
    expect(screen.getByText(/extension will be added/)).toBeVisible()
    fireEvent.click(button('Export'))
    expect(native.ExportWithMongodump).toHaveBeenCalledWith('active', {
      database: 'shop', collections: ['orders'], outputPath: '/tmp/orders',
    })
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument()
    fireEvent.click(button('Cancel'))
    expect(native.CancelExport).not.toHaveBeenCalled()
    const confirm = within(screen.getByRole('alertdialog'))
    fireEvent.click(confirm.getByRole('button', { name: 'Yes, Cancel Export' }))
    expect(native.CancelExport).toHaveBeenCalledOnce()
  })
})
