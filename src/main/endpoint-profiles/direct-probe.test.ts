import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { json } from 'node:stream/consumers'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { probeDirectModel } from './direct-probe'

it('probes only the selected protocol and never returns provider content or follows redirects', async () => {
  const apiKey = randomUUID()
  const seen: unknown[] = []
  const controller = new AbortController()
  const server = createServer(async (req, res) => {
    const body = z
      .object({ model: z.string().optional(), reasoning_effort: z.string().optional() })
      .parse(await json(req))
    const auth =
      req.headers['x-api-key'] === apiKey
        ? 'messages'
        : req.headers['x-goog-api-key'] === apiKey
          ? 'gemini'
          : req.headers.authorization === `Bearer ${apiKey}`
            ? 'bearer'
            : 'none'
    seen.push([req.url, auth, body.model, body.reasoning_effort])
    if (body.model === 'redirect') {
      res.writeHead(307, { location: '/other' }).end()
    } else if (body.model === 'limited') {
      res.writeHead(429).end(apiKey)
    } else if (body.model === 'invalid') {
      res.end(JSON.stringify({ error: apiKey }))
    } else if (body.model === 'slow') {
      controller.abort()
    } else if (req.url === '/v1/messages') {
      res.end(JSON.stringify({ content: [{ type: 'text', text: apiKey }] }))
    } else if (req.url === '/v1/responses') {
      res.end(
        JSON.stringify({
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }]
        })
      )
    } else if (req.url === '/v1/chat/completions') {
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
    } else {
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('No loopback address')
    }
    const draft = {
      name: 'Local',
      baseUrl: `http://127.0.0.1:${address.port}`,
      apiKey,
      auth: 'api-key',
      agents: ['claude', 'codex', 'gemini', 'opencode', 'opencode2'],
      models: ['a', 'b', 'redirect', 'limited', 'invalid', 'slow'],
      modelSettings: { b: { chatCompletions: true, effort: 'low', agents: ['claude'] } }
    }
    const test = (agent: string, model = 'a') =>
      probeDirectModel(draft, agent, model, controller.signal)
    for (const tool of draft.agents) {
      expect(await test(tool)).toEqual({ status: 'ok', ms: expect.any(Number) })
    }
    expect((await test('claude', 'b')).status).toBe('ok')
    await expect(test('codex', 'b')).rejects.toThrow('available model')
    expect(seen).toEqual([
      ['/v1/messages', 'messages', 'a', undefined],
      ['/v1/responses', 'bearer', 'a', undefined],
      ['/v1beta/models/a:generateContent', 'gemini', undefined, undefined],
      ['/v1/chat/completions', 'bearer', 'a', undefined],
      ['/v1/chat/completions', 'bearer', 'a', undefined],
      ['/v1/chat/completions', 'bearer', 'b', 'low']
    ])
    expect((await test('claude', 'redirect')).status).toBe('network')
    expect(await test('claude', 'limited')).toEqual({
      status: 'http',
      code: 429,
      ms: expect.any(Number)
    })
    expect(await test('claude', 'invalid')).toEqual({ status: 'invalid', ms: expect.any(Number) })
    expect((await test('claude', 'slow')).status).toBe('cancelled')
    expect(seen).toHaveLength(10)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
