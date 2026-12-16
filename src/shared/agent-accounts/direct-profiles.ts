export const directAgents = {
  claude: { label: 'Claude Code', protocol: 'Anthropic Messages' },
  codex: { label: 'Codex', protocol: 'OpenAI Responses' },
  gemini: { label: 'Gemini CLI', protocol: 'Gemini' },
  opencode: { label: 'OpenCode', protocol: 'OpenAI Chat Completions' },
  opencode2: { label: 'OpenCode 2', protocol: 'OpenAI Chat Completions' },
  dsh: { label: 'DeepSeek Harness', protocol: 'OpenAI Chat Completions' }
} as const
export const directAgentIds = ['claude', 'codex', 'gemini', 'opencode', 'opencode2', 'dsh'] as const
export type DirectAgent = (typeof directAgentIds)[number]
export type DirectCapabilities = {
  context?: number
  images?: boolean
  tools?: boolean
}
export type DirectModelInfo = { model: string; reported?: DirectCapabilities }
export type DirectProbe = {
  status: 'ok' | 'timeout' | 'network' | 'invalid' | 'cancelled' | 'http'
  ms: number
  code?: number
}
export type DirectModelSettings = DirectCapabilities & {
  reported?: DirectCapabilities
  alias?: string
  favorite?: boolean
  agents?: DirectAgent[]
  chatCompletions?: boolean
  icon?: string
  maxOutput?: number
  pricing?: { input?: number; output?: number; cache?: number }
  fast?: boolean
  efforts?: DirectChatEffort[]
  effort?: 'follow' | DirectChatEffort
}
export type DirectProfile = {
  id: string
  name: string
  disabled?: boolean
  icon?: string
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

export function directCapabilities(settings?: DirectModelSettings): DirectCapabilities {
  return {
    context: settings?.context ?? settings?.reported?.context,
    images: settings?.images ?? settings?.reported?.images,
    tools: settings?.tools ?? settings?.reported?.tools
  }
}

export function directCapabilityLabel(
  info: DirectCapabilities,
  images: string,
  tools: string
): string {
  return [
    info.context && (info.context % 1000 === 0 ? `${info.context / 1000}k` : String(info.context)),
    info.images && images,
    info.tools && tools
  ]
    .filter(Boolean)
    .join(' · ')
}

export function directProtocol(
  profile: Pick<DirectProfile, 'chatCompletions' | 'modelSettings'>,
  tool: DirectAgent,
  id: string
): DirectAgent {
  return (tool === 'claude' || tool === 'codex') && directUsesChat(profile, id) ? 'opencode' : tool
}

export function directModelAllowed(
  profile: Pick<DirectProfile, 'agents' | 'modelSettings' | 'disabled'>,
  tool: DirectAgent,
  id: string
): boolean {
  return (
    !profile.disabled &&
    profile.agents.includes(tool) &&
    (directModelSettings(profile, id)?.agents?.includes(tool) ?? true)
  )
}

export function directModelsForTool(profile: DirectProfile, tool: DirectAgent): string[] {
  if (profile.disabled || !profile.agents.includes(tool)) {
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
export const directEfforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type DirectChatEffort = (typeof directEfforts)[number]

const effortLabels: Record<DirectChatEffort, string> = {
  none: 'Disable',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max'
}

export function directEffortLabel(value: string): string {
  const key = directEfforts.find((level) => level === value.toLowerCase())
  return key ? effortLabels[key] : value
}
export type DirectChatSelection = DirectSelection & {
  subagent?: DirectSelection
  effort?: DirectChatEffort
  context?: number
  fast?: boolean
}
export const directTasks = ['conversation-name', 'commit-message', 'polish'] as const
export type DirectTask = (typeof directTasks)[number]
export type DirectTaskModel = DirectSelection & { agent: DirectAgent }
export type DirectState = {
  recent?: Partial<Record<DirectAgent, DirectSelection | null>>
  tasks?: Partial<Record<DirectTask, DirectTaskModel>>
  profiles: DirectProfile[]
  bindings: Partial<Record<DirectAgent, DirectSelection>>
}
export type DirectDraft = Omit<DirectProfile, 'id'> & { id?: string; apiKey?: string }
export type DirectChat = {
  polish?: DirectTaskModel & { provider: string }
  profiles: DirectProfile[]
  availableProfiles?: DirectProfile[]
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
    models: (DirectCapabilities & {
      model: string
      alias?: string
      favorite?: boolean
      efforts?: DirectChatEffort[]
      canSetFast?: boolean
      canSetContext?: boolean
    })[]
  }[]
  hideEffort: boolean
  canSetEffort?: boolean
  fixedEffort?: DirectModelSettings['effort']
}

export function directChatPick(
  current: DirectChatSelection | null,
  picked: DirectSelection | null,
  child: boolean
) {
  const choice: DirectChatSelection | null =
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

export type DirectProfilesApi = {
  onChanged?: (callback: () => void) => () => void
  onChatChanged?: (callback: (sessionId: string) => void) => () => void
  chat: (
    sessionId: string,
    agent: DirectAgent,
    change?: DirectChatChange
  ) => Promise<DirectChat | null>
  list: () => Promise<DirectState>
  save: (draft: DirectDraft, expected?: DirectProfile) => Promise<DirectState>
  setEnabled: (id: string, enabled: boolean) => Promise<DirectState>
  reorder: (ids: string[]) => Promise<DirectState>
  favorite: (id: string, model: string, value: boolean) => Promise<DirectState>
  remove: (id: string) => Promise<DirectState>
  select: (agent: DirectAgent, selection: DirectSelection | null) => Promise<DirectState>
  selectTask: (task: DirectTask, choice: DirectTaskModel | null) => Promise<DirectState>
  polish: (request: { text: string; expected: DirectTaskModel } | null) => Promise<string | null>
  models: (draft: DirectDraft, agent: DirectAgent) => Promise<DirectModelInfo[]>
  probe: (draft: DirectDraft | null, agent?: DirectAgent, model?: string) => Promise<DirectProbe>
}
