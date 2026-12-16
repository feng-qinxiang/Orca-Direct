import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'

const DIAGNOSTICS_CHANNELS = [
  'diagnostics:getStatus',
  'diagnostics:collectBundle',
  'diagnostics:uploadBundle',
  'diagnostics:openBundlePreview',
  'diagnostics:discardBundlePreview',
  'diagnostics:deleteBundle'
] as const

const DEVELOPER_PERMISSION_CHANNELS = [
  'developerPermissions:getStatus',
  'developerPermissions:request',
  'developerPermissions:openSettings',
  'developerPermissions:testLocalNetworkConnection'
] as const

const COMPUTER_USE_PERMISSION_CHANNELS = [
  'computerUsePermissions:openSetup',
  'computerUsePermissions:getStatus',
  'computerUsePermissions:reset'
] as const

const OPENCODE_GO_CREDENTIALS_CHANNELS = [
  'opencodeGoCredentials:getStatus',
  'opencodeGoCredentials:saveApiKey',
  'opencodeGoCredentials:clearApiKey'
] as const

const MINIMAX_CREDENTIALS_CHANNELS = [
  'minimaxCredentials:getStatus',
  'minimaxCredentials:saveCookie',
  'minimaxCredentials:clearCookie',
  'minimaxCredentials:saveApiKey',
  'minimaxCredentials:clearApiKey'
] as const

const ZCODE_PLAN_CREDENTIALS_CHANNELS = [
  'zcodePlanCredentials:getStatus',
  'zcodePlanCredentials:saveApiKey',
  'zcodePlanCredentials:clearApiKey'
] as const

const DEEPSEEK_CREDENTIALS_CHANNELS = [
  'deepseekCredentials:getStatus',
  'deepseekCredentials:saveApiKey',
  'deepseekCredentials:clearApiKey'
] as const

const GROK_ACCOUNT_CHANNELS = ['grokAccounts:getStatus'] as const

const CURSOR_ACCOUNT_CHANNELS = ['cursorAccounts:getStatus'] as const

const COPILOT_ACCOUNT_CHANNELS = ['copilotAccounts:getStatus'] as const

