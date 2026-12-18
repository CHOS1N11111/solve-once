import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultPreferences, initials, preferencesKey, restorePreferences, savePreferences, validatePreferences } from '../src/preferences.ts'

test('preferences use safe defaults for malformed or missing values', () => {
  for (const value of [null, [], 'bad', { lifetimeDays: 365, shareDefault: 'yes', profile: { name: ' ', bio: 123 } }]) {
    assert.deepEqual(validatePreferences(value), defaultPreferences)
  }
  assert.deepEqual(restorePreferences({ getItem: () => '{broken' }), defaultPreferences)
  assert.deepEqual(restorePreferences({ getItem: () => { throw new Error('blocked') } }), defaultPreferences)
})

test('valid local profile and review defaults survive a storage round trip', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  const preferences = validatePreferences({ profile: { name: '  Morgan Demo  ', bio: 'Sample reviewer' }, lifetimeDays: 7, shareDefault: false })
  assert.equal(savePreferences(preferences, storage), true)
  assert.deepEqual(restorePreferences(storage), preferences)
  assert.ok(values.has(preferencesKey))
  assert.equal(validatePreferences({ lifetimeDays: 90 }).lifetimeDays, 90)
  assert.equal(validatePreferences({ profile: { name: 'x'.repeat(61), bio: 'x'.repeat(281) } }).profile.name, 'Alex Rivers')
  assert.equal(savePreferences(preferences, { setItem: () => { throw new Error('blocked') } }), false)
})

test('initials track a fictional profile name', () => {
  assert.equal(initials('Alex Rivers'), 'AR')
  assert.equal(initials('  Morgan  Demo Reviewer  '), 'MD')
  assert.equal(initials(''), 'AR')
})
