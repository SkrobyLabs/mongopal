import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import type { ContextMenuItem } from './types'

interface MenuProps {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

interface Submenu {
  index: number
  trigger: HTMLButtonElement
  keyboard: boolean
}

function Menu({ x, y, items, onClose, parent, back }: MenuProps & { parent?: Submenu; back?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [submenu, setSubmenu] = useState<Submenu>()
  const buttons = () => Array.from(ref.current!.querySelectorAll<HTMLButtonElement>(':scope > div > [role=menuitem]:enabled'))

  useLayoutEffect(() => {
    const el = ref.current!
    const rect = el.getBoundingClientRect()
    const origin = parent?.trigger.getBoundingClientRect()
    const left = origin && x + rect.width > window.innerWidth - 6 ? origin.left - rect.width : x
    el.style.left = Math.max(6, Math.min(left, window.innerWidth - rect.width - 6)) + 'px'
    el.style.top = Math.max(6, Math.min(y, window.innerHeight - rect.height - 6)) + 'px'
    if (!parent || parent.keyboard) buttons()[0]?.focus({ preventScroll: true })
  }, [x, y, parent])

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = buttons()
    const index = options.findIndex(el => el === document.activeElement)
    const trigger = options[index]
    switch (event.key) {
      case 'ArrowDown': options[(index + 1) % options.length]?.focus(); break
      case 'ArrowUp': options[(index + options.length - 1) % options.length]?.focus(); break
      case 'Home': options[0]?.focus(); break
      case 'End': options[options.length - 1]?.focus(); break
      case 'ArrowRight':
        if (trigger?.hasAttribute('aria-haspopup')) {
          setSubmenu({ index: Number(trigger.dataset.index), trigger, keyboard: true })
        }
        break
      case 'ArrowLeft': back?.(); break
      case 'Escape': (back ?? onClose)(); break
      case 'Tab': onClose(); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div role="menu" ref={ref} className="popover-panel workspace-menu" onKeyDown={handleKeys}>
      {items.map((item, index) => {
        if (item.type === 'separator') return <div role="separator" key={index}/>
        const expanded = submenu?.index === index
        const bounds = expanded && submenu.trigger.getBoundingClientRect()
        return (
          <div key={index} onMouseLeave={() => { if (expanded && !submenu.keyboard) setSubmenu(undefined) }}>
            <button role="menuitem" type="button" tabIndex={-1}
              aria-haspopup={item.children ? 'menu' : undefined}
              aria-expanded={item.children ? expanded : undefined}
              className={item.danger ? 'menu-danger' : ''}
              data-index={index} disabled={item.disabled}
              onMouseEnter={e => setSubmenu(item.children ? { index, trigger: e.currentTarget, keyboard: false } : undefined)}
              onClick={e => {
                if (item.children) setSubmenu({ index, trigger: e.currentTarget, keyboard: true })
                else {
                  onClose()
                  item.onClick?.()
                }
              }}>
              {item.icon ? <item.icon size={15}/> : <span className="w-[15px]"/>}
              {item.label}
              {item.children && <ChevronRight className="ml-auto" size={14}/>}
              {item.shortcut && <kbd className="ml-auto text-xs text-text-muted">{item.shortcut}</kbd>}
            </button>
            {item.children && bounds && (
              <Menu x={bounds.right - 2} y={bounds.top - 5} parent={submenu}
                items={item.children} onClose={onClose} back={() => {
                  submenu.trigger.focus()
                  setSubmenu(undefined)
                }}/>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ContextMenu(props: MenuProps) {
  const { onClose } = props
  const container = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!container.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('click', outside)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('click', outside)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  return createPortal(
    <div ref={container} onContextMenu={e => e.preventDefault()}>
      <Menu {...props} onClose={() => {
        onClose()
        opener?.focus({ preventScroll: true })
      }}/>
    </div>,
    document.body
  )
}
