import { lstat, mkdtemp, readFile, realpath, rm, unlink } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { runProcess, spawnProcess } from '@orca/process-host'
import { app, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { isInstalledBundleReplaced } from '../../startup/quit/installed-bundle-replacement'
import { getMacUpdateRunningInstances } from '../mac-install/macos-update-running-instances'
import {
  directArchive,
  directInstaller,
  downloadDirectPackage,
  verifiedFile
} from '../releases/direct-update-package'
import { directWindowsInstallDirectory } from './windows-update-install-directory'

export type DirectInstall = {
  start: (windows: BrowserWindow[]) => Promise<void>
  discard?: () => Promise<void>
}

function cacheDirectory(): string {
  return join(app.getPath('userData'), 'direct-update')
}

export async function clearInstalledDirectPackage(): Promise<void> {
  const installed = app.getVersion().replace('-local.', '-')
  const name = process.platform === 'win32' ? directInstaller : directArchive
  if (/^\d+\.\d+\.\d+-direct\.\d+$/.test(installed)) {
    const directory = join(cacheDirectory(), installed)
    if (
      (await lstat(cacheDirectory()).catch(() => null))?.isDirectory() &&
      (await lstat(directory).catch(() => null))?.isDirectory()
    ) {
      await unlink(join(directory, name)).catch(() => {})
    }
  }
}

async function startInstaller(
  program: string,
  args: string[],
  windows: BrowserWindow[]
): Promise<void> {
  if (await isInstalledBundleReplaced()) {
    throw new Error('Direct installation changed during update')
  }
  const win = process.platform === 'win32'
  const ready = Promise.withResolvers<void>()
  const fail = () => ready.reject(new Error('Direct installer did not acknowledge startup'))
  const timer = setTimeout(fail, 60000)
  const hooked: BrowserWindow[] = []
  try {
    if (win) {
      for (const window of windows) {
        window.hookWindowMessage(0x8d12, (pid) => {
          if (pid.readUInt32LE(0) === process.pid) {
            ready.resolve()
          }
        })
        hooked.push(window)
      }
    }
    const child = spawnProcess({
      program,
      args,
      cwd: dirname(program),
      windowsVerbatimArguments: win,
      detached: true,
      stdio: win ? 'ignore' : ['ignore', 'pipe', 'ignore']
    })
    child.once('error', fail)
    child.once('exit', fail)
    child.stdout?.once('data', (data: Buffer) => (data[0] === 1 ? ready.resolve() : fail()))
    child.stdout?.once('error', fail)
    child.unref()
    try {
      await ready.promise
    } finally {
      child.stdout?.destroy()
    }
  } finally {
    clearTimeout(timer)
    for (const window of hooked) {
      if (!window.isDestroyed()) {
        window.unhookWindowMessage(0x8d12)
      }
    }
  }
}

async function runMacTool(program: string, args: string[]): Promise<string> {
  const result = await runProcess({ program, args, timeoutMs: 180000, maxOutputBytes: 65536 })
  if (result.code !== 0 || result.timedOut) {
    throw new Error('Could not prepare Direct bundle')
  }
  return result.stdout.trim()
}

async function prepareMacInstall(archive: string, version: string): Promise<DirectInstall> {
  const current = resolve(process.execPath, '../../..')
  if (
    basename(current) !== 'Orca Direct.app' ||
    (await realpath(current)) !== current ||
    current.includes('/AppTranslocation/') ||
    (await getMacUpdateRunningInstances()).length
  ) {
    throw new Error('Cannot safely replace the running Direct bundle')
  }
  const stage = await mkdtemp(join(dirname(current), '.orca-direct-update-'))
  const discard = () => rm(stage, { recursive: true, force: true })
  try {
    await runMacTool('/usr/bin/ditto', ['-x', '-k', archive, stage])
    const bundle = join(stage, 'Orca Direct.app')
    const field = (key: string) =>
      runMacTool('/usr/bin/plutil', [
        '-extract',
        key,
        'raw',
        join(bundle, 'Contents', 'Info.plist')
      ])
    if (
      (await realpath(bundle)) !== bundle ||
      (await field('CFBundleIdentifier')) !== 'dev.orca.direct' ||
      (await field('CFBundleShortVersionString')) !== version.replace('-direct.', '-local.direct.')
    ) {
      throw new Error('Invalid Direct bundle identity')
    }
    await runMacTool('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
    return {
      discard,
      start: (windows) =>
        startInstaller(
          join(process.resourcesPath, 'bin', 'direct-update'),
          [String(process.pid), current, bundle],
          windows
        )
    }
  } catch (error) {
    await discard()
    throw error
  }
}

export async function prepareDirectInstall(
  version: string,
  progress: (percent: number) => void
): Promise<DirectInstall> {
  const { directUpdateKey } = z
    .object({ name: z.literal('orca-direct'), directUpdateKey: z.string() })
    .parse(JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8')))
  const directory = join(cacheDirectory(), version)
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    const archive = await downloadDirectPackage(
      directory,
      version,
      directArchive,
      directUpdateKey,
      progress
    )
    return prepareMacInstall(archive.path, version)
  }
  if (process.platform === 'win32' && process.arch === 'x64') {
    const target = await directWindowsInstallDirectory(process.execPath)
    const installer = await downloadDirectPackage(
      directory,
      version,
      directInstaller,
      directUpdateKey,
      progress
    )
    return {
      async start(windows) {
        if (
          !(await verifiedFile(installer.path, installer.expected)) ||
          (await directWindowsInstallDirectory(process.execPath)) !== target
        ) {
          throw new Error('Direct installer or target changed')
        }
        await startInstaller(
          installer.path,
          ['/S', '--updated', '--force-run', `/DirectPID=${process.pid}`, `/D=${target}`],
          windows
        )
      }
    }
  }
  throw new Error('Unsupported Orca Direct installation')
}
