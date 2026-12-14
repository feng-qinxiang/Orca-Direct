import { useEffect, useState, type ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { SettingsSearchableSelect } from '@/components/settings/form-controls/SettingsSearchableSelect'
import { DirectChatModel } from './direct-chat-model'
import {
  directAgents,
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
  visible,
  children
}: {
  api: Pick<DirectProfilesApi, 'chat'>
  sessionId: string
  agent: DirectAgent
  working: boolean
  visible: boolean
  children?: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [chat, setChat] = useState<DirectChat | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'load' | 'switch' | null>(null)
  useEffect(() => {
    if (!visible || busy) {
      return
    }
    let revision = 0
    function refresh() {
      const request = ++revision
      void api.chat(sessionId, agent).then(
        (next) => {
          if (request === revision) {
            setChat(next)
            setError((existing) => (existing === 'load' ? null : existing))
          }
        },
        () => {
          if (request === revision) {
            setError('load')
          }
        }
      )
    }
    refresh()
    window.addEventListener('orca-direct-profiles-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      revision++
      window.removeEventListener('orca-direct-profiles-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [api, sessionId, agent, visible, working, busy])
  const selected = chat?.selected
  const profiles = chat?.profiles ?? []
  const isMissing = (item?: DirectSelection | null) =>
    item && !profiles.some((p) => p.id === item.id && p.models.includes(item.model))
  const missing = isMissing(selected)
  const inherit = t('accounts.direct.inherit', 'Follow main model')
  const subagentLabel = t('accounts.direct.subagent', 'Subagent')
  const fallback = t('accounts.direct.default', 'System default')
  const unavailable = t('accounts.direct.unavailable', 'Unavailable · Choose again')
  async function select(value: string, child: boolean) {
    if (!chat || working || busy) {
      return
    }
    const split = value.indexOf(':')
    const picked =
      value === 'default' ? null : { id: value.slice(0, split), model: value.slice(split + 1) }
    const current = chat.selected
    const choice =
      child && current
        ? { ...current, subagent: picked ?? undefined }
        : picked && {
            ...picked,
            subagent: current?.id === picked.id ? current.subagent : undefined
          }
    const destination = child ? (choice?.subagent ?? choice) : choice
    const previous = child ? (current?.subagent ?? current) : current
    const target = profiles.find((p) => p.id === destination?.id)
    setBusy(true)
    setError(null)
    try {
      if (
        destination?.id !== previous?.id &&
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
        return
      }
      const updated = await api.chat(sessionId, agent, { expected: chat.selected, choice })
      if (!updated) {
        setError('switch')
      } else {
        setChat(updated)
        window.dispatchEvent(new Event('orca-direct-profiles-changed'))
      }
    } catch {
      setError('switch')
    } finally {
      setBusy(false)
    }
  }
  function picker(item: DirectSelection | null | undefined, child: boolean) {
    const absent = isMissing(item)
    return (
      <SettingsSearchableSelect
        compact
        ariaLabel={
          child
            ? subagentLabel
            : t('accounts.direct.chatProvider', 'Conversation provider and model')
        }
        searchPlaceholder={t('accounts.direct.search', 'Search providers or models')}
        value={absent ? 'missing' : item ? `${item.id}:${item.model}` : 'default'}
        groups={[
          {
            key: 'default',
            options: [
              { value: 'default', label: child ? inherit : fallback },
              ...(absent ? [{ value: 'missing', label: unavailable, disabled: true }] : [])
            ]
          },
          ...profiles.map((p) => ({
            key: p.id,
            heading: p.name,
            options: p.models.map((model) => ({
              value: `${p.id}:${model}`,
              label: `${p.name} / ${model}`
            }))
          }))
        ]}
        disabled={working || busy}
        onValueChange={(value) => void select(value, child)}
      />
    )
  }
  return (
    <DirectChatModel.Provider value={missing ? unavailable : (selected?.model ?? null)}>
      {profiles.length || selected ? (
        <>
          <div className="flex min-w-0 items-center gap-2 px-3 py-1 text-xs text-muted-foreground">
            {directAgents[agent].label}
            {picker(selected, false)}
          </div>
          {agent === 'claude' && selected && !missing && (
            <div className="flex min-w-0 items-center gap-2 px-3 py-1 text-xs text-muted-foreground">
              {subagentLabel}
              {picker(selected.subagent, true)}
            </div>
          )}
        </>
      ) : null}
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
      {children}
    </DirectChatModel.Provider>
  )
}
