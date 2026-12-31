import { useLayoutEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'

export interface ConnectionMenuItem {
  label: string
  icon: LucideIcon
  onClick: () => void
  danger?: boolean
}

export interface ConnectionMenuState {
  x: number
  y: number
  trigger: HTMLButtonElement
  items: ConnectionMenuItem[]
}

export function ConnectionMenu({ x, y, trigger, items, onClose }: ConnectionMenuState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = ref.current
    if (!menu) return

    function position() {
      if (!menu) return
      menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`
      menu.style.top = `${Math.max(32, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`
    }
    function outside(event: MouseEvent) {
      if (!menu?.contains(event.target as Node) && !trigger.contains(event.target as Node)) onClose()
    }
    position()
    menu.querySelector('button')?.focus()
    window.addEventListener('resize', position)
    document.addEventListener('mousedown', outside)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('mousedown', outside)
    }
  }, [x, y, trigger, onClose])

  function dismiss() {
    onClose()
    trigger.focus({ preventScroll: true })
  }

  return (
    <div ref={ref} className="popover-panel connection-menu" role="menu"
      aria-label={trigger.getAttribute('aria-label') || 'Actions'}
      onKeyDown={event => {
        const actions = [...event.currentTarget.querySelectorAll('button')]
        const current = actions.indexOf(document.activeElement as HTMLButtonElement)
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Tab'].includes(event.key)) return
        event.stopPropagation()
        if (event.key !== 'Tab') event.preventDefault()
        if (event.key === 'Escape' || event.key === 'Tab') return dismiss()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? actions.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length
        actions[next]?.focus()
      }}>
      {items.map(({ label, icon: Icon, onClick, danger }) => (
        <div key={label}>
          {danger && <hr className="border-border my-1" />}
          <button role="menuitem" tabIndex={-1} className={danger ? 'text-error' : ''}
            onClick={() => { dismiss(); onClick() }}>
            <Icon size={15} /> {label}
          </button>
        </div>
      ))}
    </div>
  )
}
