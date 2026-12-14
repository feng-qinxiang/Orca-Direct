import { randomUUID } from 'node:crypto'
import { jsonObject } from './direct-stream'
import { customPrefix, list, record, string } from './responses-request'

export { responsesRequest } from './responses-request'

type Json = Record<string, unknown>

type Call = {
  id: string
  name: string
  args: string
  item?: Json
  index?: number
}

function tokens(value: unknown = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid Chat Completions usage.')
  }
  return value
}

function usage(value: unknown) {
  const data = record(value)
  const input = tokens(data.prompt_tokens)
  const output = tokens(data.completion_tokens)
  return {
    input_tokens: input,
    output_tokens: output,
    total_tokens: tokens(data.total_tokens ?? input + output),
    input_tokens_details: {
      cached_tokens: tokens(record(data.prompt_tokens_details ?? {}).cached_tokens)
    },
    output_tokens_details: {
      reasoning_tokens: tokens(record(data.completion_tokens_details ?? {}).reasoning_tokens)
    }
  }
}

function toolItem(call: Call) {
  const custom = call.name.startsWith(customPrefix)
  const name = custom ? call.name.slice(customPrefix.length) : call.name
  if (!name) {
    throw new Error('Missing Chat Completions tool name.')
  }
  return {
    id: `${custom ? 'ctc' : 'fc'}_${randomUUID()}`,
    call_id: call.id,
    name,
    status: 'in_progress',
    ...(custom ? { type: 'custom_tool_call', input: '' } : { type: 'function_call', arguments: '' })
  }
}

function toolInput(call: Call): string {
  try {
    const args = jsonObject(call.args)
    return call.name.startsWith(customPrefix) ? string(args.input) : call.args
  } catch {
    throw new Error('Invalid Chat Completions tool arguments.')
  }
}

