import { useTranslate } from '@/i18n/use-translate'
import {
  directAgents,
  directModelLabel,
  directModelSettings,
  directModelsForTool,
  directAgentIds as agents,
  type DirectState,
  type DirectAgent,
  type DirectSelection
} from '../../../../../shared/agent-accounts/direct-profiles'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsSearchableSelect } from '../form-controls/SettingsSearchableSelect'
export function DirectModelRows({
  state,
  disabled,
  select
}: {
  state: DirectState
  disabled: boolean
  select: (a: DirectAgent, s: DirectSelection | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const search = t('accounts.direct.search', 'Search providers or models')
  return (
    <>
      {agents.map((a) => {
        const selected = state.bindings[a]
        const provider = state.profiles.find((p) => p.id === selected?.id)
        const compatible = state.profiles
          .map((p) => ({ ...p, models: directModelsForTool(p, a) }))
          .filter((p) => p.models.length > 0)
        return (
          <SettingsRow
            key={a}
            label={directAgents[a].label}
            description={provider?.name ?? directAgents[a].protocol}
            control={
              <SettingsSearchableSelect
                ariaLabel={directAgents[a].label}
                searchPlaceholder={search}
                value={selected ? `${selected.id}:${selected.model}` : 'default'}
                disabled={disabled || !compatible.length}
                groups={[
                  {
                    key: 'default',
                    options: [
                      { value: 'default', label: t('accounts.direct.default', 'System default') }
                    ]
                  },
                  ...compatible.map((p) => ({
                    key: p.id,
                    heading: p.name,
                    options: p.models.map((model) => ({
                      value: `${p.id}:${model}`,
                      label: directModelLabel(p, model),
                      detail: directModelSettings(p, model)?.alias ? model : undefined,
                      keywords: [p.name, model]
                    }))
                  }))
                ]}
                onValueChange={(v) => {
                  const split = v.indexOf(':')
                  select(
                    a,
                    v === 'default' ? null : { id: v.slice(0, split), model: v.slice(split + 1) }
                  )
                }}
              />
            }
          />
        )
      })}
    </>
  )
}
