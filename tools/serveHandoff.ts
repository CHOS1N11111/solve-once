import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { localStore } from '../src/benchmark.ts';
import { createHandoff } from '../src/handoff.ts';
import type { HandoffAction } from '../src/handoff.ts';
import { conversationNotice } from './connections.ts';
import { budgetStore, requireMekoQuota } from './evaluate.ts';
import { connectMeko, traceMeko } from './meko.ts';

const host = '127.0.0.1:4174';
const origin = `http://${host}`;
const maxBody = 1_024;
const actions: readonly HandoffAction[] = ['search', 'approve-guide', 'approve-revision', 'recall'];
type Session = ReturnType<typeof createHandoff>;
type Mode = 'local' | 'meko';

export function parseHandoffOptions(args: string[]) {
  const flags = new Set<string>();
  for (const arg of args) {
    if (!['--meko', '--confirm-live'].includes(arg) || flags.has(arg)) throw new Error('Invalid handoff flags.');
    flags.add(arg);
  }
  if (flags.has('--confirm-live') && !flags.has('--meko')) throw new Error('--confirm-live requires --meko.');
  return { meko: flags.has('--meko'), confirmLive: flags.has('--confirm-live') };
}

export function checkHandoffEnvironment(
  options: ReturnType<typeof parseHandoffOptions>, env: Record<string, string | undefined>,
): void {
  if (!options.meko || !options.confirmLive) return;
  if (!env.MEKO_API_KEY?.trim() || !env.MEKO_DATAPACK_ID?.trim()) {
    throw new Error('MEKO_API_KEY and MEKO_DATAPACK_ID are required.');
  }
  requireMekoQuota(env, 'pair');
}

export interface HandoffRequest extends AsyncIterable<string | Uint8Array> {
  url?: string;
  method?: string;
  headers: IncomingHttpHeaders;
}
export interface HandoffResponse {
  writeHead(status: number, headers: Record<string, string>): unknown;
  end(body: string): unknown;
}

export async function handleHandoffRequest(request: HandoffRequest, response: HandoffResponse, session: Session, mode: Mode): Promise<boolean> {
  if (request.url !== '/api/handoff') return false;
  const send = (status: number, value: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(JSON.stringify(value));
    return true;
  };
  const reject = (status: number) => send(status, { error: 'Handoff request rejected.' });
  if (request.headers.host !== host) return reject(403);
  if (request.method === 'GET') {
    try { return send(200, { mode, view: session.view() }); }
    catch { return send(500, { error: 'Handoff unavailable.' }); }
  }
  if (request.method !== 'POST') return reject(405);
  if (request.headers.origin !== origin) return reject(403);
  const contentType = request.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(contentType)) return reject(415);
  const length = request.headers['content-length'];
  if (length !== undefined && (typeof length !== 'string' || !/^\d+$/.test(length))) return reject(400);
  if (length !== undefined && Number(length) > maxBody) return reject(413);
  let action: HandoffAction;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBody) return reject(413);
      chunks.push(buffer);
    }
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (input === null || typeof input !== 'object' || Array.isArray(input)) return reject(400);
    const value = input as Record<string, unknown>;
    if (Object.keys(value).length !== 1 || !Object.hasOwn(value, 'action') || !actions.includes(value.action as HandoffAction)) return reject(400);
    action = value.action as HandoffAction;
  } catch { return reject(400); }
  try { return send(200, { mode, view: await session.act(action) }); }
  catch { return send(502, { error: 'Handoff action failed.' }); }
}

export async function serveHandoff(args: string[], env: Record<string, string | undefined> = process.env): Promise<void> {
  const options = parseHandoffOptions(args);
  if (options.meko && !options.confirmLive) {
    console.log(`The plan covers one synthetic handoff pair with at most 2 context searches and 1 memory write. ${conversationNotice} No live calls made. Add --confirm-live only after approving this usage.`);
    return;
  }
  const mode: Mode = options.meko ? 'meko' : 'local';
  const apiKey = env.MEKO_API_KEY;
  const datapackId = env.MEKO_DATAPACK_ID;
  checkHandoffEnvironment(options, env);
  const session = createHandoff(async () => budgetStore(
    options.meko ? await connectMeko(apiKey!, datapackId!, { onTrace: traceMeko() }) : localStore(),
    { searches: 2, writes: 1 },
  ), randomUUID());
  try {
    const server = await preview({
      configFile: false,
      envFile: false,
      logLevel: 'error',
      root: fileURLToPath(new URL('../', import.meta.url)),
      build: { outDir: 'dist' },
      preview: { host: '127.0.0.1', port: 4174, strictPort: true, cors: false, headers: { 'Cache-Control': 'no-store' } },
      plugins: [{
        name: 'bounded-handoff',
        configurePreviewServer(server) {
          server.middlewares.use((request, response, next) => {
            void handleHandoffRequest(request, response, session, mode).then((handled) => { if (!handled) next(); }).catch(() => {
              if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              response.end('{"error":"Handoff unavailable."}');
            });
          });
        },
      }],
    });
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      try { await session.close(); } finally { await server.close(); }
    };
    const signal = () => { void stop().catch(() => { process.exitCode = 1; }); };
    process.once('SIGINT', signal);
    process.once('SIGTERM', signal);
    console.log(`${origin}/?handoff=1`);
  } catch {
    try { await session.close(); } catch { /* Preserve the sanitized startup error. */ }
    throw new Error('Handoff server failed to start.');
  }
}

if (import.meta.main) {
  try { await serveHandoff(process.argv.slice(2)); }
  catch { console.error('Handoff server failed. Check flags, configuration, and the local build.'); process.exitCode = 1; }
}
