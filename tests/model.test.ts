import assert from 'node:assert/strict'
import test from 'node:test'
import { createModelClient } from '../tools/model.ts'
import { ModelRequestError } from '../src/modelFailure.ts'

const secret = 'mock-secret-that-must-stay-private'
const config = { LLM_API_KEY: secret, LLM_MODEL: 'fixture-model', LLM_BASE_URL: 'https://model.example/v1' }
const chat = () => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'A complete answer.', refusal: null } }], usage: { prompt_tokens: 18, completion_tokens: 7, total_tokens: 25 } })
const responses = () => ({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'A complete answer.' }] }], usage: { input_tokens: 18, output_tokens: 7, total_tokens: 25 } })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const mock = (reply: () => Response): typeof fetch => async () => reply()
const safeFailure = (detail: RegExp) => (error: unknown) => {
  assert.ok(error instanceof Error)
  assert.match(error.message, /model request failed/)
  assert.match(error.message, detail)
  assert.ok(!error.message.includes(secret))
  assert.ok(!error.message.includes('private request text'))
  assert.ok(!error.message.includes('Network failure'))
  return true
}

test('chat requests use explicit credentials and a fixed completion limit', async () => {
  let requests = 0
  const transport: typeof fetch = async (url, options) => {
    requests++
    assert.equal(url, 'https://model.example/v1/chat/completions')
    assert.equal(options?.method, 'POST')
    assert.equal(options?.redirect, 'error')
    assert.equal(options?.signal?.aborted, false)
    const headers = new Headers(options?.headers)
    assert.equal(headers.get('authorization'), `Bearer ${secret}`)
    assert.equal(headers.get('content-type'), 'application/json')
    const body = String(options?.body)
    assert.ok(!body.includes(secret))
    assert.deepEqual(JSON.parse(body), {
      model: 'fixture-model', messages: [{ role: 'system', content: 'Follow the guide.' }, { role: 'user', content: 'Resolve this issue.' }],
      max_completion_tokens: 512, stream: false,
    })
    return json(chat())
  }
  const result = await createModelClient(config, transport).generate('Follow the guide.', 'Resolve this issue.')
  assert.deepEqual(result, { text: 'A complete answer.', usage: { inputTokens: 18, outputTokens: 7, totalTokens: 25 } })
  assert.equal(requests, 1)
})

test('an explicit legacy chat field supports compatible providers', async () => {
  const transport: typeof fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body))
    assert.equal(body.max_tokens, 512)
    assert.equal(body.max_completion_tokens, undefined)
    return json(chat())
  }
  assert.equal((await createModelClient({ ...config, LLM_CHAT_TOKEN_FIELD: 'max_tokens' }, transport).generate('Guide.', 'Question.')).text, 'A complete answer.')
})

test('Responses requests disable storage and streaming and use their own token field', async () => {
  const transport: typeof fetch = async (url, options) => {
    assert.equal(url, 'https://model.example/v1/responses')
    assert.equal(options?.redirect, 'error')
    assert.deepEqual(JSON.parse(String(options?.body)), {
      model: 'fixture-model', instructions: 'Guide.', input: [{ role: 'user', content: 'Question.' }],
      max_output_tokens: 512, store: false, stream: false,
    })
    return json(responses())
  }
  const result = await createModelClient({ ...config, LLM_API_STYLE: 'responses' }, transport).generate('Guide.', 'Question.')
  assert.deepEqual(result, { text: 'A complete answer.', usage: { inputTokens: 18, outputTokens: 7, totalTokens: 25 } })
})

test('joins completed Responses text parts while excluding metadata', async () => {
  const value = responses()
  value.output[0].content.push({ type: 'output_text', text: 'Another paragraph.' })
  const result = await createModelClient({ ...config, LLM_API_STYLE: 'responses' }, mock(() => json(value))).generate('Guide.', 'Question.')
  assert.equal(result.text, 'A complete answer.\nAnother paragraph.')
})

test('Responses reasoning metadata is excluded from the returned assistant answer', async () => {
  const value = responses()
  const withReasoning = { ...value, output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'Internal reasoning.' }] }, ...value.output] }
  const result = await createModelClient({ ...config, LLM_API_STYLE: 'responses' }, mock(() => json(withReasoning))).generate('Guide.', 'Question.')
  assert.equal(result.text, 'A complete answer.')
  const onlyReasoning = { ...value, output: withReasoning.output.slice(0, 1) }
  await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: 'responses' }, mock(() => json(onlyReasoning))).generate('Guide.', 'Question.'))
})

