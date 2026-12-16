import { expect, it } from 'vitest'
import { queueBatchCompatibility } from '../../../../shared/agent-session/view/structured-agent-session-queue-batch'
import { admitOutcomeFormat3, outcomeFormat3Card } from './journal-outcome-format-3'

it('restores a queued Direct route without merging a different destination for the same model', () => {
  const direct = {
    id: 'a95abfd7-379c-4d11-9edf-7128d6d7f45d',
    model: 'shared-model',
    context: 300000,
    effort: 'high' as const,
    fast: false
  }
  const targetSelection = { agent: 'codex', direct }
  const card = outcomeFormat3Card.parse({
    messageId: 'one',
    position: 0,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'first' }] },
    fingerprint: 'one',
    state: 'waiting',
    holdReason: null,
    returnedReason: null,
    returnedRejection: null,
    consumedAs: null,
    queuedAt: null,
    targetSelection
  })
  const submission = {
    clientMessageId: 'one',
    fence: 1,
    payloadFingerprint: 'one',
    dispatchState: 'queued',
    providerItemId: null,
    reason: null,
    submittedAt: 1,
    resolvedAt: null,
    targetSelection
  }
  for (const [field, row] of [
    ['queue.cards', card],
    ['submissions', submission]
  ] as const) {
    const kept = ['one', row]
    expect(
      admitOutcomeFormat3({
        field,
        key: JSON.stringify('one'),
        json: JSON.stringify(kept),
        deleted: false
      })
    ).toEqual({ entryKey: 'one', kept })
  }
  const other = { ...direct, id: 'be962f4e-7059-41b9-a619-976cd3fca008' }
  for (const choice of [other, { ...direct, fast: true }, null, undefined]) {
    const next = { ...card, messageId: 'two', targetSelection: { agent: 'codex', direct: choice } }
    expect(queueBatchCompatibility([card, next], 'claude', true)).toEqual({ block: 'settings' })
  }
  expect(
    queueBatchCompatibility([card, structuredClone(card)], 'claude', true).block
  ).toBeUndefined()
  expect(queueBatchCompatibility([card, card], 'claude', false)).toEqual({ block: 'settings' })
})
