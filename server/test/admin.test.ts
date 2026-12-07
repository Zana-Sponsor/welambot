import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { addUser, call, type Running, signIn, startApp } from './helpers.ts'

const ADMIN = { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' }
const CUSTOMER = { email: 'customer@example.com', password: 'Customer-pass-2026!' }
const DAY = 24 * 60 * 60 * 1000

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
  del: (path: string) => call(app.base, 'DELETE', path, { cookie }),
})

async function newPage(name = 'Shilan Shop', ownerId = customerId) {
  const answer = await as(admin).post('/v1/admin/pages', { ownerId, platform: 'facebook', name, url: 'https://www.facebook.com/shilanshop' })
  assert.equal(answer.status, 201, JSON.stringify(answer.body))
  return answer.body.page
}

describe('who can use the panel', () => {
  test('every admin route: signed out 401, a customer 403 (and a line in the security log)', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    for (const path of ['/v1/admin/overview', '/v1/admin/users', '/v1/admin/pages', '/v1/admin/orders', '/v1/admin/sales', '/v1/admin/logs', '/v1/admin/audit', '/v1/admin/notifications', '/v1/admin/app']) {
      assert.equal((await call(app.base, 'GET', path)).status, 401, path)
      assert.equal((await call(app.base, 'GET', path, { cookie: customer })).status, 403, path)
      assert.equal((await as(admin).get(path)).status, 200, path)
    }
    const security = await app.store.listEvents({ limit: 50, kind: 'security' })
    assert.ok(security.some((event) => event.action === 'refused.forbidden'))
  })
})

describe('overview', () => {
  test('counts accounts, pages, sales and logs; says whether the app is open and the server is up', async () => {
    await newPage()
    const answer = await as(admin).get('/v1/admin/overview')
    assert.equal(answer.status, 200)
    assert.deepEqual(answer.body.users, { total: 2, customers: 1, admins: 1, suspended: 0 })
    assert.deepEqual(answer.body.pages, { total: 1, active: 0, expired: 0, none: 1, blocked: 0 })
    assert.equal(answer.body.app.open, true)
    assert.equal(answer.body.server.db, 'up')
    assert.equal(answer.body.sales.byDay.length, 7)
    assert.deepEqual(answer.body.sales.all, { count: 0, amount: 0 })
  })
})

describe('accounts', () => {
  test('create a customer; e-mail and password are optional, but a password needs an e-mail', async () => {
    const plain = await as(admin).post('/v1/admin/users', { name: 'Karwan', phone: '+964 750 123 4567' })
    assert.equal(plain.status, 201)
    assert.equal(plain.body.user.role, 'user')
    assert.equal(plain.body.user.phone, '+964 750 123 4567')
    assert.equal(plain.body.user.signsInWith.password, false)
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'X', password: 'A-long-password-1' })).body.error, 'email_required')
    const withPassword = await as(admin).post('/v1/admin/users', { name: 'Dara', email: 'Dara@Example.com', password: 'Dara-strong-pass-1' })
    assert.equal(withPassword.status, 201)
    assert.equal(withPassword.body.user.email, 'dara@example.com')
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'dara@example.com', password: 'Dara-strong-pass-1' } })).status, 200)
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'Again', email: 'dara@example.com' })).status, 409)
    const audit = await app.store.listAudit(10)
    assert.ok(audit.some((entry) => entry.action === 'user.created' && entry.target === plain.body.user.id))
    assert.ok(!JSON.stringify(audit).includes('Dara-strong-pass-1'), 'no password in the audit record')
  })

  test('a new super admin needs an e-mail and a strong password', async () => {
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', role: 'super_admin' })).body.error, 'email_required')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', role: 'super_admin', email: 'a@welambot.com' })).body.error, 'password_required')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', role: 'super_admin', email: 'a@welambot.com', password: 'short' })).body.error, 'password_too_short')
    const ok = await as(admin).post('/v1/admin/users', { name: 'A', role: 'super_admin', email: 'a@welambot.com', password: 'Second-admin-pass-1' })
    assert.equal(ok.status, 201)
    assert.equal(ok.body.user.role, 'super_admin')
  })

  test('bad input is refused field by field, unknown fields too', async () => {
    assert.equal((await as(admin).post('/v1/admin/users', { name: '' })).body.field, 'name')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'x'.repeat(101) })).body.field, 'name')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', email: 'not-an-email' })).body.field, 'email')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', phone: 'call me' })).body.field, 'phone')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', role: 'owner' })).body.field, 'role')
    assert.equal((await as(admin).post('/v1/admin/users', { name: 'A', isAdmin: true })).body.error, 'unknown_field')
  })

  test('search by name, e-mail or phone; filter by status; the next page', async () => {
    await as(admin).post('/v1/admin/users', { name: 'Karwan Ali', phone: '07501112233' })
    assert.equal((await as(admin).get('/v1/admin/users?q=karwan')).body.users.length, 1)
    assert.equal((await as(admin).get('/v1/admin/users?q=0750111')).body.users.length, 1)
    assert.equal((await as(admin).get('/v1/admin/users?q=EXAMPLE.COM')).body.users.length, 1)
    assert.equal((await as(admin).get('/v1/admin/users?q=.*')).body.users.length, 0, 'search text is text, not a pattern')
    assert.equal((await as(admin).get('/v1/admin/users?status=suspended')).body.users.length, 0)
    assert.equal((await as(admin).get('/v1/admin/users?status=nonsense')).status, 400)
    const first = await as(admin).get('/v1/admin/users?limit=1')
    assert.equal(first.body.users.length, 1)
    assert.ok(first.body.next)
  })

  test('block: signed out at once, cannot sign in, the audit says so; unblock lets them back', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const blocked = await as(admin).patch(`/v1/admin/users/${customerId}`, { status: 'suspended' })
    assert.equal(blocked.status, 200)
    assert.equal(blocked.body.user.status, 'suspended')
    assert.equal((await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })).status, 401)
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: CUSTOMER })).body.error, 'suspended')
    assert.equal((await app.store.listAudit(1))[0]?.action, 'user.blocked')
    await as(admin).patch(`/v1/admin/users/${customerId}`, { status: 'active' })
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: CUSTOMER })).status, 200)
  })

  test('details: the account with its pages and orders; name and phone can change', async () => {
    const page = await newPage()
    await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'fib' })
    const details = await as(admin).get(`/v1/admin/users/${customerId}`)
    assert.equal(details.body.pages.length, 1)
    assert.equal(details.body.orders.length, 1)
    assert.equal(details.body.pageNames[page.id].name, 'Shilan Shop')
    const renamed = await as(admin).patch(`/v1/admin/users/${customerId}`, { name: 'Shilan A.', phone: null })
    assert.equal(renamed.body.user.name, 'Shilan A.')
    assert.equal((await as(admin).get('/v1/admin/users/usr_nobody')).status, 404)
  })

  test('set a customer’s password (ends their sessions); never another admin’s', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    assert.equal((await as(admin).post(`/v1/admin/users/${customerId}/password`, { password: 'weak' })).body.error, 'password_too_short')
    assert.equal((await as(admin).post(`/v1/admin/users/${customerId}/password`, { password: 'Brand-new-pass-77' })).status, 204)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: customer })).status, 401)
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: { email: CUSTOMER.email, password: 'Brand-new-pass-77' } })).status, 200)
    const other = await as(admin).post('/v1/admin/users', { name: 'B', role: 'super_admin', email: 'b@welambot.com', password: 'Second-admin-pass-2' })
    assert.equal((await as(admin).post(`/v1/admin/users/${other.body.user.id}/password`, { password: 'Taken-over-pass-1' })).body.error, 'not_for_admins')
  })

  test('sign an account out everywhere; signing yourself out keeps this session', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    assert.equal((await as(admin).del(`/v1/admin/users/${customerId}/sessions`)).body.ended, 1)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: customer })).status, 401)
    const me = (await app.store.findUserByEmail(ADMIN.email))?.id
    await as(admin).del(`/v1/admin/users/${me}/sessions`)
    assert.equal((await as(admin).get('/v1/auth/me')).status, 200)
  })

  test('a customer becomes a super admin only with an e-mail and a password', async () => {
    const plain = await as(admin).post('/v1/admin/users', { name: 'No login' })
    assert.equal((await as(admin).patch(`/v1/admin/users/${plain.body.user.id}`, { role: 'super_admin' })).body.error, 'admin_needs_password')
    assert.equal((await as(admin).patch(`/v1/admin/users/${customerId}`, { role: 'super_admin' })).status, 200)
  })
})

