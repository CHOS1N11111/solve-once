import assert from 'node:assert/strict';
import test from 'node:test';
import { createMekoStore, type ToolClient } from '../tools/meko.ts';

type Call = { name: string; arguments: Record<string, unknown> };
type Tool = { name: string; inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] } };
const ids = ['0123456789abcdef0123456789abcdef', '12345678-1234-4567-89ab-123456789abc'];
const nullableString = () => ({ anyOf: [{ type: 'string' }, { type: 'null' }], default: null });

function catalog(): Tool[] {
  const scope = () => ({ datapack_id: nullableString(), agent_id: nullableString() });
  return [
    { name: 'context_search', inputSchema: { type: 'object', properties: {
      ...scope(), query: { type: 'string' }, conversation_id: { type: 'string' }, limit: { type: 'integer' },
    }, required: ['query', 'conversation_id'] } },
    { name: 'memory_add', inputSchema: { type: 'object', properties: {
      ...scope(), text: { type: 'string' }, conversation_id: { type: 'string' },
    }, required: ['text', 'conversation_id'] } },
    { name: 'conversation_create', inputSchema: { type: 'object', properties: {
      ...scope(), title: { type: 'string' },
    } } },
  ];
}

class Fixture implements ToolClient {
  tools = catalog();
  calls: Call[] = [];
  listings = 0;
  closes = 0;
  create: (call: Call) => Promise<unknown> = async call => ({ structuredContent: {
    id: ids[call.arguments.agent_id === 'solve-once-iris' ? 0 : 1],
  } });
  async listTools() { this.listings++; return { tools: this.tools }; }
  async callTool(call: Call) {
    this.calls.push(call);
    if (call.name === 'conversation_create') return this.create(call);
    if (call.name === 'context_search') return { structuredContent: {
      memory: [], knowledge_base: [], conversation: [],
    } };
    assert.equal(call.name, 'memory_add');
    return { structuredContent: { results: [{ id: 'fixture-memory', memory: call.arguments.text, event: 'ADD' }] } };
  }
  async close() { this.closes++; }
}

test('required conversations are lazy, reused across operations and isolated by actor', async () => {
  const client = new Fixture();
  const store = await createMekoStore(client, 'fixture-pack');
  assert.equal(client.listings, 1);
  assert.equal(client.calls.length, 0);
  await store.search('Iris', 'PRIVATE_TICKET_SUBJECT PRIVATE_TICKET_MESSAGE');
  await store.save('Iris', 'PRIVATE_REVIEWED_FIX');
  await store.search('Theo', 'PRIVATE_OTHER_TICKET');
  await store.save('Theo', 'PRIVATE_OTHER_FIX');
  assert.deepEqual(client.calls.map(call => call.name), [
    'conversation_create', 'context_search', 'memory_add', 'conversation_create', 'context_search', 'memory_add',
  ]);
  for (const [index, actor] of ['iris', 'theo'].entries()) {
    const create = client.calls[index * 3];
    assert.equal(create.arguments.datapack_id, 'fixture-pack');
    assert.equal(create.arguments.agent_id, 'solve-once-' + actor);
    assert.ok(Object.keys(create.arguments).every(key => ['datapack_id', 'agent_id', 'title'].includes(key)));
    if (create.arguments.title !== undefined) {
      assert.equal(typeof create.arguments.title, 'string');
      assert.equal(String(create.arguments.title).includes('PRIVATE_'), false);
    }
    for (const call of client.calls.slice(index * 3 + 1, index * 3 + 3)) {
      assert.equal(call.arguments.datapack_id, 'fixture-pack');
      assert.equal(call.arguments.agent_id, 'solve-once-' + actor);
      assert.equal(call.arguments.conversation_id, ids[index]);
    }
  }
  await store.close();
  assert.equal(client.closes, 1);
});

test('a write can create the actor conversation before its first search', async () => {
  const client = new Fixture();
  const store = await createMekoStore(client, 'fixture-pack');
  await store.save('Theo', 'Reviewed fixture fix');
  await store.search('Theo', 'Fixture question');
  assert.deepEqual(client.calls.map(call => call.name), ['conversation_create', 'memory_add', 'context_search']);
  assert.equal(client.calls[1].arguments.conversation_id, ids[1]);
  assert.equal(client.calls[2].arguments.conversation_id, ids[1]);
  await store.close();
});

test('concurrent operations for one actor share the pending creation', async () => {
  const client = new Fixture();
  let release!: (value: unknown) => void;
  client.create = () => new Promise(resolve => { release = resolve; });
  const store = await createMekoStore(client, 'fixture-pack');
  const search = store.search('Iris', 'Fixture question');
  const save = store.save('Iris', 'Reviewed fixture fix');
  await Promise.resolve();
  assert.deepEqual(client.calls.map(call => call.name), ['conversation_create']);
  release({ structuredContent: { id: ids[0] } });
  await Promise.all([search, save]);
  assert.equal(client.calls.filter(call => call.name === 'conversation_create').length, 1);
  assert.equal(client.calls.filter(call => call.name === 'context_search').length, 1);
  assert.equal(client.calls.filter(call => call.name === 'memory_add').length, 1);
  assert.ok(client.calls.slice(1).every(call => call.arguments.conversation_id === ids[0]));
  await store.close();
});

test('a conversation assigned to one actor cannot be reused for another actor', async () => {
  const client = new Fixture();
  client.create = async call => ({ structuredContent: { id: call.arguments.agent_id === 'solve-once-iris'
    ? ids[0] : '01234567-89AB-CDEF-0123-456789ABCDEF' } });
  const store = await createMekoStore(client, 'fixture-pack');
  await store.search('Iris', 'Fixture question');
  await assert.rejects(store.save('Theo', 'Reviewed fix'), { message: 'Meko memory save failed.' });
  assert.deepEqual(client.calls.map(call => call.name), ['conversation_create', 'context_search', 'conversation_create']);
  assert.equal(client.closes, 1);
});

