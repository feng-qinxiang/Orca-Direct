import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getMainHttpClient, setMainHttpClient } from '../../network/http-client'
import {
  directInstaller,
  downloadDirectPackage,
  verifiedDirectAsset
} from './direct-update-package'
import { expect, it } from 'vitest'
import { directReleaseStatus } from './direct-release'

it('offers only complete Direct releases newer than the installed local build', () => {
  const release = {
    tag_name: 'v1.4.310-direct.10',
    draft: false,
    prerelease: false,
    published_at: '2026-12-14T00:00:00Z',
    assets: [
      'Orca-Direct-macOS-arm64.zip',
      'Orca-Direct-Windows-x64-Setup.exe',
      'SHA256SUMS.txt',
      'Direct-update.json'
    ].map((name) => ({ name, state: 'uploaded', size: 1 }))
  }
  const installed = '1.4.310-local.direct.5'
  expect(directReleaseStatus(release, installed, 0)).toMatchObject({
    state: 'available',
    releaseUrl: 'https://github.com/feng-qinxiang/Orca-Direct/releases/tag/v1.4.310-direct.10'
  })
  expect(directReleaseStatus(release, '1.4.310-local.direct.10', 0).state).toBe('not-available')
  expect(directReleaseStatus(release, '1.4.311-local.direct.1', 0).state).toBe('not-available')
  expect(() => directReleaseStatus({ ...release, tag_name: 'v1.4.311' }, installed, 0)).toThrow()
  expect(() =>
    directReleaseStatus({ ...release, assets: release.assets.slice(1) }, installed, 0)
  ).toThrow()
})

it('only reuses intact binaries covered by a signature for the selected Direct release', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  const version = '1.4.310-direct.12'
  const bytes = 'verified'
  const payload = JSON.stringify({
    product: 'dev.orca.direct',
    tag: 'v1.4.310-direct.12',
    assets: [
      {
        name: 'Orca-Direct-Windows-x64-Setup.exe',
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex')
      }
    ]
  })
  const manifest = {
    payload,
    signature: sign(null, Buffer.from(payload), privateKey).toString('base64')
  }
  expect(() => verifiedDirectAsset(manifest, '1.4.310-direct.13', directInstaller, key)).toThrow()
  expect(() => verifiedDirectAsset(manifest, version, 'Orca-Direct-macOS-arm64.zip', key)).toThrow()
  expect(() =>
    verifiedDirectAsset({ ...manifest, payload: `${payload} ` }, version, directInstaller, key)
  ).toThrow('signature')

  const root = await mkdtemp(join(tmpdir(), 'direct-update-'))
  const directory = join(root, version)
  const previous = getMainHttpClient()
  let body = bytes
  const download = () => downloadDirectPackage(directory, version, directInstaller, key, () => {})
  try {
    setMainHttpClient({
      proxySession: () => null,
      fetch: async (url) =>
        url.endsWith('/Direct-update.json') ? Response.json(manifest) : new Response(body)
    })
    const { path } = await download()
    body = 'tampered'
    await download()
    expect(await readFile(path, 'utf8')).toBe(bytes)
    await writeFile(path, body)
    await expect(download()).rejects.toThrow('digest')
    body += '!'
    await expect(download()).rejects.toThrow('signed size')
    expect(await readdir(directory)).toEqual([directInstaller])
  } finally {
    setMainHttpClient(previous)
    await rm(root, { recursive: true, force: true })
  }
})
