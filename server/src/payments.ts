import type { IncomingMessage } from 'node:http'
import { FASTPAY_APP_MINIMUM, fastpayAppLink, FastpayError, FASTPAY_ORDER_ID, fastpayOrderId, type FastpayPayment, type FastpayWay } from './fastpay.ts'
import { HttpError, RateLimiter, readRaw } from './http.ts'
import { type Context, HOUR, type Kit, MINUTE, signedIn } from './kit.ts'
import type { Logger } from './log.ts'
import { applyPaidOrder, giveOfferBack, takeOfferAgain, tellPlanActive } from './orders.ts'
import { newId } from './security.ts'
import type { Order, OrderPayment } from './types.ts'
import { customerOrderJson } from './views.ts'

/*
 * Paying an order online with FastPay (see fastpay.ts), on FastPay's page or in its app.
 *
 *   1. The customer has an order waiting (POST /v1/my/orders) and asks to pay it (POST /v1/my/orders/:id/pay):
 *      on FastPay's page (the answer: its address) or in its app (?via=app; the answer: the link that opens
 *      the app, and the QR to scan from a computer). Each try gets a new FastPay id, kept on the order first.
 *   2. FastPay brings the customer back from its page to the order's summary on the site; from the app they
 *      come back by themselves. Either way the summary asks the server to check (POST /v1/my/orders/:id/check),
 *      and keeps asking while it waits for the app. FastPay also tells the server of a successful payment (its
 *      IPN, to /v1/fastpay/ipn, the address set in its merchant panel), and the server checks on orders tried
 *      lately by itself (sync, every few minutes from main.ts), for a customer who never comes back.
 *   3. Each time, the server asks FastPay itself about the order's ids; a payment it confirms, in dinars and at
 *      least the order's amount, makes the order paid once: its plan starts (or grows) and its owner is told,
 *      as when an admin marks it paid. Nothing the customer's browser or the IPN says is taken as proof.
 *   4. A customer who does not want to pay cancels the order (POST /v1/my/orders/:id/cancel). FastPay is asked
 *      first, so a payment already made is never cancelled (the order becomes paid instead). One that still
 *      comes afterwards (the FastPay app left open, an old QR) makes it paid after all: the money came.
 *      Cancelled on FastPay's own page (its Cancel button brings the customer back to the summary), the
 *      summary cancels the order the same way (`?from=fastpay`). FastPay tells nothing when a payment in its
 *      app is not made; but when it says the order's newest QR was DECLINED, the customer's own check (the
 *      summary watching) cancels it the same way. The server's own checks leave it be.
 */

/** Tries to pay one order, at most (each gets its own id at FastPay). */
const ATTEMPTS_MAX = 10
/** An IPN's body, at most. */
const NOTICE_LIMIT = 16 * 1024
/** A QR for the app is shown again (no new try) for this long. */
const APP_REUSE_MS = 15 * MINUTE
/** Orders checked by one sync, at most (the newest first). */
const SYNC_BATCH = 50

type Via = 'ipn' | 'return' | 'sync' | 'cancel'

/**
 * Not paid, and a payment for it still counts: waiting, or cancelled by its own customer (who then paid after
 * all). One an admin turned down stays so; a payment that still comes is left to an admin.
 */
const payable = (order: Order) => order.status === 'pending' || (order.status === 'cancelled' && order.cancelledBy === 'customer')

/** What an IPN says (JSON or a form, as FastPay sends it): the FastPay order id it is about. */
function noticeOrderId(raw: Buffer, type: string): string | null {
  const text = raw.toString('utf8').trim()
  let fields: Record<string, unknown> = {}
  if (/json/i.test(type) || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>
    } catch {
      return null
    }
  } else {
    fields = Object.fromEntries(new URLSearchParams(text))
  }
  const id = fields.merchant_order_id ?? fields.order_id
  return typeof id === 'string' && FASTPAY_ORDER_ID.test(id) ? id : null
}

export interface Payments {
  /** Checks with FastPay the orders still waiting that were tried since `since`; how many became paid. */
  sync(since: Date): Promise<number>
}

