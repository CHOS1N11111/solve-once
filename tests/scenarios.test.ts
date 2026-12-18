import assert from 'node:assert/strict'
import test from 'node:test'
import { detectLanguage, findIssues } from '../src/languages.ts'
import { lessonId, lessonMatches, validLesson } from '../src/learning.ts'
import { scenarios } from '../src/scenarios.ts'

const phases = ['first', 'repeat', 'exception', 'withdrawn'] as const

test('the specialist batch contains twelve distinct lessons and forty-eight distinct English requests', () => {
  assert.equal(scenarios.length, 12)
  assert.equal(new Set(scenarios.map(scenario => lessonId(scenario.lesson))).size, 12)
  assert.equal(new Set(scenarios.map(scenario => scenario.lesson.title)).size, 12)
  const texts = scenarios.flatMap(scenario => phases.map(phase => scenario[phase]))
  assert.equal(texts.length, 48)
  assert.equal(new Set(texts.map(text => text.toLowerCase().trim())).size, 48)
  for (const scenario of scenarios) {
    assert.ok(validLesson(scenario.lesson), scenario.lesson.title)
    assert.ok(scenario.lesson.exclusions.length > 0, scenario.lesson.title)
    assert.ok(scenario.fix.trim().length >= 60 && scenario.fix.length <= 2000, scenario.lesson.title)
    for (const phase of phases) {
      const text = scenario[phase]
      assert.ok(text.trim().length > 50 && text.length <= 1500, `${scenario.lesson.title}: ${phase}`)
      assert.equal(detectLanguage(text), 'en', `${scenario.lesson.title}: ${phase}`)
      assert.deepEqual(findIssues(text), [], `${scenario.lesson.title}: ${phase} must remain outside the bundled playbook`)
      assert.equal(text.includes(scenario.fix), false, `${scenario.lesson.title}: ${phase} must not contain its answer`)
      assert.equal(/Settings\s*>|Profile\s*,\s*Email preferences|Convert to card|Recalculate duration|Only when status enters/i.test(text), false)
    }
  }
})

for (const scenario of scenarios) {
  test(`${scenario.lesson.title} matches all valid rewrites and excludes only its stated exception`, () => {
    for (const phase of ['first', 'repeat', 'withdrawn'] as const) {
      assert.equal(lessonMatches(scenario.lesson, scenario[phase]), true, phase)
    }
    assert.equal(lessonMatches(scenario.lesson, scenario.exception), false)
    assert.equal(lessonMatches({ ...scenario.lesson, exclusions: [] }, scenario.exception), true,
      'The exception must satisfy the same positive conditions and be rejected by an explicit exclusion')
    for (const other of scenarios) {
      if (other === scenario) continue
      for (const phase of phases) {
        assert.equal(lessonMatches(other.lesson, scenario[phase]), false, `${phase} must not match ${other.lesson.title}`)
      }
    }
  })
}
