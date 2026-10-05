import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NotificationProvider } from './NotificationContext'
import ExportManager from './ExportManager'
import { ExportQueueProvider, ImportOutcome, useExportQueue } from './contexts/ExportQueueContext'

vi.mock('../../wailsjs/runtime/runtime', () => ({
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
