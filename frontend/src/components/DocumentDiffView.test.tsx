import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DocumentDiffView from './DocumentDiffView'
import type { MonacoDiffEditorProps } from './MonacoDiffEditor'

// Track props passed to MonacoDiffEditor
let capturedProps: MonacoDiffEditorProps = {} as MonacoDiffEditorProps

vi.mock('./MonacoDiffEditor', () => ({
  default: (props: MonacoDiffEditorProps) => {
    capturedProps = props
    return (
      <div data-testid="mock-diff-editor">
        <div data-testid="diff-original">{props.original}</div>
        <div data-testid="diff-modified">{props.modified}</div>
      </div>
    )
  },
}))

beforeEach(() => {
  capturedProps = {} as MonacoDiffEditorProps
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('DocumentDiffView', () => {
  const defaultProps = {
    sourceDocument: { _id: 'doc1', name: 'Original' },
    targetDocument: { _id: 'doc2', name: 'Modified' },
    onClose: vi.fn(),
    onSwap: vi.fn(),
  }

  describe('rendering', () => {
    it('renders the diff editor with source and target documents', () => {
      render(<DocumentDiffView {...defaultProps} />)

      expect(screen.getByTestId('mock-diff-editor')).toBeInTheDocument()
      expect(screen.getByTestId('diff-original')).toHaveTextContent('"name": "Original"')
      expect(screen.getByTestId('diff-modified')).toHaveTextContent('"name": "Modified"')
    })

    it('renders header with Document Comparison title', () => {
      render(<DocumentDiffView {...defaultProps} />)

      const dialog = screen.getByRole('dialog', { name: 'Document Comparison' })
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('data-dialog-initial')
    })

    it('renders swap button', () => {
      render(<DocumentDiffView {...defaultProps} />)

      expect(screen.getByTitle('Swap left and right')).toBeInTheDocument()
    })

    it('renders close button', () => {
      render(<DocumentDiffView {...defaultProps} />)

      expect(screen.getByTitle('Close (Escape)')).toBeInTheDocument()
    })
  })

  describe('configuration', () => {
    it('should use json language for document comparison', () => {
      render(<DocumentDiffView {...defaultProps} />)

      expect(capturedProps.language).toBe('json')
    })
  })

  describe('interactions', () => {
    it('defaults to stacked in a compact window without losing the identifiers or Swap', () => {
      vi.stubGlobal('innerWidth', 800)
      render(<DocumentDiffView {...defaultProps} />)
      expect(screen.getByRole('button', { name: 'Stacked' })).toHaveAttribute('aria-pressed', 'true')
      expect(capturedProps.renderSideBySide).toBe(false)
      expect(capturedProps.options).toMatchObject({ originalAriaLabel: 'Original doc1', modifiedAriaLabel: 'Modified doc2' })
      expect(screen.getByText('doc1')).toBeInTheDocument()
      expect(screen.getByText('doc2')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Swap' }))
      expect(defaultProps.onSwap).toHaveBeenCalledOnce()
    })

    it('tracks available width until the user explicitly selects the layout', () => {
      vi.stubGlobal('innerWidth', 1280)
      render(<DocumentDiffView {...defaultProps} />)
      expect(capturedProps.renderSideBySide).toBe(true)
      vi.stubGlobal('innerWidth', 800)
      fireEvent(window, new Event('resize'))
      expect(capturedProps.renderSideBySide).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Side by side' }))
      fireEvent(window, new Event('resize'))
      expect(capturedProps.renderSideBySide).toBe(true)
    })

    it('keeps source names and the actual JSON together when a comparison is swapped', () => {
      const { rerender } = render(<DocumentDiffView {...defaultProps} />)
      rerender(<DocumentDiffView {...defaultProps} sourceDocument={defaultProps.targetDocument} targetDocument={defaultProps.sourceDocument} />)
      expect(capturedProps.options?.originalAriaLabel).toBe('Original doc2')
      expect(capturedProps.options?.modifiedAriaLabel).toBe('Modified doc1')
      expect(JSON.parse(capturedProps.original!)).toEqual(defaultProps.targetDocument)
      expect(JSON.parse(capturedProps.modified!)).toEqual(defaultProps.sourceDocument)
    })

    it('calls onClose when close button clicked', () => {
      const onClose = vi.fn()
      render(<DocumentDiffView {...defaultProps} onClose={onClose} />)

      fireEvent.click(screen.getByTitle('Close (Escape)'))
      expect(onClose).toHaveBeenCalled()
    })

    it('calls onSwap when swap button clicked', () => {
      const onSwap = vi.fn()
      render(<DocumentDiffView {...defaultProps} onSwap={onSwap} />)

      fireEvent.click(screen.getByTitle('Swap left and right'))
      expect(onSwap).toHaveBeenCalled()
    })

    it('calls onClose when Escape key pressed', () => {
      const onClose = vi.fn()
      render(<DocumentDiffView {...defaultProps} onClose={onClose} />)

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).toHaveBeenCalled()
    })
  })

  describe('document ID formatting', () => {
    it('keeps the distinguishing suffix for ObjectIds with a common prefix', () => {
      const left = '507f1f77bcf86cd799439011'
      const right = '507f1f77bcf86cd799439012'
      render(
        <DocumentDiffView
          {...defaultProps}
          sourceDocument={{ _id: { $oid: left } }}
          targetDocument={{ _id: { $oid: right } }}
        />
      )

      expect(screen.getByText(left)).toHaveAttribute('title', left)
      expect(screen.getByText(right)).toHaveAttribute('title', right)
    })

    it('keeps the data and subtype of a binary id', () => {
      const id = { $binary: { base64: 'dGVzdA==', subType: '03' } }
      render(<DocumentDiffView {...defaultProps} sourceDocument={{ _id: id }} />)
      expect(screen.getByText(JSON.stringify(id))).toHaveAttribute('title', JSON.stringify(id))
    })

    it('shows falsy and malformed identifiers without treating them as missing', () => {
      render(<DocumentDiffView {...defaultProps} sourceDocument={{ _id: 0 }} targetDocument={{ _id: { $oid: 2 } }} />)
      expect(screen.getByText('0')).toBeInTheDocument()
      expect(screen.getByText('{"$oid":2}')).toBeInTheDocument()
    })
  })

  describe('property sorting', () => {
    it('sorts object keys alphabetically for consistent comparison', () => {
      // Same document with different key order should produce identical JSON
      const doc1 = { _id: 'doc1', zebra: 1, apple: 2, banana: 3 }
      const doc2 = { _id: 'doc2', apple: 2, banana: 3, zebra: 1 }

      render(
        <DocumentDiffView
          sourceDocument={doc1}
          targetDocument={doc2}
          onClose={vi.fn()}
          onSwap={vi.fn()}
        />
      )

      // Both should have keys in same order: _id, apple, banana, zebra
      const original = capturedProps.original || ''
      const modified = capturedProps.modified || ''

      // Extract key order from JSON
      const originalKeyOrder = original.match(/"(\w+)":/g)?.map((k: string) => k.replace(/[":]/g, '')) || []
      const modifiedKeyOrder = modified.match(/"(\w+)":/g)?.map((k: string) => k.replace(/[":]/g, '')) || []

      expect(originalKeyOrder).toEqual(['_id', 'apple', 'banana', 'zebra'])
      expect(modifiedKeyOrder).toEqual(['_id', 'apple', 'banana', 'zebra'])
    })

    it('preserves reserved property names at every level', () => {
      const doc = JSON.parse('{"_id":1,"__proto__":{"nested":1},"other":{"__proto__":42,"constructor":"doc"}}')
      render(<DocumentDiffView {...defaultProps} sourceDocument={doc} />)
      expect(JSON.parse(capturedProps.original!)).toEqual(doc)
    })

    it('keeps _id as first property', () => {
      const doc = { zebra: 1, _id: 'doc1', apple: 2 }

      render(
        <DocumentDiffView
          sourceDocument={doc}
          targetDocument={doc}
          onClose={vi.fn()}
          onSwap={vi.fn()}
        />
      )

      const original = capturedProps.original || ''
      const firstKey = original.match(/"(\w+)":/)?.[1]
      expect(firstKey).toBe('_id')
    })

    it('sorts nested object keys', () => {
      const doc = {
        _id: 'doc1',
        nested: { zebra: 1, apple: 2 },
      }

      render(
        <DocumentDiffView
          sourceDocument={doc}
          targetDocument={doc}
          onClose={vi.fn()}
          onSwap={vi.fn()}
        />
      )

      const original = capturedProps.original || ''
      // nested object should have apple before zebra
      expect(original.indexOf('"apple"')).toBeLessThan(original.indexOf('"zebra"'))
    })
  })
})
