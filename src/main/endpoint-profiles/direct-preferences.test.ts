import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { directAgentIds, directModelsForTool } from '../../shared/agent-accounts/direct-profiles'
import { saveDirectProfile, selectDirectModel, resolveDirectSelection } from './direct-launch'
import { setDirectEnabled, setDirectFavorite, reorderDirectProfiles } from './direct-preferences'
import { chatSelection, getSessionDirectLaunch, saveChatSelection } from './direct-session-bindings'
import { readDirectStore, updateDirectProfiles } from './direct-store'

let root: string
vi.mock('../../shared/app-lifecycle/app-environment', () => ({
  hasAppEnvironment: () => true,
  getAppEnvironment: () => ({ getPath: () => root })
}))

it('keeps same-name routes pinned across reorders, competing edits and provider suspension', async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-preferences-'))
  try {
    const model = 'shared'
    const first = { id: randomUUID(), model }
    const second = { id: randomUUID(), model }
    const chat = randomUUID()
    const { profiles } = await updateDirectProfiles((state) => {
      state.profiles = [first, second].map(({ id }, index) => ({
        id,
        name: `Site ${index}`,
        baseUrl: 'https://example.invalid',
        auth: 'bearer',
        agents: [...directAgentIds],
        models: [model],
        modelSettings: {
          shared: {
            alias: 'Chat',
            pricing: { input: 0 },
            ...(index === 0 && {
              agents: [...directAgentIds],
              efforts: ['high' as const],
              context: 256000
            })
          }
        }
      }))
      state.bindings.codex = first
    })
    await saveChatSelection('codex', chat, false, first, second, true)
    const dsh = { ...first, effort: 'high' as const, context: 200000 }
    await saveChatSelection('dsh', chat, false, null, dsh, true)
    await Promise.all([
      setDirectFavorite(second.id, model, true),
      reorderDirectProfiles([second.id, first.id]),
      setDirectEnabled(second.id, false)
    ])
    await expect(reorderDirectProfiles([first.id, first.id])).rejects.toThrow('changed')
    await expect(saveDirectProfile(profiles[1], profiles[1])).rejects.toThrow('changed')
    const state = await readDirectStore()
    expect(state.profiles.map((p) => p.id)).toEqual([second.id, first.id])
    expect(state.profiles[0].modelSettings?.shared).toEqual({
      alias: 'Chat',
      pricing: { input: 0 },
      favorite: true
    })
    expect(state.profiles[1].modelSettings?.shared?.favorite).toBeUndefined()
    expect(directModelsForTool(state.profiles[0], 'codex')).toEqual([])
    expect(state.bindings.codex).toEqual(first)
    expect(chatSelection(state, 'codex', randomUUID(), false)).toEqual(second)
    expect(() =>
      resolveDirectSelection(state, 'codex', chatSelection(state, 'codex', chat, true))
    ).toThrow('Review')
    await setDirectEnabled(second.id, true)
    await selectDirectModel('codex', first)
    const restored = await readDirectStore()
    expect(chatSelection(restored, 'codex', randomUUID(), false)).toEqual(first)
    expect(chatSelection(restored, 'codex', chat, true)).toEqual(second)
    expect(chatSelection(restored, 'dsh', chat, true)).toEqual(dsh)
    expect(chatSelection(restored, 'dsh', randomUUID(), true)).toBeNull()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('preserves Direct.10 routes on the first edit enabling Harness', async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-upgrade-'))
  try {
    const id = randomUUID()
    const chat = randomUUID()
    const main = { id, model: 'shared' }
    const helper = { id, model: 'helper' }
    const profile = {
      id,
      name: 'Original',
      baseUrl: 'https://example.invalid',
      auth: 'bearer',
      agents: ['claude', 'codex'],
      chatCompletions: true,
      models: ['shared', 'helper'],
      modelSettings: {
        shared: { alias: 'Chat', favorite: true, effort: 'medium' },
        helper: { agents: ['claude'] }
      }
    }
    const legacy = {
      profiles: [profile],
      tasks: { polish: { ...helper, agent: 'claude' } },
      bindings: { codex: main },
      chats: {
        [`claude:${chat}`]: { ...main, effort: 'high', subagent: helper },
        [`codex:${chat}`]: null
      }
    }
    const dir = join(root, 'direct-profiles')
    await mkdir(dir)
    await writeFile(join(dir, 'profiles.json'), JSON.stringify(legacy))
    const edited = { ...profile, agents: [...profile.agents, 'dsh'] }
    await saveDirectProfile(edited, profile)
    await selectDirectModel('dsh', main)
    const restored = await readDirectStore()
    expect(restored).toEqual({
      ...legacy,
      profiles: [edited],
      bindings: { codex: main, dsh: main }
    })
    expect(directModelsForTool(restored.profiles[0], 'dsh')).toEqual(['shared'])
    expect(chatSelection(restored, 'dsh', chat, true)).toBeNull()
    expect(chatSelection(restored, 'dsh', randomUUID(), false)).toEqual(main)
    await expect(
      saveChatSelection('dsh', chat, true, null, { ...main, effort: 'high' })
    ).rejects.toThrow('Unsupported chat effort')
    expect(await readDirectStore()).toEqual(restored)
    if (process.platform === 'darwin' || process.platform === 'win32') {
      expect(await getSessionDirectLaunch('dsh', chat, true)).toBeUndefined()
      await saveChatSelection('dsh', chat, true, null, main)
      await saveChatSelection('dsh', chat, true, main, null)
      expect(await getSessionDirectLaunch('dsh', chat, true)).toBeNull()
      expect(await getSessionDirectLaunch('codex', chat, true)).toBeUndefined()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('recovers the active profile from backup without reading the default provider store on corruption', async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-index-'))
  try {
    await updateDirectProfiles((s) => {
      s.recent = { claude: null }
    })
    const path = join(root, 'orca-profile-index.json')
    await writeFile(path, '{')
    await expect(readDirectStore()).rejects.toThrow('Cannot read')
    await writeFile(
      `${path}.bak`,
      JSON.stringify({ activeProfileId: 'work', profiles: [{ id: 'work' }] })
    )
    expect((await readDirectStore()).recent).toBeUndefined()
    await updateDirectProfiles((s) => {
      s.recent = { codex: null }
    })
    expect((await readDirectStore()).recent).toEqual({ codex: null })
    await writeFile(path, JSON.stringify({ activeProfileId: '../', profiles: [{ id: '../' }] }))
    await rm(`${path}.bak`)
    await expect(readDirectStore()).rejects.toThrow('Cannot read')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
