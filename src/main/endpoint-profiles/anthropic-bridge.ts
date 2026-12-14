import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { z } from 'zod'

export { anthropicReply } from './anthropic-reply'

const name = lazyZodSchema(() => z.string().min(1))
const object = lazyZodSchema(() =>
  z.custom<Record<string, unknown>>((v) => v !== null && typeof v === 'object' && !Array.isArray(v))
)
const text = lazyZodSchema(() => z.object({ type: z.literal('text'), text: z.string() }))
const image = lazyZodSchema(() =>
  z.object({
    type: z.literal('image'),
    source: z.discriminatedUnion('type', [
      z.object({ type: z.literal('url'), url: z.httpUrl() }),
      z.object({
        type: z.literal('base64'),
        media_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
        data: z.base64().min(1)
      })
    ])
  })
)
const toolResult = lazyZodSchema(() =>
  z.object({
    type: z.literal('tool_result'),
    tool_use_id: name,
    is_error: z.boolean().optional(),
    content: z
      .union([
        z.string(),
        z.array(
          z.discriminatedUnion('type', [
            text,
            image,
            z.object({ type: z.literal('tool_reference'), tool_name: name })
          ])
        )
      ])
      .optional()
  })
)
const user = lazyZodSchema(() =>
  z.object({
    role: z.literal('user'),
    content: z.union([
      z.string(),
      z.array(z.discriminatedUnion('type', [text, image, toolResult])).min(1)
    ])
  })
)
const assistant = lazyZodSchema(() =>
  z.object({
    role: z.literal('assistant'),
    content: z.union([
      z.string(),
      z
        .array(
          z.discriminatedUnion('type', [
            text,
            z.object({ type: z.literal('tool_use'), id: name, name, input: object }),
            // Private reasoning and signatures are scoped to the original provider.
            z.object({ type: z.enum(['thinking', 'redacted_thinking']) })
          ])
        )
        .min(1)
    ])
  })
)
const format = lazyZodSchema(() => z.object({ type: z.literal('json_schema'), schema: object }))
const request = lazyZodSchema(() =>
  z.object({
    system: z.union([z.string(), z.array(text)]).optional(),
    messages: z
      .array(
        z.discriminatedUnion('role', [
          user,
          assistant,
          z.object({ role: z.literal('system'), content: z.string() })
        ])
      )
      .min(1),
    stream: z.boolean().default(false),
    max_tokens: z.int().positive().optional(),
    temperature: z.number().optional(),
    top_p: z.number().optional(),
    stop_sequences: z.array(name).optional(),
    tools: z
      .array(
        z.object({
          type: z.literal('custom').nullish(),
          name,
          description: z.string().optional(),
          input_schema: object,
          strict: z.boolean().optional()
        })
      )
      .optional(),
    tool_choice: z
      .object({
        type: z.enum(['auto', 'any', 'none', 'tool']),
        name: name.optional(),
        disable_parallel_tool_use: z.boolean().optional()
      })
      .optional(),
    output_config: z.object({ format: format.optional() }).optional(),
    output_format: format.optional(),
    mcp_servers: z.array(z.never()).optional(),
    container: z.never().optional()
  })
)

type Message = Record<string, unknown>

function imagePart({ source }: z.infer<typeof image>) {
  const url = source.type === 'url' ? source.url : `data:${source.media_type};base64,${source.data}`
  return { type: 'image_url', image_url: { url } }
}

function userMessages(
  blocks: Exclude<z.infer<typeof user>['content'], string>,
  pending: Set<string>
): Message[] {
  const results: Message[] = []
  const parts: (z.infer<typeof text> | ReturnType<typeof imagePart>)[] = []
  for (const block of blocks) {
    if (block.type !== 'tool_result') {
      parts.push(block.type === 'text' ? block : imagePart(block))
      continue
    }
    const { content, tool_use_id } = block
    if (!pending.delete(tool_use_id)) {
      throw new Error('Unexpected Anthropic tool result.')
    }
    const lines: string[] = block.is_error ? ['[Tool error]'] : []
    if (typeof content === 'string') {
      lines.push(content)
    } else {
      for (const part of content ?? []) {
        if (part.type === 'image') {
          // Chat Completions accepts images only on user turns, after all parallel results.
          lines.push('[Image attached]')
          parts.push({ type: 'text', text: `Image from tool ${tool_use_id}:` }, imagePart(part))
        } else {
          lines.push(part.type === 'text' ? part.text : `Tool reference: ${part.tool_name}`)
        }
      }
    }
    results.push({ role: 'tool', tool_call_id: tool_use_id, content: lines.join('\n') })
  }
  if (parts.length) {
    const content = parts.every((part) => 'text' in part)
      ? parts.map((p) => p.text).join('\n')
      : parts
    results.push({ role: 'user', content })
  }
  return results
}

