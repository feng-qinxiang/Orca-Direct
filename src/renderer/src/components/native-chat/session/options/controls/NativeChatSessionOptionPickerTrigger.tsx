import type { DirectModelControl } from '../../../pane/dock/direct-chat-model'
import { formatContextTokenCount } from '../../../../../../../shared/native-chat/native-chat-context-usage-summary'
import { directEffortLabel } from '../../../../../../../shared/agent-accounts/direct-profiles'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslate } from '@/i18n/use-translate'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'

function openOnArrowDown(event: React.KeyboardEvent<HTMLButtonElement>) {
  if (event.key === 'ArrowDown' && event.currentTarget.getAttribute('aria-expanded') !== 'true') {
    event.preventDefault()
    event.currentTarget.click()
  }
}
export function ChatAgentTrigger({
  agent,
  label,
  triggerRef
}: {
  agent: string
  label: string
  triggerRef: React.Ref<HTMLButtonElement>
}) {
  const t = useTranslate()
  const title = `${t('agentPicker.agents', 'Agents')} · ${label}`
  return (
    <PopoverTrigger asChild>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="xs"
        type="button"
        aria-label={title}
        title={title}
        data-chat-picker="agent"
        onKeyDown={openOnArrowDown}
      >
        {isTuiAgent(agent) && (
          <span data-agent-icon={agent} aria-hidden className="inline-flex shrink-0">
            <AgentVariantIcon agent={agent} size={15} />
          </span>
        )}
        <span
          data-composer-label={isTuiAgent(agent) ? '' : undefined}
          className="max-w-32 truncate"
        >
          {label}
        </span>
      </Button>
    </PopoverTrigger>
  )
}

