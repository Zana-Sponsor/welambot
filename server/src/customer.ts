import { deviceOf, maskIp, publicDeviceId } from './devices.ts'
import { HttpError, RateLimiter, readJson } from './http.ts'
import { asObject, HOUR, iso, type Kit, onlyFields, signedIn } from './kit.ts'
import { customerNotices } from './notices.ts'
import { isPackageId } from './packages.ts'
import { currentPrice } from './plans.ts'
import { newId } from './security.ts'
import { offerPrice, usableOffer } from './special-offers.ts'
import { PAYMENT_METHODS, type LogEvent, type Order, type PaymentMethod, type Session } from './types.ts'
import { customerNoticeJson, customerOrderJson, pageJson, publicAppJson } from './views.ts'

/*
 * What a customer can do with the API: see whether Welambot is open, read the notices sent to them, see
 * their pages and orders, and order a package for one of their pages (an admin activates it once paid).
 * Every route here closes while the app is closed.
 */

const BODY_LIMIT = 4 * 1024
/** A customer can have this many orders waiting for payment at a time. */
const PENDING_MAX = 5
/** Gifts are only given by admins. */
const CUSTOMER_METHODS = PAYMENT_METHODS.filter((method) => method !== 'gift')

/** A signed-in device as its owner sees it in Profile. */
function deviceJson(session: Session, currentId: string) {
  return {
    id: publicDeviceId(session.id),
    current: session.id === currentId,
    ...deviceOf(session.userAgent),
    ip: maskIp(session.ip),
    createdAt: iso(session.createdAt),
    lastSeenAt: iso(session.lastSeenAt),
  }
}

/**
 * What a customer did, for their own history in Profile: the actions they took (not the replies Welambot
 * sends for them), each with the device it came from and only the details that say what changed.
 */
const ACTIVITY_DETAILS: Record<string, readonly string[]> = {
  'auth.login': ['via'],
  'auth.logout': [],
  'account.created': [],
  'device.signed_out': [],
  'devices.signed_out_others': ['ended'],
  'order.created': ['pageId', 'packageId', 'amount'],
  'post.changed': ['pageId', 'postId', 'field', 'from', 'to', 'source', 'reason'],
  'page.connected': ['pageId'],
  'page.plan_transferred': ['fromPageId', 'toPageId'],
  'template.created': [],
  'template.deleted': [],
}

function customerActivityJson(event: LogEvent) {
  const keep = ACTIVITY_DETAILS[event.action]
  if (!keep) return []
  const details: Record<string, unknown> = {}
  for (const key of keep) if (event.details[key] !== undefined) details[key] = event.details[key]
  return [{ id: event.id, at: iso(event.at), action: event.action, device: typeof event.details.device === 'string' ? event.details.device : null, details }]
}

