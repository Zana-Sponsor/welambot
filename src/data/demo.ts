import type { PackageId } from './catalog'

/**
 * Demo content in the shape the API will return. Page names and captions are the customers'
 * own words, so they stay in their language whatever language the interface uses.
 */

export interface PagePlan {
  packageId: PackageId
  /** Last day of the plan, YYYY-MM-DD. */
  endsAt: string
  /**
   * The moments it started and ends (ISO), as the server keeps them: a plan ends at the time of day it began.
   * A plan without them (made before they were kept) counts from its days, as if it ended with its last day.
   */
  startsAtIso?: string
  endsAtIso?: string
  /** Posts that may answer at once, as bought (the package's limit when not given). */
  postLimit?: number
}

/** Where a page lives: a Facebook page, or an Instagram professional account (managed the same way). */
export type Platform = 'facebook' | 'instagram'

export interface Page {
  id: string
  name: string
  /** The Facebook page's username, or the Instagram account's, for "open page". */
  handle: string
  /** Page photo URL. */
  picture?: string
  plan: PagePlan | null
  /** The page has had its free plan (it is started once per page). */
  freeUsed?: boolean
  /** Live: the page's comments reach Welambot and it can answer them (false: connect it again). */
  connected?: boolean
  /** Facebook when not given. */
  platform?: Platform
  /** Live: whether its comments can be liked (an Instagram business may not have allowed it). */
  canLike?: boolean
  /** Live: why it cannot answer fully ('no_comments': Instagram's comments permission was not given), or null. */
  problem?: string | null
}

export type MediaType = 'post' | 'reel'

export interface Post {
  id: string
  pageId: string
  type: MediaType
  caption: string
  /** Published day, YYYY-MM-DD. */
  date: string
  active: boolean
  autoLike: boolean
  templateId: string | null
  /** Scheduled on Facebook to publish later: local date and time, YYYY-MM-DDTHH:MM. Replies start when it goes live. */
  scheduledAt?: string
  /** Live: the post's picture on Facebook, and the post itself. */
  image?: string | null
  link?: string | null
}

/** A file a private message carries (a picture or a recording): its id (the server's, or the demo's own) and the address it plays from. */
export interface TemplateMedia {
  id: string
  url: string
}

/** A picture a private message offers. */
export type TemplateImage = TemplateMedia

/**
 * What a private message is made of, each kind at most once, in the order the buyer gets them (the first one is the
 * only message Meta allows before the buyer answers; the rest follows their first tap or reply).
 */
export type ReplyBlock = 'text' | 'voice' | 'images' | 'products'
/** The answers to a question have no products. */
export type TopicBlock = 'text' | 'voice' | 'images'
export const REPLY_BLOCKS: readonly ReplyBlock[] = ['text', 'voice', 'images', 'products']
export const TOPIC_BLOCKS: readonly TopicBlock[] = ['text', 'voice', 'images']

/** The owner's voice recording (mono 16-bit WAV, made in the browser), an optional Arabic one, and the length in seconds. */
export interface TemplateVoice {
  media: TemplateMedia
  mediaAr: TemplateMedia | null
  seconds: number
}

/** One product of a template's products block: a card of its own, with its own «Order» button. */
export interface TemplateProduct {
  /** `pr_` + 8 hex, made here: it stays while the product is kept (cards and orders name it). */
  id: string
  name: string
  nameAr: string
  /** The price as the owner writes it; with the short line it fills the card's 80 characters. */
  price: string
  line: string
  lineAr: string
  /** One to five pictures; the first is the card's. */
  images: TemplateImage[]
  /** This product's own sizes and colours as buttons in the order form; none: the template's lists. */
  sizes: string[]
  colors: string[]
  inStock: boolean
}

/** The questions a template answers by their words (paid plans). */
export type TopicKind = 'price' | 'address' | 'delivery' | 'phone' | 'hours' | 'size' | 'custom'

