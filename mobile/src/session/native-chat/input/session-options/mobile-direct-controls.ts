import {
  directEfforts,
  directCapabilityLabel,
  type DirectPhoneChat,
  type DirectSelection,
  type DirectAgent
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import type { SessionOptionDescriptor } from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
const MAIN = '\u0000direct'
export const CHILD = '\u0000direct-child'
export const EFFORT = '\u0000direct-effort'
export const DEFAULT = 'system'
export function key(s: DirectSelection | undefined | null) {
  return s ? `${s.id}:${s.model}` : DEFAULT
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
  const images = t('chat.direct.images', 'Image input')
  const tools = t('chat.direct.tools', 'Tool calls')
  const choices = chat.profiles
    .flatMap(({ id, name, models }) =>
      models.map(({ model, alias, favorite, ...info }) => ({
        value: key({ id, model }),
        label: `${favorite ? '★ ' : ''}${alias || model}`,
        description: [name, alias && model, directCapabilityLabel(info, images, tools)]
          .filter(Boolean)
          .join(' · '),
        favorite
      }))
    )
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
  const descriptor = (child: boolean): SessionOptionDescriptor => {
    const selected = child ? chat.selected?.subagent : chat.selected
    const current = key(selected)
    const available = !selected || choices.some((c) => c.value === current)
    const label = child
      ? t('chat.direct.child', 'Subagent')
      : t('chat.direct.main', 'Provider model')
    return {
      id: child ? CHILD : MAIN,
      description: chat.profiles.find((p) => p.id === selected?.id)?.name,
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
          ...choices
        ]
      }
    }
  }
  const main = descriptor(false)
  const rows =
    agent === 'claude' && chat.selected && main.kind.type === 'select' && main.kind.currentValue
      ? [main, descriptor(true)]
      : [main]
  if (chat.canSetEffort && chat.selected && chat.hideEffort) {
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
          ...directEfforts.map((value) => ({ value, label: say(value) }))
        ]
      }
    })
  }
  return rows
}
