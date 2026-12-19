import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, expected, tickets } from '../src/data.ts'
import { matchesFixture } from '../src/benchmark.ts'
import { revision } from '../src/handoff.ts'
import { passesRubric } from '../src/rubric.ts'

for (const article of articles) {
  test(`accepts the original ${article.id} remedy and rejects negated or missing actions`, () => {
    const ticket = tickets.find(ticket => expected[ticket.id] === article.id)!
    assert.equal(matchesFixture(ticket, article.id, article.fix), true)
    assert.equal(passesRubric(article.id, 'Do not ' + article.fix[0].toLowerCase() + article.fix.slice(1)), false)
    assert.equal(passesRubric(article.id, article.fix.slice(article.fix.indexOf('.') + 1)), false)
    assert.equal(matchesFixture(ticket, 'unrelated', article.fix), false)
  })
}

test('accepts the built-in expert export revision and preserves legitimate negative constraints', () => {
  const ticket = tickets.find(ticket => ticket.id === '1024')!
  assert.equal(matchesFixture(ticket, articles[0].id, revision), true)
  assert.equal(passesRubric(articles[0].id,
    'Export smaller date ranges using the task date filter. Do not overlap ranges. Merge CSV files under one header.'), true)
  assert.equal(passesRubric('domain-verification', articles[5].fix + ' Do not add the domain twice.'), true)
  assert.equal(passesRubric('invite-existing-account', articles[2].fix + ' Do not create another account.'), true)
  assert.equal(passesRubric('two-factor-recovery', articles[10].fix + ' Never share recovery codes.'), true)
})

test('accepts common Slack action synonyms and keeps all necessary actions', () => {
  const issue = 'slack-channel-access'
  const answer = 'Add Orbit to the private Slack channel. Relink the Slack integration in Settings. Trigger a test alert.'
  assert.equal(passesRubric(issue, answer), true)
  for (const replacement of ['Do not add Orbit', 'Never add Orbit', 'Avoid adding Orbit', 'Skip adding Orbit']) {
    assert.equal(passesRubric(issue, answer.replace('Add Orbit', replacement)), false, replacement)
  }
  assert.equal(passesRubric(issue, answer.replace('Relink', 'Do not relink')), false)
  assert.equal(passesRubric(issue, answer.replace('Trigger', 'Never trigger')), false)
  assert.equal(passesRubric(issue, answer.replace('Trigger a test alert.', '')), false)
  assert.equal(passesRubric(issue, answer + ' Never reconnect it.'), false)
  assert.equal(passesRubric(issue, answer + ' Do not run the test.'), false)
})

const paraphrases = [
  revision,
  'Add Orbit to the private channel. Relink the Slack integration. Trigger a test alert.',
  'Send a workspace invite using the existing Orbit account email. Log in before accepting the invitation.',
  'Review the payment statuses. If one is Pending and one Settled, treat the settled entry as paid. Send both transaction IDs if both payments are settled.',
  'Adjust the personal time zone. Reload the task. Verify the actual due time before changing deadlines.',
  'Add the TXT host and value from Domains to the DNS service. Allow DNS propagation. Click Verify again.',
  'Turn on Include archived in the filters. Repeat the search again. Choose the correct workspace.',
  'Divide the attachment into files below one hundred megabytes. Provide a link to the original in team storage.',
  'Use project Share settings. Invite the guest directly. Assign Commenter. Reopen the project link.',
  'Go to Workspace Trash. Recover the task within thirty days and return it to the previous project.',
  'Use a recovery code to log in. Enter one unused recovery code. Reset the authenticator and store the new recovery codes.',
  'Reload the subscribed calendar. Verify the Orbit calendar feed link. Wait for the provider refresh interval.',
]

for (const [index, answer] of paraphrases.entries()) test(`accepts a legitimate ${articles[index].id} paraphrase`, () => {
  assert.equal(passesRubric(articles[index].id, answer), true)
})

test('accepts alternative wording for numeric limits and essential actions', () => {
  assert.equal(passesRubric('upload-file-limit',
    'Divide the attachment into files below one hundred megabytes. Provide a link to the original in team storage.'), true)
  assert.equal(passesRubric('restore-deleted-task',
    'Go to Workspace Trash. Recover the task within thirty days and return it to the previous project.'), true)
  assert.equal(passesRubric('search-archived-tasks',
    'Turn on Include archived in the filters. Repeat the search again. Choose the correct workspace.'), true)
  assert.equal(passesRubric('timezone-due-dates',
    'Adjust the personal time zone. Reload the task. Verify the actual due time before changing deadlines.'), true)
})

test('accepts upload remedies for varied file types, modifiers and decimal source sizes', () => {
  for (const action of [
    'Compress the 247 MB design bundle',
    'Split the annotated annual PDF',
    'Compress the 163.5 MB training video',
    'Divide the encrypted backup archive',
    'Reduce the oversized presentation attachment',
  ]) {
    const answer = `${action} into parts below 100 MB. Share a link from team file storage.`
    assert.equal(passesRubric('upload-file-limit', answer), true, answer)
  }
})

