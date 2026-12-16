import { ChevronDown, Infinity as AgentIcon, PencilRuler } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { runSessionOptionSurfaceCall } from '../../session/options/controls/native-chat-session-option-surface-call'
import { NativeChatComposerModeChip } from './NativeChatComposerModeChip'
import { useNativeChatViewGuard } from '../../pane/ownership/native-chat-view-memory'
import { useNativeChatPickerFocusReturn } from '../focus/native-chat-picker-focus-return'

export function useNativeChatPlanMode({
  surface,
  snapshot,
  picker,
  focusComposer
}: {
  surface: SessionOptionsSurface | null
  snapshot: readonly SessionOptionDescriptor[]
  picker: boolean
  focusComposer?: () => void
}) {
  const [pending, setPending] = useNativeChatViewGuard<string | null>('plan-mode-exit', null)
  const descriptor = snapshot.find((entry) => entry.id === 'interactionMode')
  if (!surface || descriptor?.kind.type !== 'select') {
    return null
  }
  const { currentValue, choices } = descriptor.kind
  const showMenu =
    picker && choices.some((c) => c.value === 'plan') && choices.some((c) => c.value === 'default')
  if (currentValue !== 'plan' && !(showMenu && currentValue === 'default')) {
    return null
  }
  return {
    currentValue,
    showMenu,
    focusComposer,
    disabled: !descriptor.settable || pending !== null,
    select: (mode: string) => {
      runSessionOptionSurfaceCall(mode, setPending, () =>
        surface.setOption('interactionMode', mode)
      )
    }
  }
}

export function NativeChatComposerPlanChip({
  control,
  onExit
}: {
  control: NonNullable<ReturnType<typeof useNativeChatPlanMode>>
  onExit?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { triggerRef, onInteractOutside, onCloseAutoFocus, notePick } =
    useNativeChatPickerFocusReturn(control.focusComposer)
  const plan = t('components.native-chat.composer.planMode', 'Plan')
  if (!control.showMenu) {
    return (
      <NativeChatComposerModeChip
        icon={PencilRuler}
        label={plan}
        exitLabel={t('components.native-chat.composer.exitPlanMode', 'Exit plan mode')}
        disabled={control.disabled}
        onExit={() => {
          control.select('default')
          control.focusComposer?.()
          onExit?.()
        }}
      />
    )
  }
  const agent = t('components.native-chat.composer.agentMode', 'Agent')
  const planning = control.currentValue === 'plan'
  const Icon = planning ? PencilRuler : AgentIcon
  const label = planning ? plan : agent
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={control.disabled}>
        <Button
          ref={triggerRef}
          type="button"
          variant={planning ? 'secondary' : 'ghost'}
          size="xs"
          aria-label={label}
        >
          <Icon className="size-3.5" aria-hidden />
          <span data-composer-label>{label}</span>
          <ChevronDown
            className="size-3 group-data-[short-modes=true]/toolbar:hidden"
            aria-hidden
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        onInteractOutside={onInteractOutside}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DropdownMenuRadioGroup
          value={control.currentValue}
          onValueChange={(mode) => {
            if (mode !== control.currentValue) {
              notePick()
              control.select(mode)
              onExit?.()
            }
          }}
        >
          <DropdownMenuRadioItem value="default">{agent}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="plan">{plan}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
