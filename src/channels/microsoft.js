import { CONFIG } from '../config.js'
import { readJson, upstreamFetch, UpstreamError } from '../http.js'
import { decodeEntities, escapeForEngine } from '../text.js'

const endpoint = () => CONFIG.endpoints.microsoft

function toMicrosoftLang(tag) {
  if (tag === 'auto') return ''
  if (tag === 'zh-Hans' || tag === 'zh-Hant') return tag
  if (tag === 'nb') return 'nb'
  return tag
}

export const microsoft = {
  id: 'microsoft',
  kind: 'mt',
  label: '微软 Edge 翻译',
  vendor: 'Microsoft',
  aliases: ['ms', 'bing', 'edge', 'azure', 'microsofttranslator'],
  supports: { batch: true, html: true, autoDetect: true, maxBatch: 20 },

  htmlMode: 'segments',
  defaultChunkChars: () => CONFIG.mtChunkChars,

  async translateBatch({ texts, source, target, html = false, signal }) {
    const from = toMicrosoftLang(source)
    const to = toMicrosoftLang(target)
    const url = `${endpoint()}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&isEnterpriseClient=false`

    const payload = texts.map((text) => (html ? text : escapeForEngine(text)))
    const response = await upstreamFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      channel: this.id,
      signal,
    })
    const json = await readJson(response, this.id)
    if (!Array.isArray(json) || json.length !== texts.length) {
      throw new UpstreamError('微软翻译返回格式异常', { channel: this.id, code: 'upstream_bad_response' })
    }
    return json.map((item) => {
      const translated = item?.translations?.[0]?.text
      if (typeof translated !== 'string') {
        throw new UpstreamError('微软翻译缺少译文', { channel: this.id, code: 'upstream_bad_response' })
      }
      return {
        text: decodeEntities(translated),
        detectedSourceLanguage: item?.detectedLanguage?.language,
      }
    })
  },
}
