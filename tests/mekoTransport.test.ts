import assert from 'node:assert/strict';
import test from 'node:test';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import { connectMeko } from '../tools/meko.ts';
import { createModelClient } from '../tools/model.ts';
import { approvedVersion, createAssistant, draftAction, receipt } from '../src/assist.ts';
import { articles, tickets } from '../src/data.ts';
import { initialWorkspace, investigate, resolveTicket } from '../src/workspace.ts';

const catalog = ['context_search', 'memory_add'].map(name => ({
  name, inputSchema: { type: 'object', properties: {
    datapack_id: { type: 'string' }, agent_id: { type: 'string' },
    query: { type: 'string' }, limit: { type: 'integer' }, text: { type: 'string' },
  } },
}));

type Message = { id?: string | number; method: string; params?: Record<string, unknown> };
type Request = { url: string; init: RequestInit; message?: Message };

function server(override?: (request: Request) => Response | undefined) {
  const requests: Request[] = [];
  const fetch: FetchLike = async (url, init = {}) => {
    const message = typeof init.body === 'string' ? JSON.parse(init.body) as Message : undefined;
    const request = { url: String(url), init, message };
    requests.push(request);
    const custom = override?.(request);
    if (custom) return custom;
    if (init.method === 'GET') return new Response(null, { status: 405 });
    assert.ok(message, 'All non-GET requests must carry an MCP message.');
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result: unknown;
    if (message.method === 'initialize') result = {
      protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: 'offline-fixture', version: '1.0' },
    };
    else if (message.method === 'tools/list') result = { tools: catalog };
    else if (message.method === 'tools/call' && message.params?.name === 'context_search') result = {
      content: [{ type: 'text', text: JSON.stringify({ results: {
        memory: [{ id: 'm1', memory: 'Approved fixture fix' }], knowledge_base: [{ chunk: 'Fixture guide' }],
        conversation: { hits: [{ input: 'Fixture question', output: 'Fixture answer' }], thread: [] },
      } }) }],
    };
    else if (message.method === 'tools/call' && message.params?.name === 'memory_add') result = {
      content: [{ type: 'text', text: JSON.stringify({ results: [{ id: 'm2', memory: 'Approved fixture fix', event: 'ADD' }] }) }],
    };
    else assert.fail(`Unexpected offline MCP method ${message.method}`);
    return Response.json({ jsonrpc: '2.0', id: message.id, result }, { headers: { 'mcp-session-id': 'offline-session' } });
  };
  return { fetch, requests };
}

test('real SDK initializes, discovers, searches and writes through injected HTTP only', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  const fixture = server();
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch });
  assert.deepEqual(await store.search('Iris', 'Fixture question'), {
    memory: ['Approved fixture fix'], knowledge: ['Fixture guide'], conversations: ['Input: Fixture question\nOutput: Fixture answer'],
  });
  await store.save('Theo', 'Approved fixture fix');
  const messages = fixture.requests.flatMap(request => request.message ? [request.message] : []);
  assert.deepEqual(messages.map(message => message.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'tools/call']);
  assert.deepEqual(messages[3].params, { name: 'context_search', arguments: {
    datapack_id: 'offline-pack', agent_id: 'solve-once-iris', query: 'Fixture question', limit: 5,
  } });
  assert.deepEqual(messages[4].params, { name: 'memory_add', arguments: {
    datapack_id: 'offline-pack', agent_id: 'solve-once-theo', text: 'Approved fixture fix',
  } });
  for (const request of fixture.requests) {
    assert.equal(request.url, 'https://mcp.mekodata.ai/mcp');
    const headers = new Headers(request.init.headers);
    assert.equal(headers.get('Authorization'), 'Bearer offline-fixture-key');
    assert.equal(headers.get('User-Agent'), 'solve-once/0.1');
    assert.equal(request.init.redirect, 'error');
    assert.ok(request.init.signal);
    if (request.message?.method !== 'initialize') assert.equal(headers.get('mcp-session-id'), 'offline-session');
  }
  const count = fixture.requests.length;
  await store.close();
  await store.close();
  assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
  await assert.rejects(store.search('Iris', 'After close'), { message: 'Meko context search failed.' });
  await assert.rejects(store.save('Theo', 'After close'), { message: 'Meko memory save failed.' });
  assert.equal(fixture.requests.length, count);
});