export async function* responsesReply(
  chunks: AsyncIterable<Json>,
  model: string,
  stream: boolean
): AsyncGenerator<string> {
  const output: Json[] = []
  const response: Json = {
    id: `resp_${randomUUID()}`,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress',
    model,
    output,
    usage: null,
    error: null,
    incomplete_details: null
  }
  let sequence = 0
  function event(type: string, fields: Json) {
    const data = JSON.stringify({ type, sequence_number: sequence++, ...fields })
    return `event: ${type}\ndata: ${data}\n\n`
  }

  const calls: Call[] = []
  let nextCall = 0
  const ids = new Set<string>()
  function* argumentDelta(call: Call, delta: string) {
    if (stream && delta && call.item?.type === 'function_call') {
      yield event('response.function_call_arguments.delta', {
        item_id: call.item.id,
        output_index: call.index,
        delta
      })
    }
  }
  const part = { type: 'output_text', text: '', annotations: [], logprobs: [] }
  const message = {
    type: 'message',
    id: `msg_${randomUUID()}`,
    status: 'in_progress',
    role: 'assistant',
    content: [part]
  }
  const textFields = { item_id: message.id, output_index: 0, content_index: 0 }
  function* closeMessage(status: string) {
    if (!part.text || message.status !== 'in_progress') {
      return
    }
    message.status = status
    if (stream) {
      yield event('response.output_text.done', { ...textFields, text: part.text, logprobs: [] })
      yield event('response.content_part.done', { ...textFields, part })
      yield event('response.output_item.done', { output_index: 0, item: message })
    }
  }

  let finish: string | undefined
  for await (const chunk of chunks) {
    if (chunk.error != null) {
      throw new Error('Chat Completions upstream error.')
    }
    if (chunk.usage != null) {
      response.usage = usage(chunk.usage)
    }
    const choices = list(chunk.choices)
    if (!choices.length) {
      continue
    }
    const choice = choices[0]
    if (
      finish ||
      choices.length !== 1 ||
      (choice.index ?? 0) !== 0 ||
      (choice.delta && choice.message)
    ) {
      throw new Error('Unexpected Chat Completions choice.')
    }
    const delta = record(choice.delta ?? choice.message ?? {})
    if (delta.function_call || delta.audio || (delta.role && delta.role !== 'assistant')) {
      throw new Error('Unsupported Chat Completions output.')
    }
    const text = string(delta.content ?? '') + string(delta.refusal ?? '')
    if (stream && !sequence) {
      yield event('response.created', { response })
      yield event('response.in_progress', { response })
    }
    if (text) {
      if (calls.length) {
        throw new Error('Unexpected text after tool calls.')
      }
      if (!part.text) {
        output.push(message)
        if (stream) {
          yield event('response.output_item.added', {
            output_index: 0,
            item: { ...message, content: [] }
          })
          yield event('response.content_part.added', { ...textFields, part })
        }
      }
      part.text += text
      if (stream) {
        yield event('response.output_text.delta', { ...textFields, delta: text, logprobs: [] })
      }
    }
    for (const [position, tool] of list(delta.tool_calls ?? []).entries()) {
      yield* closeMessage('completed')
      const index = tool.index ?? position
      if (
        typeof index !== 'number' ||
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index > calls.length ||
        (tool.type ?? 'function') !== 'function'
      ) {
        throw new Error('Invalid Chat Completions tool call.')
      }
      const fn = record(tool.function ?? {})
      const call: Call = (calls[index] ??= { id: '', name: '', args: '' })
      const args = string(fn.arguments ?? '')
      if (
        (call.item && fn.name && fn.name !== call.name) ||
        (tool.id && call.id && tool.id !== call.id)
      ) {
        throw new Error('Chat Completions tool identity changed.')
      }
      call.id ||= string(tool.id ?? '')
      if (!call.item) {
        call.name += string(fn.name ?? '')
      }
      call.args += args
      yield* argumentDelta(call, args)
      // Parallel calls can receive their first arguments in a different order.
      while (nextCall < calls.length) {
        const ready = calls[nextCall]
        if (!ready.name || !ready.id || !ready.args) {
          break
        }
        if (ids.has(ready.id)) {
          throw new Error('Duplicate Chat Completions tool id.')
        }
        ids.add(ready.id)
        ready.item = toolItem(ready)
        ready.index = output.push(ready.item) - 1
        if (stream) {
          yield event('response.output_item.added', { output_index: ready.index, item: ready.item })
          yield* argumentDelta(ready, ready.args)
        }
        nextCall++
      }
    }
    if (choice.finish_reason != null) {
      finish = string(choice.finish_reason)
    }
  }

  if (
    !finish ||
    !['stop', 'tool_calls', 'length', 'content_filter'].includes(finish) ||
    (finish === 'tool_calls' && !calls.length)
  ) {
    throw new Error('Missing or invalid Chat Completions finish reason.')
  }
  const incomplete = finish === 'length' || finish === 'content_filter'
  const status = incomplete ? 'incomplete' : 'completed'
  yield* closeMessage(status)
  // Validate every parallel call before the first executable output_item.done.
  if (!incomplete && nextCall !== calls.length) {
    throw new Error('Incomplete Chat Completions tool call.')
  }
  const inputs = incomplete ? [] : calls.map(toolInput)
  for (const [position, { item, index, args }] of calls.entries()) {
    if (!item) {
      continue
    }
    if (incomplete) {
      item.status = status
      if (item.type === 'function_call') {
        item.arguments = args
      }
      continue
    }
    const custom = item.type === 'custom_tool_call'
    const key = custom ? 'input' : 'arguments'
    const input = inputs[position]
    item[key] = input
    item.status = status
    if (stream) {
      const fields = { item_id: item.id, output_index: index }
      if (custom) {
        yield event('response.custom_tool_call_input.delta', { ...fields, delta: input })
      }
      const done = custom ? 'custom_tool_call_input.done' : 'function_call_arguments.done'
      yield event(`response.${done}`, { ...fields, name: item.name, [key]: input })
      yield event('response.output_item.done', { output_index: index, item })
    }
  }
  response.status = status
  if (incomplete) {
    response.incomplete_details = { reason: finish === 'length' ? 'max_output_tokens' : finish }
  }
  yield stream ? event(`response.${status}`, { response }) : JSON.stringify(response)
}
