export type ProfileDetails = { name: string; bio: string }
export type Preferences = { profile: ProfileDetails; lifetimeDays: 7 | 30 | 90; shareDefault: boolean }
export const preferencesKey = 'solve-once:preferences:v1'
export const defaultPreferences: Preferences = {
  profile: { name: 'Alex Rivers', bio: 'Helping the Orbit team turn thoughtful reviews into reusable solutions.' },
  lifetimeDays: 30,
  shareDefault: true,
}

export function validatePreferences(value: unknown): Preferences {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const profile = data.profile && typeof data.profile === 'object' ? data.profile as Record<string, unknown> : {}
  return {
    profile: {
      name: typeof profile.name === 'string' && profile.name.trim() && profile.name.trim().length <= 60
        ? profile.name.trim() : defaultPreferences.profile.name,
      bio: typeof profile.bio === 'string' && profile.bio.length <= 280 ? profile.bio.trim() : defaultPreferences.profile.bio,
    },
    lifetimeDays: data.lifetimeDays === 7 || data.lifetimeDays === 90 ? data.lifetimeDays : 30,
    shareDefault: typeof data.shareDefault === 'boolean' ? data.shareDefault : true,
  }
}

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem'>

export function restorePreferences(storage?: StorageReader): Preferences {
  try {
    return validatePreferences(JSON.parse((storage ?? localStorage).getItem(preferencesKey) ?? 'null'))
  } catch { return validatePreferences(null) }
}

export function savePreferences(value: Preferences, storage?: StorageWriter): boolean {
  try {
    ;(storage ?? localStorage).setItem(preferencesKey, JSON.stringify(validatePreferences(value)))
    return true
  } catch { return false }
}

export function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || 'AR'
}
