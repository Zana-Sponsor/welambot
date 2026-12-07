/*
 * Words as Kurdish and Arabic speakers type them in comments and messages: with one keyboard or another (ی or
 * ي, ک or ك, ە or ه or ھ, ۆ or و...), with diacritics and tatweel or without, with Arabic-Indic or Persian
 * digits, stretched ("سعررر"), in any case. A template's words and a comment are folded the same way; then a
 * word matches a whole word of the comment, or the start of one when it has three letters or more (Kurdish adds
 * its endings to a word: نرخەکەی, ناونیشانتان), and a phrase matches the same words in a row. Arabic's article
 * is looked through (السعر is سعر). Also here: which language to answer in.
 */

/** The languages a page answers in: Kurdish (Sorani), or Arabic when the commenter wrote in Arabic. */
export type ReplyLang = 'ckb' | 'ar'

/** Letters that stand for the same sound on Kurdish and Arabic keyboards, folded to one. */
const FOLD: Readonly<Record<string, string>> = {
  ي: 'ی',
  ى: 'ی',
  ێ: 'ی',
  ې: 'ی',
  ك: 'ک',
  ڪ: 'ک',
  ة: 'ه',
  ە: 'ه',
  ھ: 'ه',
  ہ: 'ه',
  ۀ: 'ه',
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ئ: 'ا',
  ؤ: 'و',
  ۆ: 'و',
  ۊ: 'و',
  ۇ: 'و',
  ڵ: 'ل',
  ڕ: 'ر',
  ڤ: 'ف',
  ڨ: 'ف',
  ڭ: 'گ',
}

/** Marks that change nothing a reader would type differently: diacritics, tatweel, joiners, direction marks. */
function silent(code: number): boolean {
  return (
    (code >= 0x064b && code <= 0x065f) ||
    code === 0x0670 ||
    (code >= 0x06d6 && code <= 0x06ed) ||
    code === 0x0640 ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff ||
    code === 0x061c
  )
}

/** Arabic-Indic and Persian digits as 0–9; everything else as it is. */
export function foldDigits(text: string): string {
  let out = ''
  for (const char of text) {
    const code = char.codePointAt(0) as number
    if (code >= 0x0660 && code <= 0x0669) out += String(code - 0x0660)
    else if (code >= 0x06f0 && code <= 0x06f9) out += String(code - 0x06f0)
    else out += char
  }
  return out
}

/** A text as matching sees it: folded letters and digits, words split by single spaces, repeats as one. */
export function fold(text: string): string {
  let out = ''
  for (const char of foldDigits(text.normalize('NFKC').toLowerCase())) {
    if (silent(char.codePointAt(0) as number)) continue
    out += FOLD[char] ?? char
  }
  return out
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/(\p{L})\1+/gu, '$1')
    .trim()
}

/** A comment ready for matching: its words, and its words without Arabic's article. */
export interface Prepared {
  readonly padded: string
  readonly bare: string
}

export function prepare(text: string): Prepared {
  const words = fold(text).split(' ').filter(Boolean)
  const bare = words.map((word) => (word.length > 3 && word.startsWith('ال') ? word.slice(2) : word))
  return { padded: ` ${words.join(' ')} `, bare: ` ${bare.join(' ')} ` }
}

/** Whether a word (or a phrase) is in the comment: whole, or as a word's start when it has 3 letters or more. */
export function hasWord(comment: Prepared, word: string): boolean {
  const key = fold(word)
  if (!key) return false
  const whole = ` ${key} `
  const start = ` ${key}`
  const long = [...key.replace(/ /g, '')].length >= 3
  return [comment.padded, comment.bare].some((text) => text.includes(whole) || (long && text.includes(start)))
}

/** The first of the words found in the comment, as written in the list; null when none is. */
export function firstWord(comment: Prepared, words: readonly string[]): string | null {
  for (const word of words) if (hasWord(comment, word)) return word
  return null
}

