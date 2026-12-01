import { defaultMtChannel, getChannel, parseModel } from '../channels/index.js'
import { CONFIG } from '../config.js'
import { DEEPL_LANGUAGES, LanguageError, normalizeLang, toDeepLLabel } from '../langs.js'
import { log } from '../logger.js'
import { translateTexts } from '../translate.js'

const CHANNEL_PARAM_NAMES = ['channel', 'vendor', 'engine', 'provider', 'service']
const CHANNEL_HEADERS = ['x-channel', 'x-translate-channel', 'x-deeplx-channel']

function pickParam(ctx, names) {
  for (const name of names) {
    if (ctx.query && ctx.query.has(name)) return ctx.query.get(name)
    if (ctx.json && ctx.json[name] !== undefined && ctx.json[name] !== null) return ctx.json[name]
    if (ctx.form && ctx.form.has(name)) return ctx.form.get(name)
  }
  return undefined
}

function collectTexts(ctx) {
  const fromQuery = ctx.query?.getAll('text')
  if (fromQuery && fromQuery.length > 0) return fromQuery
  if (ctx.form) {
    const list = ctx.form.getAll('text')
    if (list.length > 0) return list
    const bracketed = ctx.form.getAll('text[]')
    if (bracketed.length > 0) return bracketed
  }
  const body = ctx.json
  if (body && typeof body === 'object') {
    if (Array.isArray(body.text)) return body.text.map(String)
    if (typeof body.text === 'string') return [body.text]
    if (Array.isArray(body.texts)) return body.texts.map(String)
    if (typeof body.q === 'string') return [body.q]
    if (Array.isArray(body.q)) return body.q.map(String)
  }
  return []
}

export function resolveChannelForRequest(ctx, pathChannel) {
  const candidates = []
  if (pathChannel) candidates.push(pathChannel)
  const paramChannel = pickParam(ctx, CHANNEL_PARAM_NAMES)
  if (paramChannel) candidates.push(paramChannel)
  for (const header of CHANNEL_HEADERS) {
    const value = ctx.headers?.[header]
    if (value) candidates.push(Array.isArray(value) ? value[0] : value)
  }
  const model = pickParam(ctx, ['model'])
  if (model) {
    const parsed = parseModel(String(model))
    if (parsed.channel) return { channel: parsed.channel, explicit: parsed.isExplicit, model: parsed.model }
  }
  for (const candidate of candidates) {
    const channel = getChannel(candidate)

    if (channel && (!channel.available || channel.available())) return { channel, explicit: true }
  }
  return { channel: defaultMtChannel(), explicit: false }
}

function buildResponse({ translations, channel, requested, elapsedMs, source }) {
  const texts = translations.map((item) => item.text)
  const detected = translations.find((item) => item.detectedSourceLanguage)?.detectedSourceLanguage
  const detectedLabel = toDeepLLabel(detected) || (source !== 'auto' ? toDeepLLabel(source) : undefined)
  const payload = {
    code: 200,
    message: 'ok',
    data: texts.length === 1 ? texts[0] : texts.join('\n'),
    translations: translations.map((item) => {
      const entry = { text: item.text }
      const label = toDeepLLabel(item.detectedSourceLanguage) || detectedLabel
      if (label) entry.detected_source_language = label
      return entry
    }),
    provider: channel.id,
    requested_provider: requested.id,
    elapsed_ms: elapsedMs,
  }
  return payload
}

export function isTranslateShaped(ctx) {
  const texts = collectTexts(ctx)
  return texts.length > 0
}

export async function handleTranslate(ctx, res, { pathChannel } = {}) {
  const startedAt = Date.now()
  const texts = collectTexts(ctx)
  if (texts.length === 0) {
    res.status(400).json({ code: 400, error: 'invalid_request', message: '缺少 text 参数' })
    return
  }

  const totalChars = texts.reduce((sum, text) => sum + (text ? text.length : 0), 0)
  if (CONFIG.maxCharsPerRequest > 0 && totalChars > CONFIG.maxCharsPerRequest) {
    res.status(413).json({
      code: 413,
      error: 'text_too_long',
      message: `单次请求最多 ${CONFIG.maxCharsPerRequest} 字符，当前 ${totalChars}`,
    })
    return
  }

  let source
  let target
  try {
    const rawSource = pickParam(ctx, ['source_lang', 'source', 'sourceLanguage', 'sl', 'from']) ?? CONFIG.defaultSourceLang
    const rawTarget = pickParam(ctx, ['target_lang', 'target', 'targetLanguage', 'tl', 'to']) ?? CONFIG.defaultTargetLang
    source = normalizeLang(String(rawSource))
    target = normalizeLang(String(rawTarget))
  } catch (error) {
    const statusCode = error instanceof LanguageError ? 400 : 500
    res.status(statusCode).json({ code: statusCode, error: 'invalid_language', message: error.message })
    return
  }

  const tagHandling = String(pickParam(ctx, ['tag_handling', 'tagHandling']) || '').toLowerCase()

  const htmlMode = String(pickParam(ctx, ['html_mode', 'htmlMode']) || '').toLowerCase() || undefined
  const resolved = resolveChannelForRequest(ctx, pathChannel)

  try {
    const result = await translateTexts({
      texts,
      source,
      target,
      channel: resolved.channel,
      explicitChannel: resolved.explicit,
      html: tagHandling === 'html',
      htmlMode,
      model: resolved.model,
      signal: ctx.signal,
    })
    const payload = buildResponse({
      translations: result.translations,
      channel: result.channel,
      requested: result.requestedChannel,
      elapsedMs: Date.now() - startedAt,
      source,
    })
    if (result.attempted?.length) payload.fallback = result.attempted
    res.json(payload)
  } catch (error) {
    log.error('deepl', 'translate_failed', { requests: texts.length })
    res.status(error.statusCode || 502).json({
      code: error.statusCode || 502,
      error: 'translation_failed',
      message: error.message || '翻译失败',
      attempted: error.attempted,
    })
  }
}

export function handleUsage(ctx, res) {
  res.json({ character_count: 0, character_limit: 500000000 })
}

export function handleLanguages(ctx, res) {
  const type = String(ctx.query?.get('type') || 'target').toLowerCase()
  const languages = DEEPL_LANGUAGES.filter((item) => {
    if (type === 'source') return !['ZH-HANT'].includes(item.language)
    return !['EN-GB', 'EN-US', 'PT-PT', 'PT-BR'].includes(item.language)
  })
  res.json(languages)
}
