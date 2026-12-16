import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Brain, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'
import { NativeChatSessionOptionRows } from './NativeChatSessionOptionRows'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'

import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionLabel,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { NativeChatSessionOptionWriteGroup } from './NativeChatSessionOptionWriteGroup'

export function ChatModelOptions({
  panel = true,
  ...props
}: React.ComponentProps<typeof NativeChatSessionOptionRows> & { panel?: boolean }) {
  const t = useTranslate()
  const { options, pendingIds, onSet } = props
  if (!panel) {
    return <NativeChatSessionOptionRows {...props} />
  }
  const levels = options.filter(
    (option) =>
      !option.action &&
      option.kind.type === 'select' &&
      (option.id === 'effort' || option.id === 'serviceTier')
  )
  return (
    <>
      {levels.map((option) => {
        const { kind, id } = option
        if (kind.type !== 'select') {
          return null
        }
        const reason = nativeChatSessionOptionDisabledReason(option.disabledReason, say)
        return (
          <NativeChatSessionOptionWriteGroup key={id} busy={pendingIds.has(id)}>
            <div data-option-id={id} className="space-y-0.5 p-2">
              <p className="px-2 py-1 text-xs text-muted-foreground">
                {nativeChatSessionOptionLabel(option, say)}
              </p>
              {kind.choices.map((choice) => {
                const active =
                  option.valueSource !== 'unknown' && kind.currentValue === choice.value
                return (
                  <Button
                    key={choice.value}
                    type="button"
                    variant={active ? 'secondary' : 'ghost-inset'}
                    size="sm"
                    className="w-full justify-between"
                    disabled={!option.settable}
                    aria-pressed={active}
                    onClick={() => onSet(option, choice.value)}
                  >
                    <span className="truncate">
                      {id === 'effort' && choice.value === 'default'
                        ? t('accounts.direct.autoEffort', 'Default')
                        : nativeChatSessionChoiceLabel(choice, say, id)}
                    </span>
                    {active && <Check className="size-3.5" />}
                  </Button>
                )
              })}
              {reason && <p className="px-2 text-xs text-muted-foreground">{reason}</p>}
            </div>
          </NativeChatSessionOptionWriteGroup>
        )
      })}
      <NativeChatSessionOptionRows
        {...props}
        options={options.filter((option) => !levels.includes(option))}
      />
    </>
  )
}

export function ChatEffortPicker({
  effort,
  label,
  locked,
  pendingIds,
  onSet,
  onAction,
  focusComposer
}: {
  effort?: SessionOptionDescriptor
  label: string | null
  locked: boolean
  pendingIds: ReadonlySet<string>
  onSet: (option: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (option: SessionOptionDescriptor) => void
  focusComposer?: () => void
}) {
  const [open, setOpen] = useState(false)
  const { triggerRef, onInteractOutside, onCloseAutoFocus, notePick } =
    useNativeChatPickerFocusReturn(focusComposer)
  if (!effort) {
    return null
  }
  const current = label ?? say('effort')
  const title = `${say('effort')} · ${current}`
  const disabled = locked && effort.transport !== 'agent-session'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          data-chat-picker="effort"
          ref={triggerRef}
          variant="ghost"
          size="xs"
          title={title}
          aria-label={title}
          disabled={disabled}
          className="max-w-32"
        >
          <Brain className="size-3.5" />
          <span className="truncate group-data-[compact=true]/toolbar:max-w-10">{current}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        collisionPadding={8}
        className="w-64 max-w-(--radix-popover-content-available-width)"
        onInteractOutside={onInteractOutside}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <ChatModelOptions
          options={[effort]}
          shownReason={null}
          divided={false}
          pendingIds={pendingIds}
          onSet={(descriptor, value) => {
            if (!disabled && !pendingIds.has(descriptor.id)) {
              notePick()
              onSet(descriptor, value)
            }
          }}
          onAction={(option) => {
            setOpen(false)
            onAction(option)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
