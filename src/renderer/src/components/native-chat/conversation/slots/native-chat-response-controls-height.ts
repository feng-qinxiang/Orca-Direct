// Every assistant response draws its action row in flow (`mt-2` + `h-5`) under its words.

import {
  type NativeChatRowTypography,
  nativeChatRowContentMetrics,
  nativeChatRowHeightWithControls
} from '../../viewport/virtualization/native-chat-row-height-estimate'
import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'
import { nativeChatMessageSlotHeight } from './native-chat-message-slot-height'
import type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot
} from './native-chat-transcript-slots'

/** Whether the row draws response controls, as far as its estimate can tell without its words. */
function slotHoldsControls(
  slot: NativeChatMessageSlot,
  typography: NativeChatRowTypography | undefined
): boolean {
  if (slot.receipt !== undefined || slot.activeTurnIsWorking) {
    return false
  }
  // Outside a turn every worded response holds its own, unless the agent's next step follows.
  return (
    slot.endsResponse ??
    (slot.continuesTurn !== true &&
      nativeChatRowContentMetrics(slot.message, typography).textLines > 0)
  )
}

/** Charge the action row to the estimate of each agent row that holds it. Runs after
 *  `endsResponse` and `continuesTurn` are known. */
export function chargeNativeChatResponseControls(
  drawn: readonly NativeChatTranscriptSlot[],
  { typography, turnStatuses, botAnswers }: NativeChatTranscriptSlotsInput
): void {
  for (const [index, slot] of drawn.entries()) {
    if (
      slot.kind === 'message' &&
      slot.drawsMessage &&
      slot.message.role === 'assistant' &&
      slotHoldsControls(slot, typography)
    ) {
      slot.estimatedHeight = nativeChatRowHeightWithControls(slot.estimatedHeight, typography)
      // A simple prompt/answer pair already shows elapsed time below its answer. Keep
      // the header when it carries a disclosure, a bot identity or an unsuccessful outcome.
      const prompt = drawn[index - 1]
      if (
        !botAnswers &&
        slot.endsResponse &&
        slot.turnKey &&
        prompt?.kind === 'message' &&
        prompt.message.role === 'user' &&
        prompt.turnKey === slot.turnKey &&
        prompt.drawsMessage &&
        !prompt.turnFolds &&
        prompt.status?.workedSeconds != null &&
        (!prompt.status.verdict || prompt.status.verdict === 'success') &&
        turnStatuses.responseTurns?.get(slot.turnKey)?.response?.state === 'completed'
      ) {
        prompt.status = undefined
        prompt.statusAbove = false
        prompt.estimatedHeight = nativeChatMessageSlotHeight(prompt.message, prompt, typography)
      }
    }
  }
}
