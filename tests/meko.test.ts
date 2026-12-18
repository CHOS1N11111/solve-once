import assert from 'node:assert/strict';
import test from 'node:test';
import { connectMeko, createMekoStore } from '../tools/meko.ts';
import type { ToolClient } from '../tools/meko.ts';

const tools = ['context_search', 'memory_add'].map((name) => ({
  name,
  inputSchema: {
    type: 'object',
    properties: {
      datapack_id: { type: 'string' }, agent_id: { type: 'string' },
      query: { type: 'string' }, limit: { type: 'integer' }, text: { type: 'string' },
    },
    required: name === 'context_search' ? ['datapack_id', 'query'] : ['datapack_id', 'text'],
  },
}));

function searchResult() {
  return {
    memory: { status: 'ok', results: ['Remembered fact'] },
    knowledge_base: { status: 'success', results: [{ text: 'Reference fact' }] },
    conversation: { status: 'ok', results: [{ content: 'Prior conversation' }] },
  };
}

class FakeClient implements ToolClient {
  listings = 0;
  closes = 0;
  calls: { name: string; arguments: Record<string, unknown> }[] = [];
  catalog: unknown = { tools };
  response: unknown = { structuredContent: searchResult() };
  failure: Error | undefined;
  async listTools() { this.listings++; return this.catalog; }
  async callTool(input: { name: string; arguments: Record<string, unknown> }) {
    this.calls.push(input);
    if (this.failure) throw this.failure;
    return this.response;
  }
  async close() { this.closes++; }
}

test('discovers tools once and scopes searches to datapack and actor', async () => {
  const client = new FakeClient();
  const store = await createMekoStore(client, 'pack-1');
  assert.deepEqual(await store.search('Iris', 'Question'), {
    memory: ['Remembered fact'], knowledge: ['Reference fact'], conversations: ['Prior conversation'],
  });
  await store.search('Theo', 'Other question');
  assert.equal(client.listings, 1);
  assert.deepEqual(client.calls, [
    { name: 'context_search', arguments: { datapack_id: 'pack-1', agent_id: 'solve-once-iris', query: 'Question', limit: 5 } },
    { name: 'context_search', arguments: { datapack_id: 'pack-1', agent_id: 'solve-once-theo', query: 'Other question', limit: 5 } },
  ]);
  await store.close();
  await store.close();
  assert.equal(client.closes, 1);
});

test('parses JSON text and permits successful empty sources', async () => {
  const client = new FakeClient();
  client.response = { content: [{ type: 'text', text: JSON.stringify({ status: 'success', data: {
    memory: { status: 'ok', results: [] }, knowledge_base: { status: 'ok', results: [] }, conversation: { status: 'ok', results: [] },
  } }) }] };
  const store = await createMekoStore(client, 'pack-1');
  assert.deepEqual(await store.search('Iris', 'Nothing'), { memory: [], knowledge: [], conversations: [] });
  await store.close();
});

test('saves explicit memory with fixed actor scope', async () => {
  const client = new FakeClient();
  client.response = { structuredContent: { status: 'success', data: { id: 'memory-1' } } };
  const store = await createMekoStore(client, 'pack-1');
  await store.save('Theo', 'Verified fact');
  assert.deepEqual(client.calls, [{ name: 'memory_add', arguments: { datapack_id: 'pack-1', agent_id: 'solve-once-theo', text: 'Verified fact' } }]);
  await store.close();
});

test('parses documented result buckets and memory ADD receipts', async () => {
  const client = new FakeClient();
  client.response = { structuredContent: { results: {
    memory: [{ id: 'm1', memory: 'Remembered fact', score: 0.9 }],
    knowledge_base: [{ chunk: 'Reference fact' }],
    conversation: { hits: [{ input: 'Question', output: 'Answer' }], thread: [] },
  }, token_savings: {} } };
  const store = await createMekoStore(client, 'pack-1');
  assert.deepEqual(await store.search('Iris', 'Question'), {
    memory: ['Remembered fact'], knowledge: ['Reference fact'], conversations: ['Input: Question\nOutput: Answer'],
  });
  client.response = { structuredContent: { results: [{ id: 'm2', memory: 'Verified fact', event: 'ADD', actor_id: 'solve-once-iris', role: 'agent' }] } };
  await store.save('Iris', 'Verified fact');
  await store.close();
});

