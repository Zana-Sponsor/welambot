import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { adminRoutes } from './admin.ts'
import { backupRoutes } from './backups.ts'
import { facebookReady, type Config } from './config.ts'
import { contentRoutes } from './content.ts'
import { customerRoutes } from './customer.ts'
import { facebookRoutes, type FacebookApi } from './facebook.ts'
import { lastEventId, LiveHub } from './live.ts'
import { createFastpay, type Fastpay } from './fastpay.ts'
import { createGraph, type Graph } from './graph.ts'
import { clientIp, HttpError, parseCookies, RateLimiter, readJson, Router, sessionCookie, type Reply } from './http.ts'
import { type Access, asObject, type Context, DAY, type EventFields, header, HOUR, type Kit, KeyedLock, MINUTE, onlyFields, signedIn } from './kit.ts'
import type { Logger } from './log.ts'
import { packageJson } from './packages.ts'
import { paymentRoutes, type Payments } from './payments.ts'
import { createPusher, isPushKind, type PushPost, type Pusher, pushRoutes } from './push.ts'
import { Replier } from './replies.ts'
import { publicDeviceId } from './devices.ts'
import { createPlanSweep, type PlanSweep } from './sweep.ts'
import { createWeeklyOffers, type WeeklyOffers } from './weekly-offers.ts'
import { BusyError, dummyHash, hashPassword, needsRehash, newId, newToken, normaliseEmail, PASSWORD_MAX, passwordProblem, tokenId, verifyPassword } from './security.ts'
import type { Store, UserPatch } from './store.ts'
import type { AppSettings, EventKind, Package, Role, Session, User } from './types.ts'
import { publicAppJson, selfJson } from './views.ts'

/*
 * The API. Every request goes through the same steps: security headers; CORS for the site only; for anything
 * that changes data, a check that it comes from the site (not another site posting with the visitor's
 * cookie); a rate limit; the sign-in (if the route needs one) and the role; whether the app is open; then
 * the route. Errors and security events go to the log the panel shows; admins' changes to the audit record.
 */

const BODY_LIMIT = 16 * 1024

/** How long a sign-in lasts: at most `maxAgeMs`, and it ends after `idleMs` without use. */
export const SESSION_RULES: Record<Role, { maxAgeMs: number; idleMs: number }> = {
  super_admin: { maxAgeMs: 12 * HOUR, idleMs: 2 * HOUR },
  user: { maxAgeMs: 30 * DAY, idleMs: 7 * DAY },
}
/** A session's last use is written at most this often. */
const TOUCH_EVERY_MS = 5 * MINUTE
/** Whether the app is open is read from the database at most this often (a change in the panel applies at once). */
const SETTINGS_FOR_MS = 5000
/** The packages are read from the database at most this often (an admin's change applies at once). */
const PACKAGES_FOR_MS = 5000
/** Public reads that are not written to the log when they succeed (thousands a minute, nothing to learn). */
const QUIET_PATHS = new Set(['/health', '/v1/packages', '/v1/status', '/v1/auth/session', '/v1/facebook/webhook', '/v1/my/live'])
/** Facebook's notifications come from a few addresses in bursts: they have their own limit (see facebook.ts). */
const OWN_LIMIT_PATHS = new Set(['/v1/facebook/webhook'])
/**
 * Pictures for private messages: Meta fetches them from a few addresses when it delivers messages, so they
 * have their own, larger limit; and a picture served is not worth a line in the log.
 */
const MEDIA_PREFIX = '/v1/media/'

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

/** Refusals worth a line in the security log. */
const SECURITY_CODES = new Set(['too_many_requests', 'cross_site', 'bad_origin', 'forbidden', 'suspended'])

export interface AppOptions {
  store: Store
  config: Config
  log: Logger
  now?: () => Date
  /** Facebook's API; by default the real one once the secrets are set (the tests pass a fake). */
  graph?: Graph | null
  /** FastPay; by default the real one once its keys are set (the tests pass a stand-in). */
  fastpay?: Fastpay | null
  /** Picks among reply texts (the tests fix it). */
  random?: () => number
  /** Sends to the push services (the tests pass a stand-in). */
  pushPost?: PushPost
}

