import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetStore, createPlan, parseOptions, runEvaluation } from '../tools/evaluate.ts';
import type { ContextStore } from '../tools/meko.ts';

function fakeStore() {
  const calls = { searches: 0, writes: 0, closes: 0 };
  const store: ContextStore = {
    async search() { calls.searches++; return { memory: [], knowledge: [], conversations: [] }; },
    async save() { calls.writes++; },
    async close() { calls.closes++; },
  };
  return { store, calls };
}

test('parses explicit flags and rejects unknown, repeated, and incomplete flags', () => {
  assert.deepEqual(parseOptions([]), { pair: false, meko: false, confirmLive: false });
  assert.deepEqual(parseOptions(['--pair', '--meko', '--confirm-live']), { pair: true, meko: true, confirmLive: true });
  for (const args of [['--confirm-live'], ['--unknown'], ['--pair', '--pair'], ['--meko=true'], ['--meko', '--meko']]) assert.throws(() => parseOptions(args));
});

test('plans exact ordered fixtures and hard budgets', () => {
  const full = createPlan(parseOptions([]));
  assert.equal(full.input.length, 36);
  assert.deepEqual(full.budget, { searches: 36, writes: 12 });
  assert.equal(full.input[0].id, '1013');
  assert.equal(full.input.at(-1)?.id, '1048');
  const pair = createPlan(parseOptions(['--pair']));
  assert.deepEqual(pair.input.map((ticket) => ticket.id), ['1024', '1048']);
  assert.deepEqual(pair.budget, { searches: 2, writes: 1 });
});

test('budget prevents extra provider operations and closes exactly once', async () => {
  const { store: source, calls } = fakeStore();
  const store = budgetStore(source, { searches: 2, writes: 1 });
  await store.search('Iris', 'First');
  await store.save('Iris', 'Fact');
  await store.search('Theo', 'Repeat');
  await assert.rejects(store.search('Theo', 'Over budget'), { message: 'Evaluation stopped.' });
  await assert.rejects(store.save('Iris', 'After stop'));
  await store.close();
  assert.deepEqual(calls, { searches: 2, writes: 1, closes: 1 });
});

test('write budget is independently enforced', async () => {
  const { store: source, calls } = fakeStore();
  const store = budgetStore(source, { searches: 2, writes: 1 });
  await store.save('Iris', 'Fact');
  await assert.rejects(store.save('Iris', 'Over budget'));
  assert.deepEqual(calls, { searches: 0, writes: 1, closes: 1 });
});

test('first provider failure is sanitized and closes without retry', async () => {
  const { store: source, calls } = fakeStore();
  source.search = async () => { calls.searches++; throw new Error('Secret provider content'); };
  const store = budgetStore(source, { searches: 36, writes: 12 });
  await assert.rejects(store.search('Iris', 'Question'), { message: 'Evaluation stopped.' });
  await assert.rejects(store.search('Iris', 'Retry'));
  assert.deepEqual(calls, { searches: 1, writes: 0, closes: 1 });
});

test('Meko flag alone only prints a plan regardless of credentials', async () => {
  for (const pair of [true, false]) {
    let output = '';
    const result = await runEvaluation(['--meko', ...(pair ? ['--pair'] : [])], {
      env: { MEKO_API_KEY: 'private-key', MEKO_DATAPACK_ID: 'private-pack' },
      connect: async () => { assert.fail('No connection allowed'); },
      makeLocal: () => { assert.fail('No local execution expected'); },
      writeReport: async () => { assert.fail('No report expected'); },
      output: (message) => { output = message; },
    });
    assert.equal(result, undefined);
    assert.match(output, pair ? /2 context searches and 1 memory write\./ : /36 context searches and 12 memory writes\./);
    assert.match(output, /may also create up to 2 empty tracking conversations on demand per run \(1 per agent\)/);
    assert.match(output, /No live calls made/);
    assert.doesNotMatch(output, /private-key|private-pack/);
  }
});

test('environment alone never enables a live connection', async () => {
  const { store, calls } = fakeStore();
  let written = false;
  const report = await runEvaluation(['--pair'], {
    env: { MEKO_API_KEY: 'private-key', MEKO_DATAPACK_ID: 'private-pack' },
    connect: async () => { assert.fail('No connection allowed'); },
    makeLocal: () => store,
    evaluate: async (context, input, runId, count) => {
      assert.deepEqual(input.map((ticket) => ticket.id), ['1024', '1048']);
      assert.equal(runId, 'synthetic-run');
      assert.ok(count('Synthetic prompt') > 0);
      await context.search('Iris', 'Question');
      await context.save('Iris', 'Fact');
      return [];
    },
    runId: () => 'synthetic-run',
    writeReport: async (result) => { assert.equal(result.mode, 'local'); written = true; return 'reports/synthetic.json'; },
    output: (message) => assert.doesNotMatch(message, /private-key|private-pack|tracking conversations/),
  });
  assert.equal(report?.mode, 'local');
  assert.equal(written, true);
  assert.deepEqual(calls, { searches: 1, writes: 1, closes: 1 });
});

