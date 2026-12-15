import { useEffect } from 'react'
import { create } from 'zustand'

// Mounted views may share a conversation. Keep only their pane keys, never the drafts.
export const useQueuedChatPanes = create<ReadonlyMap<string, number>>(() => new Map())

export function useQueuedChatPane(paneKey: string, queued: boolean) {
  useEffect(() => {
    if (!queued) {
      return
    }
    useQueuedChatPanes.setState(
      (panes) => new Map(panes).set(paneKey, (panes.get(paneKey) ?? 0) + 1),
      true
    )
    return () => {
      useQueuedChatPanes.setState((panes) => {
        const next = new Map(panes)
        const count = panes.get(paneKey) ?? 0
        if (count > 1) {
          next.set(paneKey, count - 1)
        } else {
          next.delete(paneKey)
        }
        return next
      }, true)
    }
  }, [paneKey, queued])
}
