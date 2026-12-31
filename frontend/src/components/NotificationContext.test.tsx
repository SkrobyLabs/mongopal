import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StrictMode } from 'react'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { NotificationProvider, useNotification, NotificationHistoryButton, NotificationHistoryDrawer, NotifyFunctions, NotificationHistoryEntry } from './NotificationContext'

// Context type for test consumer callback
interface TestContext {
  notify: NotifyFunctions
  removeNotification: (id: number) => void
  notificationHistory: NotificationHistoryEntry[]
  unreadCount: number
  toggleHistory: () => void
  closeHistory: () => void
  clearHistory: () => void
}

interface TestConsumerProps {
  onMount?: (context: TestContext) => void
}

// Test component that uses the notification context
function TestConsumer({ onMount }: TestConsumerProps): React.ReactElement {
  const { notify, removeNotification, notificationHistory, unreadCount, toggleHistory, closeHistory, clearHistory } = useNotification()

  // Call onMount with the notify functions for test access
  if (onMount) {
    onMount({ notify, removeNotification, notificationHistory, unreadCount, toggleHistory, closeHistory, clearHistory })
  }

  return (
    <div>
      <button onClick={() => notify.info('Info message')}>Info</button>
      <button onClick={() => notify.success('Success message')}>Success</button>
      <button onClick={() => notify.warning('Warning message')}>Warning</button>
      <button onClick={() => notify.error('Error message')}>Error</button>
    </div>
  )
}

