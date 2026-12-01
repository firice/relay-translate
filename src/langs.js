const ALIASES = new Map(Object.entries({
  ZH: 'zh-Hans', 'ZH-HANS': 'zh-Hans', 'ZH-CN': 'zh-Hans', 'ZH-SG': 'zh-Hans', 'ZH-MY': 'zh-Hans',
  'ZH-HANT': 'zh-Hant', 'ZH-TW': 'zh-Hant', 'ZH-HK': 'zh-Hant', 'ZH-MO': 'zh-Hant',
  EN: 'en', 'EN-US': 'en', 'EN-GB': 'en', 'EN-AU': 'en', 'EN-CA': 'en',
  PT: 'pt', 'PT-BR': 'pt', 'PT-PT': 'pt', 'PT-BP': 'pt',
  NB: 'nb', NO: 'nb', NNO: 'nn',
  HE: 'he', IW: 'he', ID: 'id', IN: 'id', TL: 'fil', FIL: 'fil', JW: 'jv', JV: 'jv',
  SR: 'sr', HR: 'hr', BS: 'bs', SL: 'sl', MK: 'mk', BG: 'bg', CS: 'cs', SK: 'sk',
  DA: 'da', DE: 'de', EL: 'el', ES: 'es', ET: 'et', FI: 'fi', FR: 'fr', HU: 'hu',
  IT: 'it', JA: 'ja', KO: 'ko', LT: 'lt', LV: 'lv', NL: 'nl', PL: 'pl', RO: 'ro',
  RU: 'ru', SV: 'sv', TR: 'tr', UK: 'uk', AR: 'ar', FA: 'fa', HI: 'hi', TH: 'th',
  VI: 'vi', MS: 'ms', BN: 'bn', TA: 'ta', TE: 'te', ML: 'ml', KN: 'kn', GU: 'gu',
  MR: 'mr', PA: 'pa', NE: 'ne', SI: 'si', KM: 'km', LO: 'lo', MY: 'my', SW: 'sw',
  AM: 'am', AZ: 'az', BE: 'be', CA: 'ca', CY: 'cy', EU: 'eu', GA: 'ga', GL: 'gl',
  HY: 'hy', IS: 'is', KA: 'ka', KK: 'kk', KY: 'ky', MN: 'mn', MT: 'mt', SQ: 'sq',
  UZ: 'uz', AF: 'af', YO: 'yo', ZU: 'zu', PS: 'ps', KU: 'ku', TK: 'tk', TT: 'tt',
  UG: 'ug', HA: 'ha', IG: 'ig', SO: 'so', ST: 'st', XH: 'xh', NY: 'ny', SN: 'sn',
  SU: 'su', MI: 'mi', SM: 'sm', TO: 'to', FJ: 'fj', HT: 'ht', LB: 'lb', RM: 'rm',
  BR: 'br', OC: 'oc', CO: 'co', EO: 'eo', LA: 'la', GD: 'gd', FO: 'fo', TG: 'tg',
  BO: 'bo', DZ: 'dz', KL: 'kl', LN: 'ln', MG: 'mg', TI: 'ti', AS: 'as', OR: 'or',
  SA: 'sa', SD: 'sd', YI: 'yi', CEB: 'ceb', HAW: 'haw', MAO: 'mi', SOM: 'so',
}))

