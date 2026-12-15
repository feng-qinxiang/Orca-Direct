import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { DirectChatModel, DirectPolishModel } from './direct-chat-model'
import {
  directModelLabel,
  directEffort,
  directCapabilities,
  directModelSettings,
  type DirectChatEffort,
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
  api: Pick<DirectProfilesApi, 'chat' | 'onChatChanged'>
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
    window.addEventListener('orca-direct-profiles-changed', refresh)
    window.addEventListener('focus', refresh)
    const unsubscribe = api.onChatChanged?.((id) => {
      if (id === sessionId) {
        refresh()
      }
    })
    return () => {
      unsubscribe?.()
      revision.current += 1
      window.removeEventListener('orca-direct-profiles-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [visible, refresh, api, sessionId])
  const control = useMemo(() => {
    if (!chat || (!chat.profiles.length && !chat.selected)) {
      return null
    }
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
    const label = !selected
      ? fallback
      : !main || !display
        ? unavailable
        : profiles.some(
              (p) =>
                p !== main &&
                (p.models.includes(display) ||
                  (p.modelSettings && p.models.some((id) => directModelLabel(p, id) === display)))
            )
          ? `${display} · ${main.name}`
          : display
    const detail = [
      main && `${main.name} / ${selected.model}`,
      child &&
        `${t('accounts.direct.subagent', 'Subagent')}: ${provider(child)?.name ?? unavailable} / ${child.model}`
    ]
      .filter(Boolean)
      .join(' · ')
    async function select(
      picked: DirectSelection | null,
      child: boolean,
      override?: { effort?: DirectChatEffort }
    ) {
      if (working || queued || busy) {
        return false
      }
      const current = selected
      const { choice, destination, crossProvider } = directChatPick(current, picked, child)
      if (choice && override) {
        choice.effort = override.effort
      }
      const target = profiles.find((p) => p.id === destination?.id)
      setBusy(true)
      setError(null)
      try {
        if (
          crossProvider &&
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
        const updated = await api.chat(sessionId, agent, { expected: selected, choice })
        if (!updated) {
          setError('switch')
          return false
        }
        revision.current++
        setChat(updated)
        return true
      } catch {
        setError('switch')
        return false
      } finally {
        setBusy(false)
      }
    }
    return {
      chat,
      agent,
      label,
      detail,
      hideEffort,
      context: main
        ? directCapabilities(directModelSettings(main, selected.model)).context
        : undefined,
      setEffort:
        canSetEffort && selected
          ? (value?: DirectChatEffort) => select(selected, false, { effort: value })
          : undefined,
      effort,
      queued,
      disabled: working || queued || busy,
      select
    }
  }, [chat, agent, working, queued, busy, t, api, sessionId, confirm])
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
