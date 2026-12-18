import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export type Actor = 'Iris' | 'Theo';
export interface ContextStore {
  search(agent: Actor, query: string): Promise<{ memory: string[]; knowledge: string[]; conversations: string[] }>;
  save(agent: Actor, text: string): Promise<void>;
  close(): Promise<void>;
}

export interface ToolClient {
  listTools(): Promise<unknown>;
  callTool(input: { name: string; arguments: Record<string, unknown> }): Promise<unknown>;
  close(): Promise<void>;
}

type ObjectValue = Record<string, unknown>;
const timeout = 15_000;
const requestOptions = { timeout, maxTotalTimeout: timeout, resetTimeoutOnProgress: false };

function object(value: unknown): ObjectValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response.');
  return value as ObjectValue;
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function agentId(actor: Actor): string {
  if (actor === 'Iris') return 'solve-once-iris';
  if (actor === 'Theo') return 'solve-once-theo';
  throw new Error('Invalid Meko actor.');
}

function payload(response: unknown): ObjectValue {
  const result = object(response);
  if (result.isError !== undefined && result.isError !== false) throw new Error('Tool failed.');
  if (result.structuredContent !== undefined) return object(result.structuredContent);
  if (!Array.isArray(result.content) || result.content.length !== 1) throw new Error('Invalid tool content.');
  const content = object(result.content[0]);
  if (content.type !== 'text' || !nonempty(content.text)) throw new Error('Invalid tool content.');
  return object(JSON.parse(content.text));
}

function validateTools(response: unknown): void {
  const result = object(response);
  if (!Array.isArray(result.tools) || result.nextCursor !== undefined) throw new Error('Incomplete tool list.');
  for (const [name, supplied] of [
    ['context_search', ['datapack_id', 'agent_id', 'query', 'limit']],
    ['memory_add', ['datapack_id', 'agent_id', 'text']],
  ] as const) {
    const matches = result.tools.filter((entry) => object(entry).name === name);
    if (matches.length !== 1) throw new Error('Required tool unavailable.');
    const schema = object(object(matches[0]).inputSchema);
    const properties = object(schema.properties);
    if (schema.type !== 'object') throw new Error('Unsupported tool schema.');
    for (const key of supplied) {
      const property = object(properties[key]);
      if (property.type !== (key === 'limit' ? 'integer' : 'string') && !(key === 'limit' && property.type === 'number')) {
        throw new Error('Unsupported tool input.');
      }
    }
    if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some((key) => typeof key !== 'string' || !(supplied as readonly string[]).includes(key)))) {
      throw new Error('Unsupported required tool input.');
    }
  }
}

export async function createMekoStore(client: ToolClient, datapackId: string): Promise<ContextStore> {
  let closed = false;
  const close = async () => {
    if (!closed) {
      closed = true;
      await client.close();
    }
  };
  const fail = async (message: string): Promise<never> => {
    try { await close(); } catch { /* Preserve the sanitized operation error. */ }
    throw new Error(message);
  };
  try {
    if (!nonempty(datapackId)) throw new Error('Invalid datapack.');
    validateTools(await client.listTools());
  } catch {
    return fail('Meko tool discovery failed.');
  }
  return {
    async search(actor, query) {
      try {
        if (closed || !nonempty(query)) throw new Error('Invalid search.');
        const result = payload(await client.callTool({
          name: 'context_search',
          arguments: { datapack_id: datapackId, agent_id: agentId(actor), query, limit: 5 },
        }));
        return parseSearch(result);
      } catch {
        return fail('Meko context search failed.');
      }
    },
    async save(actor, text) {
      try {
        if (closed || !nonempty(text)) throw new Error('Invalid memory.');
        const result = payload(await client.callTool({
          name: 'memory_add',
          arguments: { datapack_id: datapackId, agent_id: agentId(actor), text },
        }));
        validateSave(result);
      } catch {
        return fail('Meko memory save failed.');
      }
    },
    async close() {
      try { await close(); } catch { throw new Error('Meko connection close failed.'); }
    },
  };
}