describe('pages and plans', () => {
  test('add a page for a customer: the owner must exist and the link must be https', async () => {
    const base = { ownerId: customerId, platform: 'instagram', name: 'Shop' }
    assert.equal((await as(admin).post('/v1/admin/pages', { ...base, ownerId: 'usr_nobody' })).body.field, 'ownerId')
    assert.equal((await as(admin).post('/v1/admin/pages', { ...base, platform: 'tiktok' })).body.field, 'platform')
    assert.equal((await as(admin).post('/v1/admin/pages', { ...base, url: 'javascript:alert(1)' })).body.field, 'url')
    assert.equal((await as(admin).post('/v1/admin/pages', { ...base, url: 'http://instagram.com/shop' })).body.field, 'url')
    assert.equal((await as(admin).post('/v1/admin/pages', { ...base, url: 'https://user:pw@instagram.com/shop' })).body.field, 'url')
    const ok = await as(admin).post('/v1/admin/pages', { ...base, url: 'https://instagram.com/shop' })
    assert.equal(ok.status, 201)
    assert.equal(ok.body.page.plan, null)
    assert.equal(ok.body.page.status, 'active')
  })

  test('activate a plan: months from now; the same package again adds to the end; another starts over', async () => {
    const page = await newPage()
    const first = await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'pro' })
    assert.equal(first.status, 200)
    assert.equal(first.body.page.plan.packageId, 'pro')
    assert.equal(first.body.page.plan.postLimit, 150)
    assert.equal(first.body.page.plan.startsAt, '2026-11-28T10:00:00.000Z')
    assert.equal(first.body.page.plan.endsAt, '2026-12-28T10:00:00.000Z')
    assert.equal(first.body.page.plan.state, 'active')
    assert.equal(first.body.page.plan.source, 'admin')

    const more = await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'pro', months: 2 })
    assert.equal(more.body.page.plan.startsAt, '2026-11-28T10:00:00.000Z')
    assert.equal(more.body.page.plan.endsAt, '2027-02-28T10:00:00.000Z')

    const other = await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'basic' })
    assert.equal(other.body.page.plan.packageId, 'basic')
    assert.equal(other.body.page.plan.endsAt, '2026-12-28T10:00:00.000Z')

    const fixed = await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'basic', endsAt: '2027-01-15T00:00:00.000Z' })
    assert.equal(fixed.body.page.plan.endsAt, '2027-01-15T00:00:00.000Z')
    assert.equal((await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'basic', endsAt: '2020-01-01T00:00:00.000Z' })).body.field, 'endsAt')
    assert.equal((await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'gold' })).body.field, 'packageId')
    assert.equal((await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'pro', months: 0 })).body.field, 'months')

    const audit = (await app.store.listAudit(20)).filter((entry) => entry.action === 'page.plan_activated')
    assert.equal(audit.length, 4)
  })

  test('a plan expires on its date; lists filter by plan', async () => {
    const page = await newPage()
    await newPage('Second page')
    await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'basic' })
    assert.equal((await as(admin).get('/v1/admin/pages?plan=active')).body.pages.length, 1)
    assert.equal((await as(admin).get('/v1/admin/pages?plan=none')).body.pages.length, 1)
    app.clock.advance(31 * DAY)
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    assert.equal((await as(admin).get('/v1/admin/pages?plan=active')).body.pages.length, 0)
    const expired = await as(admin).get('/v1/admin/pages?plan=expired')
    assert.equal(expired.body.pages[0].plan.state, 'expired')
    assert.equal(expired.body.pages[0].plan.daysLeft, 0)
    assert.equal(expired.body.people[customerId].name, 'Shilan Ahmad')
  })

  test('remove a plan: its posts stop too', async () => {
    const page = await newPage()
    await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'pro' })
    const now = app.clock.now()
    await app.store.savePostSetting({ id: `${page.id}:1_2`, pageId: page.id, postId: '1_2', active: true, autoLike: false, templateId: 'tpl_x', activatedAt: now, caption: '', image: null, link: null, reel: false, postedAt: null, updatedAt: now })
    const removed = await as(admin).del(`/v1/admin/pages/${page.id}/plan`)
    assert.equal(removed.body.page.plan, null)
    assert.equal(await app.store.countActivePosts(page.id), 0)
    assert.equal((await app.store.listAudit(1))[0]?.action, 'page.plan_removed')
    assert.equal((await app.store.listAudit(1))[0]?.details.stopped, 1)
  })

  test('a plan an admin gives tells the customer; the free plan given by an admin lasts its days', async () => {
    const page = await newPage()
    assert.equal((await as(admin).patch('/v1/admin/packages/free', { days: 10 })).status, 200)
    await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'free' })
    const stored = await app.store.findPage(page.id)
    assert.equal(stored?.plan?.endsAt.toISOString(), '2026-12-08T10:00:00.000Z', 'the free plan’s 10 days')
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const told = (await call(app.base, 'GET', '/v1/notifications', { cookie: customer })).body.notices
    assert.deepEqual(told.map((notice: { kind: string }) => notice.kind), ['plan_active'])
    // The admins' list holds only their own messages.
    assert.equal((await as(admin).get('/v1/admin/notifications')).body.notices.length, 0)
  })

  test('move a plan to another page: not the free month, not onto a running plan', async () => {
    const from = await newPage('From')
    const to = await newPage('To')
    assert.equal((await as(admin).post(`/v1/admin/pages/${from.id}/transfer`, { toPageId: to.id })).body.error, 'no_active_plan')
    await as(admin).post(`/v1/admin/pages/${from.id}/plan`, { packageId: 'free' })
    assert.equal((await as(admin).post(`/v1/admin/pages/${from.id}/transfer`, { toPageId: to.id })).body.error, 'free_not_transferable')
    await as(admin).post(`/v1/admin/pages/${from.id}/plan`, { packageId: 'pro3' })
    await as(admin).post(`/v1/admin/pages/${to.id}/plan`, { packageId: 'basic' })
    assert.equal((await as(admin).post(`/v1/admin/pages/${from.id}/transfer`, { toPageId: to.id })).body.error, 'target_has_plan')
    await as(admin).del(`/v1/admin/pages/${to.id}/plan`)
    assert.equal((await as(admin).post(`/v1/admin/pages/${from.id}/transfer`, { toPageId: from.id })).body.error, 'same_page')
    const moved = await as(admin).post(`/v1/admin/pages/${from.id}/transfer`, { toPageId: to.id })
    assert.equal(moved.status, 200)
    assert.equal(moved.body.from.plan, null)
    assert.equal(moved.body.to.plan.packageId, 'pro3')
    assert.equal(moved.body.to.plan.source, 'transfer')
    assert.equal(moved.body.to.plan.endsAt, '2027-02-28T10:00:00.000Z')
  })

  test('block a page, change its owner', async () => {
    const page = await newPage()
    const other = await as(admin).post('/v1/admin/users', { name: 'New owner' })
    const blocked = await as(admin).patch(`/v1/admin/pages/${page.id}`, { status: 'blocked' })
    assert.equal(blocked.body.page.status, 'blocked')
    assert.equal((await as(admin).get('/v1/admin/pages?status=blocked')).body.pages.length, 1)
    const moved = await as(admin).patch(`/v1/admin/pages/${page.id}`, { ownerId: other.body.user.id })
    assert.equal(moved.body.page.ownerId, other.body.user.id)
    const audit = await app.store.listAudit(2)
    assert.equal(audit[0]?.action, 'page.owner_changed')
    assert.equal(audit[0]?.details.previousOwnerId, customerId)
    assert.equal(audit[1]?.action, 'page.blocked')
  })
})

