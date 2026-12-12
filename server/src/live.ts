import type { ServerResponse } from 'node:http'

/*
 * Real-time updates for the signed-in app. Each open app holds a short stream (Server-Sent Events) on which the
 * API says, the moment it happens, what changed for its owner: a notice came, a page's plan changed, Welambot
 * turned a page's posts off (its plan ended, it has no plan). The app then asks for what changed (the pulse, the
 * account, that page's posts) as it did once a minute before; the stream carries no data of its own beyond which
 * kind of change and which page.
 *
 * A stream lasts 25 s (under the proxy's 30 s write limit; the browser opens the next one a second later, as the
 * stream asks), and what happened in between is sent again from a short memory: the browser repeats the last
 * event's id (Last-Event-ID; every stream's hello carries one, a mark of the moment it opened, so a browser
 * that has had no event yet has one too), and every event of the last 2 minutes after it comes first. The API is one process, so
 * the streams and that memory live here; a restart simply makes the apps ask once (they do on every new stream).
 */

export type LiveKind = 'notices' | 'account' | 'posts'

export interface LiveEvent {
  id: number
  kind: LiveKind
  pageId: string | null
  at: number
}

export interface LiveOptions {
  /** How long one stream stays open (ms). */
  windowMs?: number
  /** How long events are kept for a stream that comes back (ms), and how many per person. */
  keepMs?: number
  keep?: number
  /** Open streams, per person and in all. Past either, the oldest stream is closed (its app opens a new one). */
  perUser?: number
  total?: number
}

interface Stream {
  userId: string
  response: ServerResponse
  timer: NodeJS.Timeout
}

const DEFAULTS: Required<LiveOptions> = { windowMs: 25_000, keepMs: 120_000, keep: 30, perUser: 6, total: 5000 }

export class LiveHub {
  private readonly options: Required<LiveOptions>
  /** Open streams in the order they opened (the oldest first). */
  private readonly streams = new Set<Stream>()
  private readonly byUser = new Map<string, Set<Stream>>()
  private readonly recent = new Map<string, LiveEvent[]>()
  /** Every event's id grows with time, across restarts too (so a returning stream's id is never ahead of new ones). */
  private last = 0

  constructor(options: LiveOptions = {}) {
    this.options = { ...DEFAULTS, ...options }
  }

  /** How many streams are open (for tests and the status page). */
  get size(): number {
    return this.streams.size
  }

  /** Tells one person's open apps that something changed (and keeps it for a stream that comes back). */
  publish(userId: string, kind: LiveKind, pageId: string | null = null): void {
    const at = Date.now()
    this.last = Math.max(this.last + 1, at * 100)
    const event: LiveEvent = { id: this.last, kind, pageId, at }
    const kept = (this.recent.get(userId) ?? []).filter((old) => at - old.at < this.options.keepMs)
    kept.push(event)
    this.recent.set(userId, kept.slice(-this.options.keep))
    for (const stream of this.byUser.get(userId) ?? []) write(stream.response, event)
    // The memory does not grow with people who are gone: their old events are dropped as new ones come.
    if (this.recent.size > 10_000) this.forgetOld(at)
  }

  /** Tells everyone with an open app (a notice to all). */
  publishAll(kind: LiveKind): void {
    for (const userId of [...this.byUser.keys()]) this.publish(userId, kind)
  }

  /**
   * Opens a stream on `response` for a signed-in person: the stream's headers (the caller's go with them), how
   * soon to come back when it ends, a first `hello`, and the events after `lastId` that are still kept.
   */
  open(userId: string, response: ServerResponse, headers: Record<string, string | string[]>, lastId: number | null): void {
    response.writeHead(200, {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    })
    // Nagle's algorithm would hold a small event back a moment: each is sent at once.
    response.socket?.setNoDelay(true)
    // The hello's id marks this moment (events after it get greater ids): the next stream asks from here.
    const mark = (this.last = Math.max(this.last, Date.now() * 100))
    response.write(`retry: 1000\n\nid: ${mark}\nevent: hello\ndata: {}\n\n`)
    if (lastId !== null) {
      const cutoff = Date.now() - this.options.keepMs
      for (const event of this.recent.get(userId) ?? []) if (event.id > lastId && event.at >= cutoff) write(response, event)
    }

    const stream: Stream = { userId, response, timer: setTimeout(() => this.close(stream), this.options.windowMs) }
    stream.timer.unref?.()
    this.streams.add(stream)
    const mine = this.byUser.get(userId) ?? new Set<Stream>()
    mine.add(stream)
    this.byUser.set(userId, mine)
    response.on('close', () => this.drop(stream))

    // Too many open: the oldest go first (theirs, then anyone's).
    if (mine.size > this.options.perUser) this.close(mine.values().next().value as Stream)
    if (this.streams.size > this.options.total) this.close(this.streams.values().next().value as Stream)
  }

  /** Ends every stream (the API is stopping); the apps come back to the next process. */
  stop(): void {
    for (const stream of [...this.streams]) this.close(stream)
  }

  private close(stream: Stream): void {
    this.drop(stream)
    if (!stream.response.writableEnded) stream.response.end()
  }

  private drop(stream: Stream): void {
    clearTimeout(stream.timer)
    if (!this.streams.delete(stream)) return
    const mine = this.byUser.get(stream.userId)
    mine?.delete(stream)
    if (mine && mine.size === 0) this.byUser.delete(stream.userId)
  }

  private forgetOld(at: number): void {
    for (const [userId, events] of this.recent) {
      const kept = events.filter((event) => at - event.at < this.options.keepMs)
      if (kept.length) this.recent.set(userId, kept)
      else this.recent.delete(userId)
    }
  }
}

function write(response: ServerResponse, event: LiveEvent): void {
  if (response.writableEnded || response.destroyed) return
  response.write(`id: ${event.id}\nevent: ${event.kind}\ndata: ${JSON.stringify({ pageId: event.pageId })}\n\n`)
}

/** The id a returning stream says it last had (the header the browser sends, or `?last=`), or null. */
export function lastEventId(header: string | undefined, query: string | null): number | null {
  const value = (header ?? query ?? '').trim()
  return /^\d{1,16}$/.test(value) ? Number(value) : null
}