/** A question a template answers when a comment has one of its words: a reply under it and a private message. */
export interface TemplateTopic {
  /** `t_` + 8 hex, made here: it stays while the question is kept (its statistics follow it). */
  id: string
  kind: TopicKind
  /** The owner's name for their own question (the app names the others). */
  name: string
  words: string[]
  replies: string[]
  repliesAr: string[]
  /** What the answer is made of, in order (text, a recording, pictures: no products). */
  blocks: TopicBlock[]
  message: string
  messageAr: string
  voice: TemplateVoice | null
  images: TemplateImage[]
}

/** What a shop sells (src/data/orderForm.ts: each kind's questions; server/src/types.ts: the same list). */
export type OrderCategory =
  | 'clothing'
  | 'shoes'
  | 'kids'
  | 'bags'
  | 'accessories'
  | 'jewelry'
  | 'perfume'
  | 'beauty'
  | 'cleaning'
  | 'food'
  | 'sweets'
  | 'meals'
  | 'electronics'
  | 'phones'
  | 'home'
  | 'furniture'
  | 'books'
  | 'health'
  | 'sports'
  | 'car'
  | 'flowers'
  | 'pets'
  | 'other'
/** A question the form may ask after the phone, the city and the address. */
export type OrderField = 'model' | 'size' | 'age' | 'color' | 'flavor' | 'weight' | 'quantity' | 'date' | 'message' | 'notes'
/** The questions answered by a choice: the owner's buttons, or the buyer's own words. */
export type ChoiceField = 'model' | 'size' | 'age' | 'color' | 'flavor' | 'weight' | 'date'
/** Each choice question's list of answers in the form. */
export type ChoiceList = 'models' | 'sizes' | 'ages' | 'colors' | 'flavors' | 'weights' | 'dates'

/**
 * The order form (Facebook pages on a paid plan): a comment with one of its words gets its button in the private
 * message, and Messenger asks the buyer's details one by one.
 */
export interface OrderForm {
  on: boolean
  category: OrderCategory
  words: string[]
  product: string
  price: string
  /** Asked after the phone, the city and the address (always asked). */
  fields: OrderField[]
  /** The answers offered as buttons (the buyer may type another). */
  models: string[]
  sizes: string[]
  ages: string[]
  colors: string[]
  flavors: string[]
  weights: string[]
  dates: string[]
  cities: string[]
}

export interface Template {
  id: string
  name: string
  /** Comment replies; one is picked at random each time so Meta does not see repeats. */
  replies: string[]
  /** The same in Arabic, for a comment written in Arabic (paid plans; none: the replies above). */
  repliesAr?: string[]
  /** Mention the commenter in the reply. */
  tag: boolean
  dm: boolean
  /** The private message's blocks, in the order the buyer gets them; the first is the only message before the buyer answers. */
  blocks: ReplyBlock[]
  /** The text block's message, and its Arabic version. */
  dmText: string
  dmTextAr?: string
  /** The title of the first message's card, or its line before a voice note (Instagram); none: the text's first line. */
  headline: string
  /** The words on the button that brings the rest after the first message; none: the app's, fitting what comes next. */
  moreButton: string
  voice: TemplateVoice | null
  /** The pictures block: at most five, one message. */
  images: TemplateImage[]
  /** The products block: at most ten, a card each (paid plans). */
  products: TemplateProduct[]
  /** Answers by question (paid plans). */
  topics?: TemplateTopic[]
  /** The order form (paid plans, Facebook); null: none. */
  order?: OrderForm | null
}

export interface Purchase {
  id: string
  /** YYYY-MM-DD */
  date: string
  packageId: PackageId
  pageId: string
  amount: number
  /** Live: an order waits until its payment is confirmed (no status: paid). */
  status?: 'pending' | 'paid' | 'refunded'
  /** When it was ordered and paid (ISO), its months, and how it was paid, when known. */
  createdAt?: string
  paidAt?: string | null
  months?: number
  method?: string
  /** Bought with a special offer an admin sent the page. */
  special?: boolean
}

/**
 * A special offer an admin sent one page: a package at a special price until a moment, used once. It can be
 * taken while the page's plan runs: its months then go on the end of that plan.
 */