test('requires explicit valid configuration without exposing supplied values', () => {
  for (const field of ['LLM_API_KEY', 'LLM_MODEL', 'LLM_BASE_URL']) {
    for (const value of [undefined, '', ' ', '\n', secret + '\r\nInjected: text']) {
      assert.throws(() => createModelClient({ ...config, [field]: value }), error => {
        assert.ok(error instanceof Error)
        assert.ok(!error.message.includes(secret))
        return true
      })
    }
  }
  for (const patch of [
    { LLM_API_STYLE: 'completion' }, { LLM_API_STYLE: '' },
    { LLM_CHAT_TOKEN_FIELD: 'max_output_tokens' }, { LLM_CHAT_TOKEN_FIELD: '' },
    { LLM_API_KEY: 'private secret' }, { LLM_MODEL: 'model with spaces' },
    { LLM_API_KEY: 'a'.repeat(4097) }, { LLM_MODEL: 'a'.repeat(257) },
  ]) assert.throws(() => createModelClient({ ...config, ...patch }))
})

test('accepts HTTPS bases and HTTP only for loopback hosts', () => {
  for (const url of ['https://model.example/v1', 'https://model.example/api/v1/', 'http://localhost:8765/v1', 'http://127.0.0.1:8765/v1', 'http://127.12.34.56/v1', 'http://[::1]:8765/v1']) {
    assert.doesNotThrow(() => createModelClient({ ...config, LLM_BASE_URL: url }))
  }
  for (const url of [
    'http://model.example/v1', 'http://localhost.evil.example/v1', 'http://192.168.1.1/v1',
    'ftp://model.example/v1', 'file:///v1', 'not a URL',
    'https://model.example', 'https://model.example/v2', 'https://model.example/v1/chat/completions',
    'https://model.example/v1/responses', 'https://model.example/v1?private=value',
    'https://model.example/v1#private', 'https://model.example/v1?', 'https://model.example/v1#',
    `https://${secret}@model.example/v1`, `https://user:${secret}@model.example/v1`, 'https://@model.example/v1',
    'https://model.example/%76%31', 'https://model.example\\v1',
  ]) {
    assert.throws(() => createModelClient({ ...config, LLM_BASE_URL: url }), error => error instanceof Error && !error.message.includes(secret), url)
  }
})

for (const style of ['chat', 'responses']) {
  const valid = () => style === 'chat' ? chat() : responses()
  test(`${style} omits usage when the provider supplies none`, async () => {
    const value: Record<string, unknown> = valid()
    delete value.usage
    const result = await createModelClient({ ...config, LLM_API_STYLE: style }, mock(() => json(value))).generate('Guide.', 'Question.')
    assert.deepEqual(result, { text: 'A complete answer.' })
    assert.equal(Object.hasOwn(result, 'usage'), false)
  })

  test(`${style} validates actual usage without estimating missing values`, async () => {
    for (const usage of [{}, { total_tokens: 25 }, { prompt_tokens: 1, completion_tokens: 1, input_tokens: 1, output_tokens: 1, total_tokens: 3 }, { prompt_tokens: -1, completion_tokens: 2, input_tokens: -1, output_tokens: 2, total_tokens: 1 }, { prompt_tokens: 1.5, completion_tokens: 1, input_tokens: 1.5, output_tokens: 1, total_tokens: 2.5 }, { prompt_tokens: '18', completion_tokens: 7, input_tokens: '18', output_tokens: 7, total_tokens: 25 }]) {
      const client = createModelClient({ ...config, LLM_API_STYLE: style }, mock(() => json({ ...valid(), usage })))
      await assert.rejects(client.generate('Guide.', 'Question.'), /model request failed/)
    }
  })

  test(`${style} rejects provider errors and does not leak error messages or retry`, async () => {
    for (const status of [200, 400, 401, 429, 500, 503]) {
      let calls = 0
      const transport: typeof fetch = async () => { calls++; return json({ ...valid(), error: { message: `${secret} private request text` } }, status) }
      await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, transport).generate('Guide.', 'Question.'), error => {
        assert.ok(error instanceof Error)
        assert.ok(!error.message.includes(secret))
        assert.ok(!error.message.includes('private request text'))
        assert.match(error.message, /model request failed/)
        if ([401, 429, 503].includes(status)) assert.match(error.message, new RegExp(`HTTP ${status}`))
        return true
      })
      assert.equal(calls, 1)
    }
  })

  test(`${style} rejects malformed JSON, oversized bodies, and invalid content types`, async () => {
    for (const response of [
      new Response('{', { headers: { 'content-type': 'application/json' } }),
      json(null), json([]),
      new Response('<html>provider failure</html>', { headers: { 'content-type': 'text/html' } }),
      new Response('x'.repeat(128 * 1024 + 1), { headers: { 'content-type': 'application/json' } }),
      new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '9999999' } }),
    ]) {
      await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, mock(() => response)).generate('Guide.', 'Question.'))
    }
  })
}

