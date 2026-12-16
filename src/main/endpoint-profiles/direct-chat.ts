import { directChangeSchema } from '../../shared/agent-accounts/direct-binding-schema'
import {
  directModelsForTool,
  directModelAllowed,
  type DirectChat,
  type DirectState
} from '../../shared/agent-accounts/direct-profiles'
import { isAgentSessionId } from '../../shared/agent-session/identity/agent-session-id'
import { agentSessionNeverStarted } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { isUnsettledQueuedMessage } from '../native-chat/agent-session-journal/queued-messages/queued-message-table'
import { isQueuedAgentJournalSubmission } from '../../shared/agent-session/requests/agent-session-queued-submission'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { broadcastToFullWindowsOrFallback } from '../host/full-window-broadcast-port'
import { agent, readDirectChatStore, readDirectStore } from './direct-store'
import {
  assertChatReleased,
  directSessionEligible,
  chatSelection,
  checkChatChange,
  saveChatSelection
} from './direct-session-bindings'

export async function directChat(
  id: unknown,
  tool: unknown,
  change?: unknown,
  expectedFence?: number
): Promise<DirectChat | null> {
  const host = getStructuredAgentSessionHost()
  const name = agent.parse(tool)
  if (!host || !isAgentSessionId(id)) {
    return null
  }
  const { deps } = host
  function eligible(sessionId: string) {
    const record = deps.store.getRecord(sessionId)
    if (!record || record.provider !== name || !directSessionEligible(deps, record)) {
      return null
    }
    return record
  }
  const record = eligible(id)
  if (!record || (expectedFence !== undefined && record.lease.runtimeFence !== expectedFence)) {
    return null
  }
  const store = await (change === undefined ? readDirectChatStore() : readDirectStore())
  const stored = chatSelection(store, name, id, !agentSessionNeverStarted(record))
  const selected = record.directSelection === undefined ? stored : record.directSelection
  function compatible({ profiles, tasks }: DirectState) {
    const choice = tasks?.polish
    const site = profiles.find((p) => p.id === choice?.id)
    const polish =
      choice &&
      site?.models.includes(choice.model) &&
      directModelAllowed(site, choice.agent, choice.model)
        ? { ...choice, provider: site.name }
        : undefined
    return {
      polish,
      profiles: profiles
        .map((p) => ({ ...p, models: directModelsForTool(p, name) }))
        .filter((p) => p.models.length > 0),
      availableProfiles: profiles.filter((profile) => !profile.disabled)
    }
  }
  if (!eligible(id)) {
    return null
  }
  if (change === undefined) {
    return {
      ...compatible(store),
      selected
    }
  }
  const { expected, choice } = directChangeSchema.parse(change)
  checkChatChange(store, name, selected, expected, choice)
  const admitted = deps.store.admittedSendCount(id)
  if (expectedFence !== undefined && eligible(id)?.lease.runtimeFence !== expectedFence) {
    return null
  }
  const before = await host.currentWorkAtRest(id)
  if (
    !before ||
    before.working() ||
    before.hasActionablePrompt() ||
    deps.hasOwedSwitchWork?.(record)
  ) {
    throw new Error('Chat is busy.')
  }
  if (host.agentRunning(id)) {
    await host.releaseIdleSession(
      id,
      true,
      undefined,
      () => !!eligible(id) && deps.store.admittedSendCount(id) === admitted
    )
  }
  // Opening a journal can itself serialize. Only inspect the opened journal inside the lane.
  const session = await host.conversation(id)
  return host.serialize(id, async () => {
    const current = eligible(id)
    const work = await host.currentWork(id)
    if (
      !current ||
      current.providerSwitchedAtFence !== record.providerSwitchedAtFence ||
      (current.directSelection === undefined) !== (record.directSelection === undefined) ||
      current.lease.claimStatus !== 'released' ||
      host.agentRunning(id) ||
      !work ||
      work.working() ||
      work.actionablePrompts().length ||
      session.switchCommand ||
      session.restartResume ||
      deps.hasOwedSwitchWork?.(current) ||
      deps.hasOpenDispatch?.(current) ||
      deps.adapter.holdsDispatch?.(id) ||
      (await session.journal.queuedMessages.list()).some(isUnsettledQueuedMessage) ||
      (await session.journal.reads.input({ kind: 'recoverable-submissions' })).submissions.some(
        isQueuedAgentJournalSubmission
      )
    ) {
      throw new Error('Chat is busy.')
    }
    await assertChatReleased(id)
    if (!eligible(id) || host.agentRunning(id) || deps.store.admittedSendCount(id) !== admitted) {
      throw new Error('Chat changed while switching.')
    }
    const next = await saveChatSelection(
      name,
      id,
      !agentSessionNeverStarted(current),
      record.directSelection === undefined ? expected : stored,
      choice,
      expectedFence === undefined
    )
    if (record.directSelection !== undefined && record.providerSwitchedAtFence !== undefined) {
      await deps.store.updateRecord(id, {
        kind: 'direct-route-saved',
        switchFence: record.providerSwitchedAtFence
      })
    }
    broadcastToFullWindowsOrFallback(null, 'directProfiles:chatChanged', id)
    return {
      ...compatible(next),
      selected: choice
    }
  })
}
