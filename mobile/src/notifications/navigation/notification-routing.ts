import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../src/shared/execution-host/execution-host'
import { HOST_GROUP_ROUTE, type HostStackRouteTarget } from '../../navigation/host-stack-navigation'
import { botGroupIdOfRoomPaneKey } from '../../../../src/shared/bots/bot-notification-pane-keys'
import { mobileSessionRouteTarget } from '../../session/mobile-session-route'
import {
  mobileSessionAccessTarget,
  parseMobileSessionItemTarget
} from '../../session/mobile-session-item-target'
import { chatPaneKeySessionId } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { worktreeIdsEqual } from '../../../../src/shared/worktree/id'
import type { HostCredentialStatus } from '../../host-catalog/host-profile'

export type NotificationNavigationOptions = {
  knownHostIds?: ReadonlySet<string>
  credentialStatusByHostId?: ReadonlyMap<string, HostCredentialStatus>
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

// Host-minted prompt notices carry the journal item id. Redacted and older alerts stay pane-only.
function promptTarget(id: unknown, paneKey: string | null, workspace: string, host?: string) {
  if (typeof id !== 'string' || id.length > 2048 || !paneKey) {
    return undefined
  }
  try {
    let producer = id
    if (host) {
      const pair: unknown = JSON.parse(id)
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        pair[0] !== host ||
        typeof pair[1] !== 'string'
      ) {
        return undefined
      }
      producer = pair[1]
    }
    const [prefix, scope, chat, kind, item, ...extra] = producer.split(':')
    if (prefix !== 'agent-attention' || kind !== 'prompt' || !item || extra.length) {
      return undefined
    }
    const parts = decodeURIComponent(scope).split('\u0000')
    const sessionId = decodeURIComponent(chat)
    if (
      parts.length !== 3 ||
      !worktreeIdsEqual(parts[2], workspace) ||
      chatPaneKeySessionId(paneKey) !== sessionId
    ) {
      return undefined
    }
    const target = JSON.stringify({ sessionId, itemId: decodeURIComponent(item) })
    return parseMobileSessionItemTarget(target) ? target : undefined
  } catch {
    return undefined
  }
}

// Host-only taps need no stack coordination; sessionTarget identifies deep workspace destinations.
export type NotificationNavigationTarget = Readonly<{
  hostId: string
  sessionTarget: HostStackRouteTarget | null
  credentialRecovery?: 'retry' | 're-pair'
}>

export function notificationCredentialRecoveryRoute(
  target: NotificationNavigationTarget
): '/' | '/pair-scan' | null {
  if (target.credentialRecovery === 're-pair') {
    return '/pair-scan'
  }
  return target.credentialRecovery === 'retry' ? '/' : null
}

export function getNotificationNavigationTarget(
  data: unknown,
  options: NotificationNavigationOptions = {}
): NotificationNavigationTarget | null {
  if (!data || typeof data !== 'object') {
    return null
  }

  const record = data as Record<string, unknown>
  const hostId = readNonEmptyString(record.hostId)
  if (!hostId) {
    return null
  }
  if (options.knownHostIds && !options.knownHostIds.has(hostId)) {
    return null
  }

  const worktreeId = readNonEmptyString(record.worktreeId)
  const paneKey = readNonEmptyString(record.paneKey)
  const groupId = botGroupIdOfRoomPaneKey(paneKey)
  const rawExecutionHost = readNonEmptyString(record.executionHost)
  const executionHost = parseExecutionHostId(rawExecutionHost)
  const hasExecutionHost =
    record.executionHost !== undefined &&
    record.executionHost !== null &&
    !(typeof record.executionHost === 'string' && rawExecutionHost === null)
  const invalidExecutionHost =
    hasExecutionHost &&
    rawExecutionHost?.trim() !== LOCAL_EXECUTION_HOST_ID &&
    executionHost?.kind !== 'runtime'
  const accessRequestId = readNonEmptyString(record.accessRequestId)
  const credentialStatus = options.credentialStatusByHostId?.get(hostId)
  return {
    hostId,
    sessionTarget: invalidExecutionHost
      ? null
      : groupId
        ? {
            name: HOST_GROUP_ROUTE,
            params: {
              hostId,
              groupId,
              ...(executionHost?.kind === 'runtime' ? { executionHost: executionHost.id } : {})
            }
          }
        : worktreeId
          ? mobileSessionRouteTarget({
              hostId,
              worktreeId,
              paneKey: paneKey ?? undefined,
              botItem: accessRequestId
                ? mobileSessionAccessTarget(accessRequestId)
                : promptTarget(
                    record.notificationId,
                    paneKey,
                    worktreeId,
                    executionHost?.kind === 'runtime' ? executionHost.id : undefined
                  ),
              ...(executionHost?.kind === 'runtime' ? { executionHost: executionHost.id } : {})
            })
          : null,
    ...(credentialStatus === 'missing'
      ? { credentialRecovery: 're-pair' as const }
      : credentialStatus === 'temporarily-unavailable'
        ? { credentialRecovery: 'retry' as const }
        : {})
  }
}
