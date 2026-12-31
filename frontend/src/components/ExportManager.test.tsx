import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { NotificationProvider } from './NotificationContext'
import ExportManager from './ExportManager'
import { ExportQueueProvider, ImportOutcome, useExportQueue, type ExportQueueContextValue } from './contexts/ExportQueueContext'

vi.mock('../events', () => ({
  EventsOn: vi.fn(() => () => undefined),
}))

const terminalImports: Array<{ label: string, outcome: ImportOutcome, processedDocs: number, totalDocs: number }> = [
  { label: 'Successful import', outcome: 'success', processedDocs: 10, totalDocs: 10 },
  { label: 'Partial import', outcome: 'partial', processedDocs: 8, totalDocs: 10 },
  { label: 'Failed import', outcome: 'failed', processedDocs: 3, totalDocs: 10 },
  { label: 'Cancelled import', outcome: 'cancelled', processedDocs: 4, totalDocs: 10 },
]

function TransferHistoryFixture({ openers }: { openers: Record<ImportOutcome, () => void> }): React.ReactElement {
  const { trackImport, updateTrackedImport, completeTrackedImport } = useExportQueue()

  const addTerminalImports = (): void => {
    terminalImports.forEach(({ label, outcome, processedDocs, totalDocs }) => {
      const importId = trackImport('conn1', 'testdb', ['users'], label, openers[outcome])
      updateTrackedImport(importId, { processedDocs, totalDocs, progress: Math.round((processedDocs / totalDocs) * 100) })
      completeTrackedImport(importId, outcome)
    })
  }

  return (
    <>
      <button onClick={addTerminalImports}>Prepare transfer history</button>
      <ExportManager />
    </>
  )
}

describe('ExportManager', () => {
  it('shows retained terminal import outcomes and reopens their details', () => {
    const openers: Record<ImportOutcome, () => void> = {
      success: vi.fn(),
      partial: vi.fn(),
      failed: vi.fn(),
      cancelled: vi.fn(),
    }

    render(
      <NotificationProvider>
        <ExportQueueProvider>
          <TransferHistoryFixture openers={openers} />
        </ExportQueueProvider>
      </NotificationProvider>
    )

    fireEvent.click(screen.getByText('Prepare transfer history'))
    fireEvent.click(screen.getByTitle('Transfer manager'))

    expect(screen.getByText('Completed import - 10 docs - just now')).toBeInTheDocument()
    expect(screen.getByText('Partially completed import - 8 docs - just now')).toBeInTheDocument()
    expect(screen.getByText('Failed import - 3 docs - just now')).toBeInTheDocument()
    expect(screen.getByText('Cancelled import - 4 docs - just now')).toBeInTheDocument()

    terminalImports.forEach(({ label, outcome }) => {
      fireEvent.click(screen.getByText(label))
      expect(openers[outcome]).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByTitle('Transfer manager'))
    })
  })
})

describe('Transfer controls', () => {
  function setup() {
    let queue!: ExportQueueContextValue
    function Manager() {
      queue = useExportQueue()
      return <ExportManager />
    }
    render(
      <NotificationProvider>
        <ExportQueueProvider>
          <Manager />
        </ExportQueueProvider>
      </NotificationProvider>
    )
    return () => queue
  }

  it('requires explicit confirmation before global export cancellation and leaves imports alone', () => {
    const cancelExport = vi.fn()
    const cancelImport = vi.fn()
    const pauseExport = vi.fn()
    Object.assign(window.go!.main!.App!, { CancelExport: cancelExport, CancelImport: cancelImport, PauseExport: pauseExport })
    const context = setup()
    act(() => {
      context().trackZipExport('conn1', 'orders', null, 'First')
      context().trackZipExport('conn2', 'customers', null, 'Second')
      context().trackImport('conn1', 'shop', null, 'Restore', undefined, false)
    })
    fireEvent.click(screen.getByTitle('Transfer manager'))
    const panel = within(screen.getByRole('complementary'))
    expect(panel.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument()
    fireEvent.click(panel.getAllByRole('button', { name: 'Pause all supported exports' })[0])
    expect(pauseExport).toHaveBeenCalledOnce()
    fireEvent.click(panel.getAllByRole('button', { name: 'Cancel all running exports' })[0])
    expect(cancelExport).not.toHaveBeenCalled()
    const confirm = within(screen.getByRole('alertdialog'))
    expect(confirm.getByText(/stops all 2 running exports/)).toBeVisible()
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel all running exports' }))
    expect(cancelExport).toHaveBeenCalledOnce()
    expect(cancelImport).not.toHaveBeenCalled()
    expect(context().imports).toHaveLength(1)
  })

  it('opens the original report after a later job takes over the import dialog', () => {
    const context = setup()
    const show = vi.fn()
    act(() => {
      const id = context().trackImport('conn1', 'shop', ['orders'], 'First import', show)
      context().completeTrackedImport(id, 'partial', {
        connection: 'Development', target: 'shop.orders', source: 'C:\\imports\\orders.csv',
        action: 'Keep existing', canReopen: () => false, outcome: 'partial',
        result: { databases: [], documentsInserted: 34, documentsSkipped: 1, errors: ['Invalid row 17'] },
      })
      context().trackImport('conn1', 'shop', ['customers'], 'Second import', show)
    })
    fireEvent.click(screen.getByTitle('Transfer manager'))
    fireEvent.click(screen.getByRole('button', { name: 'First import' }))
    expect(show).not.toHaveBeenCalled()
    const report = within(screen.getByRole('dialog'))
    expect(report.getByText('orders.csv')).toBeVisible()
    expect(report.getByText('shop.orders')).toBeVisible()
    expect(report.getByText('Import Completed with Errors')).toBeVisible()
    expect(report.getByText('Invalid row 17')).toBeVisible()
    fireEvent.click(report.getByText('Done'))
    fireEvent.click(screen.getByTitle('Transfer manager'))
    fireEvent.click(screen.getByText('Clear history'))
    expect(screen.queryByText('First import')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Second import' })).toBeVisible()
  })

  it('handles the empty state and returns focus to the indicator after Escape', () => {
    setup()
    const indicator = screen.getByTitle('Transfer manager')
    indicator.focus()
    fireEvent.click(indicator)
    expect(screen.getByText('No transfers yet')).toBeVisible()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(indicator).toHaveFocus()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })
})
