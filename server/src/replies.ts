import type { FacebookConfig } from './config.ts'
import { openToken } from './fbkit.ts'
import { GraphError, type Graph, type GraphComment } from './graph.ts'
import { KeyedLock } from './kit.ts'
import type { Logger } from './log.ts'
import type { Store } from './store.ts'
import type { Page, PageLink, PostSetting, ReplyJob, Template } from './types.ts'

/*
 * Answering comments. Facebook tells the API about each new comment (the page's feed webhook). A comment
 * is answered when its page is active with a running plan, and the post it is on is switched on with a
 * template (and is within the plan's number of posts). Then, in this order: a reply in public with one of
 * the template's texts picked at random (the commenter mentioned at its start, if the template says so), a
 * like if the post asks for one, and the private message if the template has one.
 *
 * Each comment is a job kept in the database before Facebook hears back, so a restart loses nothing and a
 * notification sent twice is answered once. A job remembers which steps are done, so trying again never
 * repeats one. Facebook busy or "too many calls" → tried again a little later (3 tries in all).
 *
 * The private message follows Facebook's rules for private replies: one per comment, within 7 days, and only
 * to a person: Facebook never lets a Page message another Page, so a comment written as a Page (a page owner
 * switched into one of their Pages on Facebook, a common way to test) gets the public reply and the like, and
 * no message. Before Meta approves pages_messaging, Facebook also delivers only to people with a role on the
 * app. Each job's event says who wrote the comment (this page, another page on Welambot, someone else) and
 * what Facebook answered to the message, with its error code, so a message that did not arrive can be explained.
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
  pageExternalId: string
  commentId: string
  postId: string
  parentId: string | null
  fromId: string | null
}

/** Who wrote a comment: the page itself, another page connected to Welambot, anyone else, or not known. */
export type Author = 'own' | 'page' | 'other' | 'unknown'

/** What became of the private message: none in the template, sent, not for a Page, refused by Facebook. */
export interface MessageOutcome {
  outcome: 'off' | 'sent' | 'page' | 'blocked' | 'failed'
  code?: number
  subcode?: number | null
}

/** Why a comment is not answered (counted, not stored). */
export type Skip = 'own' | 'thread' | 'no_page' | 'page_blocked' | 'no_plan' | 'post_off' | 'over_limit' | 'duplicate'

const MAX_ATTEMPTS = 3
const RETRY_MS = 30_000
/** At most this many jobs at once (each one waits for Facebook). */
const PARALLEL = 4
/** After a restart, jobs younger than this are picked up again; older ones are left (the moment has passed). */
const RESUME_WINDOW_MS = 60 * 60 * 1000

/** The comment changes worth a look in a webhook body: new comments on the page's posts. */
export function commentsIn(body: unknown): NewComment[] {
  const found: NewComment[] = []
  if (!body || typeof body !== 'object') return found
  const { object, entry } = body as { object?: unknown; entry?: unknown }
  if (object !== 'page' || !Array.isArray(entry)) return found
  for (const item of entry.slice(0, 1000)) {
    if (!item || typeof item !== 'object') continue
    const { id, changes } = item as { id?: unknown; changes?: unknown }
    if (typeof id !== 'string' || !Array.isArray(changes)) continue
    for (const change of changes) {
      if (!change || typeof change !== 'object') continue
      const { field, value } = change as { field?: unknown; value?: unknown }
      if (field !== 'feed' || !value || typeof value !== 'object') continue
      const v = value as Record<string, unknown>
      if (v.item !== 'comment' || v.verb !== 'add') continue
      if (typeof v.comment_id !== 'string' || typeof v.post_id !== 'string') continue
      const from = v.from && typeof v.from === 'object' ? (v.from as { id?: unknown }).id : undefined
      found.push({
        pageExternalId: id,
        commentId: v.comment_id,
        postId: v.post_id,
        parentId: typeof v.parent_id === 'string' ? v.parent_id : null,
        fromId: typeof from === 'string' ? from : null,
      })
    }
  }
  return found
}

