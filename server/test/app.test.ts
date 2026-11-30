import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { SESSION_RULES } from '../src/app.ts'
import { addUser, call, type Running, sessionFrom, signIn, SITE, startApp } from './helpers.ts'

const ADMIN = { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' }
const CUSTOMER = { email: 'customer@example.com', password: 'Customer-pass-2026!' }

let app: Running

beforeEach(async () => {
  app = await startApp()
  await addUser(app.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })
  await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Customer' })
})

afterEach(async () => {
  await app.close()
})

describe('every response', () => {
  test('carries the security headers and a request id', async () => {
    const answer = await call(app.base, 'GET', '/v1/packages')
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(answer.headers.get('x-frame-options'), 'DENY')
    assert.match(answer.headers.get('content-security-policy') ?? '', /default-src 'none'/)
    assert.equal(answer.headers.get('referrer-policy'), 'no-referrer')
    assert.match(answer.headers.get('x-request-id') ?? '', /^[0-9a-f]{16}$/)
  })

  test('unknown paths are 404, wrong methods 405 with Allow', async () => {
    const missing = await call(app.base, 'GET', '/v1/nothing')
    assert.equal(missing.status, 404)
    assert.deepEqual(missing.body, { error: 'not_found' })
    const wrong = await call(app.base, 'DELETE', '/v1/packages')
    assert.equal(wrong.status, 405)
    assert.equal(wrong.headers.get('allow'), 'GET')
  })
})

describe('health', () => {
  test('up, and 503 when the database is down', async () => {
    const up = await call(app.base, 'GET', '/health')
    assert.equal(up.status, 200)
    assert.deepEqual(up.body, { ok: true, release: 'test', db: 'up', fastpay: 'off' })
    app.store.down = true
    const down = await call(app.base, 'GET', '/health')
    assert.equal(down.status, 503)
    assert.equal(down.body.db, 'down')
    const head = await fetch(`${app.base}/health`, { method: 'HEAD' })
    assert.equal(head.status, 503)
    assert.equal(await head.text(), '')
  })
})

describe('CORS', () => {
  test('only the site gets CORS headers, with credentials', async () => {
    const site = await call(app.base, 'GET', '/v1/packages')
    assert.equal(site.headers.get('access-control-allow-origin'), SITE)
    assert.equal(site.headers.get('access-control-allow-credentials'), 'true')
    const other = await call(app.base, 'GET', '/v1/packages', { origin: 'https://evil.example' })
    assert.equal(other.status, 200)
    assert.equal(other.headers.get('access-control-allow-origin'), null)
  })

  test('preflight: yes for the site, nothing for others', async () => {
    const yes = await call(app.base, 'OPTIONS', '/v1/admin/packages/pro', { headers: { 'access-control-request-method': 'PATCH' } })
    assert.equal(yes.status, 204)
    assert.match(yes.headers.get('access-control-allow-methods') ?? '', /PATCH/)
    const no = await call(app.base, 'OPTIONS', '/v1/admin/packages/pro', { origin: 'https://evil.example' })
    assert.equal(no.status, 204)
    assert.equal(no.headers.get('access-control-allow-origin'), null)
    assert.equal(no.headers.get('access-control-allow-methods'), null)
  })
})

describe('packages', () => {
  test('anyone can read them, in order, cached briefly', async () => {
    const answer = await call(app.base, 'GET', '/v1/packages', { origin: null })
    assert.equal(answer.status, 200)
    assert.deepEqual(
      answer.body.packages.map((p: { id: string }) => p.id),
      ['free', 'basic', 'pro2', 'pro3', 'pro'],
    )
    // The 3 months recommended; the old Pro listed (for its plans) but not on sale.
    assert.equal(answer.body.packages[3].recommended, true)
    assert.equal(answer.body.packages[4].enabled, false)
    assert.equal(answer.headers.get('cache-control'), 'public, max-age=30')
  })
})

