import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { pushWords } from '../src/push-words.ts'
import { inWeeklyWindow, offerPrice, percentOff } from '../src/special-offers.ts'
import type { Package, SpecialOffer } from '../src/types.ts'
import { addUser, call, type Running, signIn, startApp } from './helpers.ts'

/*
 * The weekly offer «ئۆفەری تایبەت بۆتۆ!»: 10% off every paid package for 48 hours, sent on Sundays from 11:00 in
 * Erbil to pages with no plan running, at most once every four weeks per account.
 */

const ADMIN = { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' }
const CUSTOMER = { email: 'customer@example.com', password: 'Customer-pass-2026!' }
const OTHER = { email: 'other@example.com', password: 'Other-pass-2026!' }
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** Sunday 29 November 2026, 11:05 in Erbil (08:05 UTC): this week's sending time. */
const SUNDAY = Date.parse('2026-11-29T08:05:00Z')

describe('when it goes, and what it costs', () => {
  test('Sundays from 11:00 to 17:00 in Erbil, and no other time', () => {
    const at = (iso: string) => inWeeklyWindow(new Date(iso))
    assert.equal(at('2026-11-29T07:59:59Z'), false, 'Sunday 10:59 in Erbil')
    assert.equal(at('2026-11-29T08:00:00Z'), true, 'Sunday 11:00')
    assert.equal(at('2026-11-29T13:59:59Z'), true, 'Sunday 16:59')
    assert.equal(at('2026-11-29T14:00:00Z'), false, 'Sunday 17:00')
    assert.equal(at('2026-11-30T08:30:00Z'), false, 'Monday 11:30')
    assert.equal(at('2026-11-28T08:30:00Z'), false, 'Saturday 11:30')
    assert.equal(at('2026-12-06T08:00:00Z'), true, 'the Sunday after')
  })

  test('10% off today’s price of every paid package, in whole dinars; the free plan has none', () => {
    const now = new Date(SUNDAY)
    const weekly = { status: 'open', percent: 10, packageId: null, price: null, endsAt: new Date(SUNDAY + 48 * HOUR) } as unknown as SpecialOffer
    const pkg = (id: string, price: number, extra: Partial<Package> = {}) => ({ id, price, months: 1, salePrice: null, saleEndsAt: null, ...extra }) as unknown as Package
    assert.equal(offerPrice(weekly, pkg('basic', 15000), now), 13500)
    assert.equal(offerPrice(weekly, pkg('pro2', 25000), now), 22500)
    assert.equal(offerPrice(weekly, pkg('pro3', 35000), now), 31500)
    assert.equal(offerPrice(weekly, pkg('free', 0), now), null)
    // On top of a sale everyone has: 10% off the sale's price.
    assert.equal(offerPrice(weekly, pkg('pro3', 35000, { salePrice: 30000, saleEndsAt: null }), now), 27000)
    assert.equal(percentOff(12345, 10), 11111)
    // An admin's offer keeps its own package and price.
    const admins = { status: 'open', percent: null, packageId: 'pro3', price: 25000, endsAt: new Date(SUNDAY + 7 * DAY) } as unknown as SpecialOffer
    assert.equal(offerPrice(admins, pkg('pro3', 35000), now), 25000)
    assert.equal(offerPrice(admins, pkg('basic', 15000), now), null)
  })

  test('its notification is worded in the device’s language, with its end', () => {
    const data = { percent: 10, endsAt: '2026-12-01T08:05:00.000Z', pageName: 'Shilan Shop' }
    const ckb = pushWords('weekly_offer', data, 'ckb', new Date(SUNDAY))
    assert.equal(ckb.title, 'ئۆفەری تایبەت بۆتۆ!')
    assert.ok(ckb.body.includes('10%') && ckb.body.includes('Shilan Shop') && ckb.body.includes('11:05'), ckb.body)
    assert.equal(pushWords('weekly_offer', data, 'ar', new Date(SUNDAY)).title, 'عرض خاص لك!')
    assert.equal(pushWords('weekly_offer', data, 'en', new Date(SUNDAY)).title, 'A special offer for you!')
  })
})

describe('sending it', () => {
  let app: Running
  let admin: string
  let customerId: string

  beforeEach(async () => {
    app = await startApp()
    await addUser(app.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })
    customerId = (await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Shilan Ahmad' })).id
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
  })

  afterEach(async () => {
    await app.close()
  })

  const as = (cookie: string) => ({
    get: (path: string) => call(app.base, 'GET', path, { cookie }),
    post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
    patch: (path: string, body: unknown) => call(app.base, 'PATCH', path, { cookie, body }),
    put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  })
  async function newPage(name: string, ownerId = customerId) {
    const answer = await as(admin).post('/v1/admin/pages', { ownerId, platform: 'facebook', name, url: `https://www.facebook.com/${name.replace(/\s/g, '')}` })
    assert.equal(answer.status, 201, JSON.stringify(answer.body))
    return answer.body.page as { id: string }
  }
  const givePlan = async (pageId: string, body: object) => assert.equal((await as(admin).post(`/v1/admin/pages/${pageId}/plan`, body)).status, 200)
  const offersOf = async (pageId: string) => (await app.store.openSpecialOffers([pageId])).filter((offer) => offer.percent !== null)
  const send = () => app.app.weekly.run()

  test('goes to the pages with no plan running, once; its owner is told, and orders at 10% off', async () => {
    const never = await newPage('Never Bought')
    const ended = await newPage('Ended Plan')
    const running = await newPage('Running Plan')
    const freeMonth = await newPage('Free Month')
    const blocked = await newPage('Blocked Page')
    const waiting = await newPage('Waiting Order')
    const offered = await newPage('Admin Offer')
    // A plan that ends in an hour (ended by Sunday), a running one, the free month, a blocked page, an order
    // waiting for its payment, an admin's offer still open.
    await givePlan(ended.id, { packageId: 'basic', endsAt: new Date(app.clock.now().getTime() + HOUR).toISOString() })
    await givePlan(running.id, { packageId: 'pro3', months: 3 })
    await givePlan(freeMonth.id, { packageId: 'free', months: 1 })
    assert.equal((await as(admin).patch(`/v1/admin/pages/${blocked.id}`, { status: 'blocked' })).status, 200)
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    assert.equal((await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: waiting.id, packageId: 'basic', method: 'fib' } })).status, 201)
    assert.equal((await as(admin).post(`/v1/admin/pages/${offered.id}/offer`, { packageId: 'pro3', price: 25000, endsAt: new Date(app.clock.now().getTime() + 7 * DAY).toISOString(), note: '' })).status, 201)

    // Saturday: not the time.
    assert.deepEqual(await send(), { sent: 0 })
    app.clock.time = SUNDAY
    assert.deepEqual(await send(), { sent: 2 })
    for (const page of [never, ended]) {
      const [offer] = await offersOf(page.id)
      assert.ok(offer, page.id)
      assert.equal(offer.percent, 10)
      assert.equal(offer.packageId, null)
      assert.equal(offer.price, null)
      assert.equal(offer.createdBy, 'system')
      assert.equal(offer.endsAt.getTime(), SUNDAY + 48 * HOUR)
    }
    for (const page of [running, freeMonth, blocked, waiting, offered]) assert.deepEqual(await offersOf(page.id), [], page.id)
    // Again in the same hours: nothing more.
    app.clock.advance(HOUR)
    assert.deepEqual(await send(), { sent: 0 })

    // The owner is told of each, and sees them with their pages.
    const mine = (await call(app.base, 'GET', '/v1/my/state', { cookie: customer })).body
    const weekly = mine.notices.filter((notice: { kind: string }) => notice.kind === 'weekly_offer')
    assert.equal(weekly.length, 2)
    assert.equal(weekly[0].title, 'ئۆفەری تایبەت بۆتۆ!')
    assert.equal(weekly[0].data.percent, 10)
    const shown = mine.offers.filter((offer: { percent: number | null }) => offer.percent === 10)
    assert.equal(shown.length, 2)
    assert.equal(shown[0].packageId, null)
    assert.equal(shown[0].price, null)

    // Ordered at 10% off today's price, once; the next order pays today's price.
    const first = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: never.id, packageId: 'pro3', method: 'fib' } })
    assert.equal(first.status, 201, JSON.stringify(first.body))
    assert.equal(first.body.order.amount, 31500)
    assert.deepEqual(await offersOf(never.id), [])
    const second = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: ended.id, packageId: 'basic', method: 'fib' } })
    assert.equal(second.body.order.amount, 13500)
  })

  test('the same account again only four weeks later; an ended offer is no longer offered', async () => {
    const page = await newPage('Shilan Shop')
    app.clock.time = SUNDAY
    assert.deepEqual(await send(), { sent: 1 })
    // Two days on, it has ended: the customer is not shown it, and it cannot be ordered with.
    app.clock.advance(48 * HOUR + 60_000)
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    assert.deepEqual((await call(app.base, 'GET', '/v1/my/state', { cookie: customer })).body.offers, [])
    const late = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'basic', method: 'fib' } })
    assert.equal(late.body.order.amount, 15000)
    // That order turned down (it waits no more), so the page can be sent the offer again in time. (The admin signs
    // in again: two days on, the console's sign-in has ended.)
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    assert.equal((await as(admin).post(`/v1/admin/orders/${late.body.order.id}/status`, { status: 'cancelled' })).status, 200)
    // The next three Sundays: nothing. The fourth (a few minutes earlier in the hour than the first): again.
    for (const week of [1, 2, 3]) {
      app.clock.time = SUNDAY + week * 7 * DAY
      assert.deepEqual(await send(), { sent: 0 }, `week ${week}`)
    }
    app.clock.time = SUNDAY + 28 * DAY - 2 * 60_000
    assert.deepEqual(await send(), { sent: 1 })
  })

  test('an admin turns it off (and on): no offers while it is off; a suspended account gets none', async () => {
    await newPage('Shilan Shop')
    const otherId = (await addUser(app.store, { ...OTHER, role: 'user', name: 'Other' })).id
    await newPage('Other Shop', otherId)
    assert.equal((await as(admin).patch(`/v1/admin/users/${otherId}`, { status: 'suspended' })).status, 200)
    assert.equal((await as(admin).get('/v1/admin/app')).body.app.weeklyOffers, true)
    const off = await as(admin).put('/v1/admin/app', { open: true, weeklyOffers: false })
    assert.equal(off.status, 200, JSON.stringify(off.body))
    assert.equal(off.body.app.weeklyOffers, false)
    const audit = await app.store.listAudit(5)
    assert.equal(audit[0]?.action, 'app.weekly_offers_off')
    app.clock.time = SUNDAY
    assert.deepEqual(await send(), { sent: 0 })
    // Opening or closing the app leaves it as it is (signed in again: a day on, the console's sign-in has ended).
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    assert.equal((await as(admin).put('/v1/admin/app', { open: true })).body.app.weeklyOffers, false)
    assert.equal((await as(admin).put('/v1/admin/app', { open: true, weeklyOffers: true })).body.app.weeklyOffers, true)
    assert.deepEqual(await send(), { sent: 1 })
  })
})
