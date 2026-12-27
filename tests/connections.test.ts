import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionPlan, describePlan } from '../tools/connections.ts';

const configured = {
  LLM_API_KEY: 'sample-secret-key', LLM_BASE_URL: 'sample-private-base', LLM_MODEL: 'sample-private-model',
  MEKO_API_KEY: 'sample-meko-secret', MEKO_DATAPACK_ID: 'sample-private-datapack',
  MEKO_FREE_SEARCHES: '1000', MEKO_FREE_WRITES: '2000',
};

test('logical limits depend on scope and remain identical for simulated and requested services', () => {
  for (const [scope, limits] of [
    ['desk', { searches: 2, writes: 1, generations: 2 }],
    ['pair', { searches: 2, writes: 1, generations: 2 }],
    ['full', { searches: 36, writes: 12, generations: 36 }],
  ] as const) {
    for (const args of [[], ['--model'], ['--meko'], ['--model', '--meko'], ['--model', '--meko', '--confirm-live']]) {
      const plan = connectionPlan(args, configured, scope);
      assert.deepEqual(plan.limits, limits);
      assert.equal(plan.model, args.includes('--model'));
      assert.equal(plan.meko, args.includes('--meko'));
      assert.equal(plan.confirmed, args.includes('--confirm-live'));
      assert.deepEqual(plan.missing, []);
      assert.deepEqual(plan.issues, []);
      const preview = describePlan(plan);
      if (plan.meko) assert.match(preview, /may also create up to 2 empty tracking conversations on demand per run \(1 per agent\)/);
      else assert.doesNotMatch(preview, /tracking conversations/);
    }
  }
});

test('unknown, repeated and standalone confirmation flags are rejected without echoing argument values', () => {
  for (const args of [
    ['--confirm-live'], ['--pair'], ['--model=true'], ['--model', '--model'], ['--meko', '--meko'],
    ['--model', '--confirm-live', '--confirm-live'], ['--private=sample-secret-key'], [''],
  ]) {
    assert.throws(() => connectionPlan(args, {}, 'pair'), error => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes('sample-secret-key'), false);
      return true;
    });
  }
  assert.equal(connectionPlan(['--confirm-live', '--model'], {}, 'desk').confirmed, true);
});

test('disabled services never inspect configuration', () => {
  const unreadable = new Proxy({}, { get() { throw new Error('Configuration must not be inspected.'); } });
  assert.deepEqual(connectionPlan([], unreadable, 'desk').missing, []);
  const onlyModel = new Proxy(configured, {
    get(target, name: string) { if (name.startsWith('MEKO_')) throw new Error('Meko disabled.'); return target[name as keyof typeof target]; },
  });
  assert.deepEqual(connectionPlan(['--model'], onlyModel, 'pair').issues, []);
  const onlyMeko = new Proxy(configured, {
    get(target, name: string) { if (name.startsWith('LLM_')) throw new Error('Model disabled.'); return target[name as keyof typeof target]; },
  });
  assert.deepEqual(connectionPlan(['--meko'], onlyMeko, 'pair').issues, []);
});

test('missing fields are reported before confirmation and whitespace is treated as missing', () => {
  const model = connectionPlan(['--model'], { LLM_API_KEY: ' \n ' }, 'desk');
  assert.deepEqual(model.missing, ['LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL']);
  const meko = connectionPlan(['--meko'], {}, 'pair');
  assert.deepEqual(meko.missing, ['MEKO_API_KEY', 'MEKO_DATAPACK_ID', 'MEKO_FREE_SEARCHES', 'MEKO_FREE_WRITES']);
  const confirmed = connectionPlan(['--meko', '--confirm-live'], {}, 'pair');
  assert.deepEqual(confirmed.missing, meko.missing);
  assert.match(describePlan(confirmed), /blocked/);
});