describe('sign-in', () => {
  test('a wrong password and an unknown e-mail get the same answer', async () => {
    const wrong = await call(app.base, 'POST', '/v1/auth/login', { body: { email: ADMIN.email, password: 'not-the-password-1' } })
    const unknown = await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'nobody@welambot.com', password: 'not-the-password-1' } })
    assert.equal(wrong.status, 401)
    assert.deepEqual(wrong.body, unknown.body)
    assert.equal(unknown.status, 401)
  })

  test('the right password sets an HttpOnly, SameSite=Strict cookie; /me knows the role', async () => {
    const answer = await call(app.base, 'POST', '/v1/auth/login', { body: { email: ' Admin@Welambot.com ', password: ADMIN.password } })
    assert.equal(answer.status, 200)
    assert.equal(answer.body.user.role, 'super_admin')
    const cookie = answer.cookies.find((line) => line.startsWith('wb_session=')) ?? ''
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Strict/)
    assert.match(cookie, /Max-Age=43200/)
    const me = await call(app.base, 'GET', '/v1/auth/me', { cookie: sessionFrom(answer) })
    assert.equal(me.status, 200)
    assert.deepEqual(me.body.user.email, ADMIN.email)
    const audit = await app.store.listAudit(10)
    assert.equal(audit[0]?.action, 'auth.login')
  })

  test('five wrong passwords lock that account for a while, even with the right one', async () => {
    for (let i = 0; i < 5; i += 1) {
      const answer = await call(app.base, 'POST', '/v1/auth/login', { body: { email: ADMIN.email, password: `wrong-password-${i}` } })
      assert.equal(answer.status, 401)
    }
    const locked = await call(app.base, 'POST', '/v1/auth/login', { body: { email: ADMIN.email, password: ADMIN.password } })
    assert.equal(locked.status, 429)
    assert.ok(Number(locked.headers.get('retry-after')) > 0)
  })

  test('a suspended account cannot sign in', async () => {
    const user = await app.store.findUserByEmail(CUSTOMER.email)
    await app.store.updateUser(user?.id ?? '', { status: 'suspended' }, new Date())
    const answer = await call(app.base, 'POST', '/v1/auth/login', { body: CUSTOMER })
    assert.equal(answer.status, 403)
    assert.equal(answer.body.error, 'suspended')
  })

  test('sign-out ends the session and clears the cookie', async () => {
    const cookie = await signIn(app.base, ADMIN.email, ADMIN.password)
    const out = await call(app.base, 'POST', '/v1/auth/logout', { cookie })
    assert.equal(out.status, 204)
    assert.match(out.cookies[0] ?? '', /Max-Age=0/)
    const me = await call(app.base, 'GET', '/v1/auth/me', { cookie })
    assert.equal(me.status, 401)
    assert.equal(app.store.sessionCount(), 0)
  })

  test('a super admin session ends after 2 idle hours, and at 12 hours whatever happens', async () => {
    const cookie = await signIn(app.base, ADMIN.email, ADMIN.password)
    app.clock.advance(SESSION_RULES.super_admin.idleMs - 60_000)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie })).status, 200)
    app.clock.advance(SESSION_RULES.super_admin.idleMs + 60_000)
    const idle = await call(app.base, 'GET', '/v1/auth/me', { cookie })
    assert.equal(idle.status, 401)
    assert.match(idle.cookies[0] ?? '', /Max-Age=0/)

    const again = await signIn(app.base, ADMIN.email, ADMIN.password)
    for (let hour = 0; hour < 12; hour += 1) {
      app.clock.advance(60 * 60 * 1000)
      const answer = await call(app.base, 'GET', '/v1/auth/me', { cookie: again })
      assert.equal(answer.status, hour < 11 ? 200 : 401, `hour ${hour + 1}`)
    }
  })

  test('the session check answers 200 with no user when signed out, and the user when signed in', async () => {
    const out = await call(app.base, 'GET', '/v1/auth/session')
    assert.equal(out.status, 200)
    assert.deepEqual(out.body, { user: null })
    const cookie = await signIn(app.base, ADMIN.email, ADMIN.password)
    const inside = await call(app.base, 'GET', '/v1/auth/session', { cookie })
    assert.equal(inside.body.user.role, 'super_admin')
    const forged = await call(app.base, 'GET', '/v1/auth/session', { cookie: 'wb_session=forged' })
    assert.deepEqual(forged.body, { user: null })
    assert.ok(forged.cookies.some((line) => line.startsWith('wb_session=;')), 'a bad cookie is cleared')
  })

  test('a forged or malformed cookie is refused', async () => {
    const answer = await call(app.base, 'GET', '/v1/auth/me', { cookie: 'wb_session=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })
    assert.equal(answer.status, 401)
    const odd = await call(app.base, 'GET', '/v1/auth/me', { cookie: 'wb_session=<script>' })
    assert.equal(odd.status, 401)
  })
})

