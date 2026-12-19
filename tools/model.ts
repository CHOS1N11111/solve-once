import { ModelRequestError } from '../src/modelFailure.ts'

export type ModelUsage = { inputTokens: number; outputTokens: number; totalTokens: number; reasoningTokens?: number }
export type ModelResult = { text: string; usage?: ModelUsage }
export type ModelClient = { generate(instructions: string, input: string): Promise<ModelResult> }

type JsonObject = Record<string, unknown>
const responseLimit = 128 * 1024
const encoder = new TextEncoder()

function invalid(message: string): never { throw new Error(message) }
function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('The model returned an invalid response.')
  return value as JsonObject
}

function setting(env: Record<string, string | undefined>, name: string, max: number): string {
  const value = env[name]?.trim()
  if (!value || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    invalid(`A valid ${name} setting is required.`)
  }
  return value
}

function bounded(value: string | undefined, name: string, fallback: number, min: number, max: number) {
  if (value === undefined || value === '') return fallback
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) < min || Number(value) > max) {
    invalid(name + ' must be a whole number from ' + min + ' to ' + max + '.')
  }
  return Number(value)
}

function usage(value: unknown, style: string): ModelUsage | undefined {
  if (value == null) return undefined
  const stats = object(value)
  const input = stats[style === 'chat' ? 'prompt_tokens' : 'input_tokens']
  const output = stats[style === 'chat' ? 'completion_tokens' : 'output_tokens']
  const total = stats.total_tokens
  if (![input, output, total].every(count => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
    || (input as number) + (output as number) !== total) invalid('The model returned invalid token usage.')
  const result: ModelUsage = { inputTokens: input as number, outputTokens: output as number, totalTokens: total as number }
  const details = stats[style === 'chat' ? 'completion_tokens_details' : 'output_tokens_details']
  const reasoning = details == null ? undefined : object(details).reasoning_tokens
  if (reasoning !== undefined) {
    if (typeof reasoning !== 'number' || !Number.isSafeInteger(reasoning) || reasoning < 0 || reasoning > result.outputTokens) {
      invalid('The model returned invalid reasoning token usage.')
    }
    result.reasoningTokens = reasoning
  }
  return result
}

function outputLimit(data: JsonObject, style: string): never {
  let tokens: ModelUsage | undefined
  // An unusable answer can still have billable usage. Invalid usage must not
  // obscure the output-limit diagnosis or become a fabricated token count.
  try { tokens = usage(data.usage, style) } catch { /* Leave usage unknown. */ }
  throw new ModelRequestError('limit', undefined, tokens)
}

function chatText(data: JsonObject): string {
  if (!Array.isArray(data.choices) || data.choices.length !== 1) invalid('The model did not return one text answer.')
  const choice = object(data.choices[0])
  if (choice.finish_reason === 'length') outputLimit(data, 'chat')
  const message = object(choice.message)
  if (choice.finish_reason !== 'stop' || message.role !== 'assistant' || message.refusal != null
    || message.function_call != null || message.audio != null
    || (message.tool_calls != null && (!Array.isArray(message.tool_calls) || message.tool_calls.length > 0))
    || typeof message.content !== 'string') invalid('The model did not complete a text answer.')
  return message.content
}

function responseText(data: JsonObject): string {
  if (data.status === 'incomplete' && object(data.incomplete_details).reason === 'max_output_tokens') {
    outputLimit(data, 'responses')
  }
  if (data.status !== 'completed' || data.incomplete_details != null || !Array.isArray(data.output) || !data.output.length) {
    invalid('The model did not complete a text answer.')
  }
  const parts: string[] = []
  for (const entry of data.output) {
    const item = object(entry)
    if (item.type === 'reasoning') {
      if (!Array.isArray(item.summary) || item.summary.some(entry => {
        const summary = object(entry)
        return summary.type !== 'summary_text' || typeof summary.text !== 'string'
      })) invalid('The model returned invalid reasoning metadata.')
      continue
    }
    if (item.type !== 'message' || item.role !== 'assistant' || item.status !== 'completed'
      || !Array.isArray(item.content) || !item.content.length) invalid('The model did not return a text answer.')
    for (const entry of item.content) {
      const part = object(entry)
      if (part.type !== 'output_text' || typeof part.text !== 'string') invalid('The model did not return a text answer.')
      parts.push(part.text)
    }
  }
  return parts.join('\n')
}

async function readJson(response: Response, signal: AbortSignal): Promise<JsonObject> {
  if (response.redirected || !response.ok) {
    void response.body?.cancel().catch(() => {})
    throw new ModelRequestError('provider', response.status)
  }
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    invalid('The model returned an invalid response type.')
  }
  if (Number(response.headers.get('content-length')) > responseLimit || !response.body) {
    void response.body?.cancel().catch(() => {})
    invalid('The model response exceeded its size limit or was empty.')
  }
  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  if (signal.aborted) {
    cancel()
    invalid('The model request was aborted.')
  }
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > responseLimit) {
        void reader.cancel().catch(() => {})
        invalid('The model response exceeded its size limit.')
      }
      chunks.push(value)
    }
  } finally { signal.removeEventListener('abort', cancel); reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try { return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) }
  catch { return invalid('The model returned invalid JSON.') }
}

