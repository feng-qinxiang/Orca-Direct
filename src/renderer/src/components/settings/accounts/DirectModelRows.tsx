import { cn } from '@/lib/class-names'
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
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { useState } from 'react'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'

type RowProps = { state: DirectState; disabled: boolean }
export function DirectModelRows({
  state,
  disabled,
  select
}: RowProps & {
  select: (a: DirectAgent, s: DirectSelection | null) => void
}) {
  const t = useTranslate()
  const [open, setOpen] = useState<DirectAgent>()
  const search = t('accounts.direct.search', 'Search providers or models')
  return (
    <>
      {agents.map((a) => {
        const selected = state.bindings[a]
        const provider = state.profiles.find((p) => p.id === selected?.id)
        const compatible = state.profiles
          .map((p) => ({ ...p, models: directModelsForTool(p, a) }))
          .filter((p) => p.models.length > 0)

        const recent = state.recent?.[a]
        const latest = state.profiles.find((p) => p.id === recent?.id)
        const unavailable =
          selected &&
          !compatible.some((p) => p.id === selected.id && p.models.includes(selected.model))
        const recentLabel = recent
          ? latest && directModelsForTool(latest, a).includes(recent.model)
            ? `${latest.name} · ${directModelLabel(latest, recent.model)}`
            : t('accounts.direct.taskMissing', 'Unavailable — choose again')
          : t('accounts.direct.default', 'System default')
        const local = t('directManager.local', 'Use local sign-in and settings')
        return (
          <div
            data-settings-row=""
            key={a}
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2"
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                !selected ? 'bg-status-success' : 'bg-muted-foreground/50'
              )}
            />
            <div className="min-w-0 flex-1 basis-32">
              <div className="flex flex-wrap items-center gap-2">
                <AgentIcon agent={a} size={15} />
                <span className="text-sm font-medium">{directAgents[a].label}</span>
                <Badge variant="accountRuntimeTag">{t('directManager.builtin', 'Built-in')}</Badge>
              </div>
              <div className="mt-0.5 truncate text-settings-detail text-muted-foreground">
                {provider
                  ? t('directManager.providerDefault', 'Tool default · {{name}}', {
                      name: provider.name
                    })
                  : local}
              </div>
            </div>
            <div className="ml-auto flex max-w-full items-center gap-3">
              <SettingsSearchableSelect
                open={open === a}
                onOpenChange={(v) => setOpen(v ? a : undefined)}
                compact
                ariaLabel={directAgents[a].label}
                searchPlaceholder={search}
                value={selected ? `${selected.id}:${selected.model}` : 'default'}
                disabled={disabled || (!compatible.length && !selected)}
                groups={[
                  {
                    key: 'default',
                    options: [
                      { value: 'default', label: t('accounts.direct.default', 'System default') },
                      ...(selected && unavailable
                        ? [
                            {
                              value: `${selected.id}:${selected.model}`,
                              label: t('accounts.direct.taskMissing', 'Unavailable — choose again'),
                              disabled: true
                            }
                          ]
                        : [])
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

              <Switch
                size="compact"
                aria-label={`${directAgents[a].label} · ${local}`}
                checked={!selected}
                disabled={disabled || (!selected && !compatible.length)}
                onCheckedChange={(v) => (v ? select(a, null) : setOpen(a))}
              />
            </div>
            {recent !== undefined && (
              <div className="flex w-full flex-wrap items-center justify-between gap-x-2 pl-4 text-settings-detail text-muted-foreground">
                <span className="truncate">
                  {t('directManager.recent', 'New chats · {{model}}', { model: recentLabel })}
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={disabled || !!unavailable}
                  onClick={() => select(a, selected ?? null)}
                >
                  {t('directManager.reset', 'Use tool default')}
                </Button>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

export function DirectTaskRows({
  state,
  disabled,
  selectTask
}: RowProps & {
  selectTask: (...args: Parameters<DirectProfilesApi['selectTask']>) => void
}) {
  const t = useTranslate()
  const search = t('accounts.direct.search', 'Search providers or models')
  const labels = {
    'conversation-name': t('accounts.direct.taskTitle', 'Chat title'),
    'commit-message': t('accounts.direct.taskCommit', 'Git commit message'),
    polish: t('accounts.direct.taskPolish', 'Polish prompt')
  }
  const [open, setOpen] = useState(false)
  const choices = new Map<string, DirectTaskModel>()
  const key = ({ agent, id, model }: DirectTaskModel) => `${agent}:${id}:${model}`
  const taskGroups = (open ? state.profiles : [])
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
    <SettingsGroup>
      <SettingsGroupDisclosure
        open={open}
        onOpenChange={setOpen}
        flush
        label={t('accounts.direct.aux', 'Auxiliary models')}
        summary={directTasks.map((task) => labels[task]).join(' · ')}
      >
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
                                label: t(
                                  'accounts.direct.taskMissing',
                                  'Unavailable — choose again'
                                ),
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
      </SettingsGroupDisclosure>
    </SettingsGroup>
  )
}
