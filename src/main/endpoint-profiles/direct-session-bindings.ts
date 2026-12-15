import {
  directModelSettings,
  type DirectAgent,
  type DirectChatSelection
} from '../../shared/agent-accounts/direct-profiles'
import { isAgentSessionId } from '../../shared/agent-session/identity/agent-session-id'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { keptProviderRelay } from '../provider-relay/provider-relay-launch-inventory'
import { providerRelayRunGate } from '../provider-relay/provider-relay-run-liveness'
import { resolveDirectLaunch, resolveDirectSelection } from './direct-launch'
import { readDirectStore, updateDirectProfiles } from './direct-store'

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
  return selected === undefined && !resume ? (store.bindings[tool] ?? null) : (selected ?? null)
}

export async function assertChatReleased(sessionId: string) {
  if ((await providerRelayRunGate(sessionId, 'gone')) !== 'gone' || keptProviderRelay(sessionId)) {
    throw new Error('The previous chat process is still attached.')
  }
}

export async function getSessionDirectLaunch(
  tool: DirectAgent,
  sessionId: string,
  resume: boolean
) {
  if ((process.platform !== 'darwin' && process.platform !== 'win32') || !hasAppEnvironment()) {
    return undefined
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
    return undefined
  }
  const profile = resolveDirectSelection(state, tool, selected)
  if (profile?.chatCompletions && selected.effort && (tool === 'claude' || tool === 'codex')) {
    const model = selected.model
    profile.modelSettings = {
      ...profile.modelSettings,
      [model]: { ...directModelSettings(profile, model), effort: selected.effort }
    }
  }
  const child = resolveDirectSelection(state, tool, selected.subagent)
  await assertChatReleased(sessionId)
  return resolveDirectLaunch(profile, tool, child)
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
    previous?.subagent?.id !== expected?.subagent?.id ||
    previous?.subagent?.model !== expected?.subagent?.model
  ) {
    throw new Error('Chat provider changed. Review your selection.')
  }
  if (choice?.subagent && tool !== 'claude') {
    throw new Error('Unsupported subagent route.')
  }
  const profile = resolveDirectSelection(store, tool, choice)
  if (choice?.effort && (!profile?.chatCompletions || (tool !== 'claude' && tool !== 'codex'))) {
    throw new Error('Unsupported chat effort.')
  }
  resolveDirectSelection(store, tool, choice?.subagent)
}

export function saveChatSelection(
  tool: DirectAgent,
  sessionId: string,
  resume: boolean,
  expected: DirectChatSelection | null,
  choice: DirectChatSelection | null
) {
  return updateDirectProfiles((current) => {
    const previous = chatSelection(current, tool, sessionId, resume)
    checkChatChange(current, tool, previous, expected, choice)
    current.chats[chatKey(tool, sessionId)] = choice
  })
}
