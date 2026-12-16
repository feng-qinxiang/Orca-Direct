import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { DirectChatModel } from '../../../pane/dock/direct-chat-model'
import { directAgentIds } from '../../../../../../../shared/agent-accounts/direct-profiles'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeEnvironmentById } from '@/runtime/hosts/runtime-environment-catalog-index'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { useAppStore } from '@/store/index'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { isAgentCliUpdateAgent } from '../../../../../../../shared/agent-launch/installation/agent-cli-update'
import { isRemoteServerOlderThanClientVersion } from '../../../../../../../shared/remote-runtime/host-updates/remote-server-version-skew'
import {
  AgentLaunchPickerDropdown,
  type AgentLaunchPickerDropdownProps,
  type AgentLaunchPickerDropdownPick
} from '../../../../agent/AgentLaunchPickerDropdown'
import { AgentLaunchPickerPane } from '../../../../agent/AgentLaunchPickerPane'
import { useAgentPickerRailPane } from '../../../../agent/AgentPickerAgentRail'
import { retryAgentPickerCatalog } from '../../../../agent/agent-launch-picker-acquisition'
import { useAgentPickerDraftScope } from '../../../../agent/agent-launch-picker-drafts'
import { agentLaunchSetupShownChoices } from '../../../../agent/agent-launch-setup-state'
import { agentPickerOpeningAgent } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { agentPickerEffectiveChoices } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-effective-choices'
import type {
  SessionOptionDescriptor,
  SessionOptionsCliUpdate,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  sessionOptionsCliUpdateFromView,
  useNativeChatCliUpdate
} from '../../../host-access/native-chat-cli-update'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { HarnessPendingSwitchNotice } from './HarnessPendingSwitchNotice'
import {
  NativeChatModelCliUpdatePrompt,
  resolveModelCliUpdatePrompt
} from './NativeChatModelCliUpdatePrompt'
import { useHarnessSwitcherEntries } from './use-harness-switcher-entries'
import {
  buildHarnessSwitcherChatEntries,
  harnessSwitcherValue,
  liveHarnessPick,
  switchModelLabel,
  switchOptionsFromChoices
} from './native-chat-harness-switcher-options'

type Agent = AgentPickerEntry['agent']
export type InitialAgent = Agent

let cachedClientAppVersion: string | null = null
let clientAppVersionPromise: Promise<string | null> | null = null

function readClientAppVersionOnce(): Promise<string | null> {
  if (cachedClientAppVersion !== null) {
    return Promise.resolve(cachedClientAppVersion)
  }
  clientAppVersionPromise ??= Promise.resolve(window.api?.updater?.getVersion?.())
    .then((version) => {
      const trimmed = typeof version === 'string' ? version.trim() : ''
      cachedClientAppVersion = trimmed || null
      return cachedClientAppVersion
    })
    .catch(() => null)
    .finally(() => {
      clientAppVersionPromise = null
    })
  return clientAppVersionPromise
}

function useClientAppVersion(enabled: boolean): string | null {
  const [version, setVersion] = useState<string | null>(() => cachedClientAppVersion)
  useEffect(() => {
    if (!enabled || cachedClientAppVersion !== null) {
      return
    }
    let cancelled = false
    void readClientAppVersionOnce().then((resolved) => {
      if (!cancelled && resolved !== null) {
        setVersion(resolved)
      }
    })
    return () => {
      cancelled = true
    }
  }, [enabled])
  return cachedClientAppVersion ?? version
}

export function resetClientAppVersionForTests(): void {
  cachedClientAppVersion = null
  clientAppVersionPromise = null
}

type NativeChatHarnessSwitcherPopoverProps = {
  locked?: boolean
  initialAgent?: Agent
  harnessSwitch: NativeChatHarnessSwitchControl
  model: SessionOptionDescriptor
  options: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  cliUpdate?: SessionOptionsCliUpdate
  onActiveCliUpdated?: () => void
  onSetOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onClose: () => void
  onNotePick: () => void
}

