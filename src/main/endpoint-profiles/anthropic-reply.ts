import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { randomUUID } from 'node:crypto'
import { jsonObject } from './direct-stream'
import { z } from 'zod'

const delta = lazyZodSchema(() =>
  z.object({
    role: z.literal('assistant').nullish(),
    content: z.string().nullish(),
    refusal: z.string().nullish(),
    function_call: z.never().nullish(),
    audio: z.never().nullish(),
    tool_calls: z
      .array(
        z.object({
          index: z.int().nonnegative().optional(),
          type: z.literal('function').nullish(),
          id: z.string().nullish(),
          function: z
            .object({ name: z.string().nullish(), arguments: z.string().nullish() })
            .optional()
        })
      )
      .nullish()
  })
)
const completion = lazyZodSchema(() =>
  z.object({
    error: z.never().nullish(),
    choices: z
      .array(
        z.object({
          index: z.literal(0).optional(),
          delta: delta.nullish(),
          message: delta.nullish(),
          finish_reason: z.enum(['stop', 'length', 'content_filter', 'tool_calls']).nullish()
        })
      )
      .max(1),
    usage: z
      .object({
        prompt_tokens: z.int().nonnegative().optional(),
        completion_tokens: z.int().nonnegative().optional()
      })
      .nullish()
  })
)

type Call = { id: string; name: string; args: string; open: boolean }

function event(type: string, fields: Record<string, unknown> = {}): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`
}

function* toolEvents(call: Call, index: number, fragment = ''): Generator<string> {
  const partial_json = call.open ? fragment : call.args
  if (!call.open) {
    call.open = true
    yield event('content_block_start', {
      index,
      content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} }
    })
  }
  if (partial_json) {
    yield event('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json } })
  }
}

function inputOf(call: Call): Record<string, unknown> {
  try {
    return jsonObject(call.args)
  } catch {
    throw new Error('Invalid upstream tool arguments.')
  }
}

export async function* anthropicReply(
  chunks: AsyncIterable<Record<string, unknown>>,
  model: string,
  stream: boolean
): AsyncGenerator<string> {
  const content: Record<string, unknown>[] = []
  const message = {
    id: `msg_${randomUUID()}`,
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 }
  }
  const calls: Call[] = []
  let started = false
  let text = ''
  let textOpen = false
  let refusal = false
  let index = 0
  let stop: string | undefined
  for await (const raw of chunks) {
    const parsed = completion.safeParse(raw)
    if (!parsed.success) {
      throw new Error('Invalid or unsupported upstream completion.')
    }
    const { choices, usage } = parsed.data
    if (usage?.prompt_tokens !== undefined) {
      message.usage.input_tokens = usage.prompt_tokens
    }
    if (usage?.completion_tokens !== undefined) {
      message.usage.output_tokens = usage.completion_tokens
    }
    const choice = choices[0]
    if (!choice) {
      continue
    }
    if (stop || (choice.message && choice.delta)) {
      throw new Error('Unexpected upstream choice.')
    }
    const part = choice.message ?? choice.delta
    if (stream && !started) {
      yield event('message_start', { message })
      started = true
    }
    refusal ||= Boolean(part?.refusal)
    const fragment = (part?.content ?? '') + (part?.refusal ?? '')
    if (fragment) {
      if (calls.length) {
        throw new Error('Unsupported text after upstream tool calls.')
      }
      if (stream) {
        if (!textOpen) {
          yield event('content_block_start', { index, content_block: { type: 'text', text: '' } })
          textOpen = true
        }
        yield event('content_block_delta', { index, delta: { type: 'text_delta', text: fragment } })
      } else {
        text += fragment
      }
    }
    for (const [position, item] of (part?.tool_calls ?? []).entries()) {
      if (textOpen) {
        yield event('content_block_stop', { index })
        index++
        textOpen = false
      }
      const key = item.index ?? position
      if (key > calls.length) {
        throw new Error('Missing upstream tool call.')
      }
      const call = (calls[key] ??= { id: '', name: '', args: '', open: false })
      const name = item.function?.name
      if (
        (item.id && call.id && item.id !== call.id) ||
        (name && call.args && call.name && name !== call.name)
      ) {
        throw new Error('Upstream tool identity changed.')
      }
      call.id ||= item.id ?? ''
      if (name && name !== call.name) {
        call.name += name
      }
      const args = item.function?.arguments ?? ''
      call.args += args
      // Anthropic blocks must be sequential. Hold parallel calls until the first one closes.
      if (stream && key === 0 && call.id && call.name && call.args) {
        yield* toolEvents(call, index, args)
      }
    }
    const finish = choice.finish_reason
    if (finish === 'tool_calls' && !calls.length) {
      throw new Error('Missing upstream tool calls.')
    }
    if (finish === 'length') {
      stop = 'max_tokens'
    } else if (finish === 'content_filter' || (finish && refusal)) {
      stop = 'refusal'
    } else if (finish) {
      stop = calls.length ? 'tool_use' : 'end_turn'
    }
  }
  if (!stop || (stop === 'end_turn' && !textOpen && !text)) {
    throw new Error('Incomplete upstream completion.')
  }
  if (textOpen) {
    yield event('content_block_stop', { index })
  } else if (text) {
    message.content.push({ type: 'text', text })
  }
  const ids = new Set<string>()
  // Clients may execute each tool as soon as its block closes.
  const checked = calls.map((call) => {
    if (!call.id || !call.name || ids.has(call.id) || stop !== 'tool_use') {
      throw new Error('Incomplete or conflicting upstream tool call.')
    }
    ids.add(call.id)
    return { call, input: inputOf(call) }
  })
  for (const { call, input } of checked) {
    if (stream) {
      yield* toolEvents(call, index)
      yield event('content_block_stop', { index })
      index++
    } else {
      message.content.push({ type: 'tool_use', id: call.id, name: call.name, input })
    }
  }
  if (stream) {
    yield event('message_delta', {
      delta: { stop_reason: stop, stop_sequence: null },
      usage: message.usage
    })
    yield event('message_stop')
  } else {
    yield JSON.stringify({ ...message, stop_reason: stop })
  }
}
