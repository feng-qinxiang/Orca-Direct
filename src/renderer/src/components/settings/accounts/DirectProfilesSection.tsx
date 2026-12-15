import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { matchesSettingsSearch } from '../search/settings-search'
import { getDirectSearchEntries } from './accounts-direct-search'
import { DirectModelEditor } from './DirectModelEditor'
import { DirectModelRows } from './DirectModelRows'
import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { DirectProtocols } from './DirectProtocols'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  directAgents,
  directAgentIds as agents,
  type DirectAgent,
  type DirectDraft,
  type DirectProfilesApi,
  type DirectState
} from '../../../../../shared/agent-accounts/direct-profiles'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsSearchableSelect } from '../form-controls/SettingsSearchableSelect'
import { SettingsGroup } from '../section-layout/SettingsGroup'

const empty: DirectDraft = {
  name: '',
  baseUrl: '',
  agents: ['claude', 'codex'],
  auth: 'bearer',
  models: []
}

export function LocalDirectProfiles({ searchQuery }: { searchQuery: string }) {
  const api = window.api?.directProfiles
  return api &&
    !isWebClientLocation() &&
    matchesSettingsSearch(searchQuery, getDirectSearchEntries()) ? (
    <DirectProfilesSection api={api} />
  ) : null
}

