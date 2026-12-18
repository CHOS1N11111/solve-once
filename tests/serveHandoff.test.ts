import assert from 'node:assert/strict';
import test from 'node:test';
import { handleHandoffRequest, parseHandoffOptions } from '../tools/serveHandoff.ts';
import type { HandoffRequest, HandoffResponse } from '../tools/serveHandoff.ts';
import { createHandoff } from '../src/handoff.ts';

function request(body = '{"action":"search"}', headers: HandoffRequest['headers'] = {}): HandoffRequest {
  return {
    url: '/api/handoff', method: 'POST',
    headers: { host: '127.0.0.1:4174', origin: 'http://127.0.0.1:4174', 'content-type': 'application/json', ...headers },
    async *[Symbol.asyncIterator]() { yield body; },
  };
}

function response() {
  const result = { status: 0, headers: {} as Record<string, string>, body: '' };
  const output: HandoffResponse = {
    writeHead(status, headers) { result.status = status; result.headers = headers; },
    end(body) { result.body = body; },
  };
  return { result, output };
}

function session() {
  let actions = 0;
  let reads = 0;
  const initial = createHandoff(async () => { assert.fail('No external connection expected'); }, 'test-run').view();
  const handoff: ReturnType<typeof createHandoff> = {
    view() { reads++; return initial; },
    async act() { actions++; return initial; },
    async close() {},
  };
  return { handoff, counts: () => ({ actions, reads }) };
}

test('accepts only explicit, non-repeated handoff flags', () => {
  assert.deepEqual(parseHandoffOptions([]), { meko: false, confirmLive: false });
  assert.deepEqual(parseHandoffOptions(['--meko']), { meko: true, confirmLive: false });
  assert.deepEqual(parseHandoffOptions(['--meko', '--confirm-live']), { meko: true, confirmLive: true });
  for (const flags of [['--confirm-live'], ['--pair'], ['--meko', '--meko'], ['--unknown']]) assert.throws(() => parseHandoffOptions(flags));
});

test('GET reads state without activating any action', async () => {
  const { handoff, counts } = session();
  const req = request();
  req.method = 'GET';
  delete req.headers.origin;
  const { result, output } = response();
  assert.equal(await handleHandoffRequest(req, output, handoff, 'meko'), true);
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body).mode, 'meko');
  assert.deepEqual(counts(), { actions: 0, reads: 1 });
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
});

test('only the exact API path is handled', async () => {
  for (const path of ['/', '/api/handoff/', '/api/handoff?x=1', '/api/other']) {
    const { handoff, counts } = session();
    const req = request();
    req.url = path;
    const { result, output } = response();
    assert.equal(await handleHandoffRequest(req, output, handoff, 'local'), false);
    assert.equal(result.status, 0);
    assert.deepEqual(counts(), { actions: 0, reads: 0 });
  }
});

test('valid exact actions are passed through with bounded response shape', async () => {
  for (const action of ['search', 'approve-guide', 'approve-revision', 'recall']) {
    const { handoff, counts } = session();
    let received = '';
    handoff.act = async (value) => { received = value; return handoff.view(); };
    const { result, output } = response();
    await handleHandoffRequest(request(JSON.stringify({ action })), output, handoff, 'local');
    assert.equal(result.status, 200);
    assert.equal(received, action);
    assert.deepEqual(Object.keys(JSON.parse(result.body)), ['mode', 'view']);
    assert.equal(counts().reads, 1);
  }
});

test('rejects invalid Host, cross-origin posts, methods, and content types before actions', async () => {
  const cases: [HandoffRequest, number][] = [
    [request(undefined, { host: 'localhost:4174' }), 403],
    [request(undefined, { host: 'attacker.example' }), 403],
    [request(undefined, { origin: 'https://127.0.0.1:4174' }), 403],
    [request(undefined, { origin: 'http://attacker.example' }), 403],
    [request(undefined, { origin: undefined }), 403],
    [request(undefined, { 'content-type': 'text/plain' }), 415],
    [request(undefined, { 'content-type': undefined }), 415],
    [request(undefined, { 'content-length': '1025' }), 413],
    [request(undefined, { 'content-length': 'invalid' }), 400],
  ];
  const unsupported = request();
  unsupported.method = 'OPTIONS';
  cases.push([unsupported, 405]);
  for (const [req, status] of cases) {
    const { handoff, counts } = session();
    const { result, output } = response();
    await handleHandoffRequest(req, output, handoff, 'local');
    assert.equal(result.status, status);
    assert.deepEqual(counts(), { actions: 0, reads: 0 });
    assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
  }
});

test('rejects arbitrary JSON inputs and oversized bodies', async () => {
  for (const body of ['null', '[]', '{}', '{"action":"unknown"}', '{"action":"search","query":"private"}', '{"action":1}', 'not JSON', 'x'.repeat(1025)]) {
    const { handoff, counts } = session();
    const { result, output } = response();
    await handleHandoffRequest(request(body), output, handoff, 'local');
    assert.ok([400, 413].includes(result.status));
    assert.deepEqual(counts(), { actions: 0, reads: 0 });
    assert.doesNotMatch(result.body, /private/);
  }
});

test('action and body-stream failures are sanitized without retry', async () => {
  const { handoff } = session();
  let attempts = 0;
  handoff.act = async () => { attempts++; throw new Error('private-key and provider contents'); };
  const { result, output } = response();
  await handleHandoffRequest(request(), output, handoff, 'meko');
  assert.equal(attempts, 1);
  assert.equal(result.status, 502);
  assert.doesNotMatch(result.body, /private-key|provider contents/);
  const broken = request();
  broken[Symbol.asyncIterator] = async function* () { throw new Error('private-key'); };
  const next = response();
  await handleHandoffRequest(broken, next.output, handoff, 'local');
  assert.equal(next.result.status, 400);
  assert.doesNotMatch(next.result.body, /private-key/);
});
