import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { bundleReplay } from '../tools/bundleReplay.ts'
import { analyzeRun } from '../tools/analyze.ts'
import { parseRunReport, type RunReport } from '../src/runReport.ts'

const execute = promisify(execFile)
const cli = fileURLToPath(new URL('../tools/bundleReplay.ts', import.meta.url))
const original = '<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title></head><body><div id="root"></div></body></html>'
const report: RunReport = {
  format: 'solve-once/run-v1', model: true, meko: false,
  rows: [
    { ticketId: '1024', published: true, searchMs: 1, writeMs: 2, draftMs: 3,
      usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 },
      counts: { memory: 0, knowledge: 0, conversations: 0 }, baselinePass: true, sharedPass: true },
    { ticketId: '1048', sourceId: '1024', published: false, searchMs: 1, draftMs: 3,
      usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 },
      counts: { memory: 1, knowledge: 0, conversations: 0 }, baselinePass: false, sharedPass: true },
  ],
}

async function fixture(context: TestContext, html = original) {
  const prefix = resolve(tmpdir(), 'solve-once-replay-')
  const root = await mkdtemp(prefix)
  assert.ok(resolve(root).startsWith(prefix))
  context.after(async () => {
    assert.ok(resolve(root).startsWith(prefix))
    await rm(root, { recursive: true, force: true })
  })
  await mkdir(join(root, 'dist'))
  await writeFile(join(root, 'dist', 'index.html'), html)
  await writeFile(join(root, 'session.json'), JSON.stringify(report, null, 2))
  return { root, index: join(root, 'dist', 'index.html'), input: join(root, 'session.json') }
}

function embedded(html: string) {
  const matches = [...html.matchAll(/<script id="recorded-run" type="application\/json">([\s\S]*?)<\/script>/g)]
  assert.equal(matches.length, 1)
  return { tag: matches[0][0], text: matches[0][1] }
}

test('the public replay reproduces the documented comparison without service access', async context => {
  const { root, index } = await fixture(context)
  const sample = fileURLToPath(new URL('../docs/support-replay.json', import.meta.url))
  await bundleReplay(sample, root)
  const run = parseRunReport(embedded(await readFile(index, 'utf8')).text)
  assert.equal(run.recordedAt, undefined)
  assert.ok(run.model && run.meko)
  const { all, first, repeat, actualModelCalls } = analyzeRun(run)
  assert.deepEqual([first.count, repeat.count, repeat.hits, repeat.crossAgent, repeat.faster], [12, 24, 24, 12, 21])
  assert.deepEqual([all.controlPass, all.sharedPass, actualModelCalls], [36, 36, 36])
  assert.deepEqual([all.controlTokens, all.sharedTokens, repeat.sharedTokens], [9462, 3079, 0])
  assert.deepEqual(all.operations, { searches: 36, writes: 12, generations: 12, total: 60 })
  assert.equal(run.rows.find(row => row.ticketId === '1037')?.sourceId, '1013')
})

test('embeds only a validated serialized report before the closing head', async context => {
  const { root, index, input } = await fixture(context)
  const beforeInput = await readFile(input, 'utf8')
  await writeFile(join(root, 'dist', 'asset.js'), 'Keep this asset unchanged.')
  await bundleReplay(input, root)
  const html = await readFile(index, 'utf8')
  const script = embedded(html)
  assert.deepEqual(JSON.parse(script.text), report)
  assert.deepEqual(parseRunReport(script.text), report)
  assert.equal(script.text, JSON.stringify(parseRunReport(beforeInput)))
  assert.ok(html.indexOf(script.tag) < html.indexOf('</head>'))
  assert.equal(html.replace(script.tag + '\n', ''), original)
  assert.equal(await readFile(input, 'utf8'), beforeInput)
  assert.equal(await readFile(join(root, 'dist', 'asset.js'), 'utf8'), 'Keep this asset unchanged.')
  assert.deepEqual((await readdir(join(root, 'dist'))).sort(), ['asset.js', 'index.html'])
  assert.ok(!html.includes(root))
  assert.ok(!html.includes(input))
  assert.ok(!html.includes('session.json'))
  assert.equal(/[<>&\u2028\u2029]/.test(script.text), false)
})