test('rejects chat refusals, truncation, missing answers, tools, audio, and non-text content', async () => {
  for (const value of [
    { choices: [] }, { choices: [...chat().choices, ...chat().choices] },
    ...['length', 'content_filter', 'tool_calls', null].map(finish_reason => ({ choices: [{ ...chat().choices[0], finish_reason }] })),
    ...[{ content: '' }, { content: '   ' }, { content: null }, { content: [] }, { content: [{ type: 'text', text: 'Text.' }] }, { refusal: 'Cannot comply.' }, { tool_calls: [{}] }, { function_call: {} }, { audio: {} }, { role: 'user' }, { content: secret }, { content: 'a'.repeat(32_001) }].map(patch => ({ choices: [{ finish_reason: 'stop', message: { ...chat().choices[0].message, ...patch } }] })),
  ]) await assert.rejects(createModelClient(config, mock(() => json(value))).generate('Guide.', 'Question.'))
})

test('rejects Responses refusals, incomplete results, tools, missing text, and unsafe content', async () => {
  for (const value of [
    ...['queued', 'in_progress', 'incomplete', 'failed', 'cancelled'].map(status => ({ ...responses(), status })),
    { ...responses(), incomplete_details: { reason: 'max_output_tokens' } },
    { ...responses(), output: [] },
    ...[{ type: 'function_call' }, { role: 'user' }, { status: 'in_progress' }, { content: [] },
      ...[{ type: 'refusal', refusal: 'Cannot comply.' }, { type: 'output_image', text: 'Image.' }, { type: 'output_text', text: '' }, { type: 'output_text', text: '   ' }, { type: 'output_text', text: null }, { type: 'output_text', text: secret }, { type: 'output_text', text: 'a'.repeat(32_001) }].map(part => ({ content: [part] })),
    ].map(patch => ({ ...responses(), output: [{ ...responses().output[0], ...patch }] })),
  ]) await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: 'responses' }, mock(() => json(value))).generate('Guide.', 'Question.'))
})

test('rejects redirects even when an injected transport returns a redirected response', async () => {
  for (const response of [json(chat(), 302), Object.defineProperty(json(chat()), 'redirected', { value: true })]) {
    await assert.rejects(createModelClient(config, mock(() => response)).generate('Guide.', 'Question.'))
  }
})

test('rejects invalid, oversized, and credential-bearing inputs before calling transport', async () => {
  let requests = 0
  const transport: typeof fetch = async () => { requests++; return json(chat()) }
  const client = createModelClient(config, transport)
  for (const [instructions, input] of [['', 'Question.'], ['Guide.', ' '], ['a'.repeat(16_001), 'Question.'], ['Guide.', 'a'.repeat(64_001)], ['Guide.', '\u4e00'.repeat(22_000)], [secret, 'Question.'], ['Guide.', secret]]) {
    await assert.rejects(client.generate(instructions, input), error => error instanceof Error && !error.message.includes(secret))
  }
  assert.equal(requests, 0)
})

test('sanitizes transport failures and performs no retries', async () => {
  let requests = 0
  const transport: typeof fetch = async () => { requests++; throw new Error(`Network failure with ${secret}`) }
  await assert.rejects(createModelClient(config, transport).generate('Guide.', 'Question.'), safeFailure(/model request failed/))
  assert.equal(requests, 1)
})

test('aborts a stalled transport within thirty seconds without a real wait', async context => {
  let signal: AbortSignal | undefined
  let duration = 0
  context.mock.method(globalThis, 'setTimeout', ((handler: () => void, delay: number) => {
    duration = delay
    queueMicrotask(handler)
    return 0
  }) as unknown as typeof setTimeout)
  const transport: typeof fetch = async (_url, options) => {
    signal = options?.signal ?? undefined
    return new Promise<Response>(() => {})
  }
  await assert.rejects(createModelClient(config, transport).generate('Guide.', 'Question.'), safeFailure(/timed out/))
  assert.ok(duration > 0 && duration <= 30_000)
  assert.equal(signal?.aborted, true)
})

test('the deadline also covers a stalled response body', async context => {
  context.mock.method(globalThis, 'setTimeout', ((handler: () => void) => { queueMicrotask(handler); return 0 }) as unknown as typeof setTimeout)
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true } })
  const transport = mock(() => new Response(body, { headers: { 'content-type': 'application/json' } }))
  await assert.rejects(createModelClient(config, transport).generate('Guide.', 'Question.'), safeFailure(/timed out/))
  assert.equal(cancelled, true)
})

