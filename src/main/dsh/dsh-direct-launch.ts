import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { directOptions } from '../../shared/agent-accounts/direct-options'
import {
  directCapabilities,
  directModelSettings,
  type DirectProfile
} from '../../shared/agent-accounts/direct-profiles'
import { directLifetime } from '../endpoint-profiles/direct-lifetime'

const apiKeyEnv = 'ORCA_DSH_DIRECT_API_KEY'

export async function dshDirectTerminalArgs(
  env: Record<string, string>,
  path: string,
  args: string[]
) {
  const { resolveDshHomeForEnv } = await import('./dsh-configured-model')
  const folder = join(resolveDshHomeForEnv(env), 'profiles', 'dsh-tui')
  if (!(await stat(folder).catch(() => undefined))?.isDirectory()) {
    throw new Error('Install the dsh-tui terminal profile before using a Direct terminal.')
  }
  const { resolveAcpLaunchCommandAsync } = await import('../acp/launch/acp-launch-command')
  const { DSH_LAUNCH_SPEC } = await import('./dsh-acp-launch-spec')
  const { command, prefixArgs } = await resolveAcpLaunchCommandAsync(DSH_LAUNCH_SPEC, env, {
    dataDirectory: null
  })
  if (!isAbsolute(command)) {
    throw new Error('Cannot find the DeepSeek Harness CLI for this terminal.')
  }
  return [
    command,
    ...prefixArgs,
    '--profile',
    'dsh-tui',
    '--patch',
    path,
    '--backend=dsh',
    ...args.filter((arg) => arg !== '--backend=dsh')
  ]
}

export async function dshDirectConfig(
  route: DirectProfile & { model: string; apiKey: string },
  acp: boolean,
  resumeId?: string
) {
  const lifetime = directLifetime.getStore()
  if (!lifetime?.listening || !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(route.baseUrl)) {
    throw new Error('DeepSeek Harness requires an active local model proxy.')
  }
  const { model } = route
  const provider = `orca-${route.id}`
  const settings = directModelSettings(route, model)
  const { context, effort, efforts } = directOptions(route, 'dsh', model)
  const reasoning = effort === 'none' ? 'off' : effort
  const config = {
    api: 'openai-completions',
    apiKeyEnv,
    baseURL: route.baseUrl,
    reasoning,
    models: [
      {
        id: model,
        contextWindow: context,
        maxTokens: settings?.maxOutput,
        input: directCapabilities(settings).images ? ['text', 'image'] : ['text'],
        reasoningEfforts: efforts.length
          ? Object.fromEntries(
              efforts.map((level) => (level === 'none' ? ['off', null] : [level, level]))
            )
          : false
      }
    ]
  }
  const patch = [
    { id: 'llm-pi-ai', config: { providers: { [provider]: config } } },
    { id: 'agent-default-model', config: { provider, model, reasoningEffort: reasoning } },
    // The official ACP profile has its own route independent of agent-default-model.
    ...(acp ? [{ id: 'acp', config: { provider, model } }] : []),
    { id: 'llm-deepseek', disabled: true },
    { id: 'llm-deepseek-account', disabled: true }
  ]
  const path = await writePatch(patch, resumeId, { provider, model, reasoningEffort: reasoning })
  return { model: JSON.stringify([provider, model]), env: { [apiKeyEnv]: route.apiKey }, path }
}

export function dshNativeResumePatch(resumeId: string, configured?: string) {
  return writePatch([], resumeId, undefined, configured)
}

// DSH resolves the recorded model before ACP can select a replacement on session/resume.
const restoreModel = `export function apply(ctx, config) {
  ctx.on('agent/created', ({ agent }) => {
    if (agent.id !== config.resumeId) return
    if (config.direct) return agent.model.select(config.direct)
    if (!/^orca-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(agent.model.current()?.provider)) return
    const [provider, model] = config.native ?? [agent.options.provider, agent.options.model]
    if (provider && model) agent.model.select({ provider, model })
  })
}`

async function writePatch(
  patch: unknown[],
  resumeId?: string,
  direct?: { provider: string; model: string; reasoningEffort?: string },
  configured?: string
) {
  const signal = directLifetime.getStore()?.signal
  if (!signal) {
    throw new Error('DeepSeek Harness requires a session lifetime.')
  }
  const folder = await mkdtemp(join(tmpdir(), 'orca-dsh-'))
  const path = join(folder, 'direct.patch.json')
  const cleanup = () => rm(folder, { recursive: true, force: true }).catch(() => undefined)
  const options = { mode: 0o600, flag: 'wx', signal }
  try {
    if (resumeId) {
      const name = join(folder, 'resume.mjs')
      const config = { resumeId, direct, native: configured ? JSON.parse(configured) : undefined }
      await writeFile(name, restoreModel, options)
      patch.push({ insert: [{ id: 'orca-dsh-resume', name, config }] })
    }
    await writeFile(path, JSON.stringify(patch), options)
    signal.throwIfAborted()
    signal.addEventListener('abort', () => void cleanup(), { once: true })
    return path
  } catch (error) {
    await cleanup()
    throw error
  }
}
