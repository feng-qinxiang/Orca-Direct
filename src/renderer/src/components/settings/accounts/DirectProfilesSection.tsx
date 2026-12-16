import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  directAgents,
  directProtocol,
  directModelSettings,
  type DirectProfile,
  type DirectProfilesApi,
  type DirectProbe,
  type DirectState
} from '../../../../../shared/agent-accounts/direct-profiles'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import { useSettingsTargetReveal } from '../section-layout/settings-target-highlight'
import { getDirectSearchEntries } from './accounts-direct-search'
import { DirectModelRows, DirectTaskRows } from './DirectModelRows'
import { DirectProfileDetail } from './DirectProfileDetail'
import { SortableAccountRows } from './sortable-account-rows'

export function LocalDirectProfiles({ searchQuery }: { searchQuery: string }) {
  const api = window.api?.directProfiles
  return api &&
    !isWebClientLocation() &&
    matchesSettingsSearch(searchQuery, getDirectSearchEntries()) ? (
    <DirectProfilesSection api={api} searching={!!searchQuery.trim()} />
  ) : null
}

type Test = { profile: DirectProfile; model: string; result: DirectProbe }

export function DirectProfilesSection({
  api,
  searching = false
}: {
  api: Omit<DirectProfilesApi, 'chat' | 'favorite'>
  searching?: boolean
}) {
  const t = useTranslate()
  const [localOpen, setLocalOpen] = useState<boolean>()
  const [state, setState] = useState<DirectState>()
  const [editor, setEditor] = useState<{ original?: DirectProfile }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tests, setTests] = useState<Record<string, Test>>({})
  const sequence = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  function edit(next?: typeof editor) {
    setError('')
    setEditor(next)
    root.current?.scrollIntoView({ block: 'start' })
  }
  const reveal = useSettingsTargetReveal<HTMLButtonElement>(() => {
    if (!busy) {
      edit({})
    }
  })
  function showError(reason: unknown): void {
    setError(
      reason === ''
        ? ''
        : reason instanceof Error
          ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
          : t('accounts.direct.error', 'Could not update providers.')
    )
  }
  useEffect(() => {
    let mounted = true
    function refresh() {
      const version = ++sequence.current
      void api.list().then(
        (data) => {
          if (mounted && version === sequence.current) {
            setState(data)
          }
        },
        (reason) => {
          if (mounted && version === sequence.current) {
            setError(String(reason))
          }
        }
      )
    }
    const unsubscribe = api.onChanged?.(refresh)
    if (!unsubscribe) {
      window.addEventListener('orca-direct-profiles-changed', refresh)
    }
    refresh()
    return () => {
      mounted = false
      unsubscribe?.()
      window.removeEventListener('orca-direct-profiles-changed', refresh)
    }
  }, [api])
  async function update(task: Promise<DirectState>) {
    const version = ++sequence.current
    setBusy(true)
    setError('')
    try {
      const next = await task
      if (version === sequence.current) {
        setState(next)
      }
      if (!api.onChanged) {
        window.dispatchEvent(new Event('orca-direct-profiles-changed'))
      }
      if (editor) {
        edit()
      }
    } catch (reason) {
      showError(reason)
    }
    setBusy(false)
  }
  const original = editor?.original
  const latest = original && state?.profiles.find((p) => p.id === original.id)
  return (
    <div ref={root} className="space-y-5">
      {editor ? (
        <DirectProfileDetail
          api={api}
          original={original}
          stale={!!original && JSON.stringify(original) !== JSON.stringify(latest)}
          busy={busy}
          onError={showError}
          error={error}
          onCancel={() => edit()}
          onRemove={(id) => void update(api.remove(id))}
          onSave={(draft) => void update(original ? api.save(draft, original) : api.save(draft))}
          onTest={(model, result) => {
            if (original) {
              setTests((prev) => ({ ...prev, [original.id]: { profile: original, model, result } }))
            }
          }}
        />
      ) : (
        <>
          <SettingsGroup
            id="accounts-direct"
            title={t('directManager.upstreams', 'Upstreams')}
            wrapAction
            action={
              <Button
                id="accounts-direct-add"
                ref={reveal}
                size="sm"
                variant="outline"
                disabled={busy || !state}
                onClick={() => edit({})}
              >
                <Plus />
                {t('accounts.direct.add', 'Add provider')}
              </Button>
            }
          >
            {error && (
              <p role="alert" className="py-3 text-sm text-destructive">
                {error}
              </p>
            )}
            {state && (
              <>
                <SortableAccountRows
                  t={t}
                  accounts={state.profiles}
                  reorder={{
                    label: (p) => p.name,
                    showHandle: true,
                    saving: busy,
                    move: (ids) => void update(api.reorder(ids))
                  }}
                  renderAccount={(profile, handle) => (
                    <ProviderRow
                      profile={profile}
                      disabled={busy}
                      handle={handle}
                      onEdit={() => edit({ original: profile })}
                      test={tests[profile.id]}
                      onEnabled={(enabled) => void update(api.setEnabled(profile.id, enabled))}
                    />
                  )}
                />
                {!state.profiles.length && (
                  <p
                    data-settings-row=""
                    className="py-3 text-settings-detail text-muted-foreground"
                  >
                    {t(
                      'directManager.empty',
                      'Add a provider to use your own models for chats and AI actions.'
                    )}
                  </p>
                )}
              </>
            )}
          </SettingsGroup>
          {state && (
            <>
              <SettingsGroup>
                <SettingsGroupDisclosure
                  label={t('directManager.localConfig', 'Local configuration')}
                  flush
                  forceOpen={searching}
                  open={localOpen ?? !state.profiles.length}
                  onOpenChange={setLocalOpen}
                >
                  <DirectModelRows
                    state={state}
                    disabled={busy}
                    select={(agent, selection) => void update(api.select(agent, selection))}
                  />
                </SettingsGroupDisclosure>
              </SettingsGroup>
              <DirectTaskRows
                state={state}
                disabled={busy}
                selectTask={(task, choice) => void update(api.selectTask(task, choice))}
              />
            </>
          )}
        </>
      )}
    </div>
  )
}

