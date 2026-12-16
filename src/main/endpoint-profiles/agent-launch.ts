import type { AcpStructuredLaunch } from '../acp/launch/acp-structured-launch-resolution'
import type { PtySpawnLaunchOptionsInput } from '../ipc/pty/spawn/spawn-options-assembly'
import type { PtySpawnOptions } from '../providers/pty/provider-contract'
import { basename } from 'node:path'
import { POWERSHELL_PROGRAM_CALL_OPERATOR } from '../../shared/agent-launch/startup/powershell-call-operator'
import { directAgents } from '../../shared/agent-accounts/direct-profiles'
import { unwrapAgentCommandSlice } from '../../shared/agent-launch/startup/agent-command-setup-prefix'
import {
  buildShellCommandFromArgv,
  clearEnvCommand,
  commandSeparator,
  type AgentStartupShell,
  tokenizeStartupCommand
} from '../../shared/agent-launch/startup/tui-agent-startup-shell'
import {
  agentRequiredValueOptions,
  removeAgentArgOption
} from '../../shared/agent-session/options/launch/agent-session-option-agent-args'
import { findOptionOccurrence } from '../../shared/cli/command-option-occurrence'
import { readOpenCodeInlineConfig } from '../opencode/opencode-inline-config'
import {
  dshDirectConfig,
  dshDirectTerminalArgs,
  dshNativeResumePatch
} from '../dsh/dsh-direct-launch'
import { claudeDirectEnv } from './claude'
import { planCodexDirectLaunch } from './codex'
import { getDirectLaunch, getDirectSelection } from './direct-launch'
import { getSessionDirectLaunch } from './direct-session-bindings'

const openCodeKey = 'ORCA_OPENCODE_DIRECT_API_KEY'

async function directAcpConfig(
  tool: string,
  inline: string | undefined,
  chat?: { sessionId: string; resumeId?: string }
): Promise<{ model: string; env: Record<string, string>; path?: string } | null | undefined> {
  if (tool !== 'gemini' && tool !== 'opencode' && tool !== 'opencode2' && tool !== 'dsh') {
    return undefined
  }
  const profile = chat
    ? await getSessionDirectLaunch(tool, chat.sessionId, !!chat.resumeId)
    : await getDirectLaunch(tool)
  if (!profile) {
    return profile
  }
  if (tool === 'dsh') {
    return dshDirectConfig(profile, !!chat, chat?.resumeId)
  }
  const { baseUrl, model, apiKey } = profile
  if (tool === 'gemini') {
    return {
      model,
      env: {
        GEMINI_API_KEY: apiKey,
        GOOGLE_GEMINI_BASE_URL: baseUrl,
        GEMINI_MODEL: model,
        GEMINI_CLI_AUTH_OVERRIDE: 'gateway',
        GEMINI_API_KEY_AUTH_MECHANISM: 'x-goog-api-key',
        GOOGLE_GENAI_USE_VERTEXAI: 'false',
        GOOGLE_GENAI_USE_GCA: 'false'
      }
    }
  }
  const config = readOpenCodeInlineConfig(inline)
  const modern = tool === 'opencode2'
  const field = modern ? 'providers' : 'provider'
  const providers = config?.[field] ?? {}
  if (!config || typeof providers !== 'object' || Array.isArray(providers)) {
    throw new Error('Cannot merge the OpenCode inline provider configuration.')
  }
  const id = `orca-${profile.id}`
  const qualified = `${id}/${model}`
  const provider = {
    name: profile.name,
    env: [openCodeKey],
    ...(modern
      ? { package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: baseUrl } }
      : { npm: '@ai-sdk/openai-compatible', options: { baseURL: baseUrl } }),
    models: { [model]: modern ? { name: model, modelID: model } : { name: model } }
  }
  const content = JSON.stringify({
    ...config,
    [field]: { ...providers, [id]: provider },
    model: qualified
  })
  return {
    model: qualified,
    env: { [openCodeKey]: apiKey, OPENCODE_CONFIG_CONTENT: content }
  }
}

function modelArgs(tool: string, args: string[], model: string): string[] {
  const aliases = tool === 'claude' ? ['--model'] : ['-m', '--model']
  const kept = removeAgentArgOption(tool, args, aliases)
  return tool === 'opencode2' ? kept : ['--model', model, ...kept]
}