for (const phase of ['initialize', 'tools/list', 'context_search', 'memory_add']) {
  for (const status of [307, 401, 503]) {
    test(`HTTP ${status} stops ${phase} without redirects or retries`, async t => {
      t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
      const fixture = server(({ message }) => {
        if (message?.method === phase || message?.params?.name === phase) return new Response('External error details.', {
          status, headers: status === 307 ? { location: 'https://redirect.invalid/mcp' } : {},
        });
        return undefined;
      });
      if (phase === 'initialize' || phase === 'tools/list') {
        await assert.rejects(connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch }), { message: 'Meko connection failed.' });
      } else {
        const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch });
        if (phase === 'context_search') await assert.rejects(store.search('Iris', 'Question'), { message: 'Meko context search failed.' });
        else await assert.rejects(store.save('Theo', 'Approved fixture fix'), { message: 'Meko memory save failed.' });
        const count = fixture.requests.length;
        await assert.rejects(store.search('Iris', 'Again'));
        await assert.rejects(store.save('Theo', 'Again'));
        await store.close();
        assert.equal(fixture.requests.length, count);
      }
      assert.equal(fixture.requests.filter(({ message }) => message?.method === phase || message?.params?.name === phase).length, 1);
      assert.ok(fixture.requests.every(request => request.url === 'https://mcp.mekodata.ai/mcp' && request.init.redirect === 'error'));
      assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
    });
  }
}

test('injected fetch exceptions are sanitized and stop the initialized session', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  const fixture = server(({ message }) => {
    if (message?.params?.name === 'context_search') throw new Error('Private transport details.');
    return undefined;
  });
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch });
  await assert.rejects(store.search('Iris', 'Question'), { message: 'Meko context search failed.' });
  assert.equal(fixture.requests.filter(request => request.message?.params?.name === 'context_search').length, 1);
  assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
});

test('explicit close aborts an active receiving stream without reconnecting', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  let aborted = 0;
  const fixture = server(({ init }) => {
    if (init.method !== 'GET') return undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        init.signal!.addEventListener('abort', () => { aborted++; controller.close(); }, { once: true });
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
  });
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch });
  await store.search('Iris', 'Question');
  await store.close();
  await store.close();
  assert.equal(aborted, 1);
  assert.equal(fixture.requests.filter(request => request.init.method === 'GET').length, 1);
  assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
});

test('a failed receiving stream stops initialization without retrying GET', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  const fixture = server(({ init }) => init.method === 'GET' ? new Response('Unavailable', { status: 503 }) : undefined);
  await assert.rejects(connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch }), { message: 'Meko connection failed.' });
  assert.equal(fixture.requests.filter(request => request.init.method === 'GET').length, 1);
  assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
});

test('receiving SSE stays open past the connection deadline during human review', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Route native timeout signals through the mock clock so this also catches
  // regressions that reintroduce AbortSignal.timeout on the receiving body.
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), milliseconds);
    return controller.signal;
  });
  let receiving: AbortSignal | undefined;
  let closed = 0;
  const fixture = server(({ init }) => {
    if (init.method !== 'GET') return undefined;
    receiving = init.signal!;
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        receiving!.addEventListener('abort', () => { closed++; controller.close(); }, { once: true });
      },
    }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
  });
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch });
  await store.search('Iris', 'Question');
  t.mock.timers.tick(30_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(receiving?.aborted, false);
  assert.equal(closed, 0);
  await store.save('Theo', 'Approved fixture fix');
  assert.equal(fixture.requests.filter(request => request.message?.params?.name === 'memory_add').length, 1);
  await store.close();
  assert.equal(receiving?.aborted, true);
  assert.equal(closed, 1);
  assert.equal(fixture.requests.filter(request => request.init.method === 'GET').length, 1);
});

test('GET requests still time out before receiving stream headers without retrying', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = server();
  let attempts = 0;
  let receiving: AbortSignal | undefined;
  const transport: FetchLike = async (url, init) => {
    if (init?.method !== 'GET') return fixture.fetch(url, init);
    attempts++;
    receiving = init.signal!;
    return new Promise<Response>((_resolve, reject) => {
      receiving!.addEventListener('abort', () => reject(new Error('Connection timeout.')), { once: true });
    });
  };
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: transport });
  t.mock.timers.tick(14_999);
  assert.equal(receiving?.aborted, false);
  t.mock.timers.tick(1);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(receiving?.aborted, true);
  await assert.rejects(store.save('Theo', 'Approved fixture fix'), { message: 'Meko memory save failed.' });
  assert.equal(attempts, 1);
  await store.close();
});