describe('orders and sales', () => {
  test('an order waits for payment; paid activates the plan; it cannot be paid twice', async () => {
    const page = await newPage()
    const created = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'fastpay' })
    assert.equal(created.status, 201)
    assert.equal(created.body.order.status, 'pending')
    assert.equal(created.body.order.amount, 15000)
    assert.equal(created.body.order.months, 1)
    assert.equal(created.body.page.plan, null)
    const id = created.body.order.id
    const paid = await as(admin).post(`/v1/admin/orders/${id}/status`, { status: 'paid' })
    assert.equal(paid.status, 200)
    assert.equal(paid.body.order.status, 'paid')
    assert.equal(paid.body.order.paidAt, '2026-11-28T10:00:00.000Z')
    assert.equal(paid.body.page.plan.packageId, 'basic')
    assert.equal(paid.body.page.plan.orderId, id)
    assert.equal(paid.body.page.plan.source, 'order')
    const again = await as(admin).post(`/v1/admin/orders/${id}/status`, { status: 'paid' })
    assert.equal(again.status, 409)
    assert.equal(again.body.error, 'bad_transition')
  })

  test('two clicks at the same moment pay once', async () => {
    const page = await newPage()
    const created = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash' })
    const path = `/v1/admin/orders/${created.body.order.id}/status`
    const answers = await Promise.all([as(admin).post(path, { status: 'paid' }), as(admin).post(path, { status: 'paid' })])
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409])
    const stored = await app.store.findPage(page.id)
    assert.equal(stored?.plan?.endsAt.toISOString(), '2026-12-28T10:00:00.000Z')
  })

  test('the offer price is the default amount; an admin can set another (a discount) or record it paid at once', async () => {
    const page = await newPage()
    await as(admin).patch('/v1/admin/packages/pro', { salePrice: 25000 })
    const onSale = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'fib' })
    assert.equal(onSale.body.order.amount, 25000)
    const twice = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'cash', quantity: 2 })
    assert.equal(twice.body.order.amount, 30000)
    assert.equal(twice.body.order.months, 2)
    const discounted = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'cash', amount: 10000, paid: true, note: 'Friend of the shop' })
    assert.equal(discounted.body.order.status, 'paid')
    assert.equal(discounted.body.order.amount, 10000)
    assert.equal(discounted.body.page.plan.packageId, 'basic')
    const gift = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'gift' })
    assert.equal(gift.body.order.amount, 0)
    assert.equal((await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'free', method: 'cash' })).body.error, 'free_not_for_sale')
    assert.equal((await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'bitcoin' })).body.field, 'method')
    assert.equal((await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', amount: -5 })).body.field, 'amount')
    assert.equal((await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', quantity: 13 })).body.field, 'quantity')
  })

  test('cancel a waiting order; refund a paid one (its months come off the plan)', async () => {
    const page = await newPage()
    const waiting = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'cash' })
    assert.equal((await as(admin).post(`/v1/admin/orders/${waiting.body.order.id}/status`, { status: 'cancelled', note: 'Changed their mind' })).body.order.status, 'cancelled')
    assert.equal((await as(admin).post(`/v1/admin/orders/${waiting.body.order.id}/status`, { status: 'paid' })).body.error, 'bad_transition')
    // The customer is told their order was turned down (once: the second click changed nothing).
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const told = (await call(app.base, 'GET', '/v1/notifications', { cookie: customer })).body.notices
    assert.equal(told.length, 1)
    assert.equal(told[0].kind, 'order_cancelled')
    assert.equal(told[0].pageId, page.id)
    assert.deepEqual(told[0].data, { packageId: 'basic', pageName: 'Shilan Shop' })

    const first = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', paid: true })
    const second = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', paid: true })
    assert.equal(second.body.page.plan.endsAt, '2027-01-28T10:00:00.000Z')
    const refunded = await as(admin).post(`/v1/admin/orders/${second.body.order.id}/status`, { status: 'refunded' })
    assert.equal(refunded.body.order.status, 'refunded')
    assert.equal(refunded.body.page.plan.endsAt, '2026-12-28T10:00:00.000Z')
    const all = await as(admin).post(`/v1/admin/orders/${first.body.order.id}/status`, { status: 'refunded' })
    assert.equal(all.body.page.plan, null)
    const active = (await call(app.base, 'GET', '/v1/notifications', { cookie: customer })).body.notices.filter((notice: { kind: string }) => notice.kind === 'plan_active')
    assert.equal(active.length, 2, 'each paid order told the customer their plan is active')
    assert.equal(active[0].data.endsAt, '2027-01-28T10:00:00.000Z')
    const audit = await app.store.listAudit(1)
    assert.equal(audit[0]?.action, 'order.refunded')
    assert.equal(audit[0]?.details.planAfter, null)
  })

  test('sales: today, this month, by day (Erbil time), by package and method; refunds drop out', async () => {
    const page = await newPage()
    await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'fib', paid: true })
    await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', paid: true })
    const refund = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro', method: 'cash', paid: true })
    await as(admin).post(`/v1/admin/orders/${refund.body.order.id}/status`, { status: 'refunded' })
    await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'pro3', method: 'zaincash' })
    // 22:30 in Erbil is still the same day there; 21:30 UTC is 00:30 the next day in Erbil.
    app.clock.advance(11.5 * 60 * 60 * 1000)
    // (A super admin's sign-in ends after 2 idle hours.)
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'fib', paid: true })

    const report = await as(admin).get('/v1/admin/sales?days=7')
    assert.equal(report.status, 200)
    assert.deepEqual(report.body.totals.today, { count: 1, amount: 15000 })
    assert.deepEqual(report.body.totals.last7, { count: 3, amount: 60000 })
    assert.deepEqual(report.body.totals.thisMonth, { count: 3, amount: 60000 })
    assert.deepEqual(report.body.totals.all, { count: 3, amount: 60000 })
    assert.deepEqual(report.body.pending, { count: 1, amount: 35000 })
    assert.equal(report.body.byDay.length, 7)
    assert.deepEqual(report.body.byDay.at(-1), { day: '2026-11-29', count: 1, amount: 15000 })
    assert.deepEqual(report.body.byDay.at(-2), { day: '2026-11-28', count: 2, amount: 45000 })
    assert.deepEqual(report.body.byPackage, [
      { id: 'basic', count: 2, amount: 30000 },
      { id: 'pro', count: 1, amount: 30000 },
    ])
    assert.deepEqual(
      report.body.byMethod.map((row: { id: string }) => row.id),
      ['fib', 'cash'],
    )
    const list = await as(admin).get('/v1/admin/orders?status=paid')
    assert.equal(list.body.orders.length, 3)
    assert.equal(list.body.pages[page.id].name, 'Shilan Shop')
    assert.equal(list.body.people[customerId].name, 'Shilan Ahmad')
  })
})