export function DirectProfilesSection({
  api
}: {
  api: Omit<DirectProfilesApi, 'chat'>
}): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<DirectState>()
  const [draft, setDraft] = useState<DirectDraft>()
  const [models, setModels] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [source, setSource] = useState<DirectAgent>()
  function edit(value?: DirectDraft): void {
    setDraft(value)
    setModels(value?.models.join('\n') ?? '')
    setSource(undefined)
    setError('')
    setConfirm(false)
  }
  function showError(reason: unknown): void {
    setError(
      reason instanceof Error
        ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : t('accounts.direct.error', 'Could not update providers.')
    )
  }
  useEffect(() => {
    let active = true
    void api.list().then(
      (data) => {
        if (active) {
          setState(data)
        }
      },
      (reason) => {
        if (active) {
          setError(String(reason))
        }
      }
    )
    return () => {
      active = false
    }
  }, [api])
  async function update(task: Promise<DirectState>): Promise<void> {
    setBusy(true)
    try {
      setState(await task)
      window.dispatchEvent(new Event('orca-direct-profiles-changed'))
      edit()
    } catch (reason) {
      showError(reason)
    } finally {
      setBusy(false)
    }
  }
  const original = state?.profiles.find((p) => p.id === draft?.id)
  const canKeep = original && draft?.baseUrl.trim().replace(/\/+$/, '') === original.baseUrl
  const data = draft && {
    ...draft,
    apiKey: draft.apiKey?.trim() || undefined,
    models: [...new Set(models.split(/[\s,，]+/).filter(Boolean))]
  }
  const valid = Boolean(
    data?.name.trim() && data.baseUrl.trim() && data.agents.length && (canKeep || data.apiKey)
  )
  const queryTool = source && draft?.agents.includes(source) ? source : draft?.agents[0]
  async function fetchModels(): Promise<void> {
    if (!data || !queryTool) {
      return
    }
    setLoading(true)
    setError('')
    try {
      const found = await api.models(data, queryTool)
      const modelSettings = { ...data.modelSettings }
      for (const { model, reported } of found) {
        if (reported || modelSettings[model]?.reported) {
          modelSettings[model] = { ...modelSettings[model], reported }
        }
      }
      setDraft({ ...data, modelSettings })
      setModels([...new Set([...data.models, ...found.map((item) => item.model)])].join('\n'))
    } catch (reason) {
      showError(reason)
    } finally {
      setLoading(false)
    }
  }
  const search = t('accounts.direct.search', 'Search providers or models')
  return (
    <SettingsGroup
      id="accounts-direct"
      title={t('accounts.direct.title', 'Custom providers and models')}
      description={t(
        'accounts.direct.description',
        'Local chats remember the provider and model used on first launch; older unbound chats keep their existing route. Keys are protected by macOS Keychain or Windows DPAPI.'
      )}
      action={
        !draft && (
          <Button size="sm" variant="outline" disabled={busy || !state} onClick={() => edit(empty)}>
            {t('accounts.direct.add', 'Add provider')}
          </Button>
        )
      }
    >
      {state?.profiles.map((p) => (
        <SettingsRow
          key={p.id}
          label={p.name}
          description={
            <span className="break-all">
              {p.baseUrl}
              {p.chatCompletions ? ` · ${directAgents.opencode.protocol}` : ''}
            </span>
          }
          control={
            <Button variant="ghost" size="sm" onClick={() => edit(p)} disabled={busy || !!draft}>
              {t('menu.edit', 'Edit')}
            </Button>
          }
        />
      ))}
      {draft && data && (
        <fieldset
          disabled={busy || loading}
          data-settings-row=""
          className="min-w-0 space-y-4 py-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="direct-name">{t('accounts.direct.name', 'Provider name')}</Label>
              <Input
                id="direct-name"
                maxLength={96}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="direct-base">{t('accounts.direct.address', 'API base URL')}</Label>
              <Input
                id="direct-base"
                type="url"
                placeholder={t('accounts.direct.example', 'https://api.example.com/v1')}
                autoComplete="off"
                value={draft.baseUrl}
                onChange={(e) => {
                  const modelSettings = { ...draft.modelSettings }
                  for (const [id, settings] of Object.entries(modelSettings)) {
                    if (settings.reported) {
                      modelSettings[id] = { ...settings, reported: undefined }
                    }
                  }
                  setDraft({ ...draft, modelSettings, baseUrl: e.target.value, apiKey: undefined })
                }}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="direct-key">{t('accounts.direct.key', 'API key')}</Label>
            <Input
              id="direct-key"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={draft.apiKey ?? ''}
              placeholder={
                canKeep
                  ? t('accounts.direct.keep', 'Leave blank to keep the current key')
                  : undefined
              }
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            />
          </div>
          <DirectProtocols draft={draft} setDraft={setDraft} />
          <div className="flex flex-wrap items-center gap-2">
            <Label className="mr-auto" htmlFor="direct-models">
              {t('accounts.direct.models', 'Model IDs, one per line')}
            </Label>
            {queryTool && draft.agents.length > 1 && (
              <SettingsSearchableSelect
                compact
                fitValue
                ariaLabel={t('accounts.direct.fetch', 'Load models')}
                searchPlaceholder={search}
                groups={[
                  {
                    key: 'protocol',
                    options: draft.agents.map((a) => ({ value: a, label: directAgents[a].label }))
                  }
                ]}
                value={queryTool}
                onValueChange={(v) => setSource(agents.find((agent) => agent === v))}
              />
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!valid}
              onClick={() => void fetchModels()}
            >
              {loading
                ? t('accounts.direct.loading', 'Loading models…')
                : t('accounts.direct.fetch', 'Load models')}
            </Button>
          </div>
          <Textarea
            id="direct-models"
            spellCheck={false}
            className="max-h-48"
            variant="code"
            value={models}
            onChange={(e) => setModels(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t(
              'accounts.direct.manual',
              'You can also enter IDs manually. Confirm that the provider supports the selected protocols.'
            )}
          </p>
          {data.models.length > 0 && (
            <DirectModelEditor draft={data} setDraft={setDraft} probe={api.probe} valid={valid} />
          )}
          {confirm && (
            <p role="alert" className="text-sm text-destructive">
              {t(
                'accounts.direct.confirm',
                'Remove this provider? Its tools will reset to system defaults. Linked chats will need a new selection before resuming.'
              )}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {original && (
              <Button
                className="mr-auto"
                size="sm"
                variant={confirm ? 'destructive' : 'ghost'}
                onClick={() => (confirm ? void update(api.remove(original.id)) : setConfirm(true))}
              >
                {t('common.delete', 'Delete')}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => (confirm ? setConfirm(false) : edit())}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            {!confirm && (
              <Button
                size="sm"
                disabled={!valid || !data.models.length}
                onClick={() => void update(api.save(data))}
              >
                {t('common.save', 'Save')}
              </Button>
            )}
          </div>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {state &&
        (state.profiles.length > 0 || Object.keys(state.tasks ?? {}).length > 0) &&
        !draft && (
          <DirectModelRows
            state={state}
            disabled={busy}
            selectTask={(task, choice) => void update(api.selectTask(task, choice))}
            select={(agent, selection) => void update(api.select(agent, selection))}
          />
        )}
    </SettingsGroup>
  )
}
