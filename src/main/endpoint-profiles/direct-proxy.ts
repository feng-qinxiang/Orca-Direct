import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import {
  directModelSettings,
  type DirectProfile
} from '../../shared/agent-accounts/direct-profiles'
import { API_RESPONSE_MAX_BYTES } from '../../shared/network/fetch-response-body'
import { anthropicReply, anthropicRequest } from './anthropic-bridge'
import { responsesReply, responsesRequest } from './responses-bridge'
import { directLifetime } from './direct-lifetime'
import { directChunks, jsonObject } from './direct-stream'

type Endpoint = DirectProfile & { model: string; apiKey: string }

async function readBody(req: IncomingMessage) {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > API_RESPONSE_MAX_BYTES) {
      throw new Error('Request too large.')
    }
    chunks.push(chunk)
  }
  return jsonObject(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
}

async function* directMessages(response: Response, stream: boolean, key: string) {
  for await (const event of directChunks(response, stream, key)) {
    if (!stream && event.type === 'message') {
      yield JSON.stringify(event)
      return
    }
    if (!stream || typeof event.type !== 'string' || !/^[a-z_]+$/.test(event.type)) {
      throw new Error('Unexpected Messages response.')
    }
    yield `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
    if (event.type === 'message_stop') {
      return
    }
  }
  throw new Error('Incomplete Messages response.')
}

function fail(res: ServerResponse, status: number) {
  if (res.headersSent) {
    res.destroy()
    return
  }
  const message =
    status === 400
      ? 'Unsupported model or request for this protocol.'
      : 'Local model proxy request failed.'
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close' })
  res.end(
    JSON.stringify({
      type: 'error',
      error: { type: status === 400 ? 'invalid_request_error' : 'api_error', message }
    })
  )
}

export async function openDirectProxy(tool: 'claude' | 'codex', main: Endpoint, child?: Endpoint) {
  const lifetime = directLifetime.getStore()
  if (!lifetime || lifetime.listening || lifetime.signal.aborted) {
    throw new Error('Missing live model proxy owner.')
  }
  const claude = tool === 'claude'
  const path = claude ? '/v1/messages' : '/v1/responses'
  const request = claude ? anthropicRequest : responsesRequest
  const reply = claude ? anthropicReply : responsesReply
  const apiKey = randomUUID()
  const subagentModel = child ? `orca-subagent-${randomUUID()}` : undefined
  let host = ''
  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (
      req.headers.host !== host ||
      req.headers.origin ||
      req.headers.authorization !== `Bearer ${apiKey}`
    ) {
      return fail(res, 403)
    }
    if (
      req.method !== 'POST' ||
      (req.url !== path && !(claude && req.url === `${path}?beta=true`))
    ) {
      return fail(res, 404)
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, lifetimeSignal, AbortSignal.timeout(600000)])
    res.once('close', () => controller.abort())
    let status = 400
    try {
      const body = await readBody(req)
      const model = body.model
      const route = model === main.model ? main : model === subagentModel ? child : undefined
      if (
        !route ||
        typeof model !== 'string' ||
        (body.stream !== undefined && typeof body.stream !== 'boolean')
      ) {
        return fail(res, 400)
      }
      const stream = body.stream === true
      const convert = route.chatCompletions
      const payload: Record<string, unknown> = convert
        ? request(body, route.model)
        : { ...body, model: route.model }
      const effort = convert && directModelSettings(route, route.model)?.effort
      if (effort === 'follow' && claude) {
        const config = body.output_config
        if (
          config &&
          typeof config === 'object' &&
          'effort' in config &&
          (config.effort === 'low' ||
            config.effort === 'medium' ||
            config.effort === 'high' ||
            config.effort === 'xhigh')
        ) {
          payload.reasoning_effort = config.effort
        }
      } else if (effort && effort !== 'follow') {
        payload.reasoning_effort = effort
      }
      const headers = new Headers({
        'content-type': 'application/json',
        accept: stream ? 'text/event-stream' : 'application/json'
      })
      if (!convert) {
        headers.set('anthropic-version', '2023-06-01')
      }
      if (!convert && route.auth === 'api-key') {
        headers.set('x-api-key', route.apiKey)
      } else {
        headers.set('authorization', `Bearer ${route.apiKey}`)
      }
      status = 502
      const response = await fetch(
        route.baseUrl + (convert ? '/chat/completions' : '/v1/messages'),
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          redirect: 'error',
          signal
        }
      )
      if (!response.ok) {
        await response.body?.cancel()
        return fail(res, response.status >= 400 ? response.status : 502)
      }
      const output = convert
        ? reply(directChunks(response, stream, route.apiKey), model, stream)
        : directMessages(response, stream, route.apiKey)
      res.setHeader('content-type', stream ? 'text/event-stream' : 'application/json')
      res.setHeader('cache-control', 'no-store')
      for await (const part of output) {
        signal.throwIfAborted()
        if (!res.write(part)) {
          await once(res, 'drain', { signal })
        }
      }
      res.end()
    } catch {
      if (!res.destroyed) {
        fail(res, status)
      }
    } finally {
      controller.abort()
    }
  }
  const lifetimeSignal = lifetime.signal
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (req, res) => {
    void handle(req, res).catch(() => res.destroy())
  })
  server.maxConnections = 32
  lifetime.listening = true
  lifetimeSignal.addEventListener(
    'abort',
    () => {
      server.close()
      server.closeAllConnections()
    },
    { once: true }
  )
  server.listen({ port: 0, host: '127.0.0.1', signal: lifetimeSignal })
  await once(server, 'listening', { signal: lifetimeSignal })
  server.unref()
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Cannot start local model proxy.')
  }
  host = `127.0.0.1:${address.port}`
  return {
    baseUrl: `http://${host}${claude ? '' : '/v1'}`,
    auth: 'bearer' as const,
    apiKey,
    subagentModel
  }
}
