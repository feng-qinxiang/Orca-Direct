import { app, shell, type BrowserWindow } from 'electron'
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

// Direct publishes a locally signed ZIP and an unsigned installer. Never stage an upstream binary.
export class DirectUpdater extends UpdaterSetup {
  private request?: AbortController
  private manual = false
  private skipDelay = false

  override setupAutoUpdater(window: BrowserWindow | null, opts?: UpdaterSetupOptions): void {
    this.getMainWindow = opts?.getMainWindow ?? (() => window)
    this.getTeamUpdatePolicy = opts?.getTeamUpdatePolicy ?? null
    this.getAutomaticUpdateMode = opts?.getAutomaticUpdateMode ?? null
    this.getUpdateDelayDays = opts?.getUpdateDelayDays ?? null
    this.persistLastUpdateCheckAt = opts?.setLastUpdateCheckAt ?? null
    this.updateInstallMode = opts?.installMode ?? 'interactive'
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
    if (
      !automatic &&
      status.state === 'available' &&
      status.releaseUrl &&
      !this.isTeamUpdatesDisabled()
    ) {
      void shell.openExternal(status.releaseUrl).catch(() =>
        this.sendStatus({
          state: 'error',
          userInitiated: true,
          version: status.version,
          message: 'Could not open the Orca Direct release page.'
        })
      )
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