test('POST requests retain the full operation deadline and stop without retrying', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), milliseconds);
    return controller.signal;
  });
  const fixture = server();
  let attempts = 0;
  let writing: AbortSignal | undefined;
  const transport: FetchLike = async (url, init) => {
    const message = typeof init?.body === 'string' ? JSON.parse(init.body) as Message : undefined;
    if (message?.params?.name !== 'memory_add') return fixture.fetch(url, init);
    attempts++;
    writing = init!.signal!;
    return new Promise<Response>((_resolve, reject) => {
      writing!.addEventListener('abort', () => reject(new Error('Operation timeout.')), { once: true });
    });
  };
  const store = await connectMeko('offline-fixture-key', 'offline-pack', { fetch: transport });
  const result = assert.rejects(store.save('Theo', 'Approved fixture fix'), { message: 'Meko memory save failed.' });
  await new Promise<void>(resolve => setImmediate(resolve));
  t.mock.timers.tick(14_999);
  assert.equal(writing?.aborted, false);
  t.mock.timers.tick(1);
  await result;
  assert.equal(writing?.aborted, true);
  await assert.rejects(store.save('Theo', 'No retry'), { message: 'Meko memory save failed.' });
  assert.equal(attempts, 1);
  await store.close();
});

for (const style of ['chat', 'responses']) {
  test(`${style} model and real MCP adapters publish only the reviewed correction and reuse its exact receipt`, async t => {
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.'); });
    const saved: string[] = [];
    const cloud = style === 'responses';
    const scope = {
      datapack_id: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null },
      agent_id: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null },
    };
    const conversationIds = { 'solve-once-theo': '0123456789abcdef0123456789abcdef', 'solve-once-iris': 'abcdef0123456789abcdef0123456789' };
    const fixture = server(({ message }) => {
      if (cloud && message?.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: message.id, result: { tools: [
        ...['context_search', 'memory_add'].map(name => ({ name, inputSchema: {
          type: 'object', properties: { ...scope, conversation_id: { type: 'string' },
            ...(name === 'context_search' ? { query: { type: 'string' }, limit: { type: 'integer' } } : { text: { type: 'string' } }),
          }, required: [name === 'context_search' ? 'query' : 'text', 'conversation_id'],
        } })),
        { name: 'conversation_create', inputSchema: { type: 'object', properties: { ...scope, title: { type: 'string' } } } },
      ] } });
      if (message?.method !== 'tools/call') return undefined;
      const args = message.params!.arguments as Record<string, unknown>;
      let result: unknown;
      if (message.params!.name === 'conversation_create') {
        assert.ok(cloud);
        const agent = args.agent_id as keyof typeof conversationIds;
        assert.deepEqual(args, { datapack_id: 'offline-pack', agent_id: agent });
        assert.ok(Object.hasOwn(conversationIds, agent));
        result = { id: conversationIds[agent], agent_id: agent, metadata: {}, title: null };
      } else if (message.params!.name === 'context_search') result = { results: {
        memory: saved.map(memory => ({ id: 'reviewed-memory', memory,
          ...(cloud && { metadata: { source: 'synthetic-fixture' }, score: 0.99 }),
        })), knowledge_base: [], conversation: { hits: [], thread: [] },
      }, ...(cloud && { match_quality: 'exact', agent_hint: 'fixture-agent', token_savings: { saved: 12 } }) };
      else {
        assert.equal(message.params!.name, 'memory_add');
        assert.equal(typeof args.text, 'string');
        saved.push(args.text as string);
        result = { results: [{ id: 'reviewed-memory', memory: args.text, event: 'ADD',
          ...(cloud && { actor_id: null, role: 'agent' }),
        }] };
      }
      return Response.json({ jsonrpc: '2.0', id: message.id, result: {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      } });
    });
    const generated = 'Reconnect the Slack channel and send a test notification.';
    const correction = 'Invite the Orbit app to the private Slack channel. Reconnect it in Settings, then confirm a test notification arrives.';
    let modelCalls = 0;
    const model = createModelClient({
      LLM_API_KEY: 'offline-model-key', LLM_MODEL: 'offline-model', LLM_BASE_URL: 'https://model.invalid/v1', LLM_API_STYLE: style,
    }, async (url, init) => {
      modelCalls++;
      assert.equal(String(url), `https://model.invalid/v1/${style === 'chat' ? 'chat/completions' : 'responses'}`);
      assert.equal(new Headers(init!.headers).get('Authorization'), 'Bearer offline-model-key');
      assert.equal(init!.redirect, 'error');
      const request = JSON.parse(init!.body as string);
      const input = JSON.parse(style === 'chat' ? request.messages[1].content : request.input[0].content);
      assert.equal(input.approvedSteps, articles[1].fix);
      return Response.json(style === 'chat' ? {
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: generated } }],
        usage: { prompt_tokens: 121, completion_tokens: 37, total_tokens: 158 },
      } : {
        status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: generated }] }],
        usage: { input_tokens: 121, output_tokens: 37, total_tokens: 158 },
      });
    });
    const now = Date.UTC(2030, 0, 1);
    const first = tickets.find(ticket => ticket.id === '1047')!;
    const repeat = tickets.find(ticket => ticket.id === '1035')!;
    const assistant = createAssistant({
      connect: () => connectMeko('offline-fixture-key', 'offline-pack', { fetch: fixture.fetch }),
      model, meko: true, runId: 'offline-joint-run', now: () => now,
      limits: { searches: 2, writes: 1, generations: 1 },
    });
    try {
      let state = initialWorkspace(now);
      const draft = await assistant.run(draftAction(first));
      assert.equal(draft.error, undefined);
      assert.equal(draft.result?.action, 'draft');
      if (draft.result?.action !== 'draft') assert.fail('Expected a generated first draft.');
      assert.equal(draft.result.source, 'guide');
      assert.equal(draft.result.generated, true);
      assert.equal(draft.result.fix, generated);
      assert.deepEqual(draft.result.counts, { memory: 0, knowledge: 0, conversations: 0 });
      assert.deepEqual(draft.result.usage, { inputTokens: 121, outputTokens: 37, totalTokens: 158 });
      assert.deepEqual(saved, []);
      // The reviewer approves an edited answer before explicitly publishing it.
      state = resolveTicket(state, first, correction, true, { now });
      const memory = investigate(repeat, state.memories, now).memory!;
      const approved = approvedVersion(memory);
      assert.deepEqual(saved, []);
      assert.equal((await assistant.run({ action: 'publish', approved })).result?.action, 'publish');
      assert.deepEqual(saved, [receipt(approved, 'offline-joint-run')]);
      assert.equal(JSON.parse(saved[0]).fix, correction);
      assert.equal(JSON.parse(saved[0]).sourceId, '1047');
      const reused = await assistant.run(draftAction(repeat, memory));
      assert.equal(reused.error, undefined);
      if (reused.result?.action !== 'draft') assert.fail('Expected a verified repeat draft.');
      assert.equal(reused.result.source, 'verified');
      assert.equal(reused.result.sourceId, '1047');
      assert.equal(reused.result.fix, correction);
      assert.equal(reused.result.generated, false);
      assert.equal(reused.result.usage, undefined);
      assert.equal(modelCalls, 1);
      assert.deepEqual(assistant.status().used, { searches: 2, writes: 1, generations: 1 });
      const calls = fixture.requests.filter(request => request.message?.method === 'tools/call').map(request => request.message!.params!);
      assert.deepEqual(calls.map(call => call.name), cloud
        ? ['conversation_create', 'context_search', 'memory_add', 'conversation_create', 'context_search']
        : ['context_search', 'memory_add', 'context_search']);
      const operations = calls.filter(call => call.name !== 'conversation_create');
      assert.equal((operations[0].arguments as Record<string, unknown>).agent_id, 'solve-once-theo');
      assert.equal((operations[2].arguments as Record<string, unknown>).agent_id, 'solve-once-iris');
      if (cloud) {
        for (const [index, call] of operations.entries()) {
          const args = call.arguments as Record<string, unknown>;
          const agent = index < 2 ? 'solve-once-theo' : 'solve-once-iris';
          assert.equal(args.conversation_id, conversationIds[agent]);
          assert.deepEqual(Object.keys(args).sort(), ['datapack_id', 'agent_id', 'conversation_id',
            ...(call.name === 'context_search' ? ['query', 'limit'] : ['text']),
          ].sort());
        }
        assert.equal(JSON.stringify(calls).includes(generated), false);
      }
    } finally { await assistant.close(); }
    assert.ok(fixture.requests.every(request => request.init.signal?.aborted));
  });
}
