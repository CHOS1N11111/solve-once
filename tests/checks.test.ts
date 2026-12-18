import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { articles, tickets } from '../src/data.ts'
import { memoryChecks } from '../src/checks.ts'
import { initialWorkspace } from '../src/workspace.ts'

const issueSources = [
  ['export-large-project', '1048'], ['slack-channel-access', '1047'],
  ['invite-existing-account', '1046'], ['billing-pending-hold', '1045'],
  ['timezone-due-dates', '1044'], ['domain-verification', '1043'],
  ['search-archived-tasks', '1042'], ['upload-file-limit', '1041'],
  ['guest-project-access', '1040'], ['restore-deleted-task', '1039'],
  ['two-factor-recovery', '1038'], ['calendar-feed-refresh', '1037'],
]

test('all independent memory checks execute and pass', () => {
  const checks = memoryChecks()
  assert.equal(checks.length, 42)
  assert.equal(new Set(checks.map(check => check.id)).size, checks.length)
  assert.deepEqual(checks.filter(check => !check.passed), [])
  assert.deepEqual([...new Set(checks.map(check => check.group))].sort(), ['Conflicts', 'Languages', 'Routing', 'Validity'])
  for (const check of checks) {
    assert.ok(check.label.length > 10)
    assert.ok(check.expected.length > 20)
    assert.ok(check.actual.length > 20)
    assert.equal(/[^\x00-\x7f]/.test(check.label + check.expected + check.actual), false)
    assert.equal(/[:;]/.test(check.label + check.expected + check.actual), false)
    assert.ok(check.label.endsWith('.'))
    assert.ok(check.expected.endsWith('.'))
    assert.ok(check.actual.endsWith('.'))
  }
})

test('all twelve issues reuse their independently specified sources in both languages', () => {
  const checks = memoryChecks()
  for (const [issue, source] of issueSources) {
    for (const [language, name] of [['zh', 'Chinese'], ['es', 'Spanish']]) {
      const check = checks.find(entry => entry.id === `reuse-${language}-${issue}`)
      assert.ok(check)
      assert.equal(check.group, 'Languages')
      assert.ok(check.label.includes(articles.find(article => article.id === issue)!.title))
      assert.ok(!check.label.includes(issue))
      assert.ok(check.expected.includes(`ticket #${source} in ${name}`))
      assert.ok(check.actual.includes(`fix-${source} from ticket #${source} in ${name}`))
      assert.ok(check.actual.includes('The resolution records reuse. The approved solution is present.'))
      assert.equal(check.passed, true)
    }
  }
})

test('validity and conflict checks report the actual decision and blocking reason', () => {
  const checks = new Map(memoryChecks().map(check => [check.id, check]))
  for (const [id, reason] of [['incorrect-blocked', 'the saved answer was marked incorrect'], ['expiry-boundary', 'the review period has expired'], ['conflict-paused', 'the approved answers conflict'], ['custom-blocked-zh', 'no translation has been approved'], ['custom-blocked-es', 'no translation has been approved'], ['ambiguous-routing', 'the ticket contains multiple issues']]) {
    assert.ok(checks.get(id)?.actual.includes(`is blocked because ${reason}. No saved answer was reused.`), id)
  }
  assert.ok(checks.get('corrected-version')?.actual.includes('revision-2'))
  assert.ok(checks.get('review-renewal')?.actual.includes('revision-2'))
  assert.ok(checks.get('conflict-selected')?.actual.includes('ticket #conflicting'))
  assert.ok(checks.get('skip-invalid-forward')?.actual.includes('ticket #1048'))
  assert.ok(checks.get('skip-invalid-reverse')?.actual.includes('ticket #1048'))
  assert.ok(checks.get('custom-approved-zh')?.actual.includes('The custom translation matches approval.'))
  assert.ok(checks.get('custom-approved-es')?.actual.includes('The custom translation matches approval.'))
})

test('rejecting every conflict proposal isolates both versions and blocks reuse as incorrect', () => {
  const check = memoryChecks().find(entry => entry.id === 'conflict-rejected')!
  assert.equal(check.group, 'Conflicts')
  assert.equal(check.passed, true)
  assert.equal(check.actual, 'Both versions are marked incorrect and isolated. Reuse in English is blocked because the saved answer was marked incorrect. No saved answer was reused.')
})

test('runs deterministically regardless of the host clock', context => {
  const clock = context.mock.method(Date, 'now', () => 0)
  const first = memoryChecks()
  clock.mock.mockImplementation(() => 9_000_000_000_000_000)
  assert.deepEqual(memoryChecks(), first)
  clock.mock.restore()
})

test('does not mutate source data or an existing workspace and returns fresh rows', () => {
  const workspace = initialWorkspace(Date.UTC(2029, 0, 1))
  const before = structuredClone({ articles, tickets, workspace })
  const first = memoryChecks()
  const second = memoryChecks()
  assert.deepEqual({ articles, tickets, workspace }, before)
  assert.notEqual(first, second)
  assert.notEqual(first[0], second[0])
  first[0].passed = false
  first[0].actual = 'Changed by the caller.'
  assert.deepEqual(memoryChecks(), second)
})

test('expected remedies remain independent when the bundled guide is changed', () => {
  const before = memoryChecks().find(check => check.id === 'reuse-zh-export-large-project')!
  const fix = articles[0].fix
  try {
    articles[0].fix = 'A different unreviewed export remedy.'
    const changed = memoryChecks().find(check => check.id === 'reuse-zh-export-large-project')!
    assert.equal(changed.expected, before.expected)
    assert.equal(changed.passed, false)
    assert.ok(changed.actual.includes('The approved solution is missing.'))
  } finally {
    articles[0].fix = fix
  }
  assert.deepEqual(memoryChecks().filter(check => !check.passed), [])
})

test('keeps fixture files ASCII with escaped localization data', () => {
  for (const path of ['../src/checks.ts', './checks.test.ts']) {
    assert.equal(/[^\x00-\x7f]/.test(readFileSync(new URL(path, import.meta.url), 'utf8')), false)
  }
})
