import { APP_TEXTS, type CommentAsk, orderable, planAnswer, type PlannedMessage, readComment } from './answers.ts'
import type { FacebookConfig } from './config.ts'
import { openToken } from './fbkit.ts'
import { GraphError, type Graph, type GraphComment, type MetaPlatform } from './graph.ts'
import { RateLimiter } from './http.ts'
import { KeyedLock, MINUTE } from './kit.ts'
import type { Logger } from './log.ts'
import {
  BUY_PAYLOAD_PREFIX,
  canLike,
  canMessage,
  CONVERSATION_WINDOW_MS,
  IMAGE_PAYLOAD_PREFIX,
  instagramUsername,
  mediaUrl,
  MORE_PAYLOAD_PREFIX,
  OFFER_ID,
  ORDER_PAYLOAD_PREFIX,
  PICTURES_PAYLOAD_PREFIX,
  PRODUCT_ID,
} from './meta.ts'
import { UNLIMITED_POSTS } from './packages.ts'
import { newId } from './security.ts'
import { buildFirst, cardSteps, closingLine, type First, fitText, picturesOf, type RestContext, restSteps, type Step } from './sequence.ts'
import type { Store } from './store.ts'
import type { OrderOffer, Page, PageLink, PostSetting, ReplyJob, ReplyOffer, Template, TemplateProduct } from './types.ts'

/*
 * Answering comments, on Facebook pages and Instagram accounts. Meta tells the API about each new comment (a
 * page's feed webhook, an Instagram account's comments webhook). A comment is answered when its page is
 * active with a running plan, and the post it is on is switched on with a template (and is within the plan's
 * number of posts). Then, in this order: a reply in public with one of the template's texts picked at random
 * (the commenter mentioned at its start, if the template says so), a like if the post asks for one, and the
 * private message if the template has one.
 *
 * On a paid plan the comment's words are read too (answers.ts), when it comes in: a question the template
 * answers (the price, the address...) gets that answer, under the comment and in the private message, in
 * Arabic when it was written in Arabic and the owner wrote the Arabic; asking to order (Facebook) gets the
 * order form's button (shop.ts takes the conversation from there). Only what it asked is kept, not the words.
 *
 * Each comment is a job kept in the database before Meta hears back, so a restart loses nothing and a
 * notification sent twice is answered once. A job remembers which steps are done, so trying again never
 * repeats one. Meta busy or "too many calls" → tried again a little later (3 tries in all). A like Meta
 * refuses (a private Instagram account, a permission the business did not give) never stops the message.
 *
 * The private message follows Meta's rules for private replies: one per comment, within 7 days, and on
 * Facebook only to a person: Facebook never lets a Page message another Page, so a comment written as a Page
 * (a page owner switched into one of their Pages on Facebook, a common way to test) gets the public reply
 * and the like, and no message. Before Meta approves the messaging permissions, it also delivers only to
 * people with a role on the app. Each job's event says who wrote the comment (this page, another page on
 * Welambot, someone else) and what Meta answered to the message, with its error code, so a message that did
 * not arrive can be explained.
 *
 * Blocks: the owner composes the private message as blocks (text, voice, pictures, products). Meta allows one
 * message before the person answers, so the first block is that message (sequence.ts builds it for each
 * platform) and the others wait for the person's first tap on its button (or reply). An offer is kept for that
 * tap, with a snapshot of what follows; when the tap comes (the webhook: it is the person's own message, which
 * opens the 24 hours in which the page may write), the other blocks go once, one message each, under the
 * buyer's lock (shared with the order form, so a card never lands in the middle of its questions). A card's
 * «More pictures» sends that product's other pictures; its «Order» starts the order form for that product
 * (shop.ts). Offers made before blocks (pictures only, `WB_IMG:`) still work.
 */

export interface ReplierOptions {
  store: Store
  graph: Graph | null
  facebook: FacebookConfig
  log: Logger
  now: () => Date
  random?: () => number
  /**
   * Keeps a line in the console's log for each comment looked at and each reply job ended, so why a comment
   * was or was not answered can be seen (no comment text, no commenter: page, post and outcome only).
   */
  record?: (action: string, userId: string | null, details: Record<string, unknown>) => void
  /** The buyers' lock the order desk uses too (`<page>:<buyer>`), so two taps never interleave their messages. */
  buyerLock?: KeyedLock
  /** The order desk: a tap on a product's «Order» starts its form. */
  orders?: BuyDesk
}

/** What the replier needs from the order desk. */
export interface BuyDesk {
  /** A tap on a product's «Order»: the form starts for that product (or goes on, when it is under way). */
  buy(page: Page, offer: ReplyOffer, template: Template, product: TemplateProduct, tap: { senderId: string; messageId: string | null }): Promise<void>
}

/** A comment notification, as the webhook reads it. */
export interface NewComment {
  platform: MetaPlatform
  pageExternalId: string
  commentId: string
  postId: string
  parentId: string | null
  fromId: string | null
  /**
   * Instagram: the commenter's username (for the mention, and to know the account's own comments). Facebook:
   * their name, for an order they place (the mention uses the id).
   */
  fromName: string | null
  /** What the comment says (read for the template's questions, then dropped); null without words. */
  text: string | null
}

/** A tap on a private message's button (a quick reply or a card's postback button), as the webhook reads it. */
export interface ButtonTap {
  platform: MetaPlatform
  /** The account the tap came to, as the notification names it (its entry, and the message's recipient). */
  accountIds: string[]
  /** Who tapped (page- or Instagram-scoped id). */
  senderId: string
  /** The offer the button names ('' for a written reply: the offer waiting for the person is looked for). */
  offerId: string
  /**
   * What the button asks: the other blocks, a product's pictures, a product's order, or an old offer's pictures.
   * `written` is no button: the person wrote a message instead of tapping, and the first one brings the other
   * blocks as the tap on the continue button would.
   */
  action: 'more' | 'pictures' | 'buy' | 'legacy' | 'written'
  productId: string | null
  /** Meta's id for the message or the postback (a notification sent twice carries the same one). */
  mid: string | null
}

/** Who wrote a comment: the page itself, another page connected to Welambot, anyone else, or not known. */
export type Author = 'own' | 'page' | 'other' | 'unknown'

/** What became of the private message: none in the template, sent, not for a Page, refused by Meta. */
export interface MessageOutcome {
  outcome: 'off' | 'sent' | 'page' | 'blocked' | 'failed'
  code?: number
  subcode?: number | null
  /**
   * The other blocks: offered with a button; the buttons refused (the first block went alone); no one to offer
   * them to; or no button, as the page does not send its messages to the app (its taps could not come back).
   */
  offer?: 'offered' | 'dropped' | 'no_recipient' | 'no_taps'
  /** How the first message went: as built, or the plainer form Meta took when it refused a card or a voice note. */
  shape?: 'full' | 'text' | 'plain'
  /** The order form's button: offered, refused by Meta (the text went alone), or not offered (no taps come back). */
  order?: 'offered' | 'dropped' | 'no_taps'
}

/** Why a comment is not answered (counted, not stored). */
export type Skip = 'own' | 'thread' | 'no_page' | 'page_blocked' | 'no_plan' | 'post_off' | 'over_limit' | 'duplicate'

