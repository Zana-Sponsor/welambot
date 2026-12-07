import { randomBytes } from 'node:crypto'
import { HttpError } from './http.ts'
import { IMAGE_ID, INSTAGRAM_TEXT_BYTES, VOICE_ID } from './meta.ts'
import {
  HEADLINE_MAX,
  REPLY_BLOCKS,
  REPLY_SENDS,
  TEMPLATE_IMAGES_MAX,
  TOPIC_BLOCKS,
  TOPIC_KINDS,
  TOPICS_MAX,
  type ReplyBlock,
  type ReplySend,
  type Template,
  type TemplateTopic,
  type TemplateVoice,
  type TopicBlock,
  type TopicKind,
} from './types.ts'
import { firstWord, fold, langOf, prepare, type ReplyLang } from './words.ts'

/*
 * What a comment gets, beyond a template's usual replies (pages on a paid plan): the answer to the question it
 * asked (its price, the address, delivery...: a reply under it and a private message, each in Kurdish or, for a
 * comment written in Arabic, in Arabic when the owner wrote it). The comment's words are read once, when it comes
 * in; only what it asked is kept with its job, never the words.
 *
 * The private message is the owner's blocks (text, voice, pictures), in their order. Meta allows one message
 * before the buyer answers, so the first block is that message and the others follow the buyer's first tap
 * (sequence.ts builds them; replies.ts sends them). Also here: a template's blocks and questions as the app sends
 * them, checked, and templates saved before blocks read as blocks.
 */

const TEXT_MAX = 1000
const REPLIES_MAX = 5
const WORDS_MAX = 40
const WORD_MAX = 40
const TOPIC_NAME_MAX = 30
/** Pictures in one private message's offer, when several questions are answered together. */
const OFFER_IMAGES_MAX = 10
const TOPIC_ID = /^t_[0-9a-f]{8}$/

/** A question's key in a job and in the statistics: its kind, or `c:` + its id for the owner's own. */
export const topicKey = (topic: Pick<TemplateTopic, 'kind' | 'id'>): string => (topic.kind === 'custom' ? `c:${topic.id}` : topic.kind)

/** The template's question a key names (the template may have changed since), or undefined. */
export const topicOf = (template: Pick<Template, 'topics'>, key: string): TemplateTopic | undefined =>
  template.topics.find((topic) => topicKey(topic) === key)

// ------------------------------------------------------------------ the app's own words

/** What the app says for the owner where the owner wrote nothing: in Kurdish and in Arabic. */
export interface AppTexts {
  imagesText: string
  /** «See the pictures»: the continue button before the pictures. */
  imagesButton: string
  /** The title of the pictures' card when the owner wrote no headline and no text. */
  cardTitle: string
  /** Instagram's first message when it starts with a voice note (a line and «Listen»). */
  voiceLine: string
  /** The continue buttons: before a voice note, before the text. */
  listen: string
  readMore: string
  /** One polite line for a tap that is not the commenter's or comes too late. */
  expired: string
}

export const APP_TEXTS: Readonly<Record<ReplyLang, AppTexts>> = {
  ckb: {
    imagesText: 'سڵاو 👋 وێنەکانمان بۆت ئامادە کردووە، دوگمەی خوارەوە دابگرە.',
    imagesButton: 'وێنەکان ببینە',
    cardTitle: 'سڵاو 👋 وێنەکانمان بۆت ئامادەن',
    voiceLine: 'پەیامێکی دەنگیمان بۆ ناردیت 🎙️',
    listen: 'گوێ بگرە',
    readMore: 'زیاتر بخوێنەوە',
    expired: 'ببورە، ئەم دوگمەیە ئیتر کار ناکات. تکایە دووبارە کۆمێنتێک لەژێر پۆستەکە بنووسە 🌷',
  },
  ar: {
    imagesText: 'أهلاً 👋 جهّزنا لك الصور، اضغط الزر في الأسفل.',
    imagesButton: 'عرض الصور',
    cardTitle: 'أهلاً 👋 صورنا جاهزة لك',
    voiceLine: 'أرسلنا لك رسالة صوتية 🎙️',
    listen: 'استمع',
    readMore: 'اقرأ المزيد',
    expired: 'عذراً، هذا الزر لم يعد يعمل. اكتب تعليقاً جديداً تحت المنشور من فضلك 🌷',
  },
}

// ------------------------------------------------------------------ reading a comment

/** What a comment asked: the template's questions (their keys, in the template's order), and its language. */
export interface CommentAsk {
  topics: string[]
  lang: ReplyLang
}

/** Reads a comment's words against a template's questions (only for a page on a paid plan). */
export function readComment(template: Template, text: string | null, options: { paid: boolean }): CommentAsk {
  if (!text || !options.paid) return { topics: [], lang: 'ckb' }
  const comment = prepare(text)
  let matched: string | null = null
  const topics: string[] = []
  for (const topic of template.topics) {
    const word = firstWord(comment, topic.words)
    if (!word) continue
    topics.push(topicKey(topic))
    matched ??= word
  }
  return { topics, lang: langOf(text, matched) }
}

// ------------------------------------------------------------------ what goes out

