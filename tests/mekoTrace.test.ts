import assert from 'node:assert/strict';
import test from 'node:test';
import { connectMeko, createMekoStore, traceMeko, type MekoTrace, type ToolClient } from '../tools/meko.ts';

type Call = Parameters<ToolClient['callTool']>[0];
const ids = { 'solve-once-iris': '0123456789abcdef0123456789abcdef', 'solve-once-theo': 'abcdef0123456789abcdef0123456789' };
const secret = 'PRIVATE_QUERY_MEMORY_DATAPACK_PROVIDER_DETAIL';
const search = { memory: [secret, secret], knowledge_base: [secret], conversation: [secret] };

function catalog(conversations = true) {
  return ['context_search', 'memory_add', ...(conversations ? ['conversation_create'] : [])].map(name => ({
    name, inputSchema: { type: 'object', properties: {
      datapack_id: { type: 'string' }, agent_id: { type: 'string' }, query: { type: 'string' },
      text: { type: 'string' }, limit: { type: 'integer' }, conversation_id: { type: 'string' },
    }, required: conversations && name !== 'conversation_create' ? ['conversation_id'] : [] },
  }));
}

function result(call: Call) {
  if (call.name === 'conversation_create') return { id: ids[call.arguments.agent_id as keyof typeof ids] };
  if (call.name === 'context_search') return search;
  return { results: [{ id: secret, event: 'ADD', memory: call.arguments.text }] };
}

class Fixture implements ToolClient {
  calls: Call[] = [];
  closes = 0;
  conversations = true;
  respond: (call: Call) => Promise<unknown> = async call => ({ structuredContent: result(call) });
  async listTools() { return { tools: catalog(this.conversations) }; }
  async callTool(call: Call) { this.calls.push(call); return this.respond(call); }
  async close() { this.closes++; }
}

function safeEvents(events: MekoTrace[]) {
  for (const event of events) {
    assert.deepEqual(Object.keys(event).sort(), ['operation', 'actor', 'sequence', 'outcome', 'elapsedMs',
      ...(event.counts ? ['counts'] : []),
    ].sort());
    assert.ok(Number.isFinite(event.elapsedMs) && event.elapsedMs >= 0);
    assert.ok(Number.isSafeInteger(event.sequence) && event.sequence > 0);
    assert.ok(event.actor === 'Iris' || event.actor === 'Theo');
    if (event.counts) {
      assert.equal(event.operation, 'context_search');
      assert.equal(event.outcome, 'ok');
      assert.deepEqual(event.counts, { memory: 2, knowledge: 1, conversations: 1 });
    }
  }
  const text = JSON.stringify(events);
  for (const value of [secret, ...Object.values(ids), ...Object.keys(ids)]) assert.equal(text.includes(value), false);
}

test('traces each actual operation once and excludes conversation setup from operation timing', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const events: MekoTrace[] = [];
  const client = new Fixture();
  client.respond = async call => {
    now += call.name === 'conversation_create' ? 100 : call.name === 'context_search' ? 3 : 5;
    return { structuredContent: result(call) };
  };
  const store = await createMekoStore(client, secret, { onTrace: event => { events.push(event); } });
  assert.equal(events.length, 0);
  await store.search('Iris', secret);
  await store.save('Iris', secret);
  await store.search('Theo', secret);
  assert.deepEqual(events, [
    { operation: 'conversation_create', actor: 'Iris', sequence: 1, outcome: 'ok', elapsedMs: 100 },
    { operation: 'context_search', actor: 'Iris', sequence: 2, outcome: 'ok', elapsedMs: 3, counts: { memory: 2, knowledge: 1, conversations: 1 } },
    { operation: 'memory_add', actor: 'Iris', sequence: 3, outcome: 'ok', elapsedMs: 5 },
    { operation: 'conversation_create', actor: 'Theo', sequence: 4, outcome: 'ok', elapsedMs: 100 },
    { operation: 'context_search', actor: 'Theo', sequence: 5, outcome: 'ok', elapsedMs: 3, counts: { memory: 2, knowledge: 1, conversations: 1 } },
  ]);
  safeEvents(events);
  await store.close();
  await assert.rejects(store.search('Iris', secret));
  assert.equal(events.length, client.calls.length);
});

test('sequence follows request initiation across shared creation and out-of-order completion', async () => {
  const client = new Fixture();
  let release!: (value: unknown) => void;
  client.respond = async call => call.name === 'conversation_create' && call.arguments.agent_id === 'solve-once-iris'
    ? new Promise(resolve => { release = resolve; })
    : { structuredContent: result(call) };
  const events: MekoTrace[] = [];
  const store = await createMekoStore(client, secret, { onTrace: event => { events.push(event); } });
  const irisSearch = store.search('Iris', secret);
  const irisSave = store.save('Iris', secret);
  await store.search('Theo', secret);
  assert.deepEqual(events.map(event => event.sequence), [2, 3]);
  release({ structuredContent: { id: ids['solve-once-iris'] } });
  await Promise.all([irisSearch, irisSave]);
  assert.deepEqual(events.map(event => event.sequence), [2, 3, 1, 4, 5]);
  const ordered = [...events].sort((left, right) => left.sequence - right.sequence);
  assert.deepEqual(ordered.map(event => event.operation), client.calls.map(call => call.name));
  assert.equal(events.filter(event => event.operation === 'conversation_create' && event.actor === 'Iris').length, 1);
  safeEvents(events);
  await store.close();
});