const MAX_ATTEMPTS = 3
const RETRY_MS = 30_000
/** At most this many jobs at once (each one waits for Meta). */
const PARALLEL = 4
/** After a restart, jobs younger than this are picked up again; older ones are left (the moment has passed). */
const RESUME_WINDOW_MS = 60 * 60 * 1000
/** Queue keys: an offer's other blocks, its cards again, a product's pictures, a product's order (a reply job's key is its comment id). */
const OFFER_KEY = 'offer:'
const CARDS_KEY = 'cards:'
const PICS_KEY = 'pics:'
const BUY_KEY = 'buy:'
/** A buyer's taps: at most this many a minute. */
const TAPS_PER_MINUTE = 20
/** Meta's ids for taps already taken on are remembered this long (a notification sent twice is one tap). */
const SEEN_MS = 10 * MINUTE
const SEEN_MAX = 5000
/** A private reply may be sent within 7 days of the comment: so a tap on its offer counts for that long. */
export const OFFER_LIFE_MS = 7 * 24 * 60 * MINUTE

const IG_ID = /^\d{3,40}$/
/** A comment's words read for questions (longer ones are cut there: questions come first). */
const COMMENT_READ_MAX = 2000

const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.slice(0, COMMENT_READ_MAX) : null)
/** A Facebook commenter's name, as the notification gives it (kept only with an order they place). */
const nameOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : null)

/** The comment changes worth a look in a webhook body: new comments on a page's or an Instagram account's posts. */
export function commentsIn(body: unknown): NewComment[] {
  const found: NewComment[] = []
  if (!body || typeof body !== 'object') return found
  const { object, entry } = body as { object?: unknown; entry?: unknown }
  if ((object !== 'page' && object !== 'instagram') || !Array.isArray(entry)) return found
  for (const item of entry.slice(0, 1000)) {
    if (!item || typeof item !== 'object') continue
    const { id, changes } = item as { id?: unknown; changes?: unknown }
    if (typeof id !== 'string' || !Array.isArray(changes)) continue
    for (const change of changes) {
      if (!change || typeof change !== 'object') continue
      const { field, value } = change as { field?: unknown; value?: unknown }
      if (!value || typeof value !== 'object') continue
      const v = value as Record<string, unknown>
      if (object === 'page') {
        if (field !== 'feed' || v.item !== 'comment' || v.verb !== 'add') continue
        if (typeof v.comment_id !== 'string' || typeof v.post_id !== 'string') continue
        const from = v.from && typeof v.from === 'object' ? (v.from as { id?: unknown; name?: unknown }) : null
        found.push({
          platform: 'facebook',
          pageExternalId: id,
          commentId: v.comment_id,
          postId: v.post_id,
          parentId: typeof v.parent_id === 'string' ? v.parent_id : null,
          fromId: typeof from?.id === 'string' ? from.id : null,
          fromName: nameOf(from?.name),
          text: textOf(v.message),
        })
        continue
      }
      // Instagram: a new comment on one of the account's posts or reels (live comments come under another field).
      if (field !== 'comments') continue
      const media = v.media && typeof v.media === 'object' ? (v.media as { id?: unknown }).id : undefined
      if (typeof v.id !== 'string' || !IG_ID.test(v.id) || typeof media !== 'string' || !IG_ID.test(media)) continue
      const from = v.from && typeof v.from === 'object' ? (v.from as { id?: unknown; username?: unknown }) : null
      found.push({
        platform: 'instagram',
        pageExternalId: id,
        commentId: v.id,
        postId: media,
        parentId: typeof v.parent_id === 'string' ? v.parent_id : null,
        fromId: typeof from?.id === 'string' ? from.id : null,
        fromName: typeof from?.username === 'string' && /^[A-Za-z0-9._]{1,30}$/.test(from.username) ? from.username : null,
        text: textOf(v.text),
      })
    }
  }
  return found
}

/** What a button's payload asks (`WB_MORE:<offer>`, `WB_PICS:<offer>:<product>`, `WB_BUY:<offer>:<product>`, `WB_IMG:<offer>`); null for anything else. */
export function readTapPayload(payload: string): Pick<ButtonTap, 'action' | 'offerId' | 'productId'> | null {
  const kinds: [string, ButtonTap['action'], boolean][] = [
    [MORE_PAYLOAD_PREFIX, 'more', false],
    [PICTURES_PAYLOAD_PREFIX, 'pictures', true],
    [BUY_PAYLOAD_PREFIX, 'buy', true],
    [IMAGE_PAYLOAD_PREFIX, 'legacy', false],
  ]
  for (const [prefix, action, withProduct] of kinds) {
    if (!payload.startsWith(prefix)) continue
    const parts = payload.slice(prefix.length).split(':')
    const [offerId, productId] = parts
    if (parts.length !== (withProduct ? 2 : 1) || !offerId || !OFFER_ID.test(offerId)) return null
    if (withProduct && (!productId || !PRODUCT_ID.test(productId))) return null
    return { action, offerId, productId: withProduct ? (productId as string) : null }
  }
  return null
}

/**
 * Taps on a private message's buttons, from Facebook or Instagram: a quick reply is a `messages` event that
 * carries its payload; a card's button is a `messaging_postbacks` event (`postback.payload`). Either names an
 * offer of ours.
 */
export function tapsIn(body: unknown): ButtonTap[] {
  const taps: ButtonTap[] = []
  if (!body || typeof body !== 'object') return taps
  const { object, entry } = body as { object?: unknown; entry?: unknown }
  if ((object !== 'page' && object !== 'instagram') || !Array.isArray(entry)) return taps
  for (const item of entry.slice(0, 1000)) {
    if (!item || typeof item !== 'object') continue
    const { id, messaging } = item as { id?: unknown; messaging?: unknown }
    if (!Array.isArray(messaging)) continue
    for (const event of messaging.slice(0, 1000)) {
      if (!event || typeof event !== 'object') continue
      const { sender, recipient, message, postback } = event as { sender?: unknown; recipient?: unknown; message?: unknown; postback?: unknown }
      let payload: unknown
      let mid: unknown
      // A message with no quick reply is the person writing: the form's answers are shop.ts's, and the first written
      // reply is what brings the other blocks when no tap came.
      let written = false
      if (message && typeof message === 'object') {
        const { is_echo: echo, quick_reply: quick, mid: messageId } = message as { is_echo?: unknown; quick_reply?: unknown; mid?: unknown }
        // The page's own messages come back as echoes: never a tap.
        if (echo === true) continue
        payload = quick && typeof quick === 'object' ? (quick as { payload?: unknown }).payload : undefined
        written = quick === undefined || quick === null
        mid = messageId
      } else if (postback && typeof postback === 'object') {
        payload = (postback as { payload?: unknown }).payload
        mid = (postback as { mid?: unknown }).mid
      } else continue
      const read = written ? ({ action: 'written', offerId: '', productId: null } as const) : typeof payload === 'string' ? readTapPayload(payload) : null
      if (!read) continue
      const senderId = sender && typeof sender === 'object' ? (sender as { id?: unknown }).id : undefined
      if (typeof senderId !== 'string' || !senderId) continue
      const recipientId = recipient && typeof recipient === 'object' ? (recipient as { id?: unknown }).id : undefined
      const accountIds = [id, recipientId].filter((value): value is string => typeof value === 'string' && value.length > 0)
      // The account's own messages (the page writing to itself, an Instagram echo without the flag) are no one's reply.
      if (written && accountIds.includes(senderId)) continue
      taps.push({ platform: object === 'page' ? 'facebook' : 'instagram', accountIds, senderId, ...read, mid: typeof mid === 'string' && mid ? mid.slice(0, 200) : null })
    }
  }
  return taps
}

