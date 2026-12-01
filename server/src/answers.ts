import { randomBytes } from 'node:crypto'
import { HttpError } from './http.ts'
import { BUTTON_MAX, INSTAGRAM_TEXT_BYTES, MEDIA_ID } from './meta.ts'
import {
  CHOICE_FIELDS,
  CHOICE_LISTS,
  ORDER_CATEGORIES,
  ORDER_FIELDS,
  REPLY_SENDS,
  TEMPLATE_IMAGES_MAX,
  TOPIC_KINDS,
  TOPICS_MAX,
  type OrderCategory,
  type OrderField,
  type ReplySend,
  type Template,
  type TemplateOrderForm,
  type TemplateTopic,
  type TopicKind,
} from './types.ts'
import { firstWord, fold, langOf, prepare, type ReplyLang } from './words.ts'

/*
 * What a comment gets, beyond a template's usual replies (pages on a paid plan): the answer to the question it
 * asked (its price, the address, delivery...: a reply under it and a private message, each in Kurdish or, for a
 * comment written in Arabic, in Arabic when the owner wrote it), or the order form, when it asked to order
 * (Facebook only: the form is a conversation in Messenger, see shop.ts). The comment's words are read once, when
 * it comes in; only what it asked is kept with its job, never the words.
 *
 * Also here: a template's questions and order form as the app sends them, checked.
 */

const TEXT_MAX = 1000
const REPLIES_MAX = 5
const WORDS_MAX = 40
const WORD_MAX = 40
const TOPIC_NAME_MAX = 30
const PRODUCT_MAX = 80
const PRICE_MAX = 40
/** A form's answers offered as buttons: Messenger shows 13 at most, one of them is "cancel". */
export const ORDER_CHOICES_MAX = 12
/** Pictures in one private message's offer, when several questions are answered together. */
const OFFER_IMAGES_MAX = 10
const TOPIC_ID = /^t_[0-9a-f]{8}$/

/** The order form's questions for each kind of shop, before the owner changes them (the app's are the same). */
export const CATEGORY_FIELDS: Readonly<Record<OrderCategory, readonly OrderField[]>> = {
  clothing: ['size', 'color', 'quantity', 'notes'],
  shoes: ['size', 'color', 'quantity', 'notes'],
  kids: ['age', 'color', 'quantity', 'notes'],
  bags: ['color', 'quantity', 'notes'],
  accessories: ['color', 'quantity', 'notes'],
  jewelry: ['size', 'quantity', 'notes'],
  perfume: ['size', 'quantity', 'notes'],
  beauty: ['color', 'quantity', 'notes'],
  cleaning: ['quantity', 'notes'],
  food: ['weight', 'quantity', 'notes'],
  sweets: ['flavor', 'weight', 'date', 'message', 'notes'],
  meals: ['quantity', 'notes'],
  electronics: ['model', 'color', 'quantity', 'notes'],
  phones: ['model', 'color', 'quantity', 'notes'],
  home: ['color', 'quantity', 'notes'],
  furniture: ['size', 'color', 'quantity', 'notes'],
  books: ['quantity', 'notes'],
  health: ['quantity', 'notes'],
  sports: ['size', 'color', 'quantity', 'notes'],
  car: ['model', 'quantity', 'notes'],
  flowers: ['date', 'message', 'notes'],
  pets: ['quantity', 'notes'],
  other: ['quantity', 'notes'],
}

/** An order form as kept, with every list of answers (forms saved before some questions existed have none). */
export function withLists(order: TemplateOrderForm): TemplateOrderForm {
  const lists = Object.fromEntries(CHOICE_FIELDS.map((field) => [CHOICE_LISTS[field], Array.isArray(order[CHOICE_LISTS[field]]) ? order[CHOICE_LISTS[field]] : []]))
  return { ...order, ...lists, cities: Array.isArray(order.cities) ? order.cities : [] }
}

