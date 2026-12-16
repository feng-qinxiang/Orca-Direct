import { z } from 'zod'
import {
  directModelAllowed,
  directProtocol,
  type DirectAgent,
  type DirectDraft,
  type DirectTaskModel,
  type DirectProbe
} from '../../shared/agent-accounts/direct-profiles'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import { agent, model } from './direct-store'
import { applyDirectOptions } from './direct-request-options'
import { directBaseUrl, directHeaders, directKey, parseDraft } from './direct-launch'

function textRequest(protocol: DirectAgent, id: string, text: string, limit?: number) {
  const content = z.string().min(1)
  const messages = [{ role: 'user', content: text }]
  const max = limit ?? 64
  switch (protocol) {
    case 'claude':
      return {
        path: '/v1/messages',
        body: { model: id, messages, max_tokens: limit ?? 16 },
        reply: z
          .object({
            content: z.array(z.object({ type: z.string(), text: content.optional() })),
            stop_reason: z.string().optional()
          })
          .transform((r) =>
            limit && r.stop_reason === 'max_tokens'
              ? ''
              : r.content
                  .filter((p) => p.type === 'text')
                  .map((p) => p.text)
                  .join('')
          )
      }
    case 'codex':
      return {
        path: '/responses',
        body: { model: id, input: text, max_output_tokens: max, store: false },
        reply: z
          .object({
            status: z.string().optional(),
            output: z.array(
              z.object({
                type: z.string(),
                content: z
                  .array(z.object({ type: z.string(), text: content.optional() }))
                  .optional()
              })
            )
          })
          .transform((r) =>
            limit && r.status && r.status !== 'completed'
              ? ''
              : r.output
                  .filter((item) => item.type === 'message')
                  .flatMap((item) => item.content ?? [])
                  .filter((p) => p.type === 'output_text')
                  .map((p) => p.text)
                  .join('')
          )
      }
    case 'gemini':
      return {
        path: `/v1beta/models/${encodeURIComponent(id)}:generateContent`,
        body: { contents: [{ parts: [{ text }] }], generationConfig: { maxOutputTokens: max } },
        reply: z
          .object({
            candidates: z.array(
              z.object({
                finishReason: z.string().optional(),
                content: z.object({
                  parts: z.array(
                    z.object({ thought: z.boolean().optional(), text: content.optional() })
                  )
                })
              })
            )
          })
          .transform(({ candidates: [r] }) =>
            !r || (limit && r.finishReason && r.finishReason !== 'STOP')
              ? ''
              : r.content.parts
                  .filter((p) => !p.thought)
                  .map((p) => p.text)
                  .join('')
          )
      }
    case 'dsh':
    case 'opencode':
    case 'opencode2':
      return {
        path: '/chat/completions',
        body: { model: id, messages, max_tokens: max },
        reply: z
          .object({
            choices: z.array(
              z.object({ finish_reason: z.string().optional(), message: z.object({ content }) })
            )
          })
          .transform(({ choices: [r] }) =>
            !r || (limit && r.finish_reason && r.finish_reason !== 'stop') ? '' : r.message.content
          )
      }
  }
}

export async function probeDirectModel(
  data: unknown,
  tool: unknown,
  value: unknown,
  cancel: AbortSignal
): Promise<DirectProbe> {
  const draft = parseDraft(data)
  const selected = agent.parse(tool)
  const id = model.parse(value)
  const { result } = await requestDirectText(draft, { agent: selected, model: id }, cancel)
  return result
}

export async function requestDirectText(
  draft: DirectDraft,
  { agent: selected, model: id }: Pick<DirectTaskModel, 'agent' | 'model'>,
  cancel: AbortSignal,
  generation?: { text: string; limit: number; shouldExecute?: () => boolean }
): Promise<{ result: DirectProbe; text?: string }> {
  if (!draft.models.includes(id) || !directModelAllowed(draft, selected, id)) {
    throw new Error('Select an available model.')
  }
  const protocol = directProtocol(draft, selected, id)
  const { path, body, reply } = textRequest(
    protocol,
    id,
    generation?.text ?? 'Reply OK.',
    generation?.limit
  )
  if (selected === 'claude' || selected === 'codex' || selected === 'dsh') {
    applyDirectOptions(selected, draft, id, body)
  }
  const key = await directKey(draft)
  const headers = directHeaders(protocol, draft.auth, key)
  headers.set('content-type', 'application/json')
  const signal = generation ? cancel : AbortSignal.any([cancel, AbortSignal.timeout(20000)])
  const start = performance.now()
  function result(status: DirectProbe['status'], code?: number) {
    return { result: { status, ms: Math.round(performance.now() - start), code } }
  }
  let received = false
  try {
    signal.throwIfAborted()
    if (generation?.shouldExecute && !generation.shouldExecute()) {
      return result('cancelled')
    }
    const response = await fetch(directBaseUrl(draft.baseUrl, protocol) + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal
    })
    if (!response.ok) {
      await response.body?.cancel()
      return result('http', response.status)
    }
    received = true
    const payload = await readFetchResponseJsonWithinLimit(response, 262144)
    const text = reply.parse(payload).trim()
    if (!text || (generation && text.includes(key))) {
      return result('invalid')
    }
    return generation ? { ...result('ok'), text } : result('ok')
  } catch {
    return result(
      cancel.aborted ? 'cancelled' : signal.aborted ? 'timeout' : received ? 'invalid' : 'network'
    )
  }
}