function ProviderRow({
  profile,
  handle,
  disabled,
  test,
  onEdit,
  onEnabled
}: {
  profile: DirectProfile
  handle: React.ReactNode
  disabled: boolean
  test?: Test
  onEdit: () => void
  onEnabled: (v: boolean) => void
}) {
  const t = useTranslate()
  const protocols = new Set(
    profile.agents.flatMap((tool) =>
      profile.models.length
        ? profile.models.flatMap((id) => {
            const allowed = directModelSettings(profile, id)?.agents
            return allowed && !allowed.includes(tool)
              ? []
              : [directAgents[directProtocol(profile, tool, id)].protocol]
          })
        : [directAgents[directProtocol(profile, tool, '')].protocol]
    )
  )
  const active = !profile.disabled
  const sample = test && JSON.stringify(profile) === JSON.stringify(test.profile) ? test : undefined
  return (
    <div
      data-settings-row=""
      className="@container/site relative flex min-w-0 items-center gap-2 py-2.5 pl-7"
    >
      {handle}
      <button
        type="button"
        disabled={disabled}
        onClick={onEdit}
        className={cn(
          'flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
          !active && 'text-muted-foreground'
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 shrink-0 rounded-full',
            active ? 'bg-status-success' : 'bg-muted-foreground/50'
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {profile.icon ? (
              <span className="max-w-12 truncate text-sm">{profile.icon}</span>
            ) : (
              <AgentIcon agent={profile.agents[0]} size={15} />
            )}
            <span className="truncate text-sm font-medium">{profile.name}</span>
            {[...protocols].map((p) => (
              <Badge key={p} variant="accountRuntimeTag">
                {p}
              </Badge>
            ))}
          </span>
          <span className="mt-0.5 flex gap-1 text-settings-detail text-muted-foreground">
            <span className="truncate">{URL.parse(profile.baseUrl)?.host ?? profile.baseUrl}</span>
            <span className="shrink-0">
              ·{' '}
              {t('directManager.modelsCount', '{{value}} models', { value: profile.models.length })}
            </span>
          </span>
        </span>
        {sample && (
          <span
            title={sample.model}
            className={cn(
              'w-full truncate text-right text-settings-detail tabular-nums @[22rem]/site:w-auto @[22rem]/site:max-w-1/3',
              sample.result.status === 'ok' ? 'text-muted-foreground' : 'text-destructive'
            )}
          >
            <span className="sr-only">{sample.model} · </span>
            {sample.result.status === 'ok'
              ? t('accounts.direct.probeTime', '{{value}} ms', { value: sample.result.ms })
              : t('directManager.failed', 'Test failed')}
          </span>
        )}
      </button>
      <Switch
        size="compact"
        disabled={disabled}
        checked={active}
        onCheckedChange={onEnabled}
        aria-label={t('directManager.enable', 'Enable {{name}}', { name: profile.name })}
      />
      <Button
        size="icon-xs"
        variant="ghost"
        disabled={disabled}
        onClick={onEdit}
        aria-label={t('directManager.edit', 'Edit {{name}}', { name: profile.name })}
      >
        <ChevronRight />
      </Button>
    </div>
  )
}
