import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'

export interface DeletePolicy {
  destructiveDelay?: number
  requireDeleteConfirmation?: boolean
}

// When the user selects targets from multiple connections, honor every
// connection's protections with one countdown and a single confirmation.
export function deletionPolicy(targets: DeletePolicy[]): DeletePolicy {
  return {
    destructiveDelay: targets.reduce((delay, next) => Math.max(delay, next.destructiveDelay ?? 0), 0),
    requireDeleteConfirmation: targets.some(target => target.requireDeleteConfirmation),
  }
}

export function useDeleteConfirmation(open: boolean, policy?: DeletePolicy) {
  const seconds = Math.max(0, Math.min(10, policy?.destructiveDelay ?? 0))
  const required = !!policy?.requireDeleteConfirmation
  const [elapsed, setElapsed] = useState(0)
  const [value, setValue] = useState('')
  useEffect(() => {
    setElapsed(0)
    setValue('')
    if (!open || !seconds) return
    const start = Date.now()
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - start) / 1000)
      setElapsed(passed)
      if (passed >= seconds) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [open, seconds, required])
  const remaining = Math.max(0, seconds - elapsed)
  return { remaining, required, value, setValue, allowed: remaining === 0 && (!required || value === 'DELETE') }
}

export function DeleteConfirmation({ state }: { state: ReturnType<typeof useDeleteConfirmation> }) {
  if (!state.required && !state.remaining) return null
  return (
    <div className="space-y-2">
      {state.required && (
        <label className="block">
          Type <strong className="font-mono">DELETE</strong> to confirm
          <input className="input mt-1 font-mono" value={state.value} autoComplete="off" spellCheck={false}
            onChange={event => state.setValue(event.target.value)}/>
        </label>
      )}
      {state.remaining > 0 && (
        <p className="flex gap-1.5 items-center text-text-muted text-xs" role="timer">
          <Timer size={14}/>Confirmation available in {state.remaining} s
        </p>
      )}
    </div>
  )
}
