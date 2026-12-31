import { useRef, useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryPopover } from './QueryPopover'

function QueryTab({ active }: { active: boolean }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <div style={{ display: active ? 'flex' : 'none' }}>
      <button ref={anchor}>History</button>
      {open && (
        <QueryPopover anchor={anchor} label="Query history" onClose={() => setOpen(false)}>
          <input aria-label="Filter queries" />
        </QueryPopover>
      )}
    </div>
  )
}

afterEach(() => { vi.unstubAllGlobals() })

it('dismisses the portaled popover when a keyboard tab switch hides its anchor', () => {
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  const { rerender } = render(<QueryTab active />)
  // jsdom has no layout. Give the opener a box for the first resize only.
  vi.spyOn(screen.getByRole('button'), 'getClientRects').mockReturnValueOnce({ length: 1 } as DOMRectList)
  act(() => resize())
  expect(screen.getByRole('textbox')).toHaveFocus()
  rerender(<QueryTab active={false} />)
  act(() => resize())
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  rerender(<QueryTab active />)
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})
