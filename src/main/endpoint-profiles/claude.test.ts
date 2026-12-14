import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { agentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { claudeProviderHandle } from '../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { claudeStructuredSpawnOptions } from '../claude/structured/launch/claude-structured-spawn-options'
import { agentSessionRecordFixture } from '../native-chat/testing/agent-session-record-test-fixture'
import { createClaudeStructuredLaunchResolver } from '../runtime/agent-session/launch/structured-agent-launch-composition.test-support'
import { claudeDirectEnv } from './claude'
import { getSessionDirectLaunch } from './direct-session-bindings'

vi.mock('./direct-session-bindings', () => ({ getSessionDirectLaunch: vi.fn() }))

it('keeps the selected Claude credential in the child env and scopes saved choices to that endpoint', async () => {
  const profile = {
    id: randomUUID(),
    name: 'Gateway',
    agents: ['claude' as const],
    baseUrl: 'https://gateway.example.test',
    auth: 'bearer' as const,
    model: 'gateway-main',
    models: ['gateway-main', 'gateway-other']
  }
  const apiKey = randomUUID()
  const sessionId = randomUUID()
  vi.mocked(getSessionDirectLaunch).mockImplementation(async (tool, id, resume) => {
    if (tool !== 'claude' || id !== sessionId) {
      return undefined
    }
    return { ...profile, model: resume ? 'gateway-other' : profile.model, apiKey }
  })
  const path = join(tmpdir(), randomUUID())
  const home = agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, path)
  const record = agentSessionRecordFixture({ sessionId, accountHome: home })
  const resolveLaunch = createClaudeStructuredLaunchResolver({
    store: { getRecord: () => record, pinLaunchDirectory: async () => record },
    resolveWorkspacePath: async () => path,
    resolveInheritedEnv: async () => ({
      ANTHROPIC_API_KEY: randomUUID(),
      CLAUDE_CODE_OAUTH_TOKEN: randomUUID(),
      ANTHROPIC_CUSTOM_HEADERS: randomUUID(),
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_BASE_URL: 'https://previous.example.test'
    }),
    resolveLaunchArgs: () => ['--model', 'old-agent-default'],
    resolveCommand: () => ({ command: process.execPath, prefixArgs: ['--model=old-default'] }),
    hasTranscript: async () => true,
    resolveAuthPolicy: () => ({ account: 'system' })
  })
  const identity = {
    sessionId: record.sessionId,
    workspaceId: record.location.workspaceId,
    hostId: record.location.executionHostId,
    agent: 'claude' as const,
    providerHandle: null
  }
  const { env, ...launch } = await resolveLaunch({ identity })
  expect(launch.prefixArgs).toEqual([])
  expect(env?.ANTHROPIC_AUTH_TOKEN === apiKey).toBe(true)
  expect(env?.ANTHROPIC_BASE_URL).toBe(profile.baseUrl)
  expect(env?.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST).toBe('1')
  expect(env?.ANTHROPIC_API_KEY).toBe('')
  expect(env?.ANTHROPIC_CUSTOM_HEADERS).toBe('')
  expect(env?.CLAUDE_CODE_OAUTH_TOKEN).toBe('')
  expect(env?.CLAUDE_CODE_USE_VERTEX).toBe('')
  const keyed = claudeDirectEnv({ ...profile, apiKey, auth: 'api-key' })
  expect(keyed.ANTHROPIC_API_KEY === apiKey).toBe(true)
  expect(keyed.ANTHROPIC_AUTH_TOKEN).toBe('')
  const spawn = (model: string) =>
    claudeStructuredSpawnOptions({
      launch,
      saved: { model },
      effortFlag: 'unknown',
      flagSettingsControl: 'unknown'
    })
  const stale = spawn('old-chat-default')
  expect(stale.sdkOptions.model).toBe('gateway-main')
  expect(stale.sdkOptions.extraArgs?.model).toBeUndefined()
  expect(spawn('gateway-other').sdkOptions.model).toBe('gateway-main')
  expect(launch.directModel).toBe('gateway-main')
  expect(JSON.stringify([launch, stale]).includes(apiKey)).toBe(false)
  vi.mocked(getSessionDirectLaunch).mockRejectedValueOnce(new Error('Keychain unavailable'))
  await expect(resolveLaunch({ identity })).rejects.toThrow('Keychain unavailable')

  const providerHandle = claudeProviderHandle(randomUUID(), null)
  record.providerHandleChain = [
    {
      linkId: randomUUID(),
      handle: providerHandle,
      origin: 'created',
      mintedAtFence: 1,
      observedAt: 1
    }
  ]
  const resumed = await resolveLaunch({ identity: { ...identity, providerHandle } })
  expect(resumed.options.resume).toBe(providerHandle.nativeId)
  expect(resumed.directModel).toBe('gateway-other')
  expect(resumed.env?.ANTHROPIC_BASE_URL).toBe(profile.baseUrl)

  vi.mocked(getSessionDirectLaunch).mockResolvedValueOnce(undefined)
  const legacyResume = await resolveLaunch({ identity: { ...identity, providerHandle } })
  expect(legacyResume.directModel).toBeUndefined()
  expect(legacyResume.env?.ANTHROPIC_BASE_URL).toBe('https://previous.example.test')
})
