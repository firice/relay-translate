import { CONFIG } from '../config.js'
import { langName } from '../langs.js'
import { readJson, upstreamFetch, UpstreamError } from '../http.js'
import { stripThinking } from '../text.js'

function endpoint() {
  return `${CONFIG.upstream.baseUrl}/chat/completions`
}

function configured() {
  return Boolean(CONFIG.upstream.baseUrl)
}

function authHeaders() {
  const headers = {}
  if (CONFIG.upstream.apiKey) headers.Authorization = `Bearer ${CONFIG.upstream.apiKey}`
  return headers
}

function payload(messages, { stream = false, temperature = 0, model } = {}) {
  return JSON.stringify({
    model: model || CONFIG.upstream.model || 'gpt-4o-mini',
    messages,
    temperature,
    stream,
  })
}

export const upstream = {
  id: 'upstream',
  kind: 'llm',
  label: '自建 / 第三方大模型（OpenAI 兼容）',
  vendor: 'Custom',
  aliases: ['custom', 'openai-compatible', 'self'],
  supports: { batch: false, html: true, autoDetect: true },
  htmlMode: 'raw',
  available: configured,
  defaultChunkChars: () => CONFIG.llmChunkChars,

  async translateBatch({ texts, source, target, html = false, signal }) {
    const results = []
    for (const text of texts) {
      const instruction =
        `Translate the following ${source === 'auto' ? '' : langName(source) + ' '}text into ${langName(target)}. ` +
        `Preserve code, formulas, names and links.${html ? ' Preserve every HTML tag and attribute exactly as-is.' : ''} ` +
        `Output only the translation without explanation.\n\n${text}`
      const response = await upstreamFetch(endpoint(), {
        method: 'POST',
        headers: authHeaders(),
        body: payload([{ role: 'user', content: instruction }]),
        timeoutMs: CONFIG.llmTimeoutMs,
        channel: this.id,
        signal,
      })
      const json = await readJson(response, this.id)
      const content = json?.choices?.[0]?.message?.content
      if (typeof content !== 'string') {
        throw new UpstreamError('大模型返回格式异常', { channel: this.id, code: 'upstream_bad_response' })
      }
      results.push({ text: stripThinking(content) })
    }
    return results
  },

  async chat(messages, { signal, temperature, model } = {}) {
    const response = await upstreamFetch(endpoint(), {
      method: 'POST',
      headers: authHeaders(),
      body: payload(messages, { temperature, model }),
      timeoutMs: CONFIG.llmTimeoutMs,
      channel: this.id,
      signal,
    })
    const json = await readJson(response, this.id)
    const content = json?.choices?.[0]?.message?.content
    if (typeof content !== 'string') {
      throw new UpstreamError('大模型返回格式异常', { channel: this.id, code: 'upstream_bad_response' })
    }
    return { content: stripThinking(content), usage: json.usage, raw: json }
  },

  async chatStream(messages, { signal, temperature, model } = {}) {
    return upstreamFetch(endpoint(), {
      method: 'POST',
      headers: { ...authHeaders(), Accept: 'text/event-stream' },
      body: payload(messages, { stream: true, temperature, model }),
      timeoutMs: CONFIG.llmTimeoutMs,
      accept: 'text/event-stream',
      channel: this.id,
      signal,
    })
  },
}