export function createModelClient(
  env: Record<string, string | undefined>, transport: typeof fetch = fetch,
): ModelClient {
  const key = setting(env, 'LLM_API_KEY', 4096)
  const model = setting(env, 'LLM_MODEL', 256)
  const base = setting(env, 'LLM_BASE_URL', 2048)
  const style = env.LLM_API_STYLE ?? 'chat'
  const tokenField = env.LLM_CHAT_TOKEN_FIELD ?? 'max_completion_tokens'
  const effort = env.LLM_REASONING_EFFORT
  if (effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) invalid('LLM_REASONING_EFFORT is unsupported.')
  const outputLimit = bounded(env.LLM_MAX_OUTPUT_TOKENS, 'LLM_MAX_OUTPUT_TOKENS', 512, 64, 8192)
  const timeoutMs = bounded(env.LLM_TIMEOUT_MS, 'LLM_TIMEOUT_MS', 30_000, 1000, 75_000)
  if (style !== 'chat' && style !== 'responses') invalid('LLM_API_STYLE must be chat or responses.')
  if (tokenField !== 'max_completion_tokens' && tokenField !== 'max_tokens') invalid('LLM_CHAT_TOKEN_FIELD is unsupported.')
  if (/\s/.test(key) || /\s/.test(model)) invalid('The model credentials or model identifier are invalid.')
  let url: URL
  try { url = new URL(base) } catch { return invalid('LLM_BASE_URL is invalid.') }
  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]'
    || /^127(?:\.\d{1,3}){3}$/.test(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    || url.username || url.password || /^https?:\/\/[^/]*@/i.test(base) || url.search || url.hash || /[?#]/.test(base)
    || !/\/v1\/?$/.test(url.pathname) || /%|\\/.test(base)) {
    invalid('LLM_BASE_URL must be an HTTPS API base ending in /v1 without credentials, queries, or fragments. HTTP is allowed only for loopback hosts.')
  }
  const endpoint = `${url.href.replace(/\/$/, '')}/${style === 'chat' ? 'chat/completions' : 'responses'}`

  return {
    async generate(instructions, input) {
      if (typeof instructions !== 'string' || typeof input !== 'string' || !instructions.trim() || !input.trim()
        || encoder.encode(instructions).length > 16_000 || encoder.encode(input).length > 64_000
        || instructions.includes(key) || input.includes(key)) invalid('The model request text is invalid or exceeds its size limit.')
      const controller = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new ModelRequestError('timeout'))
        }, timeoutMs)
      })
      const request = async (): Promise<ModelResult> => {
        const payload = style === 'chat'
          ? {
              model, messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
              [tokenField]: outputLimit, ...(effort && { reasoning_effort: effort }), stream: false,
            }
          : {
              model, instructions, input: [{ role: 'user', content: input }],
              max_output_tokens: outputLimit, ...(effort && { reasoning: { effort } }), store: false, stream: false,
            }
        const response = await transport(endpoint, {
          method: 'POST', redirect: 'error', signal: controller.signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => { throw new ModelRequestError(controller.signal.aborted ? 'timeout' : 'transport') })
        const data = await readJson(response, controller.signal)
        if (data.error != null) throw new ModelRequestError('provider')
        const text = (style === 'chat' ? chatText(data) : responseText(data)).trim()
        if (!text || encoder.encode(text).length > 32_000 || text.includes(key)) invalid('The model returned an empty, oversized, or unsafe answer.')
        const tokens = usage(data.usage, style)
        return { text, ...(tokens ? { usage: tokens } : {}) }
      }
      try { return await Promise.race([request(), deadline]) }
      catch (error) {
        const timedOut = controller.signal.aborted
        controller.abort()
        // Provider messages and transport failures can contain credentials or request text.
        if (timedOut) throw new ModelRequestError('timeout')
        if (error instanceof ModelRequestError) throw error
        throw new ModelRequestError('invalid')
      } finally { if (timer !== undefined) clearTimeout(timer) }
    },
  }
}
