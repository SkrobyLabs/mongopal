import { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Check, ChevronDown, ChevronUp, CircleAlert, CircleCheck, Copy, Info, TriangleAlert, X } from 'lucide-react'
import './Notifications.css'

// Notification type union
export type NotificationType = 'info' | 'success' | 'warning' | 'error'

// Notification options
export interface NotificationOptions {
  duration?: number
  dismissible?: boolean
  silent?: boolean // If true, show toast but don't add to history
}

// Internal notification structure
export interface Notification {
  id: number
  type: NotificationType
  message: string
  duration: number
  dismissible: boolean
  count?: number
  silent?: boolean // If true, don't add to history
}

// History entry with timestamp and importance
export interface NotificationHistoryEntry extends Notification {
  timestamp: string
  important: boolean
}

// Notify helper functions
export interface NotifyFunctions {
  info: (message: string, options?: NotificationOptions) => number
  success: (message: string, options?: NotificationOptions) => number
  warning: (message: string, options?: NotificationOptions) => number
  error: (message: string, options?: NotificationOptions) => number
}

// Context value type
export interface NotificationContextValue {
  notify: NotifyFunctions
  removeNotification: (id: number) => void
  clearAllNotifications: () => void
  notificationHistory: NotificationHistoryEntry[]
  showHistory: boolean
  unreadCount: number
  toggleHistory: () => void
  closeHistory: () => void
  clearHistory: () => void
}

// Provider props
export interface NotificationProviderProps {
  children: ReactNode
}

interface PendingNotification {
  notification: Notification
  dialog: HTMLElement | null
}

interface NotificationState {
  pending: PendingNotification[]
  notificationHistory: NotificationHistoryEntry[]
  showHistory: boolean
  unreadCount: number
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined)
const MAX_VISIBLE_NOTIFICATIONS = 4
const MAX_HISTORY_SIZE = 50

// Keep the queue, history and unread count in a single pure state update.
// React can replay updates, so a dismissal must not schedule additional writes.
function dismiss(state: NotificationState, timestamp: string, id?: number): NotificationState {
  const matches = ({ notification }: PendingNotification) =>
    id == null ? notification.dismissible : notification.id === id
  const removed = state.pending.filter(matches)
  if (!removed.length) return state
  const entries = removed.filter(item => !item.notification.silent).map(({ notification }) => ({
    ...notification,
    timestamp,
    important: notification.type === 'error',
  }))
  return {
    ...state,
    pending: state.pending.filter(item => !matches(item)),
    notificationHistory: [...entries.reverse(), ...state.notificationHistory].slice(0, MAX_HISTORY_SIZE),
    unreadCount: state.showHistory ? 0 : state.unreadCount + entries.length,
  }
}