test('resolves a relative JSON report within the supplied project root', async context => {
  const { root, index } = await fixture(context)
  await bundleReplay('session.json', root)
  assert.deepEqual(JSON.parse(embedded(await readFile(index, 'utf8')).text), report)
})

test('accepts a report exactly at the byte limit and rejects larger reports without modifying HTML', async context => {
  const { root, index, input } = await fixture(context)
  await writeFile(input, JSON.stringify(report).padEnd(128 * 1024, ' '))
  await bundleReplay(input, root)
  assert.deepEqual(JSON.parse(embedded(await readFile(index, 'utf8')).text), report)
  await writeFile(index, original)
  await writeFile(input, JSON.stringify(report).padEnd(128 * 1024 + 1, ' '))
  await assert.rejects(bundleReplay(input, root))
  assert.equal(await readFile(index, 'utf8'), original)
})

test('rejects malformed JSON, old reports, unknown fields, and invalid observations before changing the build', async context => {
  const { root, index, input } = await fixture(context)
  const values = [
    '', '{', 'null', '[]', JSON.stringify({ mode: 'local', samples: [] }),
    JSON.stringify({ ...report, apiKey: 'PRIVATE_KEY' }),
    JSON.stringify({ ...report, command: 'PRIVATE_COMMAND' }),
    JSON.stringify({ ...report, rows: [{ ...report.rows[0], ticketId: '9999' }, report.rows[1]] }),
    JSON.stringify({ ...report, rows: [{ ...report.rows[0], searchMs: -1 }, report.rows[1]] }),
    JSON.stringify({ ...report, rows: [{ ...report.rows[0], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 3 } }, report.rows[1]] }),
    JSON.stringify({ ...report, rows: [{ ...report.rows[0], privatePrompt: '</script><script>PRIVATE_INJECTION</script>' }, report.rows[1]] }),
  ]
  for (const value of values) {
    await writeFile(input, value)
    await assert.rejects(bundleReplay(input, root), error => {
      assert.ok(error instanceof Error)
      assert.ok(!error.message.includes('PRIVATE_'))
      assert.ok(!error.message.includes(root))
      assert.ok(!error.message.includes(value || 'MISSING_SENTINEL'))
      return true
    })
    assert.equal(await readFile(index, 'utf8'), original)
  }
})

test('does not accept invalid UTF-8 or non-JSON files', async context => {
  const { root, index, input } = await fixture(context)
  await writeFile(input, Buffer.from([0xff, 0xfe, 0xff]))
  await assert.rejects(bundleReplay(input, root))
  await writeFile(join(root, 'session.txt'), JSON.stringify(report))
  await assert.rejects(bundleReplay('session.txt', root))
  await assert.rejects(bundleReplay('', root))
  await assert.rejects(bundleReplay('missing.json', root))
  await mkdir(join(root, 'folder.json'))
  await assert.rejects(bundleReplay('folder.json', root))
  assert.equal(await readFile(index, 'utf8'), original)
})

test('refuses a second bundle instead of replacing an existing report', async context => {
  const { root, index, input } = await fixture(context)
  await bundleReplay(input, root)
  const bundled = await readFile(index, 'utf8')
  await assert.rejects(bundleReplay(input, root))
  assert.equal(await readFile(index, 'utf8'), bundled)
})

