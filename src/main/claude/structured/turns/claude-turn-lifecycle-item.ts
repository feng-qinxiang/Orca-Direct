import {
  turnMetrics,
  tokenCount,
  type TurnRoute
} from '../../../native-chat/agent-session-timeline/direct-turn-metrics'
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalTurnItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnOutcome } from '../../../../shared/agent-status/lifecycle/agent-turn-outcome'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { agentJournalTurnBody } from '../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { StructuredAgentSessionAppendOptions } from '../../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import { asRecord } from '../../../ai-vault/parsing/session-record-fields'
import { claudeResultOutcome } from './claude-result-outcome'
import type { ClaudeCommandTurn } from './claude-command-turn'

export type ClaudeCurrentTurn = {
  sessionId: string
  turnId: string
  startedAt: number
  /** Host submission time; absent when the provider resumes without an Orca send. */
  requestedAt?: number
  /** Anchor to the user echo, an unechoed started submission, or the provider-resumed lifecycle row. */
  userItemId: string
  /** Root turn whose background task notification opened this turn, when idle. */
  originTurnItemId?: string
  command?: ClaudeCommandTurn
  partialUsage?: true
  route?: TurnRoute
  firstTextAt?: number
}

export function claudeCurrentTurnIdentity(turn: ClaudeCurrentTurn): AgentJournalItemIdentity {
  return turn.command?.identity ?? claudeTurnLifecycleIdentity(turn.sessionId, turn.turnId)
}

export type ClaudeTurnEnd = {
  state: 'completed' | 'interrupted'
  completedAt: number
  /** Provider verdict or superseded; child exit leaves an unknown outcome. */
  outcome?: AgentJournalTurnOutcome
  /** SDK-measured duration, available only on result frames. */
  durationMs?: number
  outputTokens?: number
  usage?: Parameters<typeof turnMetrics>[1]
}

/** Failed results complete normally; cancellation or a deferred Stop verdict interrupts the turn. */
export function claudeTurnEndForResult(
  message: Record<string, unknown>,
  completedAt: number,
  leftToStop = false
): ClaudeTurnEnd {
  const outcome = claudeResultOutcome(message, leftToStop)
  const durationMs = message.duration_ms
  // Streaming result.usage is per main-loop turn. Assistant frames carry placeholders.
  const usage = asRecord(message.usage)
  const input = tokenCount(usage?.input_tokens)
  const cachedTokens = tokenCount(usage?.cache_read_input_tokens)
  const cacheWriteTokens = tokenCount(usage?.cache_creation_input_tokens)
  const outputTokens = tokenCount(usage?.output_tokens)
  const inputTokens =
    input !== undefined && cachedTokens !== undefined && cacheWriteTokens !== undefined
      ? tokenCount(input + cachedTokens + cacheWriteTokens)
      : undefined
  return {
    state: outcome === undefined || outcome === 'cancellation' ? 'interrupted' : 'completed',
    completedAt,
    ...(outcome !== undefined ? { outcome } : {}),
    ...(outcome === 'success'
      ? {
          outputTokens,
          usage: {
            inputTokens,
            cachedTokens,
            cacheWriteTokens,
            apiMs: tokenCount(message.duration_api_ms)
          }
        }
      : {}),
    ...(typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
      ? { durationMs }
      : {})
  }
}

export function claudeTurnLifecycleIdentity(
  sessionId: string,
  turnId: string
): AgentJournalItemIdentity {
  return {
    provider: 'legacy',
    agent: 'claude',
    sessionId,
    recordId: `turn-lifecycle:${turnId}`
  }
}

/** Anchor provider-resumed timing separately from preceding prompts on older clients. */
export function claudeProviderResumedTurnTimingAnchor(sessionId: string, turnId: string): string {
  return agentJournalItemKey(claudeTurnLifecycleIdentity(sessionId, turnId))
}

/** Revise lifecycle rows instead of tombstoning them so host-clock endpoints survive. */
export function claudeTurnLifecycleItem(
  turn: ClaudeCurrentTurn,
  end?: ClaudeTurnEnd
): {
  identity: AgentJournalItemIdentity
  body: AgentJournalTurnItem
  options: StructuredAgentSessionAppendOptions
  publishCoalescingKey: string
} {
  const { sessionId, turnId, startedAt, requestedAt, userItemId, originTurnItemId } = turn
  const requested = requestedAt === undefined ? {} : { requestedAt }
  const origin = originTurnItemId ? { originTurnItemId } : {}
  return {
    identity: claudeCurrentTurnIdentity(turn),
    body: agentJournalTurnBody(
      end
        ? {
            turnId,
            state: end.state,
            outcome: end.outcome,
            completedAt: end.completedAt,
            durationMs: end.durationMs,
            outputTokens: turn.partialUsage ? undefined : end.outputTokens,
            ...(end.usage && !turn.partialUsage
              ? { metrics: turnMetrics(turn.route, end.usage, end.outputTokens, turn.firstTextAt) }
              : {}),
            startedAt,
            ...requested,
            userItemId,
            ...origin
          }
        : { turnId, state: 'running', startedAt, ...requested, userItemId, ...origin }
    ),
    // Use the turn start timestamp so append latency does not inflate timing.
    options: end ? {} : { observedAt: startedAt },
    publishCoalescingKey: end ? 'publish' : `turn-start:${sessionId}:${turnId}`
  }
}