function HarnessSwitcherBody({
  entries,
  harnessSwitch,
  model,
  options,
  pendingIds,
  cliUpdate,
  onActiveCliUpdated,
  onSetOption,
  onClose,
  onNotePick,
  paneAgent,
  initialAgent,
  locked,
  onPaneChange
}: NativeChatHarnessSwitcherPopoverProps & {
  entries: AgentPickerEntry[]
  paneAgent: Agent | undefined
  onPaneChange: (agent: Agent) => void
}): React.JSX.Element {
  const t = useTranslate()
  const draftScope = useAgentPickerDraftScope()
  const { activeAgent, selectedAgent, pickedTargetSelection, unavailable, target } = harnessSwitch
  const [searchQuery, setSearchQuery] = useState('')
  const hostName = useAppStateValue((state) =>
    unavailable
      ? runtimeEnvironmentById(state.runtimeEnvironments, unavailable.environmentId)?.name.trim() ||
        null
      : null
  )
  const needHostVersion = unavailable?.reason === 'host-unsupported'
  const hostAppVersion = useRuntimeHostStatusViewSelector(
    needHostVersion ? unavailable.environmentId : null,
    (entry) => entry?.status?.appVersion?.trim() || entry?.appVersion?.trim() || null
  )
  const clientAppVersion = useClientAppVersion(needHostVersion && hostAppVersion !== null)
  const hostOutdated =
    needHostVersion && isRemoteServerOlderThanClientVersion(hostAppVersion, clientAppVersion)
  const lockReason = useMemo(() => {
    if (!unavailable) {
      return null
    }
    const host = hostName || t('components.native-chat.harnessSwitch.thisServer', 'this server')
    if (unavailable.reason === 'host-unreachable') {
      return t(
        'components.native-chat.harnessSwitch.hostUnreachable',
        "Can't reach {{host}}, so agents can't be switched right now",
        { host }
      )
    }
    if (hostOutdated) {
      return t(
        'components.native-chat.harnessSwitch.updateHostToSwitchAgents',
        'Switching needs a newer version on {{host}}',
        { host }
      )
    }
    return hostName
      ? t('components.native-chat.harnessSwitch.hostOff', "{{host}} can't switch agents yet", {
          host: hostName
        })
      : t('components.native-chat.harnessSwitch.serverOff', "This server can't switch agents yet")
  }, [hostName, hostOutdated, unavailable, t])
  const agentDisabledReason = useMemo(
    () =>
      lockReason
        ? (entry: AgentPickerEntry) => (entry.agent === activeAgent ? null : lockReason)
        : undefined,
    [activeAgent, lockReason]
  )
  const live = useMemo(() => [model, ...options], [model, options])
  const effort = options.find((row) => row.id === 'effort')
  const effortLevel =
    effort?.kind.type === 'select' && effort.valueSource !== 'unknown'
      ? effort.kind.currentValue
      : undefined
  const direct = useContext(DirectChatModel)
  const pinned = Boolean(direct?.chat.selected)
  const chatEntries = useMemo(
    () =>
      buildHarnessSwitcherChatEntries(
        pinned
          ? entries.map((entry) =>
              entry.agent === activeAgent ? { ...entry, catalog: { origin: 'unknown' } } : entry
            )
          : entries,
        activeAgent,
        selectedAgent,
        effortLevel,
        model,
        options
      ),
    [entries, activeAgent, selectedAgent, effortLevel, model, options, pinned]
  )
  const lastSwitch = useRef(Promise.resolve(true))
  const close = () => void lastSwitch.current.then((saved) => saved && onClose())
  const openingAgent = agentPickerOpeningAgent(
    chatEntries,
    isTuiAgent(selectedAgent) ? selectedAgent : null,
    isTuiAgent(activeAgent) ? activeAgent : undefined
  )
  const displayedAgent = paneAgent ?? openingAgent ?? activeAgent
  useEffect(() => {
    if (target && isAgentCliUpdateAgent(displayedAgent)) {
      void useAppStore
        .getState()
        .checkAgentCliUpdatesOnOpen(target, { agents: [displayedAgent], refreshModelList: true })
    }
  }, [target, displayedAgent])
  const displayedEntry = chatEntries.find((entry) => entry.agent === displayedAgent)
  const displayedOwnerKey = displayedEntry?.ownerKey
  const onDisplayedCliUpdated = useCallback(() => {
    if (displayedAgent === activeAgent) {
      onActiveCliUpdated?.()
    }
    if (target) {
      forgetHostModelCatalogSnapshots(target, [displayedAgent])
    }
    if (displayedOwnerKey) {
      retryAgentPickerCatalog(displayedOwnerKey, displayedAgent, true)
    }
  }, [activeAgent, displayedAgent, displayedOwnerKey, onActiveCliUpdated, target])
  const paneCliUpdateView = useNativeChatCliUpdate(target, displayedAgent, onDisplayedCliUpdated)
  const displayedCliUpdate = useMemo(() => {
    const resolved = sessionOptionsCliUpdateFromView(paneCliUpdateView)
    return displayedAgent === activeAgent ? (resolved ?? cliUpdate) : resolved
  }, [paneCliUpdateView, displayedAgent, activeAgent, cliUpdate])
  const listedModelIds = useMemo(() => {
    const ids = new Set<string>()
    if (displayedEntry && displayedEntry.catalog.origin !== 'unknown') {
      displayedEntry.catalog.models.forEach((row) => ids.add(row.id))
    }
    if (displayedAgent === activeAgent && model.kind.type === 'select') {
      model.kind.choices.forEach((choice) => ids.add(choice.value))
    }
    return ids
  }, [displayedEntry, displayedAgent, activeAgent, model])
  const promptMatch = useMemo(
    () => resolveModelCliUpdatePrompt(displayedCliUpdate, listedModelIds, searchQuery),
    [displayedCliUpdate, listedModelIds, searchQuery]
  )
  const value = useMemo(
    () => harnessSwitcherValue(pickedTargetSelection, activeAgent, live),
    [pickedTargetSelection, activeAgent, live]
  )
  const writing = !!locked || live.some((row) => pendingIds.has(row.id))
  const pick: AgentLaunchPickerDropdownPick = (agent, draft, entry) => {
    if (writing) {
      return
    }
    onNotePick()
    const chat = draft && { ...draft, surface: 'chat' as const }
    if (agent !== activeAgent) {
      const choices = chat && entry ? agentLaunchSetupShownChoices(entry, chat) : chat?.choices
      const picked = choices ? switchOptionsFromChoices(choices) : undefined
      const label = entry && choices ? switchModelLabel(entry, choices) : undefined
      lastSwitch.current =
        direct && initialAgent && directAgentIds.some((id) => id === agent)
          ? direct.select(null, false, undefined, {
              current: pickedTargetSelection?.direct ?? null,
              apply: () => harnessSwitch.switchTo(agent, picked, label, null)
            })
          : harnessSwitch.switchTo(agent, picked, label)
      return
    }
    const choices = chat && entry ? agentPickerEffectiveChoices(entry, chat) : chat?.choices
    const picked = choices ? switchOptionsFromChoices(choices) : undefined
    const writes = liveHarnessPick(picked, live)
    lastSwitch.current = harnessSwitch.switchTo(agent).then((saved) => {
      if (saved) {
        writes.forEach(([row, next]) => onSetOption(row, next))
      }
      return saved
    })
  }
  const picker: AgentLaunchPickerDropdownProps = {
    entries: chatEntries,
    agent: isTuiAgent(selectedAgent) ? selectedAgent : null,
    keptAgent: isTuiAgent(activeAgent) ? activeAgent : undefined,
    value,
    draftScope,
    disabled: harnessSwitch.switching || writing,
    selectAgentOnTab: true,
    browseOnTab: true,
    inPopover: true,
    effortDefault: false,
    agentDisabledReason,
    onPaneChange,
    onSearchQueryChange: setSearchQuery,
    suppressEmptySearch: promptMatch !== null,
    modelListHeader:
      displayedCliUpdate && promptMatch ? (
        <NativeChatModelCliUpdatePrompt
          match={promptMatch}
          cliUpdate={displayedCliUpdate}
          density="switcher"
        />
      ) : null,
    onPick: pick,
    onClose: close
  }
  if (initialAgent) {
    return displayedEntry && displayedEntry.agent === initialAgent && !lockReason ? (
      <DirectToolPane {...picker} entry={displayedEntry} onSearchQueryChange={setSearchQuery} />
    ) : (
      <p role="status" className="flex-1 p-3 text-xs text-muted-foreground">
        {lockReason ?? t('agentPicker.catalogLoading', 'Loading models…')}
      </p>
    )
  }
  return (
    <AgentLaunchPickerDropdown
      {...picker}
      variant="switcher"
      footer={
        <>
          <HarnessPendingSwitchNotice harnessSwitch={harnessSwitch} onNotePick={onNotePick} />
          {lockReason ? (
            <div
              role="status"
              className="shrink-0 border-t border-border px-2.5 py-1.5 text-xs text-muted-foreground"
            >
              {lockReason}
            </div>
          ) : null}
        </>
      }
    />
  )
}