describe('customers order, admins activate', () => {
  test('a customer orders for their own page only; the admin marks it paid', async () => {
    const page = await newPage()
    const strangerPage = await newPage('Not theirs', (await as(admin).post('/v1/admin/users', { name: 'Other' })).body.user.id)
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const mine = await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })
    assert.equal(mine.body.pages.length, 1)
    assert.equal((await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: strangerPage.id, packageId: 'pro2', method: 'fib' } })).status, 404)
    assert.equal((await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'pro2', method: 'gift' } })).body.field, 'method')
    // The old Pro is no longer sold.
    const retired = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'pro', method: 'fib' } })
    assert.equal(retired.status, 409)
    assert.equal(retired.body.error, 'package_off')
    const order = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'pro2', method: 'fib' } })
    assert.equal(order.status, 201)
    assert.equal(order.body.order.amount, 25000)
    assert.equal(order.body.order.months, 2)
    const activity = await app.store.listEvents({ limit: 10, kind: 'activity' })
    assert.deepEqual(
      activity.map((event) => event.action),
      ['order.created', 'auth.login'],
    )
    await as(admin).post(`/v1/admin/orders/${order.body.order.id}/status`, { status: 'paid' })
    const after = await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })
    assert.equal(after.body.pages[0].plan.packageId, 'pro2')
    const ownOrders = (await call(app.base, 'GET', '/v1/my/orders', { cookie: customer })).body.orders
    assert.equal(ownOrders[0].status, 'paid')
    // The customer's own view of an order: what was bought and when, no admin's note or staff and account ids.
    assert.deepEqual(Object.keys(ownOrders[0]).sort(), ['amount', 'createdAt', 'id', 'method', 'months', 'packageId', 'pageId', 'paidAt', 'special', 'status'])
  })

  test('while the page has a running plan, nothing more can be ordered for it until it ends', async () => {
    const page = await newPage()
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const order = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'basic', method: 'fib' } })
    await as(admin).post(`/v1/admin/orders/${order.body.order.id}/status`, { status: 'paid' })
    for (const packageId of ['basic', 'pro3']) {
      const again = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId, method: 'fib' } })
      assert.equal(again.status, 409)
      assert.equal(again.body.error, 'plan_running')
      assert.ok(typeof again.body.endsAt === 'string' && again.body.endsAt > new Date().toISOString())
    }
    // The admin still can (an admin's order and its activation are not limited).
    const byAdmin = await as(admin).post('/v1/admin/orders', { pageId: page.id, packageId: 'basic', method: 'cash' })
    assert.equal(byAdmin.status, 201)
  })
})

