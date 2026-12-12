import { FastpayError, REFUND_KEY_MISSING } from './fastpay.ts'
import { HttpError, readJson } from './http.ts'
import {
  asObject,
  choiceParam,
  type Context,
  DAY,
  dateParam,
  iso,
  type Kit,
  onlyFields,
  searchParam,
  signedIn,
  textField,
  wholeParam,
} from './kit.ts'
import { changesForAudit, checkPackageChange, isPackageId, packageJson } from './packages.ts'
import { planNotice, sendNotice } from './notices.ts'
import { applyPaidOrder as applyPaid, giveOfferBack, tellPlanActive } from './orders.ts'
import { currentPrice, grantPlan, planAfterRefund, transferProblem } from './plans.ts'
import { OFFER_NOTE_MAX, offerNotice, specialOfferJson } from './special-offers.ts'
import { hashPassword, newId, normaliseEmail, passwordProblem } from './security.ts'
import { ConflictError, defined, type PagePatch, postChangeDetails, type PostSettingChange, type UserPatch } from './store.ts'
import { addMonths, erbilDay, startOfErbilDay, startOfErbilMonth } from './time.ts'
import {
  EVENT_KINDS,
  ORDER_STATUSES,
  PAGE_STATUSES,
  PAUSABLE_SCREENS,
  PAYMENT_METHODS,
  PLATFORMS,
  ROLES,
  USER_STATUSES,
  type AppSettings,
  type Notice,
  type Order,
  type OrderStatus,
  type Page,
  type PagePlan,
  type PausedScreen,
  type PaymentMethod,
  type Platform,
  type PostChangeSource,
  type SpecialOffer,
  type User,
} from './types.ts'
import { appJson, auditJson, eventJson, nextCursor, noticeJson, orderJson, pageJson, pagesFor, peopleFor, userJson } from './views.ts'

/*
 * Everything a super admin runs: the overview, accounts (create, block, roles, passwords, sign-outs), pages
 * and their plans (activate, remove, move to another page), orders (record, mark paid, cancel, refund),
 * sales, packages and offers, notices to customers, opening and closing the app, and the logs. Every change
 * is checked here whatever the panel already checked, and kept in the audit record with what it changed.
 */

const BODY_LIMIT = 16 * 1024
const NAME_MAX = 100
const PAGE_NAME_MAX = 120
const URL_MAX = 300
const NOTE_MAX = 500
const TITLE_MAX = 120
const NOTICE_MAX = 2000
const APP_MESSAGE_MAX = 500
const SCREEN_MESSAGE_MAX = 300

/** The paused screens as sent: each a known screen once, with a message (may be empty). */
/** A return time may be set up to 30 days ahead; one already past is refused (it would show nothing). */
const PAUSE_UNTIL_MAX_MS = 30 * 24 * 60 * 60 * 1000

function pausedField(value: unknown, now: Date): PausedScreen[] {
  if (!Array.isArray(value) || value.length > PAUSABLE_SCREENS.length) throw new HttpError(400, 'invalid', { field: 'paused' })
  const seen = new Set<string>()
  return value.map((item: unknown) => {
    const entry = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const screen = PAUSABLE_SCREENS.find((name) => name === entry.screen)
    const message = entry.message === undefined ? '' : entry.message
    if (!screen || seen.has(screen) || typeof message !== 'string' || message.trim().length > SCREEN_MESSAGE_MAX) throw new HttpError(400, 'invalid', { field: 'paused' })
    let until: Date | null = null
    if (entry.until !== undefined && entry.until !== null && entry.until !== '') {
      until = typeof entry.until === 'string' && ISO_TIME.test(entry.until) ? new Date(entry.until) : null
      const ahead = until ? until.getTime() - now.getTime() : NaN
      if (!until || !(ahead > 0 && ahead <= PAUSE_UNTIL_MAX_MS)) throw new HttpError(400, 'invalid', { field: 'paused.until' })
    }
    seen.add(screen)
    return { screen, message: message.trim(), until }
  })
}
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/
const QUANTITY_MAX = 12
const PLAN_MONTHS_MAX = 36
const AMOUNT_MAX = 999_999_999
const PHONE = /^\+?[0-9][0-9 ()-]{5,22}$/
const EXTERNAL_ID = /^[A-Za-z0-9._-]{1,64}$/

/** What each order status can become: paid from waiting; cancelled from waiting; refunded once paid. */
const NEXT_STATUS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['refunded'],
  cancelled: [],
  refunded: [],
}

const sum = (orders: readonly Order[]) => ({ count: orders.length, amount: orders.reduce((total, order) => total + order.amount, 0) })

function planForAudit(plan: PagePlan | null) {
  return plan ? { packageId: plan.packageId, startsAt: iso(plan.startsAt), endsAt: iso(plan.endsAt), source: plan.source } : null
}

function choiceField<T extends string>(body: Record<string, unknown>, field: string, choices: readonly T[]): T {
  const value = body[field]
  if (typeof value !== 'string' || !(choices as readonly string[]).includes(value)) throw new HttpError(400, 'invalid', { field })
  return value as T
}

function phoneField(body: Record<string, unknown>): string | null | undefined {
  if (!('phone' in body)) return undefined
  if (body.phone === null || body.phone === '') return null
  if (typeof body.phone !== 'string' || !PHONE.test(body.phone.trim())) throw new HttpError(400, 'invalid', { field: 'phone' })
  return body.phone.trim()
}

