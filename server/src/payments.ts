import { FastpayError, FASTPAY_ORDER_ID, fastpayOrderId, type FastpayPayment } from './fastpay.ts'
import { HttpError, RateLimiter, readRaw } from './http.ts'
import { type Context, HOUR, type Kit, MINUTE, signedIn } from './kit.ts'
import { applyPaidOrder, tellPlanActive } from './orders.ts'
import type { Order } from './types.ts'
import { customerOrderJson } from './views.ts'

/*
 * Paying an order online with FastPay (see fastpay.ts).
 *
 *   1. The customer has an order waiting (POST /v1/my/orders) and asks to pay it: the server asks FastPay for
 *      a payment page under a new FastPay id for the order (kept on it first) and answers with its address.
 *   2. FastPay brings the customer back to the order's summary on the site, which asks the server to check
 *      (POST /v1/my/orders/:id/check); and FastPay tells the server of a successful payment (its IPN, to
 *      /v1/fastpay/ipn, the address set in FastPay's merchant panel).
 *   3. Either way the server asks FastPay itself about the order's ids; a payment it confirms, in dinars and
 *      at least the order's amount, makes the order paid once: its plan starts (or grows) and its owner is
 *      told, as when an admin marks it paid. Nothing the customer's browser or the IPN says is taken as proof.
 */

/** Tries to pay one order, at most (each gets its own id at FastPay). */
const ATTEMPTS_MAX = 10
/** An IPN's body, at most. */
const NOTICE_LIMIT = 16 * 1024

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

export function paymentRoutes(kit: Kit): void {
  const { store, config, route, audit, event, pageLock, fastpay } = kit
  const startsPerHour = new RateLimiter(20, HOUR)
  const checksPerMinute = new RateLimiter(20, MINUTE)

  /**
   * The order paid through FastPay, once, while it waits: its plan starts (or grows) and its owner is told. A
   * payment that does not cover it, or one for an order no longer waiting, is left for an admin (in the log).
   */
  async function settle(context: Context, order: Order, fastpayId: string, payment: FastpayPayment, via: 'ipn' | 'return'): Promise<Order> {
    return pageLock.run(order.pageId, async () => {
      const current = (await store.findOrder(order.id)) ?? order
      if (current.status !== 'pending') {
        if (current.status !== 'paid' || current.fastpay?.paidId !== fastpayId) {
          event(context, 'error', 'fastpay.paid_not_waiting', { userId: current.userId, details: { orderId: current.id, status: current.status, fastpayId, transactionId: payment.transactionId } })
        }
        return current
      }
      if (payment.currency.toUpperCase() !== 'IQD' || payment.amount < current.amount) {
        event(context, 'error', 'fastpay.amount_mismatch', { userId: current.userId, details: { orderId: current.id, amount: current.amount, received: payment.amount, currency: payment.currency } })
        return current
      }
      const paid = await store.updateOrder(
        current.id,
        { status: 'paid', paidAt: context.now, method: 'fastpay', fastpay: { attempts: current.fastpay?.attempts ?? [fastpayId], paidId: fastpayId, transactionId: payment.transactionId } },
        context.now,
        'pending',
      )
      if (!paid) return (await store.findOrder(order.id)) ?? current
      const applied = await applyPaidOrder(store, paid, context.now)
      await audit(context, null, 'order.paid', paid.id, {
        by: 'fastpay',
        via,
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

  /** Asks FastPay about each of the order's ids (the newest first); a confirmed payment settles it. */
  async function check(context: Context, order: Order, via: 'ipn' | 'return'): Promise<Order> {
    if (!fastpay || order.status !== 'pending') return order
    for (const fastpayId of [...(order.fastpay?.attempts ?? [])].reverse()) {
      const payment = await fastpay.validate(fastpayId)
      if (payment?.paid) return settle(context, order, fastpayId, payment, via)
    }
    return order
  }

  const ownOrder = async (context: Context): Promise<Order> => {
    const { user } = signedIn(context)
    const order = context.params.id ? await store.findOrder(context.params.id) : null
    // Someone else's order answers the same as none.
    if (!order || order.userId !== user.id) throw new HttpError(404, 'not_found')
    return order
  }

  // ------------------------------------------------------------------ the customer pays an order
  route('POST', '/v1/my/orders/:id/pay', 'customer', async (context) => {
    const { user } = signedIn(context)
    if (!fastpay) throw new HttpError(503, 'payments_off')
    const limit = startsPerHour.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    const found = await ownOrder(context)
    // Plans paused by an admin (being worked on): no payments until it is back.
    if ((await kit.appSettings()).paused.some((entry) => entry.screen === 'plans')) throw new HttpError(409, 'screen_paused', { extra: { screen: 'plans' } })
    // A new FastPay id for this try, kept on the order before FastPay is asked (so a payment under it is
    // always found); FastPay is then asked outside the page's lock.
    const { order, fastpayId } = await pageLock.run(found.pageId, async () => {
      const current = (await store.findOrder(found.id)) ?? found
      if (current.status !== 'pending') throw new HttpError(409, 'order_not_waiting', { extra: { status: current.status } })
      const attempts = current.fastpay?.attempts ?? []
      if (attempts.length >= ATTEMPTS_MAX) throw new HttpError(409, 'too_many_attempts')
      const id = fastpayOrderId()
      const saved = await store.updateOrder(current.id, { fastpay: { attempts: [...attempts, id], paidId: null, transactionId: null } }, context.now, 'pending')
      if (!saved) throw new HttpError(409, 'order_not_waiting')
      return { order: saved, fastpayId: id }
    })
    const back = (outcome: 'done' | 'cancel') => `${config.facebook.siteUrl}/plans/history/${encodeURIComponent(order.id)}?fastpay=${outcome}`
    try {
      const page = await fastpay.initiate({
        orderId: fastpayId,
        amount: order.amount,
        item: `Welambot · ${order.months} ${order.months === 1 ? 'month' : 'months'}`,
        successUrl: back('done'),
        cancelUrl: back('cancel'),
      })
      event(context, 'activity', 'fastpay.started', { details: { orderId: order.id, amount: order.amount } })
      return { status: 200, body: { url: page.url } }
    } catch (error) {
      event(context, 'error', 'fastpay.start_failed', { details: { orderId: order.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
      throw new HttpError(502, 'payment_unavailable')
    }
  })

  // ------------------------------------------------------------------ back from FastPay: was it paid?
  route('POST', '/v1/my/orders/:id/check', 'customer', async (context) => {
    const { user } = signedIn(context)
    const limit = checksPerMinute.hit(user.id)
    if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    const order = await ownOrder(context)
    try {
      const after = await check(context, order, 'return')
      return { status: 200, body: { order: customerOrderJson(after) } }
    } catch (error) {
      event(context, 'error', 'fastpay.check_failed', { details: { orderId: order.id, code: error instanceof FastpayError ? error.code : null }, message: error instanceof Error ? error.message : String(error) })
      throw new HttpError(502, 'payment_unavailable')
    }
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
}
