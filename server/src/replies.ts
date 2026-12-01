import { type CommentAsk, planAnswer, type PlannedMessage, readComment } from './answers.ts'
import type { FacebookConfig } from './config.ts'
import { openToken } from './fbkit.ts'
import { CHAT_TEXT_MAX, GraphError, type Graph, type GraphComment, type MetaPlatform, type PrivateMessage } from './graph.ts'
import { KeyedLock } from './kit.ts'
import type { Logger } from './log.ts'
import { BUTTON_MAX, canLike, canMessage, IMAGE_PAYLOAD_PREFIX, INSTAGRAM_TEXT_BYTES, instagramUsername, mediaUrl, ORDER_PAYLOAD_PREFIX, truncateBytes } from './meta.ts'
import { UNLIMITED_POSTS } from './packages.ts'
import { newId } from './security.ts'
import type { Store } from './store.ts'
import type { ImageOffer, OrderOffer, Page, PageLink, PostSetting, ReplyJob, Template } from './types.ts'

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
 * Pictures: that one message is a text, so a template's pictures cannot go with it. The message carries a
 * button instead (a quick reply) and an offer is kept; when the person taps it, Meta tells the webhook (the
 * tap is their own message, which opens the 24 hours in which the page may write), and the pictures go in one
 * message. An offer is sent once.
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

/** A tap on a private message's button, as the webhook reads it. */
export interface ButtonTap {
  platform: MetaPlatform
  /** The account the tap came to, as the notification names it (its entry, and the message's recipient). */
  accountIds: string[]
  /** Who tapped (page- or Instagram-scoped id). */
  senderId: string
  offerId: string
}

/** Who wrote a comment: the page itself, another page connected to Welambot, anyone else, or not known. */
export type Author = 'own' | 'page' | 'other' | 'unknown'

/** What became of the private message: none in the template, sent, not for a Page, refused by Meta. */
export interface MessageOutcome {
  outcome: 'off' | 'sent' | 'page' | 'blocked' | 'failed'
  code?: number
  subcode?: number | null
  /**
   * The pictures: offered with a button; the button refused (the text went alone); no one to offer them to;
   * or no button, as the page does not send its messages to the app (its taps could not come back).
   */
  images?: 'offered' | 'dropped' | 'no_recipient' | 'no_taps'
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
/** Queue keys for sending an offer's pictures (a reply job's key is its comment id). */
const OFFER_KEY = 'offer:'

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

/** Taps on a private message's button (a quick reply carrying an offer's id), from Facebook or Instagram. */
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
      const { sender, recipient, message } = event as { sender?: unknown; recipient?: unknown; message?: unknown }
      if (!message || typeof message !== 'object') continue
      const { is_echo: echo, quick_reply: quick } = message as { is_echo?: unknown; quick_reply?: unknown }
      // The page's own messages come back as echoes: never a tap.
      if (echo === true) continue
      const payload = quick && typeof quick === 'object' ? (quick as { payload?: unknown }).payload : undefined
      if (typeof payload !== 'string' || !payload.startsWith(IMAGE_PAYLOAD_PREFIX)) continue
      const offerId = payload.slice(IMAGE_PAYLOAD_PREFIX.length)
      if (!/^io_[0-9a-f]{24}$/.test(offerId)) continue
      const senderId = sender && typeof sender === 'object' ? (sender as { id?: unknown }).id : undefined
      if (typeof senderId !== 'string' || !senderId) continue
      const recipientId = recipient && typeof recipient === 'object' ? (recipient as { id?: unknown }).id : undefined
      const accountIds = [id, recipientId].filter((value): value is string => typeof value === 'string' && value.length > 0)
      taps.push({ platform: object === 'page' ? 'facebook' : 'instagram', accountIds, senderId, offerId })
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
  private readonly pageLock = new KeyedLock()
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private running = 0
  private waiters: (() => void)[] = []
  private stopped = false