/** One of the texts, at random. */
export const pickReply = (replies: readonly string[], random: () => number) => replies[Math.min(replies.length - 1, Math.floor(random() * replies.length))] ?? ''

/** Whether a page's plan is a paid one (questions, Arabic and order forms are not in the free plan). */
export const paidPlan = (page: Pick<Page, 'plan'>): boolean => Boolean(page.plan && page.plan.packageId !== 'free')

const sameName = (a: string, b: string) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()

export class Replier {
  private readonly options: ReplierOptions
  private readonly queue: string[] = []
  private readonly queued = new Set<string>()
  /** Keys queued or running: a second tap for the same work waits for the first (a double tap sends once). */
  private readonly active = new Set<string>()
  private readonly pageLock = new KeyedLock()
  /** Each buyer's work, one thing at a time: shared with the order desk. */
  private readonly buyerLock: KeyedLock
  private readonly tapLimit: RateLimiter
  /** Taps waiting for the queue (a card's «Order»), by their key; and Meta's ids of the taps taken on. */
  private readonly buys = new Map<string, ButtonTap>()
  private readonly seen = new Map<string, number>()
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private running = 0
  private waiters: (() => void)[] = []
  private stopped = false

  constructor(options: ReplierOptions) {
    this.options = options
    this.buyerLock = options.buyerLock ?? new KeyedLock()
    this.tapLimit = new RateLimiter(TAPS_PER_MINUTE, MINUTE, () => options.now().getTime())
  }

  /** Looks at each new comment and keeps a job for each one to answer. Returns what became of each. */
  async receive(comments: readonly NewComment[]): Promise<{ jobs: number; skipped: Partial<Record<Skip, number>> }> {
    const skipped: Partial<Record<Skip, number>> = {}
    let jobs = 0
    for (const comment of comments) {
      const { result, page } = await this.consider(comment)
      if (result === 'job') jobs += 1
      else skipped[result] = (skipped[result] ?? 0) + 1
      // The page's own replies come back as notifications too: not worth a line each.
      if (result !== 'own' && result !== 'duplicate') {
        // fromKnown: whether the notification said who wrote the comment (Facebook may leave it out).
        this.options.record?.('facebook.comment', page?.ownerId ?? null, {
          platform: comment.platform,
          pageId: page?.id ?? null,
          facebookPage: comment.pageExternalId,
          postId: comment.postId,
          result,
          fromKnown: comment.fromId !== null,
        })
      }
    }
    return { jobs, skipped }
  }

  private async consider(comment: NewComment): Promise<{ result: 'job' | Skip; page: Page | null }> {
    const page = await this.options.store.findPageByExternalId(comment.platform, comment.pageExternalId)
    return { result: await this.decide(comment, page), page }
  }

  private async decide(comment: NewComment, page: Page | null): Promise<'job' | Skip> {
    const { store, now } = this.options
    // The page's own replies (and its admins writing as the page) are never answered: no loops.
    if (comment.fromId && comment.fromId === comment.pageExternalId) return 'own'
    if (comment.platform === 'instagram' && page && comment.fromName && sameName(comment.fromName, instagramUsername(page))) return 'own'
    // Only comments on the post itself, not replies inside a comment's thread (Facebook names the post as the
    // parent of a top-level comment; Instagram names a parent only for a reply).
    if (comment.platform === 'facebook' ? comment.parentId && comment.parentId !== comment.postId : comment.parentId) return 'thread'
    if (!page) return 'no_page'
    if (page.status !== 'active') return 'page_blocked'
    const at = now()
    if (!page.plan || page.plan.endsAt <= at) return 'no_plan'
    const setting = await store.findPostSetting(page.id, comment.postId)
    if (!setting?.active || !setting.templateId) return 'post_off'
    if (!(await this.withinLimit(page, setting))) return 'over_limit'
    // What the comment asks (read now: its words are not kept).
    const template = await store.findTemplate(setting.templateId)
    const ask: CommentAsk = template ? readComment(template, comment.text, { paid: paidPlan(page), platform: comment.platform }) : { topics: [], order: false, lang: 'ckb' }
    const job: ReplyJob = {
      id: comment.commentId,
      pageId: page.id,
      postId: comment.postId,
      fromId: comment.fromId,
      fromName: comment.fromName,
      status: 'pending',
      attempts: 0,
      replied: false,
      liked: false,
      messaged: false,
      ...(ask.topics.length ? { topics: ask.topics } : {}),
      ...(ask.order ? { order: true } : {}),
      lang: ask.lang,
      error: null,
      createdAt: at,
      updatedAt: at,
    }
    if (!(await store.addReplyJob(job))) return 'duplicate'
    this.enqueue(job.id)
    return 'job'
  }

  /** A smaller plan than the posts switched on: the earliest switched on keep answering (no limit: all of them). */
  private async withinLimit(page: Page, setting: PostSetting): Promise<boolean> {
    const limit = page.plan?.postLimit ?? 0
    if (!setting.activatedAt || limit >= UNLIMITED_POSTS) return true
    return (await this.options.store.countActivatedBefore(page.id, setting.activatedAt)) < limit
  }

  /**
   * Taps on a private message's buttons. Each names an offer of ours and must come from the person it was made
   * for and in time (7 days after their comment); one that does not gets one polite line asking to comment
   * again. A buyer's taps are limited to 20 a minute, and a notification Meta sends twice is one tap. Then the
   * work: the other blocks (once per offer; a second tap on the same button sends the product cards again), a
   * product's other pictures, a product's order. Returns how many were taken on.
   */
  async receiveTaps(taps: readonly ButtonTap[]): Promise<{ offers: number; ignored: number }> {
    const { store, record, now } = this.options
    let offers = 0
    let ignored = 0
    for (const tap of taps) {
      // A person's written messages have a budget of their own: chatting never uses up what their taps may do.
      if (this.repeated(tap) || !this.tapLimit.hit(`${tap.action === 'written' ? 'w' : 't'}:${tap.platform}:${tap.senderId}`).ok) {
        ignored += 1
        continue
      }
      if (tap.action === 'written') {
        const key = await this.waitingFor(tap)
        if (key) {
          offers += 1
          this.enqueue(key)
        } else ignored += 1
        continue
      }
      const offer = await store.findReplyOffer(tap.offerId)
      const page = offer ? await store.findPage(offer.pageId) : null
      const toPage = Boolean(page?.externalId && tap.accountIds.includes(page.externalId))
      if (!offer || !page || page.platform !== tap.platform || !toPage) {
        ignored += 1
        record?.('facebook.tap', page?.ownerId ?? null, { platform: tap.platform, pageId: page?.id ?? null, action: tap.action, result: offer ? 'mismatch' : 'unknown' })
        continue
      }
      // An offer made before blocks (pictures only) keeps its old rules: whoever taps it at that page.
      const legacy = !offer.rest
      const theirs = tap.senderId === offer.recipientId
      const late = Boolean(offer.expiresAt) && (offer.expiresAt as Date) <= now()
      if (!legacy && (!theirs || late)) {
        ignored += 1
        record?.('facebook.tap', page.ownerId, { platform: tap.platform, pageId: page.id, action: tap.action, result: late ? 'expired' : 'other_person' })
        await this.polite(page, offer, tap)
        continue
      }
      if (legacy !== (tap.action === 'legacy')) {
        ignored += 1
        continue
      }
      const key = this.keyOf(tap, offer)
      if (!key) {
        // The first tap on a button already used (the other blocks went), or an old offer taken: nothing more.
        ignored += 1
        continue
      }
      if (tap.action === 'buy') this.buys.set(key, tap)
      offers += 1
      this.enqueue(key)
    }
    return { offers, ignored }
  }