/** One of the texts, at random. */
export const pickReply = (replies: readonly string[], random: () => number) => replies[Math.min(replies.length - 1, Math.floor(random() * replies.length))] ?? ''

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
        // fromKnown: whether Facebook's notification said who wrote the comment (it may leave it out).
        this.options.record?.('facebook.comment', page?.ownerId ?? null, { pageId: page?.id ?? null, facebookPage: comment.pageExternalId, postId: comment.postId, result, fromKnown: comment.fromId !== null })
      }
    }
    return { jobs, skipped }
  }

  private async consider(comment: NewComment): Promise<{ result: 'job' | Skip; page: Page | null }> {
    const page = await this.options.store.findPageByExternalId('facebook', comment.pageExternalId)
    return { result: await this.decide(comment, page), page }
  }

  private async decide(comment: NewComment, page: Page | null): Promise<'job' | Skip> {
    const { store, now } = this.options
    // The page's own replies (and its admins writing as the page) are never answered: no loops.
    if (comment.fromId && comment.fromId === comment.pageExternalId) return 'own'
    // Only comments on the post itself, not replies inside a comment's thread.
    if (comment.parentId && comment.parentId !== comment.postId) return 'thread'
    if (!page) return 'no_page'
    if (page.status !== 'active') return 'page_blocked'
    const at = now()
    if (!page.plan || page.plan.endsAt <= at) return 'no_plan'
    const setting = await store.findPostSetting(page.id, comment.postId)
    if (!setting?.active || !setting.templateId) return 'post_off'
    if (!(await this.withinLimit(page, setting))) return 'over_limit'
    const job: ReplyJob = {
      id: comment.commentId,
      pageId: page.id,
      postId: comment.postId,
      fromId: comment.fromId,
      status: 'pending',
      attempts: 0,
      replied: false,
      liked: false,
      messaged: false,
      error: null,
      createdAt: at,
      updatedAt: at,
    }
    if (!(await store.addReplyJob(job))) return 'duplicate'
    this.enqueue(job.id)
    return 'job'
  }

  /** A smaller plan than the posts switched on: the earliest switched on keep answering. */
  private async withinLimit(page: Page, setting: PostSetting): Promise<boolean> {
    const limit = page.plan?.postLimit ?? 0
    if (!setting.activatedAt) return true
    return (await this.options.store.countActivatedBefore(page.id, setting.activatedAt)) < limit
  }

  /** Picks up the jobs a restart interrupted. */
  async resume(): Promise<number> {
    const since = new Date(this.options.now().getTime() - RESUME_WINDOW_MS)
    const jobs = await this.options.store.pendingReplyJobs(since, 500)
    for (const job of jobs) this.enqueue(job.id)
    return jobs.length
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
    const { store } = this.options
    const job = await store.findReplyJob(id)
    if (!job || job.status !== 'pending') return
    const page = await store.findPage(job.pageId)
    if (!page) return this.finish(job, 'failed', 'no_page')
    // One page at a time, so a burst of comments reaches Facebook one after another.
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

    const attempts = job.attempts + 1
    await store.updateReplyJob(job.id, { attempts }, now())
    const done = { replied: job.replied, liked: job.liked, messaged: job.messaged }
    const wantsMessage = template.dm && Boolean(template.dmText.trim())
    let author: Author = 'unknown'
    let canReplyPrivately: boolean | null = null
    try {
      // The comment as Facebook has it now: still there, who wrote it, and whether a private reply can go.
      const details = await this.details(graph, job, token)
      if (details === 'gone') return this.finish(job, 'failed', 'comment_gone')
      const fromId = job.fromId ?? details?.fromId ?? null
      canReplyPrivately = details?.canReplyPrivately ?? null
      author = await this.authorOf(fromId, page)
      // The page's own comment, when the notification did not say who wrote it: never answered (no loops).
      if (author === 'own') return this.finish(job, 'failed', 'own_comment', { author })
      if (!done.replied) {
        await this.reply(graph, { ...job, fromId }, token, template)
        done.replied = true
        await store.updateReplyJob(job.id, { replied: true }, now())
      }
      if (setting.autoLike && !done.liked) {
        await graph.like(job.id, token)
        done.liked = true
        await store.updateReplyJob(job.id, { liked: true }, now())
      }
      let message: MessageOutcome = { outcome: wantsMessage ? 'sent' : 'off' }
      if (wantsMessage && !done.messaged) {
        // Facebook never lets a Page message another Page: not tried. Anyone else: tried, and Facebook's answer
        // decides (its can_reply_privately is kept in the event, but it is not trusted to skip the attempt).
        message = author === 'page' ? { outcome: 'page' } : await this.message(graph, page, job, token, template)
        if (message.outcome === 'sent') {
          done.messaged = true
          await store.updateReplyJob(job.id, { messaged: true }, now())
        }
      }
      const note = message.outcome === 'page' ? 'dm_page' : message.outcome === 'blocked' ? 'dm_blocked' : message.outcome === 'failed' ? 'dm_failed' : null
      await this.finish(job, 'done', note, {
        author,
        canReplyPrivately,
        dm: message.outcome,
        dmCode: message.code ?? null,
        dmSubcode: message.subcode ?? null,
        // Private messages need the MESSAGING task on the page for the person who connected it.
        messagingTask: link.tasks.includes('MESSAGING') || link.tasks.includes('MANAGE'),
      })
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      if (error.tokenGone) {
        await this.tokenGone(link)
        return this.finish(job, done.replied ? 'done' : 'failed', 'token_gone', { author })
      }
      if (error.transient && attempts < MAX_ATTEMPTS) {
        log.warn('reply.retry', { job: job.id, page: page.id, code: error.code, attempts })
        this.later(job.id, RETRY_MS * attempts)
        return
      }
      log.warn('reply.failed', { job: job.id, page: page.id, code: error.code, subcode: error.subcode, message: error.message })
      // What was done stays done: a reply that went out is a success even if the like did not.
      return this.finish(job, done.replied ? 'done' : 'failed', `graph_${error.code}`, { author, canReplyPrivately, code: error.code, subcode: error.subcode })
    }
  }

  /** The public reply, with the commenter mentioned first when asked; without the mention if Facebook refuses it. */
  private async reply(graph: Graph, job: ReplyJob, token: string, template: Template): Promise<void> {
    const text = pickReply(template.replies, this.options.random ?? Math.random)
    if (template.tag && job.fromId) {
      try {
        await graph.reply(job.id, token, `@[${job.fromId}] ${text}`)
        return
      } catch (error) {
        // Mentions need the page to allow tagging (and Meta's "Page Mentioning"): the text alone still goes.
        if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      }
    }
    await graph.reply(job.id, token, text)
  }

  /** The comment's details, null when Facebook would not say (the reply still goes), 'gone' when deleted. */
  private async details(graph: Graph, job: ReplyJob, token: string): Promise<GraphComment | null | 'gone'> {
    try {
      return await graph.comment(job.id, token)
    } catch (error) {
      if (!(error instanceof GraphError) || error.tokenGone || error.transient) throw error
      // "Object does not exist": the comment was deleted (or hidden) before it could be answered.
      if (error.code === 100 && error.subcode === 33) return 'gone'
      return null
    }
  }

  /** Who wrote the comment, as far as Welambot can tell (no Facebook call: the pages it knows). */
  private async authorOf(fromId: string | null, page: Page): Promise<Author> {
    if (!fromId) return 'unknown'
    if (fromId === page.externalId) return 'own'
    return (await this.options.store.findPageByExternalId('facebook', fromId)) ? 'page' : 'other'
  }

  /**
   * The one private reply, and Facebook's answer to it. 'blocked': Facebook will not deliver it to this
   * commenter (a Page, or a person whose settings or Messenger block it); 'failed': another refusal, kept with
   * its code. Busy, "too many calls" and a token that no longer works are thrown, for the retry and the reconnect.
   */
  private async message(graph: Graph, page: Page, job: ReplyJob, token: string, template: Template): Promise<MessageOutcome> {
    try {
      await graph.privateReply(page.externalId as string, token, job.id, template.dmText.trim())
      return { outcome: 'sent' }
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

  private async tokenGone(link: PageLink): Promise<void> {
    await this.options.store.savePageLink({ ...link, token: null, problem: 'token_gone', updatedAt: this.options.now() })
    this.options.log.warn('reply.token_gone', { page: link.pageId })
  }

  private async finish(job: ReplyJob, status: 'done' | 'failed', error: string | null, extra: Record<string, unknown> = {}): Promise<void> {
    // The commenter's id was only needed for the mention.
    await this.options.store.updateReplyJob(job.id, { status, error, fromId: null }, this.options.now())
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