function convertMessage(
  message: z.infer<typeof request>['messages'][number],
  pending: Set<string>
): Message[] {
  if (message.role === 'user' && typeof message.content !== 'string') {
    const results = userMessages(message.content, pending)
    if (pending.size && results.at(-1)?.role === 'user') {
      throw new Error('Missing Anthropic tool result.')
    }
    return results
  }
  if (pending.size) {
    throw new Error('Missing Anthropic tool result.')
  }
  if (typeof message.content === 'string') {
    return [{ role: message.role, content: message.content }]
  }
  const texts: string[] = []
  const calls: Message[] = []
  for (const block of message.content) {
    if (block.type === 'text') {
      texts.push(block.text)
    } else if (block.type === 'tool_use') {
      if (pending.has(block.id)) {
        throw new Error('Duplicate Anthropic tool call.')
      }
      pending.add(block.id)
      calls.push({
        id: block.id,
        type: 'function',
        function: { name: block.name, arguments: JSON.stringify(block.input) }
      })
    }
  }
  if (!calls.length && !texts.length) {
    throw new Error('Assistant message contains only private reasoning.')
  }
  return [
    {
      role: 'assistant',
      content: texts.length ? texts.join('\n') : null,
      ...(calls.length && { tool_calls: calls })
    }
  ]
}

export function anthropicRequest(
  body: Record<string, unknown>,
  model: string
): Record<string, unknown> {
  const parsed = request.safeParse(body)
  if (!parsed.success) {
    throw new Error('Invalid or unsupported Anthropic Messages request.')
  }
  const {
    system,
    messages,
    tools,
    tool_choice,
    output_config,
    output_format,
    stop_sequences,
    stream,
    max_tokens,
    temperature,
    top_p
  } = parsed.data
  const prompt = (typeof system === 'string' ? [system] : (system?.map((part) => part.text) ?? []))
    .map((value) => value.replace(/^[ \t]*x-anthropic-billing-header:[^\r\n]*(?:\r?\n)?/gim, ''))
    .filter(Boolean)
    .join('\n')
  const pending = new Set<string>()
  const history = messages.flatMap((message) => convertMessage(message, pending))
  if (pending.size) {
    throw new Error('Missing Anthropic tool result.')
  }
  if (prompt) {
    history.unshift({ role: 'system', content: prompt })
  }
  const result: Record<string, unknown> = {
    model,
    messages: history,
    stream,
    ...(stream && { stream_options: { include_usage: true } }),
    ...(max_tokens !== undefined && { max_tokens }),
    ...(temperature !== undefined && { temperature }),
    ...(top_p !== undefined && { top_p }),
    ...(stop_sequences?.length && { stop: stop_sequences })
  }
  if (tools?.length) {
    result.tools = tools.map(({ name, description, input_schema, strict }) => ({
      type: 'function',
      function: { name, description, parameters: input_schema, strict }
    }))
  }
  if (tool_choice) {
    const { type, name, disable_parallel_tool_use } = tool_choice
    if (type === 'tool') {
      if (!name || !tools?.some((tool) => tool.name === name)) {
        throw new Error('Invalid Anthropic tool choice.')
      }
      result.tool_choice = { type: 'function', function: { name } }
    } else {
      result.tool_choice = type === 'any' ? 'required' : type
    }
    if (disable_parallel_tool_use) {
      result.parallel_tool_calls = false
    }
  }
  const output = output_config?.format ?? output_format
  if (output) {
    result.response_format = {
      type: 'json_schema',
      json_schema: { name: 'response', schema: output.schema }
    }
  }
  return result
}
