import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, normalize } from 'node:path'

import { ALL_CHANNELS, getChannel, modelCatalog } from './src/channels/index.js'
import { CONFIG } from './src/config.js'
import { listBilibiliModels } from './src/channels/bilibili.js'

import { healthSnapshot } from './src/health.js'
import { DEEPL_LANGUAGES } from './src/langs.js'
import { log } from './src/logger.js'
import { handleLanguages, handleTranslate, handleUsage, isTranslateShaped, resolveChannelForRequest } from './src/routes/deepl.js'
import { handleChatCompletions, handleCompletions, handleModels } from './src/routes/openai.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(__dirname, 'public')

class BodyTooLargeError extends Error {
  constructor() {
    super('请求体过大')
    this.statusCode = 413
  }
}

class Responder {
  constructor(res) {
    this.res = res
    this.statusCode = 200
    this.headers = {}
  }

  status(code) {
    this.statusCode = code
    return this
  }

  set(name, value) {
    this.headers[name] = value
    return this
  }

  get writableEnded() {
    return this.res.writableEnded
  }

  get headersSent() {
    return this.res.headersSent
  }

  get committed() {
    return this.res.headersSent || this.res.writableEnded
  }

  baseHeaders() {
    return {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Type',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...this.headers,
    }
  }

  json(payload, statusCode) {
    if (this.committed) {
      this.res.end()
      return
    }
    const code = statusCode || this.statusCode
    const body = JSON.stringify(payload)
    this.res.writeHead(code, {
      ...this.baseHeaders(),
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    })
    this.res.end(body)
  }

  text(body, statusCode, contentType = 'text/plain; charset=utf-8') {
    if (this.committed) {
      this.res.end()
      return
    }
    const code = statusCode || this.statusCode
    this.res.writeHead(code, {
      ...this.baseHeaders(),
      'Content-Type': contentType,
      'Content-Length': Buffer.byteLength(body),
    })
    this.res.end(body)
  }

  html(body, statusCode) {
    this.text(body, statusCode, 'text/html; charset=utf-8')
  }

  sse() {
    if (this.committed) return
    this.res.writeHead(200, {
      ...this.baseHeaders(),
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Content-Type': 'text/event-stream; charset=utf-8',
    })
  }

  write(chunk) {
    if (!this.res.writableEnded) this.res.write(chunk)
  }

  end() {
    if (!this.res.writableEnded) this.res.end()
  }
}

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new BodyTooLargeError()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseBody(raw, contentType, query) {
  const type = (contentType || '').toLowerCase()
  const text = raw.toString('utf8')
  if (!text.trim()) {
    return { json: null, form: new URLSearchParams(query?.toString() || '') }
  }
  if (type.includes('application/x-www-form-urlencoded')) {
    return { json: null, form: new URLSearchParams(text) }
  }
  if (type.includes('multipart/form-data')) {
    return { json: null, form: null, unsupported: 'multipart' }
  }
  try {
    return { json: JSON.parse(text), form: null }
  } catch {
    if (/^[\w.%-]+=.*/s.test(text) && !text.trimStart().startsWith('{')) {
      return { json: null, form: new URLSearchParams(text) }
    }
    return { json: null, form: null, invalidJson: true }
  }
}

function isAuthorized(ctx) {
  if (!CONFIG.accessToken) return true
  const authorization = ctx.headers.authorization || ''
  const token = authorization.replace(/^(Bearer|DeepL-Auth-Key)\s+/i, '').trim()
  if (token && token === CONFIG.accessToken) return true
  if (ctx.headers['x-api-key'] === CONFIG.accessToken) return true
  const queryToken = ctx.query.get('token') || ctx.query.get('access_token') || ctx.query.get('key')
  return queryToken === CONFIG.accessToken
}

