import type { IncomingHttpHeaders } from 'node:http';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { createAssistant, validAction } from '../src/assist.ts';
import { localStore } from '../src/benchmark.ts';
import { connectionPlan, describePlan } from './connections.ts';
import { connectMeko, traceMeko } from './meko.ts';
import { createModelClient, type ModelClient } from './model.ts';
import { fileApprovalStore } from './approvalStore.ts';
import { memoryApprovalStore } from '../src/registry.ts';

const host = '127.0.0.1:4175';
const origin = `http://${host}`;
const maxBody = 24 * 1024;
type Assistant = ReturnType<typeof createAssistant>;
type Session = Pick<Assistant, 'status' | 'run'> & Partial<Pick<Assistant, 'refreshStatus'>>;

export interface DeskRequest extends AsyncIterable<string | Uint8Array> {
  url?: string;
  method?: string;
  headers: IncomingHttpHeaders;
}
export interface DeskResponse {
  writeHead(status: number, headers: Record<string, string>): unknown;
  end(body: string): unknown;
}

export async function handleDeskRequest(request: DeskRequest, response: DeskResponse, session: Session): Promise<boolean> {
  const send = (status: number, value: unknown) => {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(JSON.stringify(value));
    return true;
  };
  const reject = (status: number) => send(status, { error: 'Desk request rejected.' });
  if (request.url !== '/api/desk') {
    if (request.url === '/api' || request.url?.startsWith('/api/')) return reject(404);
    return false;
  }
  if (request.headers.host !== host) return reject(403);
  if (request.headers.origin !== undefined && request.headers.origin !== origin) return reject(403);
  if (request.method === 'GET') {
    try { return send(200, { connection: session.refreshStatus ? await session.refreshStatus() : session.status() }); }
    catch { return send(500, { error: 'Desk unavailable.' }); }
  }
  if (request.method !== 'POST') return reject(405);
  if (request.headers.origin !== origin) return reject(403);
  const contentType = request.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(contentType)) return reject(415);
  const length = request.headers['content-length'];
  if (length !== undefined && (typeof length !== 'string' || !/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) return reject(400);
  if (length !== undefined && Number(length) > maxBody) return reject(413);
  let input: unknown;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBody) return reject(413);
      chunks.push(buffer);
    }
    if (length !== undefined && size !== Number(length)) return reject(400);
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (!validAction(input)) return reject(400);
  } catch { return reject(400); }
  try { return send(200, await session.run(input)); }
  catch { return send(500, { error: 'Desk unavailable.' }); }
}

export async function serveDesk(args: string[], env: Record<string, string | undefined> = process.env): Promise<void> {
  const plan = connectionPlan(args, env, 'desk');
  let model: ModelClient | undefined;
  if (plan.model && !plan.missing.some(name => name.startsWith('LLM_'))) {
    try { model = createModelClient(env); }
    catch { plan.issues.push('Model configuration is invalid. Check the model settings before starting.'); }
  }
  if ((plan.model || plan.meko) && !plan.confirmed) {
    console.log(describePlan(plan));
    return;
  }
  if (plan.missing.length || plan.issues.length) throw new Error('Desk configuration is incomplete or invalid. Run the preview checklist without --confirm-live.');
  const session = createAssistant({
    connect: () => plan.meko
      ? connectMeko(env.MEKO_API_KEY!.trim(), env.MEKO_DATAPACK_ID!.trim(), { onTrace: traceMeko() })
      : Promise.resolve(localStore()),
    model, meko: plan.meko, limits: plan.limits, skipEmptySearch: true,
    approvals: plan.meko
      ? fileApprovalStore(fileURLToPath(new URL('../.approvals/', import.meta.url)), env.MEKO_DATAPACK_ID!.trim())
      : memoryApprovalStore(),
  });
  try {
    const server = await preview({
      configFile: false, envFile: false, logLevel: 'error', appType: 'mpa',
      root: fileURLToPath(new URL('../', import.meta.url)), build: { outDir: 'dist' },
      preview: { host: '127.0.0.1', port: 4175, strictPort: true, cors: false, headers: { 'Cache-Control': 'no-store' } },
      plugins: [{
        name: 'bounded-desk',
        configurePreviewServer(server) {
          server.middlewares.use((request, response, next) => {
            void handleDeskRequest(request, response, session).then(handled => { if (!handled) next(); }).catch(() => {
              if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              response.end('{"error":"Desk unavailable."}');
            });
          });
        },
      }],
    });
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      process.removeListener('SIGINT', signal);
      process.removeListener('SIGTERM', signal);
      try { await session.close(); } finally { await server.close(); }
    };
    const signal = () => { void stop().catch(() => { process.exitCode = 1; }); };
    process.once('SIGINT', signal);
    process.once('SIGTERM', signal);
    server.httpServer.once('close', () => {
      process.removeListener('SIGINT', signal);
      process.removeListener('SIGTERM', signal);
      void session.close().catch(() => { process.exitCode = 1; });
    });
    console.log(`${origin}/?desk=1#inbox/1047`);
  } catch {
    try { await session.close(); } catch { /* Keep startup failures free of service details. */ }
    throw new Error('Desk server failed to start.');
  }
}

if (import.meta.main) {
  try { await serveDesk(process.argv.slice(2)); }
  catch { console.error('Desk server failed. Check flags, configuration, and the local build.'); process.exitCode = 1; }
}
