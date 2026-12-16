import {
  directEfforts,
  directModelSettings,
  directUsesChat,
  type DirectAgent,
  type DirectChatEffort,
  type DirectProfile
} from './direct-profiles'

const legacyEfforts: DirectChatEffort[] = ['low', 'medium', 'high']

export function directOptions(
  profile: Pick<DirectProfile, 'modelSettings' | 'chatCompletions'>,
  tool: DirectAgent,
  model: string
) {
  const settings = directModelSettings(profile, model)
  const converted = directUsesChat(profile, model)
  const supported = tool === 'claude' || tool === 'codex' || tool === 'dsh'
  const levels = settings?.efforts ?? (converted && tool !== 'dsh' ? legacyEfforts : [])
  const efforts = directEfforts.filter(
    (level) =>
      supported &&
      levels.includes(level) &&
      (tool === 'dsh' || (tool === 'claude' && !converted ? level !== 'none' : level !== 'max'))
  )
  const effort = efforts.find((level) => level === settings?.effort)
  const context = settings?.context ?? settings?.reported?.context
  return {
    context:
      (tool === 'codex' || tool === 'dsh') && context
        ? Math.min(context, settings?.reported?.context ?? context)
        : undefined,
    efforts,
    effort,
    fast: settings?.fast === true && (tool === 'codex' || (tool === 'claude' && converted))
  }
}

export function directEffort(
  main: DirectProfile | null | undefined,
  agent: DirectAgent,
  model?: string,
  override?: DirectChatEffort
) {
  const options = main && model ? directOptions(main, agent, model) : undefined
  const converted =
    main && model && (agent === 'claude' || agent === 'codex') && directUsesChat(main, model)
  const follow = converted && directModelSettings(main, model)?.effort === 'follow'
  const effort = override ?? options?.effort ?? (follow ? ('follow' as const) : undefined)
  return {
    effort,
    canSetEffort: Boolean(options?.efforts.length),
    hideEffort: Boolean(
      (main && agent === 'dsh') || (effort ? effort !== 'follow' : converted && agent === 'claude')
    )
  }
}
