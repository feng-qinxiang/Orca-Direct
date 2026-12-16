import {
  tokenCount,
  turnMetrics,
  type TurnRoute
} from '../../../native-chat/agent-session-timeline/direct-turn-metrics'
import { readRecord } from '../../app-server/codex-item-field-readers'
import { readCodexTurnId } from '../../app-server/codex-structured-thread-facts'
import type { CodexJournalActiveTurns } from './codex-structured-journal-translation-turn-state'

class TurnCount {
  total?: number = 0
  count?: number

  add(total: number | undefined, last: unknown): void {
    const previous = this.total
    this.total = total
    this.count =
      this.count !== undefined &&
      previous !== undefined &&
      total !== undefined &&
      total >= previous &&
      total - previous === last
        ? this.count + (total - previous)
        : undefined
  }
}

/** Only attribute consecutive steps from the primary thread. A gap can include earlier turns. */
export class CodexTurnOutput {
  private threadId?: string
  private turnId?: string
  private route?: TurnRoute
  private firstTextAt?: number
  private readonly input = new TurnCount()
  private readonly cached = new TurnCount()
  private readonly output = new TurnCount()

  start(threadId: string, turnId: string, route?: TurnRoute): void {
    if (this.threadId === threadId && this.turnId === turnId) {
      return
    }
    for (const counter of [this.input, this.cached, this.output]) {
      if (this.threadId !== threadId) {
        counter.total = 0
      }
      counter.count = 0
    }
    this.threadId = threadId
    this.turnId = turnId
    this.route = route
    this.firstTextAt = undefined
  }

  recordText(params: unknown, at: number): void {
    if (this.firstTextAt === undefined && this.turnId && readCodexTurnId(params) === this.turnId) {
      const text = readRecord(params).delta
      if (typeof text === 'string' && text.length) {
        this.firstTextAt = at
      }
    }
  }

  observe(threadId: string, params: unknown, active: Pick<CodexJournalActiveTurns, 'has'>): void {
    if (this.threadId !== threadId || !this.turnId || !active.has(threadId, this.turnId)) {
      return
    }
    const id = readCodexTurnId(params)
    if (id && id !== this.turnId) {
      return
    }
    const usage = readRecord(readRecord(params).tokenUsage)
    const total = readRecord(usage.total)
    const last = readRecord(usage.last)
    const output = tokenCount(total.outputTokens)
    const input = tokenCount(total.inputTokens)
    const cached = tokenCount(total.cachedInputTokens)
    // Codex restates snapshots on replay. Reasoning is already included in output.
    if (
      id &&
      output !== undefined &&
      output === this.output.total &&
      input === this.input.total &&
      cached === this.cached.total
    ) {
      return
    }
    this.output.add(id ? output : undefined, last.outputTokens)
    this.input.add(id ? input : undefined, last.inputTokens)
    this.cached.add(id ? cached : undefined, last.cachedInputTokens)
  }

  forTurn(turnId: string) {
    if (this.turnId !== turnId) {
      return undefined
    }
    const outputTokens = this.output.count || undefined
    const inputTokens = this.input.count || undefined
    const cachedTokens =
      inputTokens && this.cached.count !== undefined && this.cached.count <= inputTokens
        ? this.cached.count
        : undefined
    return {
      outputTokens,
      metrics: turnMetrics(
        this.route,
        { inputTokens, cachedTokens, cacheWriteTokens: 0 },
        outputTokens,
        this.firstTextAt
      )
    }
  }

  reset(): void {
    this.threadId = undefined
    this.turnId = undefined
    this.route = undefined
  }
}