function matchTranslatePath(pathname) {
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 0) return { matched: false }
  let version = null
  if (/^v\d+$/i.test(parts[0]) && parts.length > 1) version = parts.shift().toLowerCase()
  if (parts[0]?.toLowerCase() === 'translate') {
    const channel = parts[1] ? getChannel(parts[1]) : null
    return { matched: true, version, channel }
  }
  if (parts.length >= 2 && parts[parts.length - 1].toLowerCase() === 'translate') {
    const channel = getChannel(parts[0])
    if (channel) return { matched: true, version, channel }
  }
  if (parts.length === 1) {
    const channel = getChannel(parts[0])
    if (channel && channel.kind === 'mt') return { matched: true, version, channel }
  }
  return { matched: false }
}

async function demoMeta() {
  const llmModels = await listBilibiliModels().catch(() => [])
  return {
    name: 'relay-translate',
    version: '1.0.0',
    default_mt_channel: CONFIG.defaultMtChannel,
    default_llm_channel: CONFIG.defaultLlmChannel,
    fallback: CONFIG.fallback,
    auth_required: Boolean(CONFIG.accessToken),
    max_chars_per_request: CONFIG.maxCharsPerRequest,
    channels: ALL_CHANNELS.filter((channel) => !channel.available || channel.available()).map((channel) => ({
      id: channel.id,
      kind: channel.kind,
      label: channel.label,
      vendor: channel.vendor,
      aliases: channel.aliases || [],
      html: Boolean(channel.supports?.html),
      batch: Boolean(channel.supports?.batch),
      model: channel.model,
    })),
    models: modelCatalog(),

    llm_models: llmModels.map((model) => ({
      id: model.id,
      owned_by: model.owned_by,
      context_length: model.context_length,
      max_tokens: model.max_tokens,
    })),
    languages: DEEPL_LANGUAGES,
    health: healthSnapshot(),
  }
}

