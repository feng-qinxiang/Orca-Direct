import { app, type BrowserWindow } from 'electron'
import type { ReleaseBuild } from '../../../shared/updater/release-channel'
import type {
  InstallReadiness,
  QuitAndInstallAdmission,
  UpdateCheckOptions
} from '../../../shared/updater/update-status-types'
import { updaterCodedMessage } from '../../../shared/updater/updater-failure-copy'
import { directReleaseStatus, fetchDirectRelease } from '../releases/direct-release'
import { UpdaterSetup, type UpdaterSetupOptions } from './updater-setup'
import { AUTO_UPDATE_CHECK_INTERVAL_MS, AUTO_UPDATE_RETRY_INTERVAL_MS } from './updater-state'

import { fullAppWindows } from '../../window/app-window-registry'
import { prepareRendererForUpdate } from '../../window/renderer-relays/native-unload-coordinator'
import { mainProcessState } from '../../startup/main-process-state'
import {
  clearInstalledDirectPackage,
  prepareDirectInstall,
  type DirectInstall
} from './direct-install'
import {
  freezeWindowListForInstaller,
  releaseSessionsForInstaller
} from './updater-installer-session-release'
import { wslMoveInstallHold } from './updater-wsl-move-install-hold'
import { hasAutomaticInstallBlockingWork } from './automatic-install-blocking-work'

// Direct uses its own signed release manifest. Never stage an upstream binary.
export class DirectUpdater extends UpdaterSetup {
  private request?: AbortController
  private updating = false
  private manual = false
  private skipDelay = false

  override setupAutoUpdater(window: BrowserWindow | null, opts?: UpdaterSetupOptions): void {
    this.getMainWindow = opts?.getMainWindow ?? (() => window)
    this.getTeamUpdatePolicy = opts?.getTeamUpdatePolicy ?? null
    this.getAutomaticUpdateMode = opts?.getAutomaticUpdateMode ?? null
    this.getUpdateDelayDays = opts?.getUpdateDelayDays ?? null
    this.persistLastUpdateCheckAt = opts?.setLastUpdateCheckAt ?? null
    this.updateInstallMode = opts?.installMode ?? 'interactive'
    this.onBeforeQuitCleanup = opts?.onBeforeQuit ?? null
    this.onBeforeQuitFailure = 'abort'
    if (app.isPackaged && this.updateInstallMode === 'interactive') {
      void clearInstalledDirectPackage()
    }
    this.applyAutomaticUpdatesSetting()
  }

  override applyAutomaticUpdatesSetting(): void {
    if (!this.areBackgroundUpdateChecksEnabled() && !this.manual) {
      this.request?.abort()
      this.request = undefined
      if (this.currentStatus.state === 'checking') {
        this.sendStatus({ state: 'idle' })
      }
    }
    this.schedule(15000)
  }

  private schedule(delay: number): void {
    this.clearAutomaticUpdateTimers()
    if (this.updateInstallMode === 'interactive' && this.areBackgroundUpdateChecksEnabled()) {
      this.autoUpdateCheckTimer = setTimeout(() => this.checkForUpdates(), delay)
    }
  }

  override checkForUpdates(): void {
    if (this.areBackgroundUpdateChecksEnabled()) {
      void this.checkDirect(false)
    }
  }

  override checkForUpdatesFromMenu(options?: UpdateCheckOptions): void {
    void this.checkDirect(true, options?.ignoreUpdateDelay === true)
  }

  private async checkDirect(manual: boolean, skipDelay = false): Promise<void> {
    if (this.updating) {
      return
    }
    if (this.isTeamUpdatesDisabled()) {
      if (manual) {
        this.sendStatus({
          state: 'error',
          userInitiated: true,
          ...updaterCodedMessage('teamUpdatePolicy')
        })
      }
      return
    }
    this.manual ||= manual
    this.skipDelay ||= skipDelay
    if (this.request) {
      return
    }
    const request = new AbortController()
    this.request = request
    const previous = this.currentStatus
    this.sendStatus({ state: 'checking', userInitiated: manual })
    let delay = AUTO_UPDATE_RETRY_INTERVAL_MS
    try {
      const data = await fetchDirectRelease(
        AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
      )
      if (this.request !== request) {
        return
      }
      const days =
        this.getTeamUpdatePolicy?.()?.updateDelayDays ??
        (this.skipDelay ? 0 : (this.getUpdateDelayDays?.() ?? 0))
      const status = directReleaseStatus(data, app.getVersion(), days)
      this.availableVersion = status.state === 'available' ? status.version : null
      this.sendStatus(
        status.state === 'not-available' ? { ...status, userInitiated: this.manual } : status
      )
      this.recordCompletedUpdateCheck()
      delay = AUTO_UPDATE_CHECK_INTERVAL_MS
    } catch {
      if (this.request === request) {
        this.sendStatus(
          this.manual
            ? {
                state: 'error',
                userInitiated: true,
                ...updaterCodedMessage('releaseListUnreadable', { channel: 'Orca Direct' })
              }
            : previous
        )
      }
    } finally {
      if (this.request === request) {
        this.request = undefined
        this.manual = false
        this.skipDelay = false
        this.schedule(delay)
      }
    }
  }