export interface App {
  handle(request: IncomingMessage, response: ServerResponse): void
  /** Answers comments in the background. */
  replier: Replier
  facebook: FacebookApi
  /** Finishes plans that ended: their posts off, their owners told (main.ts runs it every few minutes). */
  sweep: PlanSweep
  /** The weekly offer to pages with no plan running (main.ts runs it with the sweep; it sends on Sundays). */
  weekly: WeeklyOffers
  /** Checks with FastPay the orders tried lately that still wait (main.ts runs it every few minutes). */
  payments: Payments
  /** The apps' real-time streams (main.ts ends them when the API stops). */
  live: LiveHub
  /** Notifications on customers' devices (the plan's notices). */
  push: Pusher
}

/** Notices that change what the app shows of a page's plan: the app reads its account again. */
const ACCOUNT_NOTICES = new Set(['plan_active', 'plan_ended', 'order_cancelled', 'special_offer', 'weekly_offer'])

const tooMany = (retryAfter: number) => new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, retryAfter)) } })

/** The answer while the app is closed, with the message customers see. */
export const appClosed = (settings: AppSettings) => new HttpError(503, 'app_closed', { headers: { 'Retry-After': '300' }, extra: { message: settings.message } })

function errorSummary(error: unknown): { message: string; details: Record<string, unknown> } {
  if (error instanceof Error) {
    const stack = (error.stack ?? '').split('\n').slice(1, 6).map((line) => line.trim())
    return { message: `${error.name}: ${error.message}`.slice(0, 500), details: { stack } }
  }
  return { message: String(error).slice(0, 500), details: {} }
}

