import { gt, valid } from 'semver'
import { z } from 'zod'
import { readFetchResponseJsonWithinLimit } from '../../../shared/network/fetch-response-body'
import {
  DIRECT_RELEASE_REPO,
  directVersion,
  getReleaseNotesUrlForVersion
} from '../../../shared/updater/release-channel'
import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import { updateDelayDaysToMs } from '../../../shared/updater/update-delay'
import { getMainHttpClient } from '../../network/http-client'

export function directReleaseStatus(
  data: unknown,
  installed: string,
  delayDays: number
): UpdateStatus {
  const release = z
    .object({
      tag_name: z.string(),
      draft: z.literal(false),
      prerelease: z.literal(false),
      published_at: z.string(),
      assets: z.array(z.object({ name: z.string(), state: z.string(), size: z.number() }))
    })
    .parse(data)
  const version = directVersion(release.tag_name)
  const current = directVersion(installed)
  const releasedAt = Date.parse(release.published_at)
  if (
    !version ||
    release.tag_name !== `v${version}` ||
    !valid(version) ||
    !current ||
    !valid(current) ||
    !Number.isFinite(releasedAt)
  ) {
    throw new Error('Invalid Direct release')
  }
  if (!gt(version, current)) {
    return { state: 'not-available' }
  }
  for (const name of [
    'Orca-Direct-macOS-arm64.zip',
    'Orca-Direct-Windows-x64-Setup.exe',
    'SHA256SUMS.txt',
    'Direct-update.json'
  ]) {
    if (
      !release.assets.some(
        (asset) => asset.name === name && asset.state === 'uploaded' && asset.size > 0
      )
    ) {
      throw new Error('Incomplete Direct release')
    }
  }
  const availableAt = releasedAt + updateDelayDaysToMs(delayDays)
  if (delayDays > 0 && availableAt > Date.now()) {
    return {
      state: 'not-available',
      delayedUpdate: {
        version,
        releasedAt: release.published_at,
        availableAt: new Date(availableAt).toISOString(),
        delayDays
      }
    }
  }
  return {
    state: 'available',
    version,
    releaseUrl: getReleaseNotesUrlForVersion(version),
    changelog: null
  }
}

export async function fetchDirectRelease(signal: AbortSignal): Promise<unknown> {
  const response = await getMainHttpClient().fetch(
    `https://api.github.com/repos/${DIRECT_RELEASE_REPO}/releases/latest`,
    {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store'
    }
  )
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Direct release check failed')
  }
  return readFetchResponseJsonWithinLimit<unknown>(response, 512 * 1024)
}
