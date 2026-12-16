import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { dshDirectConfig } from '../dsh/dsh-direct-launch'
import { createServer } from 'node:http'
import { json } from 'node:stream/consumers'
import { expect, it } from 'vitest'
import { claudeDirectEnv } from './claude'
import { directLifetime, DirectLifetime } from './direct-lifetime'
import { openDirectProxy } from './direct-proxy'
import type { DirectProfile } from '../../shared/agent-accounts/direct-profiles'

async function station(chatCompletions: boolean) {
  const apiKey = randomUUID()
  const seen: string[] = []
  const server = createServer(async (req, res) => {
    const body = await json(req)
    const valid = chatCompletions
      ? req.headers.authorization === `Bearer ${apiKey}` && !req.headers['x-api-key']
      : req.headers['x-api-key'] === apiKey && !req.headers.authorization
    if (
      !valid ||
      req.headers.cookie ||
      !body ||
      typeof body !== 'object' ||
      !('model' in body) ||
      body.model !== 'shared'
    ) {
      res.writeHead(401).end()
      return
    }
    seen.push(req.url ?? '')
    if (!chatCompletions) {
      res.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: 'native' }] }))
      return
    }
    if ('stream' in body && body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const packet = Buffer.from(
        ': ping\r\ndata: {"choices":\r\ndata: [{"delta":{"content":"你好"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\n\n'
      )
      const cut = packet.indexOf('你') + 1
      res.write(packet.subarray(0, cut))
      res.end(packet.subarray(cut))
      return
    }
    const tool = { id: 'call', type: 'function', function: { name: 'read', arguments: '{}' } }
    res.end(
      JSON.stringify({
        choices: [{ message: { tool_calls: [tool] }, finish_reason: 'tool_calls' }]
      })
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Missing station address.')
  }
  const profile: DirectProfile = {
    id: randomUUID(),
    name: 'Local',
    baseUrl: `http://127.0.0.1:${address.port}${chatCompletions ? '/v1' : ''}`,
    auth: 'api-key',
    chatCompletions,
    agents: ['claude', 'codex'],
    models: ['shared']
  }
  return { endpoint: { ...profile, apiKey, model: 'shared' }, seen, server }
}

it('keeps DSH credentials and upstream address out of launch files and authorizes only its model', async () => {
  const { endpoint, server, seen } = await station(true)
  const lifetime = new DirectLifetime()
  try {
    const proxy = await directLifetime.run(lifetime, () => openDirectProxy('dsh', endpoint))
    const launch = await directLifetime.run(lifetime, () =>
      dshDirectConfig({ ...endpoint, ...proxy }, true, randomUUID())
    )
    const patch = await readFile(launch.path, 'utf8')
    const exposed = patch + JSON.stringify(launch)
    expect([endpoint.baseUrl, endpoint.apiKey].some((value) => exposed.includes(value))).toBe(false)
    expect(patch.includes(proxy.apiKey)).toBe(false)
    const config = JSON.parse(patch)[0].config.providers[`orca-${endpoint.id}`]
    expect(config.baseURL).toBe(proxy.baseUrl)
    expect(config.apiKeyEnv).toBe('ORCA_DSH_DIRECT_API_KEY')
    const send = (model: string) =>
      fetch(`${proxy.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${launch.env.ORCA_DSH_DIRECT_API_KEY}` },
        body: JSON.stringify({ model, stream: true, messages: [] })
      })
    expect((await send('other')).status).toBe(400)
    const text = await (await send('shared')).text()
    expect(text).toContain('你好')
    expect(text).toContain('data: [DONE]')
    expect(seen).toEqual(['/v1/chat/completions'])
    lifetime.abort()
    await expect(send('shared')).rejects.toThrow()
  } finally {
    lifetime.abort()
    server.close()
  }
})

it('isolates same-name models and credentials, streams both protocols and retires only the stopped launch', async () => {
  const main = await station(false)
  const child = await station(true)
  const first = new DirectLifetime()
  const second = new DirectLifetime()
  try {
    const claude = await directLifetime.run(first, () =>
      openDirectProxy('claude', main.endpoint, child.endpoint)
    )
    const codex = await directLifetime.run(second, () => openDirectProxy('codex', child.endpoint))
    const env = claudeDirectEnv({ ...claude, model: main.endpoint.model })
    expect(
      [main, child].some((s) => JSON.stringify([env, codex]).includes(s.endpoint.apiKey))
    ).toBe(false)
    const send = (model: string, stream = false, auth = env.ANTHROPIC_AUTH_TOKEN) =>
      fetch(`${env.ANTHROPIC_BASE_URL}/v1/messages?beta=true`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${auth}`,
          cookie: randomUUID(),
          'x-api-key': randomUUID()
        },
        body: JSON.stringify({ model, stream, messages: [{ role: 'user', content: 'hello' }] })
      })
    expect((await send('shared', false, codex.apiKey)).status).toBe(403)
    expect((await send('unknown')).status).toBe(400)
    expect(await (await send(env.ANTHROPIC_MODEL)).json()).toMatchObject({
      content: [{ text: 'native' }]
    })
    expect(await (await send(env.CLAUDE_CODE_SUBAGENT_MODEL)).json()).toMatchObject({
      content: [{ type: 'tool_use', name: 'read', input: {} }]
    })
    const stream = await (await send(env.CLAUDE_CODE_SUBAGENT_MODEL, true)).text()
    expect(stream).toContain('你好')
    expect(stream).toContain('event: message_stop')
    first.abort()
    await expect(send('shared')).rejects.toThrow()
    const response = await fetch(`${codex.baseUrl}/responses`, {
      method: 'POST',
      headers: { authorization: `Bearer ${codex.apiKey}` },
      body: JSON.stringify({ model: 'shared', stream: true, input: 'hello' })
    })
    const text = await response.text()
    expect(text).toContain('event: response.completed')
    expect(text).toContain('你好')
    expect(main.seen).toEqual(['/v1/messages'])
    expect(child.seen).toEqual(Array(3).fill('/v1/chat/completions'))
  } finally {
    first.abort()
    second.abort()
    main.server.close()
    child.server.close()
  }
})
