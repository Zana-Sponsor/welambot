import { APP_TEXTS, CARD_SEPARATOR, cardLine, firstLine, type PlannedMessage } from './answers.ts'
import { CHAT_TEXT_MAX, type Card, type CardButton, type MetaPlatform, type PrivateMessage, type QuickReply } from './graph.ts'
import { BUTTON_MAX, BUY_PAYLOAD_PREFIX, INSTAGRAM_TEXT_BYTES, MORE_PAYLOAD_PREFIX, ORDER_PAYLOAD_PREFIX, PICTURES_PAYLOAD_PREFIX, truncateBytes } from './meta.ts'
import { CARD_TEXT_MAX, HEADLINE_MAX, type OfferRest, type ReplyBlock, type TemplateProduct } from './types.ts'
import type { ReplyLang } from './words.ts'

/*
 * What a private reply is made of, as pure functions: the first message (the one Meta allows before the buyer
 * answers), what follows the buyer's first tap (the other blocks, one message each, in the owner's order), a
 * product's card, and the messages a card's buttons bring. replies.ts sends them; nothing here talks to Meta or
 * the database.
 *
 * The first message, by the owner's first block (answers.ts says which blocks go):
 *   text      Facebook, Instagram: the text, with the buttons as quick replies.
 *   voice     Facebook: the voice note itself, with the buttons as quick replies. Instagram (and Facebook, when Meta
 *             refuses a voice note as the private reply): a short line (the owner's headline, or the app's "we sent
 *             you a voice message") with «Listen».
 *   pictures  Facebook: a card with the first picture, the headline and the buttons. Instagram: the headline as text.
 *   products  one product: its card (picture, name, price and line, «Order» and «More pictures»; Instagram: its name
 *             and price as text with «More pictures»); several: a cover card (the first kind's picture, the headline
 *             and the count, the lowest price, «See all kinds»; Instagram: the same as text); none in stock: one line.
 * The buyer's first tap or reply brings the other blocks, once, in order: the text, the voice note, the pictures
 * (what the first message has not shown), a card for each product in stock, and, when the order form is on and no
 * card went, the order line with the form's «Order» button: at most 15 messages.
 */

/** A sequence is at most this many messages: text, voice, pictures, up to 10 cards, the order line (and a sold-out line). */
export const SEQUENCE_MAX = 15