test('closing during conversation creation never starts the pending write', async () => {
  const client = new Fixture();
  let finish!: (value: unknown) => void;
  client.create = () => new Promise(resolve => { finish = resolve; });
  const store = await createMekoStore(client, 'fixture-pack');
  const save = store.save('Theo', 'Reviewed fix');
  await store.close();
  finish({ structuredContent: { id: ids[1] } });
  await assert.rejects(save, { message: 'Meko memory save failed.' });
  assert.deepEqual(client.calls.map(call => call.name), ['conversation_create']);
  assert.equal(client.closes, 1);
});

test('optional conversation inputs need no creation tool or conversation argument', async () => {
  const client = new Fixture();
  client.tools.pop();
  for (const tool of client.tools) tool.inputSchema.required = tool.inputSchema.required!.filter(key => key !== 'conversation_id');
  const store = await createMekoStore(client, 'fixture-pack');
  await store.search('Iris', 'Fixture question');
  await store.save('Iris', 'Reviewed fixture fix');
  assert.deepEqual(client.calls.map(call => call.name), ['context_search', 'memory_add']);
  assert.ok(client.calls.every(call => !Object.hasOwn(call.arguments, 'conversation_id')));
  await store.close();
});

test('only an operation requiring a conversation creates it', async () => {
  const client = new Fixture();
  client.tools[0].inputSchema.required = ['query'];
  const store = await createMekoStore(client, 'fixture-pack');
  await store.search('Iris', 'Fixture question');
  assert.deepEqual(client.calls.map(call => call.name), ['context_search']);
  await store.save('Iris', 'Reviewed fixture fix');
  assert.deepEqual(client.calls.map(call => call.name), ['context_search', 'conversation_create', 'memory_add']);
  assert.equal(client.calls[2].arguments.conversation_id, ids[0]);
  await store.close();
});

for (const operation of ['search', 'save'] as const) {
  for (const [name, response] of [
    ['missing ID', { structuredContent: {} }],
    ['empty ID', { structuredContent: { id: '' } }],
    ['non-string ID', { structuredContent: { id: 123 } }],
    ['malformed ID', { structuredContent: { id: 'PRIVATE_BAD_ID' } }],
    ['trailing ID data', { structuredContent: { id: ids[0] + ' PRIVATE_DATA' } }],
    ['wrong agent', { structuredContent: { id: ids[0], agent_id: 'solve-once-theo' } }],
    ['wrong datapack', { structuredContent: { id: ids[0], datapack_id: 'other-pack' } }],
    ['conflicting IDs', { structuredContent: { id: ids[0], conversation_id: ids[1] } }],
    ['tool error', { isError: true, structuredContent: { id: ids[0] } }],
    ['source error', { structuredContent: { id: ids[0], error: 'PRIVATE_PROVIDER_DETAIL' } }],
    ['transport error', undefined],
  ] as const) {
    test(`${operation} stops on a conversation ${name} without a business call or retry`, async () => {
      const client = new Fixture();
      client.create = async () => {
        if (response === undefined) throw new Error('PRIVATE_PROVIDER_DETAIL');
        return response;
      };
      const store = await createMekoStore(client, 'fixture-pack');
      await assert.rejects(store[operation]('Iris', 'PRIVATE_TICKET'), error => {
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes('PRIVATE_'), false);
        return true;
      });
      assert.deepEqual(client.calls.map(call => call.name), ['conversation_create']);
      assert.equal(client.closes, 1);
      await assert.rejects(store.search('Iris', 'No retry'));
      await assert.rejects(store.save('Theo', 'No retry'));
      await store.close();
      assert.equal(client.calls.length, 1);
      assert.equal(client.closes, 1);
    });
  }
}

for (const [name, change] of [
  ['missing creation tool', (tools: Tool[]) => { tools.pop(); }],
  ['duplicate creation tool', (tools: Tool[]) => { tools.push(structuredClone(tools[2])); }],
  ['invalid search conversation type', (tools: Tool[]) => { tools[0].inputSchema.properties.conversation_id = { type: 'integer' }; }],
  ['invalid write conversation type', (tools: Tool[]) => { tools[1].inputSchema.properties.conversation_id = { type: 'integer' }; }],
  ['invalid creation datapack type', (tools: Tool[]) => { tools[2].inputSchema.properties.datapack_id = { type: 'integer' }; }],
  ['invalid creation actor type', (tools: Tool[]) => { tools[2].inputSchema.properties.agent_id = { type: 'integer' }; }],
  ['unsupported creation required input', (tools: Tool[]) => { tools[2].inputSchema.required = ['PRIVATE_UNSUPPORTED_INPUT']; }],
  ['unsupported search required input', (tools: Tool[]) => { tools[0].inputSchema.required!.push('PRIVATE_UNSUPPORTED_INPUT'); }],
  ['unsupported write required input', (tools: Tool[]) => { tools[1].inputSchema.required!.push('PRIVATE_UNSUPPORTED_INPUT'); }],
] as const) {
  test(`discovery rejects ${name} before creating a conversation`, async () => {
    const client = new Fixture();
    change(client.tools);
    await assert.rejects(createMekoStore(client, 'fixture-pack'), { message: 'Meko tool discovery failed.' });
    assert.equal(client.calls.length, 0);
    assert.equal(client.closes, 1);
  });
}
