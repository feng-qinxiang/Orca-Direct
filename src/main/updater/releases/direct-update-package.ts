import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { readFetchResponseJsonWithinLimit } from '../../../shared/network/fetch-response-body'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { DIRECT_RELEASE_REPO, directVersion } from '../../../shared/updater/release-channel'
import { getMainHttpClient } from '../../network/http-client'

export const directInstaller = 'Orca-Direct-Windows-x64-Setup.exe'
export const directArchive = 'Orca-Direct-macOS-arm64.zip'
const asset = lazyZodSchema(() =>
  z.object({
    name: z.string(),
    size: z
      .number()
      .int()
      .positive()
      .max(1024 ** 3),
    sha256: z.string().regex(/^[0-9a-f]{64}$/)
  })
)
type Asset = z.infer<typeof asset>

export function verifiedDirectAsset(
  data: unknown,
  version: string,
  name: typeof directInstaller | typeof directArchive,
  publicKey: string
): Asset {
  const { payload, signature } = z
    .object({ payload: z.string(), signature: z.string() })
    .parse(data)
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    type: 'spki',
    format: 'der'
  })
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))
  ) {
    throw new Error('Invalid Direct release signature')
  }
  const { assets } = z
    .object({
      product: z.literal('dev.orca.direct'),
      tag: z.literal(`v${version}`),
      assets: z.array(asset)
    })
    .parse(JSON.parse(payload))
  const matches = assets.filter((entry) => entry.name === name)
  if (matches.length !== 1) {
    throw new Error('Missing or ambiguous Direct asset')
  }
  return matches[0]
}

async function fetchAsset(version: string, name: string, signal: AbortSignal): Promise<Response> {
  const response = await getMainHttpClient().fetch(
    `https://github.com/${DIRECT_RELEASE_REPO}/releases/download/v${version}/${name}`,
    { signal, credentials: 'omit', cache: 'no-store' }
  )
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error('Direct release download failed')
  }
  return response
}

export async function verifiedFile(path: string, expected: Asset): Promise<boolean> {
  const stat = await lstat(path).catch(() => null)
  if (!stat?.isFile() || stat.size !== expected.size) {
    return false
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk)
  }
  return hash.digest('hex') === expected.sha256
}

export async function downloadDirectPackage(
  directory: string,
  version: string,
  name: typeof directInstaller | typeof directArchive,
  publicKey: string,
  progress: (percent: number) => void
): Promise<{ path: string; expected: Asset }> {
  if (!version || version !== directVersion(version)) {
    throw new Error('Invalid Direct version')
  }
  const manifest = await fetchAsset(version, 'Direct-update.json', AbortSignal.timeout(30000))
  const expected = verifiedDirectAsset(
    await readFetchResponseJsonWithinLimit<unknown>(manifest, 16384),
    version,
    name,
    publicKey
  )
  await mkdir(dirname(directory), { recursive: true, mode: 0o700 })
  if (!(await lstat(dirname(directory))).isDirectory()) {
    throw new Error('Invalid Direct cache root')
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid Direct cache directory')
  }
  const path = join(directory, name)
  if (await verifiedFile(path, expected)) {
    progress(100)
    return { path, expected }
  }
  const response = await fetchAsset(version, name, AbortSignal.timeout(30 * 60 * 1000))
  const temporary = `${path}.${randomUUID()}.partial`
  const hash = createHash('sha256')
  let seen = 0
  let percent = 0
  const reader = response.body!.getReader()
  let file
  try {
    file = await open(temporary, 'wx', 0o600)
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      seen += value.byteLength
      if (seen > expected.size) {
        throw new Error('Direct release exceeds the signed size')
      }
      hash.update(value)
      const next = Math.floor((seen * 99) / expected.size)
      if (next !== percent) {
        progress(next)
        percent = next
      }
      await file.writeFile(value)
    }
    await file.close()
    if (seen !== expected.size || hash.digest('hex') !== expected.sha256) {
      throw new Error('Invalid Direct package digest')
    }
    await rename(temporary, path)
    progress(100)
    return { path, expected }
  } finally {
    await reader.cancel().catch(() => {})
    if (file) {
      await file.close().catch(() => {})
      await unlink(temporary).catch(() => {})
    }
  }
}
