import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { credential } from './keychain'
import { z } from 'zod'
import {
  directModelAllowed,
  directModelSettings,
  directUsesChat,
  type DirectModelInfo,
  type DirectAgent,
  type DirectProfile,
  type DirectState
} from '../../shared/agent-accounts/direct-profiles'
import { directOptions } from '../../shared/agent-accounts/direct-options'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import {
  agent,
  bindingSchema,
  draftSchema,
  publicState,
  readDirectStore,
  task,
  taskModel,
  updateDirectProfiles
} from './direct-store'

export async function listDirectProfiles(): Promise<DirectState> {
  return publicState(await readDirectStore())
}

export function parseDraft(data: unknown) {
  const parsed = draftSchema.safeParse(data)
  if (!parsed.success) {
    throw new Error('Check the provider name, HTTPS base URL, key, tools and model IDs.')
  }
  const draft = parsed.data
  if (draft.modelSettings) {
    const ids = new Set(draft.models)
    draft.modelSettings = Object.fromEntries(
      Object.entries(draft.modelSettings).filter(([id]) => ids.has(id))
    )
  }
  return draft
}

export async function saveDirectProfile(data: unknown, expected?: unknown): Promise<DirectState> {
  const { id, apiKey, ...fields } = parseDraft(data)
  return updateDirectProfiles((current) => {
    const previous = current.profiles.find((p) => p.id === id)
    if (id && !previous) {
      throw new Error('Provider no longer available.')
    }
    if (expected !== undefined && !isDeepStrictEqual(previous, expected)) {
      throw new Error('Provider changed. Reopen the provider before saving.')
    }
    if (current.profiles.some((p) => p.id !== id && p.name === fields.name)) {
      throw new Error('Provider name already in use.')
    }
    if (!apiKey && (!previous || previous.baseUrl !== fields.baseUrl)) {
      throw new Error('Enter the API key for this address.')
    }
    // Rotate the reference before publishing so failed writes leave the previous key usable.
    const next = { ...fields, id: apiKey || !id ? randomUUID() : id }
    for (const [name, selection] of Object.entries(current.bindings)) {
      if (!selection || selection.id !== id) {
        continue
      }
      if (
        !directModelAllowed({ ...next, disabled: false }, agent.parse(name), selection.model) ||
        !next.models.includes(selection.model)
      ) {
        throw new Error('Switch the active model before removing it.')
      }
      selection.id = next.id
    }
    // A changed address leaves chats pinned to an unavailable route until the user picks again.
    if (previous && previous.baseUrl === next.baseUrl && previous.id !== next.id) {
      for (const selected of [
        ...Object.values(current.tasks ?? {}),
        ...Object.values(current.recent ?? {})
      ]) {
        if (selected?.id === previous.id) {
          selected.id = next.id
        }
      }
      for (const selected of Object.values(current.chats)) {
        if (selected?.subagent?.id === previous.id) {
          selected.subagent.id = next.id
        }
        if (selected?.id === previous.id) {
          selected.id = next.id
        }
      }
    }
    if (previous) {
      current.profiles[current.profiles.indexOf(previous)] = next
    } else {
      current.profiles.push(next)
    }
  }, apiKey)
}

export function selectDirectModel(tool: unknown, value: unknown): Promise<DirectState> {
  const name = agent.parse(tool)
  const selected = bindingSchema.nullable().parse(value)
  return updateDirectProfiles((current) => {
    delete current.recent?.[name]
    if (!selected) {
      delete current.bindings[name]
      return
    }
    const p = current.profiles.find((item) => item.id === selected.id)
    if (!p || !directModelAllowed(p, name, selected.model) || !p.models.includes(selected.model)) {
      throw new Error('Provider or model no longer available.')
    }
    current.bindings[name] = selected
  })
}

export function selectDirectTask(operation: unknown, value: unknown): Promise<DirectState> {
  const name = task.parse(operation)
  const selected = taskModel.nullable().parse(value)
  return updateDirectProfiles((current) => {
    if (!selected) {
      delete current.tasks?.[name]
      return
    }
    const profile = current.profiles.find((p) => p.id === selected.id)
    if (
      !profile?.models.includes(selected.model) ||
      !directModelAllowed(profile, selected.agent, selected.model)
    ) {
      throw new Error('Provider or model no longer available.')
    }
    current.tasks ??= {}
    current.tasks[name] = selected
  })
}

export function removeDirectProfile(value: unknown): Promise<DirectState> {
  const id = z.uuid().parse(value)
  return updateDirectProfiles((current) => {
    current.profiles = current.profiles.filter((p) => p.id !== id)
    for (const name of Object.keys(current.recent ?? {}).map((k) => agent.parse(k))) {
      if (current.recent?.[name]?.id === id) {
        delete current.recent[name]
      }
    }
    for (const name of Object.keys(current.bindings).map((k) => agent.parse(k))) {
      if (current.bindings[name]?.id === id) {
        delete current.bindings[name]
      }
    }
  })
}

