import assert from 'node:assert/strict';
import test from 'node:test';
import { articles, expected, tickets, type Ticket } from '../src/data.ts';
import {
  archiveMemory, emptyWorkspace, escalate, initialWorkspace, investigate, match, resolveConflict, resolveTicket,
  type Memory, type Workspace,
} from '../src/workspace.ts';

function ticket(id: string): Ticket {
  const found = tickets.find((item) => item.id === id);
  assert.ok(found, `Missing fixture ${id}`);
  return found;
}

const oldest = ticket('1024');
const newest = ticket('1048');
const editedFix = 'Export one calendar month at a time, then merge the CSV files with one header.';
const replacementFix = 'Export one week at a time and verify the row count before merging.';

function active(state: Workspace): Memory[] {
  return state.memories.filter((memory) => !memory.archived);
}

test('all 36 synthetic tickets have unique IDs, correct labels, and no answer fields', () => {
  assert.equal(tickets.length, 36);
  assert.equal(new Set(tickets.map((item) => item.id)).size, 36);
  assert.deepEqual(Object.keys(expected).sort(), tickets.map((item) => item.id).sort());
  const counts = new Map<string, number>();
  for (const item of tickets) {
    assert.deepEqual(Object.keys(item).sort(), [
      'age', 'agent', 'category', 'company', 'id', 'message', 'name', 'priority', 'subject',
    ]);
    const article = articles.find((entry) => entry.id === expected[item.id]);
    assert.ok(article, `Unknown label for ${item.id}`);
    assert.equal(item.category, article.category);
    assert.equal(match(item)?.id, article.id, `Incorrect match for ${item.id}`);
    assert.equal(`${item.subject} ${item.message}`.includes(article.fix), false);
    counts.set(article.id, (counts.get(article.id) ?? 0) + 1);
  }
  assert.equal(counts.size, articles.length);
  for (const article of articles) assert.equal(counts.get(article.id), 3);
});

test('matching requires unique whole-word evidence and ignores fixture identity and category', () => {
  assert.equal(match({ ...newest, subject: 'Unrelated question', message: 'Please help me.', category: 'Exports' }), undefined);
  assert.equal(match({ ...newest, subject: 'CSVish exportable', message: 'stuckness at 999 percent' }), undefined);
  assert.equal(match({ ...newest, subject: 'CSV stuck; Slack notifications missing', message: '' }), undefined);
  assert.equal(match({ ...newest, id: 'unknown', category: 'Other', subject: 'CSV: STUCK at 99%.', message: '' })?.id, expected[newest.id]);
});

test('approving an edited fix teaches a different agent without mutating the original workspace', () => {
  const before = emptyWorkspace();
  const snapshot = structuredClone(before);
  assert.notEqual(oldest.agent, newest.agent);
  assert.equal(investigate(newest, before.memories).memory, undefined);
  const approved = resolveTicket(before, oldest, editedFix);
  assert.notEqual(approved, before);
  assert.deepEqual(before, snapshot);
  assert.ok(approved.resolved[oldest.id]);
  const memory = active(approved).find((entry) => entry.articleId === expected[oldest.id]);
  assert.ok(memory);
  assert.equal(memory.sourceId, oldest.id);
  assert.equal(memory.agent, oldest.agent);
  assert.equal(memory.fix, editedFix);
  const reused = investigate(newest, approved.memories);
  assert.equal(reused.memory?.id, memory.id);
  assert.equal(reused.fix, editedFix);
  assert.equal(reused.blocked, false);
});

test('approving the same fix on another ticket does not duplicate memory', () => {
  const approved = resolveTicket(emptyWorkspace(), oldest, editedFix);
  const repeated = resolveTicket(approved, newest, editedFix);
  assert.equal(repeated.memories.length, approved.memories.length);
  assert.equal(active(repeated).length, 1);
  assert.ok(repeated.resolved[newest.id]);
});

test('a competing approval pauses reuse until an explicit conflict review selects the replacement', () => {
  const approved = resolveTicket(emptyWorkspace(), oldest, editedFix);
  const oldMemory = active(approved)[0];
  assert.ok(oldMemory);
  const conflict = resolveTicket(approved, newest, replacementFix);
  const paused = investigate(oldest, conflict.memories);
  assert.equal(paused.blocked, true);
  assert.equal(paused.reason, 'conflict');
  assert.equal(paused.fix, '');
  const replacementId = conflict.resolved[newest.id]?.createdId;
  assert.ok(replacementId);
  const replacement = resolveConflict(conflict, replacementId);
  assert.equal(replacement.memories.find((entry) => entry.id === oldMemory.id)?.archived, true);
  assert.equal(active(approved)[0]?.archived, false);
  assert.equal(active(replacement).length, 1);
  assert.equal(active(replacement)[0]?.fix, replacementFix);
  const remaining = tickets.find((item) => expected[item.id] === expected[oldest.id] && item.id !== oldest.id && item.id !== newest.id);
  assert.ok(remaining);
  assert.equal(investigate(remaining, replacement.memories).fix, replacementFix);
});

test('archiving the only approved fix blocks canned reuse', () => {
  const approved = resolveTicket(emptyWorkspace(), oldest, editedFix);
  const memory = active(approved)[0];
  assert.ok(memory);
  const archived = archiveMemory(approved, memory.id);
  assert.equal(approved.memories.find((entry) => entry.id === memory.id)?.archived, false);
  assert.equal(archived.memories.find((entry) => entry.id === memory.id)?.archived, true);
  const result = investigate(newest, archived.memories);
  assert.equal(result.article?.id, expected[newest.id]);
  assert.equal(result.memory, undefined);
  assert.equal(result.fix, '');
  assert.equal(result.blocked, true);
});

test('resolving without sharing saves the resolution without teaching', () => {
  const result = resolveTicket(emptyWorkspace(), oldest, editedFix, false);
  assert.ok(result.resolved[oldest.id]);
  assert.equal(result.memories.length, 0);
  assert.equal(investigate(newest, result.memories).memory, undefined);
});

test('escalation records the reason without resolving or teaching', () => {
  const before = emptyWorkspace();
  const result = escalate(before, oldest, 'Needs a specialist to verify the export.');
  assert.equal(result.escalations[oldest.id], 'Needs a specialist to verify the export.');
  assert.equal(result.resolved[oldest.id], undefined);
  assert.equal(result.memories.length, 0);
  assert.equal(before.escalations[oldest.id], undefined);
  assert.equal(investigate(newest, result.memories).memory, undefined);
});

test('blank fixes and duplicate resolution are rejected without changing state', () => {
  const before = emptyWorkspace();
  const snapshot = structuredClone(before);
  assert.throws(() => resolveTicket(before, oldest, ' \n\t '));
  assert.deepEqual(before, snapshot);
  const approved = resolveTicket(before, oldest, editedFix);
  const approvedSnapshot = structuredClone(approved);
  assert.throws(() => resolveTicket(approved, oldest, replacementFix));
  assert.deepEqual(approved, approvedSnapshot);
});

test('the seeded demo has approved CSV memory and an unapproved Slack case', () => {
  const seeded = initialWorkspace();
  const csv = investigate(newest, seeded.memories);
  assert.ok(csv.memory);
  assert.equal(csv.memory.articleId, expected[newest.id]);
  assert.equal(csv.fix, csv.memory.fix);
  assert.equal(csv.blocked, false);
  const slack = investigate(ticket('1047'), seeded.memories);
  assert.ok(slack.article);
  assert.equal(slack.memory, undefined);
});
