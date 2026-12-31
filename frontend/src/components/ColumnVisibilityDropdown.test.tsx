import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ColumnVisibilityDropdown from './ColumnVisibilityDropdown'

describe('Column visibility', () => {
  it('filters over virtualized fields and returns focus to the opener on Escape', () => {
    const toggle = vi.fn()
    const columns = Array.from({ length: 120 }, (_, i) => `field-${i}`)
    render(<ColumnVisibilityDropdown allColumns={columns} hiddenColumns={new Set(['field-119', 'stale'])}
      onToggleColumn={toggle} onShowAll={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Manage columns' })
    fireEvent.click(button)
    const search = screen.getByRole('textbox', { name: 'Filter columns' })
    expect(search).toHaveFocus()
    expect(screen.getByText('119 / 120 visible')).toBeInTheDocument()
    expect(screen.queryByText('field-119')).not.toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'FIELD-119' } })
    const field = screen.getByRole('checkbox', { name: 'field-119' })
    expect(field).not.toBeChecked()
    fireEvent.click(field)
    expect(toggle).toHaveBeenCalledWith('field-119')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(button).toHaveFocus()
    expect(screen.queryByText('Column Visibility')).not.toBeInTheDocument()
    fireEvent.click(button)
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('retains _id on hide all and restores the entire column list on show all', () => {
    const hide = vi.fn()
    const show = vi.fn()
    render(<ColumnVisibilityDropdown allColumns={['_id', 'name', 'total']} hiddenColumns={new Set(['name'])}
      onToggleColumn={vi.fn()} onHideAll={hide} onShowAll={show} />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage columns' }))
    fireEvent.click(screen.getByText('Hide All'))
    expect(hide).toHaveBeenCalledWith(['name', 'total'])
    fireEvent.click(screen.getByText('Show All'))
    expect(show).toHaveBeenCalledOnce()
    expect(screen.queryByText('Column Visibility')).not.toBeInTheDocument()
  })
})