async function serveDemo(res, pathname) {
  const file = pathname === '/' || pathname === '/index.html' ? 'index.html' : pathname.replace(/^\//, '')
  const safe = normalize(file).replace(/^(\.\.[/\\])+/, '')
  const full = join(PUBLIC_DIR, safe)
  if (!full.startsWith(PUBLIC_DIR)) {
    res.text('Not Found', 404)
    return
  }
  try {
    const body = await readFile(full)
    const ext = full.split('.').pop()?.toLowerCase()
    const types = {
      html: 'text/html; charset=utf-8',
      css: 'text/css; charset=utf-8',
      js: 'text/javascript; charset=utf-8',
      svg: 'image/svg+xml',
      png: 'image/png',
      ico: 'image/x-icon',
      json: 'application/json; charset=utf-8',
    }
    res.set('Referrer-Policy', 'no-referrer')
    res.set('X-Frame-Options', 'DENY')
    res.text(body.toString('utf8'), 200, types[ext] || 'application/octet-stream')
  } catch {
    res.text('Not Found', 404)
  }
}

const server = createServer(async (rawReq, rawRes) => {
  const startedAt = Date.now()
  const res = new Responder(rawRes)
  const controller = new AbortController()
  rawReq.on('aborted', () => controller.abort())

  rawReq.on('error', () => controller.abort())
  rawRes.on('error', () => controller.abort())
  rawRes.on('close', () => {
    if (!rawRes.writableEnded) controller.abort()
  })

  let ctx
  try {
    const url = new URL(rawReq.url || '/', `http://${rawReq.headers.host || 'localhost'}`)
    const pathname = decodeURIComponent(url.pathname)
    const method = (rawReq.method || 'GET').toUpperCase()

    if (method === 'OPTIONS') {
      rawRes.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':
          rawReq.headers['access-control-request-headers'] || 'Content-Type, Authorization, X-API-Key, X-Channel',
        'Access-Control-Max-Age': '86400',
        'Content-Length': '0',
      })
      rawRes.end()
      return
    }

    ctx = {
      method,
      pathname,
      query: url.searchParams,
      headers: rawReq.headers,
      json: null,
      form: null,
      signal: controller.signal,
      ip: undefined,
    }

    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      await serveDemo(res, '/')
      return
    }
    if (method === 'GET' && (pathname === '/healthz' || pathname === '/health' || pathname === '/readyz')) {
      res.json({ status: 'ok', uptime_s: Math.round(process.uptime()) })
      return
    }
    if (method === 'GET' && (pathname === '/favicon.ico' || pathname === '/favicon.svg')) {
      res.set('Content-Type', 'image/svg+xml')
      res.text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="50" font-size="48">🌐</text></svg>',
        200,
        'image/svg+xml',
      )
      return
    }
    if (method === 'GET' && pathname === '/api/meta') {
      res.json(await demoMeta())
      return
    }

    const rawBody = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readBody(rawReq, CONFIG.maxBodyBytes)
    const parsed = parseBody(rawBody, rawReq.headers['content-type'], url.searchParams)
    if (parsed.unsupported) {
      res.status(415).json({ code: 415, error: 'unsupported_media_type', message: '不支持 multipart/form-data' })
      return
    }
    ctx.json = parsed.json
    ctx.form = parsed.form

    if (!isAuthorized(ctx)) {
      res.status(401).json({
        code: 401,
        error: 'unauthorized',
        message: '需要有效的访问令牌（Authorization: Bearer <token>）',
      })
      return
    }

    if (method === 'GET' && (pathname === '/v1/models' || pathname === '/models')) {
      await handleModels(ctx, res)
      return
    }
    if (
      method === 'POST' &&
      ['/v1/chat/completions', '/chat/completions', '/v1/completions', '/completions'].includes(pathname)
    ) {
      if (pathname.includes('/chat/')) await handleChatCompletions(ctx, res)
      else await handleCompletions(ctx, res)
      return
    }

    if (method === 'GET' && (pathname === '/v1/languages' || pathname === '/languages')) {
      handleLanguages(ctx, res)
      return
    }
    if (method === 'GET' && (pathname === '/v1/usage' || pathname === '/v2/usage' || pathname === '/usage')) {
      handleUsage(ctx, res)
      return
    }

    const route = matchTranslatePath(pathname)
    if (route.matched && (method === 'POST' || method === 'GET')) {
      await handleTranslate(ctx, res, { pathChannel: route.channel?.id })
      return
    }

    if (method === 'POST' && (pathname === '/' || pathname === '')) {
      if (isTranslateShaped(ctx)) {
        await handleTranslate(ctx, res, { pathChannel: resolveChannelForRequest(ctx)?.id })
        return
      }
    }

    res.status(404).json({
      code: 404,
      error: 'not_found',
      message: `未知路径 ${pathname}`,
      hint: '试试 /translate 或 /v1/chat/completions',
    })
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      if (!rawRes.writableEnded) {
        res.status(413).json({ code: 413, error: 'payload_too_large', message: '请求体过大' })
      }
      return
    }
    log.error('server', 'unhandled_error', { reason: error?.name })
    if (!rawRes.headersSent && !rawRes.writableEnded) {
      res.status(500).json({ code: 500, error: 'internal_error', message: '服务器内部错误' })
    } else if (!rawRes.writableEnded) {
      rawRes.end()
    }
  } finally {
    if (CONFIG.logLevel !== 'none' && ctx) {
      log.info('http', 'request', {
        method: ctx.method,
        path: ctx.pathname,
        status: rawRes.statusCode,
        ms: Date.now() - startedAt,
      })
    }
  }
})

server.headersTimeout = 65_000
server.requestTimeout = 120_000
server.keepAliveTimeout = 30_000

server.listen(CONFIG.port, CONFIG.host, () => {
  const channels = ALL_CHANNELS.filter((channel) => !channel.available || channel.available())
    .map((channel) => `${channel.id}(${channel.kind})`)
    .join(', ')
  log.info('server', `listen http://${CONFIG.host}:${CONFIG.port}`, { channels })
  if (CONFIG.accessToken) log.info('server', '访问令牌已启用')

  listBilibiliModels()
    .then((models) => log.info('server', 'llm_models_ready', { count: models.length, default: models[0]?.id }))
    .catch(() => {})
})

function shutdown(signal) {
  log.info('server', `收到 ${signal}，准备退出`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