/** A question's key in a job and in the statistics: its kind, or `c:` + its id for the owner's own. */
export const topicKey = (topic: Pick<TemplateTopic, 'kind' | 'id'>): string => (topic.kind === 'custom' ? `c:${topic.id}` : topic.kind)

/** The template's question a key names (the template may have changed since), or undefined. */
export const topicOf = (template: Pick<Template, 'topics'>, key: string): TemplateTopic | undefined =>
  template.topics.find((topic) => topicKey(topic) === key)

// ------------------------------------------------------------------ the app's own words

/** What the app says for the owner where the owner wrote nothing: in Kurdish and in Arabic. */
export const APP_TEXTS: Readonly<
  Record<ReplyLang, { imagesText: string; imagesButton: string; orderReply: string; orderIntro: (product: string, price: string) => string; orderButton: string }>
> = {
  ckb: {
    imagesText: 'سڵاو 👋 وێنەکانمان بۆت ئامادە کردووە، دوگمەی خوارەوە دابگرە.',
    imagesButton: 'وێنەکان ببینە',
    orderReply: 'سڵاو بەڕێز، فۆڕمی داواکاریمان لە نامەی تایبەت بۆ ناردیت 🌷',
    orderIntro: (product, price) => `سڵاو 👋 بۆ داواکردنی «${product}»${price ? ` (${price})` : ''} دوگمەی «داواکردن» دابگرە، چەند پرسیارێکی کورتت لێ دەکەین.`,
    orderButton: '🛒 داواکردن',
  },
  ar: {
    imagesText: 'أهلاً 👋 جهّزنا لك الصور، اضغط الزر في الأسفل.',
    imagesButton: 'عرض الصور',
    orderReply: 'أهلاً بك، أرسلنا لك استمارة الطلب في رسالة خاصة 🌷',
    orderIntro: (product, price) => `أهلاً 👋 لطلب «${product}»${price ? ` (${price})` : ''} اضغط زر «اطلب الآن» وسنسألك بعض الأسئلة القصيرة.`,
    orderButton: '🛒 اطلب الآن',
  },
}

// ------------------------------------------------------------------ reading a comment

/** What a comment asked: the template's questions (their keys, in the template's order), an order, its language. */
export interface CommentAsk {
  topics: string[]
  order: boolean
  lang: ReplyLang
}

/**
 * Reads a comment's words against a template. Questions and the order form only for a page on a paid plan; the
 * order form only on Facebook (Messenger), and only when it is on with something to order.
 */
export function readComment(template: Template, text: string | null, options: { paid: boolean; platform: 'facebook' | 'instagram' }): CommentAsk {
  if (!text || !options.paid) return { topics: [], order: false, lang: 'ckb' }
  const comment = prepare(text)
  let matched: string | null = null
  const form = template.order
  let order = false
  if (form?.on && form.product && options.platform === 'facebook') {
    const word = firstWord(comment, form.words)
    if (word) {
      order = true
      matched = word
    }
  }
  const topics: string[] = []
  for (const topic of template.topics) {
    const word = firstWord(comment, topic.words)
    if (!word) continue
    topics.push(topicKey(topic))
    matched ??= word
  }
  return { topics, order, lang: langOf(text, matched) }
}

// ------------------------------------------------------------------ what goes out

/** The private message: its text, the pictures its button brings (if any), and whether it carries the order form's button. */
export interface PlannedMessage {
  text: string
  images: string[]
  /** The words on the pictures' button. */
  imagesButton: string
  order: boolean
  /** Pictures (or the order form) left out because the page does not send its taps to the app. */
  noTaps?: boolean
}

export interface Planned {
  /** The public reply's text (the mention, if any, is added when it is sent). */
  reply: string
  /** Null: no private message. */
  message: PlannedMessage | null
  /** What decided it: the order form, the questions asked, or the template's usual replies. */
  by: 'order' | 'topics' | 'default'
}