/** Cuts a text to `max` characters, with "…" when it was longer. */
export function cut(text: string, max: number): string {
  const letters = [...text]
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`
}

/** A message's text as the platform takes it: Instagram counts bytes (1000), Messenger characters (2000). */
export const fitText = (text: string, platform: MetaPlatform): string => (platform === 'instagram' ? truncateBytes(text, INSTAGRAM_TEXT_BYTES) : [...text].slice(0, CHAT_TEXT_MAX).join(''))

/** A button's title, at most 20 characters. */
const title = (text: string) => cut(text.trim(), BUTTON_MAX)

/** A product's name for the buyer: the Arabic one for Arabic buyers when the owner wrote it. */
export const nameFor = (product: Pick<TemplateProduct, 'name' | 'nameAr'>, lang: ReplyLang): string => (lang === 'ar' && product.nameAr.trim() ? product.nameAr.trim() : product.name)

/** A product's card line: the price and the short line (Arabic when asked and written), at most 80 characters. */
export const lineFor = (product: Pick<TemplateProduct, 'price' | 'line' | 'lineAr'>, lang: ReplyLang): string =>
  cut(cardLine(product.price, lang === 'ar' && product.lineAr.trim() ? product.lineAr : product.line), CARD_TEXT_MAX)

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩'
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹'

/**
 * The amount a price's words say ("25,000 IQD", "٢٥٬٠٠٠ دینار", "25.000"): the first number in them, read with the
 * digits of any of the three languages. Only used to find the lowest of a template's prices, never as money.
 */
export function amountOf(price: string): number | null {
  const digits = [...price].map((letter) => {
    const arabic = ARABIC_INDIC.indexOf(letter)
    if (arabic >= 0) return String(arabic)
    const persian = PERSIAN.indexOf(letter)
    return persian >= 0 ? String(persian) : letter
  })
  const found = /\d[\d,.٬٫،' ]*\d|\d/.exec(digits.join(''))
  if (!found) return null
  // Thousands may be written with a comma, a space or a dot (25.000); a dot with other than 3 digits after it is a decimal point.
  const text = found[0].replace(/[,٬،' ]/g, '').replace(/\.(\d{3})(?!\d)/g, '$1')
  const amount = Number(text.replace(/٫/g, '.'))
  return Number.isFinite(amount) ? amount : null
}

/** The lowest of the products' prices, as the owner wrote it (the cheapest kind's own price); null when none has a number. */
export function lowestPrice(products: readonly Pick<TemplateProduct, 'price'>[]): string | null {
  let best: { amount: number; price: string } | null = null
  for (const product of products) {
    const amount = amountOf(product.price)
    if (amount !== null && (!best || amount < best.amount)) best = { amount, price: product.price.trim() }
  }
  return best?.price ?? null
}

/** The text of a card's Order button and More pictures button, with the offer that names the product. */
const cardButtons = (
  product: TemplateProduct,
  options: { lang: ReplyLang; offerId: string; order: boolean; pictures: boolean; more?: CardButton | null },
): CardButton[] => {
  const words = APP_TEXTS[options.lang]
  const buttons: CardButton[] = []
  if (options.order) buttons.push({ title: title(words.orderButton), payload: `${BUY_PAYLOAD_PREFIX}${options.offerId}:${product.id}` })
  if (options.pictures && product.images.length > 1) buttons.push({ title: title(words.morePictures), payload: `${PICTURES_PAYLOAD_PREFIX}${options.offerId}:${product.id}` })
  if (options.more) buttons.push(options.more)
  return buttons.slice(0, 3)
}

/** One product's card: its first picture, name, price and line, and its buttons; null when none of its pictures is there. */
export function productCard(
  product: TemplateProduct,
  options: { lang: ReplyLang; offerId: string; order: boolean; pictureUrl: (id: string) => string | null; more?: CardButton | null },
): Card | null {
  const imageUrl = product.images.map((id) => options.pictureUrl(id)).find((url): url is string => Boolean(url))
  if (!imageUrl) return null
  return {
    title: cut(nameFor(product, options.lang), HEADLINE_MAX),
    subtitle: lineFor(product, options.lang),
    imageUrl,
    buttons: cardButtons(product, { ...options, pictures: true }),
  }
}

// ------------------------------------------------------------------ the first message

export interface FirstContext {
  /** Where it goes (Instagram counts a text's bytes, Messenger its characters). */
  platform: MetaPlatform
  /**
   * Whether a card may be the first message (Facebook, the page sends its postbacks to the app) and whether a voice
   * note may (Facebook). Without them the first message is text with quick replies, as on Instagram: also what
   * Facebook falls back to when Meta refuses a card or a voice note as the private reply.
   */
  cards: boolean
  voiceNote: boolean
  /** The reply offer the buttons name (`io_…`); null when taps cannot come back (no buttons then). */
  offerId: string | null
  /** The order offer for today's single-product «Order» button (`oo_…`); null when none. */
  orderId: string | null
  mediaUrl: (id: string) => string
}

export interface First {
  message: PrivateMessage
  /** What follows the first tap. Always set: it may hold no blocks (a button of the first message still needs the offer). */
  rest: OfferRest
  /** Whether a button names the offer, so it must be kept (the blocks after a tap, or a card's «Order» and «More pictures»). */
  usesOffer: boolean
  /** Whether the message has today's «Order» button (its order offer is kept). */
  usesOrder: boolean
}

/** The continue button's words: the owner's, or the app's, fitting what comes next. */
function continueLabel(planned: PlannedMessage, next: ReplyBlock | undefined): string {
  const own = planned.moreButton.trim()
  if (own) return own
  const words = APP_TEXTS[planned.lang]
  return next === 'voice' ? words.listen : next === 'images' ? words.imagesButton : next === 'products' ? words.seeAll : words.readMore
}

/** The first message for a planned private reply (answers.ts) on a platform, and what is kept for the first tap. */
export function buildFirst(planned: PlannedMessage, context: FirstContext): First {
  const { platform, offerId, orderId, mediaUrl } = context
  const words = APP_TEXTS[planned.lang]
  const [head, ...others] = planned.blocks
  const stock = planned.products.filter((product) => product.inStock)
  const heading = planned.headline.trim() || firstLine(planned.text)

  // What is left for the first tap (the blocks, with what the first message already showed taken out).
  const restOf = (blocks: ReplyBlock[], extra: Partial<OfferRest> = {}): OfferRest => ({
    blocks: offerId ? blocks : [],
    text: planned.text,
    voice: planned.voice,
    images: planned.images,
    products: planned.products.map((product) => product.id),
    order: Boolean(planned.orderLine) && Boolean(offerId),
    ...extra,
  })
  const keep = (rest: OfferRest): { rest: OfferRest; more: QuickReply | null; moreCard: CardButton | null } => {
    const label = rest.blocks.length && offerId ? title(continueLabel(planned, rest.blocks[0])) : ''
    const payload = `${MORE_PAYLOAD_PREFIX}${offerId}`
    return { rest, more: label ? { title: label, payload } : null, moreCard: label ? { title: label, payload } : null }
  }
  const done = (message: PrivateMessage, rest: OfferRest, usesOffer = false, usesOrder = false): First => ({
    message,
    rest,
    usesOffer: usesOffer || rest.blocks.length > 0,
    usesOrder,
  })
  const buttons = (...list: (QuickReply | null)[]): { quickReplies?: QuickReply[] } => {
    const found = list.filter((reply): reply is QuickReply => reply !== null)
    return found.length ? { quickReplies: found } : {}
  }

  switch (head) {
    case 'voice': {
      if (context.voiceNote && planned.voice) {
        const { rest, more } = keep(restOf(others))
        return done({ attachment: { type: 'audio', url: mediaUrl(planned.voice) }, ...buttons(more) }, rest)
      }
      // Instagram, or Facebook when Meta refused the voice note: a line and «Listen»; the voice note goes after the tap.
      const { rest, more } = keep(restOf(planned.blocks))
      return done({ text: fitText(planned.headline.trim() || words.voiceLine, platform), ...buttons(more) }, rest)
    }
    case 'images': {
      const line = heading || words.cardTitle
      if (context.cards && planned.images[0]) {
        // The card shows the first picture; the others (and the other blocks) come after the tap.
        const { rest, moreCard } = keep(restOf(planned.images.length > 1 ? ['images', ...others] : others, { images: planned.images.slice(1) }))
        const card: Card = { title: cut(line, HEADLINE_MAX), subtitle: '', imageUrl: mediaUrl(planned.images[0]), buttons: moreCard ? [moreCard] : [] }
        return done({ cards: [card] }, rest)
      }
      const { rest, more } = keep(restOf(planned.blocks))
      return done({ text: fitText(cut(line, HEADLINE_MAX), platform), ...buttons(more) }, rest)
    }
    case 'products': {
      if (!stock.length) {
        const { rest, more } = keep(restOf(others, { products: [] }))
        return done({ text: fitText(words.soldOut, platform), ...buttons(more) }, rest)
      }
      const only = stock.length === 1 ? (stock[0] as TemplateProduct) : null
      if (only) {
        // One kind: its card is complete (Instagram shows no card: its words, and the pictures on «More pictures»).
        const { rest, more, moreCard } = keep(restOf(others, { products: [] }))
        const name = nameFor(only, planned.lang)
        if (context.cards && offerId) {
          const card = productCard(only, { lang: planned.lang, offerId, order: planned.form, pictureUrl: (id) => mediaUrl(id), more: moreCard })
          if (card) return done({ cards: [card] }, rest, card.buttons.length > 0)
        }
        const pictures: QuickReply | null = offerId ? { title: title(words.morePictures), payload: `${PICTURES_PAYLOAD_PREFIX}${offerId}:${only.id}` } : null
        const text = [name, lineFor(only, planned.lang)].filter(Boolean).join(CARD_SEPARATOR)
        return done({ text: fitText(text, platform), ...buttons(pictures, more) }, rest, Boolean(pictures))
      }
      // Several kinds: a cover, and «See all kinds» brings the cards.
      const count = words.kinds(stock.length)
      const low = lowestPrice(stock)
      const heading80 = cut([planned.headline.trim() || firstLine(planned.text), count].filter(Boolean).join(CARD_SEPARATOR), HEADLINE_MAX)
      const from = low ? cut(words.fromPrice(low), CARD_TEXT_MAX) : ''
      const { rest, more, moreCard } = keep(restOf(['products', ...others]))
      const first = stock[0] as TemplateProduct
      const picture = first.images[0]
      if (context.cards && picture) {
        const card: Card = { title: heading80, subtitle: from, imageUrl: mediaUrl(picture), buttons: moreCard ? [moreCard] : [] }
        return done({ cards: [card] }, rest)
      }
      return done({ text: fitText([heading80, from].filter(Boolean).join('\n'), platform), ...buttons(more) }, rest)
    }
    default: {
      // Text. A comment that asked to order carries the form's own button (today's order line); no others then.
      const { rest, more } = keep(restOf(others))
      const order: QuickReply | null = planned.order && orderId ? { title: title(words.orderButton), payload: `${ORDER_PAYLOAD_PREFIX}${orderId}` } : null
      return done({ text: fitText(planned.text, platform), ...buttons(more, order) }, rest, false, Boolean(order))
    }
  }
}

// ------------------------------------------------------------------ what follows the first tap

/** One message of a sequence, as replies.ts sends it. */
export type Step =
  | { kind: 'text'; text: string; order?: true }
  | { kind: 'voice'; url: string }
  | { kind: 'images'; urls: string[] }
  | { kind: 'card'; card: Card; productId: string }

export interface RestContext {
  platform: MetaPlatform
  lang: ReplyLang
  offerId: string
  /** The template's products as they are now (their stock and words are read when the cards go). */
  products: readonly TemplateProduct[]
  /** Whether the cards carry «Order» (Facebook, paid plan, the order form on). */
  order: boolean
  /** A stored file's public address, or null when the file is gone. */
  mediaUrl: (id: string) => string | null
}

/** The product cards a snapshot's product ids still make: in order, only what is still in the template and in stock. */
export function cardSteps(ids: readonly string[], context: RestContext): Step[] {
  const words = APP_TEXTS[context.lang]
  const found = ids.flatMap((id) => {
    const product = context.products.find((item) => item.id === id)
    return product?.inStock ? [product] : []
  })
  const steps: Step[] = []
  for (const product of found) {
    const card = productCard(product, { lang: context.lang, offerId: context.offerId, order: context.order, pictureUrl: context.mediaUrl })
    if (card) steps.push({ kind: 'card', card, productId: product.id })
  }
  // Nothing in stock: one line instead of the cards.
  return steps.length ? steps : [{ kind: 'text', text: words.soldOut }]
}

/** The messages the first tap brings, in the owner's order, at most 15. */
export function restSteps(rest: OfferRest, context: RestContext): Step[] {
  const steps: Step[] = []
  for (const block of rest.blocks) {
    if (block === 'text') {
      if (rest.text.trim()) steps.push({ kind: 'text', text: rest.text })
    } else if (block === 'voice') {
      const url = rest.voice ? context.mediaUrl(rest.voice) : null
      if (url) steps.push({ kind: 'voice', url })
    } else if (block === 'images') {
      const urls = rest.images.map((id) => context.mediaUrl(id)).filter((url): url is string => Boolean(url))
      if (urls.length) steps.push({ kind: 'images', urls })
    } else if (rest.products.length) steps.push(...cardSteps(rest.products, context))
  }
  return steps.slice(0, rest.order ? SEQUENCE_MAX - 1 : SEQUENCE_MAX)
}

/** The closing order line: the template's own product and its «Order» button, kept apart as it needs an order offer. */
export const closingLine = (lang: ReplyLang, product: string, price: string): Step => ({ kind: 'text', text: APP_TEXTS[lang].closing(product, price), order: true })

/** A product's other pictures (all of them when the buyer has not seen its card), then the line with its «Order» button. */
export function picturesOf(product: TemplateProduct, options: { skipFirst: boolean; mediaUrl: (id: string) => string | null }): string[] {
  const ids = options.skipFirst ? product.images.slice(1) : product.images
  return ids.map((id) => options.mediaUrl(id)).filter((url): url is string => Boolean(url))
}
