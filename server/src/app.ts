import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Config } from './config.ts'
import { clientIp, HttpError, parseCookies, RateLimiter, readJson, Router, sessionCookie, type Reply } from './http.ts'
import type { Logger } from './log.ts'
import { changesForAudit, checkPackageChange, isPackageId, packageJson } from './packages.ts'
import { dummyHash, hashPassword, needsRehash, newId, newToken, normaliseEmail, PASSWORD_MAX, passwordProblem, tokenId, verifyPassword } from './security.ts'
import type { Store, UserPatch } from './store.ts'
import { ROLES, USER_STATUSES, type AuditEntry, type Role, type Session, type User, type UserStatus } from './types.ts'

/*
 * The API. Every request goes through the same steps: security headers; CORS for the site only; for anything
 * that changes data, a check that it comes from the site (not another site posting with the visitor's
 * cookie); a rate limit; the sign-in (if the route needs one) and the role; then the route.
 */

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const BODY_LIMIT = 16 * 1024

/** How long a sign-in lasts: at most `maxAgeMs`, and it ends after `idleMs` without use. */
export const SESSION_RULES: Record<Role, { maxAgeMs: number; idleMs: number }> = {
  super_admin: { maxAgeMs: 12 * HOUR, idleMs: 2 * HOUR },
  user: { maxAgeMs: 30 * DAY, idleMs: 7 * DAY },
}
/** A session's last use is written at most this often. */
const TOUCH_EVERY_MS = 5 * MINUTE

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-site',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex',
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Who may call a route: anyone; anyone, with the sign-in read if there is one; signed in; super admins. */
type Access = 'public' | 'optional' | 'user' | 'super_admin'

interface Context {
  request: IncomingMessage
  url: URL
  params: Record<string, string>
  ip: string
  log: Logger
  now: Date
  session: Session | null
  user: User | null
}

/** A context whose route requires a sign-in. */
interface SignedIn extends Context {
  session: Session
  user: User
}

export interface AppOptions {
  store: Store
  config: Config
  log: Logger
  now?: () => Date
}

export interface App {
  handle(request: IncomingMessage, response: ServerResponse): void
}

const tooMany = (retryAfter: number) => new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, retryAfter)) } })

function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return Array.isArray(value) ? value[0] : value
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'bad_body')
  return value as Record<string, unknown>
}

function onlyFields(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key))
  if (unknown) throw new HttpError(400, 'unknown_field', { field: unknown })
}

function userJson(user: User) {
  return { id: user.id, email: user.email, name: user.name, role: user.role }
}

function adminUserJson(user: User) {
  return {
    ...userJson(user),
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    signsInWith: { password: Boolean(user.passwordHash), facebook: Boolean(user.facebookId) },
  }
}

function auditJson(entry: AuditEntry) {
  return { ...entry, at: entry.at.toISOString() }
}

function wholeParam(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value)) throw new HttpError(400, 'bad_query')
  return Math.min(max, Math.max(min, value))
}