function assertNoFailure(result: ObjectValue): void {
  for (const [key, value] of Object.entries(result)) {
    if (/error|fail/i.test(key) && value !== undefined && value !== null && value !== false && value !== 0 && value !== '' && !(Array.isArray(value) && value.length === 0)) {
      throw new Error('Source failed.');
    }
  }
  if (result.status !== undefined && result.status !== 'ok' && result.status !== 'success') throw new Error('Unsuccessful status.');
  if (result.success !== undefined && result.success !== true) throw new Error('Unsuccessful status.');
  for (const value of Object.values(result)) {
    if (Array.isArray(value)) {
      for (const entry of value) if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) assertNoFailure(object(entry));
    } else if (value !== null && typeof value === 'object') assertNoFailure(object(value));
  }
}

function bucket(value: unknown): string[] {
  let rows: unknown;
  if (Array.isArray(value)) rows = value;
  else {
    const source = object(value);
    assertNoFailure(source);
    if (Array.isArray(source.hits)) rows = source.hits;
    else {
      if (source.status !== 'ok' && source.status !== 'success') throw new Error('Missing source status.');
      rows = source.results;
    }
  }
  if (!Array.isArray(rows)) throw new Error('Missing source results.');
  return rows.map((item: unknown) => {
    if (nonempty(item)) return item;
    const hit = object(item);
    assertNoFailure(hit);
    if (nonempty(hit.text)) return hit.text;
    if (nonempty(hit.content)) return hit.content;
    if (nonempty(hit.memory)) return hit.memory;
    if (nonempty(hit.chunk)) return hit.chunk;
    if (nonempty(hit.input) && nonempty(hit.output)) return `Input: ${hit.input}\nOutput: ${hit.output}`;
    throw new Error('Unsupported source result.');
  });
}

function parseSearch(result: ObjectValue): { memory: string[]; knowledge: string[]; conversations: string[] } {
  assertNoFailure(result);
  const sources = object(result.results ?? result.data ?? result);
  assertNoFailure(sources);
  return { memory: bucket(sources.memory), knowledge: bucket(sources.knowledge_base), conversations: bucket(sources.conversation) };
}

function validateSave(result: ObjectValue): void {
  assertNoFailure(result);
  if (Array.isArray(result.results)) {
    if (result.results.length === 0) throw new Error('Unconfirmed save.');
    for (const value of result.results) {
      const memory = object(value);
      assertNoFailure(memory);
      if (!nonempty(memory.id) || !nonempty(memory.memory) || memory.event !== 'ADD') throw new Error('Unconfirmed save.');
    }
    return;
  }
  if (result.status !== 'ok' && result.status !== 'success' && result.success !== true) throw new Error('Missing save status.');
  if (result.data !== undefined) assertNoFailure(object(result.data));
}

export async function connectMeko(apiKey: string, datapackId: string): Promise<ContextStore> {
  if (!nonempty(apiKey) || !nonempty(datapackId)) throw new Error('Meko credentials and datapack are required.');
  const client = new Client({ name: 'solve-once', version: '0.1.0' });
  try {
    const transport = new StreamableHTTPClientTransport(new URL('https://mcp.mekodata.ai/mcp'), {
      requestInit: { headers: { Authorization: `Bearer ${apiKey}`, 'User-Agent': 'solve-once/0.1' }, redirect: 'error' },
      reconnectionOptions: { maxRetries: 0, maxReconnectionDelay: 1_000, initialReconnectionDelay: 1_000, reconnectionDelayGrowFactor: 1 },
      fetch: (input, init) => fetch(input, {
        ...init,
        redirect: 'error',
        signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      }),
    });
    await client.connect(transport, requestOptions);
    return await createMekoStore({
      listTools: () => client.listTools({}, requestOptions),
      callTool: (input) => client.callTool(input, undefined, requestOptions),
      close: () => client.close(),
    }, datapackId);
  } catch {
    try { await client.close(); } catch { /* Preserve the sanitized connection error. */ }
    throw new Error('Meko connection failed.');
  }
}
