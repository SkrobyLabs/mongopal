import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockEventsOn } from '../test/setup'
import { NotificationProvider } from './NotificationContext'
import { useConnection } from './contexts/ConnectionContext'
import { useTab } from './contexts/TabContext'
import type { SchemaResult } from './contexts/SchemaContext'
import SchemaView from './SchemaView'

vi.mock('./contexts/ConnectionContext', () => ({ useConnection: vi.fn() }))
vi.mock('./contexts/TabContext', () => ({ useTab: vi.fn() }))

const props = { connectionId: 'dev', database: 'db', collection: 'orders' }
const schema: SchemaResult = {
  collection: props.collection,
  sampleSize: 8,
  totalDocs: 8,
  fields: {
    _id: { type: 'ObjectId', occurrence: 100 },
    items: {
      type: 'Array<Object>',
      occurrence: 87.5,
      arrayType: {
        type: 'Object',
        occurrence: 0,
        fields: { sku: { type: 'String | Null', occurrence: 62.5 } },
      },
    },
    'first.last': { type: 'String', occurrence: 100 },
    ['__proto__']: { type: 'Boolean', occurrence: 100 },
    ['<img src=x>']: { type: 'String', occurrence: 12.5 },
  },
}
const infer = vi.mocked(window.go!.main!.App!.InferCollectionSchema)
const save = vi.mocked(window.go!.main!.App!.ExportSchemaAsJSON)
const markTabActivated = vi.fn()
const connect = vi.fn()
const connection = { activeConnections: ['dev'], connectingIds: new Set<string>(), connect }
const tab = { id: 'schema-tab', type: 'schema', ...props }

function show() {
  return (
    <NotificationProvider>
      <SchemaView {...props} />
    </NotificationProvider>
  )
}

beforeEach(() => {
  infer.mockReset().mockResolvedValue(schema)
  save.mockResolvedValue(undefined)
  vi.mocked(useConnection).mockReturnValue(
    connection as unknown as ReturnType<typeof useConnection>
  )
  vi.mocked(useTab).mockReturnValue({ tabs: [tab], markTabActivated } as unknown as ReturnType<
    typeof useTab
  >)
})

describe('SchemaView', () => {
  it('keeps the real sample count, BSON types and fractional presence in a keyboard-expandable tree', async () => {
    const user = userEvent.setup()
    render(show())
    expect(await screen.findByText('Sampled 8 of 8 documents')).toBeVisible()
    expect(screen.getByText('5 fields')).toBeVisible()
    expect(screen.getByText('Array<Object>')).toBeVisible()
    expect(screen.getByText('87.5%')).toBeVisible()
    expect(screen.getByText('62.5%')).toBeVisible()
    expect(screen.getByText('String | Null')).toBeVisible()
    expect(screen.getByText('["first.last"]')).toBeVisible()
    expect(screen.getByText('__proto__')).toBeVisible()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    const items = screen.getByRole('button', { name: 'items' })
    expect(screen.getByRole('table')).toHaveTextContent('items[].sku')
    items.focus()
    await user.keyboard('{ArrowLeft}')
    expect(items).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('62.5%')).not.toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(items).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Enter}')
    expect(items).toHaveAttribute('aria-expanded', 'false')
  })

  it('applies the requested limit on refresh and reports the result independently', async () => {
    const user = userEvent.setup()
    render(show())
    await screen.findByRole('table')
    expect(infer).toHaveBeenCalledWith('dev', 'db', 'orders', 10)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sample size' }), '25')
    expect(infer).toHaveBeenCalledTimes(1)
    infer.mockResolvedValue({ ...schema, sampleSize: 22, totalDocs: 23 })
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Sampled 22 of 23 documents')).toBeVisible()
    expect(infer).toHaveBeenLastCalledWith('dev', 'db', 'orders', 25)
    expect(infer).toHaveBeenCalledTimes(2)
  })

  it('separates JSON from draft JSON Schema and exports the latter from either view', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText')
    const { container } = render(show())
    await screen.findByRole('table')
    const tree = screen.getByRole('tab', { name: 'Tree' })
    tree.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveFocus()
    expect(JSON.parse(container.querySelector('pre')!.textContent!)).toEqual(schema)
    expect(container.querySelector('img')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(JSON.parse(copy.mock.calls[0][0])).toEqual(schema)
    await user.click(screen.getByRole('button', { name: 'Export JSON Schema' }))
    expect(save).toHaveBeenCalledWith(expect.any(String), 'orders-schema.json')
    const exported = JSON.parse(save.mock.calls[0][0])
    expect(exported.$schema).toContain('2020-12')
    expect(exported.properties.items.items.properties.sku.oneOf).toEqual([
      { type: 'string' },
      { type: 'null' },
    ])
    expect(exported.properties['__proto__']).toEqual({ type: 'boolean' })
    await user.click(screen.getByRole('tab', { name: 'JSON Schema' }))
    expect(JSON.parse(container.querySelector('pre')!.textContent!)).toEqual(exported)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(JSON.parse(copy.mock.calls[1][0])).toEqual(exported)
    await user.click(screen.getByRole('button', { name: 'Export JSON Schema' }))
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  })

  it('does not auto-run a restored schema while another tab is active', async () => {
    const restored = { ...tab, restored: true }
    vi.mocked(useTab).mockReturnValue({
      tabs: [restored],
      currentTab: { type: 'collection' },
      markTabActivated,
    } as unknown as ReturnType<typeof useTab>)
    const { rerender } = render(show())
    expect(infer).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Analyze Schema' }))
    expect(markTabActivated).toHaveBeenCalledWith(tab.id)
    restored.restored = false
    rerender(show())
    await screen.findByRole('table')
    expect(infer).toHaveBeenCalledTimes(1)
  })

  it('does not query while connecting or disconnected', async () => {
    vi.mocked(useConnection).mockReturnValue({
      ...connection,
      activeConnections: [],
    } as unknown as ReturnType<typeof useConnection>)
    const { rerender } = render(show())
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(connect).toHaveBeenCalledWith('dev')
    vi.mocked(useConnection).mockReturnValue({
      ...connection,
      connectingIds: new Set(['dev']),
    } as unknown as ReturnType<typeof useConnection>)
    rerender(show())
    expect(screen.getByText('Connecting to database...')).toBeVisible()
    expect(infer).not.toHaveBeenCalled()
  })

  it('reports progress and unsubscribes when loading completes', async () => {
    let complete!: (schema: SchemaResult) => void
    infer.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve
        })
    )
    const unsubscribe = vi.fn()
    mockEventsOn.mockReturnValueOnce(unsubscribe)
    render(show())
    expect(screen.getByText('Analyzing schema...')).toBeVisible()
    const [event, update] = mockEventsOn.mock.calls[0]
    expect(event).toBe('schema:progress')
    for (const other of [
      { connectionId: 'other' },
      { database: 'elsewhere' },
      { collection: 'reports' },
    ]) {
      act(() => update({ ...props, ...other, current: 5, total: 50 }))
      expect(screen.queryByRole('progressbar')).toBeNull()
    }
    act(() => update({ ...props, current: 2, total: 10 }))
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '2')
    await act(async () => complete(schema))
    expect(unsubscribe).toHaveBeenCalled()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('allows retry and resampling after errors and empty results', async () => {
    infer.mockRejectedValueOnce(new Error('No permission')).mockResolvedValueOnce({
      ...schema,
      sampleSize: 0,
      totalDocs: 0,
      fields: {},
    })
    render(show())
    expect(await screen.findByText('No permission')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(/No schema found/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Export JSON Schema' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(screen.getByRole('table')).toBeVisible())
  })
})
