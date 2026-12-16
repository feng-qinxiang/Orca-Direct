import { directOptions } from '../../shared/agent-accounts/direct-options'
import {
  directModelSettings,
  directUsesChat,
  type DirectDraft
} from '../../shared/agent-accounts/direct-profiles'

export function applyDirectOptions(
  tool: 'claude' | 'codex' | 'dsh',
  route: DirectDraft,
  model: string,
  payload: Record<string, unknown>,
  source?: Record<string, unknown>,
  fast?: boolean
) {
  const claude = tool === 'claude'
  const { effort, efforts } = directOptions(route, tool, model)
  const settings = directModelSettings(route, model)
  const converted = tool === 'dsh' || directUsesChat(route, model)
  if (tool === 'dsh') {
    // An ACP resume can carry the previous model's reasoning settings.
    delete payload.reasoning_effort
    delete payload.thinking
    // DSH's generic pi-ai catalog sends a 128k cap even for models of unknown size.
    if (!settings?.maxOutput) {
      for (const field of ['max_tokens', 'max_completion_tokens']) {
        if (payload[field] === 128_000) {
          delete payload[field]
        }
      }
    }
  }
  if (converted) {
    if (effort) {
      payload.reasoning_effort = effort
    } else if (claude && settings?.effort === 'follow') {
      const config = source?.output_config
      if (
        config &&
        typeof config === 'object' &&
        'effort' in config &&
        typeof config.effort === 'string' &&
        ['low', 'medium', 'high', 'xhigh'].includes(config.effort)
      ) {
        payload.reasoning_effort = config.effort
      }
    }
    if (settings?.efforts && !efforts.some((level) => level === payload.reasoning_effort)) {
      delete payload.reasoning_effort
    }
  } else if (effort) {
    const field = claude ? 'output_config' : 'reasoning'
    const original = payload[field]
    payload[field] = { ...(original && typeof original === 'object' ? original : {}), effort }
  }
  if (fast !== undefined) {
    payload.service_tier = fast ? 'priority' : 'default'
  }
  if (settings?.maxOutput) {
    const field =
      claude || (converted && 'max_tokens' in payload)
        ? 'max_tokens'
        : converted
          ? 'max_completion_tokens'
          : 'max_output_tokens'
    const requested = payload[field]
    payload[field] =
      typeof requested === 'number' ? Math.min(requested, settings.maxOutput) : settings.maxOutput
  }
}
