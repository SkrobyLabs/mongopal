import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import ConfirmDialog, { ConfirmDialogProps } from './ConfirmDialog'
import { deletionPolicy } from './DeleteConfirmation'

describe('ConfirmDialog', () => {
  const defaultProps: ConfirmDialogProps = {
    open: true,
    title: 'Test Title',
    message: 'Test message',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('honors the strictest target protections and clears confirmation on reopen', () => {
    vi.useFakeTimers()
    try {
      const protection = deletionPolicy([
        { destructiveDelay: 1, requireDeleteConfirmation: true },
        { destructiveDelay: 3 },
      ])
      const props = { ...defaultProps, danger: true, protection }
      const { rerender } = render(<ConfirmDialog {...props} />)
      const ok = screen.getByRole('button', { name: 'Confirm' })
      expect(screen.getByText('Cancel')).toHaveFocus()
      const field = screen.getByRole('textbox', { name: /Type DELETE/ })
      fireEvent.change(field, { target: { value: 'DELETE' } })
      act(() => vi.advanceTimersByTime(2000))
      expect(ok).toBeDisabled()
      fireEvent.click(ok)
      fireEvent.keyDown(window, { key: 'Enter' })
      expect(defaultProps.onConfirm).not.toHaveBeenCalled()
      fireEvent.change(field, { target: { value: 'delete' } })
      act(() => vi.advanceTimersByTime(1000))
      expect(ok).toBeDisabled()
      fireEvent.change(field, { target: { value: 'DELETE' } })
      expect(ok).toBeEnabled()
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(defaultProps.onCancel).toHaveBeenCalledOnce()
      expect(defaultProps.onConfirm).not.toHaveBeenCalled()
      rerender(<ConfirmDialog {...props} open={false} />)
      rerender(<ConfirmDialog {...props} />)
      expect(screen.getByRole('textbox')).toHaveValue('')
      expect(screen.getByRole('timer')).toHaveTextContent('3 s')
    } finally {
      vi.useRealTimers()
    }
  })

  describe('rendering', () => {
    it('renders nothing when closed', () => {
      render(<ConfirmDialog {...defaultProps} open={false} />)
      expect(screen.queryByText('Test Title')).not.toBeInTheDocument()
    })

    it('renders dialog when open', () => {
      render(<ConfirmDialog {...defaultProps} />)
      expect(screen.getByText('Test Title')).toBeInTheDocument()
      expect(screen.getByText('Test message')).toBeInTheDocument()
    })

    it('renders default button labels', () => {
      render(<ConfirmDialog {...defaultProps} />)
      expect(screen.getByText('Confirm')).toBeInTheDocument()
      expect(screen.getByText('Cancel')).toBeInTheDocument()
    })

    it('renders custom button labels', () => {
      render(
        <ConfirmDialog
          {...defaultProps}
          confirmLabel="Delete"
          cancelLabel="Go Back"
        />
      )
      expect(screen.getByText('Delete')).toBeInTheDocument()
      expect(screen.getByText('Go Back')).toBeInTheDocument()
    })

    it('renders message as JSX when provided', () => {
      render(
        <ConfirmDialog
          {...defaultProps}
          message={<span data-testid="custom-message">Custom JSX</span>}
        />
      )
      expect(screen.getByTestId('custom-message')).toBeInTheDocument()
    })

    it('preserves whitespace in string messages', () => {
      render(
        <ConfirmDialog
          {...defaultProps}
          message={'Line 1\nLine 2'}
        />
      )
      const messageEl = screen.getByText(/Line 1/)
      expect(messageEl).toHaveClass('whitespace-pre-line')
    })
  })

  describe('danger mode', () => {
    it('applies danger styling to confirm button', () => {
      render(<ConfirmDialog {...defaultProps} danger={true} />)
      const confirmBtn = screen.getByText('Confirm')
      expect(confirmBtn).toHaveClass('btn-danger')
    })

    it('applies primary styling when not danger', () => {
      render(<ConfirmDialog {...defaultProps} danger={false} />)
      const confirmBtn = screen.getByText('Confirm')
      expect(confirmBtn).toHaveClass('btn-primary')
    })
  })

  describe('button interactions', () => {
    it('calls onConfirm when confirm button clicked', () => {
      render(<ConfirmDialog {...defaultProps} />)
      fireEvent.click(screen.getByText('Confirm'))
      expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1)
    })

    it('calls onCancel when cancel button clicked', () => {
      render(<ConfirmDialog {...defaultProps} />)
      fireEvent.click(screen.getByText('Cancel'))
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1)
    })
  })

  describe('keyboard shortcuts', () => {
    it('calls onCancel when Escape is pressed', () => {
      render(<ConfirmDialog {...defaultProps} />)
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1)
    })

    it('calls onConfirm when Enter is pressed', () => {
      render(<ConfirmDialog {...defaultProps} />)
      fireEvent.keyDown(window, { key: 'Enter' })
      expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1)
    })

    it('does not respond to keyboard when closed', () => {
      render(<ConfirmDialog {...defaultProps} open={false} />)
      fireEvent.keyDown(window, { key: 'Escape' })
      fireEvent.keyDown(window, { key: 'Enter' })
      expect(defaultProps.onCancel).not.toHaveBeenCalled()
      expect(defaultProps.onConfirm).not.toHaveBeenCalled()
    })
  })

  describe('focus management', () => {
    it('focuses confirm button when dialog opens', () => {
      render(<ConfirmDialog {...defaultProps} />)
      const confirmBtn = screen.getByText('Confirm')
      expect(document.activeElement).toBe(confirmBtn)
    })
  })
})