test('model configuration presence is checked without parsing URLs or model identifiers', () => {
  const plan = connectionPlan(['--model'], {
    LLM_API_KEY: 'provided', LLM_BASE_URL: 'validation belongs to the model adapter', LLM_MODEL: 'any configured model',
  }, 'desk');
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.issues, []);
});

test('optional desk checks preserve defaults when missing or blank', () => {
  for (const value of [undefined, '', ' \n\t ']) {
    const plan = connectionPlan(['--model'], { ...configured, LLM_DESK_CHECKS: value }, 'desk');
    assert.deepEqual(plan.limits, { searches: 2, writes: 1, generations: 2 });
    assert.deepEqual(plan.missing, []);
    assert.deepEqual(plan.issues, []);
  }
});

test('explicit desk checks set independent local search, local write and model generation maxima', () => {
  for (const [value, maximum] of [['1', 1], ['7', 7], [' 002 ', 2], ['1000', 1000]] as const) {
    const env = Object.freeze({ ...configured, LLM_DESK_CHECKS: value });
    for (const args of [['--model'], ['--model', '--confirm-live']]) {
      const plan = connectionPlan(args, env, 'desk');
      assert.deepEqual(plan.limits, { searches: maximum, writes: maximum, generations: maximum });
      assert.deepEqual(plan.missing, []);
      assert.deepEqual(plan.issues, []);
      assert.equal(plan.confirmed, args.includes('--confirm-live'));
      assert.equal(env.LLM_DESK_CHECKS, value);
      const preview = describePlan(plan);
      assert.match(preview, new RegExp(`Maximum real model generations would be ${maximum}\\.`));
      assert.match(preview, /limits apply independently/);
      assert.match(preview, /Searches and writes stay local\. Only generation uses the model/);
      assert.match(preview, /Meko disabled/);
      assert.doesNotMatch(preview, /Maximum real Meko usage/);
    }
  }
});

