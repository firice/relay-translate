import { CONFIG } from './config.js'
import { fallbackChain } from './channels/index.js'
import { isHealthy, recordFailure, recordSuccess } from './health.js'
import { log } from './logger.js'
import {
  isTranslatableSegment,
  looksLikeHtml,
  looksUntranslated,
  mapLimit,
  segmentHtml,
  splitIntoChunks,
} from './text.js'

function padSplit(text, maxChars) {
  return splitIntoChunks(text, maxChars).map((chunk) => {
    const lead = (chunk.match(/^\s*/) || [''])[0]
    const trail = (chunk.match(/\s*$/) || [''])[0]
    const core = chunk.slice(lead.length, chunk.length - trail.length)
    return { lead, core, trail }
  })
}

async function translateCores(channel, cores, ctx) {
  const out = new Array(cores.length)
  const jobs = []
  cores.forEach((core, index) => {
    if (typeof core === 'string' && core.trim() !== '') jobs.push({ index, core })
  })
  if (jobs.length === 0) return cores.slice()

  const call = async (texts) => {
    const results = await channel.translateBatch({ texts, ...ctx })
    if (!Array.isArray(results) || results.length !== texts.length) {
      throw new Error(`${channel.id} 返回条目数不匹配`)
    }
    return results
  }

  if (channel.supports?.batch) {
    const size = Math.max(1, channel.supports.maxBatch || 10)
    const groups = []
    for (let i = 0; i < jobs.length; i += size) groups.push(jobs.slice(i, i + size))
    const batchResults = await mapLimit(groups, CONFIG.concurrency, async (group) =>
      call(group.map((job) => job.core)),
    )
    batchResults.forEach((results, groupIndex) => {
      results.forEach((result, offset) => {
        const job = groups[groupIndex][offset]
        out[job.index] = result
      })
    })
  } else {
    const results = await mapLimit(jobs, CONFIG.concurrency, async (job) => call([job.core]))
    results.forEach((result, k) => {
      out[jobs[k].index] = result[0]
    })
  }

  return out.map((item, index) => item ?? { text: cores[index], detectedSourceLanguage: undefined })
}

async function translatePlainText(channel, text, ctx) {
  const maxChars = channel.defaultChunkChars ? channel.defaultChunkChars() : CONFIG.mtChunkChars
  const pieces = padSplit(text, maxChars)
  const translated = await translateCores(channel, pieces.map((p) => p.core), ctx)
  const out = pieces
    .map((piece, i) => piece.lead + (translated[i]?.text ?? piece.core) + piece.trail)
    .join('')
  const detected = translated.find((item) => item?.detectedSourceLanguage)?.detectedSourceLanguage
  return { text: out, detected }
}

async function translateHtmlText(channel, text, ctx) {
  const mode = ctx.htmlMode === 'raw' ? 'raw' : ctx.htmlMode === 'segments' ? 'segments' : channel.htmlMode || 'segments'
  if (mode === 'raw' && channel.supports?.html) {
    return translatePlainText(channel, text, { ...ctx, html: true })
  }

  const segments = segmentHtml(text)
  const indexes = []
  segments.forEach((segment, index) => {
    if (!segment.html && isTranslatableSegment(segment.text)) indexes.push(index)
  })
  if (indexes.length === 0) return { text, detected: undefined }

  const pieces = indexes.map((index) => {
    const raw = segments[index].text
    const lead = (raw.match(/^\s*/) || [''])[0]
    const trail = (raw.match(/\s*$/) || [''])[0]
    return { lead, trail, core: raw.slice(lead.length, raw.length - trail.length) }
  })
  const translated = await translateCores(channel, pieces.map((p) => p.core), ctx)
  indexes.forEach((segmentIndex, k) => {
    const piece = pieces[k]
    segments[segmentIndex].text = piece.lead + (translated[k]?.text ?? piece.core) + piece.trail
  })
  const detected = translated.find((item) => item?.detectedSourceLanguage)?.detectedSourceLanguage
  return { text: segments.map((segment) => segment.text).join(''), detected }
}

export async function runChannel(channel, { texts, source, target, html = false, htmlMode, signal, model }) {
  const results = await mapLimit(texts, CONFIG.concurrency, async (text) => {
    if (typeof text !== 'string' || text === '') return { text: text ?? '', detectedSourceLanguage: undefined }
    if (source !== 'auto' && source === target) return { text, detectedSourceLanguage: source }
    const isHtml = html || looksLikeHtml(text)
    const result = isHtml
      ? await translateHtmlText(channel, text, { source, target, htmlMode, signal, model })
      : await translatePlainText(channel, text, { source, target, html: false, signal, model })
    if (typeof result?.text !== 'string' || result.text.trim() === '') {
      throw new Error(`${channel.id} 返回空译文`)
    }
    return {
      text: result.text,
      detectedSourceLanguage: result.detected,
      noop: looksUntranslated(text, result.text, target),
    }
  })
  return results
}

export async function translateTexts({ texts, source, target, channel, html, htmlMode, signal, model, explicitChannel = false }) {
  const requested = channel

  const chain = fallbackChain(channel)
  const healthyFallbacks = chain.filter((item) => isHealthy(item.id))
  const degradedFallbacks = chain.filter((item) => !isHealthy(item.id))
  const primaryFirst = explicitChannel || isHealthy(channel.id)
  const candidates = primaryFirst
    ? [channel, ...healthyFallbacks, ...degradedFallbacks]
    : [...healthyFallbacks, channel, ...degradedFallbacks]
  const attempted = []
  let lastError
  let soft

  for (const candidate of candidates) {
    if (signal?.aborted) throw new Error('客户端已取消请求')
    const startedAt = Date.now()
    try {
      const translations = await runChannel(candidate, { texts, source, target, html, htmlMode, signal, model })
      const elapsedMs = Date.now() - startedAt

      if (translations.length > 0 && translations.every((item) => item.noop)) {
        soft = { translations, channel: candidate, requestedChannel: requested, attempted: [...attempted], elapsedMs }
        attempted.push({ channel: candidate.id, message: '上游未实际翻译' })
        recordFailure(candidate.id, 'noop')
        continue
      }
      recordSuccess(candidate.id)
      if (attempted.length > 0) {
        log.info('translate', 'fallback_ok', { channel: candidate.id, ms: elapsedMs, tries: attempted.length + 1 })
      } else {
        log.info('translate', 'ok', { channel: candidate.id, ms: elapsedMs, items: texts.length })
      }
      return {
        translations,
        channel: candidate,
        requestedChannel: requested,
        attempted,
        elapsedMs,
      }
    } catch (error) {
      lastError = error
      attempted.push({ channel: candidate.id, message: String(error?.message || error).slice(0, 160) })
      log.warn('translate', 'channel_failed', { channel: candidate.id, reason: error?.code || error?.name })

      if (!signal?.aborted) recordFailure(candidate.id, error?.code || error?.name || 'error')
      if (signal?.aborted) break
    }
  }
  if (soft) {
    log.warn('translate', 'returned_untranslated', { channel: soft.channel.id })
    return soft
  }
  const error = lastError || new Error('没有可用的翻译渠道')
  error.attempted = attempted
  throw error
}
