import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import PerformancePanel, { type PerformanceMetrics } from './PerformancePanel'

const MB = 1024 * 1024
const reading: PerformanceMetrics = {
  heapAlloc: 48 * MB, heapSys: 65 * MB, heapIdle: 15 * MB, heapInuse: 50 * MB,
  heapReleased: 0, stackInuse: 4 * MB, sys: 85 * MB, totalAllocated: 409 * MB,
  goroutines: 32, numGC: 28, lastGCPauseNs: 210000, activeConnections: 1,
  uptimeSeconds: 2520, timestamp: '2026-10-18T12:00:00Z',
}

describe('PerformancePanel', () => {
  const getMetrics = vi.fn<() => Promise<PerformanceMetrics | null>>()
  const forceGC = vi.fn<() => Promise<void>>()
  const close = vi.fn()
  const open = async () => {
    const view = render(<PerformancePanel onClose={close} />)
    await act(async () => {})
    return view
  }

  beforeEach(() => {
    vi.useFakeTimers()
    getMetrics.mockReset().mockResolvedValue(reading)
    forceGC.mockReset().mockResolvedValue(undefined)
    vi.stubGlobal('go', { main: { App: { GetPerformanceMetrics: getMetrics, ForceGC: forceGC } } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('shows actual memory, runtime, connection count and uptime with units', async () => {
    await open()
    expect(screen.getByRole('dialog', { name: 'Performance' })).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Uptime 42m 0s')).toBeInTheDocument()
    expect(screen.getByText('Heap Used').nextElementSibling).toHaveTextContent('48 MB')
    expect(screen.getByText('Goroutines').nextElementSibling).toHaveTextContent('32')
    expect(screen.getByText('Active connections').nextElementSibling).toHaveTextContent('1')
    expect(screen.getByText('Heap from OS').nextElementSibling).toHaveTextContent('65 MB')
    expect(screen.getByText('Heap in use').nextElementSibling).toHaveTextContent('50 MB')
    expect(screen.getByText('Stack in use').nextElementSibling).toHaveTextContent('4 MB')
    expect(screen.getByText('System memory').nextElementSibling).toHaveTextContent('85 MB')
    expect(screen.getByText('Total allocated (cumulative)').nextElementSibling).toHaveTextContent('409 MB')
    expect(screen.getByText('GC cycles').nextElementSibling).toHaveTextContent('28')
    expect(screen.getByText('Last GC pause').nextElementSibling).toHaveTextContent('210.00 µs')
    expect(screen.getByRole('combobox', { name: 'Refresh interval' })).toHaveValue('1500')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(close).toHaveBeenCalledOnce()
  })

  it('uses the selected interval, bounds history, and stops sampling when closed', async () => {
    const { container, unmount } = await open()
    expect(container.querySelectorAll('polyline')).toHaveLength(0)
    getMetrics.mockResolvedValue({ ...reading, heapAlloc: 51 * MB, lastGCPauseNs: 1000000 })
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(getMetrics).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Heap Used').nextElementSibling).toHaveTextContent('51 MB')
    expect(screen.getByText('Last GC pause').nextElementSibling).toHaveTextContent('1.00 ms')
    expect(container.querySelectorAll('polyline')).toHaveLength(3)
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: '500' } })
    })
    await act(() => vi.advanceTimersByTimeAsync(500 * 65))
    expect(getMetrics).toHaveBeenCalledTimes(68)
    expect(container.querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(60)
    unmount()
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(getMetrics).toHaveBeenCalledTimes(68)
  })

  it('ignores delayed responses when paused, skips overlapping polls and resumes immediately', async () => {
    let finish!: (metrics: PerformanceMetrics) => void
    getMetrics.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await open()
    expect(screen.getByText('Loading metrics…')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(getMetrics).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByTitle('Pause polling'))
    await act(async () => finish({ ...reading, goroutines: 88 }))
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(getMetrics).toHaveBeenCalledOnce()
    expect(screen.getByText('Resume to load metrics.')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByTitle('Resume polling')) })
    expect(getMetrics).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Goroutines').nextElementSibling).toHaveTextContent('32')
  })

  it('takes only one fresh reading after forcing GC while paused', async () => {
    await open()
    fireEvent.click(screen.getByTitle('Pause polling'))
    getMetrics.mockResolvedValue({ ...reading, numGC: 29 })
    await act(async () => { fireEvent.click(screen.getByText('Force GC')) })
    expect(forceGC).toHaveBeenCalledOnce()
    expect(screen.getByText('GC cycles').nextElementSibling).toHaveTextContent('29')
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(getMetrics).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Paused')).toBeInTheDocument()
  })

  it('reports collection failures without claiming success or losing the current readings', async () => {
    forceGC.mockRejectedValueOnce(new Error('Unavailable'))
    await open()
    await act(async () => { fireEvent.click(screen.getByText('Force GC')) })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not trigger garbage collection.')
    expect(getMetrics).toHaveBeenCalledOnce()
    expect(screen.getByText('Heap Used').nextElementSibling).toHaveTextContent('48 MB')
  })

  it('recovers from missing data on a later sample and formats large counters', async () => {
    getMetrics.mockResolvedValueOnce(null).mockResolvedValue({
      ...reading, totalAllocated: 3 * 1024 ** 4, uptimeSeconds: 90065, heapAlloc: 0,
    })
    await open()
    expect(screen.getByRole('alert')).toHaveTextContent('Performance metrics are unavailable.')
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Uptime 1d 1h 1m 5s')).toBeInTheDocument()
    expect(screen.getByText('Total allocated (cumulative)').nextElementSibling).toHaveTextContent('3 TB')
    expect(screen.getByText('Heap Used').nextElementSibling).toHaveTextContent('0 B')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(close).toHaveBeenCalledOnce()
  })
})
