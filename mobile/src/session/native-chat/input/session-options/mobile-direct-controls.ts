import {
  directEffortLabel,
  type DirectChatEffort,
  type DirectPhoneChat,
  type DirectSelection,
  type DirectAgent
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import type { SessionOptionDescriptor } from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
export const MAIN = '\u0000direct'
export const CHILD = '\u0000direct-child'
export const EFFORT = '\u0000direct-effort'
export const DEFAULT = 'system'
export function key(s: DirectSelection | undefined | null) {
  return s ? `${s.id}:${s.model}` : DEFAULT
}

export function directContextLabel(count: number) {
  return count % 1000000 === 0
    ? `${count / 1000000}M`
    : count % 1000 === 0
      ? `${count / 1000}K`
      : String(count)
}

export function mobileDirectControls(
  chat: DirectPhoneChat | null | undefined,
  agent: DirectAgent | undefined,
  t: Translate,
  fallback: string
) {
  if (!chat) {
    return []
  }
  const mainModel = chat.profiles
    .find((p) => p.id === chat.selected?.id)
    ?.models.find((m) => m.model === chat.selected?.model)
  const legacyEfforts: DirectChatEffort[] = ['low', 'medium', 'high']
  const descriptor = (child: boolean): SessionOptionDescriptor => {
    const selected = child ? chat.selected?.subagent : chat.selected
    const profile = chat.profiles.find((p) => p.id === selected?.id)
    const model = child ? profile?.models.find((m) => m.model === selected?.model) : mainModel
    const current = key(selected)
    const context = !child && chat.selected?.context
    const available = !selected || model
    const label = child
      ? t('chat.direct.child', 'Subagent')
      : t('chat.direct.main', 'Provider model')
    return {
      id: child ? CHILD : MAIN,
      description: [
        profile?.name,
        context && directContextLabel(context),
        !child && chat.selected?.fast && t('chat.direct.fast', 'Fast')
      ]
        .filter(Boolean)
        .join(' · '),
      label,
      transport: 'agent-session',
      settable: true,
      valueSource: 'applied',
      kind: {
        type: 'select',
        currentValue: available ? current : undefined,
        placeholder: t('chat.direct.missing', 'Unavailable · Choose again'),
        choices: [
          {
            value: DEFAULT,
            label: child ? t('chat.direct.follow', 'Follow main model') : fallback
          },
          ...(model
            ? [
                {
                  value: current,
                  label: `${model.favorite ? '★ ' : ''}${model.alias || model.model}`
                }
              ]
            : [])
        ]
      }
    }
  }
  const main = descriptor(false)
  const rows =
    agent === 'claude' && chat.selected && main.kind.type === 'select' && main.kind.currentValue
      ? [main, descriptor(true)]
      : [main]
  if (
    chat.canSetEffort &&
    chat.selected &&
    mainModel &&
    (chat.hideEffort || mainModel.efforts?.length)
  ) {
    const say = mobileNativeChatSessionOptionSay(t)
    rows.push({
      id: EFFORT,
      category: 'thought_level',
      label: say('effort'),
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: chat.selected.effort ?? DEFAULT,
        choices: [
          { value: DEFAULT, label: t('chat.direct.modelDefault', 'Model default') },
          ...(mainModel.efforts ?? legacyEfforts).map((value) => ({
            value,
            label: directEffortLabel(value)
          }))
        ]
      }
    })
  }
  return rows
}
