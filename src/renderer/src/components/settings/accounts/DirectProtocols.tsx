import { useTranslate } from '@/i18n/use-translate'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  directAgents,
  directUsesChat,
  directAgentIds as agents,
  type DirectDraft
} from '../../../../../shared/agent-accounts/direct-profiles'

export function DirectProtocols({
  draft,
  setDraft
}: {
  draft: DirectDraft
  setDraft: (draft: DirectDraft) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          {t('accounts.direct.tools', 'Supported tools and protocols')}
        </legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
          {agents.map((a) => (
            <Label key={a} className="flex items-center">
              <Checkbox
                checked={draft.agents.includes(a)}
                onCheckedChange={(v) =>
                  setDraft({
                    ...draft,
                    agents: v === true ? [...draft.agents, a] : draft.agents.filter((k) => k !== a)
                  })
                }
              />
              <span className="min-w-0">
                {directAgents[a].label}
                <span className="block text-xs text-muted-foreground">
                  {draft.chatCompletions && (a === 'claude' || a === 'codex')
                    ? directAgents.opencode.protocol
                    : directAgents[a].protocol}
                </span>
              </span>
            </Label>
          ))}
        </div>
      </fieldset>
      {draft.agents.some((a) => a === 'claude' || a === 'codex') && (
        <Label className="flex items-center">
          <Checkbox
            checked={!!draft.chatCompletions}
            onCheckedChange={(v) =>
              setDraft({ ...draft, chatCompletions: v === true || undefined })
            }
          />
          {t(
            'accounts.direct.translate',
            'Use the local proxy for Claude Code and Codex with OpenAI Chat Completions (Bearer)'
          )}
        </Label>
      )}
      {draft.agents.includes('claude') &&
        (!draft.chatCompletions || draft.models.some((id) => !directUsesChat(draft, id))) && (
          <Label className="flex items-center">
            <Checkbox
              checked={draft.auth === 'api-key'}
              onCheckedChange={(v) =>
                setDraft({ ...draft, auth: v === true ? 'api-key' : 'bearer' })
              }
            />
            {t('accounts.direct.auth', 'Use x-api-key for Claude Code instead of Bearer')}
          </Label>
        )}
    </>
  )
}