test('documented empty arrays are successful but unavailable sources fail', async () => {
  const client = new FakeClient();
  const store = await createMekoStore(client, 'pack-1');
  client.response = { structuredContent: { results: { memory: [], knowledge_base: [], conversation: { hits: [], thread: [] } } } };
  assert.deepEqual(await store.search('Iris', 'Nothing'), { memory: [], knowledge: [], conversations: [] });
  client.response = { structuredContent: { results: { memory: [], knowledge_base: null, conversation: { hits: [], thread: [] } } } };
  await assert.rejects(store.search('Iris', 'Unavailable'), { message: 'Meko context search failed.' });
  assert.equal(client.closes, 1);
});

const invalidSearches: [string, unknown][] = [
  ['MCP error', { isError: true, structuredContent: searchResult() }],
  ['partial failure', { structuredContent: { ...searchResult(), memory: { status: 'error', results: [] } } }],
  ['source error detail', { structuredContent: { ...searchResult(), memory: { status: 'ok', results: [], error: 'secret external detail' } } }],
  ['failed source count', { structuredContent: { ...searchResult(), failed_sources: 1 } }],
  ['nested source failure', { structuredContent: { results: { memory: [], knowledge_base: [], conversation: { hits: [], thread: [], details: { error: 'secret external detail' } } } } }],
  ['missing source', { structuredContent: { memory: { status: 'ok', results: [] } } }],
  ['missing status', { structuredContent: { ...searchResult(), memory: { results: [] } } }],
  ['malformed hits', { structuredContent: { ...searchResult(), memory: { status: 'ok', results: [{}] } } }],
  ['empty hit', { structuredContent: { ...searchResult(), memory: { status: 'ok', results: [''] } } }],
  ['malformed JSON', { content: [{ type: 'text', text: 'not JSON secret external detail' }] }],
  ['plain success', { content: [{ type: 'text', text: 'Success' }] }],
  ['multiple text blocks', { content: [{ type: 'text', text: '{}' }, { type: 'text', text: '{}' }] }],
  ['unknown status', { structuredContent: { ...searchResult(), status: 'partial_success' } }],
  ['null structured result', { structuredContent: null }],
  ['HTTP exception detail', { structuredContent: { ...searchResult(), detail: 'The source is unavailable.' } }],
  ['structured exception detail', { structuredContent: { ...searchResult(), status: 'success', detail: { message: 'The source is unavailable.' } } }],
  ['validation exception detail', { structuredContent: { ...searchResult(), detail: [{ loc: ['query'], msg: 'Invalid value', type: 'value_error' }] } }],
  ...['failed', 'unavailable', 'disabled', 'timeout'].map(status => [
    `explicit source status ${status}`, { structuredContent: { ...searchResult(), memory: { status, results: [] } } },
  ] as [string, unknown]),
];

for (const [label, response] of invalidSearches) {
  test(`fails closed for ${label}`, async () => {
    const client = new FakeClient();
    client.response = response;
    const store = await createMekoStore(client, 'pack-1');
    await assert.rejects(store.search('Iris', 'Question'), { message: 'Meko context search failed.' });
    assert.equal(client.closes, 1);
    await assert.rejects(store.search('Theo', 'Again'), { message: 'Meko context search failed.' });
    assert.equal(client.calls.length, 1);
  });
}