describe('changes only come from the site', () => {
  test('another site, a cross-site fetch, or no origin with a cookie: refused', async () => {
    const cookie = await signIn(app.base, ADMIN.email, ADMIN.password)
    const evil = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, origin: 'https://evil.example', body: { price: 1 } })
    assert.equal(evil.status, 403)
    assert.equal(evil.body.error, 'bad_origin')
    const crossSite = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, headers: { 'sec-fetch-site': 'cross-site' }, body: { price: 1 } })
    assert.equal(crossSite.body.error, 'cross_site')
    const noOrigin = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, origin: null, body: { price: 1 } })
    assert.equal(noOrigin.status, 403)
    const pro = (await app.store.findPackage('pro'))?.price
    assert.equal(pro, 30000)
  })

  test('bodies must be JSON, small, and well formed', async () => {
    const cookie = await signIn(app.base, ADMIN.email, ADMIN.password)
    const form = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, rawBody: 'price=1', contentType: 'application/x-www-form-urlencoded' })
    assert.equal(form.status, 415)
    const big = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, rawBody: JSON.stringify({ price: 'x'.repeat(20000) }) })
    assert.equal(big.status, 413)
    const broken = await call(app.base, 'PATCH', '/v1/admin/packages/pro', { cookie, rawBody: '{"price":' })
    assert.equal(broken.status, 400)
    assert.equal(broken.body.error, 'bad_json')
  })
})

describe('roles', () => {
  test('changing prices: signed out 401, a customer 403, a super admin 200', async () => {
    const out = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { body: { price: 16000 } })
    assert.equal(out.status, 401)
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const denied = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { cookie: customer, body: { price: 16000 } })
    assert.equal(denied.status, 403)
    assert.equal(denied.body.error, 'forbidden')
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const saved = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { cookie: admin, body: { price: 16000 } })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.package.price, 16000)
    const listed = await call(app.base, 'GET', '/v1/packages')
    assert.equal(listed.body.packages[1].price, 16000)
    const audit = (await app.store.listAudit(5)).find((entry) => entry.action === 'package.updated')
    assert.deepEqual(audit?.details, { price: 16000 })
  })

  test('customers cannot see accounts or the audit', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    assert.equal((await call(app.base, 'GET', '/v1/admin/users', { cookie: customer })).status, 403)
    assert.equal((await call(app.base, 'GET', '/v1/admin/audit', { cookie: customer })).status, 403)
  })
})

