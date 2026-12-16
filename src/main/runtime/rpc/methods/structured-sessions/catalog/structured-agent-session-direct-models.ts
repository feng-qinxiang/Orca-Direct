import { directEffort, directOptions } from '../../../../../../shared/agent-accounts/direct-options'
import {
  directCapabilities,
  directModelSettings,
  type DirectPhoneChat
} from '../../../../../../shared/agent-accounts/direct-profiles'
import { hasAppEnvironment } from '../../../../../../shared/app-lifecycle/app-environment'
import { DirectModelsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { createHash } from 'node:crypto'
import { isPersonRpcCaller } from '../../../callers/rpc-caller-identity'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'

export const directModelsMethod = defineMethod({
  name: 'agentSession.directModels',
  permission: 'workspace',
  share: 'not-shared',
  params: DirectModelsParams,
  handler: async (
    { sessionId, agent, catalog, knownCatalog, change },
    ctx
  ): Promise<DirectPhoneChat | null> => {
    if (
      ctx.clientKind !== 'mobile' ||
      ctx.callerScope?.kind !== 'mobile' ||
      ctx.caller?.kind !== 'paired-device' ||
      !isPersonRpcCaller(ctx) ||
      (process.platform !== 'darwin' && process.platform !== 'win32') ||
      !hasAppEnvironment()
    ) {
      return null
    }
    const host = await requireInstalledStructuredHost(ctx, sessionId)
    const { directChat } = await import('../../../../../endpoint-profiles/direct-chat')
    const chat = await directChat(
      sessionId,
      agent,
      change && { expected: change.expected, choice: change.choice },
      change?.fence
    )
    const record = host.deps.store.getRecord(sessionId)
    if (
      !chat ||
      !record ||
      record.provider !== agent ||
      (!chat.profiles.length && !chat.selected)
    ) {
      return null
    }
    const { selected } = chat
    const main =
      selected &&
      chat.profiles.find((p) => p.id === selected.id && p.models.includes(selected.model))
    const { effort, hideEffort, canSetEffort } = directEffort(
      main,
      agent,
      selected?.model,
      selected?.effort
    )
    const profiles = chat.profiles.flatMap((p) => {
      const ids = catalog
        ? p.models
        : p.models.filter(
            (model) =>
              (selected?.id === p.id && selected.model === model) ||
              (selected?.subagent?.id === p.id && selected.subagent.model === model)
          )
      if (!ids.length) {
        return []
      }
      return [
        {
          id: p.id,
          name: p.name,
          models: ids.map((model) => {
            const settings = directModelSettings(p, model)
            const options = directOptions(p, agent, model)
            const capabilities = directCapabilities(settings)
            return {
              model,
              alias: settings?.alias,
              favorite: settings?.favorite,
              ...capabilities,
              context: options.context ?? capabilities.context,
              efforts: options.efforts.length ? options.efforts : undefined,
              canSetFast: options.fast || undefined,
              canSetContext: options.context ? true : undefined
            }
          })
        }
      ]
    })
    const catalogVersion = catalog
      ? createHash('sha256').update(JSON.stringify(profiles)).digest('hex')
      : undefined
    return {
      selected,
      fence: record.lease.runtimeFence,
      hideEffort,
      canSetEffort: canSetEffort || undefined,
      fixedEffort: hideEffort ? effort : undefined,
      catalogVersion,
      profiles: catalogVersion && catalogVersion === knownCatalog ? [] : profiles
    }
  }
})
