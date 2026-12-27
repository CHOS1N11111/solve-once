import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { encode } from 'gpt-tokenizer/encoding/o200k_base';
import { benchmark, localStore } from '../src/benchmark.ts';
import type { Report } from '../src/benchmark.ts';
import { tickets } from '../src/data.ts';
import { connectMeko, traceMeko } from './meko.ts';
import type { ContextStore } from './meko.ts';
import { connectionPlan, conversationNotice } from './connections.ts';

export interface Options { pair: boolean; meko: boolean; confirmLive: boolean }
export interface Budget { searches: number; writes: number }

export function requireMekoQuota(env: Record<string, string | undefined>, scope: 'pair' | 'full'): void {
  const plan = connectionPlan(['--meko', '--confirm-live'], env, scope);
  if (plan.missing.length || plan.issues.length) {
    throw new Error([
      ...(plan.missing.length ? [`Required configuration fields are ${plan.missing.join(', ')}.`] : []),
      ...plan.issues,
    ].join(' '));
  }
}

export function parseOptions(args: string[]): Options {
  const flags = new Set<string>();
  for (const arg of args) {
    if (!['--pair', '--meko', '--confirm-live'].includes(arg) || flags.has(arg)) throw new Error('Invalid evaluation flags.');
    flags.add(arg);
  }
  if (flags.has('--confirm-live') && !flags.has('--meko')) throw new Error('--confirm-live requires --meko.');
  return { pair: flags.has('--pair'), meko: flags.has('--meko'), confirmLive: flags.has('--confirm-live') };
}

export function createPlan(options: Options) {
  const input = options.pair
    ? ['1024', '1048'].map((id) => {
      const ticket = tickets.find((entry) => entry.id === id);
      if (!ticket) throw new Error('Evaluation fixture unavailable.');
      return ticket;
    })
    : tickets.slice().reverse();
  return { input, budget: { searches: options.pair ? 2 : 36, writes: options.pair ? 1 : 12 } };
}

export function budgetStore(store: ContextStore, budget: Budget): ContextStore & { usage: Budget } {
  const usage = { searches: 0, writes: 0 };
  let closed = false;
  const close = async () => {
    if (!closed) { closed = true; await store.close(); }
  };
  const stop = async (): Promise<never> => {
    try { await close(); } catch { /* Keep external errors out of the CLI. */ }
    throw new Error('Evaluation stopped.');
  };
  return {
    usage,
    async search(actor, query) {
      if (closed || usage.searches >= budget.searches) return stop();
      usage.searches++;
      try { return await store.search(actor, query); } catch { return stop(); }
    },
    async save(actor, text) {
      if (closed || usage.writes >= budget.writes) return stop();
      usage.writes++;
      try { await store.save(actor, text); } catch { return stop(); }
    },
    async close() {
      try { await close(); } catch { throw new Error('Evaluation stopped.'); }
    },
  };
}

async function writeReport(report: Report): Promise<string> {
  const directory = new URL('../reports/', import.meta.url);
  await mkdir(directory, { recursive: true });
  const target = new URL(`evaluation-${randomUUID()}.json`, directory);
  await writeFile(target, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', encoding: 'utf8' });
  return fileURLToPath(target);
}

interface Dependencies {
  env: Record<string, string | undefined>;
  connect: typeof connectMeko;
  makeLocal: typeof localStore;
  evaluate: typeof benchmark;
  writeReport(report: Report): Promise<string>;
  output(message: string): void;
  runId(): string;
}

export async function runEvaluation(args: string[], overrides: Partial<Dependencies> = {}): Promise<Report | undefined> {
  const dependencies: Dependencies = {
    env: process.env, connect: connectMeko, makeLocal: localStore, evaluate: benchmark,
    writeReport, output: console.log, runId: randomUUID, ...overrides,
  };
  const options = parseOptions(args);
  const { input, budget } = createPlan(options);
  if (options.meko && !options.confirmLive) {
    dependencies.output(`The plan covers ${input.length} synthetic tickets with at most ${budget.searches} context searches and ${budget.writes} memory write${budget.writes === 1 ? '' : 's'}. ${conversationNotice} No live calls made. Add --confirm-live only after approving this usage.`);
    return;
  }
  const mode = options.meko ? 'meko' : 'local';
  let source: ContextStore;
  if (options.meko) {
    const apiKey = dependencies.env.MEKO_API_KEY;
    const datapackId = dependencies.env.MEKO_DATAPACK_ID;
    if (!apiKey?.trim() || !datapackId?.trim()) throw new Error('MEKO_API_KEY and MEKO_DATAPACK_ID are required.');
    requireMekoQuota(dependencies.env, options.pair ? 'pair' : 'full');
    source = await dependencies.connect(apiKey, datapackId, { onTrace: traceMeko(dependencies.output) });
  } else source = dependencies.makeLocal();
  const store = budgetStore(source, budget);
  let report: Report;
  try {
    report = { mode, samples: await dependencies.evaluate(store, input, dependencies.runId(), (prompt) => encode(prompt).length) };
  } catch {
    throw new Error('Evaluation stopped.');
  } finally { await store.close(); }
  const path = await dependencies.writeReport(report);
  const correct = report.samples.filter((sample) => sample.correct).length;
  dependencies.output(`${mode} · ${correct}/${report.samples.length} correct · ${store.usage.searches} context searches · ${store.usage.writes} memory write${store.usage.writes === 1 ? '' : 's'}\n${path}`);
  return report;
}

if (import.meta.main) {
  try { await runEvaluation(process.argv.slice(2)); }
  catch { console.error('Evaluation failed. Check flags, configuration, and service availability.'); process.exitCode = 1; }
}