export function registerLazyAccountAndDiagnosticIpcHandlers(rateLimits: RateLimitService): void {
  registerLazyIpcHandleGroup(DIAGNOSTICS_CHANNELS, async (ipc) => {
    const { registerDiagnosticsHandlers } = await import('../diagnostics')
    registerDiagnosticsHandlers(ipc)
  })

  registerLazyIpcHandleGroup(['diagnostics:readFrameWindowState'], async (ipc) => {
    const { registerFrameWindowStateHandler } = await import('../frame-window-state')
    registerFrameWindowStateHandler(ipc)
  })

  registerLazyIpcHandleGroup(DEVELOPER_PERMISSION_CHANNELS, async (ipc) => {
    const { registerDeveloperPermissionHandlers } =
      await import('../developer-permissions/developer-permissions')
    registerDeveloperPermissionHandlers(ipc)
  })

  registerLazyIpcHandleGroup(COMPUTER_USE_PERMISSION_CHANNELS, async (ipc) => {
    const { registerComputerUsePermissionHandlers } = await import('../computer-use-permissions')
    registerComputerUsePermissionHandlers(ipc)
  })

  registerLazyIpcHandleGroup(OPENCODE_GO_CREDENTIALS_CHANNELS, async (ipc) => {
    const { registerOpenCodeGoCredentialsHandlers } =
      await import('../accounts/opencode-go-credentials')
    registerOpenCodeGoCredentialsHandlers(rateLimits, ipc)
  })

  registerLazyIpcHandleGroup(MINIMAX_CREDENTIALS_CHANNELS, async (ipc) => {
    const { registerMiniMaxCredentialsHandlers } = await import('../accounts/minimax-credentials')
    registerMiniMaxCredentialsHandlers(rateLimits, ipc)
  })

  registerLazyIpcHandleGroup(ZCODE_PLAN_CREDENTIALS_CHANNELS, async (ipc) => {
    const { registerZcodePlanCredentialsHandlers } =
      await import('../accounts/zcode-plan-credentials')
    registerZcodePlanCredentialsHandlers(rateLimits, ipc)
  })

  if (process.platform === 'darwin' || process.platform === 'win32') {
    registerLazyIpcHandleGroup(
      [
        'directProfiles:chat',
        'directProfiles:list',
        'directProfiles:save',
        'directProfiles:setEnabled',
        'directProfiles:favorite',
        'directProfiles:reorder',
        'directProfiles:remove',
        'directProfiles:select',
        'directProfiles:selectTask',
        'directProfiles:polish',
        'directProfiles:probe',
        'directProfiles:models'
      ],
      async (ipc) => {
        const profiles = await import('../../endpoint-profiles/direct-launch')
        const { directChat } = await import('../../endpoint-profiles/direct-chat')
        ipc.handle('directProfiles:chat', (_, id: unknown, tool: unknown, change: unknown) =>
          directChat(id, tool, change)
        )
        ipc.handle('directProfiles:list', () => profiles.listDirectProfiles())
        const { broadcastToFullWindowsOrFallback } =
          await import('../../host/full-window-broadcast-port')
        const preferences = await import('../../endpoint-profiles/direct-preferences')
        const changed = <T>(state: T): T => {
          broadcastToFullWindowsOrFallback(null, 'directProfiles:changed')
          return state
        }
        ipc.handle('directProfiles:setEnabled', (_, id: unknown, enabled: unknown) =>
          preferences.setDirectEnabled(id, enabled).then(changed)
        )
        ipc.handle('directProfiles:favorite', (_, id: unknown, model: unknown, value: unknown) =>
          preferences.setDirectFavorite(id, model, value).then(changed)
        )
        ipc.handle('directProfiles:reorder', (_, ids: unknown) =>
          preferences.reorderDirectProfiles(ids).then(changed)
        )
        ipc.handle('directProfiles:save', (_, draft: unknown, expected: unknown) =>
          profiles.saveDirectProfile(draft, expected).then(changed)
        )
        ipc.handle('directProfiles:remove', (_, id: unknown) =>
          profiles.removeDirectProfile(id).then(changed)
        )
        ipc.handle('directProfiles:select', (_, agent: unknown, selection: unknown) =>
          profiles.selectDirectModel(agent, selection).then(changed)
        )
        ipc.handle('directProfiles:selectTask', (_, task: unknown, choice: unknown) =>
          profiles.selectDirectTask(task, choice).then(changed)
        )
        for (const channel of ['directProfiles:probe', 'directProfiles:polish'] as const) {
          const active = new Map<number, AbortController>()
          ipc.handle(channel, async ({ sender }, data: unknown, tool: unknown, model: unknown) => {
            const id = sender.id
            active.get(id)?.abort()
            if (data === null) {
              return channel === 'directProfiles:polish' ? null : { status: 'cancelled', ms: 0 }
            }
            const controller = new AbortController()
            const abort = () => controller.abort()
            active.set(id, controller)
            sender.once('destroyed', abort)
            try {
              if (channel === 'directProfiles:polish') {
                const { polishDirectDraft } = await import('../../endpoint-profiles/direct-task')
                return await polishDirectDraft(data, controller.signal)
              }
              const { probeDirectModel } = await import('../../endpoint-profiles/direct-probe')
              return await probeDirectModel(data, tool, model, controller.signal)
            } finally {
              sender.removeListener('destroyed', abort)
              if (active.get(id) === controller) {
                active.delete(id)
              }
            }
          })
        }
        ipc.handle('directProfiles:models', (_, draft: unknown, agent: unknown) =>
          profiles.discoverDirectModels(draft, agent)
        )
      }
    )
  }

  registerLazyIpcHandleGroup(DEEPSEEK_CREDENTIALS_CHANNELS, async (ipc) => {
    const { registerDeepSeekCredentialsHandlers } = await import('../accounts/deepseek-credentials')
    registerDeepSeekCredentialsHandlers(rateLimits, ipc)
  })

  registerLazyIpcHandleGroup(GROK_ACCOUNT_CHANNELS, async (ipc) => {
    const { registerGrokAccountHandlers } = await import('../accounts/grok-accounts')
    registerGrokAccountHandlers(ipc)
  })

  registerLazyIpcHandleGroup(CURSOR_ACCOUNT_CHANNELS, async (ipc) => {
    const { registerCursorAccountHandlers } = await import('../accounts/cursor-accounts')
    registerCursorAccountHandlers(ipc)
  })

  registerLazyIpcHandleGroup(COPILOT_ACCOUNT_CHANNELS, async (ipc) => {
    const { registerCopilotAccountHandlers } = await import('../accounts/copilot-accounts')
    registerCopilotAccountHandlers(ipc)
  })
}