for (const response of [{}, { status: 'failed' }, { success: false }, { status: 'success', error: 'secret' }, { status: 'success', data: { failed: true } }, { results: [] }, { results: [{ id: 'm1', memory: 'Fact', event: 'NONE' }] },
  { status: 'success' }, { success: true, data: {} }, { status: 'ok', data: { id: '' } },
  { status: 'success', data: { id: 'm1' }, results: {} }, { status: 'success', detail: { message: 'Write failed.' } },
]) {
  test(`rejects unconfirmed memory save ${JSON.stringify(response)}`, async () => {
    const client = new FakeClient();
    client.response = { structuredContent: response };
    const store = await createMekoStore(client, 'pack-1');
    await assert.rejects(store.save('Iris', 'Fact'), { message: 'Meko memory save failed.' });
    assert.equal(client.closes, 1);
  });
}

test('successful content can discuss errors and use ordinary error-related metadata', async () => {
  const client = new FakeClient();
  client.response = { structuredContent: { status: 'success', detail: 'Troubleshooting an error', results: {
    memory: [{ memory: 'An error message may require restarting.', metadata: { error_handling: 'Guide', failure_examples: 2 } }],
    knowledge_base: [{ chunk: 'Read the error log.' }],
    conversation: { hits: [{ input: 'Why did it fail?', output: 'Resolve the error.' }], thread: [] },
  } } };
  const store = await createMekoStore(client, 'pack-1');
  assert.deepEqual(await store.search('Iris', 'Error message'), {
    memory: ['An error message may require restarting.'], knowledge: ['Read the error log.'],
    conversations: ['Input: Why did it fail?\nOutput: Resolve the error.'],
  });
  client.response = { structuredContent: { ...searchResult(), detail: { description: 'How to resolve an error', error_handling: 'Guide' } } };
  assert.equal((await store.search('Iris', 'Troubleshooting')).memory[0], 'Remembered fact');
  await store.close();
});

test('sanitizes tool errors and closes without retry', async () => {
  const client = new FakeClient();
  client.failure = new Error('Secret API key and external content');
  const store = await createMekoStore(client, 'pack-1');
  await assert.rejects(store.search('Iris', 'Question'), { message: 'Meko context search failed.' });
  assert.equal(client.calls.length, 1);
  assert.equal(client.closes, 1);
});

test('requires known tools and supported required inputs', async () => {
  const incompatibleCatalogs = [
    { tools: [] },
    { tools, nextCursor: 'more' },
    { tools: [...tools, tools[0]] },
    { tools: tools.map((tool) => ({ ...tool, inputSchema: { ...tool.inputSchema, required: ['unavailable_input'] } })) },
    { tools: tools.map((tool) => ({ ...tool, inputSchema: { ...tool.inputSchema, properties: {} } })) },
  ];
  for (const catalog of incompatibleCatalogs) {
    const client = new FakeClient();
    client.catalog = catalog;
    await assert.rejects(createMekoStore(client, 'pack-1'), { message: 'Meko tool discovery failed.' });
    assert.equal(client.closes, 1);
    assert.equal(client.calls.length, 0);
  }
});

test('invalid actors and empty inputs never reach tools', async () => {
  for (const action of ['actor', 'query', 'text']) {
    const client = new FakeClient();
    const store = await createMekoStore(client, 'pack-1');
    if (action === 'actor') {
      // @ts-expect-error Exercise the runtime actor boundary.
      await assert.rejects(store.search('Unknown', 'Question'));
    } else if (action === 'query') await assert.rejects(store.search('Iris', '  '));
    else await assert.rejects(store.save('Iris', '  '));
    assert.equal(client.calls.length, 0);
    assert.equal(client.closes, 1);
  }
});

test('empty connection settings fail before constructing a transport', async () => {
  await assert.rejects(connectMeko('', 'pack-1'), { message: 'Meko credentials and datapack are required.' });
  await assert.rejects(connectMeko('not-a-real-key', ''), { message: 'Meko credentials and datapack are required.' });
});
