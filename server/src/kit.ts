import type { IncomingMessage } from 'node:http'
import type { Config } from './config.ts'
import type { Graph } from './graph.ts'
import type { Fastpay } from './fastpay.ts'
import { HttpError, type Reply } from './http.ts'
import type { LiveHub } from './live.ts'
import type { Logger } from './log.ts'
import type { Replier } from './replies.ts'
import type { OrderDesk } from './shop.ts'
import type { Store } from './store.ts'
import type { AppSettings, EventKind, Package, Session, User } from './types.ts'

/*
 * What the API's route modules share: the request context, the way routes are declared with who may call
 * them, the audit record, the event log, and small helpers for reading requests.
 */

/**
 * Who may call a route: anyone; anyone, with the sign-in read if there is one; signed in; signed in, and
 * refused while the app is closed (super admins excepted); super admins only.
 */
export type Access = 'public' | 'optional' | 'user' | 'customer' | 'super_admin'

export interface Context {
  request: IncomingMessage
  url: URL
  params: Record<string, string>
  ip: string
  requestId: string
  log: Logger
  now: Date
  session: Session | null
  user: User | null
}

/** A context whose route requires a sign-in. */
export interface SignedIn extends Context {
  session: Session
  user: User
}

export interface EventFields {
  userId?: string | null
  status?: number
  message?: string
  details?: Record<string, unknown>
}

export interface Kit {
  store: Store
  config: Config
  /** Facebook's API, or null until the app secret and the token key are set. */
  graph: Graph | null
  /** FastPay (paying online), or null until its keys are set. */
  fastpay: Fastpay | null
  /** Answers comments in the background (see replies.ts). */
  replier: Replier
  /** Takes buyers through a page's order form in Messenger (see shop.ts). */
  desk: OrderDesk
  /** Tells a person's open apps, at once, that something changed for them (see live.ts). */
  live: LiveHub
  route(method: string, path: string, access: Access, handler: (context: Context) => Promise<Reply>): void
  /** An admin's change, kept in the audit record (400 days). */
  audit(context: Context, actorId: string | null, action: string, target: string | null, details?: Record<string, unknown>): Promise<void>
  /** An error, a customer's action or a security event, kept in the log (90 days); never blocks the request. */
  event(context: Context, kind: EventKind, action: string, fields?: EventFields): void
  /** Whether the app is open (read at most every few seconds). */
  appSettings(): Promise<AppSettings>
  rememberAppSettings(settings: AppSettings): void
  /** The packages (read at most every few seconds); `forgetPackages` after a change. */
  packages(): Promise<Package[]>
  forgetPackages(): void
  /** Signs the user in on this browser: a new session; returns its cookie. */
  startSession(context: Context, user: User): Promise<string>
  /** Changes to one page (its plan, its posts, its orders) happen one at a time, whoever makes them. */
  pageLock: KeyedLock
}

export const signedIn = (context: Context) => context as SignedIn

/**
 * Runs work for the same key one after another (the API is one process), so two changes to one page or
 * order at the same moment cannot overwrite each other.
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>()

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    const result = previous.then(work)
    const tail = result.then(
      () => undefined,
      () => undefined,
    )
    this.tails.set(key, tail)
    try {
      return await result
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key)
    }
  }

  /** Both keys, always taken in the same order (no two requests wait for each other). */
  runBoth<T>(a: string, b: string, work: () => Promise<T>): Promise<T> {
    const [first, second] = a < b ? [a, b] : [b, a]
    return first === second ? this.run(first, work) : this.run(first, () => this.run(second, work))
  }
}

export function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return Array.isArray(value) ? value[0] : value
}

export function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'bad_body')
  return value as Record<string, unknown>
}

export function onlyFields(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key))
  if (unknown) throw new HttpError(400, 'unknown_field', { field: unknown })
}

export function wholeParam(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value)) throw new HttpError(400, 'bad_query')
  return Math.min(max, Math.max(min, value))
}

/** A date from the query (the `before` of a list's next page), or undefined. */
export function dateParam(raw: string | null): Date | undefined {
  if (!raw) return undefined
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) throw new HttpError(400, 'bad_query')
  return date
}

/** One of a fixed set of words from the query, or undefined. */
export function choiceParam<T extends string>(raw: string | null, choices: readonly T[]): T | undefined {
  if (raw === null || raw === '') return undefined
  if (!(choices as readonly string[]).includes(raw)) throw new HttpError(400, 'bad_query')
  return raw as T
}

/** Search text from the query: trimmed, at most 100 characters, or undefined. */
export function searchParam(raw: string | null): string | undefined {
  const q = raw?.trim().slice(0, 100)
  return q ? q : undefined
}

/** A text field of a body: trimmed; `max` characters at most; required unless `optional`. */
export function textField(body: Record<string, unknown>, field: string, { max, optional = false }: { max: number; optional?: boolean }): string | undefined {
  const value = body[field]
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined
    throw new HttpError(400, 'invalid', { field })
  }
  if (typeof value !== 'string') throw new HttpError(400, 'invalid', { field })
  const text = value.trim()
  if ((!text && !optional) || text.length > max) throw new HttpError(400, 'invalid', { field })
  return text || undefined
}

export const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null)

export const MINUTE = 60 * 1000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