/**
 * The private message as planned for one comment: the blocks that go, in the owner's order, with what each
 * carries for this buyer's language (sequence.ts turns it into the first message and what follows a tap).
 */
export interface PlannedMessage {
  /** The blocks that go: the template's (or the questions'), without what the plan, the platform or the taps leave out. */
  blocks: ReplyBlock[]
  /** The text block's text (the questions' answers joined, for questions). */
  text: string
  /** The voice block's recording for this buyer: the Arabic one for Arabic when there is one (Media id). */
  voice: string | null
  /** The pictures block's pictures (Media ids). */
  images: string[]
  /** The owner's headline ('': the text's first line, cut to 80 characters, or the app's own words). */
  headline: string
  /** The words on the button that brings the other blocks ('': the app's own words, in the buyer's language). */
  moreButton: string
  lang: ReplyLang
  /** Blocks or buttons left out because the page does not send its taps to the app. */
  noTaps?: boolean
}

export interface Planned {
  /** The public reply's text (the mention, if any, is added when it is sent). */
  reply: string
  /** Null: no private message. */
  message: PlannedMessage | null
  /** What decided it: the questions asked, or the template's usual replies. */
  by: 'topics' | 'default'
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
 * taken out since is skipped). `taps`: whether a tap on the message's buttons can come back (the page sends its
 * messages to the app); without it only a first block that needs no tap goes: the text, or a voice note on
 * Facebook (pictures and buttons are left out). The free plan keeps text and pictures (voice is for the paid plans).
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
  const message = (parts: Partial<PlannedMessage> & Pick<PlannedMessage, 'blocks' | 'text'>): PlannedMessage => ({
    voice: null,
    images: [],
    headline: '',
    moreButton,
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

  const first = topics[0]
  if (first) {
    const blocks = gated(answerBlocks)
    return {
      reply: pickText(inLang(arabic, first.replies, first.repliesAr), options.random),
      message: blocks.length ? message({ blocks, text: answerText, voice, images }) : null,
      by: 'topics',
    }
  }
  const reply = pickText(inLang(arabic, template.replies, template.repliesAr), options.random)
  if (!template.dm) return { reply, message: null, by: 'default' }
  const own = textIn(arabic, template.dmText, template.dmTextAr)
  const recording = options.paid ? voiceIn(template.voice, arabic) : null
  const pictures = template.images.slice(0, TEMPLATE_IMAGES_MAX)
  const blocks = gated(template.blocks.filter((block) => (block === 'text' ? Boolean(own) : block === 'voice' ? Boolean(recording) : pictures.length > 0)))
  if (!blocks.length) return { reply, message: null, by: 'default' }
  return {
    reply,
    // What a block carries goes only with its block (a template saved before blocks may hold more than its message sends).
    message: message({
      blocks,
      text: own,
      voice: blocks.includes('voice') ? recording : null,
      images: blocks.includes('images') ? pictures : [],
      headline: template.headline.trim(),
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

/**
 * What a template is saved with: its own fields, (an older one) the fields a template had before blocks, and
 * (one saved before products and order forms were taken out of Welambot) those two, which are left out.
 */
export type StoredTemplate = Pick<Template, 'id' | 'ownerId' | 'name' | 'replies' | 'tag' | 'dm' | 'dmText' | 'createdAt' | 'updatedAt'> &
  Partial<Omit<Template, 'topics'>> & { topics?: unknown; dmSend?: unknown; imageButton?: unknown; products?: unknown; order?: unknown }

/**
 * A template's parts as kept (old templates are read with these defaults): the Arabic texts and the questions of
 * before, and the blocks: a template saved before them reads as the blocks that send what it always sent
 * (`dmSend` text → text; both → text and pictures, with the pictures' button as the continue button; images →
 * pictures). Converted when read, so there is no one-off change of the database.
 */
export function withParts(template: StoredTemplate): Template {
  const { dmSend, imageButton, topics, ...stored } = template
  // Products and the order form are gone (a template kept before the database was cleaned of them may still hold them).
  delete stored.products
  delete stored.order
  const rest: Omit<typeof stored, 'products' | 'order'> = stored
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
    topics: rawTopics.map(({ send: topicSend, ...topic }) => ({
      ...topic,
      blocks: asBlocks(topic.blocks, TOPIC_BLOCKS) ?? topicBlocksOfSend((REPLY_SENDS as readonly string[]).includes(topicSend as string) ? (topicSend as ReplySend) : topic.images?.length ? 'both' : 'text'),
      voice: asVoice(topic.voice),
      images: Array.isArray(topic.images) ? topic.images : [],
    })),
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

/** Words to look for, each kept once as matching sees it. */
function readWords(value: unknown, field: string, { min = 0, max = WORDS_MAX, length = WORD_MAX } = {}): string[] {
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
    const key = fold(word)
    if (!key || [...word].length > length) throw invalid(field)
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

/**
 * A template's questions: at most ten, one of each kind the app offers (any number of the owner's own). Each
 * answers with its blocks (text, a recording, pictures), as the app composes them; an app tab opened before
 * blocks sends `send` (text, images or both) instead.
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
