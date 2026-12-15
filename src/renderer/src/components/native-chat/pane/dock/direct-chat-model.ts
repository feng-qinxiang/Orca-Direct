import type {
  DirectAgent,
  DirectChat,
  DirectChatEffort,
  DirectModelSettings,
  DirectSelection
} from '../../../../../../shared/agent-accounts/direct-profiles'
import type { SessionOptionDescriptor } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { createContext } from 'react'

export type DirectModelControl = {
  chat: DirectChat
  agent: DirectAgent
  label: string
  detail: string
  hideEffort?: boolean
  context?: number
  setEffort?: (effort?: DirectChatEffort) => Promise<boolean>
  effort?: DirectModelSettings['effort']
  queued?: boolean
  disabled: boolean
  select: (picked: DirectSelection | null, child: boolean) => Promise<boolean>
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
