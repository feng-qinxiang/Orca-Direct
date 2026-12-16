import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { directOptions } from '../../../../../shared/agent-accounts/direct-options'
import {
  directEffortLabel,
  directEfforts,
  directModelSettings,
  directUsesChat,
  type DirectAgent,
  type DirectChatEffort,
  type DirectDraft,
  type DirectModelSettings
} from '../../../../../shared/agent-accounts/direct-profiles'
import { SettingsSegmentedControl } from '../form-controls/SettingsFormControls'

export function DirectModelLimits({
  draft,
  model,
  agents,
  patch
}: {
  draft: DirectDraft
  model: string
  agents: DirectAgent[]
  patch: (change: DirectModelSettings) => void
}) {
  const t = useTranslate()
  const settings = directModelSettings(draft, model) ?? {}
  const translated = directUsesChat(draft, model)
  const allowed = {
    ...draft,
    modelSettings: { [model]: { ...settings, efforts: [...directEfforts], fast: true } }
  }
  const tools = agents.map((a) => directOptions(allowed, a, model))
  const levels = directEfforts.filter((level) => tools.some((tool) => tool.efforts.includes(level)))
  const active = levels.filter((level) =>
    agents.some((a) => directOptions(draft, a, model).efforts.includes(level))
  )
  const effort = t('directManager.effort', 'Default reasoning effort')
  const prices = {
    input: t('directManager.input', 'Input'),
    output: t('directManager.output', 'Output'),
    cache: t('directManager.cache', 'Cache read')
  }
  return (
    <>
      {levels.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">
            {t('directManager.efforts', 'Supported reasoning levels')}
          </legend>
          <div className="flex flex-wrap gap-3">
            {levels.map((level) => (
              <Label key={level}>
                <Checkbox
                  checked={active.includes(level)}
                  onCheckedChange={(v) => {
                    const efforts =
                      v === true ? [...active, level] : active.filter((e) => e !== level)
                    patch({
                      efforts,
                      effort: settings.effort === level && v !== true ? undefined : settings.effort
                    })
                  }}
                />
                {directEffortLabel(level)}
              </Label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{effort}</span>
            <SettingsSegmentedControl<'auto' | 'follow' | DirectChatEffort>
              wrap
              ariaLabel={effort}
              value={
                settings.effort === 'follow' && translated
                  ? 'follow'
                  : (active.find((level) => level === settings.effort) ?? 'auto')
              }
              options={[
                { value: 'auto', label: t('accounts.direct.autoEffort', 'Default') },
                ...(translated
                  ? [
                      {
                        value: 'follow' as const,
                        label: t('accounts.direct.followEffort', 'Use CLI')
                      }
                    ]
                  : []),
                ...active.map((value) => ({ value, label: directEffortLabel(value) }))
              ]}
              onChange={(v) => patch({ effort: v === 'auto' ? undefined : v })}
            />
          </div>
          {tools.some((tool) => tool.fast) && (
            <Label>
              <Checkbox
                checked={!!settings.fast}
                onCheckedChange={(v) => patch({ fast: v === true || undefined })}
              />
              {t('directManager.fast', 'Supports Fast (priority tier, may cost more)')}
            </Label>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="direct-output">
              {t('directManager.maxOutput', 'Maximum output (tokens)')}
            </Label>
            <Input
              className="w-32"
              id="direct-output"
              inputMode="numeric"
              value={settings.maxOutput ?? ''}
              onChange={(e) => {
                const v = e.target.value
                if (!v || (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 1_000_000_000)) {
                  patch({ maxOutput: v ? Number(v) : undefined })
                }
              }}
            />
          </div>
        </fieldset>
      )}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          {t('directManager.prices', 'Estimates (USD per million tokens)')}
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {(['input', 'output', 'cache'] as const).map((kind) => (
            <div className="min-w-0 space-y-1" key={kind}>
              <Label htmlFor={`direct-price-${kind}`}>{prices[kind]}</Label>
              <Input
                id={`direct-price-${kind}`}
                type="number"
                min={0}
                max={1000000}
                step="any"
                value={settings.pricing?.[kind] ?? ''}
                onChange={(e) => {
                  const value = e.target.valueAsNumber
                  if (!e.target.value || (value >= 0 && value <= 1000000)) {
                    const pricing = {
                      ...settings.pricing,
                      [kind]: e.target.value ? value : undefined
                    }
                    patch({
                      pricing: Object.values(pricing).some((v) => v !== undefined)
                        ? pricing
                        : undefined
                    })
                  }
                }}
              />
            </div>
          ))}
        </div>
      </fieldset>
    </>
  )
}
