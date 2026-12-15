import { z } from 'zod'
import type { DirectTask, DirectTaskModel } from '../../shared/agent-accounts/direct-profiles'
import type { InternalTextGenerationResult } from '../text-generation/source-control-text-generation-types'
import { CANCELED_GENERATION_RESULT } from '../text-generation/execution/source-control-generation-lanes'
import { readDirectStore, taskModel } from './direct-store'
import { requestDirectText } from './direct-probe'

export async function generateDirectTask(
  operation: DirectTask,
  text: string,
  signal: AbortSignal,
  shouldExecute?: () => boolean,
  expected?: DirectTaskModel
): Promise<InternalTextGenerationResult | null> {
  const unavailable = {
    success: false,
    error: 'Check the auxiliary model in custom provider settings.'
  } as const
  try {
    const store = await readDirectStore()
    const choice = store.tasks?.[operation]
    if (!choice) {
      return expected ? unavailable : null
    }
    if (
      expected &&
      (choice.id !== expected.id ||
        choice.agent !== expected.agent ||
        choice.model !== expected.model)
    ) {
      return unavailable
    }
    const profile = store.profiles.find((p) => p.id === choice.id)
    if (!profile || Buffer.byteLength(text) > 1048576) {
      return unavailable
    }
    if (signal.aborted || (shouldExecute && !shouldExecute())) {
      return CANCELED_GENERATION_RESULT
    }
    const reply = await requestDirectText(profile, choice, signal, {
      text,
      limit: operation === 'conversation-name' ? 512 : operation === 'commit-message' ? 2048 : 4096,
      shouldExecute
    })
    if (
      signal.aborted ||
      reply.result.status === 'cancelled' ||
      (shouldExecute && !shouldExecute())
    ) {
      return CANCELED_GENERATION_RESULT
    }
    if (!reply.text) {
      return unavailable
    }
    return { success: true, rawOutput: reply.text, agentLabel: `${profile.name} · ${choice.model}` }
  } catch {
    return signal.aborted ? CANCELED_GENERATION_RESULT : unavailable
  }
}

export async function polishDirectDraft(
  data: unknown,
  cancel: AbortSignal
): Promise<string | null> {
  const request = z
    .strictObject({ expected: taskModel, text: z.string().min(1).max(32000) })
    .safeParse(data)
  if (!request.success || !request.data.text.trim()) {
    return null
  }
  const prompt = `Rewrite the draft below as a clear, concise prompt in its original language. Preserve intent, constraints, code and paths. Never perform the task or add requirements. Return only the revised prompt.\n\n${request.data.text}`
  const result = await generateDirectTask(
    'polish',
    prompt,
    AbortSignal.any([cancel, AbortSignal.timeout(45000)]),
    undefined,
    request.data.expected
  )
  return result?.success ? result.rawOutput : null
}
