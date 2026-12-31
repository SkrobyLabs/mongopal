import { useEffect } from 'react'

const modalSelector = ':is([role="dialog"], [role="alertdialog"])[aria-modal=true]'
const tabbable = 'button, input, select, textarea, a[href], [tabindex], [contenteditable=true]'
const visible = (element: HTMLElement) => !!element.getClientRects().length && !element.closest('[inert]')

function dialogs(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(modalSelector)].filter(visible)
}

export function hasModal(): boolean {
  return dialogs().length > 0
}

function stops(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(tabbable)].filter(node =>
    node.tabIndex >= 0 && !node.matches(':disabled') && visible(node))
}

// Sheets can be nested, portaled, or hidden while a transfer is running.
// Remember the opener of each visible layer, independent of its React owner.
export function useDialogFocus(): void {
  useEffect(() => {
    // The manager and transfer dialogs can stay mounted while hidden. Keep
    // their return targets even while a child takes over the visible stack.
    const triggers = new WeakMap<HTMLElement, HTMLElement | null>()
    const stack = new Set<HTMLElement>()
    let opener: HTMLElement | null = null
    const top = () => [...stack.keys()][stack.size - 1] ?? null
    function remember(event: Event) {
      if (event.target instanceof Element && event.target.closest(modalSelector) === top()) {
        opener = event.target.closest<HTMLElement>(tabbable) ?? opener
      }
    }
    function focusClickedButton(event: MouseEvent) {
      // WebKit leaves focus on the body when a button is clicked. Keep
      // subsequent keyboard events (especially Escape) inside the dialog.
      if (!(event.target instanceof Element) || document.activeElement !== document.body) return
      const button = event.target.closest<HTMLElement>('button:enabled, [role=button][tabindex]')
      if (button && top()?.contains(button)) button.focus({ preventScroll: true })
    }
    function sync() {
      const active = dialogs()
      let restore: HTMLElement | null = null
      for (const dialog of stack) {
        if (!active.includes(dialog)) {
          stack.delete(dialog)
          const previous = triggers.get(dialog)
          if (previous && visible(previous)) restore = previous
        }
      }
      for (const dialog of active) {
        if (stack.has(dialog)) continue
        stack.add(dialog)
        if (!triggers.has(dialog)) {
          const trigger = document.activeElement
          triggers.set(dialog, trigger instanceof HTMLElement && trigger !== document.body && !dialog.contains(trigger) ? trigger : opener)
        }
        if (restore && dialog.contains(restore)) continue
        const initial = dialog.querySelector<HTMLElement>('[data-dialog-initial]')
        if (initial && visible(initial)) initial.focus()
        else if (!dialog.contains(document.activeElement)) stops(dialog)[0]?.focus()
        restore = null
      }
      const current = top()
      document.body.toggleAttribute('data-modal-open', Boolean(current))
      if (restore && (!current || current.contains(restore))) restore.focus({ preventScroll: true })
    }
    function cycle(e: KeyboardEvent) {
      const dialog = top()
      if (!dialog || e.key !== 'Tab' || e.defaultPrevented || !visible(dialog)) return
      const items = stops(dialog)
      const current = items.findIndex(item => item === document.activeElement)
      if (current < 0 || (e.shiftKey ? current === 0 : current === items.length - 1)) {
        e.preventDefault()
        const target = e.shiftKey ? items[items.length - 1] : items[0]
        target?.focus()
      }
    }
    const observer = new MutationObserver(records => {
      // Ignore editor text updates and virtualized result rows.
      for (const record of records) {
        const changed = record.type === 'attributes' ? [record.target] : [...record.addedNodes, ...record.removedNodes]
        if (changed.some(node => node instanceof HTMLElement && (node.matches(modalSelector) || node.querySelector(modalSelector)))) {
          sync()
          return
        }
      }
    })
    sync()
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['aria-modal', 'hidden', 'inert'] })
    document.addEventListener('pointerdown', remember, true)
    document.addEventListener('click', focusClickedButton, true)
    document.addEventListener('focusin', remember)
    document.addEventListener('keydown', cycle, true)
    return () => {
      observer.disconnect()
      document.body.removeAttribute('data-modal-open')
      document.removeEventListener('pointerdown', remember, true)
      document.removeEventListener('click', focusClickedButton, true)
      document.removeEventListener('focusin', remember)
      document.removeEventListener('keydown', cycle, true)
    }
  }, [])
}
