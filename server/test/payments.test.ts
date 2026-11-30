import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { checkFastpayKeys, createFastpay, FastpayError, fastpayOrderId, isFastpayPage } from '../src/fastpay.ts'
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
const check = (cookie: string, orderId: string) => call(app.base, 'POST', `/v1/my/orders/${orderId}/check`, { cookie })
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
    fastpay.pay(lateId, 25000)
    assert.equal((await ipn({ merchant_order_id: lateId })).status, 200)
    assert.equal((await app.store.findOrder(late.id))?.status, 'cancelled')
    assert.ok((await app.store.listEvents({ limit: 10, kind: 'error' })).some((event) => event.action === 'fastpay.paid_not_waiting'))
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
})

describe('FastPay’s API as the server calls it', () => {
  const config = { storeId: 'welambot_store', storePassword: 'not-a-real-password', environment: 'staging' as const }

  /** A fetch that answers with `body` and keeps what it was sent. */
  function answering(body: unknown) {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = []
    const doFetch = (async (url: string | URL | Request, init?: RequestInit) => {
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
    assert.deepEqual(payment, { status: 'Success', paid: true, amount: 35000, currency: 'IQD', transactionId: 'CUL1NUB713' })
    assert.equal(sent[0]?.url, 'https://apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/validate')
    assert.deepEqual(sent[0]?.body, { store_id: 'welambot_store', store_password: 'not-a-real-password', order_id: 'WBabc12345' })
    assert.equal(await createFastpay(config, answering({ code: 404, messages: ['Order not found'] }).doFetch).validate('WBabc12345'), null)
    const failed = await createFastpay(config, answering({ code: 200, data: { merchant_order_id: 'WBabc12345', status: 'Failed', received_amount: '0', currency: 'IQD' } }).doFetch).validate('WBabc12345')
    assert.equal(failed?.paid, false)
    await assert.rejects(createFastpay(config, answering({ code: 200, data: { merchant_order_id: 'WBother1234', status: 'Success', received_amount: '1', currency: 'IQD' } }).doFetch).validate('WBabc12345'))
  })

  test('the deploy’s check of the keys: an order that cannot exist is “not found” when FastPay takes them', async () => {
    const found = answering({ code: 404, messages: ['Order not found'] })
    assert.deepEqual(await checkFastpayKeys(config, found.doFetch), { ok: true, code: 404, said: 'Order not found' })
    assert.equal(found.sent[0]?.url, 'https://staging-apigw-merchant.fast-pay.iq/api/v1/public/pgw/payment/validate')
    assert.match(String(found.sent[0]?.body.order_id), /^WBcheck[0-9a-f]{16}$/)
    assert.deepEqual(await checkFastpayKeys(config, answering({ code: 422, messages: ['Invalid store credentials'] }).doFetch), { ok: false, code: 422, said: 'Invalid store credentials' })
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
