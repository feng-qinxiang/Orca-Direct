import { mobileDirectControls, CHILD, EFFORT, DEFAULT, key } from './mobile-direct-controls'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import {
  directChatPick,
  directEffortLabel,
  directEfforts,
  type DirectAgent,
  type DirectChatSelection,
  type DirectPhoneChat
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import { callAgentSession } from '../../agent-session/mobile-structured-agent-session-rpc'

export type DirectTarget = {
  client: RpcClient
  sessionId: string
  agent: DirectAgent
  hostId: string
  generation?: number
}
export function useMobileDirectModels(
  target: DirectTarget | undefined,
  open: boolean,
  locked: boolean,
  home: () => void
) {
  const t = useMobileTranslation()
  const [data, setData] = useState<{
    target: DirectTarget
    chat: DirectPhoneChat | null
    catalog: boolean
  }>()
  const chat = data?.target === target ? data?.chat : null
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<{
    chat: DirectPhoneChat
    title: string
    child: boolean
    pick: ReturnType<typeof directChatPick>
  }>()
  const revision = useRef(0)
  const writing = useRef(false)
  const cache = useRef<{ version: string; profiles: DirectPhoneChat['profiles'] } | null>(null)
  const load = useCallback(
    async (catalog: boolean) => {
      if (!target || writing.current) {
        return
      }
      const { client, agent, sessionId } = target
      setData((previous) => (previous?.catalog ? { ...previous, catalog: false } : previous))
      const request = ++revision.current
      const cached = catalog ? cache.current : null
      try {
        const result = await callAgentSession<DirectPhoneChat | null>(
          client,
          'agentSession.directModels',
          { agent, sessionId, catalog, ...(cached && { knownCatalog: cached.version }) },
          undefined,
          { failWhenDisconnected: true }
        )
        if (request !== revision.current) {
          return
        }
        if (catalog && result?.catalogVersion) {
          const version = result.catalogVersion
          const profiles = cached?.version === version ? cached.profiles : result.profiles
          cache.current = { version, profiles }
          setData({ target, chat: { ...result, profiles }, catalog })
        } else {
          if (catalog || !result) {
            cache.current = null
          }
          setData({ target, chat: result, catalog })
        }
      } catch {
        if (request === revision.current) {
          setFailed(true)
        }
      }
    },
    [target]
  )
  const drawerOpen = useRef<boolean | undefined>(undefined)
  useEffect(() => {
    writing.current = false
    drawerOpen.current = undefined
    cache.current = null
    setSaving(false)
    setFailed(false)
    setPending(undefined)
    setData(undefined)
    return () => {
      revision.current++
    }
  }, [target])
  useEffect(() => {
    if (!target) {
      return
    }
    const initial = drawerOpen.current === undefined
    drawerOpen.current = open
    if (open || initial) {
      setFailed(false)
      void load(open)
    } else {
      setPending(undefined)
    }
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setPending(undefined)
        void load(open)
      }
    })
    return () => listener.remove()
  }, [open, target, load])
  const fallback = t('chat.direct.system', 'System default')
  const controls = useMemo(() => {
    return mobileDirectControls(chat, target?.agent, t, fallback)
  }, [chat, target, t, fallback])
  const disabled = locked || saving || !data?.catalog
  async function save(pick: ReturnType<typeof directChatPick>) {
    if (!target || !chat || disabled || writing.current) {
      return
    }
    const { client, sessionId, agent, generation } = target
    if (generation !== client.getGeneration?.() || client.getState() !== 'connected') {
      setFailed(true)
      return
    }
    const request = ++revision.current
    writing.current = true
    setPending(undefined)
    setSaving(true)
    setFailed(false)
    try {
      const result = await callAgentSession<DirectPhoneChat | null>(
        client,
        'agentSession.directModels',
        {
          sessionId,
          agent,
          catalog: false,
          change: { expected: chat.selected, choice: pick.choice, fence: chat.fence }
        },
        undefined,
        { failWhenDisconnected: true }
      )
      if (request !== revision.current) {
        return
      }
      if (!result) {
        throw new Error('Selection unavailable')
      }
      setData({ target, chat: { ...result, profiles: chat.profiles }, catalog: true })
    } catch {
      if (request !== revision.current) {
        return
      }
      setFailed(true)
      writing.current = false
      void load(!!drawerOpen.current)
    } finally {
      if (request === revision.current || !writing.current) {
        writing.current = false
        setSaving(false)
      }
    }
    if (drawerOpen.current) {
      home()
    }
  }
  function select(
    descriptor: SessionOptionDescriptor,
    value: SessionOptionValue,
    params?: Pick<DirectChatSelection, 'context' | 'fast' | 'effort'>
  ) {
    if (!chat || disabled || typeof value !== 'string') {
      return
    }
    if (descriptor.id === EFFORT && chat.selected && chat.canSetEffort) {
      const effort = directEfforts.find((level) => level === value)
      if (!effort && value !== DEFAULT) {
        return
      }
      const pick = directChatPick(chat.selected, chat.selected, false)
      if (pick.choice && chat.selected.effort !== effort) {
        pick.choice = { ...chat.selected, effort }
        void save(pick)
      } else {
        home()
      }
      return
    }
    const child = descriptor.id === CHILD
    const index = value.indexOf(':')
    const picked =
      value === DEFAULT ? null : { id: value.slice(0, index), model: value.slice(index + 1) }
    if (!params && value === key(child ? chat.selected?.subagent : chat.selected)) {
      home()
      return
    }
    const pick = directChatPick(chat.selected, picked, child)
    if (params && pick.choice && !child) {
      pick.choice = { ...pick.choice, ...params }
    }
    if (!pick.crossProvider) {
      void save(pick)
      return
    }
    const targetProfile = chat.profiles.find((p) => p.id === pick.destination?.id)
    if (pick.destination && !targetProfile) {
      return
    }
    setPending({
      chat,
      child,
      pick,
      title: targetProfile ? `${targetProfile.name} / ${pick.destination?.model}` : fallback
    })
  }
  const effort = chat?.selected?.effort ?? chat?.fixedEffort
  const effortLabel = effort && effort !== 'follow' ? directEffortLabel(effort) : undefined
  const notice = failed
    ? t('chat.direct.retry', 'Could not verify the selection. Reopen to check the current model.')
    : locked && chat
      ? t(
          'chat.direct.lock',
          'Finish the turn, resolve requests and clear the queue to switch providers.'
        )
      : chat?.hideEffort && !chat.canSetEffort
        ? effortLabel
          ? t('chat.direct.effort', 'Reasoning effort · {{level}}', {
              level: effortLabel
            })
          : t('chat.direct.auto', 'Effort set by provider')
        : undefined
  return {
    controls,
    chat,
    select,
    disabled,
    saving,
    notice,
    summary: chat?.selected && [controls[0]?.description, effortLabel].filter(Boolean).join(' · '),
    hideEffort: chat?.hideEffort || controls.some((d) => d.id === EFFORT),
    hideSpeed:
      (target?.agent === 'dsh' && !!chat?.selected) ||
      chat?.profiles
        .find((p) => p.id === chat.selected?.id)
        ?.models.find((m) => m.model === chat.selected?.model)?.canSetFast,
    selected: !!chat?.selected,
    confirmation:
      pending && pending.chat === chat && open
        ? {
            title: pending.title,
            child: pending.child,
            cancel: () => setPending(undefined),
            apply: () => void save(pending.pick)
          }
        : undefined
  }
}
