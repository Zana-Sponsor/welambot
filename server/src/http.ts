import type { IncomingMessage, ServerResponse } from 'node:http'

/*
 * Small pieces of HTTP: errors with a status, reading a JSON body within a size limit, cookies, the
 * visitor's address, a rate limiter and a route table. No framework: fewer outside packages, fewer
 * surprises.
 */

/** An error the visitor may see: a status and a short code (never a message from inside the server). */
export class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly headers: Record<string, string>
  readonly field: string | undefined
  /** More for the answer's body (e.g. the message shown while the app is closed). */
  readonly extra: Record<string, unknown>

  constructor(status: number, code: string, options: { headers?: Record<string, string>; field?: string; extra?: Record<string, unknown> } = {}) {
    super(code)
    this.status = status
    this.code = code
    this.headers = options.headers ?? {}
    this.field = options.field
    this.extra = options.extra ?? {}
  }
}

/** Reads a JSON body: only `application/json`, at most `limit` bytes. */
export async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
  const type = request.headers['content-type'] ?? ''
  if (!/^application\/json\s*(;|$)/i.test(type)) throw new HttpError(415, 'json_required')
  const declared = Number(request.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too_large', { headers: { Connection: 'close' } })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const piece = chunk as Buffer
    size += piece.length
    if (size > limit) throw new HttpError(413, 'too_large', { headers: { Connection: 'close' } })
    chunks.push(piece)
  }
  if (size === 0) throw new HttpError(400, 'body_required')
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new HttpError(400, 'bad_json')
  }
}

/** Reads a body as it came (any type), at most `limit` bytes: for checking Facebook's signature on it. */
export async function readRaw(request: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(request.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too_large', { headers: { Connection: 'close' } })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const piece = chunk as Buffer
    size += piece.length
    if (size > limit) throw new HttpError(413, 'too_large', { headers: { Connection: 'close' } })
    chunks.push(piece)
  }
  return Buffer.concat(chunks)
}

/** Reads an `application/x-www-form-urlencoded` body (what Facebook's callbacks send). */
export async function readForm(request: IncomingMessage, limit: number): Promise<URLSearchParams> {
  const type = request.headers['content-type'] ?? ''
  if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(type)) throw new HttpError(415, 'form_required')
  return new URLSearchParams((await readRaw(request, limit)).toString('utf8'))
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>()
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 1) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (name && !cookies.has(name)) cookies.set(name, value)
  }
  return cookies
}

/**
 * A short cookie for one Facebook sign-in (its state), sent only to the callback. SameSite=Lax, as the
 * callback is a visit coming from facebook.com.
 */
export function stateCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return [`${name}=${value}`, 'Path=/v1/auth/facebook', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`, ...(secure ? ['Secure'] : [])].join('; ')
}

/** The sign-in cookie: HttpOnly (no script can read it), SameSite=Strict, Secure on HTTPS. */
export function sessionCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`, ...(secure ? ['Secure'] : [])].join('; ')
}

/** The visitor's address. Behind Caddy, Caddy puts the real one last in X-Forwarded-For. */
export function clientIp(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for']
    const value = Array.isArray(forwarded) ? forwarded.join(',') : forwarded
    const last = value?.split(',').pop()?.trim()
    if (last) return last.slice(0, 64)
  }
  return (request.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '')
}

/**
 * Counts hits per key in fixed windows (in memory: the API runs as one process). `hit` says whether the key
 * is still under its limit and, if not, how many seconds until it may try again.
 *
 * Keys are kept in the order their windows end (a renewed key moves to the end), so old ones are dropped
 * from the front a few at a time: the work per request stays the same however many addresses there are,
 * and past `maxKeys` the oldest go even if their window runs (memory stays bounded under any flood).
 */
export class RateLimiter {
  readonly limit: number
  readonly windowMs: number
  readonly maxKeys: number
  private readonly now: () => number
  private readonly hits = new Map<string, { count: number; resetAt: number }>()

  constructor(limit: number, windowMs: number, now: () => number = Date.now, maxKeys = 200_000) {
    this.limit = limit
    this.windowMs = windowMs
    this.now = now
    this.maxKeys = maxKeys
  }

  private entry(key: string): { count: number; resetAt: number } {
    const now = this.now()
    let entry = this.hits.get(key)
    if (!entry || entry.resetAt <= now) {
      if (entry) this.hits.delete(key)
      entry = { count: 0, resetAt: now + this.windowMs }
      this.hits.set(key, entry)
      this.trim(now)
    }
    return entry
  }

  private trim(now: number): void {
    for (const [key, entry] of this.hits) {
      if (entry.resetAt > now && this.hits.size <= this.maxKeys) break
      this.hits.delete(key)
    }
  }

  /** How many keys are being counted (for tests). */
  get size(): number {
    return this.hits.size
  }

  /** Counts one hit. */
  hit(key: string): { ok: boolean; retryAfter: number } {
    const entry = this.entry(key)
    entry.count += 1
    return { ok: entry.count <= this.limit, retryAfter: Math.ceil((entry.resetAt - this.now()) / 1000) }
  }

  /** Whether the key is already over its limit, without counting a hit. */
  blocked(key: string): { blocked: boolean; retryAfter: number } {
    const entry = this.hits.get(key)
    const now = this.now()
    if (!entry || entry.resetAt <= now) return { blocked: false, retryAfter: 0 }
    return { blocked: entry.count >= this.limit, retryAfter: Math.ceil((entry.resetAt - now) / 1000) }
  }

  reset(key: string): void {
    this.hits.delete(key)
  }

}

export interface Route<C> {
  method: string
  path: string
  handler: (context: C) => Promise<Reply>
}

export interface Reply {
  status: number
  /** Sent as JSON. */
  body?: unknown
  /** Sent as plain text instead (Facebook's webhook check wants its challenge back as it is). */
  text?: string
  /** Sent as they are, with the Content-Type in `headers` (a picture). */
  bytes?: Buffer
  /** A stream that stays open (the app's real-time updates): given the response and the headers to send. */
  stream?: (response: ServerResponse, headers: Record<string, string | string[]>) => void
  headers?: Record<string, string>
  cookies?: string[]
}

/** A redirect (sign-in going to Facebook and back). */
export const redirect = (location: string, cookies?: string[]): Reply => ({ status: 302, headers: { Location: location }, cookies })

interface CompiledRoute<C> extends Route<C> {
  pattern: RegExp
  keys: string[]
}

/** Routes like `/v1/admin/packages/:id`; a request matches one, or gets 404 (no path) or 405 (other method). */
export class Router<C> {
  private readonly routes: CompiledRoute<C>[] = []

  add(method: string, path: string, handler: (context: C) => Promise<Reply>): this {
    const keys: string[] = []
    const source = path.replace(/:([a-z]+)/gi, (_, key: string) => {
      keys.push(key)
      return '([^/]+)'
    })
    this.routes.push({ method, path, handler, pattern: new RegExp(`^${source}$`), keys })
    return this
  }

  match(method: string, pathname: string): { route: Route<C>; params: Record<string, string> } | { allowed: string[] } | null {
    const allowed: string[] = []
    for (const route of this.routes) {
      const found = route.pattern.exec(pathname)
      if (!found) continue
      if (route.method !== method) {
        allowed.push(route.method)
        continue
      }
      const params: Record<string, string> = {}
      route.keys.forEach((key, index) => {
        const raw = found[index + 1] ?? ''
        try {
          params[key] = decodeURIComponent(raw)
        } catch {
          params[key] = raw
        }
      })
      return { route, params }
    }
    return allowed.length ? { allowed } : null
  }
}
