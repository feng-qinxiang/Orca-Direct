import { ChevronDown, Clock3 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { AgentJournalTurnLifecycle } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { completedStructuredAgentTurnMs } from '../../../../../../shared/agent-session/view/structured-agent-session-turn-timing'
import { directEffortLabel } from '../../../../../../shared/agent-accounts/direct-profiles'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-duration'
import { useNativeChatElapsedSeconds } from './use-native-chat-elapsed-seconds'

function rate(tokens?: number, ms?: number | null): string {
  if (!tokens || !Number.isSafeInteger(tokens) || tokens < 0 || !ms || ms <= 0) {
    return '—'
  }
  const value = (tokens * 1000) / ms
  return value < 0.1 ? '<0.1' : value.toFixed(1)
}

function MetricDetails({
  turn,
  duration,
  average
}: {
  turn: AgentJournalTurnLifecycle
  duration: string
  average: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const stats = turn.metrics
  const first = stats?.firstTextAt
  const start = turn.requestedAt ?? turn.startedAt
  const latency =
    first && start && first >= start && turn.completedAt && first <= turn.completedAt
      ? t('components.native-chat.tool.milliseconds', '{{value0}}ms', {
          value0: Math.round(first - start).toLocaleString(locale)
        })
      : undefined
  const cost = stats?.estimatedUsd
  const rows = [
    [t('directMetrics.model', 'Model'), stats?.model],
    [t('directMetrics.provider', 'Provider'), stats?.provider],
    [
      t('directMetrics.effort', 'Reasoning effort'),
      stats?.effort && directEffortLabel(stats.effort)
    ],
    [t('directMetrics.total', 'Turn duration'), duration],
    [t('directMetrics.first', 'First text'), latency],
    [t('directMetrics.average', 'Turn average'), average === '—' ? undefined : `${average} TPS`],
    ...(stats?.apiMs && turn.outputTokens
      ? [[t('directMetrics.api', 'API average'), `${rate(turn.outputTokens, stats.apiMs)} TPS`]]
      : []),
    [t('directMetrics.input', 'Input tokens'), stats?.inputTokens?.toLocaleString(locale)],
    [t('directMetrics.output', 'Output tokens'), turn.outputTokens?.toLocaleString(locale)],
    [t('directMetrics.cached', 'Cached input'), stats?.cachedTokens?.toLocaleString(locale)],
    ...(stats?.cacheWriteTokens
      ? [
          [
            t('directMetrics.written', 'Cache writes'),
            stats.cacheWriteTokens.toLocaleString(locale)
          ]
        ]
      : []),
    [
      t('directMetrics.cost', 'Estimated cost'),
      cost === undefined
        ? undefined
        : new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: 6
          }).format(cost)
    ]
  ]
  return (
    <>
      <h3 className="mb-2 text-sm font-semibold">{t('directMetrics.title', 'Turn details')}</h3>
      <dl className="grid gap-y-1.5 text-xs tabular-nums">
        {rows.map(([key, value]) => (
          <div key={key} className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 text-muted-foreground">{key}</dt>
            <dd className="text-right [overflow-wrap:anywhere]">{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">
        {t(
          'directMetrics.explain',
          'Main agent only. Turn average includes tools and waits. API average includes request latency.'
        )}
      </p>
    </>
  )
}

/** Keep the ticking clock outside the live activity announcement. */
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
  const average = rate(turn.outputTokens, ms)
  const durationLabel = t('components.native-chat.status.turnElapsed', 'Elapsed {{duration}}', {
    duration
  })
  if (running) {
    return (
      <span
        data-native-chat-turn-metrics
        className="text-xs text-chat-foreground-faint tabular-nums"
      >
        {durationLabel}
      </span>
    )
  }
  const title = t('directMetrics.title', 'Turn details')
  const averageLabel = t('components.native-chat.status.turnRate', 'Turn avg. {{rate}} TPS', {
    rate: average
  })
  return (
    <div data-native-chat-turn-metrics className="min-w-0">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={
              average === '—'
                ? `${title} · ${durationLabel}`
                : `${title} · ${durationLabel} · ${averageLabel}`
            }
            className="flex h-6 max-w-full items-center gap-1.5 rounded-md px-1 text-xs whitespace-nowrap text-chat-foreground-faint tabular-nums hover:bg-accent hover:text-chat-foreground-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent"
          >
            <Clock3 className="size-3.5 shrink-0 @max-[16rem]/response:hidden" aria-hidden />
            <span className="truncate">{duration}</span>
            {average !== '—' && (
              <span className="shrink-0">
                · {t('directMetrics.rate', '{{rate}} TPS', { rate: average })}
              </span>
            )}
            <ChevronDown className="size-3 shrink-0 @max-[16rem]/response:hidden" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          collisionPadding={8}
          aria-label={title}
          className="w-72 max-w-[calc(100vw-1rem)]"
        >
          <div className="scrollbar-sleek max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain p-4">
            <MetricDetails turn={turn} duration={duration} average={average} />
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