  /**
   * What a person's written message brings: the other blocks of the offer waiting for them at this page, once, unless
   * an order form of theirs is under way (their words are its answers: the blocks are never pushed into the middle of
   * the form). The queue key of that work, or null.
   */
  private async waitingFor(tap: ButtonTap): Promise<string | null> {
    const { store, now } = this.options
    let page: Page | null = null
    for (const id of tap.accountIds) {
      page = await store.findPageByExternalId(tap.platform, id)
      if (page) break
    }
    if (!page || page.status !== 'active') return null
    const offer = await store.findWaitingReplyOffer(page.id, tap.senderId, now())
    if (!offer) return null
    const under = await store.openShopOrder(page.id, tap.senderId, new Date(now().getTime() - CONVERSATION_WINDOW_MS))
    return under?.step ? null : `${OFFER_KEY}${offer.id}`
  }

  /** The queue key for a tap's work (null: nothing to do). */
  private keyOf(tap: ButtonTap, offer: ReplyOffer): string | null {
    switch (tap.action) {
      case 'legacy':
        return offer.status === 'pending' ? `${OFFER_KEY}${offer.id}` : null
      case 'written':
        return null
      case 'more':
        // The first tap sends the other blocks; one after they went sends the product cards again; one while they are going, nothing.
        return offer.status === 'pending' ? `${OFFER_KEY}${offer.id}` : offer.status === 'sent' ? `${CARDS_KEY}${offer.id}` : null
      case 'pictures':
        return `${PICS_KEY}${offer.id}:${tap.productId}`
      case 'buy':
        return `${BUY_KEY}${offer.id}:${tap.productId}`
    }
  }

  /** Whether Meta's id for this tap was already taken on (the notification came twice). */
  private repeated(tap: ButtonTap): boolean {
    if (!tap.mid) return false
    const at = this.options.now().getTime()
    const before = this.seen.get(tap.mid)
    if (before !== undefined && at - before < SEEN_MS) return true
    this.seen.set(tap.mid, at)
    if (this.seen.size > SEEN_MAX) for (const id of [...this.seen.keys()].slice(0, SEEN_MAX / 2)) this.seen.delete(id)
    return false
  }

  /** One polite line to a person whose tap is not for them or came too late: comment again. */
  private async polite(page: Page, offer: ReplyOffer, tap: ButtonTap): Promise<void> {
    const channel = await this.channelOf(page)
    if (typeof channel === 'string') return
    const { graph, log } = this.options
    try {
      await this.buyerLock.run(`${page.externalId}:${tap.senderId}`, () =>
        (graph as Graph).sendMessage(page.externalId as string, channel.token, tap.senderId, { text: APP_TEXTS[offer.lang].expired }, page.platform),
      )
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      if (error.tokenGone) await this.tokenGone(channel.link)
      log.warn('reply.polite_failed', { page: page.id, code: error.code, subcode: error.subcode })
    }
  }

  /** Picks up the jobs and the pictures a restart interrupted. */
  async resume(): Promise<number> {
    const since = new Date(this.options.now().getTime() - RESUME_WINDOW_MS)
    const jobs = await this.options.store.pendingReplyJobs(since, 500)
    for (const job of jobs) this.enqueue(job.id)
    const offers = await this.options.store.retryableReplyOffers(since, 500)
    for (const offer of offers) {
      if (offer.status === 'sending') await this.options.store.updateReplyOffer(offer.id, { status: 'pending' }, this.options.now())
      this.enqueue(`${OFFER_KEY}${offer.id}`)
    }
    return jobs.length + offers.length
  }

  /** Resolves once nothing is queued, running or waiting to be tried again (for tests and a clean stop). */
  idle(): Promise<void> {
    if (this.running === 0 && this.queue.length === 0 && this.timers.size === 0) return Promise.resolve()
    return new Promise((resolve) => this.waiters.push(resolve))
  }

  stop(): void {
    this.stopped = true
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    this.queue.length = 0
    this.queued.clear()
    this.active.clear()
    this.buys.clear()
    this.settle()
  }

  private enqueue(id: string): void {
    if (this.stopped || this.active.has(id)) return
    this.active.add(id)
    this.queued.add(id)
    this.queue.push(id)
    this.pump()
  }

  private pump(): void {
    while (this.running < PARALLEL && this.queue.length) {
      const id = this.queue.shift() as string
      this.queued.delete(id)
      this.running += 1
      this.work(id)
        .catch((error: unknown) => this.options.log.error('reply.crashed', { job: id, error }))
        .finally(() => {
          this.active.delete(id)
          this.running -= 1
          this.pump()
          this.settle()
        })
    }
  }

  private settle(): void {
    if (this.running === 0 && this.queue.length === 0 && this.timers.size === 0) {
      const waiters = this.waiters
      this.waiters = []
      for (const resolve of waiters) resolve()
    }
  }

