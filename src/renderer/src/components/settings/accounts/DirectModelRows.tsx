import { useTranslate } from '@/i18n/use-translate'
import {
  directAgents,
  directModelAllowed,
  directTasks,
  directProtocol,
  type DirectTaskModel,
  type DirectProfilesApi,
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
  selectTask,
  select
}: {
  state: DirectState
  disabled: boolean
  selectTask: (...args: Parameters<DirectProfilesApi['selectTask']>) => void
  select: (a: DirectAgent, s: DirectSelection | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const search = t('accounts.direct.search', 'Search providers or models')
  const labels = {
    'conversation-name': t('accounts.direct.taskTitle', 'Chat title'),
    'commit-message': t('accounts.direct.taskCommit', 'Git commit message'),
    polish: t('accounts.direct.taskPolish', 'Polish prompt')
  }
  const choices = new Map<string, DirectTaskModel>()
  const key = ({ agent, id, model }: DirectTaskModel) => `${agent}:${id}:${model}`
  const taskGroups = state.profiles
    .map((p) => ({
      key: p.id,
      heading: p.name,
      options: p.models.flatMap((model) => {
        const protocols = new Set<string>()
        return agents.flatMap((agent) => {
          if (!directModelAllowed(p, agent, model)) {
            return []
          }
          const protocol = directAgents[directProtocol(p, agent, model)].protocol
          const choice = { agent, id: p.id, model }
          if (
            protocols.has(protocol) &&
            !Object.values(state.tasks ?? {}).some((v) => v && key(v) === key(choice))
          ) {
            return []
          }
          protocols.add(protocol)
          choices.set(key(choice), choice)
          return [
            {
              value: key(choice),
              label: `${p.name} · ${directModelLabel(p, model)}`,
              detail: `${model} · ${protocol}`,
              keywords: [p.name, model, protocol]
            }
          ]
        })
      })
    }))
    .filter((group) => group.options.length)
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
      <h4 className="pt-4 text-sm font-medium">{t('accounts.direct.aux', 'Auxiliary models')}</h4>
      <p className="py-2 text-xs text-muted-foreground">
        {t(
          'accounts.direct.auxNotice',
          'Overrides local AI actions. Titles may send chat content automatically. Commit messages send staged changes and issue context. Polishing sends draft text only on request. Providers may charge for these calls.'
        )}
      </p>
      {directTasks.map((task) => {
        const selection = state.tasks?.[task]
        const value = selection ? key(selection) : 'default'
        const invalid = !!selection && !choices.has(value)
        const label = labels[task]
        return (
          <SettingsRow
            key={task}
            label={label}
            description={selection && !invalid ? directAgents[selection.agent].label : undefined}
            control={
              <SettingsSearchableSelect
                ariaLabel={label}
                searchPlaceholder={search}
                value={value}
                disabled={disabled || (!choices.size && !selection)}
                groups={[
                  {
                    key: 'default',
                    options: [
                      {
                        value: 'default',
                        label:
                          task === 'polish'
                            ? t('accounts.direct.taskOff', 'Off')
                            : t('accounts.direct.taskInherit', 'Use AI action settings')
                      },
                      ...(invalid
                        ? [
                            {
                              value,
                              label: t('accounts.direct.taskMissing', 'Unavailable — choose again'),
                              disabled: true
                            }
                          ]
                        : [])
                    ]
                  },
                  ...taskGroups
                ]}
                onValueChange={(v) => {
                  const choice = choices.get(v)
                  if (v === 'default' || choice) {
                    void selectTask(task, choice ?? null)
                  }
                }}
              />
            }
          />
        )
      })}
    </>
  )
}
