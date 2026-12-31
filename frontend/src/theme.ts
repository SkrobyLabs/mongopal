import themes from '../../internal/theme/builtin.json'
import type { ThemeColors } from './types/wails.d'

export const [darkTheme, lightTheme] = themes

function expandHex(value: string): string {
  return value.length === 4 ? '#' + value.slice(1).split('').map(n => n + n).join('') : value
}

// Contrast of text, focus rings and primary buttons uses relative luminance.
export function luminance(hex: string): number {
  const value = expandHex(hex)
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function isLight(hex: string): boolean {
  return luminance(hex) > 0.179
}

// A user theme may contain only a few colors. Fill it from the closest
// built-in on every switch, so it never inherits the last user's palette.
export function resolveColors(input: Partial<ThemeColors>): ThemeColors {
  const light = input.background && isLight(input.background)
  const colors = { ...(light ? lightTheme : darkTheme).colors }
  for (const key of Object.keys(colors) as (keyof ThemeColors)[]) {
    const value = input[key]?.trim()
    if (value && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(value)) colors[key] = expandHex(value)
  }
  return colors
}
