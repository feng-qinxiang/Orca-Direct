import { z } from 'zod'
import { directModelSettings, type DirectState } from '../../shared/agent-accounts/direct-profiles'
import { model, updateDirectProfiles } from './direct-store'

function findProfile(state: DirectState, id: unknown) {
  const profile = state.profiles.find((site) => site.id === id)
  if (!profile) {
    throw new Error('Provider no longer available.')
  }
  return profile
}

export function setDirectEnabled(id: unknown, enabled: unknown) {
  return updateDirectProfiles((state) => {
    findProfile(state, id).disabled = !z.boolean().parse(enabled)
  })
}

export function setDirectFavorite(id: unknown, value: unknown, favorite: unknown) {
  const name = model.parse(value)
  return updateDirectProfiles((state) => {
    const profile = findProfile(state, id)
    if (!profile.models.includes(name)) {
      throw new Error('Model no longer available.')
    }
    profile.modelSettings = {
      ...profile.modelSettings,
      [name]: { ...directModelSettings(profile, name), favorite: z.boolean().parse(favorite) }
    }
  })
}

export function reorderDirectProfiles(value: unknown) {
  return updateDirectProfiles((state) => {
    const ids = z.array(z.uuid()).length(state.profiles.length).parse(value)
    const byId = new Map(state.profiles.map((site) => [site.id, site]))
    state.profiles = ids.map((id) => {
      const site = byId.get(id)
      if (!site) {
        throw new Error('Provider list changed. Refresh the list before reordering.')
      }
      byId.delete(id)
      return site
    })
  })
}