describe('notices', () => {
  test('to everyone or to one customer; each sees their own; an admin can take one back', async () => {
    // A made-up password for a test account (gitleaks:allow).
    const other = await as(admin).post('/v1/admin/users', { name: 'Other', email: 'other@example.com', password: 'Other-strong-pass-1' }) // gitleaks:allow
    assert.equal((await as(admin).post('/v1/admin/notifications', { audience: 'user', title: 'Hi', body: 'x' })).body.field, 'userId')
    assert.equal((await as(admin).post('/v1/admin/notifications', { audience: 'all', title: '', body: 'x' })).body.field, 'title')
    const all = await as(admin).post('/v1/admin/notifications', { audience: 'all', title: 'نوێکاری', body: 'Welambot is faster now.' })
    assert.equal(all.status, 201)
    await as(admin).post('/v1/admin/notifications', { audience: 'user', userId: customerId, title: 'Your plan', body: 'Renews soon.' })
    await as(admin).post('/v1/admin/notifications', { audience: 'user', userId: other.body.user.id, title: 'Private', body: 'Only for Other.' })
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const seen = await call(app.base, 'GET', '/v1/notifications', { cookie: customer })
    assert.deepEqual(
      seen.body.notices.map((notice: { title: string }) => notice.title),
      ['Your plan', 'نوێکاری'],
    )
    assert.equal(seen.body.notices[0].createdBy, undefined, 'customers do not see who wrote it')
    assert.equal((await as(admin).get('/v1/admin/notifications')).body.notices.length, 3)
    assert.equal((await as(admin).del(`/v1/admin/notifications/${all.body.notice.id}`)).status, 204)
    assert.equal((await as(admin).del(`/v1/admin/notifications/${all.body.notice.id}`)).status, 404)
    assert.equal((await call(app.base, 'GET', '/v1/notifications', { cookie: customer })).body.notices.length, 1)
  })
})

