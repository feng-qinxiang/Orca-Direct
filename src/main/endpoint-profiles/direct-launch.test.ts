import { hostTestOperationId } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { json } from 'node:stream/consumers'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { credential } from './keychain'
import {
  listDirectProfiles,
  discoverDirectModels,
  saveDirectProfile,
  selectDirectModel,
  selectDirectTask,
  getDirectLaunch,
  removeDirectProfile
} from './direct-launch'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import { directModelsMethod } from '../runtime/rpc/methods/structured-sessions/catalog/structured-agent-session-direct-models'
import { partialRuntimeStore } from '../runtime/construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { directChat } from './direct-chat'
import { getSessionDirectLaunch, saveChatSelection } from './direct-session-bindings'
import { directLifetime, DirectLifetime } from './direct-lifetime'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { planDirectTerminal } from './agent-launch'
import { withCodexDirectProvider } from './codex'

let root: string
vi.mock('../../shared/app-lifecycle/app-environment', () => ({
  hasAppEnvironment: () => true,
  getAppEnvironment: () => ({
    getPath: () => root,
    isPackaged: () => false,
    getVersion: () => '1.4.309'
  })
}))
vi.mock('./keychain', () => ({ credential: vi.fn() }))

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'keeps a staged site across restart and commits only the chosen route on handover',
  async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-direct-switch-'))
    const sessionId = randomUUID()
    const rig = await createQueuedMessageTestRig({
      sessionId,
      agent: 'claude',
      restartable: true,
      probeOwner: async () => ({ outcome: 'pid-absent' }),
      hostDeps: {
        isProviderSwitchReleased: () => true,
        resolveSwitchAccountHome: async () => ({
          variable: 'CODEX_HOME',
          path: join(root, 'codex')
        })
      }
    })
    setStructuredAgentSessionHost(rig.host)
    const apiKey = randomUUID()
    vi.mocked(credential).mockResolvedValue(apiKey)
    try {
      await rig.store.showSessionTabs([sessionId])
      const model = 'shared'
      for (const name of ['one', 'two']) {
        await saveDirectProfile({
          name,
          baseUrl: `https://${name}.invalid`,
          agents: ['codex'],
          models: [model],
          auth: 'bearer',
          apiKey,
          modelSettings: { shared: { context: 400000 } }
        })
      }
      const {
        profiles: [one, two]
      } = await listDirectProfiles()
      await selectDirectModel('codex', { id: one.id, model })
      const direct = { id: two.id, model, context: 200000 }
      const pick = { agent: 'codex', options: { model }, direct }
      const stage = (targetSelection: typeof pick | null) =>
        rig.host.mutations.setTargetSelection(QUEUED_RIG_CALLER, {
          envelope: {
            ...rig.envelope(
              { targetSelection },
              'agentSession.setTargetSelection',
              hostTestOperationId()
            ),
            expectedRuntimeFence: rig.store.getConversation(sessionId)!.currentFence
          },
          targetSelection
        })
      const first = await rig.workingSend()
      await rig.settleAccepted(first, 'first')
      expect(await stage(pick)).toMatchObject({ ok: true })
      expect(await stage(null)).toMatchObject({ ok: true })
      expect(await getSessionDirectLaunch('codex', sessionId, true)).toBeUndefined()
      expect((await listDirectProfiles()).recent?.codex).toBeUndefined()
      expect(await stage({ ...pick, direct: { ...direct, context: 500000 } })).toMatchObject({
        ok: false
      })
      expect(await stage(pick)).toMatchObject({ ok: true })
      await rig.crashRestartHostFromDisk()
      setStructuredAgentSessionHost(rig.host)
      expect(rig.store.getRecord(sessionId)?.stagedTargetSelection).toEqual(pick)
      const sent = rig.send('switch', undefined, {
        targetSelection: pick,
        fence: rig.store.getConversation(sessionId)!.currentFence
      })
      expect(await sent.result).toMatchObject({ ok: true })
      await vi.waitFor(() => expect(rig.store.getRecord(sessionId)?.provider).toBe('codex'))
      await vi.waitFor(() =>
        expect(rig.store.getRecord(sessionId)?.directSelection).toBeUndefined()
      )
      expect((await directChat(sessionId, 'codex'))?.selected).toEqual(direct)
      expect(await getSessionDirectLaunch('codex', sessionId, true)).toMatchObject({
        id: two.id,
        model,
        modelSettings: { shared: { context: 200000 } }
      })
      expect((await listDirectProfiles()).bindings.codex).toEqual({ id: one.id, model })
      expect((await listDirectProfiles()).recent?.codex).toEqual({ id: two.id, model })
    } finally {
      setStructuredAgentSessionHost(null)
      await rig.dispose()
      await rm(root, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'keeps keys out of metadata and commands, and isolates tool selections through key rotation',
  async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-direct-'))
    const items = new Map<string, string>()
    vi.mocked(credential).mockImplementation(async (profile, op, value) => {
      if (op === 'save' && value) {
        items.set(profile.id, value)
      }
      if (op === 'remove') {
        items.delete(profile.id)
      }
      return items.get(profile.id) ?? ''
    })
    const apiKey = randomUUID()
    try {
      const {
        profiles: [profile]
      } = await saveDirectProfile({
        name: 'Shared',
        baseUrl: 'https://example.invalid/v1/',
        apiKey,
        auth: 'api-key',
        agents: ['claude', 'codex', 'gemini', 'opencode', 'opencode2'],
        models: ['first', 'second']
      })
      const { id } = profile
      const restricted = {
        ...profile,
        modelSettings: { first: { agents: ['claude'], alias: 'Write', favorite: true } }
      }
      await saveDirectProfile(restricted)
      await expect(selectDirectModel('codex', { id, model: 'first' })).rejects.toThrow(
        'no longer available'
      )
      await expect(
        saveChatSelection('codex', randomUUID(), false, null, { id, model: 'first' })
      ).rejects.toThrow('Review')
      await selectDirectModel('claude', { id, model: 'first' })
      await selectDirectModel('codex', { id, model: 'second' })
      await expect(
        saveDirectProfile({ ...profile, modelSettings: { first: { agents: [] } } })
      ).rejects.toThrow('active model')
      const claude = await planDirectTerminal('claude', `claude --model old -- 'quoted prompt'`, {})
      expect(claude?.env.ANTHROPIC_API_KEY === apiKey).toBe(true)
      expect(claude?.env.ANTHROPIC_BASE_URL).toBe('https://example.invalid')
      expect(claude?.env.ANTHROPIC_MODEL).toBe('first')
      expect(claude?.command.includes(apiKey)).toBe(false)
      for (const shell of ['powershell', 'cmd'] as const) {
        const win = await planDirectTerminal(
          'claude',
          shell === 'cmd' ? 'claude.exe' : "& 'claude.exe'",
          {},
          shell
        )
        expect(win?.command).toContain('first')
        expect(win?.command.includes(apiKey)).toBe(false)
        expect(win?.command).toContain(shell === 'cmd' ? ' & set ' : '; Remove-Item Env:')
        const codex = await planDirectTerminal('codex', 'codex.cmd --model old', {}, shell)
        expect(codex?.command).toContain('second')
        expect(codex?.command).not.toContain('old')
        expect(codex?.command.includes(apiKey)).toBe(false)
      }
      expect(await planDirectTerminal('claude', 'claude --resume', {})).toBeUndefined()
      for (const tool of ['gemini', 'opencode', 'opencode2']) {
        await selectDirectModel(tool, { id, model: 'second' })
        const plan = await planDirectTerminal(tool, tool, {
          OPENCODE_CONFIG_CONTENT: JSON.stringify({ instructions: ['readme'] })
        })
        expect(plan?.command.includes(apiKey)).toBe(false)
        if (tool !== 'gemini') {
          const inline = plan?.env.OPENCODE_CONFIG_CONTENT ?? ''
          expect(inline.includes(apiKey)).toBe(false)
          expect(JSON.parse(inline)).toMatchObject({
            model: `orca-${id}/second`,
            instructions: ['readme']
          })
        } else {
          expect(plan?.env.GEMINI_MODEL).toBe('second')
        }
      }
      const changed = { ...profile, baseUrl: 'https://different.invalid' }
      await expect(saveDirectProfile(changed)).rejects.toThrow('Enter the API key')
      await expect(discoverDirectModels(changed, 'codex')).rejects.toThrow('Enter the API key')
      const chat = randomUUID()
      expect(await getSessionDirectLaunch('claude', chat, true)).toBeUndefined()
      expect((await getSessionDirectLaunch('claude', chat, false))?.model).toBe('first')
      await selectDirectModel('claude', { id, model: 'second' })
      expect((await getSessionDirectLaunch('claude', chat, true))?.model).toBe('first')
      expect(await getSessionDirectLaunch('codex', chat, true)).toBeUndefined()
      const replacement = randomUUID()
      const rotated = await saveDirectProfile({ ...profile, apiKey: replacement })
      expect((await getDirectLaunch('codex'))?.apiKey === replacement).toBe(true)
      expect(items.has(id)).toBe(false)
      expect(JSON.stringify(rotated).includes(chat)).toBe(false)
      expect((await getSessionDirectLaunch('claude', chat, true))?.apiKey === replacement).toBe(
        true
      )
      await saveDirectProfile({
        ...rotated.profiles[0],
        baseUrl: changed.baseUrl,
        apiKey: randomUUID()
      })
      await expect(getSessionDirectLaunch('claude', chat, true)).rejects.toThrow('Review')
      const metadata = await readFile(join(root, 'direct-profiles', 'profiles.json'), 'utf8')
      expect(
        [metadata, JSON.stringify(rotated)].some(
          (s) => s.includes(apiKey) || s.includes(replacement)
        )
      ).toBe(false)
      await selectDirectModel('claude', null)
      expect(await getDirectLaunch('claude')).toBeUndefined()
      expect((await getDirectLaunch('codex'))?.model).toBe('second')
      expect((await removeDirectProfile((await getDirectLaunch('codex'))?.id)).bindings).toEqual({})
      expect(items.size).toBe(0)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
)

it('uses the selected protocol and rejects redirects before a second request', async () => {
  const apiKey = randomUUID()
  const seen: string[] = []
  const server = createServer((req, res) => {
    seen.push(req.url ?? '')
    if (req.url === '/redirect/models') {
      res.writeHead(307, { Location: '/other' }).end()
      return
    }
    if (req.headers['x-api-key'] !== apiKey || req.headers.authorization) {
      res.writeHead(401).end()
      return
    }
    res.end(
      JSON.stringify({
        data: [
          {
            id: 'org/model',
            context_length: 128000,
            architecture: { input_modalities: ['text', 'image'] },
            supports_tool_calling: false
          },
          { id: apiKey },
          { id: 'org/model' }
        ]
      })
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Missing loopback port')
    }
    const baseUrl = `http://127.0.0.1:${address.port}`
    const draft = {
      name: 'Local',
      apiKey,
      agents: ['claude', 'codex'],
      auth: 'api-key',
      models: []
    }
    expect(await discoverDirectModels({ ...draft, baseUrl: `${baseUrl}/v1` }, 'claude')).toEqual([
      { model: 'org/model', reported: { context: 128000, images: true, tools: false } }
    ])
    await expect(
      discoverDirectModels({ ...draft, baseUrl: `${baseUrl}/redirect` }, 'codex')
    ).rejects.toThrow('Could not load models')
    expect(seen).toEqual(['/v1/models', '/redirect/models'])
  } finally {
    server.close()
  }
})

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'keeps a running turn and its history intact when moving the idle conversation',
  async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-chat-route-'))
    const sessionId = randomUUID()
    const rig = await createQueuedMessageTestRig({ sessionId, agent: 'claude', restartable: true })
    setStructuredAgentSessionHost(rig.host)
    const key = randomUUID()
    vi.mocked(credential).mockResolvedValue(key)
    try {
      await rig.store.showSessionTabs([sessionId])
      const {
        profiles: [p]
      } = await saveDirectProfile({
        name: 'Local',
        baseUrl: 'https://example.invalid',
        agents: ['claude'],
        models: ['writer', 'other'],
        auth: 'bearer',
        apiKey: key
      })
      const choice = { id: p.id, model: 'writer' }
      const change = { expected: null, choice }
      const turn = await rig.workingSend()
      await expect(directChat(sessionId, 'claude', change)).rejects.toThrow('busy')
      expect(rig.host.agentRunning(sessionId)).toBe(true)
      expect((await directChat(sessionId, 'claude'))?.selected).toBeNull()
      await rig.settleAccepted(turn, 'first')
      const handle = rig.store.getRecord(sessionId)?.providerHandleChain[0]?.handle.nativeId
      expect(handle).toBeTruthy()
      const dispatcher = new RpcDispatcher({
        runtime: new OrcaRuntimeService(partialRuntimeStore()),
        methods: [directModelsMethod]
      })
      const request = {
        id: randomUUID(),
        authToken: randomUUID(),
        method: 'agentSession.directModels',
        params: { sessionId, agent: 'claude', catalog: true }
      }
      const phone = {
        clientKind: 'mobile' as const,
        pairedDeviceId: randomUUID(),
        callerScope: { kind: 'mobile' as const },
        clientCapabilities: [STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY]
      }
      const fence = rig.store.getRecord(sessionId)!.lease.runtimeFence
      const read = await dispatcher.dispatch(request, phone)
      if (!read.ok) {
        throw new Error('Phone read failed')
      }
      const catalogVersion = createHash('sha256')
        .update(
          JSON.stringify([
            { id: p.id, name: 'Local', models: [{ model: 'writer' }, { model: 'other' }] }
          ])
        )
        .digest('hex')
      const recheck = { ...request, params: { ...request.params, knownCatalog: catalogVersion } }
      expect(JSON.parse(JSON.stringify(read.result))).toEqual({
        catalogVersion,
        selected: null,
        fence,
        hideEffort: false,
        profiles: [{ id: p.id, name: 'Local', models: [{ model: 'writer' }, { model: 'other' }] }]
      })
      const write = { ...request, params: { ...request.params, change: { ...change, fence } } }
      const shared = {
        kind: 'bot-share' as const,
        botId: randomUUID(),
        accountId: randomUUID(),
        workspaceTier: true as const
      }
      expect((await dispatcher.dispatch(write, { ...phone, callerScope: shared })).ok).toBe(false)
      expect(
        await dispatcher.dispatch(write, { ...phone, pairedDeviceId: undefined })
      ).toMatchObject({ ok: true, result: null })
      expect(
        await dispatcher.dispatch(
          { ...write, params: { ...request.params, change: { ...change, fence: fence + 1 } } },
          phone
        )
      ).toMatchObject({ ok: true, result: null })
      expect((await directChat(sessionId, 'claude'))?.selected).toBeNull()
      expect(await dispatcher.dispatch(write, phone)).toMatchObject({
        ok: true,
        result: { selected: choice }
      })
      expect((await directChat(sessionId, 'claude'))?.selected).toEqual(choice)
      expect(await dispatcher.dispatch(recheck, phone)).toMatchObject({
        ok: true,
        result: { selected: choice, profiles: [], catalogVersion }
      })
      await saveDirectProfile({
        ...p,
        modelSettings: { other: { alias: 'Reviewer', favorite: true } }
      })
      expect(await dispatcher.dispatch(recheck, phone)).toMatchObject({
        ok: true,
        result: {
          catalogVersion: expect.not.stringMatching(catalogVersion),
          profiles: [
            { models: [{ model: 'writer' }, { model: 'other', alias: 'Reviewer', favorite: true }] }
          ]
        }
      })
      expect(rig.host.agentRunning(sessionId)).toBe(false)
      expect(rig.store.getRecord(sessionId)?.providerHandleChain[0]?.handle.nativeId).toBe(handle)
      const {
        profiles: [, child]
      } = await saveDirectProfile({
        ...p,
        id: undefined,
        name: 'Helper',
        baseUrl: 'https://helper.invalid',
        chatCompletions: true,
        apiKey: key
      })
      const split = { ...choice, subagent: { id: child.id, model: 'writer' } }
      await expect(saveChatSelection('codex', sessionId, true, null, split)).rejects.toThrow(
        'Unsupported subagent'
      )
      await directChat(sessionId, 'claude', { expected: choice, choice: split })
      await rig.crashRestartHostFromDisk()
      setStructuredAgentSessionHost(rig.host)
      expect((await directChat(sessionId, 'claude'))?.selected).toEqual(split)
      await expect(
        directChat(sessionId, 'claude', { expected: choice, choice: null })
      ).rejects.toThrow('changed')
      const replacement = randomUUID()
      vi.mocked(credential).mockResolvedValue(replacement)
      const {
        profiles: [, rotated]
      } = await saveDirectProfile({ ...child, apiKey: replacement })
      const current = { ...choice, subagent: { id: rotated.id, model: 'writer' } }
      expect((await directChat(sessionId, 'claude'))?.selected).toEqual(current)
      const owner = new DirectLifetime()
      try {
        const launch = await directLifetime.run(owner, () =>
          getSessionDirectLaunch('claude', sessionId, true)
        )
        expect(launch?.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:/)
        expect(JSON.stringify(launch).includes(replacement)).toBe(false)
      } finally {
        owner.abort()
      }
      await saveDirectProfile({ ...rotated, models: ['other'] })
      await expect(getSessionDirectLaunch('claude', sessionId, true)).rejects.toThrow('Review')
      await saveDirectProfile({ ...rotated, baseUrl: 'https://moved.invalid', apiKey: replacement })
      await expect(getSessionDirectLaunch('claude', sessionId, true)).rejects.toThrow('Review')
      await directChat(sessionId, 'claude', { expected: current, choice })
      expect(rig.store.getRecord(sessionId)?.providerHandleChain[0]?.handle.nativeId).toBe(handle)
      expect((await getSessionDirectLaunch('claude', sessionId, true))?.model).toBe('writer')
      await expect(directChat(sessionId, 'claude', change)).rejects.toThrow('changed')
      await directChat(sessionId, 'claude', { expected: choice, choice: null })
      await selectDirectModel('claude', choice)
      expect(await getSessionDirectLaunch('claude', sessionId, false)).toBeUndefined()
    } finally {
      setStructuredAgentSessionHost(null)
      await rig.dispose()
      await rm(root, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'keeps same-provider main and child protocols, model IDs and effort independent',
  async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-model-routes-'))
    const key = randomUUID()
    vi.mocked(credential).mockResolvedValue(key)
    const received: unknown[] = []
    const server = createServer(async (req, res) => {
      const body = await json(req)
      if (body && typeof body === 'object' && 'model' in body) {
        received.push([
          req.url,
          body.model,
          'reasoning_effort' in body ? body.reasoning_effort : null
        ])
      }
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify(
          req.url === '/v1/messages'
            ? { type: 'message', content: [{ type: 'text', text: 'ok' }] }
            : { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }
        )
      )
    })
    const lifetimes: DirectLifetime[] = []
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Missing station address.')
      }
      const {
        profiles: [p]
      } = await saveDirectProfile({
        name: 'Local',
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        agents: ['claude'],
        auth: 'bearer',
        apiKey: key,
        models: ['main', 'child'],
        chatCompletions: true,
        modelSettings: {
          main: { chatCompletions: false },
          child: { effort: 'low', alias: 'Quick' }
        }
      })
      const session = randomUUID()
      const native = { id: p.id, model: 'main', subagent: { id: p.id, model: 'child' } }
      const converted = { ...native, model: 'child' }
      const override = { ...converted, effort: 'medium' as const }
      await saveChatSelection('claude', session, true, null, native)
      await expect(
        saveChatSelection('claude', session, true, native, { ...native, effort: 'high' })
      ).rejects.toThrow('Unsupported chat effort')
      async function sendPair(chatId: string) {
        const lifetime = new DirectLifetime()
        lifetimes.push(lifetime)
        const launch = await directLifetime.run(lifetime, () =>
          getSessionDirectLaunch('claude', chatId, true)
        )
        if (!launch || !('subagentModel' in launch) || !launch.subagentModel) {
          throw new Error('Missing child route.')
        }
        for (const model of [launch.model, launch.subagentModel]) {
          const response = await fetch(`${launch.baseUrl}/v1/messages`, {
            method: 'POST',
            headers: { authorization: `Bearer ${launch.apiKey}` },
            body: JSON.stringify({
              model,
              output_config: { effort: 'high' },
              messages: [{ role: 'user', content: 'hello' }]
            })
          })
          await response.text()
          expect(response.status).toBe(200)
        }
      }
      await sendPair(session)
      await saveChatSelection('claude', session, true, native, converted)
      await saveChatSelection('claude', session, true, converted, override)
      await expect(saveChatSelection('claude', session, true, converted, null)).rejects.toThrow(
        'Review'
      )
      await sendPair(session)
      const other = randomUUID()
      await saveChatSelection('claude', other, true, null, converted)
      await sendPair(other)
      await saveChatSelection('claude', session, true, override, converted)
      await sendPair(session)
      expect(received).toEqual([
        ['/v1/messages', 'main', null],
        ['/v1/chat/completions', 'child', 'low'],
        ['/v1/chat/completions', 'child', 'medium'],
        ...Array.from({ length: 5 }, () => ['/v1/chat/completions', 'child', 'low'])
      ])
    } finally {
      lifetimes.forEach((lifetime) => lifetime.abort())
      server.close()
      await rm(root, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'pins Codex request limits and tier to one chat and rejects stale or unsupported overrides',
  async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-direct-options-'))
    const key = randomUUID()
    vi.mocked(credential).mockResolvedValue(key)
    const received: unknown[] = []
    const server = createServer(async (req, res) => {
      if (req.headers.authorization !== `Bearer ${key}` || req.headers['x-api-key']) {
        res.writeHead(401).end()
        return
      }
      received.push([req.url, await json(req)])
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(
        req.url === '/v1/responses'
          ? 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n'
          : 'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
      )
    })
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Missing loopback port')
      }
      const settings = {
        efforts: ['low', 'xhigh'],
        fast: true,
        maxOutput: 512,
        context: 500000,
        reported: { context: 300000 }
      }
      const {
        profiles: [{ id }]
      } = await saveDirectProfile({
        name: 'Station',
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        agents: ['codex'],
        auth: 'api-key',
        apiKey: key,
        models: ['native', 'converted'],
        modelSettings: { native: settings, converted: { ...settings, chatCompletions: true } }
      })
      const session = randomUUID()
      const initial = { id, model: 'native', context: 200000, effort: 'xhigh' as const, fast: true }
      await saveChatSelection('codex', session, true, null, initial)
      async function send(model: string) {
        const lifetime = new DirectLifetime()
        try {
          const launch = await directLifetime.run(lifetime, () =>
            withCodexDirectProvider(
              {
                command: 'codex',
                args: ['app-server'],
                cwd: '/',
                codexHome: null,
                resumeThreadId: 'thread'
              },
              { executionHostId: 'local', wslDistro: null },
              session
            )
          )
          expect(launch.args).toContain('model_context_window=200000')
          const base = launch.args
            .find((arg) => arg.startsWith('model_providers.orca_direct='))
            ?.match(/base_url=['"](http:\/\/127\.0\.0\.1:\d+\/v1)['"]/)?.[1]
          if (!base) {
            throw new Error('Missing loopback route')
          }
          const response = await fetch(`${base}/responses`, {
            method: 'POST',
            headers: { authorization: `Bearer ${launch.env?.ORCA_CODEX_DIRECT_API_KEY}` },
            body: JSON.stringify({
              model,
              input: 'hello',
              stream: true,
              reasoning: { effort: 'low', summary: 'auto' },
              max_output_tokens: 2048
            })
          })
          expect(await response.text()).toContain('event: response.completed')
        } finally {
          lifetime.abort()
        }
      }
      await send('native')
      for (const stale of [{ fast: false }, { context: 100000 }]) {
        await expect(
          saveChatSelection('codex', session, true, { ...initial, ...stale }, null)
        ).rejects.toThrow('changed')
      }
      for (const invalid of [{ context: 400000 }, { effort: 'max' as const }]) {
        await expect(
          saveChatSelection('codex', session, true, initial, { ...initial, ...invalid })
        ).rejects.toThrow('Unsupported')
      }
      await saveChatSelection('codex', session, true, initial, {
        ...initial,
        model: 'converted',
        fast: false
      })
      await send('converted')
      expect(received).toMatchObject([
        [
          '/v1/responses',
          {
            model: 'native',
            service_tier: 'priority',
            reasoning: { effort: 'xhigh', summary: 'auto' },
            max_output_tokens: 512
          }
        ],
        [
          '/v1/chat/completions',
          {
            model: 'converted',
            service_tier: 'default',
            reasoning_effort: 'xhigh',
            max_completion_tokens: 512
          }
        ]
      ])
    } finally {
      server.close()
      await rm(root, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' || process.platform === 'win32')(
  'pins auxiliary requests to the chosen route through rotation, cancellation and address changes',
  async () => {
    const { runGenerationRequest } = await import('../text-generation/agent-generation-request')
    const { generateDirectTask, polishDirectDraft } = await import('./direct-task')
    root = await mkdtemp(join(tmpdir(), 'orca-direct-tasks-'))
    const seen: string[] = []
    let key = randomUUID()
    vi.mocked(credential).mockImplementation(async () => key)
    const server = createServer(async (req, res) => {
      await json(req)
      seen.push(req.url ?? '')
      res.end(
        JSON.stringify({
          content: [
            { type: 'thinking', text: 'internal' },
            { type: 'text', text: seen.length === 3 ? key : 'result' }
          ]
        })
      )
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Missing port')
      }
      const signal = new AbortController().signal
      const run = (
        operation: 'commit-message' | 'conversation-name',
        shouldExecute?: () => boolean
      ) =>
        runGenerationRequest({
          operation,
          target: { kind: 'local', cwd: root },
          prompt: 'synthetic',
          params: { agentId: 'claude', model: 'default' },
          shouldExecute,
          spawnAgent: () => {
            throw new Error('Unexpected fallback')
          }
        })
      const {
        profiles: [p]
      } = await saveDirectProfile({
        baseUrl: `http://127.0.0.1:${address.port}`,
        apiKey: key,
        name: 'Test',
        auth: 'api-key',
        agents: ['claude'],
        models: ['writer']
      })
      const choice = { id: p.id, model: 'writer', agent: 'claude' }
      expect(await generateDirectTask('conversation-name', 'test', signal)).toBeNull()
      await selectDirectTask('conversation-name', choice)
      await selectDirectTask('polish', choice)
      await selectDirectTask('commit-message', choice)
      expect(await run('conversation-name')).toMatchObject({ success: true, rawOutput: 'result' })
      expect(await run('commit-message', () => false)).toMatchObject({ canceled: true })
      key = randomUUID()
      const {
        profiles: [rotated]
      } = await saveDirectProfile({ ...p, apiKey: key })
      expect(await run('commit-message')).toMatchObject({ success: true, rawOutput: 'result' })
      expect(await polishDirectDraft({ text: 'draft', expected: choice }, signal)).toBeNull()
      expect(
        await polishDirectDraft({ text: 'draft', expected: { ...choice, id: rotated.id } }, signal)
      ).toBeNull()
      await saveDirectProfile({ ...rotated, baseUrl: `${rotated.baseUrl}/other`, apiKey: key })
      expect(await run('conversation-name')).toMatchObject({ success: false })
      expect(seen).toEqual(['/v1/messages', '/v1/messages', '/v1/messages'])
    } finally {
      server.closeAllConnections()
      server.close()
      await rm(root, { recursive: true, force: true })
    }
  }
)
