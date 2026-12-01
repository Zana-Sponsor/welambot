import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { checkFastpayKeys, createFastpay, fastpayAppLink, FastpayError, fastpayOrderId, fastpayWay, isFastpayPage, REFUND_KEY_MISSING } from '../src/fastpay.ts'
import { FakeFastpay } from './fake-fastpay.ts'
import { addUser, call, type Running, signIn, startApp } from './helpers.ts'

const ADMIN = { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' }
const CUSTOMER = { email: 'customer@example.com', password: 'Customer-pass-2026!' }
const OTHER = { email: 'other@example.com', password: 'Other-customer-2026!' }
const DAY = 24 * 60 * 60 * 1000

let app: Running

afterEach(async () => {
  await app.close()
})

/** The app with FastPay stood in (or off), a customer with one page, and their cookies. */
async function setup(fastpay: FakeFastpay | null) {
  app = await startApp({ fastpay })
  await addUser(app.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })
  const customerId = (await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Shilan Ahmad' })).id
  await addUser(app.store, { ...OTHER, role: 'user', name: 'Other' })
  const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
  const page = (await call(app.base, 'POST', '/v1/admin/pages', { cookie: admin, body: { ownerId: customerId, platform: 'facebook', name: 'Shilan Shop' } })).body.page
  const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
  return { admin, customer, page, customerId }
}

const order = async (cookie: string, pageId: string, packageId = 'pro3') =>
  (await call(app.base, 'POST', '/v1/my/orders', { cookie, body: { pageId, packageId, method: 'fastpay' } })).body.order
const pay = (cookie: string, orderId: string) => call(app.base, 'POST', `/v1/my/orders/${orderId}/pay`, { cookie })
const payInApp = (cookie: string, orderId: string) => call(app.base, 'POST', `/v1/my/orders/${orderId}/pay?via=app`, { cookie })
const refund = (cookie: string, orderId: string, toFastpay?: unknown) =>
  call(app.base, 'POST', `/v1/admin/orders/${orderId}/status`, { cookie, body: toFastpay === undefined ? { status: 'refunded' } : { status: 'refunded', toFastpay } })
const check = (cookie: string, orderId: string) => call(app.base, 'POST', `/v1/my/orders/${orderId}/check`, { cookie })
const cancel = (cookie: string, orderId: string) => call(app.base, 'POST', `/v1/my/orders/${orderId}/cancel`, { cookie })
/** FastPay's notice of a payment, as a form (no cookie, no origin: FastPay's server). */
const ipn = (fields: Record<string, string>, json = false) =>
  fetch(`${app.base}/v1/fastpay/ipn`, {
    method: 'POST',
    headers: { 'Content-Type': json ? 'application/json' : 'application/x-www-form-urlencoded' },
    body: json ? JSON.stringify(fields) : new URLSearchParams(fields).toString(),
  })

describe('paying online with FastPay', () => {
  test('off until its keys are set: no payments, and the app is told', async () => {
    const { customer, page } = await setup(null)
    const made = await order(customer, page.id)
    assert.equal((await pay(customer, made.id)).body.error, 'payments_off')
    assert.equal((await call(app.base, 'GET', '/v1/my/state', { cookie: customer })).body.payments.fastpay, false)
    assert.equal((await call(app.base, 'GET', '/health')).body.fastpay, 'off')
    assert.equal((await ipn({ merchant_order_id: 'WB123456789' })).status, 503)
  })

  test('the customer starts paying: a FastPay page for the order’s amount, coming back to its summary on the site', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    assert.equal((await call(app.base, 'GET', '/v1/my/state', { cookie: customer })).body.payments.fastpay, true)
    const made = await order(customer, page.id)
    const started = await pay(customer, made.id)
    assert.equal(started.status, 200, JSON.stringify(started.body))
    const [sent] = fastpay.started
    assert.ok(sent)
    assert.equal(started.body.url, `https://staging-pgw.fast-pay.iq/pay/${sent.orderId}`)
    assert.match(sent.orderId, /^WB[A-Za-z0-9]{22}$/)
    assert.equal(sent.amount, 35000)
    assert.equal(sent.item, 'Welambot · 3 months')
    assert.equal(sent.successUrl, `https://welambot.com/plans/history/${made.id}?fastpay=done`)
    assert.equal(sent.cancelUrl, `https://welambot.com/plans/history/${made.id}?fastpay=cancel`)
    assert.deepEqual((await app.store.findOrder(made.id))?.fastpay, { attempts: [sent.orderId], paidId: null, transactionId: null })
    // Back without paying: still waiting.
    assert.equal((await check(customer, made.id)).body.order.status, 'pending')
    // Not someone else's order.
    const other = await signIn(app.base, OTHER.email, OTHER.password)
    assert.equal((await pay(other, made.id)).status, 404)
    assert.equal((await check(other, made.id)).status, 404)
    // FastPay refusing (wrong keys) or not answering: said plainly, the order still waits.
    fastpay.refuse = true
    assert.equal((await pay(customer, made.id)).body.error, 'payment_unavailable')
    assert.ok((await app.store.listEvents({ limit: 5, kind: 'error' })).some((event) => event.action === 'fastpay.start_failed'))
  })

  test('FastPay’s notice of a payment: checked with FastPay itself, the order paid once, its plan started, its owner told', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    const made = await order(customer, page.id)
    await pay(customer, made.id)
    const fastpayId = fastpay.started[0]?.orderId ?? ''
    // A notice for a payment FastPay does not confirm changes nothing.
    assert.equal((await ipn({ merchant_order_id: fastpayId })).status, 200)
    assert.equal((await app.store.findOrder(made.id))?.status, 'pending')

    fastpay.pay(fastpayId, 35000)
    const told = await ipn({ merchant_order_id: fastpayId, status: 'Success', received_amount: '35000.00' })
    assert.equal(told.status, 200)
    const paid = await app.store.findOrder(made.id)
    assert.equal(paid?.status, 'paid')
    assert.equal(paid?.method, 'fastpay')
    assert.equal(paid?.fastpay?.paidId, fastpayId)
    assert.equal(paid?.fastpay?.transactionId, `GW${fastpayId.slice(-8).toUpperCase()}`)
    const plan = (await app.store.findPage(page.id))?.plan
    assert.equal(plan?.packageId, 'pro3')
    assert.equal(plan?.orderId, made.id)
    assert.equal(plan?.endsAt.toISOString(), '2027-02-28T10:00:00.000Z')
    const notices = await app.store.listNotices({ limit: 10, userId: paid?.userId, kind: 'plan_active' })
    assert.equal(notices.length, 1)
    const audit = (await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')
    assert.ok((await app.store.listEvents({ limit: 10, kind: 'activity' })).some((event) => event.action === 'fastpay.notice' && event.details.orderId === made.id), 'the notice is in the activity log')
    assert.equal(audit?.actorId, null)
    assert.equal(audit?.details.by, 'fastpay')
    assert.equal(audit?.details.via, 'ipn')

    // The same notice again (as JSON this time): nothing more happens.
    assert.equal((await ipn({ merchant_order_id: fastpayId }, true)).status, 200)
    assert.equal((await app.store.listNotices({ limit: 10, userId: paid?.userId, kind: 'plan_active' })).length, 1)
    assert.equal((await app.store.findPage(page.id))?.plan?.endsAt.toISOString(), '2027-02-28T10:00:00.000Z')
    // The customer sees it paid.
    assert.equal((await check(customer, made.id)).body.order.status, 'paid')

    // Not one of ours, or not a FastPay id at all.
    assert.equal((await ipn({ merchant_order_id: 'WBnotours12345' })).status, 200)
    assert.ok((await app.store.listEvents({ limit: 5, kind: 'security' })).some((event) => event.action === 'fastpay.unknown_order'))
    assert.equal((await ipn({ merchant_order_id: 'x' })).status, 400)
    assert.equal((await ipn({ hello: 'there' })).status, 400)
  })

  test('back on the site first: the customer’s return checks every try; too little, or an order turned down, is left to an admin', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    const made = await order(customer, page.id, 'basic')
    await pay(customer, made.id)
    await pay(customer, made.id)
    const [first, second] = fastpay.started.map((sent) => sent.orderId)
    assert.ok(first && second && first !== second)
    // Paid on the first page (an older tab): the return finds it.
    fastpay.pay(first, 15000)
    const back = await check(customer, made.id)
    assert.equal(back.body.order.status, 'paid')
    assert.equal((await app.store.findOrder(made.id))?.fastpay?.paidId, first)
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')?.details.via, 'return')

    // Less than the order's amount: not paid; said in the log.
    app.clock.advance(31 * DAY)
    const again = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const short = await order(again, page.id, 'basic')
    await pay(again, short.id)
    fastpay.pay(fastpay.started.at(-1)?.orderId ?? '', 1000)
    assert.equal((await check(again, short.id)).body.order.status, 'pending')
    assert.ok((await app.store.listEvents({ limit: 10, kind: 'error' })).some((event) => event.action === 'fastpay.amount_mismatch'))

    // Turned down by an admin before FastPay's notice: it stays turned down; said in the log.
    const late = await order(again, page.id, 'pro2')
    await pay(again, late.id)
    const lateId = fastpay.started.at(-1)?.orderId ?? ''
    const adminAgain = await signIn(app.base, ADMIN.email, ADMIN.password)
    await call(app.base, 'POST', `/v1/admin/orders/${late.id}/status`, { cookie: adminAgain, body: { status: 'cancelled' } })
    assert.equal((await app.store.findOrder(late.id))?.cancelledBy, 'admin')
    fastpay.pay(lateId, 25000)
    assert.equal((await ipn({ merchant_order_id: lateId })).status, 200)
    assert.equal((await app.store.findOrder(late.id))?.status, 'cancelled')
    assert.ok((await app.store.listEvents({ limit: 10, kind: 'error' })).some((event) => event.action === 'fastpay.paid_not_waiting'))
    // The server's own checks leave it alone too (unlike an order its customer cancelled).
    const askedBefore = fastpay.asked.length
    await app.app.payments.sync(new Date(0))
    assert.ok(!fastpay.asked.slice(askedBefore).includes(lateId))
    // A paid order is not paid again.
    assert.equal((await pay(again, made.id)).body.error, 'order_not_waiting')
  })

  test('a special offer paid online: its price, and its months on the end of the running plan', async () => {
    const fastpay = new FakeFastpay()
    const { admin, customer, page } = await setup(fastpay)
    await call(app.base, 'POST', `/v1/admin/pages/${page.id}/plan`, { cookie: admin, body: { packageId: 'basic' } })
    await call(app.base, 'POST', `/v1/admin/pages/${page.id}/offer`, { cookie: admin, body: { packageId: 'pro3', price: 28000, endsAt: new Date(app.clock.now().getTime() + 5 * DAY).toISOString() } })
    const made = await order(customer, page.id)
    assert.equal(made.amount, 28000)
    await pay(customer, made.id)
    assert.equal(fastpay.started[0]?.amount, 28000)
    fastpay.pay(fastpay.started[0]?.orderId ?? '', 28000)
    await check(customer, made.id)
    const plan = (await app.store.findPage(page.id))?.plan
    assert.equal(plan?.packageId, 'pro3')
    assert.equal(plan?.endsAt.toISOString(), '2027-03-28T10:00:00.000Z', 'the running month, then 3 more')
  })

  test('paid in the FastPay app: a link that opens the app and a QR, the same for a while; paid, the order knows who paid', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    const made = await order(customer, page.id)
    const first = await payInApp(customer, made.id)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    const [qr] = fastpay.qrs
    assert.ok(qr)
    assert.match(qr.orderId, /^WQ[A-Za-z0-9]{22}$/)
    assert.equal(qr.amount, 35000)
    assert.equal(first.body.link, fastpayAppLink(`fpqr-${qr.orderId}`, qr.orderId))
    assert.match(first.body.link, /^appFpp:\/\/fast-pay\.cash\/qrpay\?qrdata=fpqr-WQ[A-Za-z0-9]{22}&clientUri=appfpclientWelambot&transactionId=WQ[A-Za-z0-9]{22}$/)
    assert.equal(first.body.qr, `https://staging-qr.fast-pay.iq/qr/${qr.orderId}.png`)
    // Opened again soon: the same QR, no new try.
    app.clock.advance(5 * 60 * 1000)
    assert.equal((await payInApp(customer, made.id)).body.link, first.body.link)
    assert.equal(fastpay.qrs.length, 1)
    assert.deepEqual((await app.store.findOrder(made.id))?.fastpay?.attempts, [qr.orderId])
    // Later, a new one.
    app.clock.advance(11 * 60 * 1000)
    const second = await payInApp(customer, made.id)
    assert.notEqual(second.body.link, first.body.link)
    assert.equal(fastpay.qrs.length, 2)
    // Paid in the app on the first QR: the summary's check finds it.
    fastpay.pay(qr.orderId, 35000)
    assert.equal((await check(customer, made.id)).body.order.status, 'paid')
    const paid = await app.store.findOrder(made.id)
    assert.equal(paid?.fastpay?.paidId, qr.orderId)
    assert.equal(paid?.fastpay?.payer, '+9647501112233')
    assert.equal(paid?.fastpay?.app, null, 'nothing more to show')
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')?.details.way, 'app')
    assert.equal((await payInApp(customer, made.id)).body.error, 'order_not_waiting')
  })

  test('FastPay not answering about one try does not hide another’s payment; none paid, it is said', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    const made = await order(customer, page.id)
    await pay(customer, made.id)
    await payInApp(customer, made.id)
    const web = fastpay.started[0]?.orderId ?? ''
    const inApp = fastpay.qrs[0]?.orderId ?? ''
    fastpay.failing.add(inApp)
    assert.equal((await check(customer, made.id)).body.error, 'payment_unavailable', 'nothing paid, and one try unanswered')
    fastpay.pay(web, 35000)
    assert.equal((await check(customer, made.id)).body.order.status, 'paid', 'the newest unanswered, the older one paid')
  })

  test('the app takes payments of 1,000 dinars and more; FastPay refusing a QR is said plainly', async () => {
    const fastpay = new FakeFastpay()
    const { admin, customer, page } = await setup(fastpay)
    await call(app.base, 'POST', `/v1/admin/pages/${page.id}/offer`, { cookie: admin, body: { packageId: 'basic', price: 900, endsAt: new Date(app.clock.now().getTime() + 5 * DAY).toISOString() } })
    const cheap = await order(customer, page.id, 'basic')
    assert.equal(cheap.amount, 900)
    assert.equal((await payInApp(customer, cheap.id)).body.error, 'amount_too_low')
    assert.equal((await pay(customer, cheap.id)).status, 200, 'its page still takes it')
    await call(app.base, 'POST', `/v1/admin/orders/${cheap.id}/status`, { cookie: admin, body: { status: 'cancelled' } })
    // (The offer, given back, is for one month; three months are at their price.)
    const made = await order(customer, page.id, 'pro3')
    assert.equal(made.amount, 35000)
    fastpay.refuse = true
    assert.equal((await payInApp(customer, made.id)).body.error, 'payment_unavailable')
  })

  test('the customer cancels an order still waiting: FastPay is asked first; one paid there is kept, paid', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    // Never tried online: cancelled at once, FastPay not asked; a second click changes nothing.
    const plain = await order(customer, page.id)
    const first = await cancel(customer, plain.id)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(first.body.order.status, 'cancelled')
    assert.equal(fastpay.asked.length, 0)
    assert.equal((await cancel(customer, plain.id)).body.order.status, 'cancelled')
    const said = (await app.store.listEvents({ limit: 10, kind: 'activity' })).find((entry) => entry.action === 'order.cancelled')
    assert.deepEqual([said?.details.orderId, said?.details.by, said?.details.amount], [plain.id, 'customer', 35000])
    assert.equal((await app.store.findOrder(plain.id))?.cancelledBy, 'customer')
    // Not someone else's order.
    const mine = await order(customer, page.id)
    const other = await signIn(app.base, OTHER.email, OTHER.password)
    assert.equal((await cancel(other, mine.id)).status, 404)
    assert.equal((await app.store.findOrder(mine.id))?.status, 'pending')
    // Tried in the app, not paid: FastPay asked, then cancelled; its QR is not offered again.
    await payInApp(customer, mine.id)
    const triedId = fastpay.qrs[0]?.orderId ?? ''
    assert.equal((await cancel(customer, mine.id)).body.order.status, 'cancelled')
    assert.deepEqual(fastpay.asked, [triedId])
    assert.equal((await app.store.findOrder(mine.id))?.fastpay?.app, null)
    assert.equal((await payInApp(customer, mine.id)).body.error, 'order_not_waiting')
    // FastPay not answering: not cancelled (it might be paid), said plainly; later it is.
    const unsure = await order(customer, page.id)
    await pay(customer, unsure.id)
    fastpay.down = true
    const down = await cancel(customer, unsure.id)
    assert.equal(down.status, 502)
    assert.equal(down.body.error, 'payment_unavailable')
    assert.equal((await app.store.findOrder(unsure.id))?.status, 'pending')
    fastpay.down = false
    assert.equal((await cancel(customer, unsure.id)).body.order.status, 'cancelled')
    // Paid on FastPay's page, not yet known here: not cancelled; it is paid, its plan started.
    const paidThere = await order(customer, page.id)
    await pay(customer, paidThere.id)
    fastpay.pay(fastpay.started.at(-1)?.orderId ?? '', 35000)
    const refused = await cancel(customer, paidThere.id)
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error, 'order_paid')
    assert.equal((await app.store.findOrder(paidThere.id))?.status, 'paid')
    assert.equal((await app.store.findPage(page.id))?.plan?.orderId, paidThere.id)
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')?.details.via, 'cancel')
    assert.equal((await cancel(customer, paidThere.id)).body.error, 'order_paid')
  })

  test('cancelled on FastPay’s side: its page’s Cancel button, or a QR it says was declined (while the customer watches)', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    // FastPay's page: its Cancel button brings the customer back, and the summary cancels the order (said in the log).
    const there = await order(customer, page.id)
    await pay(customer, there.id)
    const back = await call(app.base, 'POST', `/v1/my/orders/${there.id}/cancel?from=fastpay`, { cookie: customer })
    assert.equal(back.body.order.status, 'cancelled')
    const said = (await app.store.listEvents({ limit: 10, kind: 'activity' })).find((entry) => entry.action === 'order.cancelled')
    assert.deepEqual([said?.details.orderId, said?.details.from], [there.id, 'fastpay'])
    // The app: a QR FastPay says was declined. The server's own checks leave it be...
    const inApp = await order(customer, page.id)
    await payInApp(customer, inApp.id)
    fastpay.decline(fastpay.qrs.at(-1)?.orderId ?? '', 35000)
    await app.app.payments.sync(new Date(0))
    assert.equal((await app.store.findOrder(inApp.id))?.status, 'pending')
    // ...the customer's own check (the summary watching) cancels it, as theirs.
    const seen = await check(customer, inApp.id)
    assert.equal(seen.status, 200)
    assert.equal(seen.body.order.status, 'cancelled')
    assert.equal((await app.store.findOrder(inApp.id))?.cancelledBy, 'customer')
    const logged = (await app.store.listEvents({ limit: 10, kind: 'activity' })).filter((entry) => entry.action === 'order.cancelled')
    assert.ok(logged.some((entry) => entry.details.orderId === inApp.id && entry.details.from === 'fastpay' && entry.details.declined === true))
    // A declined QR, then FastPay's page tried: the newest try is the page's, so the order still waits.
    const again = await order(customer, page.id)
    await payInApp(customer, again.id)
    fastpay.decline(fastpay.qrs.at(-1)?.orderId ?? '', 35000)
    await pay(customer, again.id)
    assert.equal((await check(customer, again.id)).body.order.status, 'pending')
  })

  test('cancelled by its customer, then paid after all (the app left open, an old QR): the money came, so it is paid', async () => {
    const fastpay = new FakeFastpay()
    const { admin, customer, page } = await setup(fastpay)
    await call(app.base, 'POST', `/v1/admin/pages/${page.id}/offer`, { cookie: admin, body: { packageId: 'pro3', price: 28000, endsAt: new Date(app.clock.now().getTime() + 5 * DAY).toISOString() } })
    const made = await order(customer, page.id)
    assert.equal(made.amount, 28000)
    await payInApp(customer, made.id)
    const fastpayId = fastpay.qrs[0]?.orderId ?? ''
    assert.equal((await cancel(customer, made.id)).body.order.status, 'cancelled')
    assert.equal((await app.store.findOrder(made.id))?.cancelledBy, 'customer')
    // Its special offer is the page's again.
    assert.equal((await app.store.openSpecialOffers([page.id])).length, 1)
    // Paid with the QR still open: the server's own check finds it (FastPay's notice may never come).
    fastpay.pay(fastpayId, 28000)
    assert.equal(await app.app.payments.sync(new Date(app.clock.now().getTime() - 30 * 60 * 1000)), 1)
    const paid = await app.store.findOrder(made.id)
    assert.equal(paid?.status, 'paid')
    assert.equal(paid?.fastpay?.paidId, fastpayId)
    assert.equal(paid?.cancelledBy, null)
    assert.equal((await app.store.findPage(page.id))?.plan?.orderId, made.id)
    assert.equal((await app.store.openSpecialOffers([page.id])).length, 0, 'its offer taken again')
    const audit = (await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')
    assert.equal(audit?.details.from, 'cancelled')
    assert.equal(audit?.details.via, 'sync')
    assert.equal((await app.store.listNotices({ limit: 10, userId: paid?.userId, kind: 'plan_active' })).length, 1)
    // FastPay's notice afterwards changes nothing.
    assert.equal((await ipn({ merchant_order_id: fastpayId })).status, 200)
    assert.equal((await app.store.findOrder(made.id))?.status, 'paid')
    assert.equal((await app.store.listNotices({ limit: 10, userId: paid?.userId, kind: 'plan_active' })).length, 1)
  })

  test('the server checks by itself on payments the customer never came back from', async () => {
    const fastpay = new FakeFastpay()
    const { customer, page } = await setup(fastpay)
    const made = await order(customer, page.id)
    await payInApp(customer, made.id)
    const fastpayId = fastpay.qrs[0]?.orderId ?? ''
    // Not paid yet: nothing changes.
    assert.equal(await app.app.payments.sync(new Date(app.clock.now().getTime() - 30 * 60 * 1000)), 0)
    fastpay.pay(fastpayId, 35000)
    // Tried longer ago than asked about: left for the hourly check.
    app.clock.advance(40 * 60 * 1000)
    assert.equal(await app.app.payments.sync(new Date(app.clock.now().getTime() - 30 * 60 * 1000)), 0)
    assert.equal(await app.app.payments.sync(new Date(app.clock.now().getTime() - 24 * 60 * 60 * 1000)), 1)
    const paid = await app.store.findOrder(made.id)
    assert.equal(paid?.status, 'paid')
    assert.equal((await app.store.findPage(page.id))?.plan?.orderId, made.id)
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'order.paid')?.details.via, 'sync')
    assert.equal((await app.store.listNotices({ limit: 10, userId: paid?.userId, kind: 'plan_active' })).length, 1)
    // Paid: no longer checked.
    const asked = fastpay.asked.length
    assert.equal(await app.app.payments.sync(new Date(0)), 0)
    assert.equal(fastpay.asked.length, asked)
  })

  test('refunds: back to the FastPay account that paid, once; or only marked; FastPay’s refusal is said', async () => {
    const fastpay = new FakeFastpay()
    const { admin, customer, page } = await setup(fastpay)
    // Paid on FastPay's page.
    const made = await order(customer, page.id)
    await pay(customer, made.id)
    const fastpayId = fastpay.started[0]?.orderId ?? ''
    fastpay.pay(fastpayId, 35000, 'IQD', '+9647709998877')
    await check(customer, made.id)
    // Its refund key not set: nothing happens, and the admin is told why.
    fastpay.refundKey = false
    assert.equal((await refund(admin, made.id, true)).body.error, 'refund_key_missing')
    assert.equal((await app.store.findOrder(made.id))?.status, 'paid')
    // FastPay refusing: its words, and the order stays paid.
    fastpay.refundKey = true
    fastpay.refuseRefunds = true
    const refused = await refund(admin, made.id, true)
    assert.equal(refused.status, 502)
    assert.equal(refused.body.error, 'refund_failed')
    assert.equal(refused.body.reason, 'Insufficient balance')
    assert.equal((await app.store.findOrder(made.id))?.status, 'paid')
    // Sent back: to the account that paid, the order's amount; the order refunded, its months off the plan.
    fastpay.refuseRefunds = false
    const done = await refund(admin, made.id, true)
    assert.equal(done.status, 200, JSON.stringify(done.body))
    assert.deepEqual(fastpay.refunds, [{ orderId: fastpayId, payer: '+9647709998877', amount: 35000 }])
    const refunded = await app.store.findOrder(made.id)
    assert.equal(refunded?.status, 'refunded')
    assert.equal(refunded?.fastpay?.refundId, `RF${fastpayId.slice(-6).toUpperCase()}`)
    assert.equal((await app.store.findPage(page.id))?.plan, null)
    const audit = (await app.store.listAudit(5)).find((entry) => entry.action === 'order.refunded')
    assert.equal(audit?.details.toFastpay, true)
    // Once: a second click sends nothing more.
    assert.equal((await refund(admin, made.id, true)).body.error, 'bad_transition')
    assert.equal(fastpay.refunds.length, 1)

    // Paid another way: there is no FastPay account to send it to; it can still be marked refunded.
    const other = await order(customer, page.id, 'basic')
    await call(app.base, 'POST', `/v1/admin/orders/${other.id}/status`, { cookie: admin, body: { status: 'paid' } })
    assert.equal((await refund(admin, other.id, true)).body.error, 'not_paid_online')
    assert.equal((await refund(admin, other.id, 'yes')).body.error, 'invalid')
    assert.equal((await call(app.base, 'POST', `/v1/admin/orders/${other.id}/status`, { cookie: admin, body: { status: 'cancelled', toFastpay: true } })).body.error, 'invalid')
    assert.equal((await refund(admin, other.id)).status, 200)
    assert.equal(fastpay.refunds.length, 1)
  })
})

