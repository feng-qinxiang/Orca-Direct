import { directOptions } from '../../../shared/agent-accounts/direct-options'
import {
  directModelSettings,
  type DirectProfile,
  type DirectModelSettings
} from '../../../shared/agent-accounts/direct-profiles'
import type { AgentTurnMetrics } from '../../../shared/agent-session/journal/agent-journal-turn-lifecycle'

export type TurnRoute = Pick<AgentTurnMetrics, 'provider' | 'model' | 'effort'> & {
  pricing?: DirectModelSettings['pricing']
}

export function directTurnRoute(
  profile: DirectProfile & { model: string },
  tool: 'claude' | 'codex'
): TurnRoute {
  const { model } = profile
  return {
    model,
    provider: profile.name,
    effort: directOptions(profile, tool, model).effort,
    pricing: directModelSettings(profile, model)?.pricing
  }
}

export function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

/** Only the launch label and computed estimate travel with the turn. Never retain a profile or its rates. */
export function turnMetrics(
  route: TurnRoute | undefined,
  usage: Pick<AgentTurnMetrics, 'inputTokens' | 'cachedTokens' | 'cacheWriteTokens' | 'apiMs'>,
  output: number | undefined,
  firstTextAt: number | undefined
): AgentTurnMetrics {
  const { model, provider, effort, pricing } = route ?? {}
  const { inputTokens, cachedTokens, cacheWriteTokens } = usage
  const metrics: AgentTurnMetrics = {
    ...usage,
    model: model && model.length <= 512 ? model : undefined,
    provider: provider && provider.length <= 256 ? provider : undefined,
    effort: effort && effort.length <= 64 ? effort : undefined,
    firstTextAt: tokenCount(firstTextAt)
  }
  // Cached reads are included in input. Cache writes lack a rate, so omit that estimate.
  if (
    pricing?.input !== undefined &&
    pricing.output !== undefined &&
    inputTokens !== undefined &&
    cachedTokens !== undefined &&
    cachedTokens <= inputTokens &&
    cacheWriteTokens === 0 &&
    (cachedTokens === 0 || pricing.cache !== undefined) &&
    output !== undefined
  ) {
    const cost =
      ((inputTokens - cachedTokens) * pricing.input +
        cachedTokens * (pricing.cache ?? 0) +
        output * pricing.output) /
      1_000_000
    if (Number.isFinite(cost) && cost >= 0) {
      metrics.estimatedUsd = cost
    }
  }
  return metrics
}