export interface SpecialOffer {
  id: string
  pageId: string
  packageId: PackageId
  /** Iraqi dinars for the whole package. */
  price: number
  /** The admin's words with it (may be empty). */
  note: string
  /** Until then (ISO; the demo's: the end of a day, in this device's time). */
  endsAt: string
}

/**
 * replies, device: worked out on this device. message: an admin's words. planActive, planEnding (5 days before
 * the end), orderCancelled, planEnded: the server's notices about a page's plan (the demo works planEnding out
 * on this device); specialOffer: a special offer an admin sent the page. These are worded here in the app's
 * language.
 */
export type NoticeKind = 'planEnding' | 'replies' | 'device' | 'message' | 'planActive' | 'orderCancelled' | 'planEnded' | 'specialOffer' | 'newOrder'

export interface Notice {
  id: string
  kind: NoticeKind
  pageId?: string
  count?: number
  minutesAgo: number
  read: boolean
  /** A message from Welambot (kind 'message'). */
  title?: string
  body?: string
  /**
   * The plan's package (planActive, orderCancelled, planEnded) or the offer's (specialOffer), and when the plan
   * ends (planActive) or the offer does (specialOffer), YYYY-MM-DD or ISO.
   */
  packageId?: PackageId
  endsAt?: string
  /** The server's own moment for that end (ISO): its time as well as its day (planActive, planEnding). */
  endsAtIso?: string
  /** Whole days left when the server sent it (planEnding). */
  days?: number
  /** A special offer's price and the admin's words with it. */
  price?: number
  note?: string
  /** The page's name when the notice was made, for a page no longer in the list. */
  pageName?: string
  /** A buyer's new order (newOrder): its code, what, and the buyer's first name. */
  code?: string
  product?: string
  buyer?: string
}

export function isoInDays(days: number): string {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + days)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** A moment some days from today at a time of this device's day (ISO), for the demo's plans. */
export function momentInDays(days: number, hours = 14, minutes = 30): string {
  const date = new Date()
  date.setHours(hours, minutes, 0, 0)
  date.setDate(date.getDate() + days)
  return date.toISOString()
}

/** A demo plan's moments: it began `length` days before it ends, `left` days from today, at half past two. */
const moments = (left: number, length: number) => ({ startsAtIso: momentInDays(left - length), endsAtIso: momentInDays(left) })

export function seedPages(): Page[] {
  return [
    { id: 'p1', name: 'دوکانی ئاراس', handle: 'aras.shop', plan: { packageId: 'basic', endsAt: isoInDays(23), ...moments(23, 30) }, freeUsed: true },
    { id: 'p2', name: 'کافێی ڕووناک', handle: 'roonak.cafe', plan: { packageId: 'free', endsAt: isoInDays(3), ...moments(3, 30) }, freeUsed: true },
    // A new page: no plan yet, and its free plan not started.
    { id: 'p3', name: 'جوانکاری لانا', handle: 'lana.beauty', plan: null, freeUsed: false },
    // An Instagram account, managed like a page.
    { id: 'p4', name: 'ئارێز ستایل', handle: 'areez.style', platform: 'instagram', plan: { packageId: 'basic', endsAt: isoInDays(12), ...moments(12, 30) }, freeUsed: true },
  ]
}

