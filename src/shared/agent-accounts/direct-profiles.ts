export const directAgents = {
  claude: { label: 'Claude Code', protocol: 'Anthropic Messages' },
  codex: { label: 'Codex', protocol: 'OpenAI Responses' },
  gemini: { label: 'Gemini CLI', protocol: 'Gemini' },
  opencode: { label: 'OpenCode', protocol: 'OpenAI Chat Completions' },
  opencode2: { label: 'OpenCode 2', protocol: 'OpenAI Chat Completions' }
} as const
export const directAgentIds = ['claude', 'codex', 'gemini', 'opencode', 'opencode2'] as const
export type DirectAgent = (typeof directAgentIds)[number]
export type DirectProfile = {
  id: string
  name: string
  baseUrl: string
  auth: 'api-key' | 'bearer'
  chatCompletions?: boolean
  agents: DirectAgent[]
  models: string[]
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
export type DirectProfilesApi = {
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
