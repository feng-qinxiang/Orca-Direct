export const directAgents = {
  claude: { label: 'Claude Code', protocol: 'Anthropic Messages' },
  codex: { label: 'Codex', protocol: 'OpenAI Responses' },
  gemini: { label: 'Gemini CLI', protocol: 'Gemini' },
  opencode: { label: 'OpenCode', protocol: 'OpenAI Chat Completions' },
  opencode2: { label: 'OpenCode 2', protocol: 'OpenAI Chat Completions' }
} as const
export const directAgentIds = ['claude', 'codex', 'gemini', 'opencode', 'opencode2'] as const
export type DirectAgent = (typeof directAgentIds)[number]
export type DirectModelSettings = {
  alias?: string
  favorite?: boolean
  agents?: DirectAgent[]
  chatCompletions?: boolean
  effort?: 'follow' | 'low' | 'medium' | 'high'
}
export type DirectProfile = {
  id: string
  name: string
  baseUrl: string
  auth: 'api-key' | 'bearer'
  chatCompletions?: boolean
  agents: DirectAgent[]
  models: string[]
  modelSettings?: Record<string, DirectModelSettings>
}

export function directModelSettings(
  profile: Pick<DirectProfile, 'modelSettings'>,
  id: string
): DirectModelSettings | undefined {
  const settings = profile.modelSettings
  return settings && Object.hasOwn(settings, id) ? settings[id] : undefined
}

export function directModelAllowed(profile: DirectProfile, tool: DirectAgent, id: string): boolean {
  return (
    profile.agents.includes(tool) &&
    (directModelSettings(profile, id)?.agents?.includes(tool) ?? true)
  )
}

export function directModelsForTool(profile: DirectProfile, tool: DirectAgent): string[] {
  if (!profile.agents.includes(tool)) {
    return []
  }
  if (!profile.modelSettings) {
    return profile.models
  }
  return profile.models.filter((id) => directModelAllowed(profile, tool, id))
}

export function directModelLabel(profile: DirectProfile, id: string): string {
  return directModelSettings(profile, id)?.alias || id
}

export function directUsesChat(
  profile: Pick<DirectProfile, 'chatCompletions' | 'modelSettings'>,
  id: string
): boolean {
  return directModelSettings(profile, id)?.chatCompletions ?? profile.chatCompletions ?? false
}

export type DirectSelection = { id: string; model: string }
export type DirectChatSelection = DirectSelection & { subagent?: DirectSelection }
export type DirectState = {
  profiles: DirectProfile[]
  bindings: Partial<Record<DirectAgent, DirectSelection>>
}
export type DirectDraft = Omit<DirectProfile, 'id'> & { id?: string; apiKey?: string }
export type DirectChat = {
  profiles: DirectProfile[]
  selected: DirectChatSelection | null
}
export type DirectChatChange = {
  expected: DirectChatSelection | null
  choice: DirectChatSelection | null
}
export type DirectPhoneChat = {
  catalogVersion?: string
  selected: DirectChatSelection | null
  fence: number
  profiles: {
    id: string
    name: string
    models: { model: string; alias?: string; favorite?: boolean }[]
  }[]
  hideEffort: boolean
  fixedEffort?: DirectModelSettings['effort']
}

export function directChatPick(
  current: DirectChatSelection | null,
  picked: DirectSelection | null,
  child: boolean
) {
  const choice =
    child && current
      ? { ...current, subagent: picked ?? undefined }
      : picked && {
          id: picked.id,
          model: picked.model,
          subagent: current?.id === picked.id ? current.subagent : undefined
        }
  const destination = child ? (choice?.subagent ?? choice) : choice
  const previous = child ? (current?.subagent ?? current) : current
  return { choice, destination, crossProvider: destination?.id !== previous?.id }
}

export function directEffort(
  main: DirectProfile | null | undefined,
  agent: DirectAgent,
  model?: string
) {
  const converted =
    main && model && (agent === 'claude' || agent === 'codex') && directUsesChat(main, model)
  const effort = converted ? directModelSettings(main, model)?.effort : undefined
  return {
    effort,
    hideEffort: Boolean(converted && (effort ? effort !== 'follow' : agent === 'claude'))
  }
}

export type DirectProfilesApi = {
  onChatChanged?: (callback: (sessionId: string) => void) => () => void
  chat: (
    sessionId: string,
    agent: DirectAgent,
    change?: DirectChatChange
  ) => Promise<DirectChat | null>
  list: () => Promise<DirectState>
  save: (draft: DirectDraft) => Promise<DirectState>
  remove: (id: string) => Promise<DirectState>
  select: (agent: DirectAgent, selection: DirectSelection | null) => Promise<DirectState>
  models: (draft: DirectDraft, agent: DirectAgent) => Promise<string[]>
}