/** A link to the page: https only (no other kind of link can reach the panel). */
function urlField(body: Record<string, unknown>): string | null | undefined {
  if (!('url' in body)) return undefined
  if (body.url === null || body.url === '') return null
  if (typeof body.url !== 'string' || body.url.length > URL_MAX) throw new HttpError(400, 'invalid', { field: 'url' })
  let url: URL
  try {
    url = new URL(body.url.trim())
  } catch {
    throw new HttpError(400, 'invalid', { field: 'url' })
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) throw new HttpError(400, 'invalid', { field: 'url' })
  return url.toString()
}

function wholeField(body: Record<string, unknown>, field: string, min: number, max: number): number | undefined {
  if (!(field in body) || body[field] === null) return undefined
  const value = body[field]
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) throw new HttpError(400, 'invalid', { field })
  return value as number
}

function booleanField(body: Record<string, unknown>, field: string): boolean | undefined {
  if (!(field in body)) return undefined
  if (typeof body[field] !== 'boolean') throw new HttpError(400, 'invalid', { field })
  return body[field] as boolean
}

export function adminRoutes(kit: Kit): void {
  const { store, config, route, audit, event, pageLock } = kit

  /** Tells the page's owner their plan is active (an order paid, a plan given or moved to the page). */
  const planActive = (context: Context, page: Page | null) => tellPlanActive(store, context.log, page, context.now)

  /**
   * Each post setting an admin's change turned (replies off when a page is left with no plan), in the log; the
   * owner's open apps read that page's posts again.
   */
  const logChanges = (context: Context, page: Page, changes: readonly PostSettingChange[], source: PostChangeSource) => {
    for (const details of postChangeDetails(changes, source)) event(context, 'activity', 'post.changed', { details })
    if (changes.length) kit.live.publish(page.ownerId, 'posts', page.id)
  }

  const body = async (context: Context, fields: readonly string[]) => {
    const value = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(value, fields)
    return value
  }

  const findUser = async (id: string | undefined): Promise<User> => {
    const user = id ? await store.findUserById(id) : null
    if (!user) throw new HttpError(404, 'not_found')
    return user
  }

  const findPage = async (id: string | undefined): Promise<Page> => {
    const page = id ? await store.findPage(id) : null
    if (!page) throw new HttpError(404, 'not_found')
    return page
  }

  const findPackage = async (raw: unknown, field = 'packageId') => {
    const pkg = typeof raw === 'string' && isPackageId(raw) ? await store.findPackage(raw) : null
    if (!pkg) throw new HttpError(400, 'invalid', { field })
    return pkg
  }

  // ================================================================== overview
  async function sales(now: Date, days: number) {
    const today = startOfErbilDay(now)
    const windowStart = new Date(today.getTime() - (days - 1) * DAY)
    const month = startOfErbilMonth(now)
    const last30 = new Date(today.getTime() - 29 * DAY)
    const last7 = new Date(today.getTime() - 6 * DAY)
    const from = new Date(Math.min(windowStart.getTime(), month.getTime(), last30.getTime()))
    const [paid, all, pending] = await Promise.all([store.paidOrdersSince(from), store.salesTotal(), store.listOrders({ limit: 1000, status: 'pending' })])
    const since = (start: Date) => paid.filter((order) => (order.paidAt as Date) >= start)
    const inWindow = since(windowStart)

    const byDay = new Map<string, Order[]>()
    for (let i = 0; i < days; i += 1) byDay.set(erbilDay(new Date(windowStart.getTime() + i * DAY)), [])
    for (const order of inWindow) byDay.get(erbilDay(order.paidAt as Date))?.push(order)

    const group = <K extends string>(key: (order: Order) => K) => {
      const groups = new Map<K, Order[]>()
      for (const order of inWindow) groups.set(key(order), [...(groups.get(key(order)) ?? []), order])
      return [...groups].map(([id, orders]) => ({ id, ...sum(orders) })).sort((a, b) => b.amount - a.amount || b.count - a.count)
    }

    return {
      days,
      totals: { today: sum(since(today)), last7: sum(since(last7)), last30: sum(since(last30)), thisMonth: sum(since(month)), all },
      byDay: [...byDay].map(([day, orders]) => ({ day, ...sum(orders) })),
      byPackage: group((order) => order.packageId),
      byMethod: group((order) => order.method),
      pending: sum(pending),
    }
  }

  route('GET', '/v1/admin/overview', 'super_admin', async (context) => {
    const now = context.now
    const dayAgo = new Date(now.getTime() - DAY)
    const [settings, dbUp, users, customers, admins, suspended, pages, active, expired, none, blocked, report, errors, security, activity] = await Promise.all([
      kit.appSettings(),
      store.ping().catch(() => false),
      store.countUsers({}),
      store.countUsers({ role: 'user' }),
      store.countUsers({ role: 'super_admin' }),
      store.countUsers({ status: 'suspended' }),
      store.countPages({ now }),
      store.countPages({ plan: 'active', now }),
      store.countPages({ plan: 'expired', now }),
      store.countPages({ plan: 'none', now }),
      store.countPages({ status: 'blocked', now }),
      sales(now, 7),
      store.countEvents('error', dayAgo),
      store.countEvents('security', dayAgo),
      store.countEvents('activity', dayAgo),
    ])
    const memory = process.memoryUsage()
    return {
      status: 200,
      body: {
        app: appJson(settings),
        server: {
          release: config.release,
          db: dbUp ? 'up' : 'down',
          uptimeSeconds: Math.round(process.uptime()),
          memoryMb: Math.round(memory.rss / 1024 / 1024),
          node: process.version,
          time: now.toISOString(),
        },
        users: { total: users, customers, admins, suspended },
        pages: { total: pages, active, expired, none, blocked },
        sales: { ...report.totals, byDay: report.byDay, pending: report.pending },
        logs: { errors24h: errors, security24h: security, activity24h: activity },
      },
    }
  })

  route('GET', '/v1/admin/sales', 'super_admin', async (context) => {
    const days = wholeParam(context.url.searchParams.get('days'), 30, 7, 90)
    return { status: 200, body: await sales(context.now, days) }
  })

  // ================================================================== accounts
  route('GET', '/v1/admin/users', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 50, 1, 100)
    const users = await store.listUsers({
      limit,
      before: dateParam(query.get('before')),
      q: searchParam(query.get('q')),
      role: choiceParam(query.get('role'), ROLES),
      status: choiceParam(query.get('status'), USER_STATUSES),
    })
    return { status: 200, body: { users: users.map(userJson), next: nextCursor(users, limit, (user) => user.createdAt) } }
  })

  route('POST', '/v1/admin/users', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['name', 'email', 'phone', 'role', 'password'])
    const name = textField(input, 'name', { max: NAME_MAX }) as string
    const role = input.role === undefined ? 'user' : choiceField(input, 'role', ROLES)
    let email: string | null = null
    if (input.email !== undefined && input.email !== null && input.email !== '') {
      email = normaliseEmail(input.email)
      if (!email) throw new HttpError(400, 'invalid', { field: 'email' })
    }
    const phone = phoneField(input) ?? null
    let password: string | null = null
    if (input.password !== undefined && input.password !== null && input.password !== '') {
      if (typeof input.password !== 'string') throw new HttpError(400, 'invalid', { field: 'password' })
      password = input.password
    }
    // A super admin signs in with an e-mail and a password; a password needs an e-mail to sign in with.
    if (role === 'super_admin' && !email) throw new HttpError(400, 'email_required', { field: 'email' })
    if (role === 'super_admin' && !password) throw new HttpError(400, 'password_required', { field: 'password' })
    if (password && !email) throw new HttpError(400, 'email_required', { field: 'email' })
    if (password) {
      const problem = passwordProblem(password, email)
      if (problem) throw new HttpError(400, problem, { field: 'password' })
    }
    if (email && (await store.findUserByEmail(email))) throw new HttpError(409, 'email_taken', { field: 'email' })
    const user: User = {
      id: newId('usr'),
      email,
      name,
      role,
      status: 'active',
      passwordHash: password ? await hashPassword(password, config.passwordCost) : null,
      facebookId: null,
      phone,
      createdAt: context.now,
      updatedAt: context.now,
      lastLoginAt: null,
    }
    try {
      await store.createUser(user)
    } catch (error) {
      if (error instanceof ConflictError) throw new HttpError(409, 'email_taken', { field: 'email' })
      throw error
    }
    await audit(context, admin.id, 'user.created', user.id, { name, email, phone, role, withPassword: Boolean(password) })
    return { status: 201, body: { user: userJson(user) } }
  })

  route('GET', '/v1/admin/users/:id', 'super_admin', async (context) => {
    const user = await findUser(context.params.id)
    const [pages, orders] = await Promise.all([store.listPages({ limit: 100, ownerId: user.id, now: context.now }), store.listOrders({ limit: 50, userId: user.id })])
    return {
      status: 200,
      body: {
        user: userJson(user),
        pages: pages.map((page) => pageJson(page, context.now)),
        orders: orders.map(orderJson),
        pageNames: await pagesFor(
          store,
          orders.map((order) => order.pageId),
        ),
      },
    }
  })

  route('PATCH', '/v1/admin/users/:id', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['name', 'phone', 'role', 'status'])
    const target = await findUser(context.params.id)
    const patch: UserPatch = {}
    const name = textField(input, 'name', { max: NAME_MAX, optional: true })
    if ('name' in input && !name) throw new HttpError(400, 'invalid', { field: 'name' })
    if (name !== undefined && name !== target.name) patch.name = name
    const phone = phoneField(input)
    if (phone !== undefined && phone !== target.phone) patch.phone = phone
    if (input.role !== undefined) {
      const role = choiceField(input, 'role', ROLES)
      if (role !== target.role) patch.role = role
    }
    if (input.status !== undefined) {
      const status = choiceField(input, 'status', USER_STATUSES)
      if (status !== target.status) patch.status = status
    }
    // Nobody changes their own role or blocks themselves; another super admin has to.
    if (target.id === admin.id && (patch.role || patch.status)) throw new HttpError(403, 'not_yourself')
    if (Object.keys(patch).length === 0) return { status: 200, body: { user: userJson(target) } }
    const losesAdmin = target.role === 'super_admin' && target.status === 'active' && (patch.role === 'user' || patch.status === 'suspended')
    if (losesAdmin && (await store.countActiveSuperAdmins()) <= 1) throw new HttpError(409, 'last_super_admin')
    if (patch.role === 'super_admin' && !(target.email && target.passwordHash)) throw new HttpError(400, 'admin_needs_password', { field: 'role' })
    const saved = await store.updateUser(target.id, patch, context.now)
    if (!saved) throw new HttpError(404, 'not_found')
    // A new role or a block takes effect now: the account signs in again.
    const ended = patch.role || patch.status ? await store.deleteUserSessions(target.id) : 0
    const action = patch.status === 'suspended' ? 'user.blocked' : patch.status === 'active' ? 'user.unblocked' : patch.role ? 'user.role_changed' : 'user.updated'
    await audit(context, admin.id, action, target.id, { ...patch, sessionsEnded: ended })
    return { status: 200, body: { user: userJson(saved) } }
  })

  route('POST', '/v1/admin/users/:id/password', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['password'])
    const target = await findUser(context.params.id)
    // Super admins change their own passwords (signed in, with the current one): no admin sets another's.
    if (target.role === 'super_admin') throw new HttpError(403, 'not_for_admins')
    if (!target.email) throw new HttpError(400, 'email_required')
    const password = typeof input.password === 'string' ? input.password : ''
    const problem = passwordProblem(password, target.email)
    if (problem) throw new HttpError(400, problem, { field: 'password' })
    await store.updateUser(target.id, { passwordHash: await hashPassword(password, config.passwordCost) }, context.now)
    const ended = await store.deleteUserSessions(target.id)
    await audit(context, admin.id, 'user.password_set', target.id, { sessionsEnded: ended })
    return { status: 204 }
  })

  route('DELETE', '/v1/admin/users/:id/sessions', 'super_admin', async (context) => {
    const { user: admin, session } = signedIn(context)
    const target = await findUser(context.params.id)
    // Signing yourself out everywhere keeps this session.
    const ended = await store.deleteUserSessions(target.id, target.id === admin.id ? session.id : undefined)
    await audit(context, admin.id, 'user.signed_out', target.id, { sessionsEnded: ended })
    return { status: 200, body: { ended } }
  })

  // ================================================================== pages and plans
  route('GET', '/v1/admin/pages', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 50, 1, 100)
    const pages = await store.listPages({
      limit,
      before: dateParam(query.get('before')),
      q: searchParam(query.get('q')),
      ownerId: searchParam(query.get('ownerId')),
      status: choiceParam(query.get('status'), PAGE_STATUSES),
      plan: choiceParam(query.get('plan'), ['active', 'expired', 'none'] as const),
      platform: choiceParam(query.get('platform'), PLATFORMS),
      now: context.now,
    })
    return {
      status: 200,
      body: {
        pages: pages.map((page) => pageJson(page, context.now)),
        next: nextCursor(pages, limit, (page) => page.createdAt),
        people: await peopleFor(
          store,
          pages.map((page) => page.ownerId),
        ),
      },
    }
  })

  route('POST', '/v1/admin/pages', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['ownerId', 'platform', 'name', 'url', 'externalId'])
    const owner = typeof input.ownerId === 'string' ? await store.findUserById(input.ownerId) : null
    if (!owner) throw new HttpError(400, 'invalid', { field: 'ownerId' })
    const platform = choiceField<Platform>(input, 'platform', PLATFORMS)
    const name = textField(input, 'name', { max: PAGE_NAME_MAX }) as string
    const url = urlField(input) ?? null
    const externalId = textField(input, 'externalId', { max: 64, optional: true }) ?? null
    if (externalId && !EXTERNAL_ID.test(externalId)) throw new HttpError(400, 'invalid', { field: 'externalId' })
    const page: Page = {
      id: newId('pag'),
      ownerId: owner.id,
      platform,
      externalId,
      name,
      url,
      status: 'active',
      plan: null,
      freeTrialAt: null,
      createdAt: context.now,
      updatedAt: context.now,
    }
    await store.createPage(page)
    await audit(context, admin.id, 'page.created', page.id, { ownerId: owner.id, platform, name, url })
    return { status: 201, body: { page: pageJson(page, context.now) } }
  })

  route('GET', '/v1/admin/pages/:id', 'super_admin', async (context) => {
    const page = await findPage(context.params.id)
    const [owner, orders, offer] = await Promise.all([store.findUserById(page.ownerId), store.listOrders({ limit: 50, pageId: page.id }), openOffer(page.id, context.now)])
    return {
      status: 200,
      body: { page: pageJson(page, context.now), owner: owner ? userJson(owner) : null, orders: orders.map(orderJson), offer: offer ? specialOfferJson(offer) : null },
    }
  })

  route('PATCH', '/v1/admin/pages/:id', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['name', 'url', 'status', 'ownerId'])
    return pageLock.run(context.params.id ?? '', async () => {
      const page = await findPage(context.params.id)
      const patch: PagePatch = {}
      const name = textField(input, 'name', { max: PAGE_NAME_MAX, optional: true })
      if ('name' in input && !name) throw new HttpError(400, 'invalid', { field: 'name' })
      if (name !== undefined && name !== page.name) patch.name = name
      const url = urlField(input)
      if (url !== undefined && url !== page.url) patch.url = url
      if (input.status !== undefined) {
        const status = choiceField(input, 'status', PAGE_STATUSES)
        if (status !== page.status) patch.status = status
      }
      if (input.ownerId !== undefined) {
        const owner = typeof input.ownerId === 'string' ? await store.findUserById(input.ownerId) : null
        if (!owner) throw new HttpError(400, 'invalid', { field: 'ownerId' })
        if (owner.id !== page.ownerId) patch.ownerId = owner.id
      }
      if (Object.keys(patch).length === 0) return { status: 200, body: { page: pageJson(page, context.now) } }
      const saved = await store.updatePage(page.id, patch, context.now)
      if (!saved) throw new HttpError(404, 'not_found')
      const action = patch.status === 'blocked' ? 'page.blocked' : patch.status === 'active' ? 'page.unblocked' : patch.ownerId ? 'page.owner_changed' : 'page.updated'
      await audit(context, admin.id, action, page.id, { ...patch, ...(patch.ownerId ? { previousOwnerId: page.ownerId } : {}) })
      return { status: 200, body: { page: pageJson(saved, context.now) } }
    })
  })

  route('POST', '/v1/admin/pages/:id/plan', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['packageId', 'months', 'endsAt'])
    const pkg = await findPackage(input.packageId)
    const months = wholeField(input, 'months', 1, PLAN_MONTHS_MAX)
    let endsAt: Date | undefined
    if (input.endsAt !== undefined && input.endsAt !== null) {
      if (months !== undefined) throw new HttpError(400, 'months_or_end_date', { field: 'endsAt' })
      const date = typeof input.endsAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.endsAt) ? new Date(input.endsAt) : null
      if (!date || Number.isNaN(date.getTime()) || date <= context.now || date > addMonths(context.now, PLAN_MONTHS_MAX)) throw new HttpError(400, 'invalid', { field: 'endsAt' })
      endsAt = date
    }
    return pageLock.run(context.params.id ?? '', async () => {
      const page = await findPage(context.params.id)
      // The free plan is counted in days (after the running free plan, if there is one), unless months or a date were given.
      if (pkg.id === 'free' && months === undefined && !endsAt && pkg.days) {
        const running = page.plan?.packageId === 'free' && page.plan.endsAt > context.now ? page.plan.endsAt : context.now
        endsAt = new Date(running.getTime() + pkg.days * DAY)
      }
      const plan = grantPlan(page.plan, { pkg, months: months ?? pkg.months, source: 'admin', orderId: null, now: context.now, ...(endsAt ? { endsAt } : {}) })
      const saved = await store.updatePage(page.id, { plan }, context.now)
      if (!saved) throw new HttpError(404, 'not_found')
      await audit(context, admin.id, 'page.plan_activated', page.id, {
        packageId: pkg.id,
        months: endsAt ? null : (months ?? pkg.months),
        before: planForAudit(page.plan),
        after: planForAudit(plan),
      })
      await planActive(context, saved)
      return { status: 200, body: { page: pageJson(saved, context.now) } }
    })
  })

  route('DELETE', '/v1/admin/pages/:id/plan', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    return pageLock.run(context.params.id ?? '', async () => {
      const page = await findPage(context.params.id)
      if (!page.plan) return { status: 200, body: { page: pageJson(page, context.now) } }
      const saved = await store.updatePage(page.id, { plan: null }, context.now)
      if (!saved) throw new HttpError(404, 'not_found')
      // No plan, no replies: the posts show as off, and why (each keeps its template).
      const stopped = await store.deactivatePosts(page.id, 'no_plan', context.now)
      logChanges(context, page, stopped, 'plan_removed')
      await audit(context, admin.id, 'page.plan_removed', page.id, { before: planForAudit(page.plan), stopped: stopped.length })
      return { status: 200, body: { page: pageJson(saved, context.now) } }
    })
  })

  route('POST', '/v1/admin/pages/:id/transfer', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['toPageId'])
    const fromId = context.params.id ?? ''
    const toId = typeof input.toPageId === 'string' ? input.toPageId : ''
    if (!toId) throw new HttpError(400, 'invalid', { field: 'toPageId' })
    return pageLock.runBoth(fromId, toId, async () => {
      const from = await findPage(fromId)
      const to = await store.findPage(toId)
      if (!to) throw new HttpError(400, 'invalid', { field: 'toPageId' })
      const problem = transferProblem(from, to, context.now)
      if (problem) throw new HttpError(409, problem)
      const plan: PagePlan = { ...(from.plan as PagePlan), source: 'transfer' }
      const savedTo = await store.updatePage(to.id, { plan }, context.now)
      const savedFrom = await store.updatePage(from.id, { plan: null }, context.now)
      if (!savedTo || !savedFrom) throw new HttpError(404, 'not_found')
      // The page it leaves stops answering, as when its owner moves it.
      const stopped = await store.deactivatePosts(from.id, 'no_plan', context.now)
      logChanges(context, from, stopped, 'plan_transferred')
      await audit(context, admin.id, 'page.plan_transferred', from.id, {
        toPageId: to.id,
        fromOwnerId: from.ownerId,
        toOwnerId: to.ownerId,
        plan: planForAudit(plan),
        replaced: planForAudit(to.plan),
        stopped: stopped.length,
      })
      await planActive(context, savedTo)
      return { status: 200, body: { from: pageJson(savedFrom, context.now), to: pageJson(savedTo, context.now) } }
    })
  })

  // ================================================================== special offers to one page
  /** The page's open offer while it lasts (one past its day is no longer offered). */
  async function openOffer(pageId: string, now: Date): Promise<SpecialOffer | null> {
    const [offer] = await store.openSpecialOffers([pageId])
    return offer && offer.endsAt > now ? offer : null
  }

  /** Withdraws an open offer, and the notice that told the customer. */
  async function withdraw(offer: SpecialOffer, now: Date): Promise<boolean> {
    const done = await store.updateSpecialOffer(offer.id, { status: 'cancelled' }, now, 'open')
    if (done && offer.noticeId) await store.deleteNotice(offer.noticeId)
    return Boolean(done)
  }

  route('POST', '/v1/admin/pages/:id/offer', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['packageId', 'price', 'endsAt', 'note'])
    const pkg = await findPackage(input.packageId)
    if (pkg.id === 'free') throw new HttpError(400, 'free_not_for_sale', { field: 'packageId' })
    if (!pkg.enabled) throw new HttpError(409, 'package_off', { field: 'packageId' })
    const price = wholeField(input, 'price', 1, AMOUNT_MAX)
    if (price === undefined) throw new HttpError(400, 'invalid', { field: 'price' })
    if (price >= pkg.price) throw new HttpError(400, 'offer_too_high', { field: 'price' })
    // Until a moment ahead, within a year (the end of the day the admin chose, sent by the console).
    const endsAt = typeof input.endsAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.endsAt) ? new Date(input.endsAt) : null
    if (!endsAt || Number.isNaN(endsAt.getTime()) || endsAt <= context.now || endsAt > addMonths(context.now, 12)) throw new HttpError(400, 'invalid', { field: 'endsAt' })
    const note = textField(input, 'note', { max: OFFER_NOTE_MAX, optional: true }) ?? ''
    return pageLock.run(context.params.id ?? '', async () => {
      const page = await findPage(context.params.id)
      if (page.status !== 'active') throw new HttpError(409, 'page_blocked')
      // One open offer per page: this one replaces the one before.
      const [previous] = await store.openSpecialOffers([page.id])
      if (previous) await withdraw(previous, context.now)
      const offer: SpecialOffer = {
        id: newId('spo'),
        pageId: page.id,
        userId: page.ownerId,
        packageId: pkg.id,
        price,
        percent: null,
        note,
        endsAt,
        status: 'open',
        orderId: null,
        noticeId: null,
        createdAt: context.now,
        createdBy: admin.id,
        updatedAt: context.now,
      }
      const notice = offerNotice(page, offer, context.now)
      offer.noticeId = notice.id
      await store.createSpecialOffer(offer)
      await sendNotice(store, context.log, notice)
      await audit(context, admin.id, 'page.offer_sent', page.id, {
        offerId: offer.id,
        packageId: pkg.id,
        price,
        listPrice: pkg.price,
        endsAt: endsAt.toISOString(),
        replaced: previous?.id ?? null,
      })
      return { status: 201, body: { page: pageJson(page, context.now), offer: specialOfferJson(offer) } }
    })
  })

  route('DELETE', '/v1/admin/pages/:id/offer', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    return pageLock.run(context.params.id ?? '', async () => {
      const page = await findPage(context.params.id)
      const [offer] = await store.openSpecialOffers([page.id])
      if (offer && (await withdraw(offer, context.now))) await audit(context, admin.id, 'page.offer_withdrawn', page.id, { offerId: offer.id })
      return { status: 200, body: { page: pageJson(page, context.now), offer: null } }
    })
  })

  // ================================================================== orders
  route('GET', '/v1/admin/orders', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 50, 1, 100)
    const orders = await store.listOrders({
      limit,
      before: dateParam(query.get('before')),
      status: choiceParam(query.get('status'), ORDER_STATUSES),
      userId: searchParam(query.get('userId')),
      pageId: searchParam(query.get('pageId')),
    })
    const [people, pages] = await Promise.all([
      peopleFor(
        store,
        orders.flatMap((order) => [order.userId, order.createdBy]),
      ),
      pagesFor(
        store,
        orders.map((order) => order.pageId),
      ),
    ])
    return { status: 200, body: { orders: orders.map(orderJson), next: nextCursor(orders, limit, (order) => order.createdAt), people, pages } }
  })

  /** Activates (or adds to) the page's plan for a paid order; returns the page as it is after. */
  const applyPaidOrder = (order: Order, now: Date) => applyPaid(store, order, now)

  route('POST', '/v1/admin/orders', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['pageId', 'packageId', 'quantity', 'amount', 'method', 'note', 'paid'])
    const page = typeof input.pageId === 'string' ? await store.findPage(input.pageId) : null
    if (!page) throw new HttpError(400, 'invalid', { field: 'pageId' })
    const pkg = await findPackage(input.packageId)
    if (pkg.id === 'free') throw new HttpError(400, 'free_not_for_sale', { field: 'packageId' })
    const quantity = wholeField(input, 'quantity', 1, QUANTITY_MAX) ?? 1
    const method = choiceField<PaymentMethod>(input, 'method', PAYMENT_METHODS)
    const amount = wholeField(input, 'amount', 0, AMOUNT_MAX) ?? (method === 'gift' ? 0 : currentPrice(pkg, context.now) * quantity)
    const note = textField(input, 'note', { max: NOTE_MAX, optional: true }) ?? ''
    const paid = booleanField(input, 'paid') ?? false
    return pageLock.run(page.id, async () => {
      const order: Order = {
        id: newId('ord'),
        userId: page.ownerId,
        pageId: page.id,
        packageId: pkg.id,
        months: pkg.months * quantity,
        amount,
        status: paid ? 'paid' : 'pending',
        method,
        note,
        createdAt: context.now,
        updatedAt: context.now,
        paidAt: paid ? context.now : null,
        createdBy: admin.id,
      }
      await store.createOrder(order)
      const applied = paid ? await applyPaidOrder(order, context.now) : { page, before: page.plan }
      await audit(context, admin.id, 'order.created', order.id, {
        pageId: page.id,
        packageId: pkg.id,
        months: order.months,
        amount,
        listPrice: currentPrice(pkg, context.now) * quantity,
        method,
        paid,
        ...(paid ? { planBefore: planForAudit(applied.before), planAfter: planForAudit(applied.page?.plan ?? null) } : {}),
      })
      if (paid) await planActive(context, applied.page)
      return { status: 201, body: { order: orderJson(order), page: applied.page ? pageJson(applied.page, context.now) : null } }
    })
  })

  route('POST', '/v1/admin/orders/:id/status', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['status', 'note', 'toFastpay'])
    const status = choiceField(input, 'status', ORDER_STATUSES)
    const note = textField(input, 'note', { max: NOTE_MAX, optional: true })
    // A refund of an order paid online: the money goes back to the FastPay account that paid (or, without
    // this, only the order is marked, for money given back another way).
    if (input.toFastpay !== undefined && typeof input.toFastpay !== 'boolean') throw new HttpError(400, 'invalid', { field: 'toFastpay' })
    const toFastpay = input.toFastpay === true
    if (toFastpay && status !== 'refunded') throw new HttpError(400, 'invalid', { field: 'toFastpay' })
    const found = context.params.id ? await store.findOrder(context.params.id) : null
    if (!found) throw new HttpError(404, 'not_found')
    return pageLock.run(found.pageId, async () => {
      const order = await store.findOrder(found.id)
      if (!order) throw new HttpError(404, 'not_found')
      if (!NEXT_STATUS[order.status].includes(status)) throw new HttpError(409, 'bad_transition', { extra: { from: order.status, to: status } })
      // Sent back through FastPay first (under the page's lock: a second click finds the order refunded).
      let refundId: string | null = null
      if (toFastpay) {
        const paidWith = order.fastpay
        if (!paidWith?.paidId) throw new HttpError(409, 'not_paid_online')
        // FastPay did not say which account paid: refunded in its merchant panel, then only marked here.
        if (!paidWith.payer) throw new HttpError(409, 'payer_unknown')
        if (!kit.fastpay) throw new HttpError(503, 'payments_off')
        try {
          refundId = (await kit.fastpay.refund({ orderId: paidWith.paidId, payer: paidWith.payer, amount: order.amount })).refundId
        } catch (error) {
          if (error instanceof FastpayError && error.message === REFUND_KEY_MISSING) throw new HttpError(409, 'refund_key_missing')
          event(context, 'error', 'fastpay.refund_failed', { details: { orderId: order.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
          // FastPay's own words, for the admin.
          throw new HttpError(502, 'refund_failed', { extra: { reason: error instanceof FastpayError ? error.message.replace(/^refund refused: /, '') : '' } })
        }
      }
      // Only while it still has the status read above: a second click changes nothing.
      const saved = await store.updateOrder(
        order.id,
        defined({ status, note, paidAt: status === 'paid' ? context.now : undefined, fastpay: toFastpay && order.fastpay ? { ...order.fastpay, refundId } : undefined, cancelledBy: status === 'cancelled' ? ('admin' as const) : undefined }),
        context.now,
        order.status,
      )
      if (!saved) throw new HttpError(409, 'order_changed')
      let page = await store.findPage(order.pageId)
      const planBefore = page?.plan ?? null
      if (status === 'paid') page = (await applyPaidOrder(saved, context.now)).page
      if (status === 'refunded' && page) {
        const plan = planAfterRefund(page.plan, order, context.now)
        if (plan !== 'unchanged') page = await store.updatePage(page.id, { plan }, context.now)
        // A refund that leaves no plan: the posts stop, as when a plan ends (each shows why).
        if (plan === null && page) logChanges(context, page, await store.deactivatePosts(page.id, 'no_plan', context.now), 'plan_refunded')
      }
      if (status === 'paid') await planActive(context, page)
      if (status === 'cancelled' && page) await sendNotice(store, context.log, planNotice('order_cancelled', page, { packageId: order.packageId }, context.now))
      // An order turned down gives its special offer back, while the offer lasts (and no other was sent since).
      if (status === 'cancelled') await giveOfferBack(store, order, context.now)
      await audit(context, admin.id, `order.${status}`, order.id, {
        pageId: order.pageId,
        amount: order.amount,
        from: order.status,
        ...(toFastpay ? { toFastpay: true, refundId } : {}),
        planBefore: planForAudit(planBefore),
        planAfter: planForAudit(page?.plan ?? null),
      })
      return { status: 200, body: { order: orderJson(saved), page: page ? pageJson(page, context.now) : null } }
    })
  })

  // ================================================================== packages, prices and offers
  route('PATCH', '/v1/admin/packages/:id', 'super_admin', async (context) => {
    const { user } = signedIn(context)
    const id = context.params.id ?? ''
    if (!isPackageId(id)) throw new HttpError(404, 'not_found')
    const current = await store.findPackage(id)
    if (!current) throw new HttpError(404, 'not_found')
    const check = checkPackageChange(current, await readJson(context.request, BODY_LIMIT), context.now)
    if (!check.ok) throw new HttpError(400, check.error, check.field ? { field: check.field } : {})
    if (Object.keys(check.changes).length === 0) return { status: 200, body: { package: packageJson(current) } }
    // Something stays on sale: the last paid package customers can buy is not taken off.
    if (check.changes.enabled === false && id !== 'free' && !(await store.listPackages()).some((pkg) => pkg.id !== 'free' && pkg.id !== id && pkg.enabled)) {
      throw new HttpError(409, 'last_package', { field: 'enabled' })
    }
    // At most one package is recommended: recommending this one takes it off the others.
    if (check.changes.recommended === true) await store.clearRecommended(id, user.id, context.now)
    const saved = await store.updatePackage(id, check.changes, user.id, context.now)
    kit.forgetPackages()
    if (!saved) throw new HttpError(404, 'not_found')
    await audit(context, user.id, 'package.updated', id, changesForAudit(check.changes))
    return { status: 200, body: { package: packageJson(saved) } }
  })

  // ================================================================== notices to customers
  route('GET', '/v1/admin/notifications', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 50, 1, 100)
    // The admins' own messages (the app's notices about plans are not listed here).
    const notices = await store.listNotices({ limit, before: dateParam(query.get('before')), kind: 'message' })
    return {
      status: 200,
      body: {
        notices: notices.map(noticeJson),
        next: nextCursor(notices, limit, (notice) => notice.createdAt),
        people: await peopleFor(
          store,
          notices.flatMap((notice) => [notice.userId, notice.createdBy]),
        ),
      },
    }
  })

  route('POST', '/v1/admin/notifications', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['audience', 'userId', 'title', 'body'])
    const audience = choiceField(input, 'audience', ['all', 'user'] as const)
    let userId: string | null = null
    if (audience === 'user') {
      const user = typeof input.userId === 'string' ? await store.findUserById(input.userId) : null
      if (!user) throw new HttpError(400, 'invalid', { field: 'userId' })
      userId = user.id
    } else if (input.userId !== undefined && input.userId !== null) throw new HttpError(400, 'invalid', { field: 'userId' })
    const title = textField(input, 'title', { max: TITLE_MAX }) as string
    const text = textField(input, 'body', { max: NOTICE_MAX }) as string
    const notice: Notice = { id: newId('ntc'), audience, userId, kind: 'message', pageId: null, data: {}, title, body: text, createdAt: context.now, createdBy: admin.id }
    await store.createNotice(notice)
    await audit(context, admin.id, 'notice.sent', notice.id, { audience, userId, title })
    return { status: 201, body: { notice: noticeJson(notice) } }
  })

  route('DELETE', '/v1/admin/notifications/:id', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const id = context.params.id ?? ''
    if (!(await store.deleteNotice(id))) throw new HttpError(404, 'not_found')
    await audit(context, admin.id, 'notice.deleted', id)
    return { status: 204 }
  })

  // ================================================================== opening and closing the app
  route('GET', '/v1/admin/app', 'super_admin', async () => {
    const settings = await kit.appSettings()
    return { status: 200, body: { app: appJson(settings), people: await peopleFor(store, [settings.updatedBy]) } }
  })

  route('PUT', '/v1/admin/app', 'super_admin', async (context) => {
    const { user: admin } = signedIn(context)
    const input = await body(context, ['open', 'message', 'paused', 'instagram', 'weeklyOffers'])
    const open = booleanField(input, 'open')
    if (open === undefined) throw new HttpError(400, 'invalid', { field: 'open' })
    const instagramChoice = booleanField(input, 'instagram')
    const weeklyChoice = booleanField(input, 'weeklyOffers')
    if (input.message !== undefined && typeof input.message !== 'string') throw new HttpError(400, 'invalid', { field: 'message' })
    const message = typeof input.message === 'string' ? input.message.trim() : ''
    if (message.length > APP_MESSAGE_MAX) throw new HttpError(400, 'invalid', { field: 'message' })
    const before = await store.getAppSettings()
    // Left out, the paused screens stay as they are (opening or closing the app does not touch them).
    const paused = input.paused === undefined ? before.paused : pausedField(input.paused, context.now)
    // Left out, whether customers are offered Instagram, and whether the weekly offer goes out, stay as they are.
    const instagram = instagramChoice ?? before.instagram
    const weeklyOffers = weeklyChoice ?? before.weeklyOffers
    const settings: AppSettings = { open, message, paused, instagram, weeklyOffers, updatedAt: context.now, updatedBy: admin.id }
    await store.saveAppSettings(settings)
    kit.rememberAppSettings(settings)
    const signature = (list: readonly PausedScreen[]) => list.map((entry) => `${entry.screen}@${entry.until ? entry.until.getTime() : ''}`).sort().join(',')
    const pausedNow = signature(paused)
    const pausedBefore = signature(before.paused)
    const action =
      open !== before.open
        ? open
          ? 'app.opened'
          : 'app.closed'
        : instagram !== before.instagram
          ? instagram
            ? 'app.instagram_on'
            : 'app.instagram_off'
          : weeklyOffers !== before.weeklyOffers
            ? weeklyOffers
              ? 'app.weekly_offers_on'
              : 'app.weekly_offers_off'
            : pausedNow !== pausedBefore
              ? 'app.screens_changed'
              : 'app.message_changed'
    await audit(context, admin.id, action, 'app', { open, message, paused: paused.map((entry) => entry.screen), instagram, weeklyOffers })
    return { status: 200, body: { app: appJson(settings), people: await peopleFor(store, [admin.id]) } }
  })

  // ================================================================== logs
  route('GET', '/v1/admin/logs', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 100, 1, 200)
    const events = await store.listEvents({ limit, before: dateParam(query.get('before')), kind: choiceParam(query.get('kind'), EVENT_KINDS) })
    return {
      status: 200,
      body: {
        events: events.map(eventJson),
        next: nextCursor(events, limit, (event) => event.at),
        people: await peopleFor(
          store,
          events.map((event) => event.userId),
        ),
      },
    }
  })

  route('GET', '/v1/admin/audit', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const limit = wholeParam(query.get('limit'), 100, 1, 200)
    const entries = await store.listAudit(limit, dateParam(query.get('before')))
    return {
      status: 200,
      body: {
        entries: entries.map(auditJson),
        next: nextCursor(entries, limit, (entry) => entry.at),
        people: await peopleFor(
          store,
          entries.flatMap((entry) => [entry.actorId, entry.target]),
        ),
      },
    }
  })
}
