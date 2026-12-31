import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CornerDownLeft, Search, X } from 'lucide-react'

interface QueryPopoverProps {
  anchor: RefObject<HTMLButtonElement>
  label: string
  onClose: () => void
  children: ReactNode
  width?: number
  align?: 'left' | 'right'
}

/** Popovers share viewport bounds, dismissal and focus behavior across the two toolbars. */
export function QueryPopover({ anchor, label, onClose, children, width = 384, align = 'left' }: QueryPopoverProps) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const button = anchor.current
    const menu = panel.current
    if (!button || !menu) return
    const position = () => {
      const rect = button.getBoundingClientRect()
      const margin = 8
      const left = align === 'right' ? rect.right - width : rect.left
      const top = rect.bottom + 6
      const spaceBelow = window.innerHeight - top - margin
      const above = spaceBelow < 200 && rect.top > spaceBelow
      menu.style.left = Math.max(margin, Math.min(left, window.innerWidth - width - margin)) + 'px'
      menu.style.top = above ? 'auto' : top + 'px'
      menu.style.bottom = above ? window.innerHeight - rect.top + 6 + 'px' : 'auto'
      menu.style.maxHeight = Math.max(0, above ? rect.top - 6 - margin : spaceBelow) + 'px'
    }
    position()
    // Switching tabs hides the anchor without moving focus out of the portal.
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      if (!button.getClientRects().length) close.current()
      else position()
    }) : null
    observer?.observe(button)
    window.addEventListener('resize', position)
    const initial = menu.querySelector<HTMLElement>('[data-query-initial]') ?? menu.querySelector<HTMLElement>('button, input')
    initial?.focus({ preventScroll: true })
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', position)
      if (menu.contains(document.activeElement) || document.activeElement === document.body) {
        button.focus({ preventScroll: true })
      }
    }
  }, [align, anchor, width])

  useEffect(() => {
    const outside = (e: Event) => {
      if (e.target instanceof Node && !anchor.current?.contains(e.target) && !panel.current?.contains(e.target)) {
        close.current()
      }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close.current()
      }
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('scroll', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('scroll', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [anchor])

  return createPortal(
    <div role="group" aria-label={label} ref={panel} className="popover-panel query-popover" style={{ width }}>
      {children}
    </div>,
    document.body
  )
}

interface QueryChoice {
  title: string
  detail: string
  language: 'SQL' | 'MongoDB'
  search?: string
  onSelect: () => void
}

interface QueryListProps extends Omit<QueryPopoverProps, 'children'> {
  placeholder: string
  empty: string
  choices: QueryChoice[]
  footer?: ReactNode
  history?: boolean
}

/** History and saved queries both load a buffer. Neither runs it. */
export function QueryList({ placeholder, empty, choices, footer, history, ...popover }: QueryListProps) {
  const [filter, setFilter] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const search = filter.toLowerCase().trim()
  const items = search
    ? choices.filter(item => [item.title, item.detail, item.language, item.search].some(part => part?.toLowerCase().includes(search)))
    : choices
  const load = (item: QueryChoice) => {
    item.onSelect()
    popover.onClose()
  }

  useEffect(() => {
    list.current?.children.item(index)?.scrollIntoView?.({ block: 'nearest' })
  }, [index])

  return (
    <QueryPopover {...popover}>
      <div className="query-popover-heading">
        <h3>{popover.label}</h3>
        <button className="icon-btn" title={`Close ${popover.label}`} onClick={popover.onClose}><X size={15} /></button>
      </div>
      <div className="query-search mx-3 mb-2">
        <Search size={15} />
        <input
          data-query-initial
          type="text"
          className="input"
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-controls={listId}
          value={filter}
          onChange={event => { setFilter(event.target.value); setIndex(0) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex(Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))))
            } else if (e.key === 'Enter' && items[index]) {
              e.preventDefault()
              load(items[index])
            }
          }}
        />
      </div>
      <div id={listId} ref={list} className="query-choice-list">
        {!items.length && <p className="p-4 text-center text-text-muted">{search ? 'No matching queries' : empty}</p>}
        {items.map((item, i) => (
          <button
            key={i}
            className="query-choice"
            data-active={index === i}
            title={item.title}
            onClick={() => load(item)}
            onMouseMove={() => setIndex(i)}
            onFocus={() => setIndex(i)}
          >
            <span className="min-w-0 flex-1">
              <span className={`block truncate ${history ? 'font-mono text-xs' : 'font-medium'}`}>{item.title}</span>
              <span className="mt-0.5 flex items-center gap-2 text-text-muted text-xs">
                <span className="font-medium">{item.language}</span>
                <span className="truncate">{item.detail}</span>
              </span>
            </span>
            {index === i && <CornerDownLeft size={14} />}
          </button>
        ))}
      </div>
      <div className="query-popover-footer">
        {footer}
        <div className="ml-auto flex items-center text-xs gap-2 text-text-muted">
          {history && <span>↑ ↓ Navigate</span>}
          <button className="btn btn-secondary" disabled={!items[index]} onClick={() => load(items[index])}>
            <CornerDownLeft size={14} /> Load query
          </button>
        </div>
      </div>
    </QueryPopover>
  )
}
