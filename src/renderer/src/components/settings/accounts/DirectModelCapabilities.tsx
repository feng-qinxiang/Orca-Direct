import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  directAgents,
  directModelSettings,
  directProtocol,
  type DirectAgent,
  type DirectDraft,
  type DirectModelSettings,
  type DirectProbe,
  type DirectProfilesApi
} from '../../../../../shared/agent-accounts/direct-profiles'
import { SettingsSegmentedControl } from '../form-controls/SettingsFormControls'

export function DirectModelCapabilities({
  draft,
  model,
  agents,
  patch,
  probe,
  valid
}: {
  draft: DirectDraft
  model: string
  agents: DirectAgent[]
  patch: (change: DirectModelSettings) => void
  probe: DirectProfilesApi['probe']
  valid: boolean
}) {
  const t = useTranslate()
  const settings = directModelSettings(draft, model)
  const [choice, setChoice] = useState<DirectAgent>()
  const tool = choice && agents.includes(choice) ? choice : agents[0]
  const protocol = tool && directProtocol(draft, tool, model)
  const [result, setResult] = useState<DirectProbe>()
  const [busy, setBusy] = useState(false)
  const running = useRef<AbortController | null>(null)
  useEffect(() => {
    setResult(undefined)
    setBusy(false)
    return () => {
      running.current?.abort()
    }
  }, [draft.baseUrl, draft.apiKey, draft.auth, tool, model, protocol, settings?.effort])
  async function test() {
    if (!tool || !valid || running.current) {
      return
    }
    const controller = new AbortController()
    running.current = controller
    controller.signal.addEventListener(
      'abort',
      () => {
        running.current = null
        void probe(null).catch(() => {})
      },
      { once: true }
    )
    setBusy(true)
    setResult(undefined)
    const response = await probe(draft, tool, model).catch((): DirectProbe => ({
      status: 'invalid',
      ms: 0
    }))
    if (!controller.signal.aborted) {
      running.current = null
      setResult(response)
      setBusy(false)
    }
  }
  const unknown = t('accounts.direct.unspecified', 'Unknown')
  const yes = t('accounts.direct.supported', 'Yes')
  const no = t('accounts.direct.unsupported', 'No')
  const status =
    result &&
    {
      ok: t('accounts.direct.probeOk', 'Text response received'),
      http: `HTTP ${result.code}`,
      invalid: t('accounts.direct.probeInvalid', 'Check the settings or response format.'),
      network: t(
        'accounts.direct.probeNetwork',
        'Could not connect. Check the address and network.'
      ),
      timeout: t('accounts.direct.probeTimeout', 'Timed out'),
      cancelled: t('accounts.direct.probeCancelled', 'Cancelled')
    }[result.status]
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="direct-context">
          {t('accounts.direct.contextTokens', 'Context window (tokens)')}
        </Label>
        <Input
          className="w-32"
          id="direct-context"
          inputMode="numeric"
          placeholder={String(settings?.reported?.context ?? unknown)}
          value={settings?.context ?? ''}
          onChange={(event) => {
            const v = event.target.value
            if (!v || (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 1_000_000_000)) {
              patch({ context: v ? Number(v) : undefined })
            }
          }}
        />
      </div>
      {(['images', 'tools'] as const).map((field) => {
        const label =
          field === 'images'
            ? t('accounts.direct.images', 'Image input')
            : t('accounts.direct.toolCalls', 'Tool calls')
        const reported = settings?.reported?.[field]
        const value = settings?.[field]
        return (
          <div key={field} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{label}</span>
            <SettingsSegmentedControl<'auto' | 'yes' | 'no'>
              ariaLabel={label}
              value={value === undefined ? 'auto' : value ? 'yes' : 'no'}
              options={[
                {
                  value: 'auto',
                  label:
                    reported === undefined
                      ? unknown
                      : `${t('accounts.direct.reported', 'Provider')} · ${reported ? yes : no}`
                },
                { value: 'yes', label: yes },
                { value: 'no', label: no }
              ]}
              onChange={(v) => patch({ [field]: v === 'auto' ? undefined : v === 'yes' })}
            />
          </div>
        )
      })}
      <p className="text-xs text-muted-foreground">
        {t(
          'accounts.direct.capabilityHint',
          'Provider information and your overrides are for reference. They do not change model limits.'
        )}
      </p>
      {tool && (
        <>
          {agents.length > 1 && (
            <SettingsSegmentedControl
              ariaLabel={t('accounts.direct.testTool', 'Test with')}
              value={tool}
              options={agents.map((value) => ({ value, label: directAgents[value].label }))}
              onChange={setChoice}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{directAgents[protocol].protocol}</span>
            {busy ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  running.current?.abort()
                  setBusy(false)
                  setResult({ status: 'cancelled', ms: 0 })
                }}
              >
                {t('accounts.direct.cancelProbe', 'Cancel test')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!valid} onClick={() => void test()}>
                {t('accounts.direct.testModel', 'Test model')}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              'accounts.direct.testCost',
              'Sends one short text prompt without chat history. The provider may charge for this request.'
            )}
          </p>
          <p role="status" className="text-xs">
            {busy ? t('accounts.direct.testing', 'Waiting for a reply…') : status}
            {result && result.status !== 'cancelled' && result.ms > 0
              ? ` · ${t('accounts.direct.probeTime', '{{value}} ms', { value: result.ms })}`
              : ''}
          </p>
        </>
      )}
    </div>
  )
}
