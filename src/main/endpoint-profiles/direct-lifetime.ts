import { AsyncLocalStorage } from 'node:async_hooks'

// A launch owns its proxy even when two generations share a chat or pane ID.
export class DirectLifetime extends AbortController {
  listening = false
}
export const directLifetime = new AsyncLocalStorage<DirectLifetime>()
