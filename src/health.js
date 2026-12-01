import { log } from './logger.js'

const state = new Map()
const BASE_COOLDOWN_MS = 60_000
const MAX_COOLDOWN_MS = 10 * 60_000

function entry(id) {
  let item = state.get(id)
  if (!item) {
    item = { failures: 0, openUntil: 0 }
    state.set(id, item)
  }
  return item
}

export function recordSuccess(id) {
  const item = entry(id)
  if (item.failures > 0 || item.openUntil > 0) {
    log.info('health', 'channel_recovered', { channel: id })
  }
  item.failures = 0
  item.openUntil = 0
}

export function recordFailure(id, reason) {
  const item = entry(id)
  item.failures = Math.min(item.failures + 1, 6)
  const cooldown = Math.min(BASE_COOLDOWN_MS * 2 ** (item.failures - 1), MAX_COOLDOWN_MS)
  item.openUntil = Date.now() + cooldown
  log.warn('health', 'channel_degraded', { channel: id, cooldown_s: Math.round(cooldown / 1000), reason })
}

export function isHealthy(id) {
  const item = state.get(id)
  if (!item) return true
  return Date.now() >= item.openUntil
}

export function healthSnapshot() {
  const out = {}
  for (const [id, item] of state.entries()) {
    out[id] = {
      healthy: Date.now() >= item.openUntil,
      failures: item.failures,
      retry_in_ms: Math.max(0, item.openUntil - Date.now()),
    }
  }
  return out
}
