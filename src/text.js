const SENTENCE_ENDS = '。！？!?…;；\n'
const SOFT_BREAKS = ' ,，、'

export function splitIntoChunks(text, maxChars, options = {}) {
  const limit = Math.max(64, Number(maxChars) || 1000)
  if (!text) return []
  if (text.length <= limit) return [text]

  const protectHtml = options.protectHtml === true
  const out = []
  let rest = text

  while (rest.length > limit) {
    let cut = -1
    let soft = -1
    const floor = Math.max(1, Math.floor(limit * 0.5))
    for (let i = limit; i >= floor; i--) {
      const ch = rest[i]
      if (ch === undefined) continue
      if (SENTENCE_ENDS.includes(ch)) {
        cut = i + 1
        break
      }
      if (soft < 0 && SOFT_BREAKS.includes(ch)) soft = i + 1
    }
    if (cut < 0) cut = soft > 0 ? soft : limit
    if (protectHtml) cut = avoidTagSplit(rest, cut)
    if (cut <= 0) cut = limit
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  if (rest) out.push(rest)
  return out
}

function avoidTagSplit(text, cut) {
  const lastOpen = text.lastIndexOf('<', cut - 1)
  if (lastOpen < 0) return cut
  const lastClose = text.lastIndexOf('>', cut - 1)
  if (lastClose > lastOpen) return cut
  return lastOpen > 0 ? lastOpen : cut
}

export const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->/
const HTML_TOKEN_RE = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|<(?:br|hr|img|input|meta|link|wbr)\b[^>]*>/gi

export function looksLikeHtml(text) {
  return typeof text === 'string' && HTML_TAG_RE.test(text)
}

export function segmentHtml(html) {
  const segments = []
  let last = 0
  HTML_TOKEN_RE.lastIndex = 0
  let match
  while ((match = HTML_TOKEN_RE.exec(html)) !== null) {
    if (match.index > last) {
      segments.push({ html: false, text: html.slice(last, match.index) })
    }
    segments.push({ html: true, text: match[0] })
    last = match.index + match[0].length
  }
  if (last < html.length) segments.push({ html: false, text: html.slice(last) })
  return segments
}

export function isTranslatableSegment(text) {
  if (!text) return false
  const trimmed = text.trim()
  if (!trimmed) return false
  return /[\p{L}\p{N}]/u.test(trimmed) && /[\p{L}]/u.test(trimmed)
}

export function escapeForEngine(text) {
  if (!/[<&"']/.test(text)) return text
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function decodeEntities(text) {
  if (!text || !/[&]/.test(text)) return text
  return text
    .replace(/&#(\d{1,7});/g, (_, d) => safeCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function safeCodePoint(code) {
  try {
    return String.fromCodePoint(code)
  } catch {
    return ''
  }
}

export function stripThinking(text) {
  if (!text) return text
  return text
    .replace(/<\|?think\|?>[\s\S]*?<\|?\/?think\|?>/gi, '')
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .trim()
}

export function looksUntranslated(source, result, target) {
  if (typeof source !== 'string' || typeof result !== 'string') return false
  const a = source.trim()
  const b = result.trim()
  if (!a || !b) return false

  const CJK = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/
  const targetIsCjk = /^(zh|ja|ko)/i.test(target || '')
  const sourceHasCjk = CJK.test(a)
  const sourceHasLatin = /[A-Za-z]{4,}/.test(a)
  const resultHasCjk = CJK.test(b)

  if (targetIsCjk && sourceHasLatin && !resultHasCjk) return true

  if (!targetIsCjk && sourceHasCjk && b === a) return true

  return false
}

export function charCount(text) {
  if (!text) return 0
  let n = 0
  for (const _ of text) n++
  return n
}

export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  if (items.length === 0) return results
  const size = Math.max(1, Math.min(limit || 1, items.length))
  let cursor = 0
  const runners = Array.from({ length: size }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}
