import {
  model,
  bindingSchema,
  chatBinding
} from '../../shared/agent-accounts/direct-binding-schema'
export {
  model,
  bindingSchema,
  chatBinding
} from '../../shared/agent-accounts/direct-binding-schema'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { credential } from './keychain'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  directAgentIds,
  directEfforts,
  directTasks,
  type DirectState
} from '../../shared/agent-accounts/direct-profiles'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { DEFAULT_LOCAL_ORCA_PROFILE_ID } from '../../shared/orca-profiles/orca-profiles'
import { getActiveProfileStateLocationAsync } from '../persistence/profile-state/offline-access/profile-state-active-location'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { writeOwnerOnlyFileDurable } from '../filesystem/owner-only-durable-file-write'

export const agent = lazyZodSchema(() => z.enum(directAgentIds))
export const task = lazyZodSchema(() => z.enum(directTasks))
export const taskModel = lazyZodSchema(() => bindingSchema.extend({ agent }))
const base = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .max(2048)
    .transform((text, ctx) => {
      const url = URL.parse(text)
      if (
        !url ||
        url.username ||
        url.password ||
        /[?#\\\s]/.test(text) ||
        (url.protocol !== 'https:' &&
          !(
            url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
          )) ||
        /\/(?:messages|models|responses|chat\/completions)\/*$/i.test(url.pathname)
      ) {
        ctx.addIssue({ code: 'custom', message: 'Invalid API base URL' })
        return z.NEVER
      }
      return url.href.replace(/\/+$/, '')
    })
)
const capabilities = lazyZodSchema(() =>
  z.strictObject({
    context: z.number().int().positive().max(1_000_000_000).optional(),
    images: z.boolean().optional(),
    tools: z.boolean().optional()
  })
)
const icon = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(16)
    .regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
)
const price = lazyZodSchema(() => z.number().nonnegative().max(1_000_000))
const profile = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    name: z.string().trim().min(1).max(96),
    baseUrl: base,
    disabled: z.boolean().optional(),
    icon: icon.optional(),
    auth: z.enum(['bearer', 'api-key']),
    chatCompletions: z.boolean().optional(),
    agents: z.array(agent).min(1).max(8),
    modelSettings: z
      .record(
        model,
        capabilities.extend({
          reported: capabilities.optional(),
          alias: z
            .string()
            .trim()
            .min(1)
            .max(64)
            .regex(/^[^\p{Cc}\p{Cf}]+$/u)
            .optional(),
          favorite: z.boolean().optional(),
          agents: z.array(agent).max(directAgentIds.length).optional(),
          chatCompletions: z.boolean().optional(),
          icon: icon.optional(),
          maxOutput: z.number().int().positive().max(1_000_000_000).optional(),
          pricing: z
            .strictObject({
              input: price.optional(),
              output: price.optional(),
              cache: price.optional()
            })
            .optional(),
          fast: z.boolean().optional(),
          efforts: z.array(z.enum(directEfforts)).max(directEfforts.length).optional(),
          effort: z.enum(['follow', ...directEfforts]).optional()
        })
      )
      .refine((settings) => Object.keys(settings).length <= 2048)
      .optional(),
    models: z
      .array(model)
      .max(2048)
      .transform((values) => [...new Set(values)])
  })
)
export const draftSchema = lazyZodSchema(() =>
  profile.extend({
    id: z.uuid().optional(),
    apiKey: z
      .string()
      .trim()
      .regex(/^[!-~]{1,2200}$/)
      .optional()
  })
)
const state = lazyZodSchema(() =>
  z.strictObject({
    profiles: z.array(profile),
    tasks: z.partialRecord(task, taskModel).optional(),
    bindings: z.partialRecord(agent, bindingSchema),
    recent: z.partialRecord(agent, bindingSchema.nullable()).optional(),
    chats: z.record(z.string().max(160), chatBinding.nullable()).default({})
  })
)

async function storePath(): Promise<string> {
  const root = getAppEnvironment().getPath('userData')
  const profileId = (await getActiveProfileStateLocationAsync(root))?.profileId
  // Keep the original local profile's store in place across upgrades.
  const directory =
    !profileId || profileId === DEFAULT_LOCAL_ORCA_PROFILE_ID
      ? root
      : join(root, 'profiles', profileId)
  return join(directory, 'direct-profiles', 'profiles.json')
}

export function publicState({ profiles, bindings, tasks, recent }: DirectState): DirectState {
  return { profiles, bindings, tasks, recent }
}

export async function readDirectStore(path?: string): Promise<z.infer<typeof state>> {
  try {
    return state.parse(JSON.parse(await readFile(path ?? (await storePath()), 'utf8')))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { profiles: [], bindings: {}, chats: {} }
    }
    throw new Error('Cannot read Orca direct providers. No changes were made.')
  }
}

// Only overlapping read-only chat projections share a parse. Transactions always read fresh data.
const chatReads = new Map<string, ReturnType<typeof readDirectStore>>()
export async function readDirectChatStore() {
  const path = await storePath()
  const pending = chatReads.get(path)
  if (pending) {
    return pending
  }
  const read = readDirectStore(path).finally(() => {
    if (chatReads.get(path) === read) {
      chatReads.delete(path)
    }
  })
  chatReads.set(path, read)
  return read
}

export async function updateDirectProfiles(
  update: (current: z.infer<typeof state>) => void,
  replacement?: string
): Promise<DirectState> {
  const path = await storePath()
  return withFileTransactionLock(path, async () => {
    const current = await readDirectStore(path)
    const before = current.profiles.slice()
    update(current)
    const next = state.parse(current)
    const added = next.profiles.find((p) => !before.some((old) => old.id === p.id))
    try {
      if (added && replacement) {
        await credential(added, 'save', replacement)
        if ((await credential(added, 'read')) !== replacement) {
          throw new Error('Could not verify provider key.')
        }
      }
      await writeOwnerOnlyFileDurable(path, JSON.stringify(next))
      chatReads.delete(path)
    } catch (error) {
      if (added && replacement) {
        await credential(added, 'remove').catch(() => undefined)
      }
      throw error
    }
    for (const old of before) {
      if (!next.profiles.some((p) => p.id === old.id)) {
        await credential(old, 'remove').catch(() => {
          throw new Error('Provider updated, but its old credential could not be deleted.')
        })
      }
    }
    return publicState(next)
  })
}