describe('closing the app', () => {
  test('closed: customers get 503 with the message and cannot sign in; super admins carry on', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const closed = await as(admin).put('/v1/admin/app', { open: false, message: 'Back at 22:00' })
    assert.equal(closed.status, 200)
    assert.equal(closed.body.app.open, false)
    assert.deepEqual((await call(app.base, 'GET', '/v1/status')).body, { open: false, message: 'Back at 22:00', paused: [] })
    const refused = await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })
    assert.equal(refused.status, 503)
    assert.deepEqual(refused.body, { error: 'app_closed', message: 'Back at 22:00' })
    const login = await call(app.base, 'POST', '/v1/auth/login', { body: CUSTOMER })
    assert.equal(login.status, 503)
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: ADMIN })).status, 200)
    assert.equal((await as(admin).get('/v1/admin/overview')).body.app.open, false)
    const prices = await call(app.base, 'GET', '/v1/packages')
    assert.equal(prices.status, 200, 'prices stay readable')
    assert.deepEqual(prices.body.app, { open: false, message: 'Back at 22:00', paused: [] }, 'and say the app is closed, with the message')
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'app.closed')?.details.message, 'Back at 22:00')

    await as(admin).put('/v1/admin/app', { open: true })
    assert.deepEqual((await call(app.base, 'GET', '/v1/status')).body, { open: true, message: '', paused: [] })
    assert.deepEqual((await call(app.base, 'GET', '/v1/packages')).body.app, { open: true, message: '', paused: [] })
    assert.equal((await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })).status, 200)
    assert.equal((await as(admin).put('/v1/admin/app', { open: 'no' })).body.field, 'open')
    assert.equal((await as(admin).put('/v1/admin/app', { open: false, message: 'x'.repeat(501) })).body.field, 'message')
  })
})

describe('pausing screens', () => {
  test('an admin pauses screens with a message; everyone can read which; orders wait while Plans is paused', async () => {
    const page = await newPage()
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const paused = await as(admin).put('/v1/admin/app', { open: true, paused: [{ screen: 'plans', message: 'New prices tonight' }, { screen: 'stats' }] })
    assert.equal(paused.status, 200, JSON.stringify(paused.body))
    assert.deepEqual(paused.body.app.paused, [
      { screen: 'plans', message: 'New prices tonight', until: null },
      { screen: 'stats', message: '', until: null },
    ])
    assert.deepEqual((await call(app.base, 'GET', '/v1/packages')).body.app.paused.map((entry: { screen: string }) => entry.screen), ['plans', 'stats'])
    assert.deepEqual((await call(app.base, 'GET', '/v1/status')).body.paused[0], { screen: 'plans', message: 'New prices tonight', until: null })
    const refused = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'pro2', method: 'fib' } })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error, 'screen_paused')
    // The rest of the app works.
    assert.equal((await call(app.base, 'GET', '/v1/my/pages', { cookie: customer })).status, 200)
    assert.equal((await app.store.listAudit(5)).find((entry) => entry.action === 'app.screens_changed')?.details.paused?.toString(), 'plans,stats')

    // Closing and opening the app leaves the paused screens as they are.
    await as(admin).put('/v1/admin/app', { open: false, message: 'Back soon' })
    await as(admin).put('/v1/admin/app', { open: true })
    assert.equal((await as(admin).get('/v1/admin/app')).body.app.paused.length, 2)

    await as(admin).put('/v1/admin/app', { open: true, paused: [] })
    const order = await call(app.base, 'POST', '/v1/my/orders', { cookie: customer, body: { pageId: page.id, packageId: 'pro2', method: 'fib' } })
    assert.equal(order.status, 201)

    for (const bad of [[{ screen: 'admin' }], [{ screen: 'plans' }, { screen: 'plans' }], [{ screen: 'home', message: 'x'.repeat(301) }], 'plans', [{ screen: 'home', message: 7 }]]) {
      const answer = await as(admin).put('/v1/admin/app', { open: true, paused: bad })
      assert.equal(answer.status, 400, JSON.stringify(bad))
      assert.equal(answer.body.field, 'paused')
    }

    // A return time: kept and shown to everyone while it is ahead; one in the past, too far, or not a time is refused.
    const now = app.clock.now().getTime()
    const back = new Date(now + 3 * 60 * 60 * 1000)
    const timed = await as(admin).put('/v1/admin/app', { open: true, paused: [{ screen: 'stats', message: '', until: back.toISOString() }] })
    assert.equal(timed.status, 200, JSON.stringify(timed.body))
    assert.equal((await call(app.base, 'GET', '/v1/status')).body.paused[0].until, back.toISOString())
    assert.equal((await app.store.listAudit(5))[0]?.action, 'app.screens_changed')
    const day = 24 * 60 * 60 * 1000
    for (const until of [new Date(now - 60_000).toISOString(), new Date(now + 31 * day).toISOString(), 'tomorrow', 1767225600000]) {
      const answer = await as(admin).put('/v1/admin/app', { open: true, paused: [{ screen: 'stats', until }] })
      assert.equal(answer.status, 400, String(until))
      assert.equal(answer.body.field, 'paused.until')
    }
    // Clearing the time leaves the screen paused.
    const cleared = await as(admin).put('/v1/admin/app', { open: true, paused: [{ screen: 'stats', until: null }] })
    assert.deepEqual(cleared.body.app.paused, [{ screen: 'stats', message: '', until: null }])
    assert.equal((await as(customer).put('/v1/admin/app', { open: true, paused: [] })).status, 403)
  })
})

