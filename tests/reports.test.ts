import assert from 'node:assert/strict';
import test from 'node:test';
import { benchmark, localStore, type Report } from '../src/benchmark.ts';
import { tickets } from '../src/data.ts';
import { parseReport, summarize } from '../src/reports.ts';

async function localReport(pair: boolean): Promise<Report> {
  const input = pair
    ? ['1024', '1048'].map(id => tickets.find(ticket => ticket.id === id)!)
    : tickets.slice().reverse();
  const store = localStore();
  try {
    return { mode: 'local', samples: await benchmark(store, input, 'report-test', text => text.length) };
  } finally { await store.close(); }
}

const pair = await localReport(true);
const full = await localReport(false);

test('accepts actual local pair and full reports, including reported Meko mode', () => {
  for (const report of [pair, full, { ...pair, mode: 'meko' }]) {
    assert.deepEqual(parseReport(JSON.stringify(report)), report);
  }
});

test('rejects malformed, oversized, and unexpected report shapes', () => {
  for (const raw of [
    '', '{', 'null', '[]', '{}', JSON.stringify({ ...pair, mode: 'remote' }),
    JSON.stringify({ ...pair, privateText: 'untrusted display text' }),
    JSON.stringify({ mode: 'local', samples: {} }),
    ' '.repeat(256 * 1024 + 1),
    JSON.stringify({ text: '\u20ac'.repeat(100_000) }),
  ]) assert.throws(() => parseReport(raw), /Invalid evaluation report/);
});

test('accepts the size limit and rejects a larger otherwise valid upload', () => {
  const raw = JSON.stringify(pair).padEnd(256 * 1024, ' ');
  assert.deepEqual(parseReport(raw), pair);
  assert.throws(() => parseReport(raw + ' '), /Invalid evaluation report/);
});

const invalidSamples: [string, (report: Report) => void][] = [
  ['missing required field', report => { delete (report.samples[0] as Partial<typeof report.samples[0]>).correct; }],
  ['unknown field', report => { Object.assign(report.samples[0], { title: 'arbitrary display text' }); }],
  ['incorrect agent', report => { report.samples[0].agent = report.samples[1].agent; }],
  ['incorrect issue', report => { report.samples[0].issue = 'slack-channel-access'; }],
  ['unknown issue', report => { report.samples[0].issue = 'arbitrary display text'; }],
  ['nonboolean score', report => { Object.assign(report.samples[0], { correct: 'yes' }); }],
  ['negative time', report => { report.samples[0].elapsedMs = -1; }],
  ['infinite time', report => { report.samples[0].elapsedMs = Infinity; }],
  ['negative tokens', report => { report.samples[0].tokens = -1; }],
  ['fractional tokens', report => { report.samples[0].tokens = 1.5; }],
  ['unsafe token integer', report => { report.samples[0].tokens = Number.MAX_SAFE_INTEGER + 1; }],
  ['empty steps', report => { report.samples[0].steps = []; }],
  ['blank step', report => { report.samples[0].steps = [' ']; }],
  ['long step', report => { report.samples[0].steps = ['x'.repeat(81)]; }],
  ['untrusted step text', report => { report.samples[0].steps = ['<script>external content</script>']; }],
  ['nonstring step', report => { Object.assign(report.samples[0], { steps: [1] }); }],
  ['too many steps', report => { report.samples[0].steps = Array(17).fill('Identify issue'); }],
  ['first incorrectly repeated', report => { report.samples[0].phase = 'repeat'; }],
  ['repeat incorrectly first', report => { report.samples[1].phase = 'first'; }],
  ['source agent missing', report => { delete report.samples[1].sourceAgent; }],
  ['source ID missing', report => { delete report.samples[1].sourceId; }],
  ['first claims a hit', report => { Object.assign(report.samples[0], { sourceId: report.samples[0].ticketId, sourceAgent: report.samples[0].agent }); }],
  ['wrong source ID', report => { report.samples[1].sourceId = report.samples[1].ticketId; }],
  ['wrong source agent', report => { report.samples[1].sourceAgent = report.samples[1].agent; }],
  ['unrecognized claims correctness', report => { report.samples[1].issue = 'unrecognized'; report.samples[1].phase = 'first'; delete report.samples[1].sourceId; delete report.samples[1].sourceAgent; }],
];

for (const [name, mutate] of invalidSamples) {
  test(`rejects ${name}`, () => {
    const report = structuredClone(pair);
    mutate(report);
    assert.throws(() => parseReport(JSON.stringify(report)), /Invalid evaluation report/);
  });
}

test('requires the exact pair or all 36 tickets in chronological fixture order', () => {
  const invalid = [
    [], pair.samples.slice(0, 1), pair.samples.slice().reverse(),
    full.samples.slice(1), full.samples.slice().reverse(),
    [...full.samples.slice(0, -1), full.samples[0]],
  ];
  for (const samples of invalid) {
    assert.throws(() => parseReport(JSON.stringify({ mode: 'local', samples })));
  }
});

test('repeat misses and unrecognized failures can be self-reported without hits', () => {
  const miss = structuredClone(pair);
  delete miss.samples[1].sourceId;
  delete miss.samples[1].sourceAgent;
  miss.samples[1].correct = false;
  miss.samples[1].steps = ['Search shared context', 'Identify issue', 'Verify approved receipt', 'Prepare guide response', 'Simulate fixture approval'];
  assert.deepEqual(parseReport(JSON.stringify(miss)), miss);
  const unknown = structuredClone(pair);
  for (const sample of unknown.samples) {
    sample.issue = 'unrecognized'; sample.phase = 'first'; sample.correct = false;
    delete sample.sourceId; delete sample.sourceAgent;
    sample.steps = ['Search shared context', 'Identify issue', 'Flag for human review', 'Count support context', 'Score response'];
    delete sample.baseline;
  }
  assert.deepEqual(parseReport(JSON.stringify(unknown)), unknown);
});

test('a hit must cite the first sample for its issue, not a different issue or later repeat', () => {
  const report = structuredClone(full);
  const repeat = report.samples.find(sample => sample.phase === 'repeat')!;
  const other = report.samples.find(sample => sample.issue !== repeat.issue)!;
  repeat.sourceId = other.ticketId;
  repeat.sourceAgent = other.agent;
  assert.throws(() => parseReport(JSON.stringify(report)));
  const later = structuredClone(full);
  const issue = later.samples[0].issue;
  const family = later.samples.filter(sample => sample.issue === issue);
  family[2].sourceId = family[1].ticketId;
  family[2].sourceAgent = family[1].agent;
  assert.throws(() => parseReport(JSON.stringify(later)));
});

test('summary computes counts and averages over only the supplied slice', () => {
  const first = { ...pair.samples[0], elapsedMs: 12, tokens: 100, steps: ['Identify issue', 'Score response'] };
  const repeat = { ...pair.samples[1], correct: false, elapsedMs: 4, tokens: 20, steps: ['Reuse approved fix'] };
  assert.deepEqual(summarize([first, repeat]), {
    count: 2, correct: 1, reused: 1, crossAgent: 1, avgMs: 8, avgTokens: 60, avgSteps: 1.5,
  });
  assert.deepEqual(summarize([repeat]), {
    count: 1, correct: 0, reused: 1, crossAgent: 1, avgMs: 4, avgTokens: 20, avgSteps: 1,
  });
  assert.equal(summarize([{ ...repeat, agent: repeat.sourceAgent! }]).crossAgent, 0);
  assert.deepEqual(summarize([]), { count: 0, correct: 0, reused: 0, crossAgent: 0, avgMs: 0, avgTokens: 0, avgSteps: 0 });
});
