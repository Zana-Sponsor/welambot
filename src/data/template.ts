import type { OrderForm, ReplyBlock, Template, TemplateImage, TemplateMedia, TemplateProduct, TemplateTopic, TemplateVoice, TopicBlock } from './demo'
import { REPLY_BLOCKS, TOPIC_BLOCKS } from './demo'

/*
 * A template in any of its shapes: as the server sends it, or as an older demo saved it in the browser. Before
 * blocks a private message was its text, pictures behind a button, or both (`dmSend`, `imageButton`; a question's
 * `send`); now it is a list of blocks. This reads either, so nothing saved is lost and no migration is needed
 * (the server does the same when it reads a template: server/src/answers.ts).
 */

interface RawMedia {
  id?: unknown
  url?: unknown
}
interface RawVoice {
  media?: RawMedia | null
  mediaAr?: RawMedia | null
  seconds?: unknown
}
interface RawProduct extends Partial<Omit<TemplateProduct, 'images' | 'sizes' | 'colors'>> {
  images?: unknown
  sizes?: string[] | null
  colors?: string[] | null
}
interface RawTopic extends Partial<Omit<TemplateTopic, 'images' | 'voice'>> {
  send?: unknown
  images?: unknown
  voice?: RawVoice | null
}
export interface RawTemplate extends Partial<Omit<Template, 'images' | 'voice' | 'products' | 'topics'>> {
  id: string
  name: string
  replies: string[]
  tag: boolean
  dm: boolean
  dmText: string
  images?: unknown
  voice?: RawVoice | null
  products?: RawProduct[] | null
  topics?: RawTopic[] | null
  /** Before blocks: what the private message carried (text, pictures or both), and the pictures' button. */
  dmSend?: unknown
  imageButton?: unknown
  /** Older still (the demo's first version): a switch for the pictures. */
  sendImages?: boolean
}

type Send = 'text' | 'images' | 'both'
const isSend = (value: unknown): value is Send => value === 'text' || value === 'images' || value === 'both'

/** The blocks an older template's `send` stands for (the server does the same). */
export const blocksOfSend = (send: Send): TopicBlock[] => (send === 'both' ? ['text', 'images'] : send === 'images' ? ['images'] : ['text'])

const mediaOf = (value: unknown): TemplateMedia | null => {
  const item = value as RawMedia | null | undefined
  return item && typeof item.id === 'string' && typeof item.url === 'string' ? { id: item.id, url: item.url } : null
}

/** Pictures: objects with an id and an address (an older demo kept plain addresses). */
export const picturesOf = (list: unknown): TemplateImage[] =>
  (Array.isArray(list) ? (list as unknown[]) : []).flatMap((image, index) => {
    if (typeof image === 'string') return [{ id: `img-${index}`, url: image }]
    const found = mediaOf(image)
    return found ? [found] : []
  })

const voiceOf = (raw: RawVoice | null | undefined): TemplateVoice | null => {
  const main = mediaOf(raw?.media)
  if (!main) return null
  const seconds = typeof raw?.seconds === 'number' && Number.isFinite(raw.seconds) ? Math.max(1, Math.ceil(raw.seconds)) : 1
  return { media: main, mediaAr: mediaOf(raw?.mediaAr), seconds }
}

/** The known blocks of a list, each once; null when it is not a list at all. */
function blocksIn<T extends ReplyBlock>(list: unknown, allowed: readonly T[]): T[] | null {
  if (!Array.isArray(list)) return null
  return [...new Set(list.filter((block): block is T => (allowed as readonly unknown[]).includes(block)))]
}

const wordsOf = (list: unknown): string[] => (Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [])

function productOf(raw: RawProduct): TemplateProduct | null {
  if (typeof raw.id !== 'string') return null
  return {
    id: raw.id,
    name: raw.name ?? '',
    nameAr: raw.nameAr ?? '',
    price: raw.price ?? '',
    line: raw.line ?? '',
    lineAr: raw.lineAr ?? '',
    images: picturesOf(raw.images),
    sizes: wordsOf(raw.sizes),
    colors: wordsOf(raw.colors),
    inStock: raw.inStock !== false,
  }
}

function topicOf(raw: RawTopic): TemplateTopic {
  const images = picturesOf(raw.images)
  return {
    id: raw.id ?? '',
    kind: raw.kind ?? 'custom',
    name: raw.name ?? '',
    words: wordsOf(raw.words),
    replies: wordsOf(raw.replies),
    repliesAr: wordsOf(raw.repliesAr),
    blocks: blocksIn(raw.blocks, TOPIC_BLOCKS) ?? blocksOfSend(isSend(raw.send) ? raw.send : images.length ? 'both' : 'text'),
    message: raw.message ?? '',
    messageAr: raw.messageAr ?? '',
    voice: voiceOf(raw.voice),
    images,
  }
}

/** Any version of a template as the app's: blocks, a headline, the button's words, a recording and products. */
export function normalizeTemplate(raw: RawTemplate): Template {
  const images = picturesOf(raw.images)
  // An older demo had a switch for its pictures; a server's older template has them whenever it has any.
  const send: Send = isSend(raw.dmSend) ? raw.dmSend : (raw.sendImages ?? true) && images.length ? 'both' : 'text'
  const order: OrderForm | null = raw.order ?? null
  return {
    id: raw.id,
    name: raw.name,
    replies: raw.replies,
    repliesAr: raw.repliesAr ?? [],
    tag: raw.tag,
    dm: raw.dm,
    blocks: blocksIn(raw.blocks, REPLY_BLOCKS) ?? blocksOfSend(send),
    dmText: raw.dmText,
    dmTextAr: raw.dmTextAr ?? '',
    headline: typeof raw.headline === 'string' ? raw.headline : '',
    // Before blocks the button's words belonged to the pictures alone.
    moreButton: typeof raw.moreButton === 'string' ? raw.moreButton : typeof raw.imageButton === 'string' ? raw.imageButton : '',
    voice: voiceOf(raw.voice),
    images,
    products: (raw.products ?? []).flatMap((product) => productOf(product) ?? []),
    topics: (raw.topics ?? []).map(topicOf),
    order,
  }
}