export function createApp({ store, config, log, now = () => new Date(), graph: givenGraph, random, fastpay: givenFastpay, pushPost }: AppOptions): App {
  const fastpay = givenFastpay !== undefined ? givenFastpay : config.fastpay ? createFastpay(config.fastpay) : null
  const graph =
    givenGraph !== undefined
      ? givenGraph
      : facebookReady(config.facebook)
        ? createGraph({ appId: config.facebook.appId, appSecret: config.facebook.appSecret, version: config.facebook.graphVersion })
        : null
  /** Replies are written to the console's log as activity (their own limit, like customers' actions). */
  const replyEvents = new RateLimiter(3000, MINUTE)
  const recordReply = (action: string, userId: string | null, details: Record<string, unknown>) => {
    if (!replyEvents.hit('all').ok) return
    store
      .addEvent({ id: newId('evt'), at: now(), kind: 'activity', action, userId, ip: null, path: null, status: null, message: null, requestId: null, details })
      .catch((error: unknown) => log.error('event.failed', { action, error }))
  }
  // Real-time: every notice kept is told at once to the open apps of whom it is for (all of them, for a notice to
  // everyone), whoever made it (the plans, an admin, a special offer); one about a plan makes them read
  // the account again. The store passed in is this process's own, so its method is wrapped here once. The plan's
  // own three (active, 5 days left, ended) and the weekly offer also go to its owner's devices as notifications,
  // in the background.
  const live = new LiveHub()
  const push = createPusher({ store, log: log.child({ part: 'push' }), now, subject: config.facebook.siteUrl, post: pushPost })
  const keepNotice = store.createNotice.bind(store)
  store.createNotice = async (notice) => {
    await keepNotice(notice)
    if (notice.audience === 'all') {
      live.publishAll('notices')
      if (ACCOUNT_NOTICES.has(notice.kind)) live.publishAll('account')
    } else if (notice.userId) {
      live.publish(notice.userId, 'notices', notice.pageId ?? null)
      if (ACCOUNT_NOTICES.has(notice.kind)) live.publish(notice.userId, 'account', notice.pageId ?? null)
      if (isPushKind(notice.kind)) void push.notify(notice)
    }
  }
  /** One lock per buyer (`<page>:<buyer>`) for the replier's sequences: two never interleave. */
  const buyerLock = new KeyedLock()
  const replier = new Replier({ store, graph, facebook: config.facebook, log: log.child({ part: 'replies' }), now, random, record: recordReply, buyerLock })
  const cookieName = config.cookieSecure ? '__Host-wb_session' : 'wb_session'
  const clearCookie = sessionCookie(cookieName, '', 0, config.cookieSecure)
  const limits = {
    /** Every request, per address. */
    requests: new RateLimiter(600, MINUTE),
    /** Pictures served, per address (Meta's fetchers deliver many messages from few addresses). */
    media: new RateLimiter(6000, MINUTE),
    /** Sign-in attempts per address. */
    loginByIp: new RateLimiter(20, 15 * MINUTE),
    /** Wrong passwords per account: after 5, that account waits (whoever is trying). */
    loginByEmail: new RateLimiter(5, 15 * MINUTE),
    passwordChange: new RateLimiter(5, 15 * MINUTE),
  }
  /** Keeps the log readable and the database safe when someone floods the API. */
  const eventLimits = {
    /** The same error or security event from the same place. */
    perKey: new RateLimiter(3, MINUTE),
    /** Errors and security events, all together. */
    noisy: new RateLimiter(240, MINUTE),
    /** Customers' actions, all together. */
    activity: new RateLimiter(3000, MINUTE),
  }

  // ------------------------------------------------------------------ the kit the route modules use
  let settingsCache: { settings: AppSettings; at: number } | null = null
  let packagesCache: { packages: Package[]; at: number } | null = null

  const router = new Router<Context>()
  const accessOf = new Map<string, Access>()

  const pageLock = new KeyedLock()
  // Posts it switches off (a plan that ended, a page with no plan): the owner's open apps read that page's posts again.
  const sweep = createPlanSweep({ store, lock: pageLock, log: log.child({ part: 'plans' }), now, changed: (userId, pageId) => live.publish(userId, 'posts', pageId) })
  // Reads the settings through the kit's short-lived copy (set below), so an admin's switch applies at once.
  const weekly = createWeeklyOffers({ store, lock: pageLock, log: log.child({ part: 'offers' }), now, settings: () => kit.appSettings() })

  const kit: Kit = {
    store,
    config,
    graph,
    fastpay,
    replier,
    live,
    pageLock,
    route(method, path, access, handler) {
      accessOf.set(`${method} ${path}`, access)
      router.add(method, path, handler)
    },
    async audit(context, actorId, action, target, details = {}) {
      try {
        await store.addAudit({ id: newId('aud'), at: context.now, actorId, action, target, ip: context.ip, details })
      } catch (error) {
        context.log.error('audit.failed', { action, error })
      }
    },
    event(context: Context, kind: EventKind, action: string, fields: EventFields = {}) {
      if (kind === 'activity') {
        if (!eventLimits.activity.hit('all').ok) return
      } else {
        const where = kind === 'error' ? context.url.pathname : context.ip
        if (!eventLimits.perKey.hit(`${kind}|${action}|${where}`).ok || !eventLimits.noisy.hit('all').ok) return
      }
      store
        .addEvent({
          id: newId('evt'),
          at: context.now,
          kind,
          action,
          userId: fields.userId === undefined ? (context.user?.id ?? null) : fields.userId,
          ip: context.ip,
          path: context.url.pathname.slice(0, 200),
          status: fields.status ?? null,
          message: fields.message ? fields.message.slice(0, 500) : null,
          requestId: context.requestId,
          // A customer's action carries the device it came from (its public id), for Profile's device history.
          details: kind === 'activity' && context.session ? { device: publicDeviceId(context.session.id), ...(fields.details ?? {}) } : (fields.details ?? {}),
        })
        .catch((error: unknown) => context.log.error('event.failed', { action, error }))
    },
    async appSettings() {
      if (settingsCache && Date.now() - settingsCache.at < SETTINGS_FOR_MS) return settingsCache.settings
      const settings = await store.getAppSettings()
      settingsCache = { settings, at: Date.now() }
      return settings
    },
    rememberAppSettings(settings) {
      settingsCache = { settings, at: Date.now() }
    },
    async packages() {
      if (packagesCache && Date.now() - packagesCache.at < PACKAGES_FOR_MS) return packagesCache.packages
      const packages = await store.listPackages()
      packagesCache = { packages, at: Date.now() }
      return packages
    },
    forgetPackages() {
      packagesCache = null
    },
    async startSession(context, user) {
      // A new session every time (an old cookie on this browser is ended first).
      if (context.session) await store.deleteSession(context.session.id)
      const token = newToken()
      const rules = SESSION_RULES[user.role]
      const session: Session = {
        id: tokenId(token),
        userId: user.id,
        createdAt: context.now,
        expiresAt: new Date(context.now.getTime() + rules.maxAgeMs),
        lastSeenAt: context.now,
        ip: context.ip,
        userAgent: (header(context.request, 'user-agent') ?? '').slice(0, 200),
      }
      await store.createSession(session)
      // What follows in this request (the sign-in's own event) belongs to the new device.
      context.session = session
      return sessionCookie(cookieName, token, rules.maxAgeMs / 1000, config.cookieSecure)
    },
  }
  const { route, audit, event } = kit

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

  // ------------------------------------------------------------------ health
  route('GET', '/health', 'public', async () => {
    const up = await store.ping().catch(() => false)
    // `fastpay`: whether customers can pay online (production, staging), or off until its keys are set.
    return { status: up ? 200 : 503, body: { ok: up, release: config.release, db: up ? 'up' : 'down', fastpay: fastpay ? (config.fastpay?.environment ?? 'on') : 'off' } }
  })

  // ------------------------------------------------------------------ packages (public)
  route('GET', '/v1/packages', 'public', async () => {
    const [packages, settings] = await Promise.all([kit.packages(), kit.appSettings()])
    // Whether the app is open (and which screens are paused) comes with the prices: one request for both.
    const app = publicAppJson(settings)
    return { status: 200, body: { packages: packages.map(packageJson), app }, headers: { 'Cache-Control': 'public, max-age=30' } }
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
    if (locked.blocked) {
      event(context, 'security', 'auth.locked', { userId: null, status: 429, details: { email } })
      throw tooMany(locked.retryAfter)
    }

    const user = await store.findUserByEmail(email)
    let ok = false
    if (user?.passwordHash) ok = await verifyPassword(password, user.passwordHash)
    else await verifyPassword(password, await dummyHash(config.passwordCost))
    if (!ok || !user) {
      limits.loginByEmail.hit(email)
      event(context, 'security', 'auth.login_failed', { userId: user?.id ?? null, status: 401, details: { email } })
      throw new HttpError(401, 'invalid_credentials')
    }
    if (user.status !== 'active') throw new HttpError(403, 'suspended')
    // While the app is closed only super admins sign in.
    if (user.role !== 'super_admin') {
      const settings = await kit.appSettings()
      if (!settings.open) throw appClosed(settings)
    }
    limits.loginByEmail.reset(email)

    const cookie = await kit.startSession(context, user)
    const patch: UserPatch = { lastLoginAt: context.now }
    if (user.passwordHash && needsRehash(user.passwordHash, config.passwordCost)) patch.passwordHash = await hashPassword(password, config.passwordCost)
    await store.updateUser(user.id, patch, context.now)
    if (user.role === 'super_admin') await audit(context, user.id, 'auth.login', user.id)
    else event(context, 'activity', 'auth.login', { userId: user.id })
    return { status: 200, body: { user: selfJson(user) }, cookies: [cookie] }
  })

  route('POST', '/v1/auth/logout', 'optional', async (context) => {
    if (context.session && context.user) {
      await store.deleteSession(context.session.id)
      if (context.user.role === 'super_admin') await audit(context, context.user.id, 'auth.logout', context.user.id)
      else event(context, 'activity', 'auth.logout')
    }
    return { status: 204, cookies: [clearCookie] }
  })

  route('GET', '/v1/auth/me', 'user', async (context) => ({ status: 200, body: { user: selfJson(signedIn(context).user) } }))

  /**
   * The account deleted by its owner, from Profile (after the app asked): its data goes as when Facebook asks for
   * it (facebook.ts `deleteAccount`), this device is signed out with the rest. Not for the admin's account.
   */
  route('POST', '/v1/my/account/delete', 'customer', async (context) => {
    const { user } = signedIn(context)
    if (user.role === 'super_admin') throw new HttpError(403, 'forbidden')
    const gone = await facebook.deleteAccount(context, user)
    await audit(context, null, 'account.deleted', user.id, gone)
    return { status: 204, cookies: [clearCookie] }
  })

  // ------------------------------------------------------------------ real-time
  // The app's stream of changes (live.ts): open while the app is, a new one every 25 seconds.
  route('GET', '/v1/my/live', 'customer', async (context) => {
    const { user } = signedIn(context)
    const last = lastEventId(header(context.request, 'last-event-id'), context.url.searchParams.get('last'))
    return { status: 200, stream: (response, headers) => live.open(user.id, response, headers, last) }
  })

  /** Who is signed in, for pages: null when nobody is (no error in the visitor's console). */
  route('GET', '/v1/auth/session', 'optional', async (context) => ({ status: 200, body: { user: context.user ? selfJson(context.user) : null } }))

  route('POST', '/v1/auth/password', 'user', async (context) => {
    const { user, session } = signedIn(context)
    const limit = limits.passwordChange.hit(user.id)
    if (!limit.ok) throw tooMany(limit.retryAfter)
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['current', 'next'])
    const current = typeof body.current === 'string' ? body.current : ''
    const next = typeof body.next === 'string' ? body.next : ''
    if (!user.passwordHash) throw new HttpError(400, 'no_password')
    if (!(await verifyPassword(current, user.passwordHash))) {
      event(context, 'security', 'auth.password_wrong', { status: 403 })
      throw new HttpError(403, 'wrong_password')
    }
    const problem = passwordProblem(next, user.email)
    if (problem) throw new HttpError(400, problem)
    if (next === current) throw new HttpError(400, 'password_unchanged')
    await store.updateUser(user.id, { passwordHash: await hashPassword(next, config.passwordCost) }, context.now)
    const ended = await store.deleteUserSessions(user.id, session.id)
    if (user.role === 'super_admin') await audit(context, user.id, 'auth.password_changed', user.id, { otherSessionsEnded: ended })
    else event(context, 'activity', 'auth.password_changed', { details: { otherSessionsEnded: ended } })
    return { status: 204 }
  })

  customerRoutes(kit)
  pushRoutes(kit, push)
  contentRoutes(kit)
  const facebook = facebookRoutes(kit)
  adminRoutes(kit)
  backupRoutes(kit)
  const payments = paymentRoutes(kit, log.child({ part: 'fastpay' }))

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
        if (access !== 'optional') throw new HttpError(401, 'signed_out', { headers: clear ? { 'Set-Cookie': clearCookie } : {} })
      }
      if (access === 'super_admin' && context.user?.role !== 'super_admin') throw new HttpError(403, 'forbidden')
      if (access === 'customer' && context.user?.role !== 'super_admin') {
        const settings = await kit.appSettings()
        if (!settings.open) throw appClosed(settings)
      }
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
    if (reply.stream) {
      reply.stream(response, headers)
      return
    }
    if (reply.text !== undefined) {
      headers['Content-Type'] = 'text/plain; charset=utf-8'
      headers['Content-Length'] = String(Buffer.byteLength(reply.text))
      response.writeHead(reply.status, headers)
      response.end(reply.text)
      return
    }
    if (reply.bytes !== undefined) {
      headers['Content-Type'] ??= 'application/octet-stream'
      headers['Content-Length'] = String(reply.bytes.length)
      response.writeHead(reply.status, headers)
      response.end(reply.bytes)
      return
    }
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
    const context: Context = { request, url, params: {}, ip, requestId, log: log.child({ request: requestId }), now: now(), session: null, user: null }

    const media = url.pathname.startsWith(MEDIA_PREFIX)
    const finish = (reply: Reply) => {
      send(response, reply, base)
      if (!(reply.status < 400 && (QUIET_PATHS.has(url.pathname) || media))) {
        // A picture's address is its only key: the log keeps the path without it.
        context.log.info('request', { method: request.method, path: media ? MEDIA_PREFIX : url.pathname, status: reply.status, ms: Math.round(performance.now() - started), ip })
      }
    }

    if (request.method === 'OPTIONS') {
      // The browser asks before a cross-origin change; only the site gets a yes.
      finish({
        status: 204,
        headers: allowedOrigin
          ? { 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' }
          : {},
      })
      return
    }

    const general = OWN_LIMIT_PATHS.has(url.pathname) ? { ok: true, retryAfter: 0 } : media && request.method !== 'POST' ? limits.media.hit(ip) : limits.requests.hit(ip)
    const work: Promise<Reply> = general.ok ? dispatch(request, context, allowedOrigin) : Promise.reject(tooMany(general.retryAfter))
    work
      .catch((error: unknown): Reply => {
        if (error instanceof BusyError) {
          // Too many passwords to check at once (a flood of sign-ins): turned away at once, not queued for ever.
          event(context, 'security', 'refused.busy', { status: 503, details: { method: request.method } })
          return { status: 503, body: { error: 'busy' }, headers: { 'Retry-After': '5' } }
        }
        if (error instanceof HttpError) {
          if (SECURITY_CODES.has(error.code)) event(context, 'security', `refused.${error.code}`, { status: error.status, details: { method: request.method } })
          return { status: error.status, body: { error: error.code, ...(error.field ? { field: error.field } : {}), ...error.extra }, headers: error.headers }
        }
        context.log.error('request.failed', { path: url.pathname, error })
        const summary = errorSummary(error)
        event(context, 'error', 'request.failed', { status: 500, message: summary.message, details: { ...summary.details, method: request.method } })
        return { status: 500, body: { error: 'internal', requestId } }
      })
      .then(finish)
      .catch((error: unknown) => {
        log.error('response.failed', { error })
        if (!response.headersSent) response.writeHead(500)
        response.end()
      })
  }

  return { handle, replier, facebook, sweep, weekly, payments, live, push }
}
