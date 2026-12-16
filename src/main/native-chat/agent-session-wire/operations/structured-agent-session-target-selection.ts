import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import {
  restoreJournalSqlFailure,
  type JournalWriterSettled
} from '../../agent-session-journal/journal-sql-failure'
import type {
  AgentSessionMutationEnvelope,
  AgentSessionMutationResult,
  AgentSessionTargetSelectionResult
} from '../../../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionTargetSelection } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { isAgentSessionProviderSwitchReleased } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import { structuredTargetSelectionsEqual } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { tuiAgentDisplayName } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import {
  agentSessionFailureFact,
  type AgentSessionAgentSwitchFailureCause
} from '../../../../shared/agent-session/failures/agent-session-failure'
import {
  agentSessionFailureSentence,
  agentSessionFailureWords
} from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type {
  StructuredAgentSessionCaller,
  StructuredAgentSessionHostSession
} from '../host/structured-agent-session-host-types'
import {
  mutateStructuredAgentSession,
  type StructuredAgentSessionMutationContext
} from './structured-agent-session-mutation-context'
import { openForWrite } from './structured-agent-session-send-preparation'
import { setTargetSelectionPlan } from './structured-agent-session-mutation-plans'
import {
  filterSupportedSwitchOptions,
  providerDisplayName,
  queuedPickApprovalRefusal
} from './structured-agent-session-provider-handoff'
import {
  hostSupportsTargetAgent,
  type ProviderSwitchHostContext
} from './structured-agent-session-provider-switch-commit'

export function resolveAdmittedTargetSelection(
  params: {
    targetSelection?: StructuredAgentSessionTargetSelection
    continuation?: true
    usageLimitContinuation?: unknown
    usageLimitContinuationOfTurnItemId?: string
    failedTurnContinuationOfTurnItemId?: string
  },
  record: { stagedTargetSelection?: StructuredAgentSessionTargetSelection } | null | undefined
): {
  targetSelection: StructuredAgentSessionTargetSelection | undefined
  inheritedFromStaged: boolean
} {
  const inheritedFromStaged =
    params.targetSelection === undefined &&
    !params.continuation &&
    !params.usageLimitContinuation &&
    params.usageLimitContinuationOfTurnItemId === undefined &&
    params.failedTurnContinuationOfTurnItemId === undefined &&
    record?.stagedTargetSelection !== undefined
  return {
    targetSelection:
      params.targetSelection ?? (inheritedFromStaged ? record.stagedTargetSelection : undefined),
    inheritedFromStaged
  }
}

export async function refuseDirectTarget(
  deps: StructuredAgentSessionMutationContext['deps'],
  sessionId: string,
  target: StructuredAgentSessionTargetSelection
) {
  const record = deps.store.getRecord(sessionId)
  const { directSwitchAllowed } = await import('../../../endpoint-profiles/direct-session-bindings')
  if (
    !record ||
    !(deps.isProviderSwitchReleased?.() ?? isAgentSessionProviderSwitchReleased()) ||
    !(await directSwitchAllowed(deps, record, target))
  ) {
    return refuse(
      'agent_session_operation_invalid',
      { reason: 'pickUnavailable' },
      'The selected provider or model is no longer available.'
    )
  }
  return null
}

export function refuseUnsupportedTargetPick(
  deps: Pick<StructuredAgentSessionMutationContext['deps'], 'agents' | 'adapter'>,
  record: NonNullable<
    ReturnType<StructuredAgentSessionMutationContext['deps']['store']['getRecord']>
  >,
  targetAgentId: StructuredAgentSessionTargetSelection['agent']
) {
  const approvalRefusal = queuedPickApprovalRefusal(targetAgentId, record)
  if (approvalRefusal) {
    return refuse(
      'agent_session_operation_invalid',
      { reason: 'pickDropsApprovals' },
      approvalRefusal
    )
  }
  if (!hostSupportsTargetAgent(deps, record, targetAgentId)) {
    const agent = isTuiAgent(record.provider) ? record.provider : undefined
    const targetAgent = isTuiAgent(targetAgentId) ? targetAgentId : undefined
    const agentName = tuiAgentDisplayName(record.provider) ?? providerDisplayName(record.provider)
    return refuse(
      'agent_session_operation_invalid',
      {
        reason: 'pickUnavailable',
        ...(agent ? { agent } : {}),
        ...(targetAgent ? { targetAgent } : {})
      },
      agentSessionFailureSentence(
        agentSessionFailureFact('agentSwitchFailed', {
          agentSwitch: { toAgent: targetAgentId, cause: 'unavailable' }
        }),
        'rejection',
        { agentName }
      )
    )
  }
  return null
}

