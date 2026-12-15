import { useQueuedChatPanes } from '@/components/native-chat/queue/use-queued-chat-panes'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { LiveActivityTasks } from './activity-thread-grouping'
import type { AgentPaneThread, ActivityThreadGroup } from '../threads/activity-thread-types'

export function ActivityTaskJumps({
  tasks,
  groups,
  selectedPaneKey,
  onSelectThread
}: {
  tasks: LiveActivityTasks
  groups: ActivityThreadGroup[]
  selectedPaneKey: string | null
  onSelectThread: (thread: AgentPaneThread) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const panes = useQueuedChatPanes()
  const queued = panes.size
    ? groups.flatMap((group) => group.threads.filter((row) => panes.has(row.paneKey)))
    : []
  if (!tasks.attention.length && !tasks.working.length && !queued.length) {
    return null
  }
  return (
    <div className="flex flex-wrap shrink-0 gap-1 border-b border-border px-1.5 py-1">
      {(['attention', 'working', 'queued'] as const).map((kind) => {
        const rows = kind === 'queued' ? queued : tasks[kind]
        if (!rows.length) {
          return null
        }
        const status =
          kind === 'attention'
            ? t('dashboardPopout.bucket.attention', 'Needs You')
            : kind === 'working'
              ? t('dashboardPopout.bucket.working', 'Working')
              : t('activityInbox.queuedChats', 'Queued chats')
        return (
          <Button
            key={kind}
            type="button"
            size="xs"
            variant="ghost-inset"
            className="min-w-0 shrink"
            aria-label={t('activityInbox.nextTask', '{{status}} ({{total}}) · Open next task', {
              status,
              total: rows.length
            })}
            onClick={() => {
              const current = rows.findIndex((thread) => thread.paneKey === selectedPaneKey)
              onSelectThread(rows[current + 1] ?? rows[0])
            }}
          >
            <span className="truncate">{status}</span>
            <span className="tabular-nums">{rows.length}</span>
            <ChevronRight aria-hidden className="size-3 text-muted-foreground" />
          </Button>
        )
      })}
    </div>
  )
}
