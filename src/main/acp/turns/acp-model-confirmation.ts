import {
  agentSessionFailureFact,
  providerDiagnostic,
  withProviderDiagnostic,
  type SubmissionRejectionFact
} from '../../../shared/agent-session/failures/agent-session-failure'
import type { AgentSessionExecutionOptions } from '../../../shared/agent-session/options/protocol/agent-session-execution-options'
import { AgentSessionOptionRejectedError } from '../../native-chat/agent-session-wire/options/structured-agent-session-option-error'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'

const MODEL_CHANGED_DETAIL =
  'the model changed before this could run. Try again to confirm the selected model'

export function modelConfirmationRejected(detail: string): AgentSessionOptionRejectedError {
  return withProviderDiagnostic(
    new AgentSessionOptionRejectedError(detail),
    providerDiagnostic(detail, 'person')
  )
}

/** Fills the live session model on dialects whose reported model needs native confirmation. */
export function withRequiredAcpModel(
  session: Pick<AcpStructuredSession, 'spec' | 'options' | 'turns'>,
  requested: AgentSessionExecutionOptions | undefined
): AgentSessionExecutionOptions | undefined {
  if (session.options.directModel) {
    // Direct DSH controls reasoning at the proxy, even for queued turns saved on another model.
    if (session.spec.agent === 'dsh') {
      return { interactionMode: requested?.interactionMode, model: session.options.directModel }
    }
    return { ...requested, model: session.options.directModel }
  }
  if (!session.spec.dialect.requiresModelWrite || session.turns?.steerCancel.is('recycling')) {
    return requested
  }
  if (requested?.model !== undefined) {
    return requested
  }
  const current = session.options.currentModel()
  return current ? { ...requested, model: current } : requested
}

function unconfirmedModelRejection(
  session: Pick<AcpStructuredSession, 'spec' | 'options' | 'turns'>,
  expectedModel: string | undefined
): SubmissionRejectionFact | null {
  const { directModel } = session.options
  if (
    (!directModel && !session.spec.dialect.requiresModelWrite) ||
    session.turns?.steerCancel.is('recycling')
  ) {
    return null
  }
  const target = directModel ?? expectedModel ?? session.options.currentModel()
  const actual = directModel
    ? session.options.concreteModelId()
    : session.options.appliedInput.get('model')
  return target && actual !== target
    ? agentSessionFailureFact('providerRejected', {
        detail: providerDiagnostic(MODEL_CHANGED_DETAIL, 'person')
      })
    : null
}

/** Verifies native model confirmation still holds right before dispatching a prompt. */
export function assertAcpConfirmedModel(
  session: Pick<AcpStructuredSession, 'spec' | 'options' | 'turns'>,
  expectedModel: string | undefined
): void {
  if (unconfirmedModelRejection(session, expectedModel)) {
    throw modelConfirmationRejected(MODEL_CHANGED_DETAIL)
  }
}

/** Guard attached to queued steers so release rechecks model confirmation after an active turn ends. */
export function acpTurnModelGuard(
  session: Pick<AcpStructuredSession, 'spec' | 'options' | 'turns'>,
  expectedModel: string | undefined
): { rejectBeforeStart?: () => SubmissionRejectionFact | null } {
  return session.options.directModel || session.spec.dialect.requiresModelWrite
    ? { rejectBeforeStart: () => unconfirmedModelRejection(session, expectedModel) }
    : {}
}
