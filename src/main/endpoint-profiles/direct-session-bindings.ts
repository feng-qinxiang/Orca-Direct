import { structuralValuesEqualIgnoringUndefined } from '../../shared/collections/structural-value-equality'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionTargetSelection } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHostDeps } from '../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import {
  directModelSettings,
  type DirectAgent,
  type DirectChatSelection,
  type DirectProfile
} from '../../shared/agent-accounts/direct-profiles'
import { directOptions } from '../../shared/agent-accounts/direct-options'
import { isAgentSessionId } from '../../shared/agent-session/identity/agent-session-id'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { keptProviderRelay } from '../provider-relay/provider-relay-launch-inventory'
import { providerRelayRunGate } from '../provider-relay/provider-relay-run-liveness'
import { resolveDirectLaunch, resolveDirectSelection } from './direct-launch'
import { agent, readDirectStore, updateDirectProfiles } from './direct-store'

type Store = Awaited<ReturnType<typeof readDirectStore>>

function chatKey(tool: DirectAgent, sessionId: string) {
  if (!isAgentSessionId(sessionId)) {
    throw new Error('Invalid chat identity.')
  }
  return `${tool}:${sessionId}`
}

export function chatSelection(
  store: Store,
  tool: DirectAgent,
  sessionId: string,
  resume: boolean
): DirectChatSelection | null {
  const selected = store.chats[chatKey(tool, sessionId)]
  if (selected !== undefined || resume) {
    return selected ?? null
  }
  const recent = store.recent?.[tool]
  return recent === undefined ? (store.bindings[tool] ?? null) : recent
}

export async function assertChatReleased(sessionId: string) {
  if ((await providerRelayRunGate(sessionId, 'gone')) !== 'gone' || keptProviderRelay(sessionId)) {
    throw new Error('The previous chat process is still attached.')
  }
}

export function directSessionEligible(
  deps: StructuredAgentSessionHostDeps,
  record: AgentSessionRecord
) {
  const { sessionId, location } = record
  return (
    isNativeLocalLocation(location) &&
    !deps.store.readOnly &&
    deps.store.isSessionTabVisible(sessionId) &&
    deps.sessionMembershipCurrent?.(sessionId) !== false &&
    !deps.isBotHome?.(location.workspaceId) &&
    !deps.toolFreeSession?.(sessionId) &&
    getStructuredAgentSessionHost()?.deps === deps
  )
}

export async function directSwitchAllowed(
  deps: StructuredAgentSessionHostDeps,
  record: AgentSessionRecord,
  target: StructuredAgentSessionTargetSelection,
  committing = false
) {
  const choice = target.direct
  if (choice === undefined) {
    return true
  }
  if (
    (process.platform !== 'darwin' && process.platform !== 'win32') ||
    !hasAppEnvironment() ||
    !directSessionEligible(deps, record) ||
    choice?.subagent ||
    (choice && target.options?.model !== choice.model)
  ) {
    return false
  }
  try {
    const tool = agent.parse(target.agent)
    const store = await readDirectStore()
    checkChatChange(store, tool, null, null, choice)
    if (record.provider === tool) {
      const selected =
        record.directSelection === undefined
          ? chatSelection(store, tool, record.sessionId, true)
          : record.directSelection
      return structuralValuesEqualIgnoringUndefined(selected, choice)
    }
    if (committing) {
      await assertChatReleased(record.sessionId)
    }
    return directSessionEligible(deps, record)
  } catch {
    return false
  }
}

// The switch record carries the choice until the profile transaction is durable, including across restarts.
export async function finishDirectSwitch(
  deps: StructuredAgentSessionHostDeps,
  record: AgentSessionRecord
) {
  const { sessionId, providerSwitchedAtFence, directSelection } = record
  if (directSelection === undefined || providerSwitchedAtFence === undefined) {
    return
  }
  const tool = agent.parse(record.provider)
  await updateDirectProfiles((store) => {
    const current = deps.store.getRecord(sessionId)
    if (
      !current ||
      current.providerSwitchedAtFence !== providerSwitchedAtFence ||
      current.provider !== tool ||
      !directSessionEligible(deps, current) ||
      !structuralValuesEqualIgnoringUndefined(current.directSelection, directSelection)
    ) {
      throw new Error('Chat changed while switching.')
    }
    checkChatChange(store, tool, null, null, directSelection)
    store.chats[chatKey(tool, sessionId)] = directSelection
    store.recent ??= {}
    store.recent[tool] = directSelection && { id: directSelection.id, model: directSelection.model }
  })
  await deps.store.updateRecord(sessionId, {
    kind: 'direct-route-saved',
    switchFence: providerSwitchedAtFence
  })
}

