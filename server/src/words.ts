/*
 * Words as Kurdish and Arabic speakers type them in comments and messages: with one keyboard or another (ی or
 * ي, ک or ك, ە or ه or ھ, ۆ or و...), with diacritics and tatweel or without, with Arabic-Indic or Persian
 * digits, stretched ("سعررر"), in any case. A template's words and a comment are folded the same way; then a
 * word matches a whole word of the comment, or the start of one when it has three letters or more (Kurdish adds
 * its endings to a word: نرخەکەی, ناونیشانتان), and a phrase matches the same words in a row. Arabic's article
 * is looked through (السعر is سعر). Also here: which language to answer in, Iraqi mobile numbers, quantities.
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
 * Words the app offers for each kind of question and for an order, in Kurdish, Arabic and English. A template
 * keeps its own copy (the owner may change it); these also tell which language a matched word is in.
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
  order: {
    ckb: ['دەمەوێت', 'دەمەوێ', 'ئەمەوێت', 'داوای دەکەم', 'داواکردن', 'بۆم بنێرە', 'بۆم بنێرن', 'دەیکڕم', 'ئۆردەر'],
    ar: ['اريد', 'اطلب', 'طلب', 'احجز', 'حجز', 'اوردر'],
    en: ['order', 'buy', 'i want'],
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

// ------------------------------------------------------------------ answers in an order's conversation

const answerWords = (lists: { ckb: readonly string[]; ar: readonly string[]; en: readonly string[] }) => [...lists.ckb, ...lists.ar, ...lists.en]

/** Words that stop an order's form. */
export const CANCEL_WORDS = answerWords({
  ckb: ['هەڵوەشاندنەوە', 'هەڵیوەشێنەوە', 'نامەوێت', 'ناموێت', 'پەشیمان بوومەوە'],
  ar: ['الغاء', 'إلغاء', 'الغي', 'الغيه', 'ما اريد', 'لا اريد', 'ما ابي'],
  en: ['cancel', 'stop'],
})

/** Words that say yes to an order's summary. */
export const YES_WORDS = answerWords({
  ckb: ['بەڵێ', 'ڕاستە', 'دروستە', 'باشە', 'ئا', 'ئەرێ', 'بەلێ'],
  ar: ['نعم', 'اي', 'ايه', 'صحيح', 'تمام', 'اكيد', 'موافق'],
  en: ['yes', 'ok', 'okay', 'correct'],
})

/** Words that say "no notes". */
export const NONE_WORDS = answerWords({
  ckb: ['نەخێر', 'نا', 'نییە', 'هیچ', 'نیە'],
  ar: ['لا', 'ماكو', 'لا شي', 'لاشي', 'لا يوجد'],
  en: ['no', 'none', 'nothing'],
})

/** Whether a whole answer is one of the words (or starts with one: "بەڵێ ڕاستە"). */
export function answerIs(text: string, words: readonly string[]): boolean {
  return firstWord(prepare(text), words) !== null
}

// ------------------------------------------------------------------ numbers

/**
 * An Iraqi mobile number as 07XXXXXXXXX (11 digits; 073–079), from what a person typed or sent: spaces, dashes,
 * +964 or 00964, Arabic-Indic or Persian digits. Null when it is not one.
 */
export function iraqiMobile(text: string): string | null {
  let digits = foldDigits(text).replace(/\D/g, '')
  if (digits.startsWith('00964')) digits = `0${digits.slice(5)}`
  else if (digits.startsWith('964')) digits = `0${digits.slice(3)}`
  else if (digits.length === 10 && digits.startsWith('7')) digits = `0${digits}`
  return /^07[3-9]\d{8}$/.test(digits) ? digits : null
}

/** 07501234567 as 0750 123 4567. */
export const phoneShown = (phone: string): string => `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`

/** 07501234567 as +9647501234567 (for calling from abroad and for links). */
export const phoneIntl = (phone: string): string => `+964${phone.slice(1)}`

const NUMBER_WORDS: Readonly<Record<string, number>> = Object.fromEntries(
  (
    [
      ['یەک', 1],
      ['دوو', 2],
      ['سێ', 3],
      ['چوار', 4],
      ['پێنج', 5],
      ['شەش', 6],
      ['حەوت', 7],
      ['هەشت', 8],
      ['نۆ', 9],
      ['دە', 10],
      ['واحد', 1],
      ['وحدة', 1],
      ['اثنين', 2],
      ['ثنين', 2],
      ['ثلاثة', 3],
      ['ثلاث', 3],
      ['اربعة', 4],
      ['خمسة', 5],
    ] as const
  ).map(([word, value]) => [fold(word), value]),
)

/** How many, from 1 to 99: the first number in the answer, or a number word (دوو, ثلاثة); null otherwise. */
export function quantityOf(text: string): number | null {
  const digits = foldDigits(text).match(/\d+/)
  const value = digits ? Number(digits[0]) : (fold(text).split(' ').map((word) => NUMBER_WORDS[word]).find((found) => found !== undefined) ?? null)
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 99 ? value : null
}
