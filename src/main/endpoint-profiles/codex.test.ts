import { randomUUID } from 'node:crypto'
import { parse } from 'smol-toml'
import { expect, it, vi } from 'vitest'
import { tokenizeStartupCommand } from '../../shared/agent-launch/startup/tui-agent-startup-shell'
import { unwrapAgentCommandSlice } from '../../shared/agent-launch/startup/agent-command-setup-prefix'
import { BOT_TOOLS_TOKEN_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { codexSessionCapabilities } from '../codex/structured/catalog/codex-structured-catalog-entry'
import { codexConnectionOpener } from '../codex/structured/acquisition/codex-structured-connection-opener'
import { spawnCodexAppServerConnection } from '../codex/app-server/codex-app-server-connection'
import { openCodexThread } from '../codex/structured/threads/codex-structured-thread-open'
import { createCodexDispatchEchoes } from '../codex/structured/turns/codex-structured-dispatch-echo'
import { createCodexTurnOpenWaits } from '../codex/structured/turns/codex-structured-turn-open-wait'
import { startCodexTurn } from '../codex/structured/turns/codex-structured-turn-start'
import { planCodexDirectLaunch, withCodexDirectProvider } from './codex'
import { getDirectLaunch } from './direct-launch'
import { getSessionDirectLaunch } from './direct-session-bindings'

vi.mock('./direct-launch', () => ({ getDirectLaunch: vi.fn() }))
vi.mock('./direct-session-bindings', () => ({ getSessionDirectLaunch: vi.fn() }))

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'keeps the key out of both commands and RPCs, overriding stale provider and model choices',
  async () => {
    const model = `org/it's-$(name)"suffix`
    const baseUrl = 'https://example.invalid/v1'
    const apiKey = randomUUID()
    const profile = {
      id: randomUUID(),
      name: 'Test',
      agents: ['codex' as const],
      baseUrl,
      model,
      models: [model, 'old', 'switched'],
      auth: 'bearer' as const
    }
    const sessionId = randomUUID()
    vi.mocked(getSessionDirectLaunch).mockImplementation(async (tool, id, resume) => {
      if (tool !== 'codex' || id !== sessionId) {
        return undefined
      }
      return { ...profile, model: resume ? 'switched' : model, apiKey }
    })
    vi.mocked(getDirectLaunch).mockRejectedValue(new Error('Unexpected credential lookup'))
    const local = { executionHostId: 'local', wslDistro: null }
    const saved = {
      command: 'codex',
      args: ['--model=old', '-cmodel="other"', 'app-server'],
      cwd: '/',
      codexHome: null,
      resumeThreadId: 'thread',
      model: 'old'
    }
    expect(await planCodexDirectLaunch('codex resume --last')).toBeUndefined()
    const legacySessionId = randomUUID()
    const bot = { ...saved, commandEnv: { [BOT_TOOLS_TOKEN_ENV]: randomUUID() } }
    expect(await withCodexDirectProvider(bot, local, sessionId)).toBe(bot)
    expect(await withCodexDirectProvider(saved, { ...local, wslDistro: 'Ubuntu' }, sessionId)).toBe(
      saved
    )
    const readOnly = { ...saved, readOnly: 'look-around' as const }
    expect(await withCodexDirectProvider(readOnly, local, sessionId)).toBe(readOnly)
    const legacyResume = await withCodexDirectProvider(saved, local, legacySessionId)
    expect(legacyResume).toBe(saved)
    expect(getSessionDirectLaunch).toHaveBeenCalledWith('codex', legacySessionId, true)
    vi.mocked(getDirectLaunch).mockResolvedValue({ ...profile, apiKey })
    const command = `codex -m old -c 'model_provider="other"' -- '--model keep'`
    const pty = await planCodexDirectLaunch(command)
    if (!pty) {
      throw new Error('Missing Codex terminal launch')
    }
    const { end } = unwrapAgentCommandSlice(pty.command, 'posix')
    const parsed = tokenizeStartupCommand(pty.command.slice(0, end), 'posix')
    if (!parsed.ok) {
      throw new Error(parsed.error)
    }
    const resumedDirect = await withCodexDirectProvider(saved, local, sessionId)
    const chat = await withCodexDirectProvider({ ...saved, resumeThreadId: null }, local, sessionId)
    expect(resumedDirect.directProvider).toMatchObject({
      model: 'switched',
      modelProvider: 'orca_direct'
    })
    expect(
      pty.env.ORCA_CODEX_DIRECT_API_KEY === apiKey && chat.env?.ORCA_CODEX_DIRECT_API_KEY === apiKey
    ).toBe(true)
    expect(pty.command.includes(apiKey) || chat.args.join(' ').includes(apiKey)).toBe(false)
    const args = chat.args.slice(0, -1)
    expect(parsed.tokens).toEqual(['codex', ...args, '--', '--model keep'])
    expect(parse(args.filter((arg) => arg !== '-c').join('\n'))).toEqual({
      model,
      model_provider: 'orca_direct',
      model_providers: {
        orca_direct: {
          name: 'Orca',
          base_url: baseUrl,
          wire_api: 'responses',
          env_key: 'ORCA_CODEX_DIRECT_API_KEY',
          requires_openai_auth: false
        }
      }
    })
    const requests: { method: string; params?: Record<string, unknown> }[] = []
    const connection = {
      request: async (method: string, params?: Record<string, unknown>) => {
        requests.push({ method, params })
        return { thread: { id: 'thread' }, turn: { id: 'turn' } }
      }
    }
    await openCodexThread(connection, chat, null)
    await openCodexThread(connection, resumedDirect, null)
    await openCodexThread(connection, legacyResume, null)
    expect(codexConnectionOpener({ sharedServers: () => true }, sessionId, resumedDirect)).toBe(
      spawnCodexAppServerConnection
    )
    const directModel = resumedDirect.directProvider?.model
    expect(codexSessionCapabilities({ directModel, options: new Map() }).models).toMatchObject([
      { id: 'switched', isDefault: true }
    ])
    await startCodexTurn(
      {
        connection,
        threadId: 'thread',
        options: new Map(),
        directModel,
        dispatchEchoes: createCodexDispatchEchoes(),
        turnOpenWaits: createCodexTurnOpenWaits()
      },
      {
        clientMessageId: 'send',
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] },
        turnOptions: { model: 'old' }
      }
    )
    expect(JSON.stringify(requests).includes(apiKey)).toBe(false)
    expect(requests).toMatchObject([
      { method: 'thread/start', params: { model, modelProvider: 'orca_direct' } },
      {
        method: 'thread/resume',
        params: { threadId: 'thread', model: 'switched', modelProvider: 'orca_direct' }
      },
      { method: 'thread/resume', params: { threadId: 'thread' } },
      {
        method: 'turn/start',
        params: { model: 'switched', collaborationMode: { settings: { model: 'switched' } } }
      }
    ])
    expect(requests[2].params).toEqual({ threadId: 'thread', cwd: '/', excludeTurns: true })
  }
)
