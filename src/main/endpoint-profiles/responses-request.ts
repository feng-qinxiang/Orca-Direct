type Json = Record<string, unknown>

export function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid protocol object.')
  }
  return Object.fromEntries(Object.entries(value))
}

export function list(value: unknown): Json[] {
  if (!Array.isArray(value)) {
    throw new Error('Invalid protocol list.')
  }
  return value.map(record)
}

export function string(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Expected protocol string.')
  }
  return value
}

// The reply converter has no request state. Reserve a reversible name for free-form tools.
export const customPrefix = 'codex_custom__'

function toolName(tool: Json): string {
  const name = string(tool.name)
  if (!name || tool.namespace || name.startsWith(customPrefix)) {
    throw new Error('Unsupported tool name or namespace.')
  }
  if (tool.type === 'custom' || tool.type === 'custom_tool_call') {
    return customPrefix + name
  }
  if (tool.type !== 'function' && tool.type !== 'function_call') {
    throw new Error('Unsupported tool type.')
  }
  return name
}

function chatTool(tool: Json) {
  const name = toolName(tool)
  const { description, parameters, strict } = tool
  if (tool.type === 'function') {
    return { type: 'function', function: { name, description, parameters, strict } }
  }
  const format = tool.format == null ? undefined : record(tool.format)
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties: { input: { type: 'string', description: format?.definition } },
        required: ['input'],
        additionalProperties: false
      }
    }
  }
}

function content(value: unknown, role: string) {
  if (typeof value === 'string') {
    return value
  }
  const parts = list(value).map((part) => {
    if (part.type === 'input_text' || part.type === 'output_text') {
      return { type: 'text', text: string(part.text) }
    }
    if (part.type === 'input_image' && role === 'user' && part.image_url) {
      return { type: 'image_url', image_url: { url: string(part.image_url), detail: part.detail } }
    }
    throw new Error('Unsupported Responses content part or image reference.')
  })
  return parts.some((p) => p.image_url) ? parts : parts.map((p) => p.text).join('\n')
}

function chatMessages(body: Json): Json[] {
  const messages: Json[] = []
  if (body.instructions != null) {
    messages.push({ role: 'system', content: string(body.instructions) })
  }
  if (typeof body.input === 'string') {
    return [...messages, { role: 'user', content: body.input }]
  }
  const pending = new Map<string, string>()
  let calls: Json[] | undefined
  for (const item of list(body.input)) {
    const { type } = item
    if (type === 'function_call' || type === 'custom_tool_call') {
      const id = string(item.call_id)
      if (!id || pending.has(id) || (!calls && pending.size)) {
        throw new Error('Invalid Responses tool call sequence.')
      }
      if (!calls) {
        calls = []
        messages.push({ role: 'assistant', content: null, tool_calls: calls })
      }
      const args =
        type === 'function_call'
          ? string(item.arguments)
          : JSON.stringify({ input: string(item.input) })
      calls.push({ id, type: 'function', function: { name: toolName(item), arguments: args } })
      pending.set(id, `${type}_output`)
      continue
    }
    calls = undefined
    if (type === 'function_call_output' || type === 'custom_tool_call_output') {
      const id = string(item.call_id)
      if (pending.get(id) !== type) {
        throw new Error('Missing or mismatched Responses tool call.')
      }
      pending.delete(id)
      messages.push({ role: 'tool', tool_call_id: id, content: content(item.output, 'tool') })
      continue
    }
    if (pending.size || (type != null && type !== 'message')) {
      throw new Error('Unsupported Responses history or missing tool output.')
    }
    const role = item.role === 'developer' ? 'system' : string(item.role)
    if (!['user', 'system', 'assistant'].includes(role)) {
      throw new Error('Unsupported Responses role.')
    }
    messages.push({ role, content: content(item.content, role) })
  }
  if (!messages.length || pending.size) {
    throw new Error('Incomplete Responses history.')
  }
  return messages
}

export function responsesRequest(body: Json, model: string): Json {
  if (body.previous_response_id != null || body.conversation != null || body.prompt != null) {
    throw new Error('Chat Completions requires the full Responses history.')
  }
  if (body.stream != null && typeof body.stream !== 'boolean') {
    throw new Error('Invalid stream flag.')
  }
  const stream = body.stream === true
  const chat: Json = { model, messages: chatMessages(body), stream }
  if (stream) {
    chat.stream_options = { include_usage: true }
  }
  for (const key of ['temperature', 'top_p']) {
    if (body[key] != null) {
      chat[key] = body[key]
    }
  }
  if (body.max_output_tokens != null) {
    chat.max_completion_tokens = body.max_output_tokens
  }
  if (body.reasoning != null && record(body.reasoning).effort != null) {
    chat.reasoning_effort = record(body.reasoning).effort
  }
  const format = body.text == null ? null : record(body.text).format
  if (format != null) {
    const { type, ...options } = record(format)
    chat.response_format = type === 'json_schema' ? { type, json_schema: options } : format
  }
  // Codex advertises optional hosted tools even for providers that cannot execute them.
  const tools = list(body.tools ?? []).filter(
    (tool) => !['web_search', 'web_search_preview', 'image_generation'].includes(string(tool.type))
  )
  const choice = body.tool_choice ?? 'auto'
  if (tools.length) {
    chat.tools = tools.map(chatTool)
    if (body.parallel_tool_calls != null) {
      chat.parallel_tool_calls = body.parallel_tool_calls
    }
    chat.tool_choice =
      typeof choice === 'string'
        ? choice
        : { type: 'function', function: { name: toolName(record(choice)) } }
  } else if (choice !== 'auto' && choice !== 'none') {
    throw new Error('Required tool unavailable in Chat Completions.')
  }
  return chat
}
