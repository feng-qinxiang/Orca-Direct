import { createHash } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  requireEncryptedSecretStore,
  sealProjectSecretString,
  writePrivateSecretStoreFile
} from '../credentials/project-secrets/project-secret-sealing'
import { runProcess } from '@orca/process-host'
import type { DirectProfile } from '../../shared/agent-accounts/direct-profiles'
// Bind each item to its actual destination. Editing a URL must never forward the old key.
function account(p: Pick<DirectProfile, 'id' | 'baseUrl'>): string {
  return createHash('sha256').update(`${p.id}:${p.baseUrl}`).digest('hex')
}
const service = 'dev.orca.direct-profiles'
export async function credential(
  p: Pick<DirectProfile, 'id' | 'baseUrl'>,
  op: 'read' | 'remove' | 'save',
  value?: string
): Promise<string> {
  const id = account(p)
  if (process.platform === 'win32') {
    const path = join(getAppEnvironment().getPath('userData'), 'direct-profiles', 'keys', id)
    if (op === 'remove') {
      await rm(path, { force: true })
      return ''
    }
    const store = requireEncryptedSecretStore()
    if (store.describeSealing?.().kind !== 'os-keychain' || store.mockKeychain?.()) {
      throw new Error('Windows credential protection unavailable.')
    }
    if (op === 'save') {
      if (!value) {
        throw new Error('Missing provider key.')
      }
      await writePrivateSecretStoreFile(path, await sealProjectSecretString(`${id}:${value}`))
      return ''
    }
    const cipher = Buffer.from(await readFile(path, 'utf8'), 'base64')
    const plain = store.decryptStringAsync
      ? await store.decryptStringAsync(cipher)
      : store.decryptString(cipher)
    const key = plain.slice(id.length + 1)
    if (!plain.startsWith(`${id}:`) || !/^[!-~]{1,2200}$/.test(key)) {
      throw new Error('Invalid Windows provider key.')
    }
    return key
  }
  if (process.platform !== 'darwin') {
    throw new Error('Unsupported credential store.')
  }
  const input =
    op === 'save'
      ? `add-generic-password -U -s ${service} -a ${id} -w ${Buffer.from(value ?? '').toString('base64')}\n`
      : undefined
  const result = await runProcess({
    program: '/usr/bin/security',
    args: input
      ? ['-i']
      : [
          op === 'read' ? 'find-generic-password' : 'delete-generic-password',
          '-s',
          service,
          '-a',
          id,
          ...(op === 'read' ? ['-w'] : [])
        ],
    input,
    timeoutMs: 15000,
    maxOutputBytes: 8192
  }).catch(() => null)
  if (op === 'remove' && result?.code === 44) {
    return ''
  }
  if (!result || result.code !== 0 || result.timedOut || result.outputTruncated || result.signal) {
    throw new Error('macOS Keychain unavailable. Unlock it or re-enter the provider key.')
  }
  if (op !== 'read') {
    return ''
  }
  const key = Buffer.from(String(result.stdout).trim(), 'base64').toString('utf8')
  if (!/^[!-~]{1,2200}$/.test(key)) {
    throw new Error('Invalid provider key in macOS Keychain.')
  }
  return key
}