/**
 * Words the app offers for each kind of question, in Kurdish, Arabic and English. A template keeps its own copy
 * (the owner may change it); these also tell which language a matched word is in.
 */
export const PRESET_WORDS = {
  price: {
    ckb: ['نرخ', 'چەندە', 'بە چەند', 'بەچەند', 'چەنە', 'بەچەنە', 'نرخی چەندە'],
    ar: ['سعر', 'السعر', 'بكم', 'شكد', 'اشكد', 'شگد', 'شقد', 'كم السعر'],
    en: ['price', 'how much', 'cost'],
  },
  address: {
    ckb: ['ناونیشان', 'لە کوێ', 'لەکوێ', 'لە کوێن', 'شوێنتان', 'لۆکەیشن', 'ئەدرەس'],
    ar: ['عنوان', 'العنوان', 'وين', 'وينكم', 'موقع', 'المكان', 'لوكيشن'],
    en: ['address', 'location', 'where'],
  },
  delivery: {
    ckb: ['گەیاندن', 'گەیاندنی', 'دیلیڤەری', 'دلیڤەری', 'دەگەیەنن', 'دەینێرن', 'ناردن'],
    ar: ['توصيل', 'التوصيل', 'دليفري', 'يوصل', 'توصلون', 'شحن'],
    en: ['delivery', 'shipping', 'deliver'],
  },
  phone: {
    ckb: ['ژمارەی تەلەفۆن', 'ژمارەی مۆبایل', 'ژمارەتان', 'تەلەفۆن', 'مۆبایل', 'واتساپ', 'وەتساپ'],
    ar: ['رقم', 'الرقم', 'رقمكم', 'تلفون', 'واتساب', 'واتس'],
    en: ['phone', 'number', 'whatsapp'],
  },
  hours: {
    ckb: ['کاتی کار', 'دەوام', 'کەی دەکەنەوە', 'کراوەن', 'کەی دادەخەن'],
    ar: ['دوام', 'اوقات الدوام', 'متى تفتحون', 'مفتوح', 'الدوام'],
    en: ['hours', 'open'],
  },
  size: {
    ckb: ['قەبارە', 'سایز', 'ڕەنگ', 'ڕەنگی'],
    ar: ['قياس', 'مقاس', 'لون', 'الوان', 'حجم'],
    en: ['size', 'color', 'colour'],
  },
} as const

export type PresetKey = keyof typeof PRESET_WORDS

/** Every preset word of a list, in the order a template gets them (Kurdish first). */
export const presetWords = (key: PresetKey): string[] => [...PRESET_WORDS[key].ckb, ...PRESET_WORDS[key].ar, ...PRESET_WORDS[key].en]

const PRESET_LANG = (() => {
  const known = new Map<string, ReplyLang>()
  for (const lists of Object.values(PRESET_WORDS)) {
    for (const word of lists.ckb) known.set(fold(word), 'ckb')
    for (const word of lists.ar) if (!known.has(fold(word))) known.set(fold(word), 'ar')
  }
  return known
})()

/**
 * The language to answer a comment or a message in: the language of the word it matched, when the app knows
 * it; otherwise its letters (Kurdish's own letters against Arabic's), Kurdish when they say nothing.
 */
export function langOf(text: string, matched: string | null = null): ReplyLang {
  const known = matched ? PRESET_LANG.get(fold(matched)) : undefined
  if (known) return known
  let kurdish = 0
  let arabic = 0
  for (const char of text.normalize('NFKC')) {
    if ('ەێۆڵڕڤ'.includes(char)) kurdish += 3
    else if ('یکگچپژ'.includes(char)) kurdish += 1
    else if ('ةىأإؤذثظض'.includes(char)) arabic += 2
    else if ('يك'.includes(char)) arabic += 1
  }
  for (const word of fold(text).split(' ')) if (word.length > 3 && word.startsWith('ال')) arabic += 2
  return arabic > kurdish ? 'ar' : 'ckb'
}
