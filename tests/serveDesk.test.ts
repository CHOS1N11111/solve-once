import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingHttpHeaders } from 'node:http';
import { tickets } from '../src/data.ts';
import { draftAction, type AssistResponse, type Connection } from '../src/assist.ts';
import { handleDeskRequest, serveDesk, type DeskRequest, type DeskResponse } from '../tools/serveDesk.ts';

const origin = 'http://127.0.0.1:4175';
const headers = { host: '127.0.0.1:4175', origin, 'content-type': 'application/json' };
const action = draftAction(tickets.find(ticket => ticket.id === '1047')!);
const connection: Connection = {
  model: false, meko: false, stopped: false,
  limits: { searches: 2, writes: 1, generations: 2 }, used: { searches: 0, writes: 0, generations: 0 },
};

function request(options: { method?: string; headers?: IncomingHttpHeaders; chunks?: (string | Uint8Array)[]; url?: string } = {}): DeskRequest {
  return {
    url: options.url ?? '/api/desk', method: options.method ?? 'POST', headers: options.headers ?? headers,
    async *[Symbol.asyncIterator]() { yield* options.chunks ?? [JSON.stringify(action)]; },
  };
}

function response() {
  const result = { status: 0, headers: {} as Record<string, string>, body: '' };
  const output: DeskResponse = {
    writeHead(status, headers) { result.status = status; result.headers = headers; },
    end(body) { result.body = body; },
  };
  return { result, output };
}

function session(reply: AssistResponse = { connection, error: 'Session limit reached. No request was sent.' }) {
  const calls: unknown[] = [];
  return { calls, status: () => connection, run: async (input: unknown) => { calls.push(input); return reply; } };
}

function noCors(output: ReturnType<typeof response>['result']) {
  assert.equal(Object.keys(output.headers).some(name => name.toLowerCase().startsWith('access-control-')), false);
  assert.equal(output.headers['Cache-Control'], 'no-store');
  assert.equal(output.headers['X-Content-Type-Options'], 'nosniff');
}

test('GET returns only session connection status without running an action', async () => {
  const current = session();
  const { result, output } = response();
  assert.equal(await handleDeskRequest(request({ method: 'GET', headers: { host: headers.host } }), output, current), true);
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { connection });
  assert.deepEqual(current.calls, []);
  noCors(result);
});

test('same-origin valid POST returns the complete mock assistant response including business errors', async () => {
  const success: AssistResponse = {
    connection,
    result: { action: 'draft', fix: 'Invite Orbit to the affected Slack channel.', source: 'guide', language: 'en', generated: false,
      counts: { memory: 0, knowledge: 0, conversations: 0 }, searchMs: 1 },
  };
  for (const reply of [success, { connection, error: 'Session stopped. Keep the local draft.' }]) {
    const current = session(reply);
    const { result, output } = response();
    assert.equal(await handleDeskRequest(request(), output, current), true);
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body), reply);
    assert.deepEqual(current.calls, [action]);
    noCors(result);
  }
});

test('foreign or missing POST origins and unexpected hosts cannot invoke the assistant', async () => {
  for (const invalid of [
    { ...headers, origin: 'https://other.invalid' }, { ...headers, origin: undefined },
    { ...headers, origin: 'null' }, { ...headers, origin: [origin, 'https://other.invalid'] },
    { ...headers, host: 'localhost:4175' }, { ...headers, host: '127.0.0.1:4174' },
    { ...headers, host: undefined }, { ...headers, host: ['127.0.0.1:4175'] },
  ]) {
    const current = session();
    const { result, output } = response();
    await handleDeskRequest(request({ headers: invalid as unknown as IncomingHttpHeaders }), output, current);
    assert.equal(result.status, 403);
    assert.deepEqual(JSON.parse(result.body), { error: 'Desk request rejected.' });
    assert.deepEqual(current.calls, []);
    noCors(result);
  }
  const { result, output } = response();
  await handleDeskRequest(request({ method: 'GET', headers: { ...headers, origin: 'https://other.invalid' } }), output, session());
  assert.equal(result.status, 403);
});

test('preflight and unsupported methods are rejected without CORS headers', async () => {
  for (const method of ['OPTIONS', 'HEAD', 'PUT', 'DELETE']) {
    const current = session();
    const { result, output } = response();
    await handleDeskRequest(request({ method, headers: { ...headers, 'access-control-request-method': 'POST' } }), output, current);
    assert.equal(result.status, 405);
    assert.deepEqual(current.calls, []);
    noCors(result);
  }
});

test('non-JSON bodies and invalid HTTP content lengths are rejected before action execution', async () => {
  for (const contentType of [undefined, 'text/plain', 'application/json; charset=latin1', ['application/json'], 'application/json; extra=value']) {
    const { result, output } = response();
    const current = session();
    await handleDeskRequest(request({ headers: { ...headers, 'content-type': contentType } as unknown as IncomingHttpHeaders }), output, current);
    assert.equal(result.status, 415);
    assert.deepEqual(current.calls, []);
  }
  for (const length of ['-1', '1.2', 'invalid', ['100'], '9007199254740992', '1']) {
    const { result, output } = response();
    const current = session();
    await handleDeskRequest(request({ headers: { ...headers, 'content-length': length } as unknown as IncomingHttpHeaders }), output, current);
    assert.equal(result.status, 400);
    assert.deepEqual(current.calls, []);
  }
});