test('recognizes an existing report regardless of script attribute order or quoting', async context => {
  for (const marker of [
    '<script type="application/json" id="recorded-run">{}</script>',
    "<script id = 'recorded-run' type='application/json'>{}</script>",
    '<script type=application/json id=recorded-run>{}</script>',
    '<SCRIPT ID="recorded-run" TYPE="application/json">{}</SCRIPT>',
    '<script id="recorded&#45;run" type="application/json">{}</script>',
    '<script id="&#x72;ecorded-run" type="application/json">{}</script>',
  ]) {
    const html = original.replace('</head>', marker + '</head>')
    const { root, index, input } = await fixture(context, html)
    await assert.rejects(bundleReplay(input, root))
    assert.equal(await readFile(index, 'utf8'), html)
  }
})

test('rejects absent, duplicated, reversed, and malformed head boundaries', async context => {
  for (const html of [
    '<html><body>There is no head.</body></html>',
    '<html><head><body>There is no closing head.</body></html>',
    '<html></head><body>There is no opening head.</body></html>',
    '<head></head><head></head>', '<head><head></head>', '<head></head></head>',
    '</head><head>', '<head/><body></body></head>', '<head></head malformed></head>',
    '<!-- <head></head> --><body>There is no real head.</body>',
    '<!-- <head></head>',
    '<script>const example = "<head></head>";</script><body></body>',
  ]) {
    const { root, index, input } = await fixture(context, html)
    await assert.rejects(bundleReplay(input, root))
    assert.equal(await readFile(index, 'utf8'), html)
  }
})

test('accepts a single uppercase head with attributes and closing whitespace', async context => {
  const html = '<HTML><HEAD data-fixture="yes"><TITLE>Fixture</TITLE></HEAD ><BODY></BODY></HTML>'
  const { root, index, input } = await fixture(context, html)
  await bundleReplay(input, root)
  const bundled = await readFile(index, 'utf8')
  const script = embedded(bundled)
  assert.equal(bundled.replace(script.tag + '\n', ''), html)
  assert.ok(bundled.indexOf(script.tag) < bundled.indexOf('</HEAD >'))
})

test('ignores head examples inside comments and script text when locating the real boundary', async context => {
  const html = original.replace('<head>', '<head><!-- <head></head> --><script>const example = "</head>";</script>')
  const { root, index, input } = await fixture(context, html)
  await bundleReplay(input, root)
  const bundled = await readFile(index, 'utf8')
  const script = embedded(bundled)
  assert.equal(bundled.replace(script.tag + '\n', ''), html)
  assert.ok(bundled.indexOf(script.tag) > bundled.indexOf('</script>'))
})

test('requires an existing build and creates no other output', async context => {
  const { root, input } = await fixture(context)
  await rm(join(root, 'dist', 'index.html'))
  await assert.rejects(bundleReplay(input, root))
  assert.deepEqual(await readdir(join(root, 'dist')), [])
})

test('the CLI accepts one path and reports the Insights entry point without printing private paths', async context => {
  const { root, index } = await fixture(context)
  const result = await execute(process.execPath, [cli, 'session.json'], { cwd: root, env: {}, encoding: 'utf8' })
  assert.ok(result.stdout.includes('#insights'))
  assert.ok(!result.stdout.includes(root))
  assert.ok(!result.stdout.includes('session.json'))
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(embedded(await readFile(index, 'utf8')).text), report)
})

test('the CLI rejects missing or extra paths and sanitizes failures', async context => {
  const { root, index } = await fixture(context)
  await writeFile(join(root, 'PRIVATE_PATH.json'), 'PRIVATE_FILE_CONTENT')
  for (const args of [[], ['session.json', 'another.json'], ['PRIVATE_PATH.json']]) {
    await assert.rejects(execute(process.execPath, [cli, ...args], { cwd: root, env: {}, encoding: 'utf8' }), error => {
      const result = error as Error & { stdout: string; stderr: string }
      assert.ok(result.stderr.includes('Replay bundling failed.'))
      assert.ok(!result.stderr.includes('PRIVATE_'))
      assert.ok(!result.stderr.includes(root))
      assert.equal(result.stdout, '')
      return true
    })
    assert.equal(await readFile(index, 'utf8'), original)
  }
})
