import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { encode } from 'gpt-tokenizer/encoding/o200k_base'
import { benchmark, localStore, type Sample } from '../src/benchmark.ts'
import { tickets } from '../src/data.ts'
import { pairedSummary, summarize } from '../src/reports.ts'

// Linear interpolation between sorted observations, including endpoints.
export function quantile(values: number[], probability: number): number {
  if (!values.length || !Number.isFinite(probability) || probability < 0 || probability > 1 ||
      values.some(value => !Number.isFinite(value) || value < 0)) throw new Error('Invalid quantile input.')
  const sorted = [...values].sort((a, b) => a - b)
  const index = (sorted.length - 1) * probability
  const lower = Math.floor(index)
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower)
}

function measurements(samples: Sample[]) {
  return samples.map(({ elapsedMs: _elapsedMs, baseline, ...sample }) => {
    if (!baseline) throw new Error('Every measurement requires a paired baseline.')
    const { elapsedMs: _baselineMs, ...control } = baseline
    return { ...sample, baseline: control }
  })
}

function group(rounds: Sample[][]) {
  const paired = pairedSummary(rounds[0])
  const shared = summarize(rounds[0])
  const times = rounds.map(samples => pairedSummary(samples))
  const side = (name: 'baseline' | 'shared') => {
    const perRoundAvgMs = times.map(value => value[name].avgMs)
    return {
      avgTokens: paired[name].avgTokens,
      avgSteps: paired[name].avgSteps,
      correct: paired[name].correct,
      accuracy: paired.count ? paired[name].correct / paired.count : 0,
      medianMs: quantile(perRoundAvgMs, 0.5),
      p90Ms: quantile(perRoundAvgMs, 0.9),
      perRoundAvgMs,
    }
  }
  return {
    count: paired.count, baseline: side('baseline'), shared: side('shared'),
    verifiedHits: shared.reused, crossAgentHits: shared.crossAgent,
    simulatedReviewsAvoided: paired.reviewsAvoided, tokenDelta: paired.tokenDelta,
  }
}

export function summarizeRounds(rounds: Sample[][]) {
  if (!rounds.length || !rounds[0].length) throw new Error('At least one nonempty measurement round is required.')
  const reference = JSON.stringify(measurements(rounds[0]))
  for (const round of rounds) {
    if (JSON.stringify(measurements(round)) !== reference) throw new Error('Non-clock measurements changed between rounds.')
    for (const sample of round) {
      if (![sample.elapsedMs, sample.baseline!.elapsedMs].every(value => Number.isFinite(value) && value >= 0)) {
        throw new Error('Invalid measured time.')
      }
    }
  }
  const uniqueTickets = new Set(rounds[0].map(sample => sample.ticketId)).size
  if (uniqueTickets !== rounds[0].length) throw new Error('A round must contain unique tickets.')
  return {
    uniqueTickets, measuredRounds: rounds.length,
    all: group(rounds),
    first: group(rounds.map(samples => samples.filter(sample => sample.phase === 'first'))),
    repeats: group(rounds.map(samples => samples.filter(sample => sample.phase === 'repeat'))),
  }
}

async function runRound(): Promise<Sample[]> {
  const store = localStore()
  try {
    return await benchmark(store, [...tickets].reverse(), randomUUID(), context => encode(context).length)
  } finally { await store.close() }
}

export async function runMeasurement(): Promise<string> {
  const warmup = await runRound()
  const rounds: Sample[][] = []
  for (let index = 0; index < 15; index++) rounds.push(await runRound())
  // Check the warmup as well, but exclude its clock values from the report.
  summarizeRounds([warmup, ...rounds])
  const summary = {
    mode: 'local', encoding: 'o200k_base', warmupRounds: 1,
    measuredAt: new Date().toISOString(), nodeVersion: process.version,
    methodology: 'The same 36 synthetic tickets are replayed in fixture order with a fresh local store per round. Replays reduce local clock noise and do not expand coverage. All, first and repeats groups each compare the same tickets with and without shared memory. First and repeat groups contain different tickets. Median and p90 use linear interpolation over per-round mean milliseconds per ticket. Token counting and scoring are outside the timer. Review is a fixture simulation, with no invented human delay. No speed or cost projection is made. Real Meko searches can add service latency.',
    ...summarizeRounds(rounds),
  }
  const directory = new URL('../reports/', import.meta.url)
  await mkdir(directory, { recursive: true })
  const target = new URL(`local-measurement-${randomUUID()}.json`, directory)
  await writeFile(target, `${JSON.stringify(summary, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  console.log(`Local paired measurement covers ${summary.uniqueTickets} unique tickets. One warmup precedes 15 measured replays.`)
  console.table(Object.entries({ all: summary.all, first: summary.first, repeats: summary.repeats }).flatMap(([name, value]) =>
    (['baseline', 'shared'] as const).map(side => ({
      group: name, arm: side, tickets: value.count,
      'tokens/ticket': value[side].avgTokens.toFixed(2), 'steps/ticket': value[side].avgSteps.toFixed(2),
      'median ms/ticket': value[side].medianMs.toFixed(4), 'p90 ms/ticket': value[side].p90Ms.toFixed(4),
      correct: `${value[side].correct}/${value.count}`,
      'verified hits': side === 'shared' ? value.verifiedHits : 0,
      'cross-agent hits': side === 'shared' ? value.crossAgentHits : 0,
      'simulated reviews avoided': side === 'shared' ? value.simulatedReviewsAvoided : 0,
    }))))
  console.log('Times measure the local fixture workflow. Replays do not add coverage. Reviews are simulated. Real service searches can add latency.')
  const path = fileURLToPath(target)
  console.log(path)
  return path
}

if (import.meta.main) {
  try {
    if (process.argv.length > 2) throw new Error('This local measurement runner accepts no arguments.')
    await runMeasurement()
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Local measurement failed.')
    process.exitCode = 1
  }
}