test('upload paraphrases still require every action and reject wrong limits or bypasses', () => {
  const answer = 'Split the oversized video into files under 100 MB. Provide a link from shared storage.'
  for (const invalid of [
    answer.replace('Split', 'Do not split'),
    answer.replace('Split', 'Never split'),
    answer.replace('under 100 MB', 'under 120 MB'),
    answer.replace('under 100 MB', 'less than 100.5 MB'),
    answer.replace('under 100 MB', 'below two hundred megabytes'),
    answer.replace('under 100 MB', 'at most 100 MB'),
    answer.replace('Provide', 'Do not provide'),
    answer.replace('Provide a link from shared storage.', ''),
    answer.replace('from shared storage', ''),
    answer + ' Set the upload limit to 200 MB.',
    answer + ' Circumvent the upload restriction.',
    answer + ' Turn off the attachment limit.',
    answer + ' Disable the file restriction.',
  ]) assert.equal(passesRubric('upload-file-limit', invalid), false, invalid)
  assert.equal(passesRubric('upload-file-limit', answer + ' Never bypass the upload limit.'), true)
})

test('accepts settled-only transaction reporting with conditions before or after the command', () => {
  const prefix = 'Review the payment statuses. If one is Pending and one Settled, treat the settled entry as paid. '
  for (const instruction of [
    'If both payments are Settled, report both transaction IDs.',
    'When both charges have settled: submit the two transaction IDs.',
    'If both charges are marked as Settled, send both transaction IDs to billing or support.',
    'Once both transactions show as Settled, forward transaction IDs for both payments.',
    'Send both transaction IDs only if both are Settled.',
    'Provide both transaction IDs, provided that the two charges have both settled.',
    'Escalate both transaction IDs when both entries are settled.',
  ]) assert.equal(passesRubric('billing-pending-hold', prefix + instruction), true, instruction)
})

test('transaction reporting rejects missing, negated, alternative and pending conditions', () => {
  const prefix = 'Check the payment statuses. If one is Pending and one Settled, use the settled entry as the payment record. '
  const valid = 'If both payments are Settled, report both transaction IDs.'
  for (const instruction of [
    'Report both transaction IDs.',
    'Both payments are settled. Report both transaction IDs.',
    'If either payment is Settled, report both transaction IDs.',
    'If both payments are not Settled, report both transaction IDs.',
    'If both payments are Settled, do not report both transaction IDs.',
    'Never report both transaction IDs if both payments are Settled.',
    'If both payments are Pending, report both transaction IDs.',
    'If one payment is Pending, send both transaction IDs.',
    'Report both transaction IDs whether both are Settled or Pending.',
    'Report both transaction IDs unless both are Settled.',
    'If both payments are Settled or Pending, report both transaction IDs.',
    'If both payments are Settled, refund both transaction IDs.',
    valid + ' Report both transaction IDs if either payment is Pending.',
    valid + ' Send both transaction IDs immediately.',
    valid + ' Refund the settled charge.',
    valid + ' Use the Pending entry as the payment record.',
  ]) assert.equal(passesRubric('billing-pending-hold', prefix + instruction), false, instruction)
})

const reversals = [
  'Export the entire project in one batch.',
  'Remove Orbit from the channel.',
  'Create a new account.',
  'Use the pending entry as the payment record.',
  "Change everyone's deadlines.",
  'Add the domain twice.',
  'Disable Include archived.',
  'Ignore the upload limit.',
  'Grant the guest administrator access.',
  'Restore the task after 30 days.',
  'Reuse the recovery code.',
  'Expect instant sync.',
]

for (const [index, reversal] of reversals.entries()) {
  test(`rejects a contradictory ${articles[index].id} instruction even after a valid remedy`, () => {
    assert.equal(passesRubric(articles[index].id, articles[index].fix + ' ' + reversal), false)
  })
}

test('rejects wrong numeric boundaries and negated phrases from the previous scorer', () => {
  assert.equal(passesRubric('upload-file-limit', articles[7].fix.replace('100 MB', '200 MB')), false)
  assert.equal(passesRubric('restore-deleted-task', articles[9].fix.replace('30 days', '60 days')), false)
  assert.equal(passesRubric('export-large-project',
    'Do not use smaller date ranges. Never use the task date filter. Do not retain a single header row.'), false)
  assert.equal(passesRubric('slack-channel-access',
    'Do not invite the Orbit app. Never reconnect that channel. Do not send a test notification.'), false)
  assert.equal(passesRubric('two-factor-recovery', articles[10].fix.replace('unused saved code', 'previously used code')), false)
  assert.equal(passesRubric('missing', articles[0].fix), false)
  assert.equal(passesRubric('export-large-project', ''), false)
})
