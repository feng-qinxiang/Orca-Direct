import { useState } from 'react'
import { Star } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  directAgents,
  directModelSettings,
  directUsesChat,
  type DirectDraft,
  type DirectProfilesApi,
  type DirectModelSettings
} from '../../../../../shared/agent-accounts/direct-profiles'
import { DirectModelCapabilities } from './DirectModelCapabilities'
import { SettingsSegmentedControl } from '../form-controls/SettingsFormControls'

export function DirectModelEditor({
  draft,
  probe,
  valid,
  setDraft
}: {
  draft: DirectDraft
  probe: DirectProfilesApi['probe']
  valid: boolean
  setDraft: (draft: DirectDraft) => void
}) {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const [limit, setLimit] = useState(6)
  const needle = query.trim().toLowerCase()
  const matches = draft.models.filter(
    (id) =>
      id === selected ||
      !needle ||
      `${id} ${directModelSettings(draft, id)?.alias ?? ''}`.toLowerCase().includes(needle)
  )
  const model = selected && matches.includes(selected) ? selected : (matches[0] ?? '')
  const settings = directModelSettings(draft, model) ?? {}
  function patch(change: DirectModelSettings) {
    setSelected(model)
    const modelSettings = { ...draft.modelSettings }
    const next = { ...settings, ...change }
    if (Object.values(next).some((v) => v !== undefined)) {
      modelSettings[model] = next
    } else {
      delete modelSettings[model]
    }
    setDraft({ ...draft, modelSettings })
  }
  const agents = settings.agents?.filter((a) => draft.agents.includes(a)) ?? draft.agents
  const protocol = draft.agents.some((a) => agents.includes(a) && (a === 'claude' || a === 'codex'))
  const inherit = t('accounts.direct.inheritProvider', 'Provider default')
  const search = t('accounts.direct.searchModel', 'Search by alias or model ID')
  const effort = t('accounts.direct.effort', 'Reasoning effort for translated requests')
  const favorite = t('accounts.direct.favorite', 'Favorite')
  const mode = t('accounts.direct.modelProtocol', 'Claude Code and Codex protocol')
  const slice = matches.slice(0, limit)
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="direct-model-search">
          {t('accounts.direct.perModel', 'Model settings')}
        </Label>
        <span className="text-xs text-muted-foreground">
          {matches.length} / {draft.models.length}
        </span>
      </div>
      <Input
        id="direct-model-search"
        type="search"
        placeholder={search}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setLimit(6)
          setSelected(undefined)
        }}
      />
      {model ? (
        <>
          <div className="flex flex-col gap-1">
            {slice.map((id) => {
              const item = directModelSettings(draft, id)
              return (
                <Button
                  key={id}
                  size="sm"
                  variant={model === id ? 'secondary' : 'ghost'}
                  className="justify-start"
                  aria-pressed={model === id}
                  title={id}
                  onClick={() => setSelected(id)}
                >
                  {item?.favorite && (
                    <Star className="size-3.5 fill-current" aria-label={favorite} />
                  )}
                  <span className="truncate">{item?.alias || id}</span>
                  {item?.alias && <span className="truncate text-muted-foreground">{id}</span>}
                </Button>
              )
            })}
            {matches.length > limit && (
              <Button size="sm" variant="ghost" onClick={() => setLimit(limit + 12)}>
                {t('accounts.direct.moreModels', 'Show more models')}
              </Button>
            )}
          </div>
          <div className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all font-mono text-xs">{model}</span>
              <Label className="flex items-center">
                <Checkbox
                  checked={!!settings.favorite}
                  onCheckedChange={(v) => patch({ favorite: v === true || undefined })}
                />
                {favorite}
              </Label>
            </div>
            <Label htmlFor="direct-model-alias">
              {t('accounts.direct.alias', 'Display name (optional)')}
            </Label>
            <Input
              id="direct-model-alias"
              value={settings.alias ?? ''}
              placeholder={model}
              maxLength={64}
              onChange={(e) => patch({ alias: e.target.value || undefined })}
            />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                {t('accounts.direct.modelTools', 'Available in')}
              </legend>
              <div className="flex flex-wrap gap-3">
                {draft.agents.map((a) => (
                  <Label key={a} className="flex items-center">
                    <Checkbox
                      checked={agents.includes(a)}
                      onCheckedChange={(v) =>
                        patch({
                          agents: v === true ? [...agents, a] : agents.filter((k) => k !== a)
                        })
                      }
                    />
                    {directAgents[a].label}
                  </Label>
                ))}
              </div>
              {settings.agents && (
                <Button size="sm" variant="ghost" onClick={() => patch({ agents: undefined })}>
                  {t('accounts.direct.allTools', 'Follow provider tools')}
                </Button>
              )}
            </fieldset>
            {protocol && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm">{mode}</span>
                  <SettingsSegmentedControl<'inherit' | 'native' | 'chat'>
                    wrap
                    ariaLabel={mode}
                    value={
                      settings.chatCompletions === undefined
                        ? 'inherit'
                        : settings.chatCompletions
                          ? 'chat'
                          : 'native'
                    }
                    options={[
                      { value: 'inherit', label: inherit },
                      { value: 'native', label: t('accounts.direct.native', 'Native') },
                      { value: 'chat', label: directAgents.opencode.protocol }
                    ]}
                    onChange={(v) =>
                      patch({ chatCompletions: v === 'inherit' ? undefined : v === 'chat' })
                    }
                  />
                </div>
                {directUsesChat(draft, model) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">{effort}</span>
                    <SettingsSegmentedControl<'auto' | 'low' | 'medium' | 'high' | 'follow'>
                      wrap
                      ariaLabel={effort}
                      value={settings.effort ?? 'auto'}
                      options={[
                        { value: 'auto', label: t('accounts.direct.autoEffort', 'Default') },
                        { value: 'follow', label: t('accounts.direct.followEffort', 'Use CLI') },
                        { value: 'low', label: t('accounts.direct.low', 'Low') },
                        { value: 'medium', label: t('accounts.direct.medium', 'Medium') },
                        { value: 'high', label: t('accounts.direct.high', 'High') }
                      ]}
                      onChange={(v) => patch({ effort: v === 'auto' ? undefined : v })}
                    />
                  </div>
                )}
              </>
            )}
            <DirectModelCapabilities
              draft={draft}
              agents={agents}
              model={model}
              valid={valid}
              patch={patch}
              probe={probe}
            />
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('agentPicker.noModels', 'No models match your search.')}
        </p>
      )}
    </div>
  )
}