export const pickText = (texts: readonly string[], random: () => number) => texts[Math.min(texts.length - 1, Math.floor(random() * texts.length))] ?? ''

/** The Arabic texts when there are some and Arabic is wanted, the Kurdish ones otherwise. */
const inLang = (arabic: boolean, kurdish: readonly string[], arabicTexts: readonly string[]) => (arabic && arabicTexts.length ? arabicTexts : kurdish)
const textIn = (arabic: boolean, kurdish: string, arabicText: string) => (arabic && arabicText.trim() ? arabicText.trim() : kurdish.trim())

/**
 * The reply and the private message for a comment, from what it asked and the template as it is now (a question
 * taken out since is skipped; an order form turned off since gives way to the questions, then the usual replies).
 * `taps`: whether a tap on the message's button can come back (the page sends its messages to the app); without
 * it there is no order form and no pictures (a message that was only the pictures' few words is not sent).
 */
export function planAnswer(
  template: Template,
  ask: Partial<CommentAsk>,
  options: { paid: boolean; platform: 'facebook' | 'instagram'; random: () => number; taps?: boolean },
): Planned {
  const taps = options.taps ?? true
  let noTaps = false
  const lang: ReplyLang = options.paid && ask.lang === 'ar' ? 'ar' : 'ckb'
  const arabic = lang === 'ar'
  const words = APP_TEXTS[lang]
  const imagesButton = arabic ? words.imagesButton : template.imageButton.trim() || words.imagesButton
  const topics = options.paid ? (ask.topics ?? []).map((key) => topicOf(template, key)).filter((topic): topic is TemplateTopic => Boolean(topic)) : []
  const texts: string[] = []
  const images: string[] = []
  for (const topic of topics) {
    if (topic.send !== 'images') {
      const text = textIn(arabic, topic.message, topic.messageAr)
      if (text && !texts.includes(text)) texts.push(text)
    }
    if (topic.send !== 'text' && topic.images.length) {
      if (!taps) noTaps = true
      else for (const id of topic.images) if (!images.includes(id) && images.length < OFFER_IMAGES_MAX) images.push(id)
    }
  }
  const form = template.order
  // Asked to order (and maybe a question too, "how much? I want one"): the answers' texts, then the form's
  // button (the one message has room for one kind of button: the pictures wait for another comment).
  const ordering = options.paid && ask.order && options.platform === 'facebook' && form?.on && form.product
  if (ordering && !taps) noTaps = true
  if (ordering && taps) {
    return {
      reply: words.orderReply,
      message: { text: [...texts, words.orderIntro(form.product, form.price)].join('\n\n'), images: [], imagesButton, order: true },
      by: 'order',
    }
  }
  const first = topics[0]
  if (first) {
    const text = texts.join('\n\n') || (images.length ? words.imagesText : '')
    return {
      reply: pickText(inLang(arabic, first.replies, first.repliesAr), options.random),
      message: text ? { text, images, imagesButton, order: false, ...(noTaps ? { noTaps } : {}) } : null,
      by: 'topics',
    }
  }
  const reply = pickText(inLang(arabic, template.replies, template.repliesAr), options.random)
  if (!template.dm) return { reply, message: null, by: 'default' }
  const wanted = template.dmSend === 'text' ? [] : template.images.slice(0, TEMPLATE_IMAGES_MAX)
  const pictures = taps ? wanted : []
  if (wanted.length && !taps) noTaps = true
  const own = textIn(arabic, template.dmText, template.dmTextAr)
  const text = template.dmSend === 'images' ? own || (pictures.length ? words.imagesText : '') : own
  return { reply, message: text ? { text, images: pictures, imagesButton, order: false, ...(noTaps ? { noTaps } : {}) } : null, by: 'default' }
}

// ------------------------------------------------------------------ checking what the app sends

