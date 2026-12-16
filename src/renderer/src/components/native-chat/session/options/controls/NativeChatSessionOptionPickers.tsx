import { DirectChatModel, stagedModel, pinnedModel } from '../../../pane/dock/direct-chat-model'
import { memo, useContext, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { sortNativeChatSessionOptions } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-snapshot'
import {
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor,
  type SessionOptionsCliUpdate,
  type SessionOptionsSurface,
  type SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatModelPillLabel,
  nativeChatOptionValuesLabel,
  nativeChatSessionOptionActionLabel,
  nativeChatSessionChoiceLabel,
  selectedNativeChatChoice,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'
import { ChatEffortPicker, ChatModelOptions } from './ChatEffortPicker'
import { NativeChatDirectModelMenu } from './NativeChatDirectModelMenu'
import {
  type PendingPick,
  withPendingValue,
  runSessionOptionSurfaceCall
} from './native-chat-session-option-surface-call'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'
import { NativeChatSessionOptionWriteGroup } from './NativeChatSessionOptionWriteGroup'
import {
  ChatAgentTrigger,
  useSwitchHint,
  ChatPickerPanel,
  NativeChatSessionOptionPickerTrigger
} from './NativeChatSessionOptionPickerTrigger'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import {
  NativeChatHarnessSwitcherPopover,
  type InitialAgent
} from './NativeChatHarnessSwitcherPopover'
import {
  harnessSwitchOptionsLabel,
  sessionOptionTriggerCopy
} from './native-chat-harness-switcher-options'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { isAgentSessionProviderSwitchReleased } from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import { useNativeChatViewGuard } from '../../../pane/ownership/native-chat-view-memory'

export type NativeChatSessionOptionPickersProps = {
  surface: SessionOptionsSurface | null
  snapshot: SessionOptionDescriptor[]
  isWorking: boolean
  pickerRequest?: NativeChatOptionPickerRequest | null
  focusComposer?: () => void
  harnessSwitch?: NativeChatHarnessSwitchControl | null
  /** Fixtures only: open the popover on initial mount. */
  defaultOpen?: boolean
}

const NO_PENDING_PICKS: ReadonlyMap<string, PendingPick> = new Map()

function SessionOptionPopover(props: {
  demandModelCatalog?: () => void
  checkCliUpdate?: () => void
  cliUpdate?: SessionOptionsCliUpdate
  model: SessionOptionDescriptor
  nativeAvailable: boolean
  options: readonly SessionOptionDescriptor[]
  isWorking: boolean
  pendingIds: ReadonlySet<string>
  request: NativeChatOptionPickerRequest | null
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (descriptor: SessionOptionDescriptor) => void
  focusComposer?: () => void
  harnessSwitch?: NativeChatHarnessSwitchControl | null
  defaultOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { model, options, pendingIds, demandModelCatalog, checkCliUpdate } = props
  const harnessSwitch = isAgentSessionProviderSwitchReleased() ? props.harnessSwitch : null
  const direct = useContext(DirectChatModel)
  const canOpen =
    Boolean(direct || harnessSwitch) ||
    [model, ...options].some(
      (descriptor) =>
        descriptor.settable &&
        !pendingIds.has(descriptor.id) &&
        (!props.isWorking || descriptor.transport === 'agent-session')
    )
  const [pane, setPane] = useState<'agent' | 'model' | null>(props.defaultOpen ? 'agent' : null)
  const open = pane !== null
  const agentPane = pane === 'agent' && !!harnessSwitch
  const [seenRequest, setSeenRequest] = useState<NativeChatOptionPickerRequest | null>(null)
  const [requestedOptionId, setRequestedOptionId] = useState<string | null>(null)
  if (props.request !== seenRequest) {
    setSeenRequest(props.request)
    if (props.request && canOpen) {
      setPane('model')
      setRequestedOptionId(props.request.id === model.id ? null : props.request.id)
    }
  }
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open && !wasOpen.current && !direct?.chat.selected) {
      demandModelCatalog?.()
      if (!harnessSwitch) {
        checkCliUpdate?.()
      }
    }
    wasOpen.current = open
  }, [open, demandModelCatalog, checkCliUpdate, harnessSwitch, direct])
  const agentFocus = useNativeChatPickerFocusReturn(props.focusComposer)
  const modelFocus = useNativeChatPickerFocusReturn(props.focusComposer)
  const focusReturn = agentPane ? agentFocus : modelFocus
  const modelTitle = t('components.native-chat.composer.model', 'Model')
  const liveModelLabel = direct?.chat.selected ? direct.label : nativeChatModelPillLabel(model, say)
  const effort = options.find((option) => option.id === 'effort')
  const effortChoice =
    effort && effort.valueSource !== 'unknown' ? selectedNativeChatChoice(effort) : null
  const knownModel = model.valueSource !== 'unknown' && selectedNativeChatChoice(model)
  const pendingSwitch = harnessSwitch?.pendingSwitch ?? null
  const queuedSwitch = harnessSwitch?.queuedSwitch
  const shownAgent = harnessSwitch?.selectedAgent ?? null
  const shownAgentLabel = shownAgent ? structuredAgentLabel(shownAgent) : null
  const staged = stagedModel(direct, harnessSwitch?.pickedTargetSelection, t)
  const modelLabel =
    staged?.label ??
    harnessSwitch?.targetModelLabel ??
    harnessSwitch?.pickedTargetSelection?.options?.model ??
    (pendingSwitch ? (pendingSwitch.model ?? shownAgentLabel ?? liveModelLabel) : liveModelLabel)
  const other = options.filter((row) => row !== effort)
  const liveOptionsLabel = nativeChatOptionValuesLabel(other, say)
  const optionsLabel = staged ? '' : harnessSwitchOptionsLabel(pendingSwitch, liveOptionsLabel, say)
  const effortLabel = effortChoice && nativeChatSessionChoiceLabel(effortChoice, say, 'effort')
  const pendingSwitchHint = useSwitchHint(harnessSwitch)
  const copy = sessionOptionTriggerCopy(
    Boolean(harnessSwitch),
    modelLabel,
    optionsLabel,
    shownAgentLabel,
    Boolean(knownModel),
    pendingSwitch,
    pendingSwitchHint,
    effortLabel,
    modelTitle,
    say('sessionOptions'),
    t,
    say
  )
  const modelReason = nativeChatSessionOptionDisabledReason(model.disabledReason, say)
  const optionsReason =
    options.length > 0 && options.every((descriptor) => !descriptor.settable)
      ? nativeChatSessionOptionDisabledReason(options[0]?.disabledReason, say)
      : null

  const set = (descriptor: SessionOptionDescriptor, value: SessionOptionValue): void => {
    if (pendingIds.has(descriptor.id)) {
      return
    }
    focusReturn.notePick()
    if (
      descriptor.valueSource === 'unknown' ||
      descriptor.valueSource === 'default' ||
      (descriptor.fallbackModel ?? descriptor.kind.currentValue) !== value
    ) {
      props.onSet(descriptor, value)
    }
  }
  const act = (descriptor: SessionOptionDescriptor): void => {
    if (pendingIds.has(descriptor.id)) {
      return
    }
    if (descriptor.action?.type !== 'agent-picker') {
      focusReturn.notePick()
    }
    setPane(null)
    props.onAction(descriptor)
  }

  const locked = props.isWorking || pendingIds.size > 0 || !!harnessSwitch?.switching
  const optionRows = (
    <ChatModelOptions
      panel={!!direct}
      options={options}
      shownReason={model.settable ? null : modelReason}
      pendingIds={pendingIds}
      onSet={set}
      onAction={act}
    />
  )
  const switcher = (initialAgent?: InitialAgent) =>
    harnessSwitch && open ? (
      <NativeChatHarnessSwitcherPopover
        key={initialAgent}
        harnessSwitch={harnessSwitch}
        initialAgent={initialAgent}
        locked={!!initialAgent && (locked || !!direct?.disabled || !!queuedSwitch)}
        model={model}
        options={options}
        pendingIds={pendingIds}
        cliUpdate={props.cliUpdate}
        onActiveCliUpdated={demandModelCatalog}
        onSetOption={set}
        onClose={() => setPane(null)}
        onNotePick={focusReturn.notePick}
      />
    ) : null
  const nativeMenu =
    !direct && harnessSwitch && (agentPane || pendingSwitch || queuedSwitch) ? (
      switcher()
    ) : (
      <>
        {model.kind.type === 'select' && !model.action ? (
          <NativeChatModelCombobox
            choices={model.kind.choices}
            currentValue={model.fallbackModel ?? model.kind.currentValue}
            readOnly={!model.settable}
            readOnlyReason={modelReason}
            busy={pendingIds.has(model.id)}
            onSelect={(value) => set(model, value)}
            cliUpdate={props.cliUpdate}
          />
        ) : (
          <NativeChatSessionOptionWriteGroup
            busy={pendingIds.has(model.id)}
            className="flex flex-col p-1"
          >
            {modelReason && !model.settable ? (
              <div className="px-2 py-1 text-xs text-muted-foreground">{modelReason}</div>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={!model.settable}
              className="w-full justify-start"
              onClick={() => act(model)}
            >
              {nativeChatSessionOptionActionLabel(model, say)}
            </Button>
          </NativeChatSessionOptionWriteGroup>
        )}
        {!direct && optionRows}
      </>
    )
  const content = (
    <ChatPickerPanel
      harnessSwitch={!!harnessSwitch}
      direct={!!direct}
      focusSearch={!!(harnessSwitch || direct)}
      requestedOptionId={requestedOptionId}
      onFocused={() => setRequestedOptionId(null)}
      focusReturn={focusReturn}
      onClose={() => setPane(null)}
    >
      {open && direct ? (
        <NativeChatDirectModelMenu
          control={locked || queuedSwitch ? { ...direct, disabled: true } : direct}
          harness={harnessSwitch}
          switcher={switcher}
          onNotePick={focusReturn.notePick}
          nativeAvailable={props.nativeAvailable}
          nativeRequest={!!requestedOptionId}
          options={optionRows}
          onNative={demandModelCatalog}
          onPicked={() => {
            focusReturn.notePick()
            setPane(null)
          }}
        >
          {nativeMenu}
        </NativeChatDirectModelMenu>
      ) : (
        nativeMenu
      )}
    </ChatPickerPanel>
  )
  return (
    <>
      {shownAgent && shownAgentLabel && (
        <Popover open={agentPane} onOpenChange={(next) => setPane(next ? 'agent' : null)}>
          <ChatAgentTrigger
            agent={shownAgent}
            label={shownAgentLabel}
            triggerRef={agentFocus.triggerRef}
          />
          {agentPane && content}
        </Popover>
      )}
      <Popover
        open={open && !agentPane}
        onOpenChange={(next) => setPane(next && canOpen ? 'model' : null)}
      >
        <NativeChatSessionOptionPickerTrigger
          modelLabel={modelLabel}
          direct={pendingSwitch || queuedSwitch ? staged : direct}
          effort={pendingSwitch ? null : effortLabel}
          optionsLabel={optionsLabel}
          tooltipLabel={
            staged?.detail ||
            (!pendingSwitch && direct?.detail
              ? [direct.detail, optionsLabel].filter(Boolean).join(' · ')
              : copy.tooltipLabel)
          }
          pendingSwitchHint={pendingSwitchHint}
          accessibleName={copy.accessibleName}
          ariaDescription={copy.ariaDescription}
          disabled={!canOpen}
          disabledReason={harnessSwitch || direct ? null : (modelReason ?? optionsReason)}
          dispatched={
            !pendingSwitch &&
            (sessionOptionDispatchUnconfirmed(model) ||
              options.some(sessionOptionDispatchUnconfirmed))
          }
          triggerRef={modelFocus.triggerRef}
        />
        {!agentPane && content}
      </Popover>
      {!pendingSwitch && !queuedSwitch && !direct?.chat.selected && (
        <ChatEffortPicker effort={effort} label={effortLabel} {...props} locked={locked} />
      )}
    </>
  )
}

function NativeChatSessionOptionPickersInner({
  surface,
  snapshot,
  isWorking,
  pickerRequest,
  focusComposer,
  harnessSwitch,
  defaultOpen
}: NativeChatSessionOptionPickersProps): React.JSX.Element | null {
  useUiLanguageRevision()
  // Kept with the chat tab: a view released while a pick is being set returns still showing it pending.
  const [pending, setPending] = useNativeChatViewGuard('session-option-picks', NO_PENDING_PICKS)
  useEffect(() => pickerRequest?.consume(), [pickerRequest])
  const directModel = useContext(DirectChatModel)
  const reportedModel = snapshot.find((descriptor) => descriptor.category === 'model')
  const model =
    directModel && (directModel.chat.selected || !surface || !reportedModel)
      ? pinnedModel(reportedModel, directModel)
      : surface && reportedModel
        ? withPendingValue(reportedModel, pending.get(reportedModel.id) ?? null)
        : null
  if (!model) {
    return null
  }
  const options = sortNativeChatSessionOptions(surface ? snapshot : [])
    .filter(
      (descriptor) =>
        descriptor.id !== 'interactionMode' &&
        !((directModel?.hideEffort || directModel?.hasEfforts) && descriptor.id === 'effort') &&
        !(directModel?.hideSpeed && ['fastMode', 'serviceTier'].includes(descriptor.id))
    )
    .map((descriptor) => withPendingValue(descriptor, pending.get(descriptor.id) ?? null))

  const markPending = (id: string) => (pick: PendingPick | null) =>
    setPending((current) => {
      const next = new Map(current)
      if (pick === null) {
        next.delete(id)
      } else {
        next.set(id, pick)
      }
      return next.size === 0 ? NO_PENDING_PICKS : next
    })

  return (
    <div className="flex min-w-0 items-center rounded-full bg-chat-foreground/6 text-chat-foreground focus-within:bg-chat-foreground/10">
      <SessionOptionPopover
        nativeAvailable={Boolean(surface && reportedModel)}
        demandModelCatalog={surface?.demandModelCatalog}
        checkCliUpdate={surface?.checkCliUpdate}
        cliUpdate={surface?.cliUpdate}
        model={model}
        options={options}
        isWorking={isWorking}
        pendingIds={new Set(pending.keys())}
        request={pickerRequest ?? null}
        harnessSwitch={harnessSwitch}
        defaultOpen={defaultOpen}
        onSet={(descriptor, value) =>
          surface &&
          runSessionOptionSurfaceCall(
            { id: descriptor.id, value },
            markPending(descriptor.id),
            () => surface.setOption(descriptor.id, value)
          )
        }
        onAction={(descriptor) =>
          surface &&
          runSessionOptionSurfaceCall({ id: descriptor.id }, markPending(descriptor.id), () =>
            surface.invokeAction(descriptor.id)
          )
        }
        focusComposer={focusComposer}
      />
    </div>
  )
}

export const NativeChatSessionOptionPickers = memo(NativeChatSessionOptionPickersInner)
