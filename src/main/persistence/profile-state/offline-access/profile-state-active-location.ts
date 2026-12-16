import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getOrcaProfileDataFile,
  getOrcaProfileStateDatabaseFile
} from '../../../../shared/orca-profiles/profile-state-storage-paths'
import type { ProfileStateOfflineLocation } from './profile-state-offline-settings'
import { ProfileStateRecoveryCommandError } from '../../../../shared/orca-profiles/profile-state-recovery-command'

export function getActiveProfileStateLocation(
  userDataPath: string,
  selectedProfileId?: string
): ProfileStateOfflineLocation | undefined {
  const indexPath = join(userDataPath, 'orca-profile-index.json')
  let foundIndex = false
  for (const candidate of [indexPath, `${indexPath}.bak`]) {
    if (!existsSync(candidate)) {
      continue
    }
    foundIndex = true
    try {
      const location = parseLocation(
        readFileSync(candidate, 'utf-8'),
        userDataPath,
        selectedProfileId
      )
      if (location) {
        return location
      }
    } catch {
      // Try the index backup before failing closed.
    }
  }
  if (!foundIndex) {
    return undefined
  }
  throw new ProfileStateRecoveryCommandError(
    'runtime_error',
    `Could not resolve ${selectedProfileId ?? 'active'} profile from index ${indexPath}`
  )
}

export async function getActiveProfileStateLocationAsync(
  userDataPath: string
): Promise<ProfileStateOfflineLocation | undefined> {
  const indexPath = join(userDataPath, 'orca-profile-index.json')
  let foundIndex = false
  for (const path of [indexPath, `${indexPath}.bak`]) {
    try {
      const data = await readFile(path, 'utf8')
      foundIndex = true
      const location = parseLocation(data, userDataPath)
      if (location) {
        return location
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        foundIndex = true
      }
    }
  }
  if (foundIndex) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      `Could not resolve active profile from index ${indexPath}`
    )
  }
  return undefined
}

function parseLocation(
  data: string,
  userDataPath: string,
  selectedProfileId?: string
): ProfileStateOfflineLocation | undefined {
  const parsed: unknown = JSON.parse(data)
  if (!isRecord(parsed) || !Array.isArray(parsed.profiles)) {
    return undefined
  }
  const profileId = selectedProfileId ?? parsed.activeProfileId
  if (
    typeof profileId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(profileId) ||
    !parsed.profiles.some((profile) => isRecord(profile) && profile.id === profileId)
  ) {
    return undefined
  }
  return {
    dataFile: getOrcaProfileDataFile(profileId, userDataPath),
    databaseFile: getOrcaProfileStateDatabaseFile(profileId, userDataPath),
    profileId
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
