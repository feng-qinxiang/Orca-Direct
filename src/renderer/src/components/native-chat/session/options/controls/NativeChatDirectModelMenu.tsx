import { useMemo, useState, type ReactNode } from 'react'
import { Plus, SlidersHorizontal, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  directAgentIds,
  directAgents,
  directModelLabel,
  type DirectAgent
} from '../../../../../../../shared/agent-accounts/direct-profiles'
import { listAgentPickerEntries } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { directToolProfiles, type DirectModelControl } from '../../../pane/dock/direct-chat-model'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { useHarnessSwitcherEntries } from './use-harness-switcher-entries'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { HarnessPendingSwitchNotice } from './HarnessPendingSwitchNotice'
import { DirectModelList } from './DirectModelList'

type Agent = AgentPickerEntry['agent']
function RailButton({
  label,
  active,
  children,
  click,
  disabled
}: {
  label: string
  active?: boolean
  children: ReactNode
  click: () => void
  disabled?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={active ? 'secondary' : 'ghost-inset'}
          size="icon-sm"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          className="relative"
          onClick={click}
        >
          {active && <span className="absolute left-0 h-5 w-0.5 rounded-full bg-theme-accent" />}
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

type RailProps = {
  agent: DirectAgent
  active?: Agent
  onPick: (agent: Agent) => void
  disabled: boolean
  entries?: AgentPickerEntry[]
  preferred: ReadonlySet<string>
}
function ToolRail({ agent, active, entries, onPick, disabled, preferred }: RailProps) {
  return (
    <>
      <RailButton
        active={active === agent}
        label={directAgents[agent].label}
        click={() => onPick(agent)}
      >
        <AgentVariantIcon agent={agent} size={18} />
      </RailButton>
      {listAgentPickerEntries(entries ?? [], '')
        .filter((entry) => entry.agent !== agent && entry.surfaces.includes('chat'))
        .sort((a, b) => Number(preferred.has(b.agent)) - Number(preferred.has(a.agent)))
        .map((entry) => (
          <RailButton
            key={entry.agent}
            disabled={disabled}
            active={active === entry.agent}
            label={entry.label}
            click={() => onPick(entry.agent)}
          >
            <AgentVariantIcon agent={entry.agent} size={18} />
          </RailButton>
        ))}
    </>
  )
}
function ObservedToolRail({
  harness,
  ...props
}: RailProps & { harness: NativeChatHarnessSwitchControl }) {
  const entries = useHarnessSwitcherEntries(harness, props.agent)
  return <ToolRail {...props} entries={entries} />
}

export function NativeChatDirectModelMenu({
  control,
  children,
  options,
  onPicked,
  onNotePick,
  onNative,
  switcher,
  nativeAvailable,
  nativeRequest,
  harness
}: {
  control: DirectModelControl
  children: ReactNode
  options: ReactNode
  onPicked: () => void
  onNotePick: () => void
  onNative?: () => void
  nativeAvailable: boolean
  nativeRequest: boolean
  harness?: NativeChatHarnessSwitchControl | null
  switcher: (agent: Agent) => ReactNode
}) {
  const t = useTranslate()
  const staged = harness?.pickedTargetSelection
  const [tab, setTab] = useState<'native' | 'main' | 'child'>(
    nativeRequest || staged?.direct === null ? 'native' : 'main'
  )
  const pending = harness?.pendingSwitch?.agent
  const [browsed, setBrowsed] = useState<Agent>()
  const [previousPending, setPreviousPending] = useState(pending)
  if (pending !== previousPending) {
    setPreviousPending(pending)
    setBrowsed(undefined)
    setTab(staged?.direct === null ? 'native' : 'main')
  }
  const active = browsed ?? (isTuiAgent(pending) ? pending : control.agent)
  const other = harness && !harness.unavailable && active !== control.agent ? active : null
  const [favorites, setFavorites] = useState(false)
  const tool = directAgentIds.find((id) => id === other)
  const profiles = useMemo(
    () => (tool ? directToolProfiles(control.chat, tool) : control.chat.profiles),
    [control.chat, tool]
  )
  const selected = other
    ? staged?.agent === other
      ? (staged.direct ?? null)
      : null
    : control.chat.selected
  const showChild = !other && control.agent === 'claude' && !!selected && !!control.provider
  const native = other ? !!tool : !pending && nativeAvailable && !selected
  const child = tab === 'child' && showChild
  const current = child ? selected?.subagent : selected
  const missing =
    !!current && !profiles.some((p) => p.id === current.id && p.models.includes(current.model))
  const nativeTab = native && (tab === 'native' || profiles.length === 0)
  function manage(add = false) {
    onPicked()
    const store = useAppStore.getState()
    store.openSettingsTarget({
      pane: 'accounts',
      repoId: null,
      sectionId: add ? 'accounts-direct-add' : 'accounts-direct'
    })
    store.openSettingsPage()
  }
  const preferred = useMemo(
    () =>
      new Set(
        (control.chat.availableProfiles ?? control.chat.profiles)
          .filter((p) => !p.disabled)
          .flatMap((p) => p.agents)
      ),
    [control.chat]
  )
  const rail = {
    preferred,
    agent: control.agent,
    active: favorites ? undefined : active,
    disabled: control.disabled || !!harness?.unavailable,
    onPick: (agent: Agent) => {
      setBrowsed(agent)
      setFavorites(false)
      setTab('main')
    }
  }
  const currentControl: DirectModelControl =
    tool && harness
      ? {
          ...control,
          agent: tool,
          chat: { selected, profiles },
          select: (picked, _, override) =>
            control.select(picked, false, override, {
              current: selected,
              apply: async (choice) => {
                const site =
                  choice &&
                  profiles.find((p) => p.id === choice.id && p.models.includes(choice.model))
                if (!site || !choice) {
                  return false
                }
                const { id, model, effort, context, fast } = choice
                return harness.switchTo(tool, { model }, directModelLabel(site, model), {
                  id,
                  model,
                  ...(effort && { effort }),
                  ...(context !== undefined && { context }),
                  ...(fast !== undefined && { fast })
                })
              }
            })
        }
      : pending
        ? { ...control, disabled: true }
        : control
  return (
    <div
      className="@container/picker flex h-[min(26rem,var(--radix-popover-content-available-height))] min-h-0"
      data-direct-picker=""
      data-native={!other && nativeTab}
    >
      <div className="scrollbar-sleek flex shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border px-1 py-1.5 text-muted-foreground">
        <RailButton
          label={t('directPicker.favorites', 'Favorites')}
          active={favorites}
          disabled={!!other && (!tool || !profiles.length)}
          click={() => {
            setFavorites(!favorites)
            if (nativeTab) {
              setTab('main')
            }
          }}
        >
          <Star className={favorites ? 'size-4 fill-current' : 'size-4'} />
        </RailButton>
        <div className="my-0.5 w-7 border-b border-border" />
        {harness && !harness.entries ? (
          <ObservedToolRail {...rail} harness={harness} />
        ) : (
          <ToolRail {...rail} entries={harness?.entries} />
        )}
        <div className="mt-auto" />
        <RailButton label={t('accounts.direct.add', 'Add provider')} click={() => manage(true)}>
          <Plus className="size-4" />
        </RailButton>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {missing && (
          <p role="status" className="border-b border-border px-3 py-2 text-xs text-destructive">
            {t(
              'directPicker.missing',
              'The provider or model is disabled or unavailable. Choose another model.'
            )}
          </p>
        )}
        {control.queued && (
          <p role="status" className="px-3 py-1 text-xs text-muted-foreground">
            {t(
              'accounts.direct.queueHold',
              'Send or remove queued messages before switching models.'
            )}
          </p>
        )}
        {other && (!tool || nativeTab) ? (
          switcher(other)
        ) : nativeTab ? (
          <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto @[34rem]/picker:flex-row">
            <div className="min-w-0 flex-1">{children}</div>
            <div className="min-w-0 border-border @[34rem]/picker:w-48 @[34rem]/picker:border-l">
              {options}
            </div>
          </div>
        ) : (
          <DirectModelList
            key={`${active}:${child}:${favorites}`}
            control={currentControl}
            child={child}
            favorites={favorites}
            options={other || pending ? null : options}
            onPicked={onPicked}
          />
        )}
        {harness && pending && (
          <HarnessPendingSwitchNotice harnessSwitch={harness} onNotePick={onNotePick} />
        )}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-border px-1.5 py-1 text-muted-foreground">
          <Button type="button" variant="ghost-inset" size="xs" onClick={() => manage()}>
            <SlidersHorizontal className="size-3.5" />
            {t('directPicker.manage', 'Manage models')}
          </Button>
          {!other && !pending && showChild && (
            <Button
              type="button"
              variant="ghost-inset"
              size="xs"
              aria-pressed={child}
              onClick={() => setTab(child ? 'main' : 'child')}
            >
              {child
                ? t('directPicker.main', 'Main model')
                : t('accounts.direct.subagent', 'Subagent')}
            </Button>
          )}
          {native && profiles.length > 0 && (
            <Button
              type="button"
              variant="ghost-inset"
              size="xs"
              onClick={() => {
                setTab(nativeTab ? 'main' : 'native')
                setFavorites(false)
                if (!nativeTab && !other) {
                  onNative?.()
                }
              }}
            >
              {nativeTab
                ? t('accounts.direct.providerTab', 'Providers')
                : t('accounts.direct.default', 'System default')}
            </Button>
          )}
          {!other && !pending && (child || selected) && (
            <Button
              type="button"
              variant="ghost-inset"
              size="xs"
              disabled={control.disabled}
              onClick={() => {
                void control.select(null, child).then((saved) => saved && onPicked())
              }}
            >
              {child
                ? t('accounts.direct.inherit', 'Follow main model')
                : t('accounts.direct.default', 'System default')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
