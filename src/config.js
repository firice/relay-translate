function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback
  return !['0', 'false', 'no', 'off'].includes(String(value).toLowerCase())
}

export const CONFIG = {
  host: process.env.HOST || '0.0.0.0',
  port: num(process.env.PORT, 3100),

  accessToken: (process.env.ACCESS_TOKEN || '').trim(),

  defaultMtChannel: (process.env.DEFAULT_MT_CHANNEL || 'microsoft').trim().toLowerCase(),

  defaultLlmChannel: (process.env.DEFAULT_LLM_CHANNEL || 'bilibili').trim().toLowerCase(),

  bilibiliModel: (process.env.BILIBILI_MODEL || '').trim(),

  modelsCacheMs: num(process.env.MODELS_CACHE_MS, 10 * 60_000),

  fallback: bool(process.env.FALLBACK, true),
  fallbackOrder: (process.env.FALLBACK_ORDER || 'microsoft,volcengine,google,bilibili')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),

  defaultSourceLang: process.env.DEFAULT_SOURCE_LANG || 'auto',
  defaultTargetLang: process.env.DEFAULT_TARGET_LANG || 'zh-Hans',

  timeoutMs: num(process.env.UPSTREAM_TIMEOUT_MS, 30000),
  llmTimeoutMs: num(process.env.UPSTREAM_LLM_TIMEOUT_MS, 60000),
  retries: num(process.env.UPSTREAM_RETRIES, 1),

  mtChunkChars: num(process.env.MT_CHUNK_CHARS, 1500),
  llmChunkChars: num(process.env.LLM_CHUNK_CHARS, 900),

  concurrency: num(process.env.CONCURRENCY, 4),

  maxCharsPerRequest: num(process.env.MAX_CHARS_PER_REQUEST, 60000),

  maxBodyBytes: num(process.env.MAX_BODY_BYTES, 4 * 1024 * 1024),

  egressUserAgent:
    process.env.EGRESS_USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',

  egressUserAgentBilibili: process.env.EGRESS_USER_AGENT_BILIBILI || 'relay-translate',

  endpoints: {
    microsoft: process.env.MICROSOFT_ENDPOINT || 'https://edge.microsoft.com/translate/translatetext',
    google: process.env.GOOGLE_ENDPOINT || 'https://translate.googleapis.com/translate_a/t',
    volcengine: process.env.VOLCENGINE_ENDPOINT || 'https://translate.volcengine.com/crx/translate/v1/',
    bilibili:
      process.env.BILIBILI_ENDPOINT || 'https://index-translate.bilibili.com/v1/chat/completions',
  },

  logLevel: (process.env.LOG_LEVEL || 'info').trim().toLowerCase(),

  logMeta: bool(process.env.LOG_META, true),

  upstream: {
    baseUrl: (process.env.UPSTREAM_OPENAI_BASE_URL || '').trim().replace(/\/+$/, ''),
    apiKey: (process.env.UPSTREAM_OPENAI_API_KEY || '').trim(),
    model: (process.env.UPSTREAM_OPENAI_MODEL || '').trim(),
  },
}

export const PREFIX_MT = 'mt'
export const PREFIX_LLM = 'llm'
