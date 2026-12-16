import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import {
  DirectChatModel,
  DirectPolishModel,
  directModelPresentation,
  type ChatOverrides,
  type StagedPick
} from './direct-chat-model'
import {
  directChatPick,
  type DirectAgent,
  type DirectChat,
  type DirectSelection,
  type DirectProfilesApi
} from '../../../../../../shared/agent-accounts/direct-profiles'

export function NativeChatDirectProviderPicker({
  api,
  sessionId,
  agent,
  working,
  queued = false,
  visible,
  children
}: {
  api: Pick<DirectProfilesApi, 'chat' | 'onChatChanged' | 'onChanged'> &
    Partial<Pick<DirectProfilesApi, 'favorite'>>
  sessionId: string
  agent: DirectAgent
  working: boolean
  queued?: boolean
  visible: boolean
  children?: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [chat, setChat] = useState<DirectChat | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'load' | 'switch' | null>(null)
  const revision = useRef(0)
  const refresh = useCallback(() => {
    const request = ++revision.current
    void api.chat(sessionId, agent).then(
      (next) => {
        if (request !== revision.current) {
          return
        }
        setChat(next)
        setError((existing) => (existing === 'load' ? null : existing))
      },
      () => {
        if (request === revision.current) {
          setError('load')
        }
      }
    )
  }, [api, sessionId, agent])
  const firstTurn = useRef<'waiting' | 'working' | 'done'>('waiting')
  // First launch captures the tool default. Later turns keep that binding.
  useEffect(() => {
    if (firstTurn.current === 'done') {
      return
    }
    if (working) {
      firstTurn.current = 'working'
    } else if (firstTurn.current === 'working') {
      firstTurn.current = 'done'
      if (visible) {
        refresh()
      }
    }
  }, [working, visible, refresh])
  useEffect(() => {
    if (!visible) {
      return
    }
    refresh()
    const unsubscribeProfiles = api.onChanged?.(refresh)
    if (!unsubscribeProfiles) {
      window.addEventListener('orca-direct-profiles-changed', refresh)
    }
    window.addEventListener('focus', refresh)
    const unsubscribe = api.onChatChanged?.((id) => {
      if (id === sessionId) {
        refresh()
      }
    })
    return () => {
      unsubscribeProfiles?.()
      unsubscribe?.()
      revision.current += 1
      window.removeEventListener('orca-direct-profiles-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [visible, refresh, api, sessionId])
  const control = useMemo(() => {
    if (!chat) {
      return null
    }
    const { profiles, selected } = chat
    const fallback = t('accounts.direct.default', 'System default')
    async function select(
      picked: DirectSelection | null,
      child: boolean,
      override?: ChatOverrides,
      stage?: StagedPick
    ) {
      if (working || queued || busy) {
        return false
      }
      const current = stage ? stage.current : selected
      const { choice, destination, crossProvider } = directChatPick(current, picked, child)
      if (choice && override && !child) {
        if (choice.id === current?.id && choice.model === current.model) {
          Object.assign(choice, current)
        }
        Object.assign(choice, override)
      }
      const catalog = stage ? (chat?.availableProfiles ?? profiles) : profiles
      const target = catalog.find((p) => p.id === destination?.id)
      setBusy(true)
      setError(null)
      async function applySelection() {
        if (
          (stage && !current ? destination?.id !== selected?.id : crossProvider) &&
          !(await confirm({
            title: t('accounts.direct.switchLabel', 'Switch provider'),
            subtitle: target
              ? `${target.name} / ${destination?.model} · ${target.baseUrl}`
              : fallback,
            description: child
              ? t(
                  'accounts.direct.subagentNotice',
                  'Subagent tasks and conversation context may be sent to this provider.'
                )
              : current?.subagent
                ? t(
                    'accounts.direct.resetSubagent',
                    'The next message may send chat history to this provider. Subagents will follow the new main model.'
                  )
                : t(
                    'accounts.direct.chatHistoryNotice',
                    'The next message may send this conversation history to the selected provider.'
                  ),
            confirmLabel: t('accounts.direct.applyChatProvider', 'Apply selection'),
            initialFocus: 'cancel',
            surface: 'security'
          }))
        ) {
          return false
        }
        if (stage) {
          const saved = await stage.apply(choice)
          if (!saved) {
            setError('switch')
          }
          return saved
        }
        const updated = await api.chat(sessionId, agent, { expected: selected, choice })
        if (!updated) {
          setError('switch')
          return false
        }
        revision.current++
        setChat(updated)
        return true
      }
      return applySelection()
        .catch(() => {
          setError('switch')
          return false
        })
        .finally(() => setBusy(false))
    }
    return {
      chat,
      agent,
      ...directModelPresentation(chat, agent, t),
      favorite: api.favorite
        ? async (pick: DirectSelection, value: boolean) => {
            await api.favorite?.(pick.id, pick.model, value)
            if (!api.onChanged) {
              refresh()
            }
          }
        : undefined,
      queued,
      disabled: working || queued || busy,
      select
    }
  }, [chat, agent, working, queued, busy, t, api, sessionId, confirm, refresh])
  return (
    <DirectChatModel.Provider value={control}>
      {error ? (
        <div role="alert" className="px-3 py-1 text-xs text-destructive">
          {error === 'load'
            ? t('accounts.direct.loadChatError', 'Could not read this chat’s provider settings.')
            : t(
                'accounts.direct.chatError',
                'Could not switch providers. Wait for the chat to finish and check the provider settings.'
              )}
        </div>
      ) : null}
      <DirectPolishModel.Provider value={chat?.polish}>{children}</DirectPolishModel.Provider>
    </DirectChatModel.Provider>
  )
}