describe('logs', () => {
  test('failed sign-ins and refusals are security events; customers’ actions are activity; admins’ the audit', async () => {
    await call(app.base, 'POST', '/v1/auth/login', { body: { email: CUSTOMER.email, password: 'wrong-password-123' } })
    await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    await call(app.base, 'POST', '/v1/auth/login', { body: ADMIN, origin: 'https://evil.example' })
    const security = await as(admin).get('/v1/admin/logs?kind=security')
    const actions = security.body.events.map((event: { action: string }) => event.action)
    assert.ok(actions.includes('auth.login_failed'))
    assert.ok(actions.includes('refused.bad_origin'))
    const failed = security.body.events.find((event: { action: string }) => event.action === 'auth.login_failed')
    assert.equal(failed.details.email, CUSTOMER.email)
    assert.equal(security.body.people[customerId].name, 'Shilan Ahmad')
    assert.ok(!JSON.stringify(security.body).includes('wrong-password-123'), 'no password in the log')
    const activity = await as(admin).get('/v1/admin/logs?kind=activity')
    assert.equal(activity.body.events[0].action, 'auth.login')
    const audit = await as(admin).get('/v1/admin/audit')
    assert.equal(audit.body.entries[0].action, 'auth.login')
    assert.equal(audit.body.people[audit.body.entries[0].actorId].role, 'super_admin')
  })

  test('a server error is logged with what went wrong; the visitor sees only a request id', async () => {
    app.store.listPackages = async () => {
      throw new Error('disk on fire')
    }
    const answer = await call(app.base, 'GET', '/v1/packages')
    assert.equal(answer.status, 500)
    assert.deepEqual(Object.keys(answer.body).sort(), ['error', 'requestId'])
    assert.ok(!JSON.stringify(answer.body).includes('disk on fire'))
    const errors = await as(admin).get('/v1/admin/logs?kind=error')
    assert.equal(errors.body.events[0].message, 'Error: disk on fire')
    assert.equal(errors.body.events[0].requestId, answer.body.requestId)
    assert.equal(errors.body.events[0].path, '/v1/packages')
  })

  test('a flood is logged a few times, not thousands', async () => {
    for (let i = 0; i < 30; i += 1) await call(app.base, 'POST', '/v1/auth/login', { body: ADMIN, origin: 'https://evil.example' })
    const events = await app.store.listEvents({ limit: 100, kind: 'security' })
    assert.equal(events.filter((event) => event.action === 'refused.bad_origin').length, 3)
  })

  test('the next page of a log', async () => {
    for (let i = 0; i < 3; i += 1) {
      await as(admin).post('/v1/admin/users', { name: `Person ${i}` })
      app.clock.advance(1000)
    }
    const first = await as(admin).get('/v1/admin/audit?limit=2')
    assert.equal(first.body.entries.length, 2)
    const second = await as(admin).get(`/v1/admin/audit?limit=2&before=${encodeURIComponent(first.body.next)}`)
    assert.equal(second.body.entries.length, 2)
    assert.notEqual(second.body.entries[0].id, first.body.entries[1].id)
    assert.equal((await as(admin).get('/v1/admin/audit?before=yesterday')).status, 400)
  })
})

describe('hostile input', () => {
  test('operators, prototype keys and wrong types are refused, never stored', async () => {
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } })).status, 400)
    assert.equal((await as(admin).post('/v1/admin/users', JSON.parse('{"name":"A","__proto__":{"role":"super_admin"}}'))).body.error, 'unknown_field')
    assert.equal((await as(admin).post('/v1/admin/users', { name: { $gt: '' } })).body.field, 'name')
    assert.equal((await as(admin).post('/v1/admin/pages', { ownerId: { $ne: null }, platform: 'facebook', name: 'x' })).body.field, 'ownerId')
    assert.equal((await as(admin).post('/v1/admin/orders/whatever/status', { status: { $ne: 'paid' } })).body.field, 'status')
    assert.equal((await as(admin).get('/v1/admin/users?limit=abc')).status, 400)
    const users = await app.store.listUsers({ limit: 10 })
    assert.equal(users.length, 2)
  })
})