const CAPTIONS: Record<string, { post: string[]; reel: string[] }> = {
  p1: {
    post: [
      'کۆکراوەی نوێی پاییز گەیشت، داشکاندنی 20% تا کۆتایی هەفتە',
      'جانتای چەرمی دەستکرد، ڕەنگی قاوەیی و ڕەش',
      'گەیاندنی بێبەرامبەر بۆ هەموو شاری هەولێر',
      'پێڵاوی وەرزشی نوێ، قەبارە 38 تا 45',
      'کاتژمێری دەستی کلاسیک، گەرەنتی یەک ساڵ',
      'نرخەکان لە نامەی تایبەتدا دەنێرین',
      'هەفتەی داهاتوو کۆکراوەی زستان دەگات',
      'سوپاس بۆ 10 هەزار شوێنکەوتوو',
    ],
    reel: ['چۆنیەتی پێچانی دیاری', 'ئەمڕۆ لە دوکانەکەمان', 'کردنەوەی کاڵای نوێ', 'پشت پەردەی وێنەگرتن'],
  },
  p2: {
    post: [
      'قاوەی تورکی تازە هاڕاو',
      'کێکی شۆکۆلاتە، تەنها ئەمڕۆ',
      'ئێوارانی هەینی مۆسیقای زیندوو',
      'مێنیوی نوێی بەیانیان',
      'ساڵیادی دووەمی کافێکەمان',
    ],
    reel: ['ئامادەکردنی لاتێ', 'شەوێک لە کافێ'],
  },
  p3: {
    post: ['ئۆفەری مانگی نوێ بۆ پێستی دەموچاو', 'کاتی چاوپێکەوتن بگرە', 'ئەنجامی پێش و دوای چارەسەر'],
    reel: ['ڕێکخستنی قژ بۆ بۆنە'],
  },
  p4: {
    post: ['کۆکراوەی نوێی جلی زستانە', 'جلی ئێوارە بە سێ ڕەنگی نوێ', 'نرخ و قەبارەکان لە نامەی تایبەتدا'],
    reel: ['پیشاندانی جلەکان لە ستۆدیۆ', 'چۆن ڕەنگی گونجاو هەڵبژێریت'],
  },
}

/** Posts scheduled on Facebook to go live later: caption, days from today, time. */
const SCHEDULED: Record<string, { post: [string, number, string][]; reel: [string, number, string][] }> = {
  p1: {
    post: [
      ['داشکاندنی کۆتایی ساڵ دەست پێدەکات، 30% لە هەموو کاڵاکان', 2, '10:00'],
      ['کۆکراوەی زستان گەیشت، سەیری بکە', 5, '18:30'],
    ],
    reel: [['کردنەوەی سندوقی کاڵای زستان', 3, '20:00']],
  },
  p2: { post: [['ئۆفەری کۆتایی ساڵ: دوو قاوە بە نرخی یەک', 4, '09:00']], reel: [] },
  p3: { post: [['ئۆفەری بووکان بۆ وەرزی زستان', 6, '12:00']], reel: [] },
}

export function seedPosts(): Post[] {
  const posts: Post[] = []
  for (const [pageId, lists] of Object.entries(CAPTIONS)) {
    for (const type of ['post', 'reel'] as const) {
      lists[type].forEach((caption, index) => {
        const active = pageId === 'p1' ? index !== 2 && index < 5 : pageId === 'p2' ? index === 0 : false
        posts.push({
          id: `${pageId}-${type}-${index + 1}`,
          pageId,
          type,
          caption,
          date: isoInDays(-(index * 2 + (type === 'reel' ? 1 : 0))),
          active,
          autoLike: active,
          templateId: active ? (index % 2 === 0 ? 't1' : 't2') : null,
          // The first page's first posts have pictures the QA server sends at once, slowly, or never (the
          // connection drops); the rest have none. The Welambot mark holds each place until and unless one comes.
          ...(pageId === 'p1' && index < 3 ? { image: `/qa-pictures/${type === 'reel' ? 'reel' : ['post', 'broken', 'slow'][index]}.jpg` } : {}),
        })
      })
      ;(SCHEDULED[pageId]?.[type] ?? []).forEach(([caption, days, time], index) => {
        // The first scheduled post of the first page is already set up, to show replies waiting to start.
        const ready = pageId === 'p1' && type === 'post' && index === 0
        posts.push({
          id: `${pageId}-${type}-s${index + 1}`,
          pageId,
          type,
          caption,
          date: isoInDays(days),
          active: ready,
          autoLike: ready,
          templateId: ready ? 't1' : null,
          scheduledAt: `${isoInDays(days)}T${time}`,
        })
      })
    }
  }
  return posts
}

