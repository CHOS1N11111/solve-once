import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';

export type Actor = 'Iris' | 'Theo';
export type MekoTrace = {
  operation: 'conversation_create' | 'context_search' | 'memory_add';
  actor: Actor;
  sequence: number;
  outcome: 'ok' | 'failed';
  elapsedMs: number;
  counts?: { memory: number; knowledge: number; conversations: number };
};
type TraceOptions = { onTrace?: (event: MekoTrace) => void };

// Project individual fields so provider data never reaches the terminal.
export function traceMeko(write: (line: string) => void = console.error, ticket?: () => string | undefined) {
  return ({ sequence, actor, operation, outcome, elapsedMs, counts }: MekoTrace) => {
    if (!Number.isSafeInteger(sequence) || sequence < 1 || !Number.isFinite(elapsedMs) || elapsedMs < 0 ||
        (actor !== 'Iris' && actor !== 'Theo') || (outcome !== 'ok' && outcome !== 'failed') ||
        !['conversation_create', 'context_search', 'memory_add'].includes(operation)) return;
    const id = ticket?.();
    const fields = ['Meko ' + sequence, ...(id && /^\d{4}$/.test(id) ? ['#' + id] : []),
      actor, operation, outcome, Math.round(elapsedMs) + ' ms'];
    if (operation === 'context_search' && outcome === 'ok' && counts &&
        [counts.memory, counts.knowledge, counts.conversations].every(n => Number.isSafeInteger(n) && n >= 0)) {
      fields.push(counts.memory + ' memory', counts.knowledge + ' knowledge', counts.conversations + ' conversations');
    }
    return write(fields.join(' · '));
  };
}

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

type Operation = 'context_search' | 'memory_add';

function acceptsInput(key: string, raw: unknown): boolean {
  const property = object(raw);
  if (key === 'limit') return property.type === 'integer' || property.type === 'number';
  if (property.type !== undefined) return property.type === 'string';
  // Cloud declares optional scope IDs as a union of string and null.
  if (!Array.isArray(property.anyOf)) return false;
  const types = property.anyOf.map(option => object(option).type);
  return types.includes('string') && types.every(type => type === 'string' || type === 'null');
}

function validateTools(response: unknown): Set<Operation> {
  const result = object(response);
  if (!Array.isArray(result.tools) || result.nextCursor !== undefined) throw new Error('Incomplete tool list.');
  const tools = result.tools;
  const traced = new Set<Operation>();
  function check(name: Operation | 'conversation_create', extra: string[]) {
    const matches = tools.filter((entry) => object(entry).name === name);
    if (matches.length !== 1) throw new Error('Required tool unavailable.');
    const schema = object(object(matches[0]).inputSchema);
    const properties = object(schema.properties);
    if (schema.type !== 'object') throw new Error('Unsupported tool schema.');
    const supplied = ['datapack_id', 'agent_id', ...extra];
    const required = schema.required === undefined ? [] : schema.required;
    if (!Array.isArray(required)) throw new Error('Unsupported required inputs.');
    if (name !== 'conversation_create' && required.includes('conversation_id')) {
      traced.add(name);
      supplied.push('conversation_id');
    }
    for (const key of supplied) {
      if (!acceptsInput(key, properties[key])) throw new Error('Unsupported tool input.');
    }
    if (required.some(key => typeof key !== 'string' || !supplied.includes(key))) {
      throw new Error('Unsupported required tool input.');
    }
  }
  check('context_search', ['query', 'limit']);
  check('memory_add', ['text']);
  if (traced.size) check('conversation_create', []);
  return traced;
}

type Scope = { datapack_id: string; agent_id: string };

function conversationId(result: ObjectValue, scope: Scope, assigned: Set<string>): string {
  assertNoFailure(result);
  const record = result.data === undefined ? result : object(result.data);
  const id = record.id ?? record.conversation_id;
  if (!nonempty(id) || !/^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(id) ||
      (record.conversation_id != null && record.conversation_id !== id) ||
      (record.agent_id != null && record.agent_id !== scope.agent_id) ||
      (record.datapack_id != null && record.datapack_id !== scope.datapack_id)) {
    throw new Error('Invalid conversation.');
  }
  const key = id.replaceAll('-', '').toLowerCase();
  if (assigned.has(key)) throw new Error('Conversation already assigned.');
  assigned.add(key);
  return id;
}