export function customerRoutes(kit: Kit): void {
  const { store, route, event } = kit
  const ordersPerHour = new RateLimiter(10, HOUR)
  const devicesPerHour = new RateLimiter(30, HOUR)

  // ------------------------------------------------------------------ devices and activity (Profile)
  route('GET', '/v1/my/devices', 'customer', async (context) => {
    const { user, session } = signedIn(context)
    const sessions = await store.listUserSessions(user.id)
    return { status: 200, body: { devices: sessions.map((item) => deviceJson(item, session.id)) } }
  })

  // One other device signed out; this one signs out with /v1/auth/logout.
  route('DELETE', '/v1/my/devices/:id', 'customer', async (context) => {
    const { user, session } = signedIn(context)
    if (!devicesPerHour.hit(user.id).ok) throw new HttpError(429, 'too_many_requests')
    const target = (await store.listUserSessions(user.id)).find((item) => publicDeviceId(item.id) === context.params.id)
    if (!target) throw new HttpError(404, 'not_found')
    if (target.id === session.id) throw new HttpError(400, 'current_device')
    await store.deleteSession(target.id)
    event(context, 'activity', 'device.signed_out')
    return { status: 204 }
  })

  route('POST', '/v1/my/devices/sign-out-others', 'customer', async (context) => {
    const { user, session } = signedIn(context)
    if (!devicesPerHour.hit(user.id).ok) throw new HttpError(429, 'too_many_requests')
    const ended = await store.deleteUserSessions(user.id, session.id)
    event(context, 'activity', 'devices.signed_out_others', { details: { ended } })
    return { status: 200, body: { ended } }
  })

  route('GET', '/v1/my/activity', 'customer', async (context) => {
    const { user } = signedIn(context)
    const events = await store.listEvents({ limit: 100, kind: 'activity', userId: user.id })
    return { status: 200, body: { activity: events.flatMap(customerActivityJson) } }
  })

  // Clears this browser's cached copies of the API's answers (Clear-Site-Data); the sign-in and data stay.
  route('POST', '/v1/my/cache-reset', 'customer', async () => ({ status: 204, headers: { 'Clear-Site-Data': '"cache"' } }))

  route('GET', '/v1/status', 'public', async () => {
    const settings = await kit.appSettings()
    return { status: 200, body: publicAppJson(settings) }
  })

  route('GET', '/v1/notifications', 'customer', async (context) => {
    const { user } = signedIn(context)
    const notices = await customerNotices(store, user.id)
    return { status: 200, body: { notices: notices.map(customerNoticeJson) } }
  })

  route('GET', '/v1/my/pages', 'customer', async (context) => {
    const { user } = signedIn(context)
    const pages = await store.listPages({ limit: 100, ownerId: user.id, now: context.now })
    return { status: 200, body: { pages: pages.map((page) => pageJson(page, context.now)) } }
  })

  route('GET', '/v1/my/orders', 'customer', async (context) => {
    const { user } = signedIn(context)
    const orders = await store.listOrders({ limit: 100, userId: user.id })
    return { status: 200, body: { orders: orders.map(customerOrderJson) } }
  })

  route('POST', '/v1/my/orders', 'customer', async (context) => {
    const { user } = signedIn(context)
    const limit = ordersPerHour.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['pageId', 'packageId', 'method'])
    const page = typeof body.pageId === 'string' ? await store.findPage(body.pageId) : null
    // Someone else's page answers the same as no page.
    if (!page || page.ownerId !== user.id) throw new HttpError(404, 'not_found', { field: 'pageId' })
    if (page.status !== 'active') throw new HttpError(409, 'page_blocked')
    // Plans paused by an admin (being worked on): no orders until it is back.
    if ((await kit.appSettings()).paused.some((entry) => entry.screen === 'plans')) throw new HttpError(409, 'screen_paused', { extra: { screen: 'plans' } })
    const packageId = typeof body.packageId === 'string' && isPackageId(body.packageId) ? body.packageId : null
    const pkg = packageId ? await store.findPackage(packageId) : null
    if (!pkg) throw new HttpError(400, 'invalid', { field: 'packageId' })
    if (pkg.id === 'free') throw new HttpError(400, 'free_not_for_sale', { field: 'packageId' })
    // A package an admin took off sale (it stays for the plans and orders made with it).
    if (!pkg.enabled) throw new HttpError(409, 'package_off', { field: 'packageId' })
    if (!(CUSTOMER_METHODS as readonly unknown[]).includes(body.method)) throw new HttpError(400, 'invalid', { field: 'method' })
    const pending = await store.listOrders({ limit: PENDING_MAX, userId: user.id, status: 'pending' })
    if (pending.length >= PENDING_MAX) throw new HttpError(409, 'too_many_pending')

    const id = newId('ord')
    const running = Boolean(page.plan && page.plan.endsAt > context.now)
    // The page's special offer (an admin's, for this package; or the weekly one, for any paid package), while it
    // lasts: taken once (a second order at the same moment does without it).
    const [sent] = await store.openSpecialOffers([page.id])
    const usable = usableOffer(sent, pkg, context.now)
    const offer = usable ? await store.updateSpecialOffer(usable.id, { status: 'used', orderId: id }, context.now, 'open') : null
    // A page whose plan is still running buys nothing until it ends (nothing is renewed or replaced early),
    // except with its special offer: once paid, its months go on the end of that plan.
    if (running && !offer) throw new HttpError(409, 'plan_running', { extra: { endsAt: iso(page.plan?.endsAt) } })

    const order: Order = {
      id,
      userId: user.id,
      pageId: page.id,
      packageId: pkg.id,
      months: pkg.months,
      // The offer's price as it is worked out now (the weekly one: 10% off today's), else today's.
      amount: (offer && offerPrice(offer, pkg, context.now)) ?? currentPrice(pkg, context.now),
      status: 'pending',
      method: body.method as PaymentMethod,
      note: '',
      createdAt: context.now,
      updatedAt: context.now,
      paidAt: null,
      createdBy: user.id,
      specialOfferId: offer?.id ?? null,
    }
    try {
      await store.createOrder(order)
    } catch (error) {
      // Not ordered: the offer is still there.
      if (offer) await store.updateSpecialOffer(offer.id, { status: 'open', orderId: null }, context.now, 'used')
      throw error
    }
    event(context, 'activity', 'order.created', { details: { orderId: order.id, pageId: page.id, packageId: pkg.id, amount: order.amount, ...(offer ? { specialOfferId: offer.id } : {}) } })
    return { status: 201, body: { order: customerOrderJson(order) } }
  })
}
