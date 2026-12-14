import { expect, it } from 'vitest'
import { responsesReply, responsesRequest } from './responses-bridge'

type Json = Record<string, unknown>

async function* upstream(chunks: Json[]) {
  yield* chunks
}

async function events(...chunks: Json[]) {
  const result: { type: string; item?: unknown; response: { id: string; output: Json[] } }[] = []
  for await (const frame of responsesReply(upstream(chunks), 'client', true)) {
    const data = JSON.parse(frame.split('data: ')[1])
    expect(frame).toBe(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`)
    expect(data.sequence_number).toBe(result.length)
    result.push(data)
  }
  return result
}

it('preserves Codex instructions, images, tool definitions and structured output', () => {
  const schema = { type: 'object' }
  const image = 'data:image/png;base64,AAAA'
  const chat = responsesRequest(
    {
      instructions: 'Be brief.',
      input: [
        { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'Rules' }] },
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Look' },
            { type: 'input_image', image_url: image, detail: 'high' }
          ]
        }
      ],
      tools: [{ type: 'function', name: 'read', parameters: schema, strict: false }],
      tool_choice: { type: 'function', name: 'read' },
      text: { format: { type: 'json_schema', name: 'result', schema } },
      stream: true
    },
    'upstream'
  )
  expect(chat).toEqual({
    model: 'upstream',
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      { role: 'system', content: 'Be brief.' },
      { role: 'system', content: 'Rules' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Look' },
          { type: 'image_url', image_url: { url: image, detail: 'high' } }
        ]
      }
    ],
    tools: [{ type: 'function', function: { name: 'read', parameters: schema, strict: false } }],
    tool_choice: { type: 'function', function: { name: 'read' } },
    response_format: { type: 'json_schema', json_schema: { name: 'result', schema } }
  })
})

it('streams text before parallel tools and replays the calls and outputs on the next turn', async () => {
  const frames = await events(
    { choices: [{ delta: { role: 'assistant', content: 'One' } }] },
    { choices: [{ delta: { content: ' more' } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 'a', function: { name: 're', arguments: '' } },
              {
                index: 1,
                id: 'b',
                function: { name: 'codex_custom__exec', arguments: '{"input":"' }
              }
            ]
          }
        }
      ]
    },
    {
      choices: [
        { delta: { tool_calls: [{ index: 0, function: { name: 'ad', arguments: '{"p":' } }] } }
      ]
    },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 1, function: { arguments: 'abc\\n"}' } },
              { index: 0, function: { arguments: '1}' } }
            ]
          },
          finish_reason: 'tool_calls'
        }
      ]
    },
    {
      choices: [],
      usage: {
        prompt_tokens: 9,
        completion_tokens: 7,
        prompt_tokens_details: { cached_tokens: 2 },
        completion_tokens_details: { reasoning_tokens: 3 }
      }
    }
  )
  expect(frames.map((event) => event.type)).toEqual([
    'response.created',
    'response.in_progress',
    'response.output_item.added',
    'response.content_part.added',
    'response.output_text.delta',
    'response.output_text.delta',
    'response.output_text.done',
    'response.content_part.done',
    'response.output_item.done',
    'response.output_item.added',
    'response.function_call_arguments.delta',
    'response.output_item.added',
    'response.function_call_arguments.delta',
    'response.function_call_arguments.done',
    'response.output_item.done',
    'response.custom_tool_call_input.delta',
    'response.custom_tool_call_input.done',
    'response.output_item.done',
    'response.completed'
  ])
  const response = frames.at(-1)!.response
  expect(response).toMatchObject({
    id: frames[0].response.id,
    status: 'completed',
    model: 'client',
    output: [
      { type: 'message', content: [{ text: 'One more' }] },
      { type: 'function_call', call_id: 'a', name: 'read', arguments: '{"p":1}' },
      { type: 'custom_tool_call', call_id: 'b', name: 'exec', input: 'abc\n' }
    ],
    usage: {
      input_tokens: 9,
      output_tokens: 7,
      total_tokens: 16,
      input_tokens_details: { cached_tokens: 2 },
      output_tokens_details: { reasoning_tokens: 3 }
    }
  })
  expect(frames.filter((e) => e.type.endsWith('output_item.done')).map((e) => e.item)).toEqual(
    response.output
  )
  const chat = responsesRequest(
    {
      input: [
        ...response.output,
        {
          type: 'custom_tool_call_output',
          call_id: 'b',
          output: [{ type: 'input_text', text: 'ok' }]
        },
        { type: 'function_call_output', call_id: 'a', output: 'done' }
      ],
      tools: [{ type: 'custom', name: 'exec' }]
    },
    'upstream'
  )
  expect(chat).toMatchObject({
    stream: false,
    tools: [{ function: { name: 'codex_custom__exec' } }],
    messages: [
      { role: 'assistant', content: 'One more' },
      {
        role: 'assistant',
        tool_calls: [
          { id: 'a', function: { name: 'read', arguments: '{"p":1}' } },
          { id: 'b', function: { name: 'codex_custom__exec', arguments: '{"input":"abc\\n"}' } }
        ]
      },
      { role: 'tool', tool_call_id: 'b', content: 'ok' },
      { role: 'tool', tool_call_id: 'a', content: 'done' }
    ]
  })
})

it('encodes a single JSON response and marks truncated calls incomplete without dispatching them', async () => {
  const result: Json[] = []
  const chunks = upstream([{ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }])
  for await (const json of responsesReply(chunks, 'client', false)) {
    result.push(JSON.parse(json))
  }
  expect(result).toMatchObject([
    { model: 'client', status: 'completed', output: [{ content: [{ text: 'ok' }] }] }
  ])
  const delta = { tool_calls: [{ id: 'a', function: { name: 'read', arguments: '{' } }] }
  const frames = await events({ choices: [{ delta, finish_reason: 'length' }] })
  expect(frames.some((e) => e.type === 'response.output_item.done')).toBe(false)
  expect(frames.at(-1)).toMatchObject({
    type: 'response.incomplete',
    response: { incomplete_details: { reason: 'max_output_tokens' } }
  })
  await expect(events({ choices: [{ delta }] })).rejects.toThrow()
  await expect(events({ choices: [{ delta, finish_reason: 'tool_calls' }] })).rejects.toThrow()
})

it('rejects requests that would silently lose context', () => {
  for (const body of [
    { input: 'next', previous_response_id: 'old' },
    { input: [{ type: 'item_reference', id: 'old' }] },
    { input: [{ role: 'user', content: [{ type: 'input_file', file_id: 'file' }] }] },
    { input: [{ type: 'function_call_output', call_id: 'missing', output: 'ok' }] }
  ]) {
    expect(() => responsesRequest(body, 'upstream')).toThrow()
  }
})
