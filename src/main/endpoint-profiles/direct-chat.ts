import { z } from 'zod'
import type { DirectChat } from '../../shared/agent-accounts/direct-profiles'
import { isAgentSessionId } from '../../shared/agent-session/identity/agent-session-id'
import { agentSessionNeverStarted } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import { isQueuedAgentJournalSubmission } from '../../shared/agent-session/requests/agent-session-queued-submission'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agent, chatBinding, readDirectStore } from './direct-store'
import {
  assertChatReleased,
  chatSelection,
  checkChatChange,
  saveChatSelection
} from './direct-session-bindings'

export async function directChat(
  id: unknown,
  tool: unknown,
  change?: unknown
): Promise<DirectChat | null> {
  const host = getStructuredAgentSessionHost()
  const name = agent.parse(tool)
  if (!host || !isAgentSessionId(id)) {
    return null
  }
  const { deps } = host
  function eligible(sessionId: string) {
    const record = deps.store.getRecord(sessionId)
    if (
      !record ||
      record.provider !== name ||
      !isNativeLocalLocation(record.location) ||
      deps.store.readOnly ||
      !deps.store.isSessionTabVisible(sessionId) ||
      deps.sessionMembershipCurrent?.(sessionId) === false ||
      deps.isBotHome?.(record.location.workspaceId) ||
      deps.toolFreeSession?.(sessionId) ||
      getStructuredAgentSessionHost() !== host
    ) {
      return null
    }
    return record
  }
  const record = eligible(id)
  if (!record) {
    return null
  }
  const store = await readDirectStore()
  const selected = chatSelection(store, name, id, !agentSessionNeverStarted(record))
  const compatible = (p: DirectChat['profiles'][number]) => p.agents.includes(name)
  if (change === undefined) {
    return {
      profiles: store.profiles.filter(compatible),
      selected
    }
  }
  const { expected, choice } = z
    .strictObject({ expected: chatBinding.nullable(), choice: chatBinding.nullable() })
    .parse(change)
  checkChatChange(store, name, selected, expected, choice)
  const admitted = deps.store.admittedSendCount(id)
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
      expected,
      choice
    )
    return {
      profiles: next.profiles.filter(compatible),
      selected: choice
    }
  })
}
