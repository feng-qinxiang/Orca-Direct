import { structuredSessionIdFromNotificationPane } from '../../../../src/shared/agent-session/view/structured-session-notification-pane'
import type { StructuredSessionOpenSource } from '../../../../src/shared/agent-session/view/open-structured-agent-session'
import { useEffect, useRef } from 'react'
import { BOT_ITEMS_OPEN_PANE_KEY } from '../../bots/bot-items-page-host'
import { setPendingOpenTarget } from '../../terminal/session/streaming/mobile-terminal-stream-subscribe'
import { SESSION_PANE_INTENT_PARAM } from '../session-pane-intent'
import { useSessionRouteRequest } from '../use-session-route-request'
import type { MobileSessionTab } from './mobile-session-tabs'
import { notificationPaneTab } from './notification-pane-tab'

// The document at / receives pane requests through shell init, except the opening tap of a session reached by an in-page hop.
// Apply each tap intent once, even when it targets the same pane as an earlier tap.
// Retain the request until terminal inventory arrives.
export function useNotificationPaneNavigation({
  sessionTabs,
  terminalsLoaded,
  connState,
  switchSessionTab,
  worktreeId,
  openNativeSession,
  awaitingInitialRouteOpenRef
}: {
  sessionTabs: MobileSessionTab[]
  terminalsLoaded: boolean
  connState?: string
  switchSessionTab: (tab: MobileSessionTab) => void
  worktreeId?: string
  openNativeSession?: (source: StructuredSessionOpenSource) => Promise<void>
  awaitingInitialRouteOpenRef?: { current: boolean | string }
}) {
  const request = useSessionRouteRequest('paneKey', SESSION_PANE_INTENT_PARAM)
  const applied = useRef<typeof request>(null)
  const opening = useRef<{ request: typeof request } | null>(null)

  useEffect(() => {
    // A disconnect supersedes an unfinished open. A completed tap must never steal focus later.
    if (opening.current && connState !== undefined && connState !== 'connected') {
      if (opening.current.request === applied.current) {
        applied.current = null
      }
      opening.current = null
    }
    const paneKey = request?.value
    if (!request || applied.current === request || !paneKey) {
      return
    }
    setPendingOpenTarget({ awaitingInitialRouteOpenRef }, false)
    if (!terminalsLoaded) {
      return
    }
    if (paneKey === BOT_ITEMS_OPEN_PANE_KEY) {
      applied.current = request
      return
    }
    const tab = notificationPaneTab(sessionTabs, paneKey)
    // A pre-reconnect inventory can predate the pane named by the push.
    const sessionId =
      tab?.type === 'agent-session'
        ? tab.sessionId
        : structuredSessionIdFromNotificationPane(paneKey)
    if (sessionId && openNativeSession && worktreeId) {
      if (connState !== undefined && connState !== 'connected') {
        return
      }
      const attempt = { request }
      applied.current = request
      opening.current = attempt
      void openNativeSession({
        kind: 'notification',
        sessionId,
        worktreeId,
        ...(tab?.type === 'agent-session' ? { agent: tab.agent } : {})
      }).finally(() => {
        if (opening.current === attempt) {
          opening.current = null
        }
      })
    } else if (tab) {
      applied.current = request
      switchSessionTab(tab)
    }
  }, [
    request,
    connState,
    sessionTabs,
    switchSessionTab,
    terminalsLoaded,
    worktreeId,
    openNativeSession,
    awaitingInitialRouteOpenRef
  ])
}