export async function planDirectTerminal(
  tool: string | undefined,
  command: string,
  env: Record<string, string>,
  shell: AgentStartupShell = 'posix'
) {
  if (!tool || !Object.hasOwn(directAgents, tool)) {
    return undefined
  }
  if (tool === 'codex') {
    return planCodexDirectLaunch(command, shell)
  }
  const { start, end } = unwrapAgentCommandSlice(command, shell)
  const inner = command.slice(start, end)
  const parsed = tokenizeStartupCommand(
    shell === 'powershell' ? inner.replace(POWERSHELL_PROGRAM_CALL_OPERATOR, '') : inner,
    shell
  )
  if (
    !parsed.ok ||
    !parsed.tokens.length ||
    (tool !== 'dsh' && basename(parsed.tokens[0]).replace(/\.(exe|cmd|bat|ps1)$/i, '') !== tool) ||
    parsed.spans.some((span) => span.divergesFromShell)
  ) {
    if (tool === 'dsh' && (await getDirectSelection('dsh'))) {
      throw new Error('Cannot apply a Direct provider to this DeepSeek Harness command.')
    }
    return undefined
  }
  const [executable, ...args] = parsed.tokens
  const resume =
    tool === 'claude'
      ? ['-c', '--continue', '-r', '--resume', '--fork-session', '--teleport']
      : tool === 'dsh'
        ? ['--continue', '-c', '--resume', '-r']
        : tool === 'gemini'
          ? ['-r', '--resume']
          : ['-c', '--continue', '-s', '--session', '--attach', '--fork']
  if (findOptionOccurrence(args, resume, true, agentRequiredValueOptions(tool))) {
    return undefined
  }
  if (
    tool === 'dsh' &&
    (!/^(?:dsh-tui|dst)(?:\.(?:exe|cmd|bat|ps1))?$/i.test(executable) ||
      args.some((arg) => arg.startsWith('-') && arg !== '--backend=dsh'))
  ) {
    if (await getDirectSelection('dsh')) {
      throw new Error('Use the default DeepSeek Harness terminal command for a Direct provider.')
    }
    return undefined
  }
  const profile = tool === 'claude' ? await getDirectLaunch('claude') : undefined
  const direct = profile
    ? { model: profile.model, env: claudeDirectEnv(profile) }
    : await directAcpConfig(
        tool,
        env.OPENCODE_CONFIG_CONTENT ?? process.env.OPENCODE_CONFIG_CONTENT
      )
  if (!direct) {
    return undefined
  }
  const launch = buildShellCommandFromArgv(
    'path' in direct && direct.path
      ? await dshDirectTerminalArgs(env, direct.path, args)
      : [executable, ...modelArgs(tool, args, direct.model)],
    shell
  )
  const cleanup = clearEnvCommand(Object.keys(direct.env), shell)
  return {
    command: `${command.slice(0, start)}${launch}${command.slice(end)}${commandSeparator(shell)}${cleanup}`,
    env: direct.env
  }
}

export async function applyDirectTerminal(
  input: PtySpawnLaunchOptionsInput,
  spawnOptions: PtySpawnOptions,
  env: Record<string, string>,
  shell: AgentStartupShell
): Promise<void> {
  if (
    (process.platform === 'darwin' || process.platform === 'win32') &&
    !input.args.connectionId &&
    input.codexRuntime !== 'wsl' &&
    !input.expectedWslDistro &&
    !input.preAdoptedStablePane &&
    !input.headlessHost &&
    (!input.spawnIntent || input.spawnIntent === 'interactive') &&
    input.args.resumeOrigin === undefined &&
    input.args.resumeProviderSession === undefined &&
    spawnOptions.launchAgent &&
    spawnOptions.command
  ) {
    const plan = await planDirectTerminal(
      spawnOptions.launchAgent,
      spawnOptions.command,
      env,
      shell
    )
    if (plan) {
      spawnOptions.command = plan.command
      // Keep credentials out of the environment shared with other panes and launch bookkeeping.
      spawnOptions.env = { ...env, ...plan.env }
      spawnOptions.envToDelete = input.envToDelete.filter((key) => !Object.hasOwn(plan.env, key))
    }
  }
}

export async function withDirectAcpLaunch(
  launch: AcpStructuredLaunch
): Promise<AcpStructuredLaunch> {
  if (
    (process.platform !== 'darwin' && process.platform !== 'win32') ||
    launch.allowUserOverrides === false ||
    launch.botScopedMcp ||
    launch.kept ||
    launch.toolFree ||
    !launch.sessionId
  ) {
    return launch
  }
  const tool = launch.spec.agent
  const direct = await directAcpConfig(
    tool,
    launch.env.OPENCODE_CONFIG_CONTENT ?? process.env.OPENCODE_CONFIG_CONTENT,
    { sessionId: launch.sessionId, resumeId: launch.resume?.sessionId }
  )
  if (direct === null && tool === 'dsh' && launch.resume) {
    const configured = await launch.spec.configuredModel?.(launch.env)
    const path = await dshNativeResumePatch(launch.resume.sessionId, configured)
    return { ...launch, args: [...launch.args, '--patch', path], appBoundGrants: true }
  }
  if (!direct) {
    return launch
  }
  const prefix = launch.prefixArgs ?? []
  const args = launch.args.slice(prefix.length)
  return {
    ...launch,
    args: [
      ...prefix,
      ...(tool === 'gemini'
        ? modelArgs(tool, args, direct.model)
        : direct.path
          ? [...args, '--patch', direct.path]
          : removeAgentArgOption(tool, args, ['--model', '-m']))
    ],
    env: { ...launch.env, ...direct.env },
    envToDelete: launch.envToDelete.filter((key) => !Object.hasOwn(direct.env, key)),
    directModel: direct.model,
    appBoundGrants: true,
    launchModel: undefined,
    intendedOptions: { ...launch.intendedOptions, model: direct.model }
  }
}
