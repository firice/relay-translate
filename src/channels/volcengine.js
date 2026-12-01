import { CONFIG } from '../config.js'
import { readJson, upstreamFetch, UpstreamError } from '../http.js'

const endpoint = () => CONFIG.endpoints.volcengine

function toVolcLang(tag) {
  if (tag === 'auto') return undefined
  if (tag === 'zh-Hans') return 'zh'
  if (tag === 'zh-Hant') return 'zh-Hant'
  return tag.split('-')[0]
}

export const volcengine = {
  id: 'volcengine',
  kind: 'mt',
  label: '火山引擎翻译',
  vendor: 'Volcengine',
  aliases: ['volc', 'doubao', 'bytedance', 'huoshan'],
  supports: { batch: false, html: false, autoDetect: true },
  defaultChunkChars: () => CONFIG.mtChunkChars,

  async translateBatch({ texts, source, target, signal }) {
    const results = []
    for (const text of texts) {
      const body = { target_language: toVolcLang(target), text }
      const src = toVolcLang(source)
      if (src) body.source_language = src
      const response = await upstreamFetch(endpoint(), {
        method: 'POST',
        headers: { 'User-Agent': CONFIG.egressUserAgentBilibili },
        body: JSON.stringify(body),
        channel: this.id,
        signal,
      })
      const json = await readJson(response, this.id)
      if (json?.base_resp?.status_code !== 0 && json?.base_resp?.status_code !== undefined) {
        throw new UpstreamError('火山引擎翻译失败', {
          channel: this.id,
          code: 'upstream_bad_response',
          detail: json?.base_resp?.status_message,
        })
      }
      if (typeof json?.translation !== 'string') {
        throw new UpstreamError('火山引擎翻译缺少译文', { channel: this.id, code: 'upstream_bad_response' })
      }
      results.push({ text: json.translation, detectedSourceLanguage: json.detected_language })
    }
    return results
  },
}
