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
      'SHA256SUMS.txt'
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
