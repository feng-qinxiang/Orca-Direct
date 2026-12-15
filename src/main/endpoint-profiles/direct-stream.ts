import { assertJsonTextStructureWithinLimits } from '../../shared/json-stream/json-text-structure-limit'
import {
  API_RESPONSE_JSON_LIMITS,
  API_RESPONSE_MAX_BYTES,
  readFetchResponseTextWithinLimit
} from '../../shared/network/fetch-response-body'

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function jsonObject(text: string): Record<string, unknown> {
  assertJsonTextStructureWithinLimits(text, API_RESPONSE_JSON_LIMITS)
  const value: unknown = JSON.parse(text)
  if (!isObject(value)) {
    throw new Error('Expected JSON object.')
  }
  return value
}

async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let pending = ''
  let cr = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        pending += decoder.decode()
        if (pending) {
          yield pending
        }
        break
      }
      bytes += value.byteLength
      if (bytes > API_RESPONSE_MAX_BYTES) {
        throw new Error('Response too large.')
      }
      const part = decoder.decode(value, { stream: true })
      if (!part) {
        continue
      }
      const pieces = (cr ? part.replace(/^\n/, '') : part).split(/\r\n|[\r\n]/)
      cr = part.endsWith('\r')
      pieces[0] = pending + pieces[0]
      pending = pieces.pop() ?? ''
      yield* pieces
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function* directChunks(response: Response, stream: boolean, key: string) {
  function decode(data: string) {
    if (data.includes(key)) {
      throw new Error('Invalid upstream response.')
    }
    const object = jsonObject(data)
    if (object.error || object.type === 'error') {
      throw new Error('Upstream request failed.')
    }
    return object
  }
  if (!stream || !response.headers.get('content-type')?.includes('text/event-stream')) {
    yield decode(await readFetchResponseTextWithinLimit(response))
    return
  }
  if (!response.body) {
    throw new Error('Missing upstream stream.')
  }
  const data: string[] = []
  for await (const line of lines(response.body)) {
    if (line === 'data' || line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /, ''))
    } else if (!line && data.length) {
      const content = data.join('\n')
      data.length = 0
      if (content.trim() === '[DONE]') {
        return
      }
      if (content.trim()) {
        yield decode(content)
      }
    }
  }
  if (data.length && data.join('\n').trim() !== '[DONE]') {
    throw new Error('Truncated event.')
  }
}
