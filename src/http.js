import { CONFIG } from './config.js'
import { log } from './logger.js'

export class UpstreamError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'UpstreamError'
    this.statusCode = options.statusCode || 502
    this.code = options.code || 'upstream_error'
    this.channel = options.channel
    this.detail = options.detail
  }
}

export function anySignal(signals) {
  const list = signals.filter(Boolean)
  if (list.length === 0) return undefined
  if (list.length === 1) return list[0]
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(list)
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  for (const s of list) {
    if (s.aborted) {
      controller.abort()
      break
    }
    s.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function upstreamFetch(url, options = {}) {
  const {
    method = 'POST',
    headers = {},
    body,
    timeoutMs = CONFIG.timeoutMs,
    retries = CONFIG.retries,
    signal,
    channel = 'unknown',
    accept = 'application/json',
  } = options

  const safeHeaders = {
    Accept: accept,
    'User-Agent': headers['User-Agent'] || CONFIG.egressUserAgent,
  }
  if (body !== undefined) {
    safeHeaders['Content-Type'] = headers['Content-Type'] || 'application/json; charset=utf-8'
  }

  for (const [key, value] of Object.entries(headers)) {
    if (['Accept', 'User-Agent', 'Content-Type'].includes(key)) continue
    if (!/^[A-Za-z-]+$/.test(key)) continue
    safeHeaders[key] = value
  }

  let lastError
  const attempts = Math.max(1, retries + 1)
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const merged = anySignal([signal, timeoutSignal])
    const startedAt = Date.now()
    try {
      const response = await fetch(url, {
        method,
        headers: safeHeaders,
        body,
        signal: merged,
        redirect: 'follow',

        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
      const elapsedMs = Date.now() - startedAt
      if (response.ok) {
        log.debug('upstream', 'ok', { channel, status: response.status, ms: elapsedMs })
        return response
      }

      const retryable = response.status >= 500 || response.status === 408 || response.status === 429
      const excerpt = await response.text().catch(() => '')
      lastError = new UpstreamError(`上游返回 HTTP ${response.status}`, {
        channel,
        statusCode: response.status === 429 ? 429 : 502,
        detail: excerpt.slice(0, 200),
      })
      log.warn('upstream', 'http_error', { channel, status: response.status, ms: elapsedMs })
      if (!retryable || attempt === attempts) break
    } catch (error) {
      const elapsedMs = Date.now() - startedAt
      const aborted = error?.name === 'AbortError' || error?.name === 'TimeoutError'
      lastError = new UpstreamError(aborted ? '上游请求超时' : `上游请求失败: ${error?.message || error}`, {
        channel,
        statusCode: aborted ? 504 : 502,
        code: aborted ? 'upstream_timeout' : 'upstream_unreachable',
      })
      log.warn('upstream', aborted ? 'timeout' : 'network_error', { channel, ms: elapsedMs })
      if (signal?.aborted) break
      if (attempt === attempts) break
    }
    await sleep(150 * attempt)
  }
  throw lastError
}

export async function readJson(response, channel) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new UpstreamError('上游返回了非 JSON 响应', {
      channel,
      code: 'upstream_bad_response',
      detail: text.slice(0, 160),
    })
  }
}
