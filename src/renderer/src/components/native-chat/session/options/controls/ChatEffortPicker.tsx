import { useState } from 'react'
import { Brain, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { directEfforts } from '../../../../../../../shared/agent-accounts/direct-profiles'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { DirectModelControl } from '../../../pane/dock/direct-chat-model'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'
import { NativeChatSessionOptionRows } from './NativeChatSessionOptionRows'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'

export function ChatEffortPicker({
  direct,
  effort,
  label,
  locked,
  pendingIds,
  onSet,
  onAction,
  focusComposer
}: {
  direct?: DirectModelControl | null
  effort?: SessionOptionDescriptor
  label: string | null
  locked: boolean
  pendingIds: ReadonlySet<string>
  onSet: (option: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (option: SessionOptionDescriptor) => void
  focusComposer?: () => void
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const focus = useNativeChatPickerFocusReturn(focusComposer)
  const override = direct?.hideEffort || !effort ? direct?.setEffort : undefined
  if (!override && !effort) {
    return null
  }
  const level = direct?.effort
  const current = override
    ? level && level !== 'follow'
      ? say(level)
      : t('accounts.direct.autoEffort', 'Default')
    : (label ?? say('effort'))
  const title = `${say('effort')} · ${current}`
  const disabled = override
    ? locked || direct?.disabled
    : locked && effort?.transport !== 'agent-session'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          data-chat-picker="effort"
          ref={focus.triggerRef}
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
        onInteractOutside={focus.onInteractOutside}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        {override ? (
          <>
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {t('accounts.direct.chatEffort', 'Reasoning effort for this chat')}
            </p>
            {[undefined, ...directEfforts].map((value) => (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                key={value ?? 'default'}
                className="w-full justify-start"
                disabled={disabled}
                aria-pressed={direct?.chat.selected?.effort === value}
                onClick={() => {
                  focus.notePick()
                  setOpen(false)
                  if (direct?.chat.selected?.effort !== value) {
                    void override(value)
                  }
                }}
              >
                <Check
                  className={
                    direct?.chat.selected?.effort === value ? 'size-3.5' : 'invisible size-3.5'
                  }
                />
                {value ? say(value) : t('accounts.direct.modelDefault', 'Model default')}
              </Button>
            ))}
          </>
        ) : (
          effort && (
            <NativeChatSessionOptionRows
              options={[effort]}
              shownReason={null}
              divided={false}
              pendingIds={pendingIds}
              onSet={(descriptor, value) => {
                if (!disabled && !pendingIds.has(descriptor.id)) {
                  focus.notePick()
                  onSet(descriptor, value)
                }
              }}
              onAction={(option) => {
                setOpen(false)
                onAction(option)
              }}
            />
          )
        )}
      </PopoverContent>
    </Popover>
  )
}