export function seedTemplates(): Template[] {
  return [
    {
      id: 't1',
      name: 'بەخێرهاتن',
      replies: [
        'سوپاس بۆ کۆمێنتەکەت، نامەیەکی تایبەتمان بۆ ناردیت',
        'زۆر سوپاس، وردەکارییەکان لە نامەی تایبەتدان',
        'بەخێربێیت، لە نامەکەتدا وەڵاممان داوەتەوە',
        'سوپاس بۆ پرسیارەکەت، سەیری نامەکانت بکە',
        'دەستخۆش، زانیارییەکانمان بۆ ناردیت',
      ],
      tag: true,
      dm: true,
      blocks: ['text'],
      dmText: 'سڵاو، سوپاس بۆ کۆمێنتەکەت. نرخ و وردەکاری لەم نامەیەدان.',
      headline: '',
      moreButton: '',
      voice: null,
      images: [],
      products: [],
    },
    {
      id: 't2',
      name: 'نرخ و زانیاری',
      replies: ['نرخەکەمان لە نامەی تایبەت بۆ ناردیت', 'سەیری نامەکانت بکە، نرخەکەی تێدایە', 'لە نامەدا وەڵاممان داوەتەوە'],
      tag: false,
      dm: true,
      blocks: ['text'],
      dmText: 'نرخ و قەبارەکان لێرەن. بۆ داواکردن وەڵامی ئەم نامەیە بدەوە.',
      headline: '',
      moreButton: '',
      voice: null,
      images: [],
      products: [],
      // The demo shop answers the price by itself, and takes orders in Messenger.
      topics: [
        {
          id: 't_0d3e0001',
          kind: 'price',
          name: '',
          words: ['نرخ', 'چەندە', 'بە چەند', 'سعر', 'بكم', 'شكد', 'price'],
          replies: ['سڵاو بەڕێز، نرخەکەمان لە نامەی تایبەت بۆ ناردیت 🌷'],
          repliesAr: [],
          blocks: ['text'],
          message: 'نرخی جانتاکە 35,000 دینارە، گەیاندن بۆ هەولێر بێبەرامبەرە.',
          messageAr: '',
          voice: null,
          images: [],
        },
      ],
      order: {
        on: true,
        category: 'bags',
        words: ['دەمەوێت', 'داواکردن', 'ئۆردەر', 'اريد', 'اطلب', 'order'],
        product: 'جانتای چەرمی دەستکرد',
        price: '35,000 دینار',
        fields: ['color', 'quantity', 'notes'],
        models: [],
        sizes: [],
        ages: [],
        colors: ['قاوەیی', 'ڕەش'],
        flavors: [],
        weights: [],
        dates: [],
        cities: ['هەولێر', 'سلێمانی', 'دهۆک', 'کەرکووک'],
      },
    },
  ]
}

export function seedPurchases(): Purchase[] {
  return [
    { id: 'o2', date: isoInDays(-7), packageId: 'basic', pageId: 'p1', amount: 15000, months: 1, method: 'fib', createdAt: `${isoInDays(-7)}T10:24:00`, paidAt: `${isoInDays(-7)}T10:31:00` },
    { id: 'o1', date: isoInDays(-37), packageId: 'basic', pageId: 'p1', amount: 15000, months: 1, method: 'fastpay', createdAt: `${isoInDays(-37)}T18:02:00`, paidAt: `${isoInDays(-37)}T18:05:00` },
  ]
}

/** The Instagram account's special offer: the 3 months at a special price for a week, taken while its plan runs. */
export function seedOffers(): SpecialOffer[] {
  return [{ id: 'so1', pageId: 'p4', packageId: 'pro3', price: 28000, note: '', endsAt: `${isoInDays(7)}T23:59:59` }]
}

export function seedNotices(): Notice[] {
  return [
    { id: 'n1', kind: 'planEnding', pageId: 'p2', minutesAgo: 12, read: false },
    { id: 'n5', kind: 'newOrder', pageId: 'p1', code: 'K7Q29P', product: 'جانتای چەرمی دەستکرد', buyer: 'سارا', minutesAgo: 25, read: false },
    { id: 'n2', kind: 'replies', pageId: 'p1', count: 12, minutesAgo: 47, read: false },
    { id: 'n3', kind: 'device', minutesAgo: 180, read: false },
    { id: 'n4', kind: 'planActive', pageId: 'p1', packageId: 'basic', endsAt: isoInDays(23), minutesAgo: 7 * 24 * 60, read: true },
  ]
}
