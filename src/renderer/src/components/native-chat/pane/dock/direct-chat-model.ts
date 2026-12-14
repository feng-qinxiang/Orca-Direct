import type { SessionOptionDescriptor } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { createContext } from 'react'

export const DirectChatModel = createContext<string | null>(null)

export function pinnedModel(
  { id, label }: SessionOptionDescriptor,
  value: string
): SessionOptionDescriptor {
  return {
    id,
    label,
    category: 'model',
    transport: 'agent-session',
    kind: { type: 'select', currentValue: value, choices: [{ value, label: value }] },
    settable: false,
    valueSource: 'default'
  }
}
