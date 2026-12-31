import { Events } from '@wailsio/runtime'

// Components consume the payload directly. Keep arrays intact and unregister
// only this listener when a component unmounts.
export function EventsOn<T>(name: string, handler: (data: T) => void): () => void {
  return Events.On(name, event => handler(event.data))
}
