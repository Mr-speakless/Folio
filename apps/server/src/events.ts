import { EventEmitter } from 'node:events'
import type { FolioEvent } from '@folio/shared'

/** In-process event bus. Every write emits here; /api/events streams it to open pages (SSE). */
const bus = new EventEmitter()
bus.setMaxListeners(100)

export const emit = (event: FolioEvent) => bus.emit('event', event)
export const subscribe = (fn: (event: FolioEvent) => void) => {
  bus.on('event', fn)
  return () => {
    bus.off('event', fn)
  }
}