export function directBaseUrl(url: string, tool: DirectAgent): string {
  if (tool === 'claude') {
    return url.replace(/\/v1$/, '')
  }
  if (tool === 'gemini') {
    return url.replace(/\/v1(?:beta)?$/, '')
  }
  return new URL(url).pathname === '/' ? `${url}/v1` : url
}

function translates(p: Pick<DirectProfile, 'chatCompletions'>, tool: DirectAgent) {
  return p.chatCompletions && (tool === 'claude' || tool === 'codex')
}

export async function discoverDirectModels(
  data: unknown,
  tool: unknown
): Promise<DirectModelInfo[]> {
  const draft = parseDraft(data)
  const selected = agent.parse(tool)
  const name = translates(draft, selected) ? 'opencode' : selected
  if (!draft.agents.includes(selected)) {
    throw new Error('Select a compatible tool.')
  }
  const key = await directKey(draft)
  const baseUrl = directBaseUrl(draft.baseUrl, name)
  const path = name === 'claude' ? '/v1/models' : name === 'gemini' ? '/v1beta/models' : '/models'
  const headers = directHeaders(name, draft.auth, key)
  try {
    const response = await fetch(baseUrl + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(12000)
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('Invalid model list response')
    }
    const result = await readFetchResponseJsonWithinLimit<{ data?: unknown; models?: unknown }>(
      response,
      1048576
    )
    const { directCatalog } = await import('./direct-catalog')
    return directCatalog(result.data ?? result.models, key)
  } catch {
    throw new Error('Could not load models. Check the URL and API key or enter model IDs manually.')
  }
}

export function directHeaders(name: DirectAgent, auth: DirectProfile['auth'], key: string) {
  const headers = new Headers({ Accept: 'application/json' })
  if (name === 'claude') {
    headers.set('anthropic-version', '2023-06-01')
  }
  if (name === 'gemini') {
    headers.set('x-goog-api-key', key)
  } else if (name === 'claude' && auth === 'api-key') {
    headers.set('x-api-key', key)
  } else {
    headers.set('Authorization', `Bearer ${key}`)
  }
  return headers
}

export async function directKey(
  p: Pick<DirectProfile, 'baseUrl'> & { id?: string; apiKey?: string }
): Promise<string> {
  if (p.apiKey) {
    return p.apiKey
  }
  const saved = (await listDirectProfiles()).profiles.find(
    (item) => item.id === p.id && item.baseUrl === p.baseUrl
  )
  if (!saved) {
    throw new Error('Enter the API key for this address.')
  }
  return credential(saved, 'read')
}

export async function getDirectLaunch(tool: DirectAgent) {
  return resolveDirectLaunch(await getDirectSelection(tool), tool)
}

export async function resolveDirectLaunch(
  p: (DirectProfile & { model: string }) | undefined,
  tool: DirectAgent,
  subagent?: DirectProfile & { model: string },
  fast?: boolean
) {
  if (!p) {
    return undefined
  }
  async function endpoint(profile: DirectProfile & { model: string }, existingKey?: string) {
    const baseUrl = directBaseUrl(profile.baseUrl, translates(profile, tool) ? 'opencode' : tool)
    return { ...profile, baseUrl, apiKey: existingKey ?? (await credential(profile, 'read')) }
  }
  const main = await endpoint(p)
  const override =
    fast !== undefined ||
    directModelSettings(p, p.model)?.maxOutput ||
    directOptions(p, tool, p.model).effort
  if (
    tool === 'dsh' ||
    ((tool === 'claude' || tool === 'codex') && (p.chatCompletions || subagent || override))
  ) {
    const { openDirectProxy } = await import('./direct-proxy')
    const child =
      subagent && (await endpoint(subagent, subagent.id === p.id ? main.apiKey : undefined))
    return { ...p, ...(await openDirectProxy(tool, main, child, fast)) }
  }
  return main
}

export async function getDirectSelection(tool: DirectAgent) {
  if ((process.platform !== 'darwin' && process.platform !== 'win32') || !hasAppEnvironment()) {
    return undefined
  }
  const current = await listDirectProfiles()
  return resolveDirectSelection(current, tool, current.bindings[tool])
}

export function resolveDirectSelection(
  current: DirectState,
  tool: DirectAgent,
  selected: DirectState['bindings'][DirectAgent] | null
) {
  if (!selected) {
    return undefined
  }
  const p = current.profiles.find((item) => item.id === selected.id)
  if (!p || !directModelAllowed(p, tool, selected.model) || !p.models.includes(selected.model)) {
    throw new Error('Review the selected model in AI Provider Accounts.')
  }
  return { ...p, model: selected.model, chatCompletions: directUsesChat(p, selected.model) }
}