export async function failSwitch(
  ctx: ProviderSwitchHostContext,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  record: AgentSessionRecord,
  submission: AgentJournalSubmission,
  toAgent: StructuredAgentId,
  cause?: AgentSessionAgentSwitchFailureCause
): Promise<'continue'> {
  await clearMatchingStagedTargetOnSwitchFailure(ctx, sessionId, record, toAgent)
  const fence = record.lease.runtimeFence
  const agentName = tuiAgentDisplayName(record.provider) ?? providerDisplayName(record.provider)
  const words = agentSessionFailureWords(
    agentSessionFailureFact('agentSwitchFailed', {
      ...(cause ? { agentSwitch: { toAgent, cause } } : {}),
      neverReachedAgent: true
    }),
    { agentName, surface: 'rejection' }
  )
  if (submission.queuedMessageId !== undefined) {
    await session.journal.resolveDispatch({
      clientMessageId: submission.clientMessageId,
      fence,
      state: 'rejected',
      ...words
    })
    return 'continue'
  }
  const select = { only: { clientMessageId: submission.clientMessageId, fence: submission.fence } }
  const commit = await session.journal.write({
    kind: 'hold-unsent',
    fence,
    hold: { cause: 'chatClosed', select, returned: words }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: hold-unsent returns the settled newest sequence or writer failure.
  const result = commit.value as JournalWriterSettled<number | null>
  if ('failure' in result) {
    throw restoreJournalSqlFailure(result.failure)
  }
  return 'continue'
}

async function clearMatchingStagedTargetOnSwitchFailure(
  ctx: Pick<StructuredAgentSessionMutationContext, 'deps' | 'publishWorkChanged' | 'now'>,
  sessionId: string,
  record: { stagedTargetSelection?: StructuredAgentSessionTargetSelection },
  toAgent: string
): Promise<void> {
  if (record.stagedTargetSelection?.agent !== toAgent) {
    return
  }
  await ctx.deps.store.updateRecord(sessionId, {
    kind: 'staged-target-selection',
    targetSelection: null,
    onlyIfAgent: toAgent,
    now: ctx.now()
  })
  ctx.publishWorkChanged(sessionId)
}

export async function setStructuredAgentSessionTargetSelection(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  params: {
    envelope: AgentSessionMutationEnvelope
    targetSelection: StructuredAgentSessionTargetSelection | null
  }
): Promise<AgentSessionMutationResult<AgentSessionTargetSelectionResult>> {
  const plan = setTargetSelectionPlan(
    params,
    () => context.deps.store.getRecord(params.envelope.sessionId)?.stagedTargetSelection ?? null
  )
  return mutateStructuredAgentSession(
    context,
    caller,
    params.envelope,
    {
      ...plan,
      run: async (ctx) => {
        if (
          !(context.deps.isProviderSwitchReleased?.() ?? isAgentSessionProviderSwitchReleased())
        ) {
          return {
            ok: false as const,
            refusal: refuse(
              'structured_agent_session_unsupported',
              { reason: 'hostDisabled' },
              'In-chat agent switching is not enabled.'
            )
          }
        }
        const record = context.deps.store.getRecord(ctx.sessionId)
        if (!record) {
          return {
            ok: false as const,
            refusal: refuse(
              'agent_session_identity_required',
              { reason: 'recordMissing' },
              'Session not found.'
            )
          }
        }
        const target = params.targetSelection
        if (target === null || target.agent === record.provider) {
          if (!record.stagedTargetSelection) {
            return { ok: true as const, value: { stagedTargetSelection: null } }
          }
          await context.deps.store.updateRecord(ctx.sessionId, {
            kind: 'staged-target-selection',
            targetSelection: null,
            now: ctx.now()
          })
          ctx.publish()
          return { ok: true as const, value: { stagedTargetSelection: null } }
        }
        const pickRefusal =
          refuseUnsupportedTargetPick(context.deps, record, target.agent) ??
          (target.direct !== undefined &&
            (await refuseDirectTarget(context.deps, ctx.sessionId, target)))
        if (pickRefusal) {
          return { ok: false as const, refusal: pickRefusal }
        }
        const filteredOptions = filterSupportedSwitchOptions(
          context.deps.agents,
          target.agent,
          target.options
        )
        const staged: StructuredAgentSessionTargetSelection = {
          agent: target.agent,
          ...(filteredOptions ? { options: filteredOptions } : {}),
          ...(target.permissionMode ? { permissionMode: target.permissionMode } : {}),
          ...(target.direct !== undefined ? { direct: target.direct } : {})
        }
        if (structuredTargetSelectionsEqual(record.stagedTargetSelection, staged)) {
          return { ok: true as const, value: { stagedTargetSelection: staged } }
        }
        await context.deps.store.updateRecord(ctx.sessionId, {
          kind: 'staged-target-selection',
          targetSelection: staged,
          now: ctx.now()
        })
        ctx.publish()
        return { ok: true as const, value: { stagedTargetSelection: staged } }
      }
    },
    openForWrite(context, params.envelope)
  )
}
