import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import MonacoDiffEditor from './MonacoDiffEditor'

const mocks = vi.hoisted(() => ({
  createModel: vi.fn(),
  createDiffEditor: vi.fn(),
  settings: { automaticLayout: true, lineHeight: 20 },
}))

vi.mock('../monacoConfig', () => ({ monaco: { editor: mocks } }))
vi.mock('./documentLanguage', () => ({ registerDocumentLanguage: vi.fn() }))
vi.mock('./useDocumentEditorOptions', () => ({ useDocumentEditorOptions: () => mocks.settings }))

function mount(options?: { originalAriaLabel: string, modifiedAriaLabel: string }) {
  const original = { dispose: vi.fn() }
  const modified = { dispose: vi.fn() }
  const target = document.createElement('div')
  const revealRight = vi.fn()
  const revealLeft = vi.fn()
  const originalOptions = vi.fn()
  const modifiedOptions = vi.fn()
  const listener = { dispose: vi.fn() }
  const editor = {
    getModifiedEditor: () => ({
      getContainerDomNode: () => target, revealLineInCenterIfOutsideViewport: revealRight, updateOptions: modifiedOptions,
    }),
    getOriginalEditor: () => ({ revealLineInCenterIfOutsideViewport: revealLeft, updateOptions: originalOptions }),
    getLineChanges: vi.fn(),
    onDidUpdateDiff: vi.fn((_callback: () => void) => listener),
    setModel: vi.fn(),
    dispose: vi.fn(),
  }
  mocks.createModel.mockReturnValueOnce(original).mockReturnValueOnce(modified)
  mocks.createDiffEditor.mockReturnValueOnce(editor)
  const view = render(<MonacoDiffEditor original="old" modified="new" options={options} />)
  const [update] = editor.onDidUpdateDiff.mock.calls[0]
  return { view, original, modified, target, editor, update, listener, revealRight, revealLeft, originalOptions, modifiedOptions }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Monaco document comparison', () => {
  it('names both editors after Monaco initializes its native inputs', () => {
    const labels = { originalAriaLabel: 'Original 123', modifiedAriaLabel: 'Modified 456' }
    const { editor, originalOptions, modifiedOptions } = mount(labels)
    expect(originalOptions).toHaveBeenCalledWith({ ariaLabel: labels.originalAriaLabel })
    expect(modifiedOptions).toHaveBeenCalledWith({ ariaLabel: labels.modifiedAriaLabel })
    expect(originalOptions.mock.invocationCallOrder[0]).toBeGreaterThan(editor.setModel.mock.invocationCallOrder[0])
    expect(modifiedOptions.mock.invocationCallOrder[0]).toBeGreaterThan(editor.setModel.mock.invocationCallOrder[0])
  })

  it('uses one read-only native diff and preserves the models across layout switches', () => {
    const { view, original, modified, editor, target } = mount()
    expect(mocks.createDiffEditor).toHaveBeenCalledWith(view.container.firstChild, expect.objectContaining({
      renderIndicators: true, readOnly: true, originalEditable: false, renderMarginRevertIcon: false,
      renderSideBySide: true, useInlineViewWhenSpaceIsLimited: false,
    }))
    expect(editor.setModel).toHaveBeenCalledWith({ original, modified })
    view.rerender(<MonacoDiffEditor original="old" modified="new" renderSideBySide={false} />)
    expect(target).toHaveClass('document-diff-target')
    expect(view.container.firstChild).toHaveStyle({ width: '200%' })
    expect(mocks.createDiffEditor).toHaveBeenCalledTimes(1)
    expect(mocks.createModel).toHaveBeenCalledTimes(2)
  })

  it('waits for the first computed difference before revealing an offscreen deletion', () => {
    const { editor, update, revealLeft, revealRight } = mount()
    editor.getLineChanges.mockReturnValueOnce(null)
    update()
    editor.getLineChanges.mockReturnValueOnce([{ modifiedStartLineNumber: 49, modifiedEndLineNumber: 0, originalStartLineNumber: 50 }])
    update()
    vi.runAllTimers()
    expect(revealLeft).toHaveBeenCalledWith(50)
    expect(revealRight).not.toHaveBeenCalled()
  })

  it('detaches both models before disposal and cancels any queued reveal', () => {
    const { view, editor, original, modified, update, revealRight } = mount()
    editor.getLineChanges.mockReturnValueOnce([{ modifiedStartLineNumber: 12, modifiedEndLineNumber: 14 }])
    update()
    view.unmount()
    vi.runAllTimers()
    expect(revealRight).not.toHaveBeenCalled()
    expect(editor.setModel).toHaveBeenLastCalledWith(null)
    const detached = editor.setModel.mock.invocationCallOrder[1]
    for (const item of [editor, original, modified]) {
      expect(item.dispose).toHaveBeenCalledOnce()
      expect(item.dispose.mock.invocationCallOrder[0]).toBeGreaterThan(detached)
    }
  })
})