test('confirmed cloud mode requires both environment values before connecting', async () => {
  for (const env of [{}, { MEKO_API_KEY: 'private-key' }, { MEKO_DATAPACK_ID: 'private-pack' }]) {
    await assert.rejects(runEvaluation(['--meko', '--confirm-live'], {
      env,
      connect: async () => { assert.fail('No connection allowed'); },
      output: () => assert.fail('No output expected'),
    }), { message: 'MEKO_API_KEY and MEKO_DATAPACK_ID are required.' });
  }
});

test('confirmed mode uses injected fake connection and still enforces budgets', async () => {
  const { store, calls } = fakeStore();
  let connections = 0;
  await assert.rejects(runEvaluation(['--meko', '--confirm-live', '--pair'], {
    env: { MEKO_API_KEY: 'synthetic-key', MEKO_DATAPACK_ID: 'synthetic-pack', MEKO_FREE_SEARCHES: '2', MEKO_FREE_WRITES: '1' },
    connect: async () => { connections++; return store; },
    evaluate: async (context) => {
      await context.search('Iris', 'One');
      await context.search('Theo', 'Two');
      await context.search('Theo', 'Over budget');
      return [];
    },
    writeReport: async () => { assert.fail('Failed run must not write a report'); },
    output: () => assert.fail('Failed run must not print a report'),
  }), { message: 'Evaluation stopped.' });
  assert.equal(connections, 1);
  assert.deepEqual(calls, { searches: 2, writes: 0, closes: 1 });
});

test('confirmed runs reject missing, malformed and insufficient free quota before connecting', async () => {
  const credentials = { MEKO_API_KEY: 'synthetic-key', MEKO_DATAPACK_ID: 'synthetic-pack' };
  for (const pair of [true, false]) {
    const searches = pair ? 2 : 36;
    const writes = pair ? 1 : 12;
    const valid = { ...credentials, MEKO_FREE_SEARCHES: String(searches), MEKO_FREE_WRITES: String(writes) };
    for (const name of ['MEKO_FREE_SEARCHES', 'MEKO_FREE_WRITES'] as const) {
      for (const value of [undefined, '', ' ', '-1', '1.5', '1e3', 'Infinity', '9007199254740992', String((name === 'MEKO_FREE_SEARCHES' ? searches : writes) - 1)]) {
        await assert.rejects(runEvaluation(['--meko', '--confirm-live', ...(pair ? ['--pair'] : [])], {
          env: { ...valid, [name]: value },
          connect: async () => { assert.fail('Quota failures must not connect.'); },
          evaluate: async () => { assert.fail('Quota failures must not evaluate.'); },
          writeReport: async () => { assert.fail('Quota failures must not write reports.'); },
          output: () => { assert.fail('Quota failures must not print results.'); },
        }), new RegExp(name));
      }
    }
  }
});

test('confirmed pair and full modes accept their exact or greater free operation budgets', async () => {
  for (const pair of [true, false]) for (const spare of [0, 1]) {
    const { store, calls } = fakeStore();
    let connections = 0;
    const searches = pair ? 2 : 36;
    const writes = pair ? 1 : 12;
    const result = await runEvaluation(['--meko', '--confirm-live', ...(pair ? ['--pair'] : [])], {
      env: { MEKO_API_KEY: 'synthetic-key', MEKO_DATAPACK_ID: 'synthetic-pack',
        MEKO_FREE_SEARCHES: String(searches + spare), MEKO_FREE_WRITES: String(writes + spare) },
      connect: async () => { connections++; return store; },
      evaluate: async (context, input) => {
        assert.equal(input.length, searches);
        for (let index = 0; index < searches; index++) await context.search('Iris', 'Fixture query');
        for (let index = 0; index < writes; index++) await context.save('Iris', 'Fixture fix');
        return [];
      },
      writeReport: async () => 'reports/mock-only.json', output: () => {},
    });
    assert.equal(result?.mode, 'meko');
    assert.equal(connections, 1);
    assert.deepEqual(calls, { searches, writes, closes: 1 });
  }
});