export function NativeChatSessionOptionPickerTrigger({
  triggerRef,
  ...props
}: {
  direct?: DirectModelControl | null
  effort?: string | null
  modelLabel: string
  /** The options' values, shown after the model; empty when there are none to show. */
  optionsLabel: string
  accessibleName: string
  ariaDescription?: string | null
  tooltipLabel: string
  pendingSwitchHint?: string | null
  disabled: boolean
  disabledReason: string | null
  dispatched: boolean
  triggerRef: React.Ref<HTMLButtonElement>
}): React.JSX.Element {
  const t = useTranslate()
  const direct = props.direct?.chat.selected ? props.direct : null
  const details = direct
    ? [
        direct.context && formatContextTokenCount(direct.context).toUpperCase(),
        direct.effort && direct.effort !== 'follow'
          ? directEffortLabel(direct.effort)
          : props.effort,
        direct.chat.selected?.fast && 'Fast',
        props.optionsLabel
      ]
        .filter(Boolean)
        .join(' · ')
    : props.optionsLabel
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="xs"
            aria-label={
              direct
                ? [direct.provider, props.modelLabel, details].filter(Boolean).join(' · ')
                : props.accessibleName
            }
            aria-description={props.ariaDescription || undefined}
            aria-disabled={props.disabled || undefined}
            data-chat-picker="model"
            className="min-w-0 max-w-[min(26rem,48cqw)] group-data-[compact=true]/toolbar:max-w-[min(8rem,25cqw)]"
            onClick={(event) => {
              if (props.disabled) {
                event.preventDefault()
              }
            }}
            onKeyDown={(event) => {
              if (props.disabled) {
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
                  event.preventDefault()
                }
                return
              }
              openOnArrowDown(event)
            }}
          >
            {direct?.provider && (
              <span data-composer-label className="max-w-32 truncate">
                {direct.provider} ·
              </span>
            )}
            <span className="truncate text-chat-foreground-strong">{props.modelLabel}</span>
            {details && (
              <span data-composer-label className="max-w-36 truncate">
                {direct && '· '}
                {details}
              </span>
            )}
            <ChevronDown className="size-3 shrink-0 group-data-[compact=true]/toolbar:hidden" />
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div className="space-y-0.5">
          <div className="line-clamp-2 max-w-64 break-words">{props.tooltipLabel}</div>
          {props.pendingSwitchHint ? <div>{props.pendingSwitchHint}</div> : null}
          {props.disabledReason ? <div>{props.disabledReason}</div> : null}
          {props.dispatched ? (
            <div>
              {t(
                'components.native-chat.composer.sentNotConfirmed',
                'Sent to the agent — not confirmed'
              )}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

export function focusSessionOption(
  event: Event,
  optionId: string | null,
  focusSearch: boolean
): void {
  const content = event.currentTarget
  if (!(content instanceof HTMLElement)) {
    return
  }
  if (optionId) {
    const row = content.querySelector(`[data-option-id="${CSS.escape(optionId)}"]`)
    const control =
      row?.querySelector<HTMLElement>('[role="slider"]:not([aria-disabled])') ??
      row?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
      row?.querySelector<HTMLElement>('button:not(:disabled)')
    if (control) {
      event.preventDefault()
      control.focus()
      return
    }
  }
  if (focusSearch) {
    const search = content.querySelector<HTMLElement>('[cmdk-input]')
    if (search) {
      event.preventDefault()
      search.focus({ preventScroll: true })
    }
  }
}

export function ChatPickerPanel({
  children,
  harnessSwitch,
  direct,
  focusSearch,
  requestedOptionId,
  onFocused,
  focusReturn,
  onClose
}: {
  children: React.ReactNode
  harnessSwitch: boolean
  direct?: boolean
  focusSearch: boolean
  requestedOptionId: string | null
  onFocused: () => void
  focusReturn: {
    onInteractOutside: (event: Event) => void
    onCloseAutoFocus: (event: Event) => void
  }
  onClose: () => void
}) {
  const narrow = useMediaQuery('(max-width: 39rem)')
  return (
    <PopoverContent
      // Why end: the pill's label changes under an open picker; only its right edge stays put.
      align="end"
      side="top"
      collisionPadding={direct && !narrow ? { top: 8, left: 8, bottom: 8, right: 200 } : 8}
      onEscapeKeyDown={(event) => {
        // Inline parameters share this Radix layer. Let the list handle the first Escape.
        if (
          event.target instanceof Element &&
          event.target.closest('[data-direct-picker]')?.querySelector('[data-direct-options]')
        ) {
          event.preventDefault()
        }
      }}
      className={
        direct
          ? 'flex w-[min(22rem,var(--radix-popover-content-available-width))] flex-col'
          : harnessSwitch
            ? 'flex w-[min(26rem,var(--radix-popover-content-available-width))] max-w-(--radix-popover-content-available-width) flex-col'
            : 'flex w-96 max-w-(--radix-popover-content-available-width) flex-col'
      }
      onOpenAutoFocus={(event) => {
        focusSessionOption(event, requestedOptionId, focusSearch)
        onFocused()
      }}
      onInteractOutside={focusReturn.onInteractOutside}
      onCloseAutoFocus={focusReturn.onCloseAutoFocus}
      // Close through a level tooltip’s first Escape; let Radix handle search Escape after IME.
      // Escape from a portaled child (the speed list) closes only that child.
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !(event.target instanceof HTMLInputElement) &&
          event.target instanceof Node &&
          event.currentTarget.contains(event.target)
        ) {
          onClose()
        }
      }}
    >
      {children}
    </PopoverContent>
  )
}
export function useSwitchHint(control?: NativeChatHarnessSwitchControl | null) {
  const t = useTranslate()
  const pendingSwitch = control?.pendingSwitch
  const queuedSwitch = control?.queuedSwitch
  return pendingSwitch
    ? t(
        'components.native-chat.harnessSwitch.pendingNextTurn',
        'Switches to {{agent}} for your next message',
        { agent: structuredAgentLabel(pendingSwitch.agent) }
      )
    : queuedSwitch
      ? t(
          'components.native-chat.harnessSwitch.queuedMessageSwitchesTo',
          'Queued message switches to {{agent}}',
          { agent: structuredAgentLabel(queuedSwitch.agent) }
        )
      : null
}