export async function createMekoStore(client: ToolClient, datapackId: string, options: TraceOptions = {}): Promise<ContextStore> {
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
  let traced: Set<Operation>;
  try {
    if (!nonempty(datapackId)) throw new Error('Invalid datapack.');
    traced = validateTools(await client.listTools());
  } catch {
    return fail('Meko tool discovery failed.');
  }
  // Share the in-flight creation, never the conversation between agents.
  const conversations = new Map<Actor, Promise<string>>();
  const assigned = new Set<string>();
  let sequence = 0;
  function emit(event: MekoTrace) {
    // Observers never control requests, expose their errors or create unhandled rejections.
    try { void Promise.resolve(options.onTrace?.(event)).catch(() => {}); } catch { /* Ignore observer errors. */ }
  }
  async function invoke<T>(actor: Actor, operation: MekoTrace['operation'], args: ObjectValue,
    parse: (result: ObjectValue) => T, counts?: (result: T) => MekoTrace['counts']): Promise<T> {
    const current = ++sequence;
    const started = performance.now();
    try {
      const result = parse(payload(await client.callTool({ name: operation, arguments: args })));
      const observed = counts?.(result);
      emit({ operation, actor, sequence: current, outcome: 'ok', elapsedMs: performance.now() - started,
        ...(observed && { counts: observed }) });
      return result;
    } catch (error) {
      emit({ operation, actor, sequence: current, outcome: 'failed', elapsedMs: performance.now() - started });
      throw error;
    }
  }
  async function call<T>(actor: Actor, name: Operation, args: ObjectValue,
    parse: (result: ObjectValue) => T, counts?: (result: T) => MekoTrace['counts']) {
    const scope = { datapack_id: datapackId, agent_id: agentId(actor) };
    if (traced.has(name)) {
      let pending = conversations.get(actor);
      if (!pending) {
        pending = invoke(actor, 'conversation_create', scope, result => conversationId(result, scope, assigned));
        conversations.set(actor, pending);
      }
      args.conversation_id = await pending;
      if (closed) throw new Error('Closed during conversation setup.');
    }
    return invoke(actor, name, { ...scope, ...args }, parse, counts);
  }
  return {
    async search(actor, query) {
      try {
        if (closed || !nonempty(query)) throw new Error('Invalid search.');
        return await call(actor, 'context_search', { query, limit: 5 }, parseSearch, result => ({
          memory: result.memory.length, knowledge: result.knowledge.length, conversations: result.conversations.length,
        }));
      } catch {
        return fail('Meko context search failed.');
      }
    },
    async save(actor, text) {
      try {
        if (closed || !nonempty(text)) throw new Error('Invalid memory.');
        await call(actor, 'memory_add', { text }, result => validateSave(result, text));
      } catch {
        return fail('Meko memory save failed.');
      }
    },
    async close() {
      try { await close(); } catch { throw new Error('Meko connection close failed.'); }
    },
  };
}

function populated(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== 0 && value !== '' &&
    !(Array.isArray(value) && value.length === 0);
}

function exceptionDetail(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(exceptionDetail);
  if (!value || typeof value !== 'object') return false;
  const detail = value as ObjectValue;
  return ['error', 'errors', 'msg', 'message'].some(key => populated(detail[key])) ||
    (typeof detail.type === 'string' && /error|exception/i.test(detail.type)) ||
    (typeof detail.code === 'number' && detail.code >= 400);
}