const NAMES = new Map(Object.entries({
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
  en: 'English', ja: 'Japanese', ko: 'Korean', fr: 'French', de: 'German',
  es: 'Spanish', ru: 'Russian', pt: 'Portuguese', it: 'Italian', ar: 'Arabic',
  th: 'Thai', vi: 'Vietnamese', id: 'Indonesian', ms: 'Malay', tr: 'Turkish',
  nl: 'Dutch', pl: 'Polish', uk: 'Ukrainian', hi: 'Hindi', fa: 'Persian',
  he: 'Hebrew', sv: 'Swedish', da: 'Danish', fi: 'Finnish', nb: 'Norwegian',
  cs: 'Czech', sk: 'Slovak', hu: 'Hungarian', ro: 'Romanian', bg: 'Bulgarian',
  el: 'Greek', hr: 'Croatian', sr: 'Serbian', sl: 'Slovenian', et: 'Estonian',
  lv: 'Latvian', lt: 'Lithuanian', ca: 'Catalan', gl: 'Galician', eu: 'Basque',
  bn: 'Bengali', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada',
  gu: 'Gujarati', mr: 'Marathi', pa: 'Punjabi', ur: 'Urdu', ne: 'Nepali',
  si: 'Sinhala', km: 'Khmer', lo: 'Lao', my: 'Burmese', ka: 'Georgian',
  hy: 'Armenian', az: 'Azerbaijani', kk: 'Kazakh', uz: 'Uzbek', mn: 'Mongolian',
  sw: 'Swahili', am: 'Amharic', fil: 'Filipino', jv: 'Javanese', ceb: 'Cebuano',
}))

const AUTO_VALUES = new Set(['', 'AUTO', 'AUTODETECT', 'DETECT', 'AUTOMATIC', 'UNKNOWN', 'AUTOSENSE', 'A'])

export class LanguageError extends Error {
  constructor(code) {
    super(`不支持的语言代码: ${code}`)
    this.statusCode = 400
    this.code = 'invalid_language'
  }
}

export function normalizeLang(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (AUTO_VALUES.has(value.toUpperCase())) return 'auto'
  const upper = value.toUpperCase().replace(/_/g, '-')
  if (ALIASES.has(upper)) return ALIASES.get(upper)
  const lower = upper.toLowerCase()
  if (/^[a-z]{2,3}(-[a-z]{4})?(-[a-z0-9]{2,8})*$/.test(lower)) return lower
  throw new LanguageError(value)
}

export function langName(tag) {
  if (tag === 'auto') return 'the source language'
  const known = NAMES.get(tag)
  if (known) return known
  const base = tag.split('-')[0]
  if (NAMES.has(base)) return NAMES.get(base)
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' })
    const name = dn.of(base)
    if (name && name !== base) return name.charAt(0).toUpperCase() + name.slice(1)
  } catch {
  }
  return base
}

export function toDeepLLabel(tag) {
  if (!tag || tag === 'auto') return undefined
  if (tag === 'zh-Hans') return 'ZH'
  if (tag === 'zh-Hant') return 'ZH-HANT'
  return tag.toUpperCase()
}

export const DEEPL_LANGUAGES = [
  { language: 'AR', name: 'Arabic' }, { language: 'BG', name: 'Bulgarian' },
  { language: 'CS', name: 'Czech' }, { language: 'DA', name: 'Danish' },
  { language: 'DE', name: 'German' }, { language: 'EL', name: 'Greek' },
  { language: 'EN', name: 'English' }, { language: 'EN-GB', name: 'English (British)' },
  { language: 'EN-US', name: 'English (American)' }, { language: 'ES', name: 'Spanish' },
  { language: 'ET', name: 'Estonian' }, { language: 'FI', name: 'Finnish' },
  { language: 'FR', name: 'French' }, { language: 'HU', name: 'Hungarian' },
  { language: 'ID', name: 'Indonesian' }, { language: 'IT', name: 'Italian' },
  { language: 'JA', name: 'Japanese' }, { language: 'KO', name: 'Korean' },
  { language: 'LT', name: 'Lithuanian' }, { language: 'LV', name: 'Latvian' },
  { language: 'NB', name: 'Norwegian' }, { language: 'NL', name: 'Dutch' },
  { language: 'PL', name: 'Polish' }, { language: 'PT', name: 'Portuguese' },
  { language: 'PT-BR', name: 'Portuguese (Brazilian)' }, { language: 'PT-PT', name: 'Portuguese (European)' },
  { language: 'RO', name: 'Romanian' }, { language: 'RU', name: 'Russian' },
  { language: 'SK', name: 'Slovak' }, { language: 'SL', name: 'Slovenian' },
  { language: 'SV', name: 'Swedish' }, { language: 'TR', name: 'Turkish' },
  { language: 'UK', name: 'Ukrainian' }, { language: 'ZH', name: 'Chinese (Simplified)' },
  { language: 'ZH-HANT', name: 'Chinese (Traditional)' },
]