test('24 KiB byte limit is enforced for declared and streamed bodies', async () => {
  const body = JSON.stringify(action);
  const maximum = 24 * 1024;
  const exact = ' '.repeat(maximum - Buffer.byteLength(body)) + body;
  const accepted = response();
  const current = session();
  await handleDeskRequest(request({ chunks: [exact], headers: { ...headers, 'content-length': String(maximum) } }), accepted.output, current);
  assert.equal(accepted.result.status, 200);
  assert.deepEqual(current.calls, [action]);
  for (const options of [
    { headers: { ...headers, 'content-length': String(maximum + 1) }, chunks: [body] },
    { chunks: [exact, ' '] },
    { chunks: [new TextEncoder().encode('\u4e2d'.repeat(maximum / 3)), ' '] },
  ]) {
    const rejected = response();
    const unused = session();
    await handleDeskRequest(request(options), rejected.output, unused);
    assert.equal(rejected.result.status, 413);
    assert.deepEqual(unused.calls, []);
  }
});

test('invalid JSON and invalid actions are rejected without echoing input', async () => {
  for (const body of ['{private-body', 'null', '[]', '{}', JSON.stringify({ ...action, secret: 'private-body' }), JSON.stringify({ action: 'draft', ticket: { id: '1047' } })]) {
    const current = session();
    const { result, output } = response();
    await handleDeskRequest(request({ chunks: [body] }), output, current);
    assert.equal(result.status, 400);
    assert.equal(result.body.includes('private-body'), false);
    assert.deepEqual(current.calls, []);
  }
  const broken = response();
  const throwingRequest = request();
  throwingRequest[Symbol.asyncIterator] = async function* () { throw new Error('private-stream-details'); };
  await handleDeskRequest(throwingRequest, broken.output, session());
  assert.equal(broken.result.status, 400);
  assert.equal(broken.result.body.includes('private-stream-details'), false);
});

test('session exceptions produce fixed sanitized errors', async () => {
  for (const method of ['GET', 'POST']) {
    const current = {
      status: (): Connection => { throw new Error('private-provider-key'); },
      run: async (): Promise<AssistResponse> => { throw new Error('private-provider-key'); },
    };
    const { result, output } = response();
    await handleDeskRequest(request({ method }), output, current);
    assert.equal(result.status, 500);
    assert.deepEqual(JSON.parse(result.body), { error: 'Desk unavailable.' });
    noCors(result);
  }
});

test('other API paths are not forwarded and static requests are left to the dist server', async () => {
  for (const url of ['/api', '/api/desk?forward=private', '/api/other', '/api/desk/']) {
    const { result, output } = response();
    const current = session();
    assert.equal(await handleDeskRequest(request({ url }), output, current), true);
    assert.equal(result.status, 404);
    assert.deepEqual(current.calls, []);
  }
  const { result, output } = response();
  assert.equal(await handleDeskRequest(request({ url: '/assets/app.js', method: 'GET' }), output, session()), false);
  assert.equal(result.status, 0);
});

test('live-service preview stays offline and validates complete model settings without disclosing values', async t => {
  const logs: string[] = [];
  let requests = 0;
  t.mock.method(console, 'log', (message: string) => { logs.push(message); });
  t.mock.method(globalThis, 'fetch', async () => { requests++; throw new Error('Network is forbidden in this test.'); });
  const env = { LLM_API_KEY: 'sample-private-key', LLM_BASE_URL: 'https://model.invalid/v1', LLM_MODEL: 'sample-model' };
  await serveDesk(['--model'], env);
  await serveDesk(['--model'], { ...env, LLM_BASE_URL: 'https://model.invalid/private-path' });
  await serveDesk(['--meko'], {});
  assert.equal(requests, 0);
  assert.equal(logs.length, 3);
  assert.match(logs[0], /Preview only/);
  assert.match(logs[1], /Model configuration is invalid/);
  assert.match(logs[2], /MEKO_FREE_SEARCHES/);
  assert.match(logs[2], /MEKO_FREE_WRITES/);
  for (const value of Object.values(env)) assert.equal(logs.join('\n').includes(value), false);
});

test('confirmed incomplete configurations stop before opening a server or service', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; throw new Error('Network is forbidden in this test.'); });
  for (const [args, env] of [
    [['--model', '--confirm-live'], {}],
    [['--meko', '--confirm-live'], {}],
    [['--meko', '--confirm-live'], { MEKO_API_KEY: 'private-key', MEKO_DATAPACK_ID: 'private-pack', MEKO_FREE_SEARCHES: '0', MEKO_FREE_WRITES: '0' }],
    [['--model', '--confirm-live'], { LLM_API_KEY: 'private-key', LLM_BASE_URL: 'not-a-url', LLM_MODEL: 'sample-model' }],
  ] as const) {
    await assert.rejects(serveDesk([...args], env), error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /configuration is incomplete or invalid/);
      assert.equal(error.message.includes('private-key'), false);
      return true;
    });
  }
  assert.equal(requests, 0);
});