function assertNoFailure(result: ObjectValue): void {
  const failures = new Set(['error', 'errors', 'failed', 'failure', 'failures', 'failed_sources', 'error_detail', 'error_details']);
  for (const [key, value] of Object.entries(result)) {
    if (failures.has(key.toLowerCase()) && populated(value)) {
      throw new Error('Source failed.');
    }
  }
  // HTTP-style exception details are not successful source records. Plain text in
  // a successful hit may still discuss errors, failures or troubleshooting.
  if (populated(result.detail)) {
    if (exceptionDetail(result.detail) || (typeof result.detail === 'string' &&
        result.status !== 'ok' && result.status !== 'success' && result.success !== true)) {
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

function bucket(value: unknown, memory = false): string[] {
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
    if (nonempty(hit.input) && nonempty(hit.output)) return memory ? hit.output : `Input: ${hit.input}\nOutput: ${hit.output}`;
    throw new Error('Unsupported source result.');
  });
}

function parseSearch(result: ObjectValue): { memory: string[]; knowledge: string[]; conversations: string[] } {
  assertNoFailure(result);
  const sources = object(result.results ?? result.data ?? result);
  assertNoFailure(sources);
  return { memory: bucket(sources.memory, true), knowledge: bucket(sources.knowledge_base), conversations: bucket(sources.conversation) };
}

function validateSave(result: ObjectValue, text: string): void {
  assertNoFailure(result);
  if (result.results !== undefined && !Array.isArray(result.results)) throw new Error('Unconfirmed save.');
  if (Array.isArray(result.results)) {
    // One reviewed publication must be retrievable as one exact record.
    if (result.results.length !== 1) throw new Error('Unconfirmed save.');
    const memory = object(result.results[0]);
    if (!nonempty(memory.id) || memory.memory !== text || memory.event !== 'ADD') throw new Error('Unconfirmed save.');
    return;
  }
  if (result.status !== 'ok' && result.status !== 'success' && result.success !== true) throw new Error('Missing save status.');
  const receipt = result.data !== undefined ? object(result.data) : result;
  assertNoFailure(receipt);
  if (!nonempty(receipt.id) || (receipt.memory !== undefined && receipt.memory !== text)) throw new Error('Unconfirmed save.');
}

export async function connectMeko(apiKey: string, datapackId: string, options: { fetch?: FetchLike } & TraceOptions = {}): Promise<ContextStore> {
  if (!nonempty(apiKey) || !nonempty(datapackId)) throw new Error('Meko credentials and datapack are required.');
  const client = new Client({ name: 'solve-once', version: '0.1.0' });
  // Background SSE failures must also stop the session rather than leave a
  // seemingly usable client after its receiving transport has failed.
  client.onerror = () => { void client.close().catch(() => {}); };
  try {
    const transport = new StreamableHTTPClientTransport(new URL('https://mcp.mekodata.ai/mcp'), {
      requestInit: { headers: { Authorization: `Bearer ${apiKey}`, 'User-Agent': 'solve-once/0.1' }, redirect: 'error' },
      reconnectionOptions: { maxRetries: 0, maxReconnectionDelay: 1_000, initialReconnectionDelay: 1_000, reconnectionDelayGrowFactor: 1 },
      fetch: async (input, init) => {
        const receiving = init?.method === 'GET';
        const connection = receiving ? new AbortController() : undefined;
        const deadline = connection?.signal ?? AbortSignal.timeout(timeout);
        let timer = connection ? setTimeout(() => connection.abort(), timeout) : undefined;
        const clearConnectionTimer = () => {
          if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
          init?.signal?.removeEventListener('abort', clearConnectionTimer);
        };
        if (connection) init?.signal?.addEventListener('abort', clearConnectionTimer, { once: true });
        try {
          const response = await (options.fetch ?? fetch)(input, {
            ...init,
            redirect: 'error',
            signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
          });
          if (response.redirected || (response.status >= 300 && response.status < 400)) throw new Error('Redirect refused.');
          // A receiving SSE body stays open throughout human review. Its deadline
          // covers headers only. The SDK signal still closes the active stream.
          if (receiving && response.ok && /^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
            clearConnectionTimer();
          }
          return response;
        } catch (error) {
          clearConnectionTimer();
          throw error;
        }
      },
    });
    await client.connect(transport, requestOptions);
    return await createMekoStore({
      listTools: () => client.listTools({}, requestOptions),
      callTool: (input) => client.callTool(input, undefined, requestOptions),
      close: () => client.close(),
    }, datapackId, options);
  } catch {
    try { await client.close(); } catch { /* Preserve the sanitized connection error. */ }
    throw new Error('Meko connection failed.');
  }
}
