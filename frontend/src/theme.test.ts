import { describe, expect, it } from 'vitest'
import { darkTheme, lightTheme, luminance, resolveColors } from './theme'

function contrast(a: string, b: string) {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

describe('Workbench themes', () => {
  it.each([darkTheme, lightTheme])('keeps $name text and focus readable on the work surface', theme => {
    const colors = theme.colors
    for (const surface of [colors.surface, colors.background]) {
      for (const ink of [colors.text, colors.textMuted, colors.textSecondary, colors.primary]) {
        expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(colors.primary, surface)).toBeGreaterThanOrEqual(3)
    }
    const ink = theme === darkTheme ? '#102927' : '#FFFFFF'
    expect(contrast(colors.primary, ink)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.primaryHover, ink)).toBeGreaterThanOrEqual(4.5)
  })

  it('fills missing custom colors from a fresh palette and normalizes short codes for Monaco', () => {
    expect(resolveColors({ background: '#fff', surface: '#efe', primary: '' })).toEqual({
      ...lightTheme.colors, background: '#ffffff', surface: '#eeffee',
    })
    expect(resolveColors({ background: '#121212', surfaceHover: '#mnopqr' })).toEqual({
      ...darkTheme.colors, background: '#121212',
    })
  })
})