describe('NotificationContext', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('useNotification hook', () => {
    it('throws error when used outside provider', () => {
      // Suppress console.error for this test
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      expect(() => {
        render(<TestConsumer />)
      }).toThrow('useNotification must be used within NotificationProvider')

      consoleSpy.mockRestore()
    })
  })

  describe('notification types', () => {
    it('adds info notification', async () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))
      expect(screen.getByText('Info message')).toBeInTheDocument()
    })

    it('adds success notification', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Success'))
      expect(screen.getByText('Success message')).toBeInTheDocument()
    })

    it('adds warning notification', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Warning'))
      expect(screen.getByText('Warning message')).toBeInTheDocument()
    })

    it('adds error notification', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Error'))
      expect(screen.getByText('Error message')).toBeInTheDocument()
    })
  })

  describe('multiple notifications', () => {
    it('displays multiple notifications', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByText('Success'))
      fireEvent.click(screen.getByText('Error'))

      expect(screen.getByText('Info message')).toBeInTheDocument()
      expect(screen.getByText('Success message')).toBeInTheDocument()
      expect(screen.getByText('Error message')).toBeInTheDocument()
    })
  })

  describe('auto-dismiss', () => {
    it('auto-dismisses info notification after 5 seconds', async () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))
      expect(screen.getByText('Info message')).toBeInTheDocument()

      // Fast-forward 5 seconds
      act(() => {
        vi.advanceTimersByTime(5000)
      })

      expect(screen.queryByText('Info message')).not.toBeInTheDocument()
    })

    it('auto-dismisses error notification after 8 seconds', async () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Error'))
      expect(screen.getByText('Error message')).toBeInTheDocument()

      // After 5 seconds, error should still be visible
      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(screen.getByText('Error message')).toBeInTheDocument()

      // After 8 seconds total, error should be gone
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(screen.queryByText('Error message')).not.toBeInTheDocument()
    })
  })

  describe('manual dismiss', () => {
    it('dismisses notification when dismiss button clicked', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))
      expect(screen.getByText('Info message')).toBeInTheDocument()

      // Click dismiss button
      fireEvent.click(screen.getByTitle('Dismiss'))
      expect(screen.queryByText('Info message')).not.toBeInTheDocument()
    })
  })

  describe('notification options', () => {
    it('respects custom duration option', () => {
      let notifyFn: NotifyFunctions | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={({ notify }) => { notifyFn = notify }} />
        </NotificationProvider>
      )

      act(() => {
        notifyFn!.info('Custom duration', { duration: 1000 })
      })

      expect(screen.getByText('Custom duration')).toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(1000)
      })

      expect(screen.queryByText('Custom duration')).not.toBeInTheDocument()
    })

    it('does not auto-dismiss when duration is 0', () => {
      let notifyFn: NotifyFunctions | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={({ notify }) => { notifyFn = notify }} />
        </NotificationProvider>
      )

      act(() => {
        notifyFn!.info('Persistent notification', { duration: 0 })
      })

      expect(screen.getByText('Persistent notification')).toBeInTheDocument()

      // Even after a long time, notification should persist
      act(() => {
        vi.advanceTimersByTime(60000)
      })

      expect(screen.getByText('Persistent notification')).toBeInTheDocument()
    })

    it('hides dismiss button when dismissible is false', () => {
      let notifyFn: NotifyFunctions | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={({ notify }) => { notifyFn = notify }} />
        </NotificationProvider>
      )

      act(() => {
        notifyFn!.info('Non-dismissible', { dismissible: false, duration: 0 })
      })

      expect(screen.getByText('Non-dismissible')).toBeInTheDocument()
      expect(screen.queryByTitle('Dismiss')).not.toBeInTheDocument()
    })
  })

  describe('error notification copy button', () => {
    it('shows copy button only for error notifications', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      // Info notification should not have copy button
      fireEvent.click(screen.getByText('Info'))
      expect(screen.queryByTitle('Copy error message')).not.toBeInTheDocument()

      // Error notification should have copy button
      fireEvent.click(screen.getByText('Error'))
      expect(screen.getByTitle('Copy error message')).toBeInTheDocument()
    })

    it('copies error message to clipboard when copy button clicked', async () => {
      const mockClipboard = {
        writeText: vi.fn().mockResolvedValue(undefined),
      }
      Object.assign(navigator, { clipboard: mockClipboard })

      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Error'))
      await act(async () => { fireEvent.click(screen.getByTitle('Copy error message')) })
      expect(screen.getByTitle('Copied')).toBeInTheDocument()

      expect(mockClipboard.writeText).toHaveBeenCalledWith('Error message')
    })
  })

  describe('notification container', () => {
    it('does not render container when no notifications', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      // The notification container should not be in the DOM
      expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()
    })

    it('renders container when notifications exist', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))

      // The notification container should be in the DOM
      expect(screen.queryByRole('region', { name: 'Notifications' })).toBeInTheDocument()
    })
  })

  describe('notification history', () => {
    it('adds dismissed notifications to history', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      // Create and dismiss a notification
      fireEvent.click(screen.getByText('Info'))
      expect(screen.getByText('Info message')).toBeInTheDocument()

      // Dismiss it
      fireEvent.click(screen.getByTitle('Dismiss'))
      expect(screen.queryByText('Info message')).not.toBeInTheDocument()

      // Check history
      expect(context!.notificationHistory).toHaveLength(1)
      expect(context!.notificationHistory[0].message).toBe('Info message')
      expect(context!.notificationHistory[0].type).toBe('info')
      expect(context!.notificationHistory[0].timestamp).toBeDefined()
    })

    it('adds auto-dismissed notifications to history', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Info'))
      expect(context!.notificationHistory).toHaveLength(0)

      // Fast-forward to auto-dismiss
      act(() => {
        vi.advanceTimersByTime(5000)
      })

      expect(context!.notificationHistory).toHaveLength(1)
      expect(context!.notificationHistory[0].message).toBe('Info message')
    })

    it('marks error notifications as important in history', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      fireEvent.click(screen.getByText('Error'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      expect(context!.notificationHistory[0].important).toBe(true)
    })

    it('keeps most recent notifications first in history', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      // Create and dismiss notifications in order
      act(() => {
        context!.notify.info('First')
      })
      act(() => {
        vi.advanceTimersByTime(5000)
      })

      act(() => {
        context!.notify.info('Second')
      })
      act(() => {
        vi.advanceTimersByTime(5000)
      })

      expect(context!.notificationHistory[0].message).toBe('Second')
      expect(context!.notificationHistory[1].message).toBe('First')
    })

    it('limits history to 50 items', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      // Create and dismiss 55 notifications
      for (let i = 0; i < 55; i++) {
        act(() => {
          context!.notify.info(`Message ${i}`)
        })
        act(() => {
          vi.advanceTimersByTime(5000)
        })
      }

      expect(context!.notificationHistory).toHaveLength(50)
      // Most recent should be first
      expect(context!.notificationHistory[0].message).toBe('Message 54')
    })

    it('increments unread count when notification is dismissed', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      expect(context!.unreadCount).toBe(0)

      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      expect(context!.unreadCount).toBe(1)

      fireEvent.click(screen.getByText('Success'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      expect(context!.unreadCount).toBe(2)
    })

    it('clears history when clearHistory is called', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
        </NotificationProvider>
      )

      // Add some notifications to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))
      fireEvent.click(screen.getByText('Error'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      expect(context!.notificationHistory).toHaveLength(2)
      expect(context!.unreadCount).toBe(2)

      act(() => {
        context!.clearHistory()
      })

      expect(context!.notificationHistory).toHaveLength(0)
      expect(context!.unreadCount).toBe(0)
    })
  })

  it('archives a grouped toast once in StrictMode and keeps silent messages out of history', () => {
    let context!: TestContext
    render(
      <StrictMode>
        <NotificationProvider>
          <TestConsumer onMount={ctx => { context = ctx }} />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      </StrictMode>
    )
    act(() => {
      context.notify.warning('Offline')
      context.notify.warning('Offline')
      context.notify.warning('Offline', { silent: true })
      context.notify.error('Failure')
    })
    fireEvent.click(screen.getByText('Clear all (3)'))
    expect(context.notificationHistory).toHaveLength(2)
    expect(context.notificationHistory[0].message).toBe('Failure')
    expect(context.notificationHistory[1]).toMatchObject({ message: 'Offline', count: 2 })
    expect(context.unreadCount).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: /Notification history/ }))
    expect(screen.getByText('2×')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Past notifications' }).querySelectorAll('time')).toHaveLength(2)
    expect(context.unreadCount).toBe(0)
  })

  it('pauses timeouts during keyboard interaction and preserves the elapsed time across other toasts', () => {
    render(<NotificationProvider><TestConsumer /></NotificationProvider>)
    fireEvent.click(screen.getByText('Info'))
    act(() => vi.advanceTimersByTime(3000))
    fireEvent.click(screen.getByText('Error'))
    const dismissInfo = screen.getAllByTitle('Dismiss')[0]
    fireEvent.focus(dismissInfo)
    act(() => vi.advanceTimersByTime(7000))
    expect(screen.getByText('Info message')).toBeInTheDocument()
    fireEvent.blur(dismissInfo)
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.queryByText('Info message')).not.toBeInTheDocument()
    expect(screen.queryByText('Error message')).not.toBeInTheDocument()
  })

  it('places feedback from modal controls in the dialog flow without submitting a surrounding form', () => {
    let context!: TestContext
    const submit = vi.fn()
    render(
      <NotificationProvider>
        <form aria-modal="true" role="dialog" aria-label="Edit" onSubmit={submit}>
          <button type="button" onClick={() => context.notify.error('Unable to save')}>Save</button>
        </form>
        <TestConsumer onMount={ctx => { context = ctx }} />
      </NotificationProvider>
    )
    fireEvent.click(screen.getByText('Success'))
    const modal = within(screen.getByRole('dialog'))
    expect(modal.queryByText('Success message')).not.toBeInTheDocument()
    const save = modal.getByText('Save')
    save.focus()
    fireEvent.click(save)
    expect(modal.getByRole('alert')).toHaveTextContent('Unable to save')
    fireEvent.click(modal.getByTitle('Dismiss'))
    expect(submit).not.toHaveBeenCalled()
    expect(modal.queryByRole('alert')).not.toBeInTheDocument()
    expect(context.notificationHistory[0].message).toBe('Unable to save')
  })

  it('surfaces a new dialog error immediately when the toast stack is full', () => {
    let context!: TestContext
    render(
      <NotificationProvider>
        <div aria-modal="true" role="dialog" aria-label="Edit">
          <button onClick={() => context.notify.error('Unable to save')}>Save</button>
        </div>
        <TestConsumer onMount={ctx => { context = ctx }} />
      </NotificationProvider>
    )
    act(() => {
      for (let i = 1; i <= 4; i++) context.notify.info('Operation ' + i)
    })
    const modal = within(screen.getByRole('dialog'))
    const save = modal.getByText('Save')
    save.focus()
    fireEvent.click(save)
    expect(modal.getByRole('alert')).toHaveTextContent('Unable to save')
    fireEvent.click(modal.getByTitle('Dismiss'))
    expect(screen.getByText('Operation 1')).toBeInTheDocument()
    expect(screen.getByText('Operation 4')).toBeInTheDocument()
  })

  it('moves focus into history and returns it to the bell on Escape', () => {
    render(<NotificationProvider><NotificationHistoryButton /><NotificationHistoryDrawer /></NotificationProvider>)
    const bell = screen.getByRole('button', { name: 'Notification history' })
    fireEvent.click(bell)
    expect(bell).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTitle('Close')).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(bell).toHaveFocus()
    expect(bell).toHaveAttribute('aria-expanded', 'false')
  })

  it('includes active messages on opening and receives new entries without incrementing the unread count', () => {
    let context!: TestContext
    render(
      <NotificationProvider>
        <TestConsumer onMount={ctx => { context = ctx }} />
        <NotificationHistoryButton />
        <NotificationHistoryDrawer />
      </NotificationProvider>
    )
    act(() => {
      context.notify.info('Visible message')
      context.notify.success('Temporary message', { silent: true })
      context.notify.warning('Persistent', { dismissible: false, duration: 0 })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Notification history' }))
    const history = within(screen.getByRole('dialog', { name: 'Notification History' }))
    expect(history.getByText('Visible message')).toBeInTheDocument()
    expect(history.queryByText('Temporary message')).not.toBeInTheDocument()
    act(() => { context.notify.error('New entry') })
    expect(history.getByText('New entry')).toBeInTheDocument()
    expect(context.unreadCount).toBe(0)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByText('Persistent')).toBeInTheDocument()
    expect(context.notificationHistory).toHaveLength(2)
  })

  describe('NotificationHistoryButton', () => {
    it('renders without unread badge when no unread notifications', () => {
      render(
        <NotificationProvider>
          <NotificationHistoryButton />
        </NotificationProvider>
      )

      const button = screen.getByTitle('Notification history')
      expect(button).toBeInTheDocument()
      expect(button.querySelector('span')).not.toBeInTheDocument()
    })

    it('renders with unread badge showing count', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
        </NotificationProvider>
      )

      // Add notifications to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      const badge = screen.getByText('1')
      expect(badge).toBeInTheDocument()
    })

    it('shows 99+ when unread count exceeds 99', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
          <NotificationHistoryButton />
        </NotificationProvider>
      )

      // Add 100+ notifications
      for (let i = 0; i < 100; i++) {
        act(() => {
          context!.notify.info(`Message ${i}`)
        })
        act(() => {
          vi.advanceTimersByTime(5000)
        })
      }

      expect(screen.getByText('99+')).toBeInTheDocument()
    })

    it('toggles history drawer on click', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Initially drawer should not be visible
      expect(screen.queryByText('Notification History')).not.toBeInTheDocument()

      // Click button to open
      fireEvent.click(screen.getByTitle('Notification history'))
      expect(screen.getByText('Notification History')).toBeInTheDocument()

      // Click button again to close
      fireEvent.click(screen.getByTitle('Notification history'))
      expect(screen.queryByText('Notification History')).not.toBeInTheDocument()
    })

    it('resets unread count when opening history', () => {
      let context: TestContext | undefined

      render(
        <NotificationProvider>
          <TestConsumer onMount={(ctx) => { context = ctx }} />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Add notifications to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      expect(context!.unreadCount).toBe(1)

      // Open history
      fireEvent.click(screen.getByTitle(/Notification history/))

      expect(context!.unreadCount).toBe(0)
    })
  })

  describe('NotificationHistoryDrawer', () => {
    it('shows empty state when no history', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Open drawer
      fireEvent.click(screen.getByTitle('Notification history'))

      expect(screen.getByText('No notifications yet')).toBeInTheDocument()
    })

    it('shows notification history items', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Add notifications to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))
      fireEvent.click(screen.getByText('Error'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      // Open drawer
      fireEvent.click(screen.getByTitle(/Notification history/))

      expect(screen.getByText('Info message')).toBeInTheDocument()
      expect(screen.getByText('Error message')).toBeInTheDocument()
      expect(screen.getByText('(2)')).toBeInTheDocument()
    })

    it('clears history when Clear all is clicked', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Add notifications to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      // Open drawer
      fireEvent.click(screen.getByTitle(/Notification history/))

      // Click Clear all
      fireEvent.click(screen.getByText('Clear all'))

      expect(screen.getByText('No notifications yet')).toBeInTheDocument()
    })

    it('closes on Escape key', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Open drawer
      fireEvent.click(screen.getByTitle('Notification history'))
      expect(screen.getByText('Notification History')).toBeInTheDocument()

      // Press Escape
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.queryByText('Notification History')).not.toBeInTheDocument()
    })

    it('closes when close button is clicked', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Open drawer
      fireEvent.click(screen.getByTitle('Notification history'))
      expect(screen.getByText('Notification History')).toBeInTheDocument()

      // Click close button
      fireEvent.click(screen.getByTitle('Close'))
      expect(screen.queryByText('Notification History')).not.toBeInTheDocument()
    })

    it('keeps the copy button available for keyboard users', () => {
      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Add notification to history
      fireEvent.click(screen.getByText('Error'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      // Open drawer
      fireEvent.click(screen.getByTitle(/Notification history/))

      // The copy button should exist in the history entry
      expect(screen.getByTitle('Copy message')).toBeInTheDocument()
    })

    it('copies history entry message to clipboard when copy button clicked', async () => {
      const mockWriteText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: mockWriteText },
        writable: true,
        configurable: true,
      })

      render(
        <NotificationProvider>
          <TestConsumer />
          <NotificationHistoryButton />
          <NotificationHistoryDrawer />
        </NotificationProvider>
      )

      // Add notification to history
      fireEvent.click(screen.getByText('Info'))
      fireEvent.click(screen.getByTitle('Dismiss'))

      // Open drawer
      fireEvent.click(screen.getByTitle(/Notification history/))

      // Click copy button
      await act(async () => { fireEvent.click(screen.getByTitle('Copy message')) })
      expect(screen.getByTitle('Copied')).toBeInTheDocument()

      expect(mockWriteText).toHaveBeenCalledWith('Info message')
    })
  })
})