describe('FastPay’s API as the server calls it', () => {
  const config = { storeId: 'welambot_store', storePassword: 'not-a-real-password', environment: 'staging' as const, refundKey: 'refund-key-not-real' }

  /** A fetch that answers with `bodies` in turn (the last one again after), and keeps what it was sent. */
  function answering(...bodies: unknown[]) {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = []
    const doFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const body = bodies[Math.min(sent.length, bodies.length - 1)]
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> })
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    return { sent, doFetch }
  }

  test('initiation: the store’s keys, the order, IQD, a one-line cart and the way back; only a page of FastPay’s is accepted', async () => {
    const { sent, doFetch } = answering({ code: 200, messages: ['Payment Initiation request processed successfully.'], data: { redirect_uri: 'https://staging-pgw.fast-pay.iq/pay?token=abc' } })
    const client = createFastpay(config, doFetch)
    const page = await client.initiate({ orderId: 'WBabc12345', amount: 35000, item: 'Welambot · 3 months', successUrl: 'https://welambot.com/ok', cancelUrl: 'https://welambot.com/no' })
    assert.equal(page.url, 'https://staging-pgw.fast-pay.iq/pay?token=abc')
    assert.equal(sent[0]?.url, 'https://staging-apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/initiation')
    assert.deepEqual(sent[0]?.body, {
      store_id: 'welambot_store',
      store_password: 'not-a-real-password',
      order_id: 'WBabc12345',
      bill_amount: 35000,
      currency: 'IQD',
      cart: JSON.stringify([{ name: 'Welambot · 3 months', qty: 1, unit_price: 35000, sub_total: 35000 }]),
      success_url: 'https://welambot.com/ok',
      cancel_url: 'https://welambot.com/no',
    })
    // FastPay refusing (HTTP 200 with another code), or a page elsewhere.
    await assert.rejects(createFastpay(config, answering({ code: 422, messages: ['Invalid store id'] }).doFetch).initiate({ orderId: 'WBabc12345', amount: 1, item: 'x', successUrl: 'a', cancelUrl: 'b' }), (error: unknown) => error instanceof FastpayError && error.code === 422)
    await assert.rejects(createFastpay(config, answering({ code: 200, data: { redirect_uri: 'https://evil.example/pay' } }).doFetch).initiate({ orderId: 'WBabc12345', amount: 1, item: 'x', successUrl: 'a', cancelUrl: 'b' }))
  })

  test('validation: paid only on "Success" for that order; 404 is no payment; production’s own host', async () => {
    const { sent, doFetch } = answering({
      code: 200,
      messages: [],
      data: { gw_transaction_id: 'CUL1NUB713', merchant_order_id: 'WBabc12345', received_amount: '35000.00', currency: 'IQD', status: 'Success', customer_name: 'X', customer_mobile_number: '+9647500000000' },
    })
    const payment = await createFastpay({ ...config, environment: 'production' }, doFetch).validate('WBabc12345')
    assert.deepEqual(payment, { status: 'Success', paid: true, amount: 35000, currency: 'IQD', transactionId: 'CUL1NUB713', payer: '+9647500000000' })
    assert.equal(sent[0]?.url, 'https://apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/validate')
    assert.deepEqual(sent[0]?.body, { store_id: 'welambot_store', store_password: 'not-a-real-password', order_id: 'WBabc12345' })
    assert.equal(await createFastpay(config, answering({ code: 404, messages: ['Order not found'] }).doFetch).validate('WBabc12345'), null)
    const failed = await createFastpay(config, answering({ code: 200, data: { merchant_order_id: 'WBabc12345', status: 'Failed', received_amount: '0', currency: 'IQD' } }).doFetch).validate('WBabc12345')
    assert.equal(failed?.paid, false)
    await assert.rejects(createFastpay(config, answering({ code: 200, data: { merchant_order_id: 'WBother1234', status: 'Success', received_amount: '1', currency: 'IQD' } }).doFetch).validate('WBabc12345'))
  })

  test('the app: a QR from FastPay’s QR API (its keys in camelCase), and the link that opens the app', async () => {
    const { sent, doFetch } = answering({ code: 200, messages: [], data: { qrUrl: 'https://staging-qr.fast-pay.iq/images/WQabc.png', qrText: 'FPQR:abc def' } })
    const qr = await createFastpay(config, doFetch).qr({ orderId: 'WQabc12345', amount: 35000 })
    assert.deepEqual(qr, { text: 'FPQR:abc def', image: 'https://staging-qr.fast-pay.iq/images/WQabc.png' })
    assert.equal(sent[0]?.url, 'https://staging-qr.fast-pay.iq/api/v1/public/vending/qr')
    assert.deepEqual(sent[0]?.body, { storeId: 'welambot_store', storePassword: 'not-a-real-password', orderId: 'WQabc12345', billAmount: 35000, currency: 'IQD' })
    // A picture not on https is not shown; no QR text is a refusal.
    assert.equal((await createFastpay(config, answering({ code: 200, data: { qrUrl: 'http://x/qr.png', qrText: 't' } }).doFetch).qr({ orderId: 'WQabc12345', amount: 1000 })).image, null)
    await assert.rejects(createFastpay(config, answering({ code: 422, messages: ['Minimum amount is 1000'] }).doFetch).qr({ orderId: 'WQabc12345', amount: 1 }), (error: unknown) => error instanceof FastpayError && error.code === 422)
    assert.equal(fastpayAppLink('FPQR:abc def', 'WQabc12345'), 'appFpp://fast-pay.cash/qrpay?qrdata=FPQR%3Aabc+def&clientUri=appfpclientWelambot&transactionId=WQabc12345')
    assert.equal(fastpayWay(fastpayOrderId('app')), 'app')
    assert.equal(fastpayWay(fastpayOrderId()), 'web')
  })

  test('the app’s payments: its status first (UNPAID is no payment), then, once PAID, its validation', async () => {
    const unpaid = answering({ code: 200, data: { order_id: 'WQabc12345', payment_status: 'UNPAID', received_amount: '0', currency: 'IQD', customer_mobile_number: 'N/A' } })
    const waiting = await createFastpay(config, unpaid.doFetch).validate('WQabc12345')
    assert.equal(waiting?.paid, false)
    assert.equal(waiting?.payer, null)
    assert.equal(unpaid.sent.length, 1)
    assert.equal(unpaid.sent[0]?.url, 'https://staging-qr.fast-pay.iq/api/v1/public/vending/status')
    assert.deepEqual(unpaid.sent[0]?.body, { storeId: 'welambot_store', storePassword: 'not-a-real-password', orderId: 'WQabc12345' })
    const paid = answering(
      { code: 200, data: { order_id: 'WQabc12345', payment_status: 'PAID', received_amount: '35000.00', currency: 'IQD' } },
      { code: 200, data: { gw_transaction_id: 'QR7788', merchant_order_id: 'WQabc12345', received_amount: '35000.00', currency: 'IQD', status: 'Success', customer_mobile_number: '+9647711112222' } },
    )
    assert.deepEqual(await createFastpay(config, paid.doFetch).validate('WQabc12345'), { status: 'Success', paid: true, amount: 35000, currency: 'IQD', transactionId: 'QR7788', payer: '+9647711112222' })
    assert.equal(paid.sent[1]?.url, 'https://staging-qr.fast-pay.iq/api/v1/public/vending/validate')
    assert.equal(await createFastpay(config, answering({ code: 404, messages: ['Not found'] }).doFetch).validate('WQabc12345'), null)
    // As FastPay's QR API answers an id it does not know (a QR it never made).
    assert.equal(await createFastpay(config, answering({ code: 400, message: 'Unsuccessful attempt', errors: ['Sorry! No such Order ID belongs in payment gateway against your store.'], data: null }).doFetch).validate('WQabc12345'), null)
    await assert.rejects(createFastpay(config, answering({ code: 401, message: 'Unauthorized', errors: ['Invalid store'] }).doFetch).validate('WQabc12345'), /Invalid store/)
  })

  test('refunds: with the refund key on both of FastPay’s APIs (the page’s and the app’s); to the account that paid', async () => {
    const answer = { code: 200, messages: ['Refund successful'], data: { summary: { invoice_id: 'INV-55', recipient: { name: 'X', mobile_number: '+9647711112222' } } } }
    const web = answering(answer)
    assert.deepEqual(await createFastpay(config, web.doFetch).refund({ orderId: 'WBabc12345', payer: '+9647711112222', amount: 35000 }), { refundId: 'INV-55' })
    assert.equal(web.sent[0]?.url, 'https://staging-apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/refund')
    assert.deepEqual(web.sent[0]?.body, { store_id: 'welambot_store', store_password: 'not-a-real-password', order_id: 'WBabc12345', amount: 35000, refund_secret_key: 'refund-key-not-real', msisdn: '+9647711112222' })
    await assert.rejects(createFastpay({ ...config, refundKey: null }, web.doFetch).refund({ orderId: 'WBabc12345', payer: '+9647711112222', amount: 1 }), (error: unknown) => error instanceof FastpayError && error.message === REFUND_KEY_MISSING)
    // Paid in the app: the QR API, the key as refundSecretKey (without it FastPay answers "must not be empty").
    const inApp = answering({ code: 200, data: { summary: { refund_invoice_id: 'INV-66' } } })
    assert.deepEqual(await createFastpay(config, inApp.doFetch).refund({ orderId: 'WQabc12345', payer: '+9647711112222', amount: 35000 }), { refundId: 'INV-66' })
    assert.equal(inApp.sent[0]?.url, 'https://staging-qr.fast-pay.iq/api/v1/public/payment/refund')
    assert.deepEqual(inApp.sent[0]?.body, { storeId: 'welambot_store', storePassword: 'not-a-real-password', orderId: 'WQabc12345', msisdn: '+9647711112222', amount: 35000, refundSecretKey: 'refund-key-not-real' })
    const noKey = answering(answer)
    await assert.rejects(createFastpay({ ...config, refundKey: null }, noKey.doFetch).refund({ orderId: 'WQabc12345', payer: '+9647711112222', amount: 1 }), (error: unknown) => error instanceof FastpayError && error.message === REFUND_KEY_MISSING)
    assert.equal(noKey.sent.length, 0)
    // The QR API's camelCase invoice id.
    assert.deepEqual(await createFastpay(config, answering({ code: 200, data: { invoiceId: 'INV-77' } }).doFetch).refund({ orderId: 'WQabc12345', payer: '+9647711112222', amount: 1 }), { refundId: 'INV-77' })
    await assert.rejects(createFastpay(config, answering({ code: 422, messages: ['Insufficient balance'] }).doFetch).refund({ orderId: 'WQabc12345', payer: '+9647711112222', amount: 1 }), /Insufficient balance/)
    // FastPay's words never carry the keys back to the admin.
    await assert.rejects(
      createFastpay(config, answering({ code: 400, errors: ['refundSecretKey refund-key-not-real is not valid for store not-a-real-password'] }).doFetch).refund({ orderId: 'WQabc12345', payer: '+9647711112222', amount: 1 }),
      (error: unknown) => error instanceof FastpayError && /refundSecretKey \*\*\* is not valid for store \*\*\*/.test(error.message) && !error.message.includes('refund-key-not-real') && !error.message.includes('not-a-real-password'),
    )
  })

  test('the deploy’s check of the keys: an order that cannot exist is “not found” when FastPay takes them', async () => {
    const found = answering({ code: 404, messages: ['Order not found'] }, { code: 404, messages: ['No such order'] })
    assert.deepEqual(await checkFastpayKeys(config, found.doFetch), { ok: true, code: 404, said: 'Order not found', app: { ok: true, code: 404, said: 'No such order' } })
    assert.equal(found.sent[0]?.url, 'https://staging-apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/validate')
    assert.match(String(found.sent[0]?.body.order_id), /^WBcheck[0-9a-f]{16}$/)
    assert.equal(found.sent[1]?.url, 'https://staging-qr.fast-pay.iq/api/v1/public/vending/status')
    assert.match(String(found.sent[1]?.body.orderId), /^WQcheck[0-9a-f]{16}$/)
    assert.deepEqual(await checkFastpayKeys(config, answering({ code: 422, messages: ['Invalid store credentials'] }).doFetch), { ok: false, code: 422, said: 'Invalid store credentials', app: { ok: false, code: 422, said: 'Invalid store credentials' } })
    // As FastPay's QR API answered the live check: it took the keys and found no such order.
    const live = await checkFastpayKeys(config, answering({ code: 404, messages: ['x'] }, { code: 400, message: 'Unsuccessful attempt', errors: ['Sorry! No such Order ID belongs in payment gateway against your store.'], data: null }).doFetch)
    assert.equal(live.app.ok, true)
    // Nothing in `messages`: what FastPay answered (its start), never the store's password.
    const quiet = await checkFastpayKeys(config, answering({ code: 404, messages: ['x'] }, { code: 400, error: 'Bad request', echo: 'not-a-real-password' }).doFetch)
    assert.equal(quiet.app.code, 400)
    assert.equal(quiet.app.ok, false)
    assert.match(quiet.app.said, /^HTTP 200: \{"code":400,"error":"Bad request"/)
    assert.ok(!quiet.app.said.includes('not-a-real-password'))
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const unreachable = await checkFastpayKeys(config, down)
    assert.equal(unreachable.ok, false)
    assert.equal(unreachable.code, 503)
    assert.ok(!JSON.stringify(unreachable).includes('not-a-real-password'), 'the keys are never in the answer')
  })

  test('ids and pages', () => {
    const ids = new Set(Array.from({ length: 50 }, () => fastpayOrderId()))
    assert.equal(ids.size, 50)
    for (const id of ids) assert.match(id, /^WB[A-Za-z0-9]{22}$/)
    assert.equal(isFastpayPage('https://pgw.fast-pay.iq/pay/1'), true)
    assert.equal(isFastpayPage('https://staging-pgw.fast-pay.iq/pay?token=abc'), true)
    assert.equal(isFastpayPage('https://pay.fast-pay.cash/x'), true)
    assert.equal(isFastpayPage('http://pgw.fast-pay.iq/pay/1'), false)
    assert.equal(isFastpayPage('https://fast-pay.iq.evil.example/pay'), false)
    assert.equal(isFastpayPage('https://evilfast-pay.iq/pay'), false)
    assert.equal(isFastpayPage('not a url'), false)
  })
})