export function NotificationProvider({ children }: NotificationProviderProps) {
  const [state, setState] = useState<NotificationState>({
    pending: [], notificationHistory: [], showHistory: false, unreadCount: 0,
  })
  const nextId = useRef(0)
  const { pending, notificationHistory, showHistory, unreadCount } = state

  const notify = useMemo<NotifyFunctions>(() => {
    function add(type: NotificationType, message: string, options: NotificationOptions = {}) {
      const notification: Notification = {
        id: ++nextId.current, type, message,
        duration: options.duration ?? (type === 'error' ? 8000 : 5000),
        dismissible: options.dismissible ?? true,
        silent: options.silent,
      }
      const dialog = document.activeElement?.closest<HTMLElement>('[aria-modal="true"]') ?? null
      const timestamp = new Date().toISOString()
      setState(previous => {
        const queue = previous.pending
        const last = queue[queue.length - 1]
        const prior = last?.notification
        if (prior && last.dialog === dialog && prior.message === message && prior.type === type &&
            prior.duration === notification.duration && prior.dismissible === notification.dismissible &&
            !!prior.silent === !!notification.silent) {
          const grouped = { ...prior, count: (prior.count ?? 1) + 1 }
          return { ...previous, pending: [...queue.slice(0, -1), { notification: grouped, dialog }] }
        }
        const next = { ...previous, pending: [...queue, { notification, dialog }] }
        return previous.showHistory && notification.dismissible ? dismiss(next, timestamp, notification.id) : next
      })
      return notification.id
    }
    return {
      info: (message, options) => add('info', message, options),
      success: (message, options) => add('success', message, options),
      warning: (message, options) => add('warning', message, options),
      error: (message, options) => add('error', message, options),
    }
  }, [])

  const removeNotification = useCallback((id: number) => {
    const timestamp = new Date().toISOString()
    setState(previous => dismiss(previous, timestamp, id))
  }, [])

  const clearAllNotifications = useCallback(() => {
    const timestamp = new Date().toISOString()
    setState(previous => dismiss(previous, timestamp))
  }, [])

  const clearHistory = useCallback(() => {
    setState(previous => ({ ...previous, notificationHistory: [], unreadCount: 0 }))
  }, [])

  const toggleHistory = useCallback(() => {
    // The drawer replaces the toast stack. Include current messages immediately
    // so opening the bell during a toast doesn't present an empty history.
    const timestamp = new Date().toISOString()
    setState(previous => ({
      ...(previous.showHistory ? previous : dismiss(previous, timestamp)),
      showHistory: !previous.showHistory,
      unreadCount: 0,
    }))
  }, [])

  const closeHistory = useCallback(() => {
    setState(previous => ({ ...previous, showHistory: false }))
  }, [])

  const context = useMemo(() => ({
    notify, removeNotification, clearAllNotifications, notificationHistory, showHistory,
    unreadCount, toggleHistory, closeHistory, clearHistory,
  }), [notify, removeNotification, clearAllNotifications, notificationHistory, showHistory,
    unreadCount, toggleHistory, closeHistory, clearHistory])

  return (
    <NotificationContext.Provider value={context}>
      {children}
      {!!pending.length && <NotificationContainer pending={pending} />}
    </NotificationContext.Provider>
  )
}

export function useNotification(): NotificationContextValue {
  const context = useContext(NotificationContext)
  if (!context) throw new Error('useNotification must be used within NotificationProvider')
  return context
}

const severity = {
  info: { label: 'Info', icon: Info },
  success: { label: 'Success', icon: CircleCheck },
  warning: { label: 'Warning', icon: TriangleAlert },
  error: { label: 'Error', icon: CircleAlert },
}

function CopyMessage({ message, title }: { message: string, title: string }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(''), 2000)
    return () => clearTimeout(timer)
  }, [result])

  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setResult('Copied')
    } catch {
      setResult('Copy failed')
    }
  }

  const Icon = result === 'Copied' ? Check : result ? CircleAlert : Copy
  return (
    <button type="button" className="icon-btn" onClick={copy} title={result || title} aria-label={result || title}>
      <Icon size={14} className={result === 'Copied' ? 'text-primary' : result ? 'text-error' : ''} />
    </button>
  )
}

function NotificationContainer({ pending }: { pending: PendingNotification[] }) {
  const { clearAllNotifications, showHistory } = useNotification()
  const [expanded, setExpanded] = useState(false)
  const dismissibleCount = pending.filter(item => item.notification.dismissible).length
  const hiddenCount = pending.length - MAX_VISIBLE_NOTIFICATIONS
  const displayed = expanded ? pending : pending.slice(-MAX_VISIBLE_NOTIFICATIONS)
  useEffect(() => {
    if (hiddenCount <= 0) setExpanded(false)
  }, [hiddenCount])

  return (
    <div className="notification-stack" role="region" aria-label="Notifications" hidden={showHistory}>
      {dismissibleCount > 1 && (
        <button className="btn btn-secondary self-end" onClick={clearAllNotifications}>
          Clear all ({dismissibleCount})
        </button>
      )}
      {displayed.map((item, index) => (
        <NotificationItem key={item.notification.id} notification={item.notification}
          dialog={index === displayed.length - 1 ? item.dialog : null} />
      ))}
      {hiddenCount > 0 && (
        <button className="btn btn-secondary" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? <>Show less <ChevronUp size={14} /></> : (
            <>+{hiddenCount} more {hiddenCount === 1 ? 'notification' : 'notifications'} <ChevronDown size={14} /></>
          )}
        </button>
      )}
    </div>
  )
}