/** A template's parts as kept (old templates are read with these defaults). */
export function withParts(template: Omit<Template, 'repliesAr' | 'dmTextAr' | 'dmSend' | 'topics' | 'order'> & Partial<Template>): Template {
  return {
    ...template,
    repliesAr: Array.isArray(template.repliesAr) ? template.repliesAr : [],
    dmTextAr: typeof template.dmTextAr === 'string' ? template.dmTextAr : '',
    dmSend: (REPLY_SENDS as readonly string[]).includes(template.dmSend ?? '') ? (template.dmSend as ReplySend) : template.images.length ? 'both' : 'text',
    topics: Array.isArray(template.topics) ? template.topics : [],
    order: template.order && typeof template.order === 'object' ? withLists(template.order) : null,
  }
}

const invalid = (field: string) => new HttpError(400, 'invalid', { field })

function readText(value: unknown, field: string, { max = TEXT_MAX, required = false, bytes = true } = {}): string {
  if (value !== undefined && typeof value !== 'string') throw invalid(field)
  const text = typeof value === 'string' ? value.trim() : ''
  if ((required && !text) || text.length > max || (bytes && Buffer.byteLength(text, 'utf8') > INSTAGRAM_TEXT_BYTES)) throw invalid(field)
  return text
}

function readTexts(value: unknown, field: string, { min = 0, max = REPLIES_MAX } = {}): string[] {
  if (value === undefined) {
    if (min > 0) throw invalid(field)
    return []
  }
  if (!Array.isArray(value) || value.length > max * 2) throw invalid(field)
  const texts = value.map((text) => (typeof text === 'string' ? text.trim() : null))
  if (texts.some((text) => text === null)) throw invalid(field)
  const kept = (texts as string[]).filter(Boolean)
  if (kept.length < min || kept.length > max || kept.some((text) => text.length > TEXT_MAX)) throw invalid(field)
  return kept
}

/**
 * Words to look for (each kept once as matching sees it), or the few answers a form offers as buttons (`exact`:
 * each kept once as written, whatever its case; XL and XXL are two sizes, though matching reads them alike).
 */
function readWords(value: unknown, field: string, { min = 0, max = WORDS_MAX, length = WORD_MAX, exact = false } = {}): string[] {
  if (value === undefined) {
    if (min > 0) throw invalid(field)
    return []
  }
  if (!Array.isArray(value) || value.length > max * 2) throw invalid(field)
  const words: string[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid(field)
    const word = raw.trim().replace(/\s+/g, ' ')
    if (!word) continue
    const key = exact ? word.toLowerCase() : fold(word)
    if (!fold(word) || [...word].length > length) throw invalid(field)
    if (seen.has(key)) continue
    seen.add(key)
    words.push(word)
  }
  if (words.length < min || words.length > max) throw invalid(field)
  return words
}

function readImages(value: unknown, field: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > TEMPLATE_IMAGES_MAX || value.some((id) => typeof id !== 'string' || !MEDIA_ID.test(id)) || new Set(value).size !== value.length) {
    throw invalid(field)
  }
  return value as string[]
}

function readSend(value: unknown, field: string): ReplySend {
  if (!(REPLY_SENDS as readonly unknown[]).includes(value)) throw invalid(field)
  return value as ReplySend
}