export function createApp({ store, config, log, now = () => new Date() }: AppOptions): App {
  const cookieName = config.cookieSecure ? '__Host-wb_session' : 'wb_session'
  const clearCookie = sessionCookie(cookieName, '', 0, config.cookieSecure)
  const limits = {
    /** Every request, per address. */
    requests: new RateLimiter(600, MINUTE),
    /** Sign-in attempts per address. */
    loginByIp: new RateLimiter(20, 15 * MINUTE),
    /** Wrong passwords per account: after 5, that account waits (whoever is trying). */
    loginByEmail: new RateLimiter(5, 15 * MINUTE),
    passwordChange: new RateLimiter(5, 15 * MINUTE),
  }

  async function audit(context: Context, actorId: string | null, action: string, target: string | null, details: Record<string, unknown> = {}) {
    try {
      await store.addAudit({ id: newId('aud'), at: context.now, actorId, action, target, ip: context.ip, details })
    } catch (error) {
      context.log.error('audit.failed', { action, error })
    }
  }

  /** The sign-in from the cookie, or why there is none. Ends sessions that are too old or idle. */
  async function readSession(cookies: Map<string, string>, at: Date): Promise<{ session: Session; user: User } | 'none' | 'ended'> {
    const token = cookies.get(cookieName)
    if (!token) return 'none'
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return 'ended'
    const id = tokenId(token)
    const session = await store.findSession(id)
    if (!session) return 'ended'
    const user = await store.findUserById(session.userId)
    const rules = user ? SESSION_RULES[user.role] : undefined
    if (!user || !rules || user.status !== 'active' || session.expiresAt <= at || at.getTime() - session.lastSeenAt.getTime() > rules.idleMs) {
      await store.deleteSession(id)
      return 'ended'
    }
    if (at.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) await store.touchSession(id, at)
    return { session, user }
  }

  const router = new Router<Context>()
  const accessOf = new Map<string, Access>()
  const route = (method: string, path: string, access: Access, handler: (context: Context) => Promise<Reply>) => {
    accessOf.set(`${method} ${path}`, access)
    router.add(method, path, handler)
  }
  const signedIn = (context: Context) => context as SignedIn

  // ------------------------------------------------------------------ health
  route('GET', '/health', 'public', async () => {
    const up = await store.ping().catch(() => false)
    return { status: up ? 200 : 503, body: { ok: up, release: config.release, db: up ? 'up' : 'down' } }
  })

  // ------------------------------------------------------------------ packages (public)
  route('GET', '/v1/packages', 'public', async () => {
    const packages = await store.listPackages()
    return { status: 200, body: { packages: packages.map(packageJson) }, headers: { 'Cache-Control': 'public, max-age=30' } }
  })

  // ------------------------------------------------------------------ sign-in
  route('POST', '/v1/auth/login', 'optional', async (context) => {
    const byIp = limits.loginByIp.hit(context.ip)
    if (!byIp.ok) throw tooMany(byIp.retryAfter)
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['email', 'password'])
    const email = normaliseEmail(body.email)
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password || password.length > PASSWORD_MAX) throw new HttpError(400, 'bad_body')
    const locked = limits.loginByEmail.blocked(email)
    if (locked.blocked) throw tooMany(locked.retryAfter)

    const user = await store.findUserByEmail(email)
    let ok = false
    if (user?.passwordHash) ok = await verifyPassword(password, user.passwordHash)
    else await verifyPassword(password, await dummyHash(config.passwordCost))
    if (!ok || !user) {
      limits.loginByEmail.hit(email)
      await audit(context, null, 'auth.login_failed', user?.id ?? null, { email })
      throw new HttpError(401, 'invalid_credentials')
    }
    if (user.status !== 'active') throw new HttpError(403, 'suspended')
    limits.loginByEmail.reset(email)

    // A new session every time (an old cookie on this browser is ended first).
    if (context.session) await store.deleteSession(context.session.id)
    const token = newToken()
    const rules = SESSION_RULES[user.role]
    await store.createSession({
      id: tokenId(token),
      userId: user.id,
      createdAt: context.now,
      expiresAt: new Date(context.now.getTime() + rules.maxAgeMs),
      lastSeenAt: context.now,
      ip: context.ip,
      userAgent: (header(context.request, 'user-agent') ?? '').slice(0, 200),
    })
    const patch: UserPatch = { lastLoginAt: context.now }
    if (user.passwordHash && needsRehash(user.passwordHash, config.passwordCost)) patch.passwordHash = await hashPassword(password, config.passwordCost)
    await store.updateUser(user.id, patch, context.now)
    await audit(context, user.id, 'auth.login', user.id)
    return { status: 200, body: { user: userJson(user) }, cookies: [sessionCookie(cookieName, token, rules.maxAgeMs / 1000, config.cookieSecure)] }
  })

  route('POST', '/v1/auth/logout', 'optional', async (context) => {
    if (context.session && context.user) {
      await store.deleteSession(context.session.id)
      await audit(context, context.user.id, 'auth.logout', context.user.id)
    }
    return { status: 204, cookies: [clearCookie] }
  })

  route('GET', '/v1/auth/me', 'user', async (context) => ({ status: 200, body: { user: userJson(signedIn(context).user) } }))

  route('POST', '/v1/auth/password', 'user', async (context) => {
    const { user, session } = signedIn(context)
    const limit = limits.passwordChange.hit(user.id)
    if (!limit.ok) throw tooMany(limit.retryAfter)
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['current', 'next'])
    const current = typeof body.current === 'string' ? body.current : ''
    const next = typeof body.next === 'string' ? body.next : ''
    if (!user.passwordHash) throw new HttpError(400, 'no_password')
    if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(403, 'wrong_password')
    const problem = passwordProblem(next, user.email)
    if (problem) throw new HttpError(400, problem)
    if (next === current) throw new HttpError(400, 'password_unchanged')
    await store.updateUser(user.id, { passwordHash: await hashPassword(next, config.passwordCost) }, context.now)
    const ended = await store.deleteUserSessions(user.id, session.id)
    await audit(context, user.id, 'auth.password_changed', user.id, { otherSessionsEnded: ended })
    return { status: 204 }
  })

  // ------------------------------------------------------------------ super admin
  route('PATCH', '/v1/admin/packages/:id', 'super_admin', async (context) => {
    const { user } = signedIn(context)
    const id = context.params.id ?? ''
    if (!isPackageId(id)) throw new HttpError(404, 'not_found')
    const current = await store.findPackage(id)
    if (!current) throw new HttpError(404, 'not_found')
    const check = checkPackageChange(current, await readJson(context.request, BODY_LIMIT), context.now)
    if (!check.ok) throw new HttpError(400, check.error, check.field ? { field: check.field } : {})
    if (Object.keys(check.changes).length === 0) return { status: 200, body: { package: packageJson(current) } }
    // At most one package is recommended: recommending this one takes it off the others.
    if (check.changes.recommended === true) await store.clearRecommended(id, user.id, context.now)
    const saved = await store.updatePackage(id, check.changes, user.id, context.now)
    if (!saved) throw new HttpError(404, 'not_found')
    await audit(context, user.id, 'package.updated', id, changesForAudit(check.changes))
    return { status: 200, body: { package: packageJson(saved) } }
  })

  route('GET', '/v1/admin/users', 'super_admin', async (context) => {
    const limit = wholeParam(context.url.searchParams.get('limit'), 50, 1, 100)
    const beforeText = context.url.searchParams.get('before')
    const before = beforeText ? new Date(beforeText) : undefined
    if (before && Number.isNaN(before.getTime())) throw new HttpError(400, 'bad_query')
    const users = await store.listUsers(before ? { limit, before } : { limit })
    const last = users.at(-1)
    return { status: 200, body: { users: users.map(adminUserJson), next: users.length === limit && last ? last.createdAt.toISOString() : null } }
  })

  route('PATCH', '/v1/admin/users/:id', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['role', 'status'])
    const role = body.role
    const status = body.status
    if (role !== undefined && !(ROLES as readonly unknown[]).includes(role)) throw new HttpError(400, 'invalid', { field: 'role' })
    if (status !== undefined && !(USER_STATUSES as readonly unknown[]).includes(status)) throw new HttpError(400, 'invalid', { field: 'status' })
    const target = await store.findUserById(context.params.id ?? '')
    if (!target) throw new HttpError(404, 'not_found')
    // Nobody changes their own role or locks themselves out; another super admin has to.
    if (target.id === admin.id) throw new HttpError(403, 'not_yourself')
    const patch: UserPatch = {}
    if (role !== undefined && role !== target.role) patch.role = role as Role
    if (status !== undefined && status !== target.status) patch.status = status as UserStatus
    if (Object.keys(patch).length === 0) return { status: 200, body: { user: adminUserJson(target) } }
    const losesAdmin = target.role === 'super_admin' && target.status === 'active' && (patch.role === 'user' || patch.status === 'suspended')
    if (losesAdmin && (await store.countActiveSuperAdmins()) <= 1) throw new HttpError(409, 'last_super_admin')
    const saved = await store.updateUser(target.id, patch, context.now)
    if (!saved) throw new HttpError(404, 'not_found')
    // A new role or a suspension takes effect now: the account signs in again.
    const ended = await store.deleteUserSessions(target.id)
    await audit(context, admin.id, 'user.updated', target.id, { ...patch, sessionsEnded: ended })
    return { status: 200, body: { user: adminUserJson(saved) } }
  })

  route('GET', '/v1/admin/audit', 'super_admin', async (context) => {
    const limit = wholeParam(context.url.searchParams.get('limit'), 100, 1, 200)
    const entries = await store.listAudit(limit)
    return { status: 200, body: { entries: entries.map(auditJson) } }
  })

  // ------------------------------------------------------------------ every request
  async function dispatch(request: IncomingMessage, context: Context, allowedOrigin: string | null): Promise<Reply> {
    const method = request.method === 'HEAD' ? 'GET' : (request.method ?? 'GET')
    const found = router.match(method, context.url.pathname)
    if (!found) throw new HttpError(404, 'not_found')
    if ('allowed' in found) throw new HttpError(405, 'method_not_allowed', { headers: { Allow: found.allowed.join(', ') } })

    const cookies = parseCookies(header(request, 'cookie'))
    if (UNSAFE_METHODS.has(method)) {
      // Changes come only from the site itself: browsers say where a request comes from, and other sites
      // cannot post with the visitor's cookie.
      const site = header(request, 'sec-fetch-site')
      if (site && !['same-origin', 'same-site', 'none'].includes(site)) throw new HttpError(403, 'cross_site')
      const origin = header(request, 'origin')
      if (origin ? !allowedOrigin : cookies.has(cookieName)) throw new HttpError(403, 'bad_origin')
    }

    const access = accessOf.get(`${method} ${found.route.path}`) ?? 'public'
    context.params = found.params
    let clear = false
    if (access !== 'public') {
      const signIn = await readSession(cookies, context.now)
      if (typeof signIn === 'object') {
        context.session = signIn.session
        context.user = signIn.user
        context.log = context.log.child({ user: signIn.user.id })
      } else {
        clear = signIn === 'ended'
        if (access === 'user' || access === 'super_admin') {
          throw new HttpError(401, 'signed_out', { headers: clear ? { 'Set-Cookie': clearCookie } : {} })
        }
      }
      if (access === 'super_admin' && context.user?.role !== 'super_admin') throw new HttpError(403, 'forbidden')
    }
    const reply = await found.route.handler(context)
    if (clear && !reply.cookies) reply.cookies = [clearCookie]
    return reply
  }

  function send(response: ServerResponse, reply: Reply, base: Record<string, string>): void {
    const headers: Record<string, string | string[]> = { ...base, ...reply.headers }
    const cookies = [...(reply.cookies ?? []), ...(typeof headers['Set-Cookie'] === 'string' ? [headers['Set-Cookie']] : [])]
    delete headers['Set-Cookie']
    if (cookies.length) headers['Set-Cookie'] = cookies
    if (reply.body === undefined) {
      response.writeHead(reply.status, headers)
      response.end()
      return
    }
    const body = JSON.stringify(reply.body)
    headers['Content-Type'] = 'application/json; charset=utf-8'
    headers['Content-Length'] = String(Buffer.byteLength(body))
    response.writeHead(reply.status, headers)
    response.end(body)
  }

  function handle(request: IncomingMessage, response: ServerResponse): void {
    const started = performance.now()
    const requestId = randomBytes(8).toString('hex')
    const ip = clientIp(request, config.trustProxy)
    const origin = header(request, 'origin')
    const allowedOrigin = origin && config.corsOrigins.includes(origin) ? origin : null
    const base: Record<string, string> = { ...SECURITY_HEADERS, 'X-Request-Id': requestId, Vary: 'Origin' }
    if (allowedOrigin) {
      base['Access-Control-Allow-Origin'] = allowedOrigin
      base['Access-Control-Allow-Credentials'] = 'true'
    }
    let url: URL
    try {
      url = new URL(request.url ?? '/', 'http://api.invalid')
    } catch {
      url = new URL('http://api.invalid/')
    }
    const context: Context = { request, url, params: {}, ip, log: log.child({ request: requestId }), now: now(), session: null, user: null }

    const finish = (reply: Reply) => {
      send(response, reply, base)
      if (url.pathname !== '/health') {
        context.log.info('request', { method: request.method, path: url.pathname, status: reply.status, ms: Math.round(performance.now() - started), ip })
      }
    }

    if (request.method === 'OPTIONS') {
      // The browser asks before a cross-origin change; only the site gets a yes.
      finish({
        status: 204,
        headers: allowedOrigin ? { 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' } : {},
      })
      return
    }

    const general = limits.requests.hit(ip)
    const work: Promise<Reply> = general.ok ? dispatch(request, context, allowedOrigin) : Promise.reject(tooMany(general.retryAfter))
    work
      .catch((error: unknown): Reply => {
        if (error instanceof HttpError) {
          return { status: error.status, body: { error: error.code, ...(error.field ? { field: error.field } : {}) }, headers: error.headers }
        }
        context.log.error('request.failed', { path: url.pathname, error })
        return { status: 500, body: { error: 'internal' } }
      })
      .then(finish)
      .catch((error: unknown) => {
        log.error('response.failed', { error })
        if (!response.headersSent) response.writeHead(500)
        response.end()
      })
  }

  return { handle }
}