describe('special offers to one page', () => {
  const inDays = (days: number) => new Date(app.clock.now().getTime() + days * DAY).toISOString()
  const send = (pageId: string, body: object) => as(admin).post(`/v1/admin/pages/${pageId}/offer`, body)
  const state = async (cookie: string) => (await call(app.base, 'GET', '/v1/my/state', { cookie })).body
  const order = (cookie: string, pageId: string, packageId: string) => call(app.base, 'POST', '/v1/my/orders', { cookie, body: { pageId, packageId, method: 'fib' } })

  test('an admin sends a page a package at a special price: checked, told to its owner, shown in the page', async () => {
    const page = await newPage()
    const offer = { packageId: 'pro3', price: 25000, endsAt: inDays(7), note: '  For our first customers.  ' }
    // A price at or above the package's, the free plan, a package off sale, an end gone or too far: refused.
    assert.equal((await send(page.id, { ...offer, price: 35000 })).body.error, 'offer_too_high')
    assert.equal((await send(page.id, { ...offer, price: 0 })).body.field, 'price')
    assert.equal((await send(page.id, { ...offer, packageId: 'free' })).body.error, 'free_not_for_sale')
    assert.equal((await send(page.id, { ...offer, packageId: 'pro' })).body.error, 'package_off')
    assert.equal((await send(page.id, { ...offer, endsAt: inDays(-1) })).body.field, 'endsAt')
    assert.equal((await send(page.id, { ...offer, endsAt: inDays(400) })).body.field, 'endsAt')
    assert.equal((await send(page.id, { ...offer, note: 'x'.repeat(301) })).body.field, 'note')
    assert.equal((await send(page.id, { ...offer, gift: true })).body.error, 'unknown_field')

    const sent = await send(page.id, offer)
    assert.equal(sent.status, 201, JSON.stringify(sent.body))
    assert.equal(sent.body.offer.price, 25000)
    assert.equal(sent.body.offer.packageId, 'pro3')
    assert.equal(sent.body.offer.note, 'For our first customers.')
    assert.equal(sent.body.offer.status, 'open')
    assert.equal((await as(admin).get(`/v1/admin/pages/${page.id}`)).body.offer.id, sent.body.offer.id)

    // The owner is told, and sees it with their pages (the admin's words, without who sent it).
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const mine = await state(customer)
    assert.deepEqual(mine.offers, [{ id: sent.body.offer.id, pageId: page.id, packageId: 'pro3', price: 25000, percent: null, note: 'For our first customers.', endsAt: offer.endsAt }])
    const notice = mine.notices.find((item: { kind: string }) => item.kind === 'special_offer')
    assert.equal(notice.pageId, page.id)
    assert.deepEqual(notice.data, { packageId: 'pro3', price: 25000, endsAt: offer.endsAt, note: 'For our first customers.', pageName: 'Shilan Shop' })
    assert.ok(notice.title.length > 0 && notice.body.includes('25,000'))
    const audit = (await app.store.listAudit(5)).find((entry) => entry.action === 'page.offer_sent')
    assert.equal(audit?.target, page.id)
    assert.equal(audit?.details.listPrice, 35000)

    // Not to a blocked page.
    await as(admin).patch(`/v1/admin/pages/${page.id}`, { status: 'blocked' })
    assert.equal((await send(page.id, offer)).body.error, 'page_blocked')
  })

  test('the customer orders it at the special price, once; also while a plan runs, whose end it then extends', async () => {
    const page = await newPage()
    // A month running.
    await as(admin).post(`/v1/admin/pages/${page.id}/plan`, { packageId: 'basic' })
    const before = (await app.store.findPage(page.id))?.plan
    assert.ok(before)
    await send(page.id, { packageId: 'pro3', price: 25000, endsAt: inDays(7) })
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    // Without the offer: nothing to buy while the plan runs.
    assert.equal((await order(customer, page.id, 'pro2')).body.error, 'plan_running')
    // With it: ordered now, at its price.
    const made = await order(customer, page.id, 'pro3')
    assert.equal(made.status, 201, JSON.stringify(made.body))
    assert.equal(made.body.order.amount, 25000)
    assert.equal(made.body.order.special, true)
    assert.deepEqual((await state(customer)).offers, [], 'used: no longer offered')
    assert.equal((await order(customer, page.id, 'pro3')).body.error, 'plan_running', 'once')
    // Paid: the 3 months go on the end of the running month, as the 3 months.
    await as(admin).post(`/v1/admin/orders/${made.body.order.id}/status`, { status: 'paid' })
    const after = (await app.store.findPage(page.id))?.plan
    assert.equal(after?.packageId, 'pro3')
    assert.equal(after?.startsAt.toISOString(), before.startsAt.toISOString())
    assert.equal(after?.endsAt.toISOString(), '2027-03-28T10:00:00.000Z', 'a month, then 3 more')
    assert.equal(after?.postLimit, 1_000_000)
    // A refund takes those months off again.
    await as(admin).post(`/v1/admin/orders/${made.body.order.id}/status`, { status: 'refunded' })
    assert.equal((await app.store.findPage(page.id))?.plan?.endsAt.toISOString(), before.endsAt.toISOString())
  })

  test('an order turned down gives it back; a new offer replaces the old; an admin withdraws one; one past its day is gone', async () => {
    const page = await newPage()
    const first = (await send(page.id, { packageId: 'pro2', price: 20000, endsAt: inDays(5) })).body.offer
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const made = await order(customer, page.id, 'pro2')
    assert.equal(made.body.order.amount, 20000)
    await as(admin).post(`/v1/admin/orders/${made.body.order.id}/status`, { status: 'cancelled' })
    assert.deepEqual(
      (await state(customer)).offers.map((offer: { id: string }) => offer.id),
      [first.id],
      'turned down: offered again',
    )

    // Another one: the first is withdrawn, with its notice.
    const second = (await send(page.id, { packageId: 'pro3', price: 28000, endsAt: inDays(3) })).body.offer
    const mine = await state(customer)
    assert.deepEqual(
      mine.offers.map((offer: { id: string }) => offer.id),
      [second.id],
    )
    assert.equal(mine.notices.filter((notice: { kind: string }) => notice.kind === 'special_offer').length, 1)
    // A package without the offer, and the offered one: the usual price, then the special one.
    assert.equal((await order(customer, page.id, 'basic')).body.order.amount, 15000)

    // Withdrawn by an admin: gone, with its notice.
    const withdrawn = await as(admin).del(`/v1/admin/pages/${page.id}/offer`)
    assert.equal(withdrawn.status, 200)
    assert.equal(withdrawn.body.offer, null)
    const after = await state(customer)
    assert.deepEqual(after.offers, [])
    assert.equal(after.notices.filter((notice: { kind: string }) => notice.kind === 'special_offer').length, 0)
    assert.equal((await as(admin).get(`/v1/admin/pages/${page.id}`)).body.offer, null)
    assert.ok((await app.store.listAudit(5)).some((entry) => entry.action === 'page.offer_withdrawn'))
    assert.equal((await as(admin).del(`/v1/admin/pages/${page.id}/offer`)).status, 200, 'nothing to withdraw: no change')

    // Past its day: neither shown nor used.
    await send(page.id, { packageId: 'pro3', price: 26000, endsAt: inDays(2) })
    app.clock.advance(3 * DAY)
    // (A sign-in ends after hours idle.)
    const again = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    assert.deepEqual((await state(again)).offers, [])
    assert.equal((await as(admin).get(`/v1/admin/pages/${page.id}`)).body.offer, null)
    const late = await order(again, page.id, 'pro3')
    assert.equal(late.body.order.amount, 35000)
    assert.equal(late.body.order.special, false)
  })
})
