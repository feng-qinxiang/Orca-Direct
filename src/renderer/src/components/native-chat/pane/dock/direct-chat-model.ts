import {
  directAgentIds,
  directCapabilities,
  directModelLabel,
  directModelSettings,
  directModelsForTool,
  type DirectAgent,
  type DirectChat,
  type DirectChatSelection,
  type DirectModelSettings,
  type DirectSelection
} from '../../../../../../shared/agent-accounts/direct-profiles'
import type { SessionOptionDescriptor } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { createContext } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { directOptions, directEffort } from '../../../../../../shared/agent-accounts/direct-options'
import type { StructuredAgentSessionTargetSelection } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'

export type ChatOverrides = Pick<DirectChatSelection, 'context' | 'effort' | 'fast'>
export type StagedPick = {
  current: DirectChatSelection | null
  apply: (choice: DirectChatSelection | null) => Promise<boolean>
}
export type DirectModelControl = {
  chat: DirectChat
  agent: DirectAgent
  label: string
  detail: string
  hideEffort?: boolean
  context?: number
  provider?: string
  favorite?: (pick: DirectSelection, value: boolean) => Promise<void>
  hasEfforts?: boolean
  hideSpeed?: boolean
  effort?: DirectModelSettings['effort']
  queued?: boolean
  disabled: boolean
  select: (
    picked: DirectSelection | null,
    child: boolean,
    overrides?: ChatOverrides,
    stage?: StagedPick
  ) => Promise<boolean>
}

export const DirectPolishModel = createContext<DirectChat['polish']>(undefined)
export const DirectChatModel = createContext<DirectModelControl | null>(null)

export function pinnedModel(
  reported: SessionOptionDescriptor | undefined,
  direct: DirectModelControl
): SessionOptionDescriptor {
  const value = direct.chat.selected?.model ?? 'default'
  return {
    id: reported?.id ?? 'model',
    label: reported?.label ?? direct.label,
    category: 'model',
    transport: 'agent-session',
    kind: { type: 'select', currentValue: value, choices: [{ value, label: direct.label }] },
    settable: false,
    valueSource: 'default'
  }
}

export function directToolProfiles(chat: DirectChat, agent: DirectAgent) {
  return (chat.availableProfiles ?? chat.profiles)
    .map((profile) => ({ ...profile, models: directModelsForTool(profile, agent) }))
    .filter((profile) => profile.models.length > 0)
}

export function directModelPresentation(chat: DirectChat, agent: DirectAgent, t: Translate) {
  const { profiles, selected } = chat
  const provider = (item: DirectSelection) =>
    profiles.find((p) => p.id === item.id && p.models.includes(item.model))
  const main = selected && provider(selected)
  const child = selected?.subagent
  const fallback = t('accounts.direct.default', 'System default')
  const unavailable = t('accounts.direct.unavailable', 'Unavailable · Choose again')
  const display = main && directModelLabel(main, selected.model)
  const { effort, hideEffort, canSetEffort } = directEffort(
    main,
    agent,
    selected?.model,
    selected?.effort
  )
  const options = main && directOptions(main, agent, selected.model)
  const label = !selected ? fallback : !main || !display ? unavailable : display
  const detail = [
    main && `${main.name} / ${selected.model}`,
    child &&
      `${t('accounts.direct.subagent', 'Subagent')}: ${provider(child)?.name ?? unavailable} / ${child.model}`
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    label,
    effort,
    detail,
    hideEffort,
    provider: main?.name,
    context: main
      ? (selected.context ??
        options?.context ??
        directCapabilities(directModelSettings(main, selected.model)).context)
      : undefined,
    hasEfforts: canSetEffort,
    hideSpeed: options?.fast || (agent === 'dsh' && !!selected)
  }
}

export function stagedModel(
  control: DirectModelControl | null,
  picked: StructuredAgentSessionTargetSelection | undefined,
  t: Translate
) {
  const agent = directAgentIds.find((tool) => tool === picked?.agent)
  if (!agent || !control || !picked?.direct) {
    return null
  }
  const chat = { profiles: directToolProfiles(control.chat, agent), selected: picked.direct }
  return { ...control, agent, chat, ...directModelPresentation(chat, agent, t) }
}
