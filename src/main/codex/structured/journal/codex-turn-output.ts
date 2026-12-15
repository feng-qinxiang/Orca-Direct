import { readRecord } from '../../app-server/codex-item-field-readers'
import { readCodexTurnId } from '../../app-server/codex-structured-thread-facts'
import type { CodexJournalActiveTurns } from './codex-structured-journal-translation-turn-state'

/** Only attribute consecutive steps from the primary thread. A gap can include earlier turns. */
export class CodexTurnOutput {
  private threadId?: string
  private turnId?: string
  private total = 0
  private count: number | null = null

  start(threadId: string, turnId: string): void {
    if (this.threadId === threadId && this.turnId === turnId) {
      return
    }
    if (this.threadId !== threadId) {
      this.total = 0
    }
    this.threadId = threadId
    this.turnId = turnId
    this.count = 0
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
    const total = readRecord(usage.total).outputTokens
    if (!id || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) {
      this.count = null
      return
    }
    // Codex restates snapshots on replay. Reasoning is already included in output.
    const delta = total - this.total
    if (delta === 0) {
      return
    }
    this.total = total
    this.count =
      this.count !== null && delta > 0 && delta === readRecord(usage.last).outputTokens
        ? this.count + delta
        : null
  }

  forTurn(turnId: string): number | null {
    return this.turnId === turnId ? this.count : null
  }

  reset(): void {
    this.turnId = undefined
    this.total = 0
    this.count = null
  }
}
