import { HttpError, RateLimiter, readJson } from './http.ts'
import { asObject, HOUR, iso, type Kit, onlyFields, signedIn } from './kit.ts'
import { isPackageId } from './packages.ts'
import { currentPrice } from './plans.ts'
import { newId } from './security.ts'
import { PAYMENT_METHODS, type PaymentMethod } from './types.ts'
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

export function customerRoutes(kit: Kit): void {
  const { store, route, event } = kit
  const ordersPerHour = new RateLimiter(10, HOUR)

  route('GET', '/v1/status', 'public', async () => {
    const settings = await kit.appSettings()
    return { status: 200, body: publicAppJson(settings) }
  })

  route('GET', '/v1/notifications', 'customer', async (context) => {
    const { user } = signedIn(context)
    const notices = await store.listNotices({ limit: 50, userId: user.id })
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
    // A page whose plan is still running buys nothing until it ends: nothing is renewed or replaced early.
    if (page.plan && page.plan.endsAt > context.now) throw new HttpError(409, 'plan_running', { extra: { endsAt: iso(page.plan.endsAt) } })
    const packageId = typeof body.packageId === 'string' && isPackageId(body.packageId) ? body.packageId : null
    const pkg = packageId ? await store.findPackage(packageId) : null
    if (!pkg) throw new HttpError(400, 'invalid', { field: 'packageId' })
    if (pkg.id === 'free') throw new HttpError(400, 'free_not_for_sale', { field: 'packageId' })
    if (!(CUSTOMER_METHODS as readonly unknown[]).includes(body.method)) throw new HttpError(400, 'invalid', { field: 'method' })
    const pending = await store.listOrders({ limit: PENDING_MAX, userId: user.id, status: 'pending' })
    if (pending.length >= PENDING_MAX) throw new HttpError(409, 'too_many_pending')

    const order = {
      id: newId('ord'),
      userId: user.id,
      pageId: page.id,
      packageId: pkg.id,
      months: pkg.months,
      amount: currentPrice(pkg, context.now),
      status: 'pending' as const,
      method: body.method as PaymentMethod,
      note: '',
      createdAt: context.now,
      updatedAt: context.now,
      paidAt: null,
      createdBy: user.id,
    }
    await store.createOrder(order)
    event(context, 'activity', 'order.created', { details: { orderId: order.id, pageId: page.id, packageId: pkg.id, amount: order.amount } })
    return { status: 201, body: { order: customerOrderJson(order) } }
  })
}