/** A template's questions: at most ten, one of each kind the app offers (any number of the owner's own). */
export function readTopics(value: unknown): TemplateTopic[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > TOPICS_MAX) throw invalid('topics')
  const topics: TemplateTopic[] = []
  const kinds = new Set<TopicKind>()
  const ids = new Set<string>()
  value.forEach((raw: unknown, index) => {
    const field = `topics.${index}`
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid(field)
    const item = raw as Record<string, unknown>
    const unknown = Object.keys(item).find((key) => !['id', 'kind', 'name', 'words', 'replies', 'repliesAr', 'send', 'message', 'messageAr', 'images'].includes(key))
    if (unknown) throw new HttpError(400, 'unknown_field', { field: `${field}.${unknown}` })
    if (!(TOPIC_KINDS as readonly unknown[]).includes(item.kind)) throw invalid(`${field}.kind`)
    const kind = item.kind as TopicKind
    if (kind !== 'custom') {
      if (kinds.has(kind)) throw invalid(`${field}.kind`)
      kinds.add(kind)
    }
    // The app names its questions itself (so their statistics follow them); one without an id gets one here.
    const id = item.id === undefined ? `t_${randomBytes(4).toString('hex')}` : item.id
    if (typeof id !== 'string' || !TOPIC_ID.test(id) || ids.has(id)) throw invalid(`${field}.id`)
    ids.add(id)
    const name = readText(item.name, `${field}.name`, { max: TOPIC_NAME_MAX, required: kind === 'custom', bytes: false })
    const send = readSend(item.send ?? 'text', `${field}.send`)
    const images = readImages(item.images, `${field}.images`)
    if (send === 'text' ? images.length > 0 : images.length === 0) throw invalid(`${field}.images`)
    topics.push({
      id,
      kind,
      name: kind === 'custom' ? name : '',
      words: readWords(item.words, `${field}.words`, { min: 1 }),
      replies: readTexts(item.replies, `${field}.replies`, { min: 1 }),
      repliesAr: readTexts(item.repliesAr, `${field}.repliesAr`),
      send,
      message: readText(item.message, `${field}.message`, { required: send !== 'images' }),
      messageAr: readText(item.messageAr, `${field}.messageAr`),
      images,
    })
  })
  return topics
}

/** The order form: what it asks and offers; something to order and words to find, while it is on. */
export function readOrderForm(value: unknown): TemplateOrderForm | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw invalid('order')
  const item = value as Record<string, unknown>
  const lists: readonly string[] = [...Object.values(CHOICE_LISTS), 'cities']
  const unknown = Object.keys(item).find((key) => !['on', 'category', 'words', 'product', 'price', 'fields', ...lists].includes(key))
  if (unknown) throw new HttpError(400, 'unknown_field', { field: `order.${unknown}` })
  if (typeof item.on !== 'boolean') throw invalid('order.on')
  if (!(ORDER_CATEGORIES as readonly unknown[]).includes(item.category)) throw invalid('order.category')
  if (!Array.isArray(item.fields) || item.fields.some((field) => !(ORDER_FIELDS as readonly unknown[]).includes(field))) throw invalid('order.fields')
  const chosen = new Set(item.fields as OrderField[])
  const on = item.on
  // A list an older app does not send is kept empty (its question then waits for the buyer's own words).
  const choice = (key: string) => readWords(item[key], `order.${key}`, { max: ORDER_CHOICES_MAX, length: BUTTON_MAX, exact: true })
  return {
    on,
    category: item.category as OrderCategory,
    words: readWords(item.words, 'order.words', { min: on ? 1 : 0 }),
    product: readText(item.product, 'order.product', { max: PRODUCT_MAX, required: on, bytes: false }),
    price: readText(item.price, 'order.price', { max: PRICE_MAX, bytes: false }),
    // In the order they are asked.
    fields: ORDER_FIELDS.filter((field) => chosen.has(field)),
    models: choice('models'),
    sizes: choice('sizes'),
    ages: choice('ages'),
    colors: choice('colors'),
    flavors: choice('flavors'),
    weights: choice('weights'),
    dates: choice('dates'),
    cities: choice('cities'),
  }
}

/** Arabic replies and private message (Kurdish ones stay the template's own). */
export const readArabic = (body: Record<string, unknown>) => ({
  repliesAr: readTexts(body.repliesAr, 'repliesAr', { max: 20 }),
  dmTextAr: readText(body.dmTextAr, 'dmTextAr'),
})

export const readDmSend = (value: unknown): ReplySend => readSend(value, 'dmSend')

/** Every picture a template's questions offer (to check they are the customer's own). */
export const topicImages = (topics: readonly TemplateTopic[]): string[] => [...new Set(topics.flatMap((topic) => topic.images))]
