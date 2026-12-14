import { AsyncLocalStorage } from 'node:async_hooks'
import type { IPtyProvider } from '../providers/pty/provider-contract'
import type { PtySpawnResult } from '../providers/pty/spawn-result'

// A launch owns its proxy even when two generations share a chat or pane ID.
export class DirectLifetime extends AbortController {
  listening = false

  bindTerminal(provider: IPtyProvider, result?: PtySpawnResult): void {
    if (!this.listening || !result || result.isReattach) {
      this.abort()
      return
    }
    const { id, incarnationId } = result
    const unsubscribe = provider.onExit((exit) => {
      if (exit.id === id && (!incarnationId || exit.incarnationId === incarnationId)) {
        this.abort()
      }
    })
    this.signal.addEventListener('abort', unsubscribe, { once: true })
  }
}
export const directLifetime = new AsyncLocalStorage<DirectLifetime>()
