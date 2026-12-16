import { directTurnRoute } from '../native-chat/agent-session-timeline/direct-turn-metrics'
import { unwrapAgentCommandSlice } from '../../shared/agent-launch/startup/agent-command-setup-prefix'
import { POWERSHELL_PROGRAM_CALL_OPERATOR } from '../../shared/agent-launch/startup/powershell-call-operator'
import {
  CODEX_EXECUTABLE,
  unwrapCodexStartupImageCommand
} from '../../shared/agent-launch/startup/codex-startup-image-command'
import {
  commandSeparator,
  quoteStartupArg,
  type AgentStartupShell,
  clearEnvCommand,
  tokenizeStartupCommand
} from '../../shared/agent-launch/startup/tui-agent-startup-shell'
import { findOptionOccurrence } from '../../shared/cli/command-option-occurrence'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import type { CodexStructuredLaunch } from '../codex/structured/session-lifecycle/codex-structured-session-state'
import { codexTomlString } from '../mcp-servers/terminal/codex-terminal-mcp-args'
import { directOptions } from '../../shared/agent-accounts/direct-options'
import { getDirectLaunch } from './direct-launch'
import { getSessionDirectLaunch } from './direct-session-bindings'
import { BOT_TOOLS_TOKEN_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'

const KEY_ENV = 'ORCA_CODEX_DIRECT_API_KEY'
const PROVIDER = 'orca_direct'

function directConfig(
  profile: Awaited<ReturnType<typeof getDirectLaunch>>,
  shell: AgentStartupShell = 'posix'
) {
  if (!profile) {
    return undefined
  }
  const { model, baseUrl, apiKey } = profile
  const { context } = directOptions(profile, 'codex', model)
  const url = codexTomlString(baseUrl, shell)
  const modelId = codexTomlString(model, shell)
  if (!url || !modelId) {
    throw new Error('Cannot represent this endpoint in the selected shell.')
  }
  const provider = `{name='Orca',base_url=${url},wire_api='responses',env_key='${KEY_ENV}',requires_openai_auth=false}`
  return {
    env: { [KEY_ENV]: apiKey },
    args: [
      '-c',
      `model_providers.${PROVIDER}=${provider}`,
      '-c',
      `model_provider='${PROVIDER}'`,
      '-c',
      `model=${modelId}`,
      ...(context ? ['-c', `model_context_window=${context}`] : [])
    ],
    directProvider: { model, modelProvider: PROVIDER }
  }
}

// A CLI -m wins over -c model. Preserve original shell spans, including the prompt after --.
function retainedArgs(tokens: string[], raw = tokens): string[] {
  const kept = [...raw]
  let cursor = 0
  while (true) {
    const flag = findOptionOccurrence(tokens, ['-m', '--model', '-c', '--config'], true, [], cursor)
    if (!flag) {
      return kept.filter(Boolean)
    }
    cursor = flag.index + flag.consumed
    if (
      /^(?:-m|--model)/.test(tokens[flag.index]) ||
      /^\s*(?:model|model_provider)\s*=/.test(flag.value ?? '')
    ) {
      kept.fill('', flag.index, cursor)
    }
  }
}

export async function planCodexDirectLaunch(
  command: string | undefined,
  shell: AgentStartupShell = 'posix'
): Promise<{ command: string; env: Record<string, string> } | undefined> {
  if (!command || (process.platform !== 'darwin' && process.platform !== 'win32')) {
    return undefined
  }
  const { start, end } = unwrapAgentCommandSlice(command, shell)
  const slice = command.slice(start, end)
  const unwrapped = unwrapCodexStartupImageCommand(slice)
  const inner =
    shell === 'powershell' ? unwrapped.replace(POWERSHELL_PROGRAM_CALL_OPERATOR, '') : unwrapped
  const offset = start + slice.indexOf(unwrapped) + unwrapped.length - inner.length
  const parsed = tokenizeStartupCommand(inner, shell)
  if (
    !parsed.ok ||
    !CODEX_EXECUTABLE.test(parsed.tokens[0]?.split(/[\\/]/).at(-1) ?? '') ||
    parsed.spans.some(
      (span, i) =>
        span.divergesFromShell ||
        /[\r\n]/.test(inner.slice(parsed.spans[i - 1]?.end ?? 0, span.start))
    )
  ) {
    return undefined
  }
  const args = parsed.tokens.slice(1)
  if (
    findOptionOccurrence(args, ['--remote', '--oss', 'resume', 'fork', 'agents', 'queue'], true)
  ) {
    return undefined
  }
  const direct = directConfig(await getDirectLaunch('codex'), shell)
  if (!direct) {
    return undefined
  }
  const prefix = command.slice(0, offset + parsed.spans[0].end)
  const raw = parsed.spans.slice(1).map((span) => inner.slice(span.start, span.end))
  const launch = [
    prefix,
    ...direct.args.map((arg) => quoteStartupArg(arg, shell)),
    ...retainedArgs(args, raw)
  ].join(' ')
  return {
    command: `${launch}${command.slice(offset + inner.length)}${commandSeparator(shell)}${clearEnvCommand(KEY_ENV, shell)}`,
    env: direct.env
  }
}

export async function withCodexDirectProvider(
  launch: CodexStructuredLaunch,
  location: Parameters<typeof isNativeLocalLocation>[0] | undefined,
  sessionId: string
): Promise<CodexStructuredLaunch> {
  if (
    (process.platform !== 'darwin' && process.platform !== 'win32') ||
    !location ||
    !isNativeLocalLocation(location) ||
    launch.readOnly ||
    launch.ephemeral ||
    launch.commandEnv?.[BOT_TOOLS_TOKEN_ENV]
  ) {
    return launch
  }
  const profile = await getSessionDirectLaunch('codex', sessionId, launch.resumeThreadId !== null)
  const direct = directConfig(profile ?? undefined)
  if (!direct || !profile) {
    return launch
  }
  const prefix = launch.prefixArgs ?? []
  const args = retainedArgs(launch.args.slice(prefix.length, -1))
  return {
    ...launch,
    model: direct.directProvider.model,
    args: [...prefix, ...args, ...direct.args, 'app-server'],
    env: { ...launch.env, ...direct.env },
    appBoundGrants: true,
    envToDelete: launch.envToDelete?.filter((key) => key !== KEY_ENV),
    directMetrics: directTurnRoute(profile, 'codex'),
    directProvider: direct.directProvider
  }
}