const NAME_TO_TAG = new Map([
  ['english', 'en'], ['英文', 'en'], ['英语', 'en'], ['英语（美国）', 'en'],
  ['chinese', 'zh-Hans'], ['simplified chinese', 'zh-Hans'], ['中文', 'zh-Hans'],
  ['简体中文', 'zh-Hans'], ['汉语', 'zh-Hans'], ['简体', 'zh-Hans'], ['chinese simplified', 'zh-Hans'],
  ['traditional chinese', 'zh-Hant'], ['繁体中文', 'zh-Hant'], ['繁體中文', 'zh-Hant'], ['繁体', 'zh-Hant'], ['正体中文', 'zh-Hant'],
  ['japanese', 'ja'], ['日语', 'ja'], ['日文', 'ja'], ['日本語', 'ja'],
  ['korean', 'ko'], ['韩语', 'ko'], ['韩文', 'ko'], ['한국어', 'ko'],
  ['french', 'fr'], ['法语', 'fr'], ['法文', 'fr'], ['français', 'fr'],
  ['german', 'de'], ['德语', 'de'], ['德文', 'de'], ['deutsch', 'de'],
  ['spanish', 'es'], ['西班牙语', 'es'], ['español', 'es'],
  ['russian', 'ru'], ['俄语', 'ru'], ['русский', 'ru'],
  ['portuguese', 'pt'], ['葡萄牙语', 'pt'],
  ['italian', 'it'], ['意大利语', 'it'],
  ['arabic', 'ar'], ['阿拉伯语', 'ar'],
  ['thai', 'th'], ['泰语', 'th'], ['vietnamese', 'vi'], ['越南语', 'vi'],
  ['indonesian', 'id'], ['印尼语', 'id'], ['turkish', 'tr'], ['土耳其语', 'tr'],
  ['dutch', 'nl'], ['荷兰语', 'nl'], ['polish', 'pl'], ['波兰语', 'pl'],
  ['ukrainian', 'uk'], ['乌克兰语', 'uk'], ['hindi', 'hi'], ['印地语', 'hi'],
])

export function detectTargetFromPrompt(text) {
  if (!text) return undefined
  const lower = text.toLowerCase().slice(0, 2000)
  const patterns = [
    /(?:translate|translating|translation)[^.!?\n]{0,40}?(?:into|to|in)\s+([a-z\s()\-]{2,30})/i,
    /(?:target(?:ed)? (?:language|lang))\s*[:=]\s*([a-z\s()\-]{2,30})/i,
    /(?:output|respond|answer|reply)[^.!?\n]{0,20}?(?:in|into)\s+([a-z\s()\-]{2,30})/i,
    /(?:翻译|译)(?:成|为|到)\s*([\u4e00-\u9fa5A-Za-z]{1,12})/,
    /(?:目标语言)\s*[:：]\s*([\u4e00-\u9fa5A-Za-z]{1,12})/,
  ]
  for (const re of patterns) {
    const m = lower.match(re)
    if (!m) continue
    const raw = m[1].toLowerCase().replace(/[.。,;；:：\s]+$/, '').trim()
    if (!raw) continue
    if (NAME_TO_TAG.has(raw)) return NAME_TO_TAG.get(raw)

    const first = raw.split(/\s+/)[0]
    if (NAME_TO_TAG.has(first)) return NAME_TO_TAG.get(first)

    try {
      const tag = normalizeLang(raw.toUpperCase())
      if (tag !== 'auto') return tag
    } catch {
    }
  }
  return undefined
}