export function paymentRoutes(kit: Kit, log: Logger): Payments {
  const { store, config, route, audit, event, pageLock, fastpay } = kit
  const startsPerHour = new RateLimiter(20, HOUR)
  const checksPerMinute = new RateLimiter(30, MINUTE)

  /**
   * The order paid through FastPay, once: its plan starts (or grows) and its owner is told. Waiting, or
   * cancelled by its customer and paid after all (the money came). A payment that does not cover it, or one
   * for an order paid, refunded or turned down by an admin, is left for an admin (in the log).
   */
  async function settle(context: Context, order: Order, fastpayId: string, payment: FastpayPayment, via: Via): Promise<Order> {
    return pageLock.run(order.pageId, async () => {
      const current = (await store.findOrder(order.id)) ?? order
      if (!payable(current)) {
        if (current.status !== 'paid' || current.fastpay?.paidId !== fastpayId) {
          event(context, 'error', 'fastpay.paid_not_waiting', { userId: current.userId, details: { orderId: current.id, status: current.status, fastpayId, transactionId: payment.transactionId } })
        }
        return current
      }
      if (payment.currency.toUpperCase() !== 'IQD' || payment.amount < current.amount) {
        event(context, 'error', 'fastpay.amount_mismatch', { userId: current.userId, details: { orderId: current.id, amount: current.amount, received: payment.amount, currency: payment.currency } })
        return current
      }
      const record: OrderPayment = { ...(current.fastpay ?? { attempts: [fastpayId] }), paidId: fastpayId, transactionId: payment.transactionId, payer: payment.payer, app: null }
      const revived = current.status === 'cancelled'
      const paid = await store.updateOrder(current.id, { status: 'paid', paidAt: context.now, method: 'fastpay', fastpay: record, ...(revived ? { cancelledBy: null } : {}) }, context.now, current.status)
      if (!paid) return (await store.findOrder(order.id)) ?? current
      // Cancelled first: its special offer (given back then) is its own again, and its months go on the end of
      // any plan bought since.
      if (revived) await takeOfferAgain(store, paid, context.now)
      const applied = await applyPaidOrder(store, paid, context.now, { extend: revived })
      await audit(context, null, 'order.paid', paid.id, {
        by: 'fastpay',
        via,
        way: fastpayId.startsWith('WQ') ? 'app' : 'web',
        ...(revived ? { from: 'cancelled' } : {}),
        pageId: paid.pageId,
        amount: paid.amount,
        transactionId: payment.transactionId,
        planBefore: applied.before ? { packageId: applied.before.packageId, endsAt: applied.before.endsAt.toISOString() } : null,
        planAfter: applied.page?.plan ? { packageId: applied.page.plan.packageId, endsAt: applied.page.plan.endsAt.toISOString() } : null,
      })
      await tellPlanActive(store, context.log, applied.page, context.now)
      return paid
    })
  }

  /**
   * Asks FastPay about each of the order's ids (the newest first); a confirmed payment settles it. FastPay not
   * answering about one does not stop the others; it is said (thrown) only when none was found paid.
   * `declined`: not paid, and its newest id is a QR FastPay says was declined (in its app).
   */
  async function check(context: Context, order: Order, via: Via): Promise<{ order: Order; declined: boolean }> {
    // Waiting, or cancelled by its customer (a payment may still come): FastPay is asked.
    if (!fastpay || !payable(order)) return { order, declined: false }
    let failure: unknown = null
    let declined = false
    const tries = [...(order.fastpay?.attempts ?? [])].reverse()
    for (const [index, fastpayId] of tries.entries()) {
      try {
        const payment = await fastpay.validate(fastpayId)
        if (payment?.paid) return { order: await settle(context, order, fastpayId, payment, via), declined: false }
        if (index === 0 && fastpayId.startsWith('WQ') && payment?.status.toUpperCase() === 'DECLINED') declined = true
      } catch (error) {
        failure = error
      }
    }
    if (failure) throw failure
    return { order, declined }
  }

  /**
   * Cancels a waiting order as its customer's (under the page's lock): its QR for the app is not offered again,
   * its special offer goes back to the page. `details`: where it was cancelled, said in the log.
   */
  async function cancelWaiting(context: Context, order: Order, details: Record<string, unknown>): Promise<Order> {
    return pageLock.run(order.pageId, async () => {
      const current = await store.findOrder(order.id)
      if (!current) throw new HttpError(404, 'not_found')
      if (current.status === 'cancelled') return current
      if (current.status === 'paid') throw new HttpError(409, 'order_paid')
      if (current.status !== 'pending') throw new HttpError(409, 'order_not_waiting', { extra: { status: current.status } })
      const saved = await store.updateOrder(current.id, { status: 'cancelled', cancelledBy: 'customer', ...(current.fastpay ? { fastpay: { ...current.fastpay, app: null } } : {}) }, context.now, 'pending')
      if (!saved) throw new HttpError(409, 'order_changed')
      await giveOfferBack(store, current, context.now)
      event(context, 'activity', 'order.cancelled', { details: { orderId: current.id, pageId: current.pageId, packageId: current.packageId, amount: current.amount, by: 'customer', ...details } })
      return saved
    })
  }

  const ownOrder = async (context: Context): Promise<Order> => {
    const { user } = signedIn(context)
    const order = context.params.id ? await store.findOrder(context.params.id) : null
    // Someone else's order answers the same as none.
    if (!order || order.userId !== user.id) throw new HttpError(404, 'not_found')
    return order
  }

  /** The app's way in for a QR payment: the link that opens the FastPay app, and the QR to scan. */
  const appAnswer = (app: { id: string; text: string; image: string | null }) => ({ link: fastpayAppLink(app.text, app.id), qr: app.image })

  // ------------------------------------------------------------------ the customer pays an order
  route('POST', '/v1/my/orders/:id/pay', 'customer', async (context) => {
    const { user } = signedIn(context)
    if (!fastpay) throw new HttpError(503, 'payments_off')
    const way: FastpayWay = context.url.searchParams.get('via') === 'app' ? 'app' : 'web'
    const found = await ownOrder(context)
    // Plans paused by an admin (being worked on): no payments until it is back.
    if ((await kit.appSettings()).paused.some((entry) => entry.screen === 'plans')) throw new HttpError(409, 'screen_paused', { extra: { screen: 'plans' } })
    if (found.status !== 'pending') throw new HttpError(409, 'order_not_waiting', { extra: { status: found.status } })
    if (way === 'app') {
      if (found.amount < FASTPAY_APP_MINIMUM) throw new HttpError(409, 'amount_too_low')
      // The same QR again for a while (the summary opened again, the app opened twice): no new try.
      const recent = found.fastpay?.app
      if (recent && context.now.getTime() - recent.at.getTime() < APP_REUSE_MS) return { status: 200, body: appAnswer(recent) }
    }
    const limit = startsPerHour.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    // A new FastPay id for this try, kept on the order before FastPay is asked (so a payment under it is
    // always found); FastPay is then asked outside the page's lock.
    const { order, fastpayId } = await pageLock.run(found.pageId, async () => {
      const current = (await store.findOrder(found.id)) ?? found
      if (current.status !== 'pending') throw new HttpError(409, 'order_not_waiting', { extra: { status: current.status } })
      const attempts = current.fastpay?.attempts ?? []
      if (attempts.length >= ATTEMPTS_MAX) throw new HttpError(409, 'too_many_attempts')
      const id = fastpayOrderId(way)
      const saved = await store.updateOrder(current.id, { fastpay: { ...(current.fastpay ?? { paidId: null, transactionId: null }), attempts: [...attempts, id] } }, context.now, 'pending')
      if (!saved) throw new HttpError(409, 'order_not_waiting')
      return { order: saved, fastpayId: id }
    })
    try {
      if (way === 'app') {
        const qr = await fastpay.qr({ orderId: fastpayId, amount: order.amount })
        const app = { id: fastpayId, text: qr.text, image: qr.image, at: context.now }
        // Kept, to be shown again for a while (unless the order was paid meanwhile).
        await pageLock.run(order.pageId, async () => {
          const current = await store.findOrder(order.id)
          if (current?.status === 'pending' && current.fastpay) await store.updateOrder(current.id, { fastpay: { ...current.fastpay, app } }, context.now, 'pending')
        })
        event(context, 'activity', 'fastpay.started', { details: { orderId: order.id, amount: order.amount, way } })
        return { status: 200, body: appAnswer(app) }
      }
      const back = (outcome: 'done' | 'cancel') => `${config.facebook.siteUrl}/plans/history/${encodeURIComponent(order.id)}?fastpay=${outcome}`
      const page = await fastpay.initiate({
        orderId: fastpayId,
        amount: order.amount,
        item: `Welambot · ${order.months} ${order.months === 1 ? 'month' : 'months'}`,
        successUrl: back('done'),
        cancelUrl: back('cancel'),
      })
      event(context, 'activity', 'fastpay.started', { details: { orderId: order.id, amount: order.amount, way } })
      return { status: 200, body: { url: page.url } }
    } catch (error) {
      event(context, 'error', 'fastpay.start_failed', { details: { orderId: order.id, way, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
      throw new HttpError(502, 'payment_unavailable')
    }
  })

  // ------------------------------------------------------------------ back from FastPay: was it paid?
  route('POST', '/v1/my/orders/:id/check', 'customer', async (context) => {
    const { user } = signedIn(context)
    const limit = checksPerMinute.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    const order = await ownOrder(context)
    let answer: { order: Order; declined: boolean }
    try {
      answer = await check(context, order, 'return')
    } catch (error) {
      event(context, 'error', 'fastpay.check_failed', { details: { orderId: order.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
      throw new HttpError(502, 'payment_unavailable')
    }
    // Its newest QR declined in the FastPay app: cancelled, as if on FastPay's page (the summary is watching).
    if (answer.declined && answer.order.status === 'pending') {
      try {
        return { status: 200, body: { order: customerOrderJson(await cancelWaiting(context, answer.order, { from: 'fastpay', declined: true })) } }
      } catch (error) {
        if (!(error instanceof HttpError)) throw error
        // Changed meanwhile: as it is now.
        const now = await store.findOrder(order.id)
        return { status: 200, body: { order: customerOrderJson(now ?? answer.order) } }
      }
    }
    return { status: 200, body: { order: customerOrderJson(answer.order) } }
  })

  // ------------------------------------------------------------------ the customer cancels an order still waiting
  route('POST', '/v1/my/orders/:id/cancel', 'customer', async (context) => {
    const { user } = signedIn(context)
    const limit = checksPerMinute.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    const found = await ownOrder(context)
    // Cancelled on FastPay's own page (its Cancel button), or here.
    const where = context.url.searchParams.get('from') === 'fastpay' ? { from: 'fastpay' } : {}
    // A second click: cancelled already.
    if (found.status === 'cancelled') return { status: 200, body: { order: customerOrderJson(found) } }
    if (found.status === 'paid') throw new HttpError(409, 'order_paid')
    if (found.status !== 'pending') throw new HttpError(409, 'order_not_waiting', { extra: { status: found.status } })
    // Tried online: FastPay is asked first, so a payment already made is never cancelled (the order is paid).
    if (found.fastpay?.attempts.length) {
      if (!fastpay) throw new HttpError(503, 'payments_off')
      let after: Order
      try {
        after = (await check(context, found, 'cancel')).order
      } catch (error) {
        event(context, 'error', 'fastpay.check_failed', { details: { orderId: found.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
        throw new HttpError(502, 'payment_unavailable')
      }
      if (after.status === 'paid') throw new HttpError(409, 'order_paid')
    }
    return { status: 200, body: { order: customerOrderJson(await cancelWaiting(context, found, where)) } }
  })

  // ------------------------------------------------------------------ FastPay's notice of a payment
  route('POST', '/v1/fastpay/ipn', 'public', async (context) => {
    if (!fastpay) throw new HttpError(503, 'payments_off')
    const fastpayId = noticeOrderId(await readRaw(context.request, NOTICE_LIMIT), context.request.headers['content-type'] ?? '')
    if (!fastpayId) throw new HttpError(400, 'invalid', { field: 'merchant_order_id' })
    const order = await store.findOrderByFastpayId(fastpayId)
    // Not one of ours: said so in the log (nothing changes); the answer is the same as for one of ours.
    if (!order) {
      event(context, 'security', 'fastpay.unknown_order', { status: 200, details: { fastpayId } })
      return { status: 200, body: { ok: true } }
    }
    // In the activity log, so an admin sees FastPay's notices arrive (the address in its merchant panel is right).
    event(context, 'activity', 'fastpay.notice', { userId: order.userId, details: { orderId: order.id, fastpayId } })
    // Already paid under this id (FastPay sending its notice again): nothing to ask.
    if (order.status === 'paid' && order.fastpay?.paidId === fastpayId) return { status: 200, body: { ok: true } }
    try {
      // Only FastPay's own answer counts, never the notice's body.
      const payment = await fastpay.validate(fastpayId)
      if (payment?.paid) await settle(context, order, fastpayId, payment, 'ipn')
    } catch (error) {
      event(context, 'error', 'fastpay.check_failed', { details: { orderId: order.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
      // FastPay sends it again later.
      throw new HttpError(502, 'payment_unavailable')
    }
    return { status: 200, body: { ok: true } }
  })

  // ------------------------------------------------------------------ the server checks by itself
  /** A request-like context for work the server does by itself (the log says "server", from no address). */
  const background = (): Context => ({
    request: null as unknown as IncomingMessage,
    url: new URL('/v1/fastpay/sync', config.facebook.apiUrl),
    params: {},
    ip: '',
    requestId: newId('job'),
    log,
    now: new Date(),
    session: null,
    user: null,
  })

  return {
    async sync(since) {
      if (!fastpay) return 0
      let paid = 0
      for (const order of await store.listWaitingFastpayOrders(since, SYNC_BATCH)) {
        const context = background()
        try {
          if ((await check(context, order, 'sync')).order.status === 'paid') paid += 1
        } catch (error) {
          // FastPay not answering now: the next sync asks again.
          log.warn('fastpay.sync_failed', { orderId: order.id, code: error instanceof FastpayError ? error.code : null })
        }
      }
      return paid
    },
  }
}