export async function getSessionDirectLaunch(
  tool: DirectAgent,
  sessionId: string,
  resume: boolean
) {
  if ((process.platform !== 'darwin' && process.platform !== 'win32') || !hasAppEnvironment()) {
    return undefined
  }
  const deps = getStructuredAgentSessionHost()?.deps
  const record = deps?.store.getRecord(sessionId)
  if (deps && record?.provider === tool && record.directSelection !== undefined) {
    await finishDirectSwitch(deps, record)
  }
  const store = await readDirectStore()
  const key = chatKey(tool, sessionId)
  let selected = chatSelection(store, tool, sessionId, resume)
  let state = store
  if (!resume && store.chats[key] === undefined && selected) {
    // The first launch and a competing settings edit must agree on one destination.
    await updateDirectProfiles((current) => {
      state = current
      selected = chatSelection(current, tool, sessionId, false)
      current.chats[key] = selected
    })
  }
  if (!selected) {
    // Only an explicit return to local should replace a saved Harness provider on resume.
    return tool === 'dsh' && resume && store.chats[key] === null ? null : undefined
  }
  const profile = resolveDirectSelection(state, tool, selected)
  if (profile) {
    checkChatOptions(profile, tool, selected)
    if (selected.effort || selected.context) {
      const { model, effort, context } = selected
      profile.modelSettings = {
        ...profile.modelSettings,
        [model]: {
          ...directModelSettings(profile, model),
          ...(effort && { effort }),
          ...(context && { context })
        }
      }
    }
  }
  const child = resolveDirectSelection(state, tool, selected.subagent)
  await assertChatReleased(sessionId)
  return resolveDirectLaunch(profile, tool, child, selected.fast)
}

function checkChatOptions(profile: DirectProfile, tool: DirectAgent, choice: DirectChatSelection) {
  const options = directOptions(profile, tool, choice.model)
  if (choice.effort && !options.efforts.includes(choice.effort)) {
    throw new Error('Unsupported chat effort.')
  }
  if (choice.context !== undefined && (!options.context || choice.context > options.context)) {
    throw new Error('Unsupported context window.')
  }
  if (choice.fast !== undefined && !options.fast) {
    throw new Error('Unsupported service tier.')
  }
}

export function checkChatChange(
  store: Store,
  tool: DirectAgent,
  previous: DirectChatSelection | null,
  expected: DirectChatSelection | null,
  choice: DirectChatSelection | null
) {
  if (
    previous?.id !== expected?.id ||
    previous?.model !== expected?.model ||
    previous?.effort !== expected?.effort ||
    previous?.context !== expected?.context ||
    previous?.fast !== expected?.fast ||
    previous?.subagent?.id !== expected?.subagent?.id ||
    previous?.subagent?.model !== expected?.subagent?.model
  ) {
    throw new Error('Chat provider changed. Review your selection.')
  }
  if (choice?.subagent && tool !== 'claude') {
    throw new Error('Unsupported subagent route.')
  }
  const profile = resolveDirectSelection(store, tool, choice)
  if (choice && profile) {
    checkChatOptions(profile, tool, choice)
  }
  resolveDirectSelection(store, tool, choice?.subagent)
}

export function saveChatSelection(
  tool: DirectAgent,
  sessionId: string,
  resume: boolean,
  expected: DirectChatSelection | null,
  choice: DirectChatSelection | null,
  remember = false
) {
  return updateDirectProfiles((current) => {
    const previous = chatSelection(current, tool, sessionId, resume)
    checkChatChange(current, tool, previous, expected, choice)
    current.chats[chatKey(tool, sessionId)] = choice
    if (remember && (previous?.id !== choice?.id || previous?.model !== choice?.model)) {
      current.recent ??= {}
      current.recent[tool] = choice ? { id: choice.id, model: choice.model } : null
    }
  })
}