for (const style of ['chat', 'responses']) {
  const valid = () => style === 'chat' ? chat() : responses()

  test(`${style} sends each explicitly configured reasoning effort and output limit`, async () => {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      for (const limit of [64, 8192]) {
        let calls = 0
        const transport: typeof fetch = async (_url, options) => {
          calls++
          const body = JSON.parse(String(options?.body))
          if (style === 'responses') {
            assert.deepEqual(body.reasoning, { effort })
            assert.equal(body.reasoning_effort, undefined)
            assert.equal(body.max_output_tokens, limit)
            assert.equal(body.store, false)
          } else {
            assert.equal(body.reasoning_effort, effort)
            assert.equal(body.reasoning, undefined)
            assert.equal(body.max_completion_tokens, limit)
          }
          assert.equal(body.stream, false)
          return json(valid())
        }
        await createModelClient({ ...config, LLM_API_STYLE: style, LLM_REASONING_EFFORT: effort, LLM_MAX_OUTPUT_TOKENS: String(limit) }, transport).generate('Guide.', 'Question.')
        assert.equal(calls, 1)
      }
    }
  })

  test(`${style} treats empty optional settings as unset`, async context => {
    let duration = 0
    const originalSetTimeout = globalThis.setTimeout
    context.mock.method(globalThis, 'setTimeout', ((handler: () => void, delay: number) => {
      duration = delay
      return originalSetTimeout(handler, delay)
    }) as typeof setTimeout)
    const transport: typeof fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body))
      assert.equal(body.reasoning, undefined)
      assert.equal(body.reasoning_effort, undefined)
      assert.equal(body[style === 'responses' ? 'max_output_tokens' : 'max_completion_tokens'], 512)
      return json(valid())
    }
    await createModelClient({ ...config, LLM_API_STYLE: style, LLM_REASONING_EFFORT: '', LLM_MAX_OUTPUT_TOKENS: '', LLM_TIMEOUT_MS: '' }, transport).generate('Guide.', 'Question.')
    assert.equal(duration, 30_000)
  })

  test(`${style} rejects invalid optional settings before transport`, async () => {
    let calls = 0
    const transport: typeof fetch = async () => { calls++; return json(valid()) }
    const invalid: Record<string, string[]> = {
      LLM_REASONING_EFFORT: ['none', 'minimal', 'HIGH', ' high ', secret],
      LLM_MAX_OUTPUT_TOKENS: ['0', '63', '8193', '-64', '+64', '064', '64.0', '6.4e1', '0x40', 'Infinity', 'NaN', secret],
      LLM_TIMEOUT_MS: ['0', '999', '75001', '-1000', '+1000', '01000', '1000.0', '1e3', '0x3e8', 'Infinity', 'NaN', secret],
    }
    for (const [name, values] of Object.entries(invalid)) {
      for (const value of values) {
        await assert.rejects(async () => {
          await createModelClient({ ...config, LLM_API_STYLE: style, [name]: value }, transport).generate('Guide.', 'Question.')
        }, error => error instanceof Error && !error.message.includes(secret))
      }
    }
    assert.equal(calls, 0)
  })

  test(`${style} preserves reasoning token usage without adding it to output or totals`, async () => {
    const field = style === 'responses' ? 'output_tokens_details' : 'completion_tokens_details'
    for (const reasoningTokens of [0, 5, 7]) {
      const value = valid()
      const result = await createModelClient({ ...config, LLM_API_STYLE: style }, mock(() => json({
        ...value, usage: { ...value.usage, [field]: { reasoning_tokens: reasoningTokens } },
      }))).generate('Guide.', 'Question.')
      assert.deepEqual(result.usage, { inputTokens: 18, outputTokens: 7, totalTokens: 25, reasoningTokens })
    }
    const value = valid()
    const result = await createModelClient({ ...config, LLM_API_STYLE: style }, mock(() => json({
      ...value, usage: { ...value.usage, [field]: {} },
    }))).generate('Guide.', 'Question.')
    assert.deepEqual(result.usage, { inputTokens: 18, outputTokens: 7, totalTokens: 25 })
  })

  test(`${style} rejects invalid reasoning token usage without retrying`, async () => {
    const field = style === 'responses' ? 'output_tokens_details' : 'completion_tokens_details'
    for (const reasoningTokens of [-1, 0.5, '5', null, 8, Number.MAX_SAFE_INTEGER + 1]) {
      let calls = 0
      const transport: typeof fetch = async () => {
        calls++
        const value = valid()
        return json({ ...value, usage: { ...value.usage, [field]: { reasoning_tokens: reasoningTokens } } })
      }
      await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, transport).generate('Guide.', 'Question.'), /model request failed/)
      assert.equal(calls, 1)
    }
  })

  test(`${style} diagnoses an exhausted output limit without leaking provider text or retrying`, async () => {
    let calls = 0
    const transport: typeof fetch = async () => {
      calls++
      return json(style === 'responses'
        ? { ...responses(), status: 'incomplete', incomplete_details: { reason: 'max_output_tokens', message: `${secret} private request text` } }
        : { ...chat(), choices: [{ ...chat().choices[0], finish_reason: 'length' }], diagnostic: `${secret} private request text` })
    }
    await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, transport).generate('Guide.', 'Question.'), safeFailure(/output limit/))
    assert.equal(calls, 1)
  })

  test(`${style} retains only validated usage on an output-limit failure`, async () => {
    const details = style === 'responses' ? 'output_tokens_details' : 'completion_tokens_details'
    const value = valid()
    const validUsage = { ...value.usage, [details]: { reasoning_tokens: 5 }, private: secret }
    const cases = [
      { supplied: validUsage, expected: { inputTokens: 18, outputTokens: 7, totalTokens: 25, reasoningTokens: 5 } },
      { supplied: undefined, expected: undefined },
      { supplied: null, expected: undefined },
      { supplied: { ...validUsage, total_tokens: 999 }, expected: undefined },
      { supplied: { ...validUsage, [details]: { reasoning_tokens: 8 } }, expected: undefined },
    ]
    for (const { supplied, expected } of cases) {
      let calls = 0
      const transport: typeof fetch = async () => {
        calls++
        const partial = style === 'responses'
          ? { ...responses(), status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [{ type: 'message', content: [{ type: 'output_text', text: secret + ' private request text' }] }] }
          : { ...chat(), choices: [{ finish_reason: 'length', message: { role: 'assistant', content: secret + ' private request text' } }] }
        return json({ ...partial, usage: supplied })
      }
      await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, transport).generate('Guide.', 'Question.'), error => {
        assert.ok(error instanceof ModelRequestError)
        safeFailure(/output limit/)(error)
        assert.deepEqual(error.usage, expected)
        assert.ok(!JSON.stringify(error).includes(secret))
        assert.ok(!JSON.stringify(error).includes('private request text'))
        return true
      })
      assert.equal(calls, 1)
    }
  })

  test(`${style} never reads HTTP error bodies to recover token usage`, async context => {
    let reads = 0
    let calls = 0
    const response = json({ ...valid(), usage: valid().usage, error: { message: secret } }, 429)
    const body = response.body!
    context.mock.method(body, 'getReader', (() => { reads++; throw new Error(secret) }) as typeof body.getReader)
    const transport: typeof fetch = async () => { calls++; return response }
    await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style }, transport).generate('Guide.', 'Question.'), error => {
      assert.ok(error instanceof ModelRequestError)
      safeFailure(/HTTP 429/)(error)
      assert.equal(error.usage, undefined)
      return true
    })
    assert.equal(reads, 0)
    assert.equal(calls, 1)
  })

  test(`${style} uses configured timeout boundaries and aborts without retrying`, async context => {
    let duration = 0
    context.mock.method(globalThis, 'setTimeout', ((handler: () => void, delay: number) => {
      duration = delay
      queueMicrotask(handler)
      return 0
    }) as unknown as typeof setTimeout)
    for (const timeout of [1000, 75000]) {
      let calls = 0
      let signal: AbortSignal | undefined
      const transport: typeof fetch = async (_url, options) => {
        calls++
        signal = options?.signal ?? undefined
        return new Promise<Response>(() => {})
      }
      await assert.rejects(createModelClient({ ...config, LLM_API_STYLE: style, LLM_TIMEOUT_MS: String(timeout) }, transport).generate('Guide.', 'Question.'), safeFailure(/timed out/))
      assert.equal(duration, timeout)
      assert.equal(signal?.aborted, true)
      assert.equal(calls, 1)
    }
  })
}

test('a configured output limit uses the explicitly selected legacy chat token field', async () => {
  const transport: typeof fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body))
    assert.equal(body.max_tokens, 2048)
    assert.equal(body.max_completion_tokens, undefined)
    assert.equal(body.reasoning_effort, 'high')
    return json(chat())
  }
  await createModelClient({ ...config, LLM_CHAT_TOKEN_FIELD: 'max_tokens', LLM_MAX_OUTPUT_TOKENS: '2048', LLM_REASONING_EFFORT: 'high' }, transport).generate('Guide.', 'Question.')
})