describe('package rules on the server', () => {
  test('offers stay below the price; the free month stays free; one recommended at a time', async () => {
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const high = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { cookie: admin, body: { salePrice: 15000 } })
    assert.equal(high.status, 400)
    assert.equal(high.body.error, 'sale_too_high')
    const free = await call(app.base, 'PATCH', '/v1/admin/packages/free', { cookie: admin, body: { price: 500 } })
    assert.equal(free.body.error, 'free_stays_free')
    const extra = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { cookie: admin, body: { price: 1, admin: true } })
    assert.equal(extra.body.error, 'unknown_field')
    assert.equal(extra.body.field, 'admin')
    const missing = await call(app.base, 'PATCH', '/v1/admin/packages/gold', { cookie: admin, body: { price: 1 } })
    assert.equal(missing.status, 404)

    const offer = await call(app.base, 'PATCH', '/v1/admin/packages/pro3', { cookie: admin, body: { salePrice: 30000, saleEndsAt: '2026-12-31T20:59:59.000Z' } })
    assert.equal(offer.status, 200)
    assert.equal(offer.body.package.salePrice, 30000)
    assert.equal(offer.body.package.saleEndsAt, '2026-12-31T20:59:59.000Z')
    const off = await call(app.base, 'PATCH', '/v1/admin/packages/pro3', { cookie: admin, body: { salePrice: null } })
    assert.equal(off.body.package.saleEndsAt, null)

    const recommend = await call(app.base, 'PATCH', '/v1/admin/packages/basic', { cookie: admin, body: { recommended: true } })
    assert.equal(recommend.status, 200)
    const listed = (await call(app.base, 'GET', '/v1/packages')).body.packages as Array<{ id: string; recommended: boolean }>
    assert.deepEqual(
      listed.filter((p) => p.recommended).map((p) => p.id),
      ['basic'],
    )
  })

  test('a package off sale: not recommended, and the last one on sale stays on', async () => {
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const patch = (id: string, body: object) => call(app.base, 'PATCH', `/v1/admin/packages/${id}`, { cookie: admin, body })
    assert.equal((await patch('pro', { recommended: true })).body.error, 'recommended_off')
    assert.equal((await patch('pro2', { enabled: false })).status, 200)
    assert.equal((await patch('pro3', { enabled: false, recommended: false })).status, 200)
    const last = await patch('basic', { enabled: false, recommended: false })
    assert.equal(last.status, 409)
    assert.equal(last.body.error, 'last_package')
    // Another one on first, then it can go.
    assert.equal((await patch('pro', { enabled: true })).status, 200)
    assert.equal((await patch('basic', { enabled: false, recommended: false })).status, 200)
    const onSale = ((await call(app.base, 'GET', '/v1/packages')).body.packages as Array<{ id: string; enabled: boolean }>).filter((p) => p.id !== 'free' && p.enabled)
    assert.deepEqual(onSale.map((p) => p.id), ['pro'])
    // Back as they were.
    for (const id of ['basic', 'pro2', 'pro3']) assert.equal((await patch(id, { enabled: true })).status, 200)
    assert.equal((await patch('pro', { enabled: false })).status, 200)
    assert.equal((await patch('pro3', { recommended: true })).status, 200)
  })
})

describe('accounts (super admin)', () => {
  test('lists accounts and changes another account’s role; sessions end on a change', async () => {
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const customerCookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const list = await call(app.base, 'GET', '/v1/admin/users?limit=10', { cookie: admin })
    assert.equal(list.status, 200)
    assert.equal(list.body.users.length, 2)
    assert.equal(list.body.users[0].signsInWith.password, true)
    const customer = list.body.users.find((u: { email: string }) => u.email === CUSTOMER.email)

    const promoted = await call(app.base, 'PATCH', `/v1/admin/users/${customer.id}`, { cookie: admin, body: { role: 'super_admin' } })
    assert.equal(promoted.status, 200)
    assert.equal(promoted.body.user.role, 'super_admin')
    // Signed out by the change; signs in again with the new role.
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: customerCookie })).status, 401)

    const bad = await call(app.base, 'PATCH', `/v1/admin/users/${customer.id}`, { cookie: admin, body: { role: 'owner' } })
    assert.equal(bad.status, 400)
  })

  test('nobody changes their own role; the last super admin stays', async () => {
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const me = (await app.store.findUserByEmail(ADMIN.email))?.id
    const self = await call(app.base, 'PATCH', `/v1/admin/users/${me}`, { cookie: admin, body: { role: 'user' } })
    assert.equal(self.status, 403)
    assert.equal(self.body.error, 'not_yourself')
    assert.equal(await app.store.countActiveSuperAdmins(), 1)
  })

  test('a suspended account is signed out at once', async () => {
    const admin = await signIn(app.base, ADMIN.email, ADMIN.password)
    const customerCookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const customer = await app.store.findUserByEmail(CUSTOMER.email)
    const answer = await call(app.base, 'PATCH', `/v1/admin/users/${customer?.id}`, { cookie: admin, body: { status: 'suspended' } })
    assert.equal(answer.status, 200)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: customerCookie })).status, 401)
    const audit = await call(app.base, 'GET', '/v1/admin/audit?limit=5', { cookie: admin })
    assert.equal(audit.body.entries[0].action, 'user.blocked')
  })
})

