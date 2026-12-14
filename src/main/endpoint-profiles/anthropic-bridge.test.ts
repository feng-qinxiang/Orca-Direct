import { expect, it } from 'vitest'
import { anthropicReply, anthropicRequest } from './anthropic-bridge'

async function* chunks(...values: Record<string, unknown>[]) {
  yield* values
}

it('keeps tool history, images and tool selection while dropping provider metadata', () => {
  const schema = { type: 'object', properties: { n: { type: 'integer' } } }
  const request = anthropicRequest(
    {
      system: [
        { type: 'text', text: 'x-anthropic-billing-header: cc_version=local' },
        { type: 'text', text: 'Assist', cache_control: { type: 'ephemeral' } }
      ],
      metadata: { user_id: 'local' },
      stream: true,
      temperature: 0,
      max_tokens: 42,
      tools: [{ name: 'Read', input_schema: schema, defer_loading: true }],
      tool_choice: { type: 'tool', name: 'Read', disable_parallel_tool_use: true },
      messages: [
        { role: 'user', content: 'Look' },
        { role: 'system', content: 'Local context' },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'private' },
            { type: 'text', text: 'Looking' },
            { type: 'tool_use', id: 'a', name: 'Read', input: { n: 1 } },
            { type: 'tool_use', id: 'b', name: 'Read', input: { n: 2 } }
          ]
        },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'a',
              content: [
                { type: 'text', text: 'file' },
                { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }
              ]
            },
            { type: 'tool_result', tool_use_id: 'b', content: 'missing', is_error: true },
            { type: 'text', text: 'Continue', cache_control: { type: 'ephemeral' } }
          ]
        }
      ]
    },
    'upstream'
  )
  expect(request).toEqual({
    model: 'upstream',
    stream: true,
    stream_options: { include_usage: true },
    temperature: 0,
    max_tokens: 42,
    tools: [{ type: 'function', function: { name: 'Read', parameters: schema } }],
    tool_choice: { type: 'function', function: { name: 'Read' } },
    parallel_tool_calls: false,
    messages: [
      { role: 'system', content: 'Assist' },
      { role: 'user', content: 'Look' },
      { role: 'system', content: 'Local context' },
      {
        role: 'assistant',
        content: 'Looking',
        tool_calls: [
          { type: 'function', id: 'a', function: { name: 'Read', arguments: '{"n":1}' } },
          { type: 'function', id: 'b', function: { name: 'Read', arguments: '{"n":2}' } }
        ]
      },
      { role: 'tool', tool_call_id: 'a', content: 'file\n[Image attached]' },
      { role: 'tool', tool_call_id: 'b', content: '[Tool error]\nmissing' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Image from tool a:' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } },
          { type: 'text', text: 'Continue' }
        ]
      }
    ]
  })
})

it('rejects unsupported nested context instead of sending a partial turn', () => {
  const content = [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'document' }] }]
  expect(() => anthropicRequest({ messages: [{ role: 'user', content }] }, 'upstream')).toThrow(
    /unsupported/
  )
})

it('streams interleaved function arguments into sequential blocks with trailing usage', async () => {
  const input = chunks(
    { choices: [{ delta: { content: 'Look\n' } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 'a', function: { name: 'Read', arguments: '{"n":' } },
              { index: 1, id: 'b', function: { name: 'Next', arguments: '{' } }
            ]
          }
        }
      ]
    },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 1, function: { arguments: '}' } },
              { index: 0, function: { arguments: '1}' } }
            ]
          },
          finish_reason: 'tool_calls'
        }
      ]
    },
    { choices: [], usage: { prompt_tokens: 11, completion_tokens: 8 } }
  )
  const events: unknown[] = []
  for await (const frame of anthropicReply(input, 'client', true)) {
    const [event, data, ...rest] = frame.split('\n')
    const payload = JSON.parse(data.slice('data: '.length))
    expect([event, ...rest]).toEqual([`event: ${payload.type}`, '', ''])
    events.push(payload)
  }
  expect(events).toMatchObject([
    { type: 'message_start', message: { model: 'client', content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Look\n' } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'content_block_start',
      index: 1,
      content_block: { type: 'tool_use', id: 'a', name: 'Read' }
    },
    {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'input_json_delta', partial_json: '{"n":' }
    },
    { type: 'content_block_delta', index: 1, delta: { partial_json: '1}' } },
    { type: 'content_block_stop', index: 1 },
    {
      type: 'content_block_start',
      index: 2,
      content_block: { type: 'tool_use', id: 'b', name: 'Next' }
    },
    { type: 'content_block_delta', index: 2, delta: { partial_json: '{}' } },
    { type: 'content_block_stop', index: 2 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { input_tokens: 11, output_tokens: 8 }
    },
    { type: 'message_stop' }
  ])
})

it('keeps the first block open when another parallel call is malformed', async () => {
  const tool_calls = [
    { index: 0, id: 'a', function: { name: 'Read', arguments: '{}' } },
    { index: 1, id: 'b', function: { name: 'Next', arguments: '{' } }
  ]
  const input = chunks({ choices: [{ delta: { tool_calls }, finish_reason: 'tool_calls' }] })
  const frames: string[] = []
  await expect(async () => {
    for await (const frame of anthropicReply(input, 'client', true)) {
      frames.push(frame)
    }
  }).rejects.toThrow(/arguments/)
  expect(frames.join('')).not.toContain('content_block_stop')
})

it.each([
  ['stop', 'end_turn'],
  ['length', 'max_tokens'],
  ['content_filter', 'refusal']
])('maps %s on a single text reply', async (finish_reason, stop_reason) => {
  const input = chunks({
    choices: [{ message: { content: 'Hello' }, finish_reason }],
    usage: { prompt_tokens: 2, completion_tokens: 1 }
  })
  const reply = anthropicReply(input, 'client', false)
  expect(JSON.parse((await reply.next()).value)).toMatchObject({
    model: 'client',
    stop_reason,
    content: [{ type: 'text', text: 'Hello' }],
    usage: { input_tokens: 2, output_tokens: 1 }
  })
  expect((await reply.next()).done).toBe(true)
})

it('decodes nonstream tool input as an object and fails closed on broken JSON or truncation', async () => {
  function reply(args: string, finish_reason?: string) {
    const message = { tool_calls: [{ id: 'a', function: { name: 'Read', arguments: args } }] }
    return anthropicReply(chunks({ choices: [{ message, finish_reason }] }), 'client', false).next()
  }
  expect(JSON.parse((await reply('{"n":2}', 'tool_calls')).value)).toMatchObject({
    model: 'client',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'a', name: 'Read', input: { n: 2 } }]
  })
  await expect(reply('{', 'tool_calls')).rejects.toThrow(/arguments/)
  await expect(reply('{}')).rejects.toThrow(/Incomplete/)
})