  override downloadUpdate(automatic = false): void {
    const status = this.currentStatus
    const version = this.availableVersion
    if (
      automatic ||
      this.updating ||
      !version ||
      !app.isPackaged ||
      this.updateInstallMode !== 'interactive' ||
      !(status.state === 'available' || (status.state === 'error' && status.retryable !== false)) ||
      status.version !== version ||
      this.holdUpdateForTeamPolicy(version, false)
    ) {
      return
    }
    this.updating = true
    this.clearAutomaticUpdateTimers()
    void this.installDirect(version)
  }

  private async installDirect(version: string): Promise<void> {
    const progress = (percent: number) =>
      this.sendStatus({ state: 'downloading', version, percent })
    progress(0)
    let prepared: DirectInstall | undefined
    let failure:
      | 'directDownloadFailed'
      | 'automaticInstallCheckpointFailed'
      | 'installerStartFailed'
      | 'teamUpdatePolicy'
      | 'directWorkBusy' = 'directDownloadFailed'
    let holdMessage: string | undefined
    const checkInstall = () => {
      if (!this.allowsCurrentTeamUpdate(version)) {
        failure = 'teamUpdatePolicy'
        throw new Error('Direct update blocked by team policy')
      }
      holdMessage = wslMoveInstallHold()?.message
      if (holdMessage || hasAutomaticInstallBlockingWork()) {
        failure = 'directWorkBusy'
        throw new Error('An active session would be interrupted')
      }
    }
    try {
      prepared = await prepareDirectInstall(version, progress)
      checkInstall()
      this.quitAndInstallInProgress = true
      this.sendStatus({ state: 'downloaded', version, installing: true })
      failure = 'automaticInstallCheckpointFailed'
      const windows = fullAppWindows()
      const cancellations: (() => void)[] = []
      this.cancelRendererInstallPreparation = () => cancellations.forEach((cancel) => cancel())
      for (const { window } of windows) {
        const cancel = await prepareRendererForUpdate(window.webContents)
        if (!cancel) {
          throw new Error('Update checkpoint failed')
        }
        cancellations.push(cancel)
      }
      await this.runBeforeUpdateQuitCleanup()
      const checkWindows = () => {
        const current = fullAppWindows()
        if (
          mainProcessState.isQuitting ||
          !windows.length ||
          windows.length !== current.length ||
          current.some((entry) => !windows.includes(entry))
        ) {
          failure = 'automaticInstallCheckpointFailed'
          throw new Error('Windows changed while preparing Direct update')
        }
        checkInstall()
      }
      checkWindows()
      failure = 'installerStartFailed'
      await prepared.start(windows.map(({ window }) => window))
      checkWindows()
      freezeWindowListForInstaller()
      this.quittingForUpdate = true
      this.quitAndInstallNativeInvoked = true
      this.commitInFlightInstall()
      try {
        releaseSessionsForInstaller()
      } finally {
        app.quit()
      }
    } catch {
      if (!this.updateInstallCommitted) {
        this.resetQuitForUpdateState()
        this.sendStatus(
          {
            state: 'error',
            userInitiated: true,
            failurePhase: 'download',
            version,
            ...(holdMessage ? { message: holdMessage } : updaterCodedMessage(failure))
          },
          { force: true }
        )
      }
    } finally {
      if (!this.updateInstallCommitted) {
        await prepared?.discard?.().catch(() => {})
        this.updating = false
        this.schedule(AUTO_UPDATE_CHECK_INTERVAL_MS)
      }
    }
  }

  override quitAndInstall(): QuitAndInstallAdmission {
    return { accepted: false, reason: 'unsupported-install' }
  }

  override getInstallReadiness(): InstallReadiness {
    return { ok: false, reason: 'unsupported-install' }
  }

  override async listAvailableReleaseBuilds(): Promise<ReleaseBuild[]> {
    return []
  }
}
