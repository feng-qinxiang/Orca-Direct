export function claudeDirectEnv(profile: {
  baseUrl: string
  model: string
  subagentModel?: string
  apiKey: string
  auth?: 'api-key' | 'bearer'
}): Record<string, string> {
  const { model, apiKey } = profile
  return {
    // Keep the user's skills, permissions and history, but ignore settings-sourced provider auth.
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
    ANTHROPIC_BASE_URL: profile.baseUrl,
    ANTHROPIC_API_KEY: profile.auth === 'api-key' ? apiKey : '',
    ANTHROPIC_AUTH_TOKEN: profile.auth === 'api-key' ? '' : apiKey,
    ANTHROPIC_CUSTOM_HEADERS: '',
    ANTHROPIC_UNIX_SOCKET: '',
    ANTHROPIC_PROFILE: '',
    CLAUDE_CODE_OAUTH_TOKEN: '',
    CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '',
    CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR: '',
    CLAUDE_CODE_USE_BEDROCK: '',
    CLAUDE_CODE_USE_VERTEX: '',
    CLAUDE_CODE_USE_FOUNDRY: '',
    CLAUDE_CODE_USE_ANTHROPIC_AWS: '',
    CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD: '',
    CLAUDE_CODE_USE_GATEWAY: '',
    CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_DEFAULT_FABLE_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: profile.subagentModel ?? model
  }
}