function focusToolSearch(input: HTMLInputElement | null) {
  input?.focus({ preventScroll: true })
}

function DirectToolPane(
  props: AgentLaunchPickerDropdownProps & {
    entry: AgentPickerEntry
    onSearchQueryChange: (query: string) => void
  }
) {
  const { searchRef, paneRef, frame, searchSlot, sideSlot, sideRef } = useAgentPickerRailPane()
  return (
    <div
      className="flex min-h-0 flex-1 flex-col @[34rem]/picker:flex-row"
      data-direct-tool={props.entry.agent}
    >
      <div className="scrollbar-sleek flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <div ref={searchRef} className="shrink-0" />
        <div
          ref={paneRef}
          data-agent-launch-setup=""
          className="min-h-20 flex-1 [&_[cmdk-list]]:min-h-0 [&_[cmdk-list]]:max-h-none [&_[cmdk-list]]:flex-1"
        />
        <AgentLaunchPickerPane
          {...props}
          entries={[props.entry]}
          onShowAgent={props.onPaneChange}
          onSearchMatches={() => {}}
          searchInputRef={focusToolSearch}
          frame={frame}
          searchSlot={searchSlot}
          effortSlot={sideSlot}
          scoped
        />
      </div>
      <div
        ref={sideRef}
        className="flex max-h-[45%] shrink-0 flex-col border-t border-border @[34rem]/picker:max-h-none @[34rem]/picker:w-48 @[34rem]/picker:border-t-0 @[34rem]/picker:border-l"
      >
        <div className="hidden border-b border-border px-3 py-2 text-sm font-medium @[34rem]/picker:block">
          {props.entry.label}
        </div>
      </div>
    </div>
  )
}

function ObservedHarnessSwitcherBody(
  props: NativeChatHarnessSwitcherPopoverProps & {
    paneAgent: Agent | undefined
    onPaneChange: (agent: Agent) => void
  }
): React.JSX.Element {
  const entries = useHarnessSwitcherEntries(props.harnessSwitch, props.paneAgent)
  return <HarnessSwitcherBody {...props} entries={entries} />
}

export function NativeChatHarnessSwitcherPopover(
  props: NativeChatHarnessSwitcherPopoverProps
): React.JSX.Element {
  const [paneAgent, setPaneAgent] = useState<Agent | undefined>(props.initialAgent)
  const body = { ...props, paneAgent, onPaneChange: setPaneAgent }
  return props.harnessSwitch.entries ? (
    <HarnessSwitcherBody {...body} entries={props.harnessSwitch.entries} />
  ) : (
    <ObservedHarnessSwitcherBody {...body} />
  )
}
