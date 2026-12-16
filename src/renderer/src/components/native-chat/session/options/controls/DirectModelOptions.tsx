import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { directOptions } from '../../../../../../../shared/agent-accounts/direct-options'
import {
  directCapabilities,
  directEffortLabel,
  directModelLabel,
  directModelSettings,
  type DirectProfile
} from '../../../../../../../shared/agent-accounts/direct-profiles'
import { formatContextTokenCount } from '../../../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { ChatOverrides, DirectModelControl } from '../../../pane/dock/direct-chat-model'

const presets = [200000, 256000, 300000, 400000, 500000, 800000, 1000000]

function ContextLimit({
  max,
  current,
  disabled,
  onChange
}: {
  max: number
  current?: number
  disabled: boolean
  onChange: (value?: number) => void
}) {
  const t = useTranslate()
  const values = [...presets.filter((value) => value < max), max]
  const customValue = current !== undefined && !values.includes(current)
  const [custom, setCustom] = useState(customValue ? String(current) : '')
  const valid = /^\d+$/.test(custom) && Number(custom) > 0 && Number(custom) <= max
  const label = t('components.native-chat.contextUsage.title', 'Context')
  return (
    <div className="p-1">
      <p className="px-2 py-1 text-xs text-muted-foreground">{label}</p>
      {values.map((value) => {
        const checked = (current ?? max) === value
        return (
          <Button
            type="button"
            key={value}
            variant="ghost-inset"
            size="xs"
            className="w-full justify-between"
            aria-pressed={checked}
            disabled={disabled}
            title={String(value)}
            onClick={() => onChange(value === max ? undefined : value)}
          >
            {formatContextTokenCount(value).toUpperCase()}
            {checked && <Check className="size-3.5" />}
          </Button>
        )
      })}
      <Collapsible defaultOpen={customValue}>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost-inset" size="xs" className="w-full justify-between">
            {t('directPicker.customMenu', 'Custom…')}
            {customValue && <Check className="size-3.5" />}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex items-center gap-1 px-1 py-1">
            <Input
              inputMode="numeric"
              density="compact"
              value={custom}
              maxLength={10}
              placeholder={t('directPicker.limit', 'Custom · up to {{count}}', { count: max })}
              aria-label={t('directPicker.custom', 'Custom context limit')}
              aria-invalid={!!custom && !valid}
              disabled={disabled}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (valid) {
                    onChange(Number(custom))
                  }
                }
              }}
            />
            <Button
              type="button"
              variant="ghost-inset"
              size="icon-toolbar"
              disabled={!valid || disabled}
              aria-label={t('directPicker.applyLimit', 'Apply context limit')}
              onClick={() => onChange(Number(custom))}
            >
              <Check className="size-4" />
            </Button>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

export function DirectModelOptions({
  profile,
  model,
  control,
  child,
  nativeOptions,
  onBack,
  choose
}: {
  profile: DirectProfile
  model: string
  control: DirectModelControl
  child: boolean
  nativeOptions: ReactNode
  onBack?: () => void
  choose: (override?: ChatOverrides) => void
}) {
  const t = useTranslate()
  const { selected } = control.chat
  const main = !child && selected?.id === profile.id && selected.model === model ? selected : null
  const settings = directModelSettings(profile, model)
  const limits = directOptions(profile, control.agent, model)
  const caps = directCapabilities(settings)
  const effort = main?.effort ?? limits.effort
  const fast = main?.fast
  const fastLabel = t('directPicker.fast', 'Fast')
  const disabled = control.disabled
  const label = directModelLabel(profile, model)
  return (
    <>
      {onBack && (
        <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
          <Button
            type="button"
            variant="ghost-inset"
            size="icon-toolbar"
            aria-label={t('directPicker.back', 'Back to models')}
            onClick={onBack}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <span className="truncate text-sm font-medium" title={model}>
            {label}
          </span>
        </div>
      )}
      <div
        className="scrollbar-sleek min-h-0 overflow-y-auto overscroll-contain divide-y divide-border"
        data-direct-options=""
      >
        {(child || !limits.context) && caps.context && (
          <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground">
            {t('components.native-chat.contextUsage.title', 'Context')}{' '}
            <span>{formatContextTokenCount(caps.context).toUpperCase()}</span>
          </div>
        )}
        {!child && limits.context && (
          <ContextLimit
            key={main?.context}
            current={main?.context}
            max={limits.context}
            disabled={disabled}
            onChange={(context) => choose({ context })}
          />
        )}
        {!child && limits.efforts.length > 0 && (
          <div className="p-1" data-option-id="effort">
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {t('directPicker.reasoning', 'Reasoning effort')}
            </p>
            {limits.efforts.map((value) => (
              <Button
                type="button"
                size="xs"
                variant="ghost-inset"
                key={value}
                disabled={disabled}
                className="w-full justify-between"
                aria-pressed={effort === value}
                onClick={() => choose({ effort: value === limits.effort ? undefined : value })}
              >
                {directEffortLabel(value)}
                {effort === value && <Check className="size-3.5" />}
              </Button>
            ))}
          </div>
        )}
        {!child && limits.fast && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium">
            {fastLabel}
            {fast !== undefined && (
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                className="ml-auto"
                disabled={disabled}
                aria-label={t('directPicker.resetTier', 'Restore default service tier')}
                onClick={() => choose({ fast: undefined })}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            )}
            <Switch
              size="compact"
              aria-label={fastLabel}
              checked={!!fast}
              disabled={disabled}
              onCheckedChange={(value) => choose({ fast: value })}
            />
          </div>
        )}
        {main && nativeOptions}
        {main &&
          (main.context !== undefined || main.effort !== undefined || fast !== undefined) && (
            <div className="p-1">
              <Button
                type="button"
                variant="ghost-inset"
                size="xs"
                className="w-full justify-start"
                disabled={disabled}
                title={t('directPicker.resetOptions', 'Restore model defaults for this chat')}
                onClick={() => choose({ context: undefined, effort: undefined, fast: undefined })}
              >
                <RotateCcw className="size-3.5" />
                {t('accounts.direct.modelDefault', 'Model default')}
              </Button>
            </div>
          )}
        {!main && (
          <div className="p-1">
            <Button
              type="button"
              variant="ghost-inset"
              size="xs"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => choose()}
            >
              {t('directPicker.useModel', 'Use this model')}
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

export function DirectOptionsPanel({
  inline,
  label,
  shown,
  back,
  onDismiss,
  children
}: {
  inline: boolean
  label: string
  shown: { anchor: HTMLElement; focus: boolean }
  back: () => void
  onDismiss: () => void
  children: ReactNode
}) {
  const anchor = useMemo(() => ({ current: shown.anchor }), [shown.anchor])
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inline) {
      page.current?.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [inline])
  return (
    <>
      {inline ? (
        <div className="flex min-w-0 flex-1 flex-col" ref={page}>
          {children}
        </div>
      ) : (
        <Popover
          open
          onOpenChange={(open) => {
            if (!open) {
              onDismiss()
            }
          }}
        >
          <PopoverAnchor virtualRef={anchor} />
          <PopoverContent
            side="right"
            align="center"
            collisionPadding={8}
            sideOffset={11}
            aria-label={label}
            className="flex max-h-[min(38rem,var(--radix-popover-content-available-height))] w-46 flex-col"
            onEscapeKeyDown={(event) => {
              event.preventDefault()
              back()
            }}
            onOpenAutoFocus={(event) => {
              if (!shown.focus) {
                event.preventDefault()
              }
            }}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            {children}
          </PopoverContent>
        </Popover>
      )}
    </>
  )
}
