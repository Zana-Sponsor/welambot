import { APP_TEXTS, firstLine, type PlannedMessage } from './answers.ts'
import { CHAT_TEXT_MAX, type Card, type CardButton, type MetaPlatform, type PrivateMessage, type QuickReply } from './graph.ts'
import { BUTTON_MAX, INSTAGRAM_TEXT_BYTES, MORE_PAYLOAD_PREFIX, truncateBytes } from './meta.ts'
import { HEADLINE_MAX, type OfferRest, type ReplyBlock } from './types.ts'

/*
 * What a private reply is made of, as pure functions: the first message (the one Meta allows before the buyer
 * answers) and what follows the buyer's first tap (the other blocks, one message each, in the owner's order).
 * replies.ts sends them; nothing here talks to Meta or the database.
 *
 * The first message, by the owner's first block (answers.ts says which blocks go):
 *   text      Facebook, Instagram: the text, with the continue button as a quick reply.
 *   voice     Facebook: the voice note itself, with the continue button as a quick reply. Instagram (and Facebook,
 *             when Meta refuses a voice note as the private reply): a short line (the owner's headline, or the
 *             app's "we sent you a voice message") with «Listen».
 *   pictures  Facebook: a card with the first picture, the headline and the button. Instagram: the headline as text.
 * The buyer's first tap or reply brings the other blocks, once, in order: the text, the voice note, and the
 * pictures (what the first message has not shown).
 */

/** A sequence is at most this many messages: the text, the voice note and the pictures. */
export const SEQUENCE_MAX = 3

/** Cuts a text to `max` characters, with "…" when it was longer. */
export function cut(text: string, max: number): string {
  const letters = [...text]
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`
}

/** A message's text as the platform takes it: Instagram counts bytes (1000), Messenger characters (2000). */
export const fitText = (text: string, platform: MetaPlatform): string => (platform === 'instagram' ? truncateBytes(text, INSTAGRAM_TEXT_BYTES) : [...text].slice(0, CHAT_TEXT_MAX).join(''))

/** A button's title, at most 20 characters. */
const title = (text: string) => cut(text.trim(), BUTTON_MAX)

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
  /** The reply offer the button names (`io_…`); null when taps cannot come back (no button then). */
  offerId: string | null
  mediaUrl: (id: string) => string
}

export interface First {
  message: PrivateMessage
  /** What follows the first tap. Always set: it may hold no blocks. */
  rest: OfferRest
  /** Whether the button names the offer, so it must be kept (the blocks after a tap). */
  usesOffer: boolean
}

/** The continue button's words: the owner's, or the app's, fitting what comes next. */
function continueLabel(planned: PlannedMessage, next: ReplyBlock | undefined): string {
  const own = planned.moreButton.trim()
  if (own) return own
  const words = APP_TEXTS[planned.lang]
  return next === 'voice' ? words.listen : next === 'images' ? words.imagesButton : words.readMore
}

/** The first message for a planned private reply (answers.ts) on a platform, and what is kept for the first tap. */
export function buildFirst(planned: PlannedMessage, context: FirstContext): First {
  const { platform, offerId, mediaUrl } = context
  const words = APP_TEXTS[planned.lang]
  const [head, ...others] = planned.blocks
  const heading = planned.headline.trim() || firstLine(planned.text)

  // What is left for the first tap (the blocks, with what the first message already showed taken out).
  const restOf = (blocks: ReplyBlock[], extra: Partial<OfferRest> = {}): OfferRest => ({
    blocks: offerId ? blocks : [],
    text: planned.text,
    voice: planned.voice,
    images: planned.images,
    ...extra,
  })
  const keep = (rest: OfferRest): { rest: OfferRest; more: QuickReply | null; moreCard: CardButton | null } => {
    const label = rest.blocks.length && offerId ? title(continueLabel(planned, rest.blocks[0])) : ''
    const payload = `${MORE_PAYLOAD_PREFIX}${offerId}`
    return { rest, more: label ? { title: label, payload } : null, moreCard: label ? { title: label, payload } : null }
  }
  const done = (message: PrivateMessage, rest: OfferRest): First => ({ message, rest, usesOffer: rest.blocks.length > 0 })
  const buttons = (more: QuickReply | null): { quickReplies?: QuickReply[] } => (more ? { quickReplies: [more] } : {})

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
    default: {
      const { rest, more } = keep(restOf(others))
      return done({ text: fitText(planned.text, platform), ...buttons(more) }, rest)
    }
  }
}

// ------------------------------------------------------------------ what follows the first tap

/** One message of a sequence, as replies.ts sends it. */
export type Step = { kind: 'text'; text: string } | { kind: 'voice'; url: string } | { kind: 'images'; urls: string[] }

export interface RestContext {
  /** A stored file's public address, or null when the file is gone. */
  mediaUrl: (id: string) => string | null
}

/** The messages the first tap brings, in the owner's order, at most 3. */
export function restSteps(rest: OfferRest, context: RestContext): Step[] {
  const steps: Step[] = []
  for (const block of rest.blocks) {
    if (block === 'text') {
      if (rest.text.trim()) steps.push({ kind: 'text', text: rest.text })
    } else if (block === 'voice') {
      const url = rest.voice ? context.mediaUrl(rest.voice) : null
      if (url) steps.push({ kind: 'voice', url })
    } else if (block === 'images') {
      // (An offer kept before products were taken out of Welambot may still name them: nothing goes for them.)
      const urls = rest.images.map((id) => context.mediaUrl(id)).filter((url): url is string => Boolean(url))
      if (urls.length) steps.push({ kind: 'images', urls })
    }
  }
  return steps.slice(0, SEQUENCE_MAX)
}