function NotificationItem({ notification, dialog }: PendingNotification) {
  const { removeNotification } = useNotification()
  const { id, type, message, dismissible, duration, count } = notification
  const { icon: Icon, label } = severity[type]
  const [hovering, setHovering] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(duration)

  useEffect(() => {
    if (duration <= 0 || hovering || focused) return
    const started = Date.now()
    const timer = setTimeout(() => removeNotification(id), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - started))
    }
  }, [id, duration, hovering, focused, removeNotification])

  function toast(inDialog: boolean) {
    return (
      <div className={inDialog ? 'notification-inline' : 'notification-toast'} data-severity={type}
        onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
        <Icon size={16} className="notification-icon" />
        <div className="notification-message" role={type === 'error' ? 'alert' : 'status'}>
          <span className="sr-only">{label} </span>
          <span>{message}</span>
          {count && count > 1 && <span className="ml-1 text-xs text-text-muted">({count}×)</span>}
        </div>
        {type === 'error' && <CopyMessage message={message} title="Copy error message" />}
        {dismissible && (
          <button type="button" className="icon-btn" onClick={() => removeNotification(id)} title="Dismiss" aria-label="Dismiss">
            <X size={15} />
          </button>
        )}
      </div>
    )
  }

  // The floating stack is hidden while a modal is active. Keep feedback from
  // actions inside a dialog in its flow, clear of the footer controls.
  return <>{toast(false)}{dialog && createPortal(toast(true), dialog)}</>
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
})

export function NotificationHistoryDrawer() {
  const { notificationHistory, showHistory, closeHistory, clearHistory } = useNotification()
  const drawer = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  const dismissDrawer = useCallback(() => {
    closeHistory()
    document.querySelector<HTMLElement>('[data-notification-history-toggle]')?.focus({ preventScroll: true })
  }, [closeHistory])

  useEffect(() => {
    if (!showHistory) return
    const outside = (event: Event) => {
      if (!(event.target instanceof Element)) return
      if (drawer.current?.contains(event.target) || event.target.closest('[data-notification-history-toggle]')) return
      closeHistory()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      dismissDrawer()
    }
    closeButton.current?.focus({ preventScroll: true })
    document.addEventListener('mousedown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [showHistory, closeHistory, dismissDrawer])

  if (!showHistory) return null

  return (
    <aside className="notification-history dialog-panel" id="notification-history" role="dialog"
      aria-label="Notification History" ref={drawer}>
      <header className="dialog-header">
        <span className="dialog-mark"><Bell size={16} /></span>
        <h2 className="dialog-title">Notification History</h2>
        <span className="text-xs text-text-muted">({notificationHistory.length})</span>
        <button className="icon-btn ml-auto" ref={closeButton} onClick={dismissDrawer} title="Close" aria-label="Close">
          <X size={16} />
        </button>
      </header>
      {notificationHistory.length === 0 ? (
        <p className="text-text-muted p-10 text-center" role="status">No notifications yet</p>
      ) : (
        <>
          <ol aria-label="Past notifications">
            {notificationHistory.map(({ type, id, message, count, timestamp }) => {
              const { label, icon: Icon } = severity[type]
              const date = new Date(timestamp)
              return (
                <li key={id} data-severity={type}>
                  <span className="notification-mark"><Icon size={16} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-x-2">
                      <strong className="font-semibold">{label}</strong>
                      {count && count > 1 && <span className="text-xs text-text-muted">{count}×</span>}
                      <time className="ml-auto text-xs text-text-muted" dateTime={timestamp} title={date.toLocaleString()}>
                        {timeFormat.format(date)}
                      </time>
                    </div>
                    <p className="notification-message">{message}</p>
                  </div>
                  <CopyMessage title="Copy message" message={message} />
                </li>
              )
            })}
          </ol>
          <footer className="dialog-footer">
            <button className="btn btn-ghost" title="Clear history" onClick={() => {
              clearHistory()
              closeButton.current?.focus()
            }}>Clear all</button>
          </footer>
        </>
      )}
    </aside>
  )
}

export function NotificationHistoryButton() {
  const { unreadCount, showHistory, toggleHistory } = useNotification()
  const label = 'Notification history' + (unreadCount ? ' (' + unreadCount + ' unread)' : '')
  return (
    <button data-notification-history-toggle className="notification-toggle" onClick={toggleHistory}
      title={label} aria-label={label} aria-expanded={showHistory}
      aria-controls={showHistory ? 'notification-history' : undefined} aria-haspopup="dialog">
      <Bell size={15} />
      {unreadCount > 0 && <span>{unreadCount > 99 ? '99+' : unreadCount}</span>}
    </button>
  )
}

export default NotificationContext
