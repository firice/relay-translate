import { randomUUID } from 'node:crypto'
import { listBilibiliModels } from '../channels/bilibili.js'
import { defaultMtChannel, modelCatalog, parseModel } from '../channels/index.js'
import { CONFIG } from '../config.js'
import { LanguageError, detectTargetFromPrompt, normalizeLang } from '../langs.js'
import { log } from '../logger.js'
import { translateTexts } from '../translate.js'

const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool', 'developer'])

function contentToText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part.text === 'string') return part.text
        return ''
      })
      .join('')
  }
  return ''
}

export function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return []
  return messages
    .filter((message) => message && typeof message === 'object')
    .map((message) => ({
      role: VALID_ROLES.has(message.role) ? message.role : 'user',
      content: contentToText(message.content),
    }))
    .filter((message) => message.content !== '')
}

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && messages[i].content.trim()) return messages[i].content
  }
  return messages.length > 0 ? messages[messages.length - 1].content : ''
}

export function extractTranslatableText(content) {
  if (!content) return ''
  let text = content.trim()
  if (!text) return ''
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
  if (blocks.length > 1) {
    text = blocks[blocks.length - 1]
  } else {
    const single = text.match(/[:：]\s*([\s\S]+)$/)
    if (single && /translate|翻译|译为|into|成/i.test(text.slice(0, single.index))) {
      text = single[1].trim()
    }
  }
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('「') && text.endsWith('」'))) {
    text = text.slice(1, -1).trim()
  }
  return text
}

function pickParam(ctx, names) {
  for (const name of names) {
    if (ctx.query && ctx.query.has(name)) return ctx.query.get(name)
    if (ctx.json && ctx.json[name] !== undefined && ctx.json[name] !== null) return ctx.json[name]
  }
  return undefined
}

function resolveLanguages(ctx, messages) {
  const joined = messages.map((message) => message.content).join('\n')
  const rawTarget = pickParam(ctx, ['target_lang', 'targetLanguage', 'to', 'tl'])
  const rawSource = pickParam(ctx, ['source_lang', 'sourceLanguage', 'from', 'sl'])
  const target = rawTarget
    ? normalizeLang(String(rawTarget))
    : detectTargetFromPrompt(joined) || CONFIG.defaultTargetLang
  const source = rawSource ? normalizeLang(String(rawSource)) : 'auto'
  return { source, target }
}

function approxTokens(text) {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 3))
}

function chatCompletionPayload({ id, model, content, created, promptText }) {
  return {
    id,
    object: 'chat.completion',
    created,
    model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        logprobs: null,
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: approxTokens(promptText),
      completion_tokens: approxTokens(content),
      total_tokens: approxTokens(promptText) + approxTokens(content),
    },
  }
}

function sseChunk({ id, model, created, delta, finishReason = null }) {
  return {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta, logprobs: null, finish_reason: finishReason }],
  }
}

function splitForStreaming(text) {
  const parts = text.match(/[^\n。！？.!?]+[\n。！？.!?]*/g)
  if (!parts || parts.length <= 1) return [text]
  const out = []
  const maxParts = Math.min(parts.length, 8)
  const size = Math.ceil(parts.length / maxParts)
  for (let i = 0; i < parts.length; i += size) out.push(parts.slice(i, i + size).join(''))
  return out
}

function streamLocalContent(res, { id, model, content, created }) {
  res.sse()
  res.write('\n')
  res.write(`data: ${JSON.stringify(sseChunk({ id, model, created, delta: { role: 'assistant', content: '' } }))}\n\n`)
  for (const part of splitForStreaming(content)) {
    res.write(`data: ${JSON.stringify(sseChunk({ id, model, created, delta: { content: part } }))}\n\n`)
  }
  res.write(`data: ${JSON.stringify(sseChunk({ id, model, created, delta: {}, finishReason: 'stop' }))}\n\n`)
  res.write('data: [DONE]\n\n')
  res.end()
}

async function pipeUpstreamStream(res, upstreamResponse, { id, model, created }) {
  if (!upstreamResponse?.body) throw new Error('上游未返回流式响应')
  res.sse()
  res.write('\n')
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false
  const emit = (delta, finishReason) => {
    res.write(
      `data: ${JSON.stringify(sseChunk({ id, model, created, delta, finishReason: finishReason ?? null }))}\n\n`,
    )
  }
  emit({ role: 'assistant', content: '' })

  for await (const chunk of upstreamResponse.body) {
    buffer += decoder.decode(chunk, { stream: true })
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') continue
      let parsed
      try {
        parsed = JSON.parse(data)
      } catch {
        continue
      }
      const choice = parsed?.choices?.[0]
      const content = choice?.delta?.content
      if (typeof content === 'string' && content !== '') emit({ content })
      if (choice?.finish_reason) {
        finished = true
        emit({}, choice.finish_reason)
      }
    }
  }
  if (!finished) emit({}, 'stop')
  res.write('data: [DONE]\n\n')
  res.end()
}

