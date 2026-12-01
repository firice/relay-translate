import { CONFIG } from './config.js'

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3, none: 99 }

function enabled(level) {
  return LEVELS[level] <= (LEVELS[CONFIG.logLevel] ?? LEVELS.info)
}

function line(level, scope, message, meta) {
  if (!enabled(level)) return
  const parts = [new Date().toISOString(), level.toUpperCase().padEnd(5), scope]
  if (message) parts.push(message)
  if (meta && CONFIG.logMeta) {
    const safe = {}
    for (const [k, v] of Object.entries(meta)) {
      if (v === undefined || v === null) continue

      if (typeof v === 'object') continue
      if (/text|body|content|prompt|query/i.test(k)) continue
      safe[k] = v
    }
    const kv = Object.entries(safe)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ')
    if (kv) parts.push(kv)
  }
  const out = parts.join(' ')
  if (level === 'error') console.error(out)
  else if (level === 'warn') console.warn(out)
  else console.log(out)
}

export const log = {
  debug: (scope, message, meta) => line('debug', scope, message, meta),
  info: (scope, message, meta) => line('info', scope, message, meta),
  warn: (scope, message, meta) => line('warn', scope, message, meta),
  error: (scope, message, meta) => line('error', scope, message, meta),
}
