import { expect, it } from 'vitest'
import { agentSessionPromptAttentionKey } from '../../../../src/shared/agent-session/view/agent-session-attention'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { notificationDeliveryId } from '../../../../src/shared/notifications/notification-delivery-id'
import { parseMobileSessionItemTarget } from '../../session/mobile-session-item-target'
import {
  projectStructuredPermission,
  structuredApprovalResponseTarget,
  type StructuredApprovalItem
} from '../../session/native-chat/input/prompts/mobile-structured-agent-prompts'
import { getNotificationNavigationTarget } from './notification-routing'

it('selects only the notified prompt in its original chat and workspace, including relayed deliveries', () => {
  const workspaceId = 'repo::/work/é'
  const itemId = 'approval:确认%'
  const notice = agentSessionPromptAttentionKey(
    { executionHostId: 'local', workspaceId, workspaceKind: 'git-worktree', wslDistro: null },
    'chat',
    itemId
  )
  const local = {
    hostId: 'paired',
    worktreeId: workspaceId,
    paneKey: chatPaneKey('chat'),
    notificationId: notice
  }
  const remote = {
    ...local,
    executionHost: 'runtime:remote',
    notificationId: notificationDeliveryId(notice, 'runtime:remote')
  }
  const target = (data: unknown) =>
    parseMobileSessionItemTarget(
      getNotificationNavigationTarget(data)?.sessionTarget?.params.botItem
    )
  expect(target(local)).toEqual({ sessionId: 'chat', itemId })
  expect(target(remote)).toEqual({ sessionId: 'chat', itemId })
  expect(target({ ...remote, executionHost: 'runtime:other' })).toBeNull()
  expect(target({ ...local, worktreeId: 'other' })).toBeNull()
  expect(target({ ...local, paneKey: chatPaneKey('other') })).toBeNull()
  expect(target({ ...local, notificationId: `${notice}%` })).toBeNull()
})

it('a previously displayed decision cannot approve a revised, replaced or withdrawn request', () => {
  const current: StructuredApprovalItem = {
    itemId: 'a',
    revision: 2,
    sequence: 1,
    observedAt: 1,
    body: {
      kind: 'approval',
      title: 'Review',
      detail: null,
      options: [{ id: 'allow', label: 'Allow' }],
      resolution: { state: 'pending', selectedOptionId: null, resolvedAt: null, resolvedBy: null }
    }
  }
  const decision = projectStructuredPermission(current, (id) => id)!.options[0].send
  expect(structuredApprovalResponseTarget(decision, current)).toEqual({
    itemId: 'a',
    expectedRevision: 2,
    optionId: 'allow'
  })
  expect(structuredApprovalResponseTarget(decision, { ...current, revision: 3 })).toBeNull()
  expect(structuredApprovalResponseTarget(decision, { ...current, itemId: 'b' })).toBeNull()
  expect(structuredApprovalResponseTarget(decision, null)).toBeNull()
})