  private later(id: string, ms: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      this.enqueue(id)
      this.settle()
    }, ms)
    timer.unref?.()
    this.timers.add(timer)
  }

  private async work(id: string): Promise<void> {
    if (id.startsWith(OFFER_KEY)) return this.sendOffer(id.slice(OFFER_KEY.length))
    if (id.startsWith(CARDS_KEY)) return this.sendCardsAgain(id.slice(CARDS_KEY.length))
    if (id.startsWith(PICS_KEY)) return this.sendPictures(id.slice(PICS_KEY.length))
    if (id.startsWith(BUY_KEY)) return this.order(id)
    const { store } = this.options
    const job = await store.findReplyJob(id)
    if (!job || job.status !== 'pending') return
    const page = await store.findPage(job.pageId)
    if (!page) return this.finish(job, 'failed', 'no_page')
    // One page at a time, so a burst of comments reaches Meta one after another.
    await this.pageLock.run(page.id, () => this.answer(job, page))
  }

  private async answer(job: ReplyJob, page: Page): Promise<void> {
    const { store, graph, facebook, log, now } = this.options
    if (!graph || !facebook.tokenKey) return this.finish(job, 'failed', 'facebook_off')
    const [link, setting] = await Promise.all([store.findPageLink(page.id), store.findPostSetting(page.id, job.postId)])
    // Things may have changed since the comment came in: the post switched off, the plan ended.
    if (!setting?.active || !setting.templateId) return this.finish(job, 'failed', 'post_off')
    if (!page.plan || page.plan.endsAt <= now() || page.status !== 'active') return this.finish(job, 'failed', 'no_plan')
    const template = await store.findTemplate(setting.templateId)
    if (!template || !template.replies.length) return this.finish(job, 'failed', 'no_template')
    const token = link?.token ? openToken(facebook.tokenKey, link.token) : null
    if (!link || !token || !page.externalId) return this.finish(job, 'failed', 'no_token')

    const platform = page.platform
    const attempts = job.attempts + 1
    await store.updateReplyJob(job.id, { attempts }, now())
    const done = { replied: job.replied, liked: job.liked, messaged: job.messaged }
    // What it gets: the order form, the answers to its questions, or the template's usual replies. Buttons (the
    // order form's, the pictures') only where their taps come back: the page sends its messages to the app.
    const planned = planAnswer(template, job, { paid: paidPlan(page), platform, random: this.options.random ?? Math.random, taps: link.fields.includes('messages') })
    const wantsMessage = planned.message !== null
    let author: Author = 'unknown'
    let canReplyPrivately: boolean | null = null
    let like: 'off' | 'done' | 'unavailable' | 'refused' = setting.autoLike ? 'done' : 'off'
    let likeCode: number | null = null
    try {
      // The comment as Meta has it now: still there, who wrote it, and (Facebook) whether a private reply can go.
      const details = await this.details(graph, page, job, token)
      if (details === 'gone') return this.finish(job, 'failed', 'comment_gone', { platform })
      const fromId = job.fromId ?? details?.fromId ?? null
      canReplyPrivately = details?.canReplyPrivately ?? null
      author = await this.authorOf(fromId, job.fromName, page)
      // The page's own comment, when the notification did not say who wrote it: never answered (no loops).
      if (author === 'own') return this.finish(job, 'failed', 'own_comment', { author, platform })
      if (!done.replied) {
        await this.reply(graph, page, { ...job, fromId }, token, template, planned.reply)
        done.replied = true
        await store.updateReplyJob(job.id, { replied: true }, now())
      }
      if (setting.autoLike && !done.liked) {
        if (!canLike(page, link)) like = 'unavailable'
        else {
          const result = await this.like(graph, page, job, token)
          if (result === true) {
            done.liked = true
            await store.updateReplyJob(job.id, { liked: true }, now())
          } else {
            like = 'refused'
            likeCode = result
          }
        }
      }
      let message: MessageOutcome = { outcome: wantsMessage ? 'sent' : 'off' }
      if (wantsMessage && !done.messaged) {
        // Facebook never lets a Page message another Page: not tried. Anyone else: tried, and Meta's answer
        // decides (Facebook's can_reply_privately is kept in the event, but it is not trusted to skip the attempt).
        message =
          author === 'page' && platform === 'facebook' ? { outcome: 'page' } : await this.message(graph, page, link, job, token, template, planned.message as PlannedMessage)
        if (message.outcome === 'sent') {
          done.messaged = true
          await store.updateReplyJob(job.id, { messaged: true }, now())
        }
      }
      const note = message.outcome === 'page' ? 'dm_page' : message.outcome === 'blocked' ? 'dm_blocked' : message.outcome === 'failed' ? 'dm_failed' : null
      await this.finish(job, 'done', note, {
        platform,
        author,
        canReplyPrivately,
        dm: message.outcome,
        dmCode: message.code ?? null,
        dmSubcode: message.subcode ?? null,
        offer: message.offer ?? null,
        ...(message.order ? { order: message.order } : {}),
        ...(message.shape && message.shape !== 'full' ? { shape: message.shape } : {}),
        // What answered it (the order form, its questions, the usual replies) and how many questions it asked.
        by: planned.by,
        asked: job.topics?.length ?? 0,
        like,
        likeCode,
        // Private messages need the MESSAGING task (Facebook) or the messages permission (Instagram).
        messagingTask: canMessage(page, link),
      })
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      if (error.tokenGone) {
        await this.tokenGone(link)
        return this.finish(job, done.replied ? 'done' : 'failed', 'token_gone', { author, platform })
      }
      if (error.transient && attempts < MAX_ATTEMPTS) {
        log.warn('reply.retry', { job: job.id, page: page.id, code: error.code, attempts })
        this.later(job.id, RETRY_MS * attempts)
        return
      }
      log.warn('reply.failed', { job: job.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
      // What was done stays done: a reply that went out is a success even if the message did not.
      return this.finish(job, done.replied ? 'done' : 'failed', `graph_${error.code}`, { platform, author, canReplyPrivately, code: error.code, subcode: error.subcode })
    }
  }

  /**
   * The public reply, with the commenter mentioned first when asked (Facebook by id, Instagram by @username);
   * without the mention if Meta refuses it.
   */
  private async reply(graph: Graph, page: Page, job: ReplyJob, token: string, template: Template, text: string): Promise<void> {
    const send = (message: string) => (page.platform === 'instagram' ? graph.instagramReply(job.id, token, message) : graph.reply(job.id, token, message))
    const mention = template.tag ? (page.platform === 'instagram' ? (job.fromName ? `@${job.fromName}` : null) : job.fromId ? `@[${job.fromId}]` : null) : null
    if (mention) {
      try {
        await send(`${mention} ${text}`)
        return
      } catch (error) {
        // Facebook's mentions need the page to allow tagging (and Meta's "Page Mentioning"): the text alone still goes.
        if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      }
    }
    await send(text)
  }

  /** The like: true when done, Meta's error code when it refused (never stops the rest). Busy and a lost token are thrown. */
  private async like(graph: Graph, page: Page, job: ReplyJob, token: string): Promise<true | number> {
    try {
      if (page.platform === 'instagram') await graph.instagramLike(page.externalId as string, token, job.id)
      else await graph.like(job.id, token)
      return true
    } catch (error) {
      if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      this.options.log.warn('reply.like_failed', { job: job.id, page: page.id, code: error.code, subcode: error.subcode })
      return error.code
    }
  }

  /** The comment's details, null when Meta would not say (the reply still goes), 'gone' when deleted. */
  private async details(graph: Graph, page: Page, job: ReplyJob, token: string): Promise<GraphComment | null | 'gone'> {
    try {
      return page.platform === 'instagram' ? await graph.instagramComment(job.id, token) : await graph.comment(job.id, token)
    } catch (error) {
      if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      // "Object does not exist": the comment was deleted (or hidden) before it could be answered.
      if (error.code === 100 && error.subcode === 33) return 'gone'
      return null
    }
  }

  /** Who wrote the comment, as far as Welambot can tell (no Meta call: the pages it knows). */
  private async authorOf(fromId: string | null, fromName: string | null, page: Page): Promise<Author> {
    if (fromId && fromId === page.externalId) return 'own'
    if (page.platform === 'instagram') {
      if (fromName && sameName(fromName, instagramUsername(page))) return 'own'
      return fromId || fromName ? 'other' : 'unknown'
    }
    if (!fromId) return 'unknown'
    return (await this.options.store.findPageByExternalId('facebook', fromId)) ? 'page' : 'other'
  }

  /**
   * The one private reply, and Meta's answer to it: the owner's first block, as sequence.ts builds it for the
   * platform. When other blocks follow, its button carries them, and an offer is kept for the person it reached;
   * with the order form, the form's button, and an offer for its tap. A card or a voice note Meta will not take
   * as the private reply goes as text with quick replies, as on Instagram; buttons it will not take, as the text
   * alone (the message is still unused after such a refusal). 'blocked': Meta will not deliver it to this
   * commenter (a Page, or a person whose settings or Messenger block it); 'failed': another refusal, kept with
   * its code. Busy, "too many calls" and a token that no longer works are thrown, for the retry and the reconnect.
   */
  private async message(graph: Graph, page: Page, link: PageLink, job: ReplyJob, token: string, template: Template, planned: PlannedMessage): Promise<MessageOutcome> {
    const { store, now, facebook } = this.options
    const platform = page.platform
    // The button only where its tap can come back: the page (or account) sends its messages to the app. A card's
    // buttons are postbacks: they need `messaging_postbacks` too.
    const tapsArrive = link.fields.includes('messages')
    const postbacks = tapsArrive && link.fields.includes('messaging_postbacks')
    const lang = job.lang === 'ar' ? 'ar' : 'ckb'
    const offerId = tapsArrive ? newId('io') : null
    const orderId = planned.order && tapsArrive && platform === 'facebook' ? newId('oo') : null
    const context = { platform, offerId, orderId, mediaUrl: (id: string) => mediaUrl(facebook.apiUrl, id) }
    const full = buildFirst(planned, { ...context, cards: platform === 'facebook' && postbacks, voiceNote: platform === 'facebook' })
    const attempts: First[] = [full]
    // Text with quick replies, the shape every platform takes, when a card or a voice note is refused.
    if (!('text' in full.message)) attempts.push(buildFirst(planned, { ...context, cards: false, voiceNote: false }))
    const sender = page.externalId as string
    try {
      let sent: { recipientId: string | null } | null = null
      let used: First | null = null
      let shape: MessageOutcome['shape'] = 'full'
      for (const [index, attempt] of attempts.entries()) {
        try {
          sent = await graph.privateReply(sender, token, job.id, attempt.message)
          used = attempt
          shape = index === 0 ? 'full' : 'text'
          break
        } catch (error) {
          if (!this.refused(error)) throw error
          this.options.log.warn('reply.shape_refused', { job: job.id, page: page.id, code: (error as GraphError).code, subcode: (error as GraphError).subcode, attempt: index })
        }
      }
      if (!sent || !used) {
        // The text alone: Meta refused the buttons too (no offer is kept, the first block's words go).
        const last = (attempts.at(-1) as First).message
        const text = 'text' in last ? last.text : fitText(planned.text || APP_TEXTS[lang].cardTitle, platform)
        sent = await graph.privateReply(sender, token, job.id, { text })
        shape = 'plain'
      }
      if (planned.order) {
        if (!orderId) return { outcome: 'sent', order: 'no_taps' }
        if (!used?.usesOrder) return { outcome: 'sent', order: 'dropped', shape }
        // The buyer's name stays with the offer (and the order they place), not with the job.
        const offer: OrderOffer = {
          id: orderId,
          pageId: page.id,
          postId: job.postId,
          templateId: template.id,
          buyerName: job.fromName ?? '',
          commentId: job.id,
          lang,
          status: 'pending',
          createdAt: now(),
        }
        await store.addOrderOffer(offer)
        return { outcome: 'sent', order: 'offered', shape }
      }
      if (!offerId) return planned.noTaps ? { outcome: 'sent', offer: 'no_taps', shape } : { outcome: 'sent', shape }
      if (!used?.usesOffer) return shape === 'plain' && full.usesOffer ? { outcome: 'sent', offer: 'dropped', shape } : { outcome: 'sent', shape }
      if (!sent.recipientId) return { outcome: 'sent', offer: 'no_recipient', shape }
      const at = now()
      const offer: ReplyOffer = {
        id: offerId,
        pageId: page.id,
        platform,
        recipientId: sent.recipientId,
        commentId: job.id,
        postId: job.postId,
        // Orders are Facebook's: a commenter's Instagram username is not kept with the offer.
        buyerName: platform === 'facebook' ? (job.fromName ?? '') : '',
        lang,
        templateId: template.id,
        rest: used.rest,
        images: [],
        status: 'pending',
        attempts: 0,
        error: null,
        progress: 0,
        restSentAt: null,
        createdAt: at,
        updatedAt: at,
        sentAt: null,
        expiresAt: new Date(job.createdAt.getTime() + OFFER_LIFE_MS),
      }
      await store.addReplyOffer(offer)
      return { outcome: 'sent', offer: 'offered', shape }
    } catch (error) {
      if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      const codes = { code: error.code, subcode: error.subcode }
      // One private reply per comment: "already replied" counts as sent.
      if (error.code === 10900 || (error.code === 10 && /already/i.test(error.message))) return { outcome: 'sent', ...codes }
      // 10903: "this user can't reply to this activity" (a Page, or the person's privacy settings); 551: not
      // available on Messenger; 230: the person turned apps off. Nothing to retry; the public reply has gone.
      if (error.code === 10903 || error.code === 551 || error.code === 230) return { outcome: 'blocked', ...codes }
      // Anything else (for example: before App Review, only people with a role on the app can be messaged).
      this.options.log.warn('reply.message_failed', { job: job.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
      return { outcome: 'failed', ...codes }
    }
  }

  /** A refusal of the message's shape ("invalid parameter": a card, a voice note or a button Meta will not take), not of the person or the page. */
  private refused(error: unknown): boolean {
    return error instanceof GraphError && !error.tokenGone && !error.transient && error.code === 100 && error.subcode !== 33
  }

  /** What a page needs to send: its token (null with the reason: Facebook off, the page blocked, no token). */
  private async channelOf(page: Page): Promise<{ link: PageLink; token: string } | string> {
    const { store, graph, facebook } = this.options
    if (!graph || !facebook.tokenKey) return 'facebook_off'
    // A page an admin blocked sends nothing more; one whose plan has just ended still sends what it offered.
    if (page.status !== 'active') return 'page_blocked'
    const link = await store.findPageLink(page.id)
    const token = link?.token ? openToken(facebook.tokenKey, link.token) : null
    if (!link || !token || !page.externalId) return 'no_token'
    return { link, token }
  }

  /** Whether product cards carry «Order»: Facebook, a paid plan, the template's order form on. */
  private cardsOrder(page: Page, template: Template): boolean {
    return page.platform === 'facebook' && paidPlan(page) && orderable(template)
  }

  /** A stored file's public address for each file still there (the owner may have deleted it): the cards and blocks use only those. */
  private async urlsOf(page: Page, ids: readonly string[]): Promise<(id: string) => string | null> {
    const known = new Set((await this.options.store.findOwnMedia(page.ownerId, ids)).map((media) => media.id))
    return (id) => (known.has(id) ? mediaUrl(this.options.facebook.apiUrl, id) : null)
  }

  /** What an offer's snapshot needs to become messages, with the template as it is now. */
  private async contextOf(offer: ReplyOffer, page: Page, template: Template): Promise<RestContext> {
    const rest = offer.rest
    const ids = [...(rest?.voice ? [rest.voice] : []), ...(rest?.images ?? []), ...template.products.flatMap((product) => product.images)]
    return {
      platform: page.platform,
      lang: offer.lang,
      offerId: offer.id,
      products: template.products,
      order: this.cardsOrder(page, template),
      mediaUrl: await this.urlsOf(page, ids),
    }
  }

  /** The page's key for a buyer: their messages are sent one thing at a time, whichever of the page's workers sends them. */
  private buyerKey(page: Page, buyerId: string): string {
    return `${page.externalId}:${buyerId}`
  }

  /** One message of a sequence. The order line makes an offer for its «Order» button (the form's own product). */
  private async sendStep(page: Page, token: string, offer: ReplyOffer, template: Template, step: Step): Promise<void> {
    const { graph, store, now } = this.options
    const sender = page.externalId as string
    const platform = page.platform
    const to = offer.recipientId
    switch (step.kind) {
      case 'text': {
        if (!step.order) return (graph as Graph).sendMessage(sender, token, to, { text: fitText(step.text, platform) }, platform)
        const orderOffer: OrderOffer = {
          id: newId('oo'),
          pageId: page.id,
          postId: offer.postId,
          templateId: template.id,
          buyerName: offer.buyerName,
          commentId: offer.commentId,
          lang: offer.lang,
          status: 'pending',
          createdAt: now(),
        }
        await store.addOrderOffer(orderOffer)
        const button = { title: APP_TEXTS[offer.lang].orderButton, payload: `${ORDER_PAYLOAD_PREFIX}${orderOffer.id}` }
        return (graph as Graph).sendMessage(sender, token, to, { text: fitText(step.text, platform), buttons: [button] }, platform)
      }
      case 'voice':
        return (graph as Graph).sendAttachment(platform, sender, token, to, { type: 'audio', url: step.url })
      case 'images':
        return (graph as Graph).sendImages(platform, sender, token, to, step.urls)
      case 'card':
        return (graph as Graph).sendCards(platform, sender, token, to, [step.card])
    }
  }

  /** An offer's other blocks, once: taken from waiting (so a second tap does nothing here), then sent under the buyer's lock. */
  private async sendOffer(offerId: string): Promise<void> {
    const { store, now } = this.options
    const peek = await store.findReplyOffer(offerId)
    if (!peek) return
    const page = await store.findPage(peek.pageId)
    if (!page) {
      const offer = await store.claimReplyOffer(offerId, now())
      return offer ? this.endOffer(offer, 'failed', 'no_page', null) : undefined
    }
    await this.buyerLock.run(this.buyerKey(page, peek.recipientId), async () => {
      const offer = await store.claimReplyOffer(offerId, now())
      if (offer) await this.deliver(offer, page)
    })
  }

  private async deliver(offer: ReplyOffer, page: Page): Promise<void> {
    const { store, log, now } = this.options
    const channel = await this.channelOf(page)
    if (typeof channel === 'string') return this.endOffer(offer, 'failed', channel, page)
    const { link, token } = channel
    if (!offer.rest) return this.deliverPictures(offer, page, channel)
    const template = await store.findTemplate(offer.templateId)
    if (!template || template.ownerId !== page.ownerId) return this.endOffer(offer, 'failed', 'no_template', page)
    const context = await this.contextOf(offer, page, template)
    const steps = restSteps(offer.rest, context)
    // The order line closes the sequence when the form is still on (its own product: the form may have been changed since).
    const form = template.order
    if (offer.rest.order && form?.on && form.product && this.cardsOrder(page, template)) steps.push(closingLine(offer.lang, form.product, form.price))
    if (!steps.length) return this.endOffer(offer, 'failed', 'nothing_to_send', page)
    const attempts = offer.attempts + 1
    let skipped = 0
    for (let at = Math.min(offer.progress, steps.length); at < steps.length; at++) {
      try {
        await this.sendStep(page, token, offer, template, steps[at] as Step)
      } catch (error) {
        if (!(error instanceof GraphError)) {
          // Back to waiting where it stopped, so the next start goes on from there.
          await store.updateReplyOffer(offer.id, { status: 'pending', attempts, progress: at }, now())
          throw error
        }
        if (error.tokenGone) {
          await this.tokenGone(link)
          return this.endOffer({ ...offer, attempts }, 'failed', 'token_gone', page)
        }
        if (error.transient && attempts < MAX_ATTEMPTS) {
          log.warn('reply.sequence_retry', { offer: offer.id, page: page.id, code: error.code, attempts, step: at })
          await store.updateReplyOffer(offer.id, { status: 'pending', attempts, progress: at }, now())
          this.later(`${OFFER_KEY}${offer.id}`, RETRY_MS * attempts)
          return
        }
        // A card Meta will not take ("invalid parameter") is skipped (kinds and codes only in the log) and the rest goes on;
        // anything else it refuses (a voice note, a picture, a permission) ends the sequence, kept as failed with the code.
        if ((steps[at] as Step).kind === 'card' && this.refused(error)) {
          skipped += 1
          log.warn('reply.step_skipped', { offer: offer.id, page: page.id, kind: (steps[at] as Step).kind, code: error.code, subcode: error.subcode })
        } else {
          log.warn('reply.sequence_failed', { offer: offer.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
          return this.endOffer({ ...offer, attempts, progress: at }, 'failed', `graph_${error.code}`, page, { code: error.code, subcode: error.subcode })
        }
      }
      await store.updateReplyOffer(offer.id, { progress: at + 1 }, now())
    }
    await store.updateReplyOffer(offer.id, { status: 'sent', attempts, error: null, sentAt: now(), progress: steps.length }, now())
    this.options.record?.('facebook.sequence', page.ownerId, { platform: page.platform, pageId: page.id, status: 'sent', messages: steps.length - skipped, skipped })
  }

  /** An offer made before blocks: its pictures in one message, as it always went. */
  private async deliverPictures(offer: ReplyOffer, page: Page, channel: { link: PageLink; token: string }): Promise<void> {
    const { store, graph, log, now } = this.options
    // The pictures that are still there, in the template's order.
    const known = new Set((await store.findOwnMedia(page.ownerId, offer.images)).map((media) => media.id))
    const urls = offer.images.filter((id) => known.has(id)).map((id) => mediaUrl(this.options.facebook.apiUrl, id))
    if (!urls.length) return this.endOffer(offer, 'failed', 'no_images', page)
    const attempts = offer.attempts + 1
    try {
      await (graph as Graph).sendImages(page.platform, page.externalId as string, channel.token, offer.recipientId, urls)
    } catch (error) {
      if (!(error instanceof GraphError)) {
        // Back to waiting, so the next start tries again.
        await store.updateReplyOffer(offer.id, { status: 'pending', attempts }, now())
        throw error
      }
      if (error.tokenGone) {
        await this.tokenGone(channel.link)
        return this.endOffer({ ...offer, attempts }, 'failed', 'token_gone', page)
      }
      if (error.transient && attempts < MAX_ATTEMPTS) {
        log.warn('reply.images_retry', { offer: offer.id, page: page.id, code: error.code, attempts })
        await store.updateReplyOffer(offer.id, { status: 'pending', attempts }, now())
        this.later(`${OFFER_KEY}${offer.id}`, RETRY_MS * attempts)
        return
      }
      log.warn('reply.images_failed', { offer: offer.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
      return this.endOffer({ ...offer, attempts }, 'failed', `graph_${error.code}`, page, { code: error.code, subcode: error.subcode })
    }
    await store.updateReplyOffer(offer.id, { status: 'sent', attempts, error: null, sentAt: now() }, now())
    this.options.record?.('facebook.sequence', page.ownerId, { platform: page.platform, pageId: page.id, status: 'sent', messages: 1, skipped: 0 })
  }

  /** The loaded pieces a tap's work needs (an offer that is still its person's and in time, its page, channel and template), or null. */
  private async tapWork(offerId: string): Promise<{ offer: ReplyOffer; page: Page; channel: { link: PageLink; token: string }; template: Template } | null> {
    const { store } = this.options
    const offer = await store.findReplyOffer(offerId)
    if (!offer?.rest) return null
    const page = await store.findPage(offer.pageId)
    if (!page) return null
    const channel = await this.channelOf(page)
    if (typeof channel === 'string') return null
    const template = await store.findTemplate(offer.templateId)
    if (!template || template.ownerId !== page.ownerId) return null
    return { offer, page, channel, template }
  }

  /** A second tap on the continue button of a sequence that went: the product cards again, not the text and voice. */
  private async sendCardsAgain(offerId: string): Promise<void> {
    const work = await this.tapWork(offerId)
    if (!work || work.offer.status !== 'sent' || !work.offer.rest?.products.length) return
    const { offer, page, channel, template } = work
    await this.buyerLock.run(this.buyerKey(page, offer.recipientId), async () => {
      const steps = cardSteps(offer.rest?.products ?? [], await this.contextOf(offer, page, template))
      await this.sendSome(page, channel, offer, template, steps)
    })
  }

  /** Sends messages one after another until one fails (the buyer can tap again): kinds and codes only in the log. */
  private async sendSome(page: Page, channel: { link: PageLink; token: string }, offer: ReplyOffer, template: Template, steps: readonly Step[]): Promise<void> {
    for (const step of steps) {
      try {
        await this.sendStep(page, channel.token, offer, template, step)
      } catch (error) {
        if (!(error instanceof GraphError)) throw error
        if (error.tokenGone) await this.tokenGone(channel.link)
        this.options.log.warn('reply.tap_failed', { offer: offer.id, page: page.id, kind: step.kind, code: error.code, subcode: error.subcode })
        // A card Meta will not take is skipped; any other refusal ends this answer.
        if (!this.refused(error)) return
      }
    }
  }

  /** A card's «More pictures»: the product's other pictures in one message, then its «Order» line (Facebook, form on, in stock). */
  private async sendPictures(key: string): Promise<void> {
    const [offerId, productId] = key.split(':')
    const work = await this.tapWork(offerId ?? '')
    if (!work || !productId) return
    const { offer, page, channel, template } = work
    const product = template.products.find((item) => item.id === productId)
    if (!product) return
    const { graph, facebook, log } = this.options
    await this.buyerLock.run(this.buyerKey(page, offer.recipientId), async () => {
      // The card showed the first picture (on Instagram only the cards do: its first message is text).
      const shown = page.platform === 'facebook' || Boolean(offer.rest?.products.includes(product.id))
      const urls = picturesOf(product, { skipFirst: shown, mediaUrl: await this.urlsOf(page, product.images) })
      if (!urls.length) return
      const sender = page.externalId as string
      try {
        await (graph as Graph).sendImages(page.platform, sender, channel.token, offer.recipientId, urls)
        if (product.inStock && this.cardsOrder(page, template)) {
          const words = APP_TEXTS[offer.lang]
          const name = offer.lang === 'ar' && product.nameAr.trim() ? product.nameAr.trim() : product.name
          const button = { title: words.orderButton, payload: `${BUY_PAYLOAD_PREFIX}${offer.id}:${product.id}` }
          await (graph as Graph).sendMessage(sender, channel.token, offer.recipientId, { text: words.pictureLine(name, product.price), buttons: [button] }, page.platform)
        }
      } catch (error) {
        if (!(error instanceof GraphError)) throw error
        if (error.tokenGone) await this.tokenGone(channel.link)
        log.warn('reply.pictures_failed', { offer: offer.id, page: page.id, code: error.code, subcode: error.subcode })
      }
    })
  }

  /** A card's «Order»: in stock, the order form starts for that product (shop.ts); out of stock, the buyer is told, and shown the kinds that are left. */
  private async order(key: string): Promise<void> {
    const tap = this.buys.get(key)
    this.buys.delete(key)
    const [offerId, productId] = key.slice(BUY_KEY.length).split(':')
    const work = await this.tapWork(offerId ?? '')
    if (!tap || !work || !productId || work.page.platform !== 'facebook') return
    const { offer, page, channel, template } = work
    const product = template.products.find((item) => item.id === productId)
    if (!product?.inStock) {
      await this.buyerLock.run(this.buyerKey(page, offer.recipientId), async () => {
        const rest = offer.rest as NonNullable<ReplyOffer['rest']>
        const ids = rest.products.length ? rest.products : template.products.map((item) => item.id)
        const cards = cardSteps(ids, await this.contextOf(offer, page, template))
        const left = cards.some((step) => step.kind === 'card')
        const steps: Step[] = left ? [{ kind: 'text', text: APP_TEXTS[offer.lang].ranOut }, ...cards] : cards
        await this.sendSome(page, channel, offer, template, steps)
      })
      return
    }
    await this.options.orders?.buy(page, offer, template, product, { senderId: tap.senderId, messageId: tap.mid })
  }

  private async endOffer(offer: ReplyOffer, status: 'failed', error: string, page: Page | null, extra: Record<string, unknown> = {}): Promise<void> {
    await this.options.store.updateReplyOffer(offer.id, { status, error, attempts: offer.attempts }, this.options.now())
    this.options.record?.('facebook.sequence', page?.ownerId ?? null, { platform: page?.platform ?? null, pageId: offer.pageId, status, error, ...extra })
  }

  private async tokenGone(link: PageLink): Promise<void> {
    await this.options.store.savePageLink({ ...link, token: null, problem: 'token_gone', updatedAt: this.options.now() })
    this.options.log.warn('reply.token_gone', { page: link.pageId })
  }

  private async finish(job: ReplyJob, status: 'done' | 'failed', error: string | null, extra: Record<string, unknown> = {}): Promise<void> {
    // The commenter's id and name were only needed for the mention.
    await this.options.store.updateReplyJob(job.id, { status, error, fromId: null, fromName: null }, this.options.now())
    const done = await this.options.store.findReplyJob(job.id)
    this.options.record?.('facebook.reply', null, {
      pageId: job.pageId,
      postId: job.postId,
      status,
      error,
      replied: done?.replied ?? false,
      liked: done?.liked ?? false,
      messaged: done?.messaged ?? false,
      ...extra,
    })
  }
}
