import { CONFIG } from '../config.js'
import { readJson, upstreamFetch, UpstreamError } from '../http.js'

const endpoint = () => CONFIG.endpoints.google

function toGoogleLang(tag) {
  if (tag === 'auto') return 'auto'
  if (tag === 'zh-Hans') return 'zh-CN'
  if (tag === 'zh-Hant') return 'zh-TW'
  return tag.split('-')[0]
}

function pickTranslation(json) {
  if (typeof json === 'string') return { text: json }
  if (!Array.isArray(json)) return null
  if (typeof json[0] === 'string') return { text: json[0] }
  const first = json[0]
  if (Array.isArray(first)) {
    if (typeof first[0] === 'string') return { text: first[0], detectedSourceLanguage: first[1] }
    if (Array.isArray(first[0])) {
      const parts = first.filter((p) => Array.isArray(p) && typeof p[0] === 'string').map((p) => p[0])
      if (parts.length) return { text: parts.join(''), detectedSourceLanguage: first[0][1] }
    }
  }
  return null
}

export const google = {
  id: 'google',
  kind: 'mt',
  label: 'Google 翻译',
  vendor: 'Google',
  aliases: ['g', 'gt', 'googleapis', 'googletranslate'],
  supports: { batch: false, html: false, autoDetect: true },
  defaultChunkChars: () => CONFIG.mtChunkChars,

  async translateBatch({ texts, source, target, signal }) {
    const results = []
    for (const text of texts) {
      const url =
        `${endpoint()}?client=gtx&sl=${encodeURIComponent(toGoogleLang(source))}` +
        `&tl=${encodeURIComponent(toGoogleLang(target))}&dt=t`
      const response = await upstreamFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: new URLSearchParams({ q: text }).toString(),
        channel: this.id,
        signal,
      })
      const json = await readJson(response, this.id)
      const picked = pickTranslation(json)
      if (!picked || typeof picked.text !== 'string') {
        throw new UpstreamError('Google 翻译返回格式异常', { channel: this.id, code: 'upstream_bad_response' })
      }
      results.push({ text: picked.text, detectedSourceLanguage: picked.detectedSourceLanguage })
    }
    return results
  },
}