describe('changing a password', () => {
  test('needs the current one, a strong new one, and signs out the other sessions', async () => {
    const first = await signIn(app.base, ADMIN.email, ADMIN.password)
    const second = await signIn(app.base, ADMIN.email, ADMIN.password)
    const wrong = await call(app.base, 'POST', '/v1/auth/password', { cookie: first, body: { current: 'nope-nope-nope', next: 'Another-strong-pass-1' } })
    assert.equal(wrong.status, 403)
    const weak = await call(app.base, 'POST', '/v1/auth/password', { cookie: first, body: { current: ADMIN.password, next: 'short' } })
    assert.equal(weak.body.error, 'password_too_short')
    const done = await call(app.base, 'POST', '/v1/auth/password', { cookie: first, body: { current: ADMIN.password, next: 'Another-strong-pass-1' } })
    assert.equal(done.status, 204)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: first })).status, 200)
    assert.equal((await call(app.base, 'GET', '/v1/auth/me', { cookie: second })).status, 401)
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: { email: ADMIN.email, password: ADMIN.password } })).status, 401)
    assert.equal((await call(app.base, 'POST', '/v1/auth/login', { body: { email: ADMIN.email, password: 'Another-strong-pass-1' } })).status, 200)
  })
})

describe('devices and activity (Profile)', () => {
  const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
  const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'
  const signInOn = async (ua: string) => {
    const answer = await call(app.base, 'POST', '/v1/auth/login', { body: CUSTOMER, headers: { 'user-agent': ua } })
    assert.equal(answer.status, 200)
    return sessionFrom(answer)
  }

  test('each signed-in device is listed (this one marked); one or all others can be signed out', async () => {
    const phone = await signInOn(PHONE_UA)
    const desktop = await signInOn(DESKTOP_UA)
    const listed = await call(app.base, 'GET', '/v1/my/devices', { cookie: phone })
    assert.equal(listed.status, 200)
    const devices = listed.body.devices as { id: string; current: boolean; browser: string; os: string; kind: string; ip: string }[]
    assert.equal(devices.length, 2)
    const me = devices.find((device) => device.current)
    const other = devices.find((device) => !device.current)
    assert.deepEqual([me?.browser, me?.os, me?.kind], ['Chrome', 'Android', 'phone'])
    assert.deepEqual([other?.browser, other?.os, other?.kind], ['Edge', 'Windows', 'desktop'])
    // A public id only: never the session's own id, nor the full address.
    assert.match(me?.id ?? '', /^[0-9a-f]{16}$/)
    assert.ok(!JSON.stringify(listed.body).includes('127.0.0.1'))

    assert.equal((await call(app.base, 'DELETE', `/v1/my/devices/${me?.id}`, { cookie: phone })).body.error, 'current_device')
    assert.equal((await call(app.base, 'DELETE', '/v1/my/devices/0000000000000000', { cookie: phone })).status, 404)
    assert.equal((await call(app.base, 'DELETE', `/v1/my/devices/${other?.id}`, { cookie: phone })).status, 204)
    assert.equal((await call(app.base, 'GET', '/v1/my/devices', { cookie: desktop })).status, 401)

    const third = await signInOn(DESKTOP_UA)
    const ended = await call(app.base, 'POST', '/v1/my/devices/sign-out-others', { cookie: phone })
    assert.deepEqual(ended.body, { ended: 1 })
    assert.equal((await call(app.base, 'GET', '/v1/my/devices', { cookie: third })).status, 401)
    assert.equal((await call(app.base, 'GET', '/v1/my/devices', { cookie: phone })).body.devices.length, 1)

    // The history: the sign-ins and sign-outs, each with the device it came from; nothing of other accounts.
    const activity = (await call(app.base, 'GET', '/v1/my/activity', { cookie: phone })).body.activity as { action: string; device: string | null }[]
    const actions = activity.map((item) => item.action)
    assert.ok(actions.includes('auth.login') && actions.includes('device.signed_out') && actions.includes('devices.signed_out_others'), actions.join())
    assert.ok(activity.filter((item) => item.action === 'devices.signed_out_others').every((item) => item.device === me?.id))
  })

  test('the cache reset asks the browser to drop its cached answers, nothing else', async () => {
    const cookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const answer = await call(app.base, 'POST', '/v1/my/cache-reset', { cookie })
    assert.equal(answer.status, 204)
    assert.equal(answer.headers.get('clear-site-data'), '"cache"')
  })
})
