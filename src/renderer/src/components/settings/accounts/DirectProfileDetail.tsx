import { DirectModelEditor } from './DirectModelEditor'
import { useState } from 'react'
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
  type DirectProfile,
  type DirectProbe
} from '../../../../../shared/agent-accounts/direct-profiles'
import { ArrowLeft, Plus } from 'lucide-react'
import { SettingsSearchableSelect } from '../form-controls/SettingsSearchableSelect'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function DirectProfileDetail({
  api,
  original,
  busy,
  stale,
  onCancel,
  onSave,
  onRemove,
  onError,
  error,
  onTest
}: {
  api: Pick<DirectProfilesApi, 'probe' | 'models'>
  original?: DirectProfile
  busy: boolean
  stale: boolean
  onCancel: () => void
  onSave: (draft: DirectDraft) => void
  onRemove: (id: string) => void
  error: string
  onError: (reason: unknown) => void
  onTest: (model: string, result: DirectProbe) => void
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState<DirectDraft>(
    original ?? { name: '', baseUrl: '', agents: ['claude', 'codex'], auth: 'bearer', models: [] }
  )
  const [models, setModels] = useState(draft.models.join('\n'))
  const [source, setSource] = useState<DirectAgent>()
  const [loading, setLoading] = useState(false)
  const [manual, setManual] = useState(!original)
  const [confirm, setConfirm] = useState(false)
  const canKeep = original && draft.baseUrl.trim().replace(/\/+$/, '') === original.baseUrl
  const data = {
    ...draft,
    apiKey: draft.apiKey?.trim() || undefined,
    models: [...new Set(models.split(/[\s,，]+/).filter(Boolean))]
  }
  const valid = Boolean(
    data.name.trim() && data.baseUrl.trim() && data.agents.length && (canKeep || data.apiKey)
  )
  const queryTool = source && draft.agents.includes(source) ? source : draft.agents[0]
  async function fetchModels(): Promise<void> {
    if (!queryTool) {
      return
    }
    setLoading(true)
    onError('')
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
      onError(reason)
    } finally {
      setLoading(false)
    }
  }

  const search = t('accounts.direct.search', 'Search providers or models')
  const blocked = busy || loading
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost" disabled={blocked} size="sm" onClick={onCancel}>
        {t('common.cancel', 'Cancel')}
      </Button>
      <Button
        size="sm"
        disabled={blocked || confirm || stale || !valid || !data.models.length}
        onClick={() => onSave(data)}
      >
        {t('common.save', 'Save')}
      </Button>
    </div>
  )
  return (
    <SettingsGroup
      id="accounts-direct"
      title={
        <span className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onCancel}
            disabled={blocked}
            aria-label={t('directManager.back', 'Back to providers')}
          >
            <ArrowLeft />
          </Button>
          <span className="truncate">
            {original?.name ?? t('accounts.direct.add', 'Add provider')}
          </span>
        </span>
      }
      action={actions}
      wrapAction
    >
      <fieldset disabled={blocked} className="min-w-0 space-y-4 py-4">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_6rem] gap-3">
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
            <Label htmlFor="direct-icon">{t('directManager.icon', 'Icon')}</Label>
            <Input
              id="direct-icon"
              maxLength={16}
              placeholder={t('directManager.auto', 'Auto')}
              value={draft.icon ?? ''}
              onChange={(e) => setDraft({ ...draft, icon: e.target.value || undefined })}
            />
          </div>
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
        <div className="space-y-2">
          <Label htmlFor="direct-key">{t('accounts.direct.key', 'API key')}</Label>
          <Input
            id="direct-key"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            value={draft.apiKey ?? ''}
            placeholder={
              canKeep ? t('accounts.direct.keep', 'Leave blank to keep the current key') : undefined
            }
            onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
          />
        </div>
        {draft.disabled && (
          <p className="text-xs text-muted-foreground">
            {t('directManager.disabled', 'Enable this provider before loading or testing models.')}
          </p>
        )}
        <DirectProtocols draft={data} setDraft={setDraft} />
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="mr-auto text-sm font-semibold">{t('directManager.models', 'Models')}</h4>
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
            disabled={!valid || !queryTool || stale || draft.disabled}
            onClick={() => void fetchModels()}
          >
            {loading
              ? t('accounts.direct.loading', 'Loading models…')
              : t('accounts.direct.fetch', 'Load models')}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => setManual(!manual)}
            aria-expanded={manual}
          >
            <Plus />
            {t('directManager.editIds', 'Edit model IDs')}
          </Button>
        </div>
        {manual && (
          <div className="space-y-2">
            <Label htmlFor="direct-models">
              {t('accounts.direct.models', 'Model IDs, one per line')}
            </Label>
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
          </div>
        )}
        {data.models.length > 0 && (
          <DirectModelEditor
            draft={data}
            setDraft={setDraft}
            valid={valid && !stale && !draft.disabled}
            probe={api.probe}
            onTest={(model, result) => {
              if (
                canKeep &&
                !data.apiKey &&
                original.models.includes(model) &&
                data.auth === original.auth &&
                data.chatCompletions === original.chatCompletions &&
                JSON.stringify(original.modelSettings?.[model]) ===
                  JSON.stringify(data.modelSettings?.[model])
              ) {
                onTest(model, result)
              }
            }}
          />
        )}
        {confirm && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              'accounts.direct.confirm',
              'Remove this provider? Its tools will reset to system defaults. Linked chats will need a new selection before resuming.'
            )}
          </p>
        )}
        {stale && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              'directManager.stale',
              'This provider changed in another window. Reopen it to edit the latest version.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          {original && (
            <Button
              size="sm"
              variant={confirm ? 'destructive' : 'ghost'}
              disabled={stale}
              onClick={() => (confirm ? onRemove(original.id) : setConfirm(true))}
            >
              {t('common.delete', 'Delete')}
            </Button>
          )}
          {confirm ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
          ) : (
            actions
          )}
        </div>
      </fieldset>
    </SettingsGroup>
  )
}