test('invalid optional desk checks block startup without exposing their values', () => {
  for (const value of ['0', '-1', '1001', '1.5', '1e2', '+2', '0x10', 'Infinity', 'NaN', '9007199254740992', 'private-invalid-checks-value']) {
    const plan = connectionPlan(['--model', '--confirm-live'], { ...configured, LLM_DESK_CHECKS: value }, 'desk');
    assert.deepEqual(plan.limits, { searches: 2, writes: 1, generations: 2 });
    assert.deepEqual(plan.missing, []);
    assert.deepEqual(plan.issues, ['LLM_DESK_CHECKS must be a decimal positive integer from 1 to 1000.']);
    assert.match(describePlan(plan), /Live startup is blocked/);
  }
  const invalid = 'private-invalid-checks-value';
  const plan = connectionPlan(['--model'], { ...configured, LLM_DESK_CHECKS: invalid }, 'desk');
  const output = JSON.stringify(plan) + describePlan(plan);
  assert.equal(output.includes(invalid), false);
  for (const field of ['LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'MEKO_API_KEY', 'MEKO_DATAPACK_ID'] as const) {
    assert.equal(output.includes(configured[field]), false);
  }
});

test('optional desk checks are never read outside the model-only desk', () => {
  const unreadableChecks = new Proxy(configured, {
    get(target, name: string) {
      if (name === 'LLM_DESK_CHECKS') assert.fail('Desk checks must not be read in this mode.');
      return target[name as keyof typeof target];
    },
  });
  for (const scope of ['desk', 'pair', 'full'] as const) {
    for (const args of [[], ['--model'], ['--model', '--confirm-live'], ['--meko'], ['--model', '--meko'], ['--model', '--meko', '--confirm-live']]) {
      if (scope === 'desk' && args.includes('--model') && !args.includes('--meko')) continue;
      const plan = connectionPlan(args, unreadableChecks, scope);
      assert.deepEqual(plan.limits, scope === 'full'
        ? { searches: 36, writes: 12, generations: 36 }
        : { searches: 2, writes: 1, generations: 2 });
      assert.deepEqual(plan.issues, []);
    }
  }
});

test('Meko requires manually supplied nonnegative integer free quotas', () => {
  for (const field of ['MEKO_FREE_SEARCHES', 'MEKO_FREE_WRITES'] as const) {
    for (const invalid of ['-1', '1.5', '1e3', 'Infinity', 'NaN', '0x10', '+2', '9007199254740992', 'invalid-private-value']) {
      const plan = connectionPlan(['--meko'], { ...configured, [field]: invalid }, 'desk');
      assert.deepEqual(plan.missing, []);
      assert.equal(plan.issues.length, 1);
      assert.match(plan.issues[0], new RegExp(field));
      assert.match(plan.issues[0], /nonnegative.*integer/);
      assert.equal(plan.issues[0].includes('invalid-private-value'), false);
    }
  }
  assert.deepEqual(connectionPlan(['--meko'], { ...configured, MEKO_FREE_SEARCHES: ' 002 ', MEKO_FREE_WRITES: '1' }, 'desk').issues, []);
});

test('Meko free quotas must cover the full scope maximum without assuming any free allowance', () => {
  for (const scope of ['desk', 'pair', 'full'] as const) {
    const limits = connectionPlan([], {}, scope).limits;
    const exact = { ...configured, MEKO_FREE_SEARCHES: String(limits.searches), MEKO_FREE_WRITES: String(limits.writes) };
    assert.deepEqual(connectionPlan(['--meko'], exact, scope).issues, []);
    for (const [field, minimum] of [['MEKO_FREE_SEARCHES', limits.searches], ['MEKO_FREE_WRITES', limits.writes]] as const) {
      const plan = connectionPlan(['--meko'], { ...exact, [field]: String(minimum - 1) }, scope);
      assert.equal(plan.issues.length, 1);
      assert.match(plan.issues[0], new RegExp(field));
      assert.match(plan.issues[0], /insufficient/);
    }
    const zero = connectionPlan(['--meko'], { ...configured, MEKO_FREE_SEARCHES: '0', MEKO_FREE_WRITES: '0' }, scope);
    assert.equal(zero.issues.length, 2);
    assert.ok(zero.issues.every(issue => issue.includes('insufficient')));
  }
});

test('plans and descriptions contain no configuration values and leave inputs unchanged', () => {
  const env = Object.freeze({ ...configured });
  const args = ['--model', '--meko'];
  const plan = connectionPlan(args, env, 'full');
  const text = JSON.stringify(plan) + describePlan(plan);
  for (const value of Object.values(configured)) assert.equal(text.includes(value), false);
  assert.deepEqual(args, ['--model', '--meko']);
  assert.deepEqual(env, configured);
  assert.deepEqual(Object.keys(plan).sort(), ['confirmed', 'issues', 'limits', 'meko', 'missing', 'model']);
});

test('descriptions distinguish offline checklists, live maxima, missing fields and simulation', () => {
  const preview = describePlan(connectionPlan(['--model', '--meko'], {}, 'pair'));
  assert.match(preview, /No services connected and no real calls made/);
  assert.match(preview, /2 searches, 1 write and 2 generations/);
  assert.match(preview, /Maximum real model generations would be 2/);
  assert.match(preview, /Maximum real Meko usage would be 2 searches and 1 write/);
  assert.match(preview, /--confirm-live/);
  assert.match(preview, /LLM_API_KEY/);
  assert.match(preview, /MEKO_FREE_SEARCHES/);
  assert.match(preview, /cannot verify cloud pricing or quota/);
  assert.match(preview, /blocked/);
  const confirmed = describePlan(connectionPlan(['--model', '--confirm-live'], configured, 'desk'));
  assert.match(confirmed, /confirmation flag supplied/);
  assert.match(confirmed, /has not opened any connections/);
  const local = describePlan(connectionPlan([], {}, 'full'));
  assert.match(local, /Simulated generations are not real model calls/);
  assert.match(local, /Local searches and writes are not real Meko calls/);
});
