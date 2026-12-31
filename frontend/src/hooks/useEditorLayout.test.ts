import { describe, it, expect, beforeEach } from 'vitest'
import { act, fireEvent, renderHook } from '@testing-library/react'
import { useEditorLayout } from './useEditorLayout'

describe('useEditorLayout', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe('initialization', () => {
    it('should use default height when no saved value', () => {
      const { result } = renderHook(() => useEditorLayout())
      expect(result.current.editorHeight).toBe(120)
    })

    it('should use custom default height', () => {
      const { result } = renderHook(() => useEditorLayout({ defaultHeight: 200 }))
      expect(result.current.editorHeight).toBe(200)
    })

    it('should restore height from localStorage', () => {
      localStorage.setItem('mongopal_editor_height', '180')
      const { result } = renderHook(() => useEditorLayout())
      expect(result.current.editorHeight).toBe(180)
    })

    it('should use custom storage key', () => {
      localStorage.setItem('custom_key', '250')
      const { result } = renderHook(() =>
        useEditorLayout({ storageKey: 'custom_key' })
      )
      expect(result.current.editorHeight).toBe(250)
    })

    it('should fall back to default on invalid localStorage value', () => {
      localStorage.setItem('mongopal_editor_height', 'not_a_number')
      const { result } = renderHook(() => useEditorLayout())
      expect(result.current.editorHeight).toBe(120)
    })
  })

  describe('resizerProps', () => {
    it('persists the last dragged height, including when released before a render', () => {
      const { result } = renderHook(() => useEditorLayout())
      act(() => {
        result.current.resizerProps.onMouseDown({
          button: 0, clientY: 100, preventDefault() {},
        } as React.MouseEvent<HTMLDivElement>)
        fireEvent.mouseMove(document, { clientY: 162 })
        fireEvent.mouseUp(document)
        fireEvent.mouseMove(document, { clientY: 200 })
      })
      expect(result.current.editorHeight).toBe(182)
      expect(localStorage.getItem('mongopal_editor_height')).toBe('182')
    })

    it('clamps keyboard resizing and restores the preferred height after resizing the window', () => {
      const { result, rerender } = renderHook((maxHeight: number) => useEditorLayout({ maxHeight }), { initialProps: 500 })
      const key = (key: string) => act(() => {
        result.current.resizerProps.onKeyDown({ key, preventDefault() {} } as React.KeyboardEvent<HTMLDivElement>)
      })
      key('ArrowDown')
      expect(result.current.editorHeight).toBe(140)
      key('End')
      rerender(200)
      expect(result.current.editorHeight).toBe(200)
      rerender(500)
      expect(result.current.editorHeight).toBe(500)
      key('Home')
      key('ArrowUp')
      expect(result.current.editorHeight).toBe(60)
      expect(localStorage.getItem('mongopal_editor_height')).toBe('60')
    })

    it('should return resizerProps with onMouseDown handler', () => {
      const { result } = renderHook(() => useEditorLayout())
      expect(result.current.resizerProps).toBeDefined()
      expect(typeof result.current.resizerProps.onMouseDown).toBe('function')
    })
  })

  describe('return value stability', () => {
    it('should return consistent shape', () => {
      const { result } = renderHook(() => useEditorLayout())
      const value = result.current
      expect(value).toHaveProperty('editorHeight')
      expect(value).toHaveProperty('resizerProps')
      expect(typeof value.editorHeight).toBe('number')
      expect(typeof value.resizerProps.onMouseDown).toBe('function')
    })
  })
})
