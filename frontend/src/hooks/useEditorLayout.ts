import { useState, useRef, useCallback, useEffect, MouseEvent, KeyboardEvent } from 'react'

export interface UseEditorLayoutOptions {
  minHeight?: number
  maxHeight?: number
  storageKey?: string
  defaultHeight?: number
}

export interface ResizerProps {
  onMouseDown: (e: MouseEvent<HTMLDivElement>) => void
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void
  role: 'separator'
  tabIndex: number
  'aria-orientation': 'horizontal'
  'aria-valuemin': number
  'aria-valuemax': number
  'aria-valuenow': number
}

export interface UseEditorLayoutReturn {
  editorHeight: number
  resizerProps: ResizerProps
}

/** Remember the user's preferred height even while a shorter window constrains it. */
export function useEditorLayout({
  minHeight = 60,
  maxHeight = 500,
  storageKey = 'mongopal_editor_height',
  defaultHeight = 120,
}: UseEditorLayoutOptions = {}): UseEditorLayoutReturn {
  const [preferredHeight, setPreferredHeight] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey))
      return Number.isFinite(saved) && saved > 0 ? saved : defaultHeight
    } catch {
      return defaultHeight
    }
  })
  const clamp = useCallback((height: number) => Math.max(minHeight, Math.min(maxHeight, height)), [minHeight, maxHeight])
  const editorHeight = clamp(preferredHeight)
  const cleanup = useRef<() => void>()
  useEffect(() => () => cleanup.current?.(), [])

  const save = useCallback((height: number) => {
    try {
      localStorage.setItem(storageKey, String(height))
    } catch {
      // The editor remains resizable when local storage is unavailable.
    }
  }, [storageKey])

  const onMouseDown = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    cleanup.current?.()
    const startY = event.clientY
    let height = editorHeight
    const move = (e: globalThis.MouseEvent) => {
      height = clamp(editorHeight + e.clientY - startY)
      setPreferredHeight(height)
    }
    const finish = () => {
      cleanup.current?.()
      save(height)
    }
    cleanup.current = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', finish)
      cleanup.current = undefined
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', finish)
    window.addEventListener('blur', finish)
  }, [clamp, editorHeight, save])

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    let height: number
    switch (event.key) {
      case 'ArrowUp': height = clamp(editorHeight - 20); break
      case 'ArrowDown': height = clamp(editorHeight + 20); break
      case 'Home': height = minHeight; break
      case 'End': height = maxHeight; break
      default: return
    }
    event.preventDefault()
    setPreferredHeight(height)
    save(height)
  }, [clamp, editorHeight, maxHeight, minHeight, save])

  return {
    editorHeight,
    resizerProps: {
      onMouseDown,
      onKeyDown,
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': 'horizontal',
      'aria-valuemin': minHeight,
      'aria-valuemax': maxHeight,
      'aria-valuenow': editorHeight,
    },
  }
}

export default useEditorLayout
