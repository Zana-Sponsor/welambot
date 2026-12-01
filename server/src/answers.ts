import { randomBytes } from 'node:crypto'
import { HttpError } from './http.ts'
import { BUTTON_MAX, IMAGE_ID, INSTAGRAM_TEXT_BYTES, VOICE_ID } from './meta.ts'
import {
  CARD_TEXT_MAX,
  CHOICE_FIELDS,
  CHOICE_LISTS,
  HEADLINE_MAX,
  ORDER_CATEGORIES,
  ORDER_FIELDS,
  PRODUCT_IMAGES_MAX,
  PRODUCTS_MAX,
  REPLY_BLOCKS,
  REPLY_SENDS,
  TEMPLATE_IMAGES_MAX,
  TOPIC_BLOCKS,
  TOPIC_KINDS,
  TOPICS_MAX,
  type OrderCategory,
  type OrderField,
  type ReplyBlock,
  type ReplySend,
  type Template,
  type TemplateOrderForm,
  type TemplateProduct,
  type TemplateTopic,
  type TemplateVoice,
  type TopicBlock,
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
 * The private message is the owner's blocks (text, voice, pictures, products), in their order. Meta allows one
 * message before the buyer answers, so the first block is that message and the others follow the buyer's first
 * tap (sequence.ts builds them; replies.ts sends them). Also here: a template's blocks, products, questions and
 * order form as the app sends them, checked, and templates saved before blocks read as blocks.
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
const PRODUCT_ID = /^pr_[0-9a-f]{8}$/
/** What joins a product's price and short line on its card (they share the card's 80 characters). */
export const CARD_SEPARATOR = ' · '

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

/**
 * Whether the template's order form can take an order: it is on and there is something to order, its own
 * product or the products block's.
 */
export const orderable = (template: Pick<Template, 'order' | 'products'>): boolean => Boolean(template.order?.on && (template.order.product || template.products.length))

// ------------------------------------------------------------------ the app's own words

/** What the app says for the owner where the owner wrote nothing: in Kurdish and in Arabic. */
export interface AppTexts {
  imagesText: string
  /** «See the pictures»: the continue button before the pictures. */
  imagesButton: string
  orderReply: string
  orderIntro: (product: string, price: string) => string
  /** «Order»: the button on a card and on the order line (at most 20 characters). */
  orderButton: string
  /** The title of the pictures' card when the owner wrote no headline and no text. */
  cardTitle: string
  /** Instagram's first message when it starts with a voice note (a line and «Listen»). */
  voiceLine: string
  /** The continue buttons: before a voice note, before the text, before the product cards. */
  listen: string
  readMore: string
  seeAll: string
  /** «More pictures»: the card's second button. */
  morePictures: string
  /** "5 kinds": the cover card's count (2 to 10). */
  kinds: (count: number) => string
  /** "from 25,000 IQD": the cover card's line. */
  fromPrice: (price: string) => string
  /** The products block when every kind is out of stock. */
  soldOut: string
  /** An «Order» tap on a kind that has run out, before the kinds still in stock. */
  ranOut: string
  /** One polite line for a tap that is not the commenter's or comes too late. */
  expired: string
  /** The last line of a sequence: the order form's own product and its «Order» button. */
  closing: (product: string, price: string) => string
  /** The line before a product's «Order» button after its other pictures. */
  pictureLine: (name: string, price: string) => string
}

export const APP_TEXTS: Readonly<Record<ReplyLang, AppTexts>> = {
  ckb: {
    imagesText: 'سڵاو 👋 وێنەکانمان بۆت ئامادە کردووە، دوگمەی خوارەوە دابگرە.',
    imagesButton: 'وێنەکان ببینە',
    orderReply: 'سڵاو بەڕێز، فۆڕمی داواکاریمان لە نامەی تایبەت بۆ ناردیت 🌷',
    orderIntro: (product, price) => `سڵاو 👋 بۆ داواکردنی «${product}»${price ? ` (${price})` : ''} دوگمەی «داواکردن» دابگرە، چەند پرسیارێکی کورتت لێ دەکەین.`,
    orderButton: '🛒 داواکردن',
    cardTitle: 'سڵاو 👋 وێنەکانمان بۆت ئامادەن',
    voiceLine: 'پەیامێکی دەنگیمان بۆ ناردیت 🎙️',
    listen: 'گوێ بگرە',
    readMore: 'زیاتر بخوێنەوە',
    seeAll: 'هەموو جۆرەکان ببینە',
    morePictures: 'وێنەی زیاتر',
    kinds: (count) => `${count} جۆر`,
    fromPrice: (price) => `لە ${price} دەست پێدەکات`,
    soldOut: 'ئێستا هیچ جۆرێک بەردەست نییە.',
    ranOut: 'ببورە، ئەم جۆرە تەواو بووە. ئەمانەی خوارەوە بەردەستن:',
    expired: 'ببورە، ئەم دوگمەیە ئیتر کار ناکات. تکایە دووبارە کۆمێنتێک لەژێر پۆستەکە بنووسە 🌷',
    closing: (product, price) => `بۆ داواکردنی «${product}»${price ? ` (${price})` : ''} دوگمەی «داواکردن» دابگرە 🛒`,
    pictureLine: (name, price) => `«${name}»${price ? ` · ${price}` : ''}`,
  },
  ar: {
    imagesText: 'أهلاً 👋 جهّزنا لك الصور، اضغط الزر في الأسفل.',
    imagesButton: 'عرض الصور',
    orderReply: 'أهلاً بك، أرسلنا لك استمارة الطلب في رسالة خاصة 🌷',
    orderIntro: (product, price) => `أهلاً 👋 لطلب «${product}»${price ? ` (${price})` : ''} اضغط زر «اطلب الآن» وسنسألك بعض الأسئلة القصيرة.`,
    orderButton: '🛒 اطلب الآن',
    cardTitle: 'أهلاً 👋 صورنا جاهزة لك',
    voiceLine: 'أرسلنا لك رسالة صوتية 🎙️',
    listen: 'استمع',
    readMore: 'اقرأ المزيد',
    seeAll: 'عرض كل الأنواع',
    morePictures: 'صور أكثر',
    kinds: (count) => (count === 2 ? 'نوعان' : `${count} أنواع`),
    fromPrice: (price) => `ابتداءً من ${price}`,
    soldOut: 'لا يوجد أي نوع متوفر حالياً.',
    ranOut: 'عذراً، نفد هذا النوع. هذه الأنواع المتوفرة:',
    expired: 'عذراً، هذا الزر لم يعد يعمل. اكتب تعليقاً جديداً تحت المنشور من فضلك 🌷',
    closing: (product, price) => `لطلب «${product}»${price ? ` (${price})` : ''} اضغط زر «اطلب الآن» 🛒`,
    pictureLine: (name, price) => `«${name}»${price ? ` · ${price}` : ''}`,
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
  if (form && orderable(template) && options.platform === 'facebook') {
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

/**
 * The private message as planned for one comment: the blocks that go, in the owner's order, with what each
 * carries for this buyer's language (sequence.ts turns it into the first message and what follows a tap).
 */
export interface PlannedMessage {
  /** The blocks that go: the template's (or the questions'), without what the plan, the platform or the taps leave out. */
  blocks: ReplyBlock[]
  /** The text block's text (the questions' answers joined, for questions); with products first, the text kept for the cover card's title. */
  text: string
  /** The voice block's recording for this buyer: the Arabic one for Arabic when there is one (Media id). */
  voice: string | null
  /** The pictures block's pictures (Media ids). */
  images: string[]
  /** The products block's products, in stock or not (stock is looked at when the cards go). */
  products: TemplateProduct[]
  /** The owner's headline ('': the text's first line, cut to 80 characters, or the app's own words). */
  headline: string
  /** The words on the button that brings the other blocks ('': the app's own words, in the buyer's language). */
  moreButton: string
  /** Today's order line: the text carries the order form's own button (`WB_ORD:`), made for a comment that asked to order. */
  order: boolean
  /** Whether product cards carry «Order»: Facebook, a paid plan, the form on, taps coming back. */
  form: boolean
  /** The order form's own product, for the closing order line after a tap (Facebook, paid plan, form on, no products block); else null. */
  orderLine: { product: string; price: string } | null
  lang: ReplyLang
  /** Blocks or buttons left out because the page does not send its taps to the app. */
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
/** A recording for the buyer: the Arabic one for Arabic buyers when there is one. */
const voiceIn = (voice: TemplateVoice | null, arabic: boolean): string | null => (voice ? (arabic && voice.mediaAr ? voice.mediaAr : voice.media) : null)

/** The first line of a text, at most `max` characters (cut with "…"): a card's title when the owner wrote no headline. */
export function firstLine(text: string, max = HEADLINE_MAX): string {
  const line = text.split(/\r?\n/).find((part) => part.trim())?.trim() ?? ''
  const letters = [...line]
  return letters.length <= max ? line : `${letters.slice(0, max - 1).join('').trimEnd()}…`
}

/**
 * The reply and the private message for a comment, from what it asked and the template as it is now (a question
 * taken out since is skipped; an order form turned off since gives way to the questions, then the usual replies).
 * `taps`: whether a tap on the message's buttons can come back (the page sends its messages to the app); without
 * it only a first block that needs no tap goes: the text, or a voice note on Facebook (pictures, products and
 * buttons are left out). The free plan keeps text and pictures (voice and products are for the paid plans).
 */
export function planAnswer(
  template: Template,
  ask: Partial<CommentAsk>,
  options: { paid: boolean; platform: 'facebook' | 'instagram'; random: () => number; taps?: boolean },
): Planned {
  const taps = options.taps ?? true
  const facebook = options.platform === 'facebook'
  let noTaps = false
  const lang: ReplyLang = options.paid && ask.lang === 'ar' ? 'ar' : 'ckb'
  const arabic = lang === 'ar'
  const words = APP_TEXTS[lang]
  // The button's words: the owner's for Kurdish, the app's own for Arabic (as the pictures' button always was).
  const moreButton = arabic ? '' : template.moreButton.trim()
  const topics = options.paid ? (ask.topics ?? []).map((key) => topicOf(template, key)).filter((topic): topic is TemplateTopic => Boolean(topic)) : []

  /** Only what needs no tap goes when taps cannot come back; says whether something was left out. */
  const gated = (blocks: ReplyBlock[]): ReplyBlock[] => {
    if (taps) return blocks
    const head = blocks[0]
    const kept = head === 'text' || (head === 'voice' && facebook) ? [head] : []
    if (kept.length !== blocks.length) noTaps = true
    return kept
  }
  /** The order form's own product, for the line that closes a sequence (Facebook, paid plan, form on, taps come back). */
  const formOn = Boolean(options.paid && facebook && taps && template.order?.on)
  const ownProduct = formOn && template.order?.product ? { product: template.order.product, price: template.order.price } : null
  const message = (parts: Partial<PlannedMessage> & Pick<PlannedMessage, 'blocks' | 'text'>): PlannedMessage => ({
    voice: null,
    images: [],
    products: [],
    headline: '',
    moreButton,
    order: false,
    form: false,
    orderLine: null,
    lang,
    ...parts,
    ...(noTaps ? { noTaps } : {}),
  })

  // What the asked questions answer: their texts, one recording, their pictures; the blocks in their order.
  const texts: string[] = []
  const images: string[] = []
  let voice: string | null = null
  const kinds: TopicBlock[] = []
  for (const topic of topics) {
    for (const block of topic.blocks) if (!kinds.includes(block)) kinds.push(block)
    if (topic.blocks.includes('text')) {
      const text = textIn(arabic, topic.message, topic.messageAr)
      if (text && !texts.includes(text)) texts.push(text)
    }
    if (topic.blocks.includes('voice')) voice ??= voiceIn(topic.voice, arabic)
    if (topic.blocks.includes('images')) for (const id of topic.images) if (!images.includes(id) && images.length < OFFER_IMAGES_MAX) images.push(id)
  }
  const answerText = texts.join('\n\n')
  const answerBlocks: ReplyBlock[] = kinds.filter((kind) => (kind === 'text' ? Boolean(answerText) : kind === 'voice' ? Boolean(voice) : images.length > 0))

  const form = template.order
  // Asked to order (and maybe a question too, "how much? I want one"): with products, the products' first
  // message; else the answers' texts, then the form's button (the one message has room for one kind of button:
  // the pictures wait for another comment).
  const ordering = options.paid && ask.order && facebook && form && orderable(template)
  if (ordering && !taps) noTaps = true
  if (ordering && taps) {
    if (template.products.length) {
      return {
        reply: words.orderReply,
        message: message({ blocks: ['products'], text: textIn(arabic, template.dmText, template.dmTextAr), products: template.products, headline: template.headline.trim(), form: true }),
        by: 'order',
      }
    }
    const text = [...texts, words.orderIntro(form.product, form.price)].join('\n\n')
    return { reply: words.orderReply, message: message({ blocks: ['text'], text, order: true, form: true }), by: 'order' }
  }

  const first = topics[0]
  if (first) {
    const blocks = gated(answerBlocks)
    return {
      reply: pickText(inLang(arabic, first.replies, first.repliesAr), options.random),
      message: blocks.length ? message({ blocks, text: answerText, voice, images, orderLine: ownProduct }) : null,
      by: 'topics',
    }
  }
  const reply = pickText(inLang(arabic, template.replies, template.repliesAr), options.random)
  if (!template.dm) return { reply, message: null, by: 'default' }
  const own = textIn(arabic, template.dmText, template.dmTextAr)
  const recording = options.paid ? voiceIn(template.voice, arabic) : null
  const pictures = template.images.slice(0, TEMPLATE_IMAGES_MAX)
  const products = options.paid ? template.products : []
  const blocks = gated(
    template.blocks.filter((block) => (block === 'text' ? Boolean(own) : block === 'voice' ? Boolean(recording) : block === 'images' ? pictures.length > 0 : products.length > 0)),
  )
  if (!blocks.length) return { reply, message: null, by: 'default' }
  return {
    reply,
    // What a block carries goes only with its block (a template saved before blocks may hold more than its message sends).
    message: message({
      blocks,
      text: own,
      voice: blocks.includes('voice') ? recording : null,
      images: blocks.includes('images') ? pictures : [],
      products: blocks.includes('products') ? products : [],
      headline: template.headline.trim(),
      form: formOn && orderable(template),
      orderLine: blocks.includes('products') ? null : ownProduct,
    }),
    by: 'default',
  }
}

// ------------------------------------------------------------------ templates saved before blocks

/** The blocks a private message made before blocks (`dmSend`) comes to. */
const blocksOfSend = (send: ReplySend): ReplyBlock[] => (send === 'both' ? ['text', 'images'] : send === 'images' ? ['images'] : ['text'])
const topicBlocksOfSend = (send: ReplySend): TopicBlock[] => (send === 'both' ? ['text', 'images'] : send === 'images' ? ['images'] : ['text'])

const asBlocks = <T extends string>(value: unknown, allowed: readonly T[]): T[] | null => {
  if (!Array.isArray(value)) return null
  const blocks = value.filter((block): block is T => (allowed as readonly unknown[]).includes(block))
  return [...new Set(blocks)]
}

const asVoice = (value: unknown): TemplateVoice | null => {
  if (!value || typeof value !== 'object') return null
  const { media, mediaAr, seconds } = value as Record<string, unknown>
  if (typeof media !== 'string' || !VOICE_ID.test(media)) return null
  return { media, mediaAr: typeof mediaAr === 'string' && VOICE_ID.test(mediaAr) ? mediaAr : null, seconds: typeof seconds === 'number' && seconds > 0 ? Math.ceil(seconds) : 1 }
}

const textOr = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const listOrNull = (value: unknown): string[] | null => (Array.isArray(value) && value.length && value.every((item) => typeof item === 'string') ? (value as string[]) : null)

const asProduct = (value: TemplateProduct): TemplateProduct => ({
  id: value.id,
  name: textOr(value.name),
  nameAr: textOr(value.nameAr),
  price: textOr(value.price),
  line: textOr(value.line),
  lineAr: textOr(value.lineAr),
  images: Array.isArray(value.images) ? value.images : [],
  sizes: listOrNull(value.sizes),
  colors: listOrNull(value.colors),
  inStock: value.inStock !== false,
})

/** What a template is saved with: its own fields, and (an older one) the fields a template had before blocks. */
export type StoredTemplate = Pick<Template, 'id' | 'ownerId' | 'name' | 'replies' | 'tag' | 'dm' | 'dmText' | 'createdAt' | 'updatedAt'> &
  Partial<Omit<Template, 'topics'>> & { topics?: unknown; dmSend?: unknown; imageButton?: unknown }

/**
 * A template's parts as kept (old templates are read with these defaults): the Arabic texts, the questions and
 * the order form of before, and the blocks: a template saved before them reads as the blocks that send what it
 * always sent (`dmSend` text → text; both → text and pictures, with the pictures' button as the continue button;
 * images → pictures). Converted when read, so there is no one-off change of the database.
 */
export function withParts(template: StoredTemplate): Template {
  const { dmSend, imageButton, topics, ...rest } = template
  const images = Array.isArray(rest.images) ? rest.images : []
  const send: ReplySend = (REPLY_SENDS as readonly string[]).includes(dmSend as string) ? (dmSend as ReplySend) : images.length ? 'both' : 'text'
  const rawTopics = Array.isArray(topics) ? (topics as (Omit<TemplateTopic, 'blocks' | 'voice'> & { blocks?: unknown; voice?: unknown; send?: unknown })[]) : []
  return {
    ...rest,
    repliesAr: Array.isArray(rest.repliesAr) ? rest.repliesAr : [],
    dmTextAr: typeof rest.dmTextAr === 'string' ? rest.dmTextAr : '',
    blocks: asBlocks(rest.blocks, REPLY_BLOCKS) ?? blocksOfSend(send),
    headline: textOr(rest.headline),
    moreButton: typeof rest.moreButton === 'string' ? rest.moreButton : textOr(imageButton),
    voice: asVoice(rest.voice),
    images,
    products: Array.isArray(rest.products) ? rest.products.map(asProduct) : [],
    topics: rawTopics.map(({ send: topicSend, ...topic }) => ({
      ...topic,
      blocks: asBlocks(topic.blocks, TOPIC_BLOCKS) ?? topicBlocksOfSend((REPLY_SENDS as readonly string[]).includes(topicSend as string) ? (topicSend as ReplySend) : topic.images?.length ? 'both' : 'text'),
      voice: asVoice(topic.voice),
      images: Array.isArray(topic.images) ? topic.images : [],
    })),
    order: rest.order && typeof rest.order === 'object' ? withLists(rest.order) : null,
  }
}

/** The old fields a template has for an app tab opened before blocks (`dmSend`, `imageButton`): read from its blocks. */
export function legacyFields(template: Pick<Template, 'blocks' | 'moreButton' | 'images'>): { dmSend: ReplySend; imageButton: string } {
  const text = template.blocks.includes('text')
  const pictures = template.blocks.includes('images') && template.images.length > 0
  return { dmSend: text && pictures ? 'both' : pictures ? 'images' : 'text', imageButton: pictures ? template.moreButton : '' }
}

// ------------------------------------------------------------------ checking what the app sends

const invalid = (field: string) => new HttpError(400, 'invalid', { field })

function readText(value: unknown, field: string, { max = TEXT_MAX, required = false, bytes = true } = {}): string {
  if (value !== undefined && typeof value !== 'string') throw invalid(field)
  const text = typeof value === 'string' ? value.trim() : ''
  if ((required && !text) || [...text].length > max || (bytes && Buffer.byteLength(text, 'utf8') > INSTAGRAM_TEXT_BYTES)) throw invalid(field)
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

/** A list of picture ids (the customer's own uploads are checked by the caller): at most `max`, none twice. */
export function readImages(value: unknown, field: string, { max = TEMPLATE_IMAGES_MAX, min = 0 } = {}): string[] {
  if (value === undefined) {
    if (min > 0) throw invalid(field)
    return []
  }
  if (!Array.isArray(value) || value.length > max || value.length < min || value.some((id) => typeof id !== 'string' || !IMAGE_ID.test(id)) || new Set(value).size !== value.length) {
    throw invalid(field)
  }
  return value as string[]
}

function readSend(value: unknown, field: string): ReplySend {
  if (!(REPLY_SENDS as readonly unknown[]).includes(value)) throw invalid(field)
  return value as ReplySend
}

/** The blocks a message is made of, each kind once, in the owner's order. */
export function readBlocks<T extends string>(value: unknown, field: string, allowed: readonly T[]): T[] {
  if (!Array.isArray(value) || value.length > allowed.length || value.some((block) => !(allowed as readonly unknown[]).includes(block)) || new Set(value).size !== value.length) throw invalid(field)
  return value as T[]
}

/**
 * A voice block's recordings: the main one, an optional Arabic one (both WAV files the customer uploaded; the
 * caller checks they are theirs and sets the length from the file), or null for none.
 */
export function readVoice(value: unknown, field: string): TemplateVoice | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw invalid(field)
  const item = value as Record<string, unknown>
  const unknown = Object.keys(item).find((key) => !['media', 'mediaAr', 'seconds'].includes(key))
  if (unknown) throw new HttpError(400, 'unknown_field', { field: `${field}.${unknown}` })
  if (typeof item.media !== 'string' || !VOICE_ID.test(item.media)) throw invalid(`${field}.media`)
  if (item.mediaAr !== undefined && item.mediaAr !== null && (typeof item.mediaAr !== 'string' || !VOICE_ID.test(item.mediaAr) || item.mediaAr === item.media)) throw invalid(`${field}.mediaAr`)
  if (item.seconds !== undefined && (typeof item.seconds !== 'number' || !Number.isFinite(item.seconds) || item.seconds < 0 || item.seconds > 600)) throw invalid(`${field}.seconds`)
  return { media: item.media, mediaAr: typeof item.mediaAr === 'string' ? item.mediaAr : null, seconds: Math.max(1, Math.ceil(typeof item.seconds === 'number' ? item.seconds : 1)) }
}

/** What a card's subtitle says for a product: its price and short line, joined (at most CARD_TEXT_MAX characters). */
export const cardLine = (price: string, line: string): string => [price.trim(), line.trim()].filter(Boolean).join(CARD_SEPARATOR)

/**
 * A template's products: at most ten, in the order the buyer gets them. Each has a name, one to five pictures
 * (the customer's own: the caller checks), a price and a short line that share the card's 80 characters (in
 * Kurdish, and in Arabic when its name or line is given), and its own sizes and colours or none (the order
 * form's lists then). One without an id gets one here.
 */
export function readProducts(value: unknown): TemplateProduct[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > PRODUCTS_MAX) throw invalid('products')
  const ids = new Set<string>()
  return value.map((raw: unknown, index) => {
    const field = `products.${index}`
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid(field)
    const item = raw as Record<string, unknown>
    const unknown = Object.keys(item).find((key) => !['id', 'name', 'nameAr', 'price', 'line', 'lineAr', 'images', 'sizes', 'colors', 'inStock'].includes(key))
    if (unknown) throw new HttpError(400, 'unknown_field', { field: `${field}.${unknown}` })
    const id = item.id === undefined ? `pr_${randomBytes(4).toString('hex')}` : item.id
    if (typeof id !== 'string' || !PRODUCT_ID.test(id) || ids.has(id)) throw invalid(`${field}.id`)
    ids.add(id)
    const price = readText(item.price, `${field}.price`, { max: PRICE_MAX, bytes: false })
    const line = readText(item.line, `${field}.line`, { max: CARD_TEXT_MAX, bytes: false })
    const lineAr = readText(item.lineAr, `${field}.lineAr`, { max: CARD_TEXT_MAX, bytes: false })
    if ([...cardLine(price, line)].length > CARD_TEXT_MAX) throw invalid(`${field}.line`)
    if ([...cardLine(price, lineAr)].length > CARD_TEXT_MAX) throw invalid(`${field}.lineAr`)
    // Own sizes and colours: buttons in the form (at most 12, 20 characters each); none: the form's lists.
    const choices = (key: 'sizes' | 'colors') => {
      if (item[key] === undefined || item[key] === null) return null
      const list = readWords(item[key], `${field}.${key}`, { max: ORDER_CHOICES_MAX, length: BUTTON_MAX, exact: true })
      return list.length ? list : null
    }
    if (item.inStock !== undefined && typeof item.inStock !== 'boolean') throw invalid(`${field}.inStock`)
    return {
      id,
      name: readText(item.name, `${field}.name`, { max: HEADLINE_MAX, required: true, bytes: false }),
      nameAr: readText(item.nameAr, `${field}.nameAr`, { max: HEADLINE_MAX, bytes: false }),
      price,
      line,
      lineAr,
      images: readImages(item.images, `${field}.images`, { max: PRODUCT_IMAGES_MAX, min: 1 }),
      sizes: choices('sizes'),
      colors: choices('colors'),
      inStock: item.inStock !== false,
    }
  })
}

/**
 * A template's questions: at most ten, one of each kind the app offers (any number of the owner's own). Each
 * answers with its blocks (text, a recording, pictures: no products), as the app composes them; an app tab
 * opened before blocks sends `send` (text, images or both) instead.
 */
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
    const unknown = Object.keys(item).find((key) => !['id', 'kind', 'name', 'words', 'replies', 'repliesAr', 'send', 'blocks', 'message', 'messageAr', 'voice', 'images'].includes(key))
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
    const blocks = item.blocks === undefined ? topicBlocksOfSend(readSend(item.send ?? 'text', `${field}.send`)) : readBlocks(item.blocks, `${field}.blocks`, TOPIC_BLOCKS)
    if (!blocks.length) throw invalid(`${field}.blocks`)
    const images = readImages(item.images, `${field}.images`)
    if (blocks.includes('images') ? images.length === 0 : images.length > 0) throw invalid(`${field}.images`)
    const voice = readVoice(item.voice, `${field}.voice`)
    if (blocks.includes('voice') ? !voice : voice) throw invalid(`${field}.voice`)
    topics.push({
      id,
      kind,
      name: kind === 'custom' ? name : '',
      words: readWords(item.words, `${field}.words`, { min: 1 }),
      replies: readTexts(item.replies, `${field}.replies`, { min: 1 }),
      repliesAr: readTexts(item.repliesAr, `${field}.repliesAr`),
      blocks,
      message: readText(item.message, `${field}.message`, { required: blocks.includes('text') }),
      messageAr: readText(item.messageAr, `${field}.messageAr`),
      voice,
      images,
    })
  })
  return topics
}

/**
 * The order form: what it asks and offers; something to order and words to find, while it is on. With a products
 * block the products bring their own names and prices, so the form's own product may be empty.
 */
export function readOrderForm(value: unknown, { products = false } = {}): TemplateOrderForm | null {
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
    product: readText(item.product, 'order.product', { max: PRODUCT_MAX, required: on && !products, bytes: false }),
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

/** Every recording a template's questions use. */
export const topicVoices = (topics: readonly TemplateTopic[]): string[] => [...new Set(topics.flatMap((topic) => (topic.voice ? [topic.voice.media, ...(topic.voice.mediaAr ? [topic.voice.mediaAr] : [])] : [])))]
