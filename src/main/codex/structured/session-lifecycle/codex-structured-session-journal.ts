import { CodexMcpAppCapture } from '../mcp-apps/codex-mcp-apps'
import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import type { StructuredAgentSessionEventSink } from '../../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import type { CodexDispatchEchoes } from '../turns/codex-structured-dispatch-echo'
import { createCodexJournalTranslator } from '../journal/codex-structured-journal-translation'
import type { CodexJournalTranslator } from '../journal/codex-structured-journal-contracts'
import type { CodexSubagentExecutions } from '../background-work/codex-subagent-executions'
import type {
  CodexSession,
  CodexAcquisitionAttempt,
  CodexStructuredSessionAdapterDeps
} from './codex-structured-session-state'
import {
  codexAcceptedSend,
  codexEchoVia
} from '../journal/codex-structured-journal-translation-turns'

export function createCodexSessionJournalTranslator(input: {
  sink: StructuredAgentSessionEventSink | undefined
  account: () => AgentSessionAccountKind | undefined
  attempt: CodexAcquisitionAttempt
  sessions: Map<string, CodexSession>
  localClock: boolean
  sessionId: string
  acquisitionId: string
  deps: CodexStructuredSessionAdapterDeps
  primaryThreadId: () => string | null
  dispatchEchoes: CodexDispatchEchoes
  subagentExecutions: CodexSubagentExecutions
}): CodexJournalTranslator | null {
  const { sink, account, sessionId, acquisitionId, deps, dispatchEchoes, sessions, attempt } = input
  const acquisition = attempt.window
  const { prompts } = acquisition
  return sink
    ? createCodexJournalTranslator({
        sink,
        account,
        turnRoute: () => {
          const route = attempt.directMetrics
          const session = sessions.get(sessionId)
          if (!session || session.connection !== acquisition.connection) {
            return route
          }
          return {
            ...route,
            model:
              route?.model ?? session.appliedTurnOptions?.model ?? session.reportedOptions.model,
            effort:
              route?.effort ?? session.appliedTurnOptions?.effort ?? session.reportedOptions.effort
          }
        },
        localClock: input.localClock,
        sessionId,
        acquisitionId,
        ...(deps.now ? { now: deps.now } : {}),
        primaryThreadId: input.primaryThreadId,
        dispatchEchoes,
        dispatchRequestOrigin: (clientMessageId) => dispatchEchoes.requestOrigin(clientMessageId),
        dispatchTurnOpener: (threadId, turnId) => dispatchEchoes.turnOpener(threadId, turnId),
        subagentExecutions: input.subagentExecutions,
        mcpApps: new CodexMcpAppCapture(() => {
          const connection = acquisition.connection
          return connection && !connection.closed
            ? (method, params, options) => connection.request(method, params, options)
            : null
        }),
        bindPromptItemId: (journalItemId, threadId, promptKey, turnId) =>
          prompts.bindJournalItemId(journalItemId, threadId, promptKey, turnId),
        clearPromptTurn: (threadId, turnId) => prompts.clearTurn(threadId, turnId),
        onUserMessageEcho: (clientMessageId, providerIdentity) => {
          // Read before settling: settling forgets how the send was written.
          const via = codexEchoVia(dispatchEchoes, clientMessageId, providerIdentity)
          // Duplicate exact echoes retry receipt persistence while the send remains unsettled.
          dispatchEchoes.settle(clientMessageId)
          deps.onDispatchSettledLate?.({
            sessionId,
            clientMessageId,
            ...codexAcceptedSend(sessionId, providerIdentity, via)
          })
        }
      })
    : null
}
