import { CONFIG } from '../config.js'
import { langName } from '../langs.js'
import { readJson, upstreamFetch, UpstreamError } from '../http.js'
import { log } from '../logger.js'
import { stripThinking } from '../text.js'

const endpoint = () => CONFIG.endpoints.bilibili
const modelsEndpoint = () => CONFIG.endpoints.bilibili.replace(/\/chat\/completions\/?$/, '/models')

const STATIC_MODELS = [
  { id: 'Index-Translate-2B', owned_by: 'index-translate' },
  { id: 'Index-Translate-9B', owned_by: 'index-translate' },
  { id: 'Index-Translate-35B-A3B', owned_by: 'index-translate' },
]
export const FALLBACK_MODEL = STATIC_MODELS[0].id

const modelCache = { at: 0, list: [] }

export async function listBilibiliModels({ force = false, signal } = {}) {
  const fresh = modelCache.list.length > 0 && Date.now() - modelCache.at < CONFIG.modelsCacheMs
  if (!force && fresh) return modelCache.list
  try {
    const response = await upstreamFetch(modelsEndpoint(), {
      method: 'GET',
      headers: { 'User-Agent': CONFIG.egressUserAgentBilibili },
      timeoutMs: 8000,
      retries: 0,
      signal,
    })
    const json = await readJson(response, 'bilibili')
    const list = Array.isArray(json?.data) ? json.data.filter((m) => m && typeof m.id === 'string') : []
    if (list.length > 0) {
      modelCache.at = Date.now()
      modelCache.list = list
      return list
    }
  } catch (error) {
    if (modelCache.list.length === 0) modelCache.list = STATIC_MODELS
  }
  return modelCache.list
}

export async function defaultModel({ signal } = {}) {
  if (CONFIG.bilibiliModel) return CONFIG.bilibiliModel
  const list = await listBilibiliModels({ signal })
  return list[0]?.id || FALLBACK_MODEL
}

export function buildTranslateInstruction({ text, source, target, html = false }) {
  const from = source === 'auto' ? '' : `${langName(source)} `
  const extra = html ? ' Preserve every HTML tag and attribute exactly as-is.' : ''
  return (
    `Translate the following ${from}text into ${langName(target)}. ` +
    `Preserve code, formulas, names and links.${extra} Output only the translation without explanation.\n\n${text}`
  )
}

function cleanLlmOutput(content) {
  let out = stripThinking(content || '')

  out = out.replace(/^\s*(?:translation|translated text|译文|翻译)\s*[:：]\s*/i, '')
  out = out.trim()
  if ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith('“') && out.endsWith('”'))) {
    out = out.slice(1, -1).trim()
  }
  return out
}

function chatPayload(messages, { temperature = 0, stream = false, maxTokens = 4096, model } = {}) {
  return JSON.stringify({
    model,
    messages,
    temperature,
    stream,
    max_tokens: maxTokens,
    chat_template_kwargs: { enable_thinking: false },
  })
}

export const bilibili = {
  id: 'bilibili',
  kind: 'llm',
  label: 'B站 Index-Translate 大模型',
  vendor: 'Bilibili',
  aliases: ['bili', 'index-translate', 'indextranslate', 'b站'],
  supports: { batch: false, html: true, autoDetect: true },

  htmlMode: 'raw',
  defaultChunkChars: () => CONFIG.llmChunkChars,
  get model() {
    return CONFIG.bilibiliModel || modelCache.list[0]?.id || FALLBACK_MODEL
  },
  listModels: listBilibiliModels,

  async translateBatch({ texts, source, target, html = false, signal, model: requestedModel }) {
    const model = requestedModel || (await defaultModel({ signal }))
    log.debug('bilibili', 'model_resolved', { model, explicit: Boolean(requestedModel) })
    const results = []
    for (const text of texts) {
      const instruction = buildTranslateInstruction({ text, source, target, html })
      const response = await upstreamFetch(endpoint(), {
        method: 'POST',
        headers: { 'User-Agent': CONFIG.egressUserAgentBilibili },
        body: chatPayload([{ role: 'user', content: instruction }], { model }),
        timeoutMs: CONFIG.llmTimeoutMs,
        channel: this.id,
        signal,
      })
      const json = await readJson(response, this.id)
      const choice = json?.choices?.[0]
      const content = choice?.message?.content
      if (typeof content !== 'string') {
        throw new UpstreamError('大模型翻译缺少内容', { channel: this.id, code: 'upstream_bad_response' })
      }
      const cleaned = cleanLlmOutput(content)
      if (!cleaned) {
        throw new UpstreamError('大模型翻译返回空结果', { channel: this.id, code: 'upstream_empty' })
      }

      if (choice?.finish_reason === 'length') {
        throw new UpstreamError('大模型翻译被截断', { channel: this.id, code: 'upstream_truncated' })
      }
      results.push({ text: cleaned, detectedSourceLanguage: undefined })
    }
    return results
  },

  async chat(messages, { signal, temperature, model: requestedModel } = {}) {
    const model = requestedModel || (await defaultModel({ signal }))
    const response = await upstreamFetch(endpoint(), {
      method: 'POST',
      headers: { 'User-Agent': CONFIG.egressUserAgentBilibili },
      body: chatPayload(messages, { temperature: temperature ?? 0, model }),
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

  async chatStream(messages, { signal, temperature, model: requestedModel } = {}) {
    const model = requestedModel || (await defaultModel({ signal }))
    return upstreamFetch(endpoint(), {
      method: 'POST',
      headers: { 'User-Agent': CONFIG.egressUserAgentBilibili, Accept: 'text/event-stream' },
      body: chatPayload(messages, { temperature: temperature ?? 0, stream: true, model }),
      timeoutMs: CONFIG.llmTimeoutMs,
      accept: 'text/event-stream',
      channel: this.id,
      signal,
    })
  },
}
