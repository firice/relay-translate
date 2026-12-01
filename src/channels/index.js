import { CONFIG, PREFIX_LLM, PREFIX_MT } from '../config.js'
import { bilibili } from './bilibili.js'
import { google } from './google.js'
import { microsoft } from './microsoft.js'
import { upstream } from './upstream.js'
import { volcengine } from './volcengine.js'

export const ALL_CHANNELS = [microsoft, google, volcengine, bilibili, upstream]

export function listChannels({ includeUnavailable = false } = {}) {
  return ALL_CHANNELS.filter((channel) => includeUnavailable || !channel.available || channel.available())
}

export function getChannel(id) {
  if (!id) return undefined
  const key = String(id).trim().toLowerCase()
  return ALL_CHANNELS.find(
    (channel) => channel.id === key || (channel.aliases || []).includes(key),
  )
}

export function defaultMtChannel() {
  return getChannel(CONFIG.defaultMtChannel) || microsoft
}

export function defaultLlmChannel() {
  const channel = getChannel(CONFIG.defaultLlmChannel)
  if (channel && channel.kind === 'llm') return channel
  return bilibili
}

export function fallbackChain(primary) {
  if (!CONFIG.fallback) return []
  const out = []
  for (const id of CONFIG.fallbackOrder) {
    const channel = getChannel(id)
    if (!channel) continue
    if (channel.available && !channel.available()) continue
    if (primary && channel.id === primary.id) continue
    if (out.includes(channel)) continue
    out.push(channel)
  }
  return out
}

function upstreamModel(suffix) {
  return suffix && /^index-/i.test(suffix) ? suffix : undefined
}

export function parseModel(model) {
  const raw = typeof model === 'string' ? model.trim() : ''
  if (!raw) {
    return { channel: defaultMtChannel(), kind: 'mt', suffix: '', isExplicit: false, raw }
  }
  const slash = raw.indexOf('/')
  const head = (slash > 0 ? raw.slice(0, slash) : raw).toLowerCase()
  const suffix = slash > 0 ? raw.slice(slash + 1) : ''

  if (head === 'auto' || raw.toLowerCase() === 'auto') {
    const channel = defaultMtChannel()
    return { channel, kind: 'mt', suffix, isExplicit: false, raw }
  }
  if (head === PREFIX_MT) {
    return { channel: defaultMtChannel(), kind: 'mt', suffix, isExplicit: false, raw }
  }
  if (head === PREFIX_LLM) {
    return { channel: defaultLlmChannel(), kind: 'llm', suffix, isExplicit: false, raw }
  }
  const channel = getChannel(head)
  if (channel && (!channel.available || channel.available())) {
    return { channel, kind: channel.kind, suffix, isExplicit: true, model: upstreamModel(suffix), raw }
  }

  if (/^index-/i.test(raw)) {
    return { channel: defaultLlmChannel(), kind: 'llm', suffix: raw, isExplicit: true, model: raw, raw }
  }

  return { channel: defaultLlmChannel(), kind: 'llm', suffix: raw, isExplicit: false, raw }
}

export function modelCatalog() {
  const models = []
  for (const channel of listChannels()) {
    if (channel.kind === 'mt') {
      models.push({
        id: `${channel.id}/mt`,
        channel: channel.id,
        kind: 'mt',
        label: channel.label,
        vendor: channel.vendor,
        supports: channel.supports,
      })
    } else {
      models.push({
        id: `${channel.id}/llm`,
        channel: channel.id,
        kind: 'llm',
        label: channel.label,
        vendor: channel.vendor,
        supports: channel.supports,
      })
    }
  }
  models.push({ id: 'auto', channel: defaultMtChannel().id, kind: 'mt', label: '默认渠道', vendor: 'Auto', supports: {} })
  if (CONFIG.upstream.model) {
    models.push({
      id: `upstream/${CONFIG.upstream.model}`,
      channel: 'upstream',
      kind: 'llm',
      label: `自建模型 ${CONFIG.upstream.model}`,
      vendor: 'Custom',
      supports: {},
    })
  }
  return models
}