export async function handleModels(ctx, res) {
  const created = 1700000000
  const data = []

  const live = await listBilibiliModels()
  for (const model of live) {
    data.push({
      id: model.id,
      object: 'model',
      created: model.created || created,
      owned_by: model.owned_by || 'index-translate',
      permission: [],
      root: model.id,
      parent: null,
      ...(model.context_length ? { context_length: model.context_length } : {}),
      ...(model.max_tokens ? { max_tokens: model.max_tokens } : {}),
    })
  }

  for (const model of modelCatalog()) {
    if (data.some((item) => item.id === model.id)) continue
    data.push({
      id: model.id,
      object: 'model',
      created,
      owned_by: model.vendor || 'relay-translate',
      permission: [],
      root: model.id,
      parent: null,
    })
  }

  res.json({ object: 'list', data })
}

export async function handleChatCompletions(ctx, res) {
  const body = ctx.json && typeof ctx.json === 'object' ? ctx.json : {}
  const messages = normalizeMessages(body.messages)
  if (messages.length === 0) {
    res.status(400).json({ error: { message: 'messages 不能为空', type: 'invalid_request_error', code: 'invalid_messages' } })
    return
  }

  const parsed = parseModel(body.model)
  const model = parsed.raw || parsed.channel.id
  const stream = body.stream === true
  const id = `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 24)}`
  const created = Math.floor(Date.now() / 1000)
  const promptText = messages.map((message) => message.content).join('\n')

  if (CONFIG.maxCharsPerRequest > 0 && promptText.length > CONFIG.maxCharsPerRequest) {
    res.status(413).json({
      error: {
        message: `单次请求最多 ${CONFIG.maxCharsPerRequest} 字符`,
        type: 'invalid_request_error',
        code: 'text_too_long',
      },
    })
    return
  }

  let source
  let target
  try {
    const langs = resolveLanguages(ctx, messages)
    source = langs.source
    target = langs.target
  } catch (error) {
    const status = error instanceof LanguageError ? 400 : 500
    res.status(status).json({ error: { message: error.message, type: 'invalid_request_error', code: 'invalid_language' } })
    return
  }

  if (parsed.kind === 'llm' && typeof parsed.channel.chat === 'function') {
    try {
      if (stream) {
        const upstreamResponse = await parsed.channel.chatStream(messages, {
          signal: ctx.signal,
          temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
          model: parsed.model,
        })
        await pipeUpstreamStream(res, upstreamResponse, { id, model, created })
        return
      }
      const result = await parsed.channel.chat(messages, {
        signal: ctx.signal,
        temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
        model: parsed.model,
      })
      res.json(chatCompletionPayload({ id, model, content: result.content, created, promptText }))
      return
    } catch (error) {
      log.warn('openai', 'llm_passthrough_failed', { channel: parsed.channel.id })

      if (res.committed) {
        res.end()
        return
      }
      if (ctx.signal?.aborted) return
    }
  }

  const rawText = extractTranslatableText(lastUserText(messages))
  if (!rawText) {
    res.status(400).json({ error: { message: '未找到待翻译文本', type: 'invalid_request_error', code: 'empty_text' } })
    return
  }

  const mtChannel = parsed.kind === 'mt' ? parsed.channel : defaultMtChannel()
  try {
    const result = await translateTexts({
      texts: [rawText],
      source,
      target,
      channel: mtChannel,
      html: false,
      htmlMode: (ctx.query?.get('html_mode') || '').toLowerCase() || undefined,
      model: parsed.model,
      explicitChannel: parsed.isExplicit,
      signal: ctx.signal,
    })
    const content = result.translations[0]?.text ?? rawText
    if (stream) {
      streamLocalContent(res, { id, model, content, created })
      return
    }
    res.json(chatCompletionPayload({ id, model, content, created, promptText }))
  } catch (error) {
    if (res.committed) {
      res.end()
      return
    }
    log.error('openai', 'translate_failed', { channel: mtChannel.id })
    res.status(error.statusCode || 502).json({
      error: { message: error.message || '翻译失败', type: 'upstream_error', code: 'translation_failed' },
    })
  }
}

export async function handleCompletions(ctx, res) {
  const body = ctx.json && typeof ctx.json === 'object' ? ctx.json : {}
  const prompt = Array.isArray(body.prompt) ? body.prompt.join('\n') : String(body.prompt ?? '')
  const parsed = parseModel(body.model)
  if (!prompt.trim()) {
    res.status(400).json({ error: { message: 'prompt 不能为空', type: 'invalid_request_error' } })
    return
  }
  const { source, target } = resolveLanguages(ctx, [{ role: 'user', content: prompt }])
  const channel = parsed.kind === 'mt' ? parsed.channel : defaultMtChannel()
  try {
    const result = await translateTexts({ texts: [prompt], source, target, channel, signal: ctx.signal })
    res.json({
      id: `cmpl-${randomUUID().slice(0, 24)}`,
      object: 'text_completion',
      created: Math.floor(Date.now() / 1000),
      model: parsed.raw || parsed.channel.id,
      choices: [{ text: result.translations[0]?.text ?? '', index: 0, logprobs: null, finish_reason: 'stop' }],
      usage: { prompt_tokens: approxTokens(prompt), completion_tokens: 0, total_tokens: approxTokens(prompt) },
    })
  } catch (error) {
    res.status(502).json({ error: { message: error.message || '翻译失败', type: 'upstream_error' } })
  }
}