  constructor(options: ReplierOptions) {
    this.options = options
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
   * Taps on a private message's button: each one for a waiting offer of that page, from the person it was
   * offered to (or arriving at that page), sends the offer's pictures. Returns how many were taken on.
   */
  async receiveTaps(taps: readonly ButtonTap[]): Promise<{ offers: number; ignored: number }> {
    const { store, record } = this.options
    let offers = 0
    let ignored = 0
    for (const tap of taps) {
      const offer = await store.findImageOffer(tap.offerId)
      const page = offer ? await store.findPage(offer.pageId) : null
      const fromThem = Boolean(offer && tap.senderId === offer.recipientId)
      const toPage = Boolean(page?.externalId && tap.accountIds.includes(page.externalId))
      if (!offer || !page || page.platform !== tap.platform || (!fromThem && !toPage)) {
        ignored += 1
        record?.('facebook.images_tap', page?.ownerId ?? null, { platform: tap.platform, pageId: page?.id ?? null, result: offer ? 'mismatch' : 'unknown' })
        continue
      }
      // Tapped again (or the notification came twice): sent once.
      if (offer.status !== 'pending') {
        ignored += 1
        continue
      }
      offers += 1
      this.enqueue(`${OFFER_KEY}${offer.id}`)
    }
    return { offers, ignored }
  }

  /** Picks up the jobs and the pictures a restart interrupted. */
  async resume(): Promise<number> {
    const since = new Date(this.options.now().getTime() - RESUME_WINDOW_MS)
    const jobs = await this.options.store.pendingReplyJobs(since, 500)
    for (const job of jobs) this.enqueue(job.id)
    const offers = await this.options.store.retryableImageOffers(since, 500)
    for (const offer of offers) {
      if (offer.status === 'sending') await this.options.store.updateImageOffer(offer.id, { status: 'pending' }, this.options.now())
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
    this.settle()
  }

  private enqueue(id: string): void {
    if (this.stopped || this.queued.has(id)) return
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
        images: message.images ?? null,
        ...(message.order ? { order: message.order } : {}),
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
   * The one private reply, and Meta's answer to it. With pictures, it carries their button, and an offer is
   * kept for the person it reached; with the order form, the form's button, and an offer for its tap. 'blocked':
   * Meta will not deliver it to this commenter (a Page, or a person whose settings or Messenger block it);
   * 'failed': another refusal, kept with its code. Busy, "too many calls" and a token that no longer works are
   * thrown, for the retry and the reconnect.
   */
  private async message(graph: Graph, page: Page, link: PageLink, job: ReplyJob, token: string, template: Template, planned: PlannedMessage): Promise<MessageOutcome> {
    const { store, now } = this.options
    const raw = planned.text.trim()
    // Instagram counts a message's text in bytes (1000), Messenger in characters (2000): cut rather than refused.
    const text = page.platform === 'instagram' ? truncateBytes(raw, INSTAGRAM_TEXT_BYTES) : [...raw].slice(0, CHAT_TEXT_MAX).join('')
    const images = planned.images
    const button = [...planned.imagesButton.trim()].slice(0, BUTTON_MAX).join('')
    // The button only where its tap can come back: the page (or account) sends its messages to the app.
    const tapsArrive = link.fields.includes('messages')
    const orderId = planned.order && tapsArrive && page.platform === 'facebook' ? newId('oo') : null
    const offerId = !planned.order && images.length && button && tapsArrive ? newId('io') : null
    const lang = job.lang === 'ar' ? 'ar' : 'ckb'
    const orderButton = lang === 'ar' ? '🛒 اطلب الآن' : '🛒 داواکردن'
    const message: PrivateMessage = orderId
      ? { text, button: { title: orderButton, payload: `${ORDER_PAYLOAD_PREFIX}${orderId}` } }
      : offerId
        ? { text, button: { title: button, payload: `${IMAGE_PAYLOAD_PREFIX}${offerId}` } }
        : { text }
    const sender = page.externalId as string
    try {
      let sent: { recipientId: string | null }
      let dropped = false
      try {
        sent = await graph.privateReply(sender, token, job.id, message)
      } catch (error) {
        // A button Meta will not take ("invalid parameter"): the text alone, as the one message is still unused.
        if ((!offerId && !orderId) || !(error instanceof GraphError) || error.tokenGone || error.transient || error.code !== 100 || error.subcode === 33) throw error
        this.options.log.warn('reply.button_refused', { job: job.id, page: page.id, code: error.code, subcode: error.subcode })
        dropped = true
        sent = await graph.privateReply(sender, token, job.id, { text })
      }
      if (planned.order) {
        if (!orderId) return { outcome: 'sent', order: 'no_taps' }
        if (dropped) return { outcome: 'sent', order: 'dropped' }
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
        return { outcome: 'sent', order: 'offered' }
      }
      if (!offerId) return images.length || planned.noTaps ? { outcome: 'sent', images: 'no_taps' } : { outcome: 'sent' }
      if (dropped) return { outcome: 'sent', images: 'dropped' }
      if (!sent.recipientId) return { outcome: 'sent', images: 'no_recipient' }
      const at = now()
      const offer: ImageOffer = {
        id: offerId,
        pageId: page.id,
        recipientId: sent.recipientId,
        commentId: job.id,
        images,
        status: 'pending',
        attempts: 0,
        error: null,
        createdAt: at,
        updatedAt: at,
        sentAt: null,
      }
      await store.addImageOffer(offer)
      return { outcome: 'sent', images: 'offered' }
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

  /** An offer's pictures, once: taken from waiting (so a second tap does nothing), then sent under the page's lock. */
  private async sendOffer(offerId: string): Promise<void> {
    const { store, now } = this.options
    const offer = await store.claimImageOffer(offerId, now())
    if (!offer) return
    const page = await store.findPage(offer.pageId)
    if (!page) return this.endOffer(offer, 'failed', 'no_page', null)
    await this.pageLock.run(page.id, () => this.deliver(offer, page))
  }

  private async deliver(offer: ImageOffer, page: Page): Promise<void> {
    const { store, graph, facebook, log, now } = this.options
    if (!graph || !facebook.tokenKey) return this.endOffer(offer, 'failed', 'facebook_off', page)
    // A page an admin blocked sends nothing more; one whose plan has just ended still sends what it offered.
    if (page.status !== 'active') return this.endOffer(offer, 'failed', 'page_blocked', page)
    const link = await store.findPageLink(page.id)
    const token = link?.token ? openToken(facebook.tokenKey, link.token) : null
    if (!link || !token || !page.externalId) return this.endOffer(offer, 'failed', 'no_token', page)
    // The pictures that are still there, in the template's order.
    const known = new Set((await store.findOwnMedia(page.ownerId, offer.images)).map((media) => media.id))
    const urls = offer.images.filter((id) => known.has(id)).map((id) => mediaUrl(facebook.apiUrl, id))
    if (!urls.length) return this.endOffer(offer, 'failed', 'no_images', page)
    const attempts = offer.attempts + 1
    try {
      await graph.sendImages(page.platform, page.externalId, token, offer.recipientId, urls)
    } catch (error) {
      if (!(error instanceof GraphError)) {
        // Back to waiting, so the next start tries again.
        await store.updateImageOffer(offer.id, { status: 'pending', attempts }, now())
        throw error
      }
      if (error.tokenGone) {
        await this.tokenGone(link)
        return this.endOffer({ ...offer, attempts }, 'failed', 'token_gone', page)
      }
      if (error.transient && attempts < MAX_ATTEMPTS) {
        log.warn('reply.images_retry', { offer: offer.id, page: page.id, code: error.code, attempts })
        await store.updateImageOffer(offer.id, { status: 'pending', attempts }, now())
        this.later(`${OFFER_KEY}${offer.id}`, RETRY_MS * attempts)
        return
      }
      log.warn('reply.images_failed', { offer: offer.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
      return this.endOffer({ ...offer, attempts }, 'failed', `graph_${error.code}`, page, { code: error.code, subcode: error.subcode })
    }
    await store.updateImageOffer(offer.id, { status: 'sent', attempts, error: null, sentAt: now() }, now())
    this.options.record?.('facebook.images', page.ownerId, { platform: page.platform, pageId: page.id, status: 'sent', images: urls.length })
  }

  private async endOffer(offer: ImageOffer, status: 'failed', error: string, page: Page | null, extra: Record<string, unknown> = {}): Promise<void> {
    await this.options.store.updateImageOffer(offer.id, { status, error, attempts: offer.attempts }, this.options.now())
    this.options.record?.('facebook.images', page?.ownerId ?? null, { platform: page?.platform ?? null, pageId: offer.pageId, status, error, ...extra })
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