for (const operation of ['conversation_create', 'context_search', 'memory_add'] as const) {
  for (const failure of ['transport', 'tool', 'receipt'] as const) {
    test(`${operation} ${failure} failure emits one redacted failure and no retry`, async () => {
      const client = new Fixture();
      client.respond = async call => {
        if (call.name !== operation) return { structuredContent: result(call) };
        if (failure === 'transport') throw new Error(secret);
        if (failure === 'tool') return { isError: true, content: [{ type: 'text', text: secret }] };
        return { structuredContent: operation === 'conversation_create' ? { id: secret }
          : operation === 'context_search' ? { ...search, knowledge_base: null }
          : { results: [{ id: secret, memory: secret, event: 'UPDATE' }] } };
      };
      const events: MekoTrace[] = [];
      const store = await createMekoStore(client, secret, { onTrace: event => { events.push(event); } });
      await assert.rejects(operation === 'memory_add' ? store.save('Iris', secret) : store.search('Iris', secret));
      assert.equal(events.length, client.calls.length);
      assert.equal(events.filter(event => event.operation === operation).length, 1);
      assert.equal(events.at(-1)?.outcome, 'failed');
      assert.equal(events.at(-1)?.counts, undefined);
      assert.equal(client.closes, 1);
      await assert.rejects(store.search('Theo', secret));
      await assert.rejects(store.save('Theo', secret));
      assert.equal(events.length, client.calls.length);
      safeEvents(events);
    });
  }
}

test('a failed shared conversation emits one failure for its single request', async () => {
  const client = new Fixture();
  let reject!: (reason: unknown) => void;
  client.respond = () => new Promise((_resolve, fail) => { reject = fail; });
  const events: MekoTrace[] = [];
  const store = await createMekoStore(client, secret, { onTrace: event => { events.push(event); } });
  const requests = Promise.allSettled([store.search('Iris', secret), store.save('Iris', secret)]);
  reject(new Error(secret));
  assert.ok((await requests).every(request => request.status === 'rejected'));
  assert.equal(client.calls.length, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].operation, 'conversation_create');
  assert.equal(events[0].outcome, 'failed');
  assert.equal(client.closes, 1);
  safeEvents(events);
});

test('rejected terminal writes are isolated from the active request', async () => {
  const client = new Fixture();
  const store = await createMekoStore(client, secret, { onTrace: traceMeko(async () => { throw new Error(secret); }) });
  await store.search('Iris', secret);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(client.calls.length, 2);
  await store.close();
});

for (const behavior of ['throw', 'reject', 'pending'] as const) {
  test(`a ${behavior} observer cannot block operations or trigger retries`, async () => {
    const client = new Fixture();
    client.conversations = false;
    const events: MekoTrace[] = [];
    const store = await createMekoStore(client, secret, { onTrace: event => {
      events.push(event);
      if (behavior === 'throw') throw new Error(secret);
      return behavior === 'reject' ? Promise.reject(new Error(secret)) : new Promise<void>(() => {});
    } });
    await store.search('Iris', secret);
    await store.save('Iris', secret);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(client.calls.length, 2);
    assert.equal(events.length, 2);
    assert.ok(events.every(event => event.outcome === 'ok'));
    assert.equal(client.closes, 0);
    safeEvents(events);
    await store.close();
  });
}

test('validation and discovery failures do not fabricate tool trace events', async () => {
  const client = new Fixture();
  const events: MekoTrace[] = [];
  const options = { onTrace: (event: MekoTrace) => { events.push(event); } };
  const store = await createMekoStore(client, secret, options);
  await assert.rejects(store.search('Iris', ''));
  await assert.rejects(store.save('Iris', secret));
  assert.equal(events.length, 0);
  assert.equal(client.calls.length, 0);
  const invalid = new Fixture();
  invalid.listTools = async () => ({ tools: [] });
  await assert.rejects(createMekoStore(invalid, secret, options));
  assert.equal(events.length, 0);
});

test('connectMeko forwards traces through its injected HTTP transport without network access', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  const events: MekoTrace[] = [];
  const methods: string[] = [];
  const store = await connectMeko(secret, secret, {
    onTrace: event => { events.push(event); },
    fetch: async (_url, init) => {
      if (init?.method === 'GET') return new Response(null, { status: 405 });
      const message = JSON.parse(String(init?.body));
      methods.push(message.method);
      if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
      const response = message.method === 'initialize'
        ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
        : message.method === 'tools/list' ? { tools: catalog() }
        : { content: [{ type: 'text', text: JSON.stringify(result(message.params)) }] };
      return Response.json({ jsonrpc: '2.0', id: message.id, result: response });
    },
  });
  await store.search('Iris', secret);
  await store.save('Iris', secret);
  assert.deepEqual(events.map(event => event.operation), ['conversation_create', 'context_search', 'memory_add']);
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'tools/call', 'tools/call']);
  safeEvents(events);
  await store.close();
});
