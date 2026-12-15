import { useTranslate } from '@/i18n/use-translate'
import type { AgentJournalTurnLifecycle } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { completedStructuredAgentTurnMs } from '../../../../../../shared/agent-session/view/structured-agent-session-turn-timing'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-duration'
import { useNativeChatElapsedSeconds } from './use-native-chat-elapsed-seconds'

/** Outside the live activity announcement so a ticking clock doesn't interrupt screen readers. */
export function NativeChatTurnMetrics({
  turn,
  startedAt,
  visible
}: {
  turn: AgentJournalTurnLifecycle
  startedAt: number | null
  visible: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const running = turn.state === 'running'
  const elapsed = useNativeChatElapsedSeconds(startedAt, running && visible)
  const ms = completedStructuredAgentTurnMs(turn)
  if (!running && ms === null) {
    return null
  }
  const duration =
    ms !== null && ms < 1000
      ? t('components.native-chat.tool.milliseconds', '{{value0}}ms', { value0: Math.round(ms) })
      : formatNativeChatDuration(ms === null ? elapsed : ms / 1000, t)
  const tokens = turn.outputTokens
  const rate =
    ms && tokens && tokens > 0 && Number.isSafeInteger(tokens) ? (tokens * 1000) / ms : null
  return (
    <div
      data-native-chat-turn-metrics="true"
      className="flex flex-wrap items-center gap-x-3 text-xs text-chat-foreground-faint tabular-nums"
    >
      <span>
        {t('components.native-chat.status.turnElapsed', 'Elapsed {{duration}}', { duration })}
      </span>
      <span>
        {t('components.native-chat.status.turnRate', 'Turn avg. {{rate}} TPS', {
          rate: rate === null ? '—' : rate < 0.1 ? '<0.1' : rate.toFixed(1)
        })}
      </span>
    </div>
  )
}
