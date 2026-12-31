import type { FormMode } from '../ConnectionFormTypes'

interface ModeToggleProps {
  mode: FormMode
  onModeChange: (mode: FormMode) => void
}

export function ModeToggle({ mode, onModeChange }: ModeToggleProps) {
  return (
    <div role="group" aria-label="Connection mode" className="segmented">
      <button aria-pressed={mode === 'form'} onClick={() => onModeChange('form')}>Form</button>
      <button aria-pressed={mode === 'uri'} onClick={() => onModeChange('uri')}>URI</button>
    </div>
  )
}
