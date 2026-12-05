// The real API for the admin console's QA: Welambot's own server code (server/src) with its in-memory
// store, seeded with customers, pages, plans, orders and logs. Browser contexts reach it through
// Playwright as https://api.welambot.com, the way the site does in production: every request arrives from
// the site's origin, as a same-site request, with that context's own sign-in cookie and address.
import { createServer } from 'node:http'

export const API_URL = 'https://api.welambot.com'
export const QA_ADMIN = { email: 'admin@welambot.com', password: 'qa-only-password' }
export const QA_CUSTOMER = { email: 'karwan@example.com', password: 'customer-qa-pass' }

const DAY = 24 * 60 * 60 * 1000

/** The seeded world, so checks can compare what the console shows with what is stored. */
export const SEED = {
  customers: [
    { key: 'karwan', name: 'Karwan Ali', email: QA_CUSTOMER.email, phone: '+964 750 111 2233', password: QA_CUSTOMER.password },
    { key: 'shilan', name: 'شیلان ئەحمەد', email: 'shilan@example.com', phone: '+964 751 222 3344' },
    { key: 'dara', name: 'Dara Omar', email: null, phone: '+964 770 333 4455' },
    { key: 'rozhan', name: 'ڕۆژان کەریم', email: 'rozhan@example.com', phone: null },
    { key: 'ahmed', name: 'أحمد سعيد', email: 'ahmed@example.com', phone: '+964 780 444 5566' },
    { key: 'blocked', name: 'Blocked Shop', email: 'blocked@example.com', phone: null, status: 'suspended' },
  ],
  pages: [
    { key: 'aras', owner: 'karwan', name: 'Aras Shop', platform: 'facebook', plan: { packageId: 'pro', days: 18 } },
    { key: 'zin', owner: 'karwan', name: 'Zin Cosmetics', platform: 'instagram', plan: null },
    { key: 'gul', owner: 'shilan', name: 'گوڵی شیلان', platform: 'facebook', plan: { packageId: 'basic', days: 2 } },
    { key: 'nawroz', owner: 'dara', name: 'Nawroz Electronics', platform: 'facebook', plan: { packageId: 'pro3', days: 64 } },
    { key: 'old', owner: 'rozhan', name: 'Rozhan Bakery', platform: 'instagram', plan: { packageId: 'basic', days: -5 } },
    { key: 'baghdad', owner: 'ahmed', name: 'متجر بغداد', platform: 'facebook', plan: null },
    { key: 'spam', owner: 'blocked', name: 'Spam Deals', platform: 'facebook', plan: null, status: 'blocked' },
  ],
  // Paid orders over the last month (days ago), plus some waiting, one cancelled, one refunded.
  orders: [
    { page: 'aras', packageId: 'pro', amount: 30000, method: 'fib', status: 'paid', daysAgo: 12 },
    { page: 'gul', packageId: 'basic', amount: 15000, method: 'fastpay', status: 'paid', daysAgo: 28 },
    { page: 'nawroz', packageId: 'pro3', amount: 80000, method: 'zaincash', status: 'paid', daysAgo: 26 },
    { page: 'old', packageId: 'basic', amount: 15000, method: 'cash', status: 'paid', daysAgo: 35 },
    { page: 'aras', packageId: 'pro', amount: 25000, method: 'fib', status: 'paid', daysAgo: 0 },
    { page: 'gul', packageId: 'basic', amount: 15000, method: 'fib', status: 'paid', daysAgo: 3 },
    { page: 'zin', packageId: 'basic', amount: 15000, method: 'fastpay', status: 'pending', daysAgo: 1 },
    { page: 'baghdad', packageId: 'pro', amount: 30000, method: 'zaincash', status: 'pending', daysAgo: 0 },
    { page: 'old', packageId: 'pro', amount: 30000, method: 'cash', status: 'cancelled', daysAgo: 6 },
    { page: 'nawroz', packageId: 'basic', amount: 15000, method: 'card', status: 'refunded', daysAgo: 9 },
  ],
}

/** A page that goes on to `location` at once (a redirect Playwright still routes). */
export const redirectPage = (location) => `<!doctype html><meta http-equiv="refresh" content="0;url=${location.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`

/** Starts the server code on a local port with the seeded data. */
/**
 * `facebook`: settings over the "off" ones (an app secret and a token key turn Facebook on), with `graph`,
 * a stand-in for Facebook's API (tests/qa-live.mjs).
 */
/**
 * `opsDir`: where the server's backup helper takes requests and reports (tests/qa-admin.mjs runs the real
 * helper there, with Contabo and the server's scripts stood in for); none: backups are off.
 */
/** How long each real-time stream stays open through the stand-in network (liveWindow). */
const LIVE_WINDOW_MS = 1500

export async function startRealApi({ facebook = {}, graph = null, opsDir = null, fastpay = null } = {}) {
  const { createApp } = await import('../server/src/app.ts')
  const { MemoryStore } = await import('../server/src/store.ts')
  const { startingPackages } = await import('../server/src/packages.ts')
  const { hashPassword } = await import('../server/src/security.ts')
  const { silentLogger } = await import('../server/src/log.ts')
  const now = new Date()
  const store = new MemoryStore(startingPackages(now))
  const ids = { users: {}, pages: {}, orders: [] }

  const user = async ({ key, name, email, phone = null, password, role = 'user', status = 'active' }, created) => {
    const id = `usr_qa_${key}`
    await store.createUser({
      id,
      email,
      name,
      role,
      status,
      passwordHash: password ? await hashPassword(password, 10) : null,
      facebookId: password ? null : `fb_${key}`,
      phone,
      createdAt: created,
      updatedAt: created,
      lastLoginAt: null,
    })
    ids.users[key] = id
  }
  await user({ key: 'admin', name: 'Welambot Admin', email: QA_ADMIN.email, password: QA_ADMIN.password, role: 'super_admin' }, new Date(now.getTime() - 60 * DAY))
  for (const [index, customer] of SEED.customers.entries()) await user(customer, new Date(now.getTime() - (50 - index * 6) * DAY))

  for (const [index, page] of SEED.pages.entries()) {
    const created = new Date(now.getTime() - (45 - index * 5) * DAY)
    const plan = page.plan
      ? {
          packageId: page.plan.packageId,
          postLimit: page.plan.packageId === 'basic' ? 50 : page.plan.packageId === 'free' ? 10 : 150,
          startsAt: new Date(now.getTime() - 20 * DAY),
          endsAt: new Date(now.getTime() + page.plan.days * DAY),
          orderId: null,
          source: 'order',
          closedAt: null,
        }
      : null
    const id = `pag_qa_${page.key}`
    await store.createPage({
      id,
      ownerId: ids.users[page.owner],
      platform: page.platform,
      externalId: null,
      name: page.name,
      url: `https://www.facebook.com/${page.key}`,
      status: page.status ?? 'active',
      plan,
      freeTrialAt: plan?.packageId === 'free' ? plan.startsAt : null,
      createdAt: created,
      updatedAt: created,
    })
    ids.pages[page.key] = id
  }

  for (const [index, order] of SEED.orders.entries()) {
    const at = new Date(now.getTime() - order.daysAgo * DAY - (index + 1) * 60 * 1000)
    const pageKey = order.page
    const owner = SEED.pages.find((page) => page.key === pageKey).owner
    const id = `ord_qa_${index}`
    await store.createOrder({
      id,
      userId: ids.users[owner],
      pageId: ids.pages[pageKey],
      packageId: order.packageId,
      months: order.packageId === 'pro3' ? 3 : 1,
      amount: order.amount,
      status: order.status,
      method: order.method,
      note: '',
      createdAt: at,
      updatedAt: at,
      paidAt: order.status === 'paid' || order.status === 'refunded' ? at : null,
      createdBy: index % 2 ? ids.users.admin : ids.users[owner],
    })
    ids.orders.push(id)
  }

  await store.createNotice({ id: 'ntc_qa_1', audience: 'all', userId: null, title: 'بەخێربێن بۆ Welambot', body: 'وەڵامدانەوەی خۆکار بۆ کۆمێنتەکانتان ئامادەیە.', createdAt: new Date(now.getTime() - 4 * DAY), createdBy: ids.users.admin })
  await store.addEvent({ id: 'evt_qa_1', at: new Date(now.getTime() - 3 * 60 * 60 * 1000), kind: 'error', action: 'request.failed', userId: null, ip: '198.51.100.20', path: '/v1/packages', status: 500, message: 'Error: QA example error', requestId: '0123456789abcdef', details: { stack: ['at listPackages (store.ts:120:11)'], method: 'GET' } })
  await store.addEvent({ id: 'evt_qa_2', at: new Date(now.getTime() - 2 * 60 * 60 * 1000), kind: 'security', action: 'auth.login_failed', userId: ids.users.karwan, ip: '198.51.100.21', path: '/v1/auth/login', status: 401, message: null, requestId: 'fedcba9876543210', details: { email: QA_CUSTOMER.email } })
  await store.addEvent({ id: 'evt_qa_3', at: new Date(now.getTime() - 60 * 60 * 1000), kind: 'activity', action: 'auth.login', userId: ids.users.karwan, ip: '198.51.100.22', path: '/v1/auth/login', status: null, message: null, requestId: '00ff00ff00ff00ff', details: {} })

  const config = {
    port: 0,
    mongoUrl: 'mongodb://unused',
    corsOrigins: ['https://welambot.com'],
    trustProxy: true,
    cookieSecure: false,
    release: 'qa1234567',
    passwordCost: 10,
    facebook: { appId: '1873196597026505', appSecret: '', configId: '', graphVersion: 'v27.0', siteUrl: 'https://welambot.com', apiUrl: API_URL, tokenKey: null, ...facebook },
    opsDir,
    fastpay: null,
  }
  // `fastpay`: FastPay stood in for (server/test/fake-fastpay.ts); none: paying online is off.
  // The push services stood in for: what the server sends to a device is kept here (`pushes`), never sent out.
  const pushes = []
  const pushPost = async (url, init) => {
    pushes.push({ url, headers: init.headers, body: init.body })
    return { status: 201 }
  }
  const app = createApp({ store, config, log: silentLogger, graph, random: () => 0, fastpay, pushPost })
  const server = createServer(app.handle)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  let address = 10

  /** Routes this browser context's API calls to the server, with its own cookie and address. */
  async function attach(context) {
    const jar = new Map()
    const ip = `198.51.100.${(address = (address % 240) + 1)}`
    const calls = []
    // The last event id of this browser's real-time line. A real browser sends it again with the next stream
    // (Last-Event-ID); a routed request does not show it, so it is kept here and sent on its behalf.
    const line = { lastId: null }
    await context.route(`${API_URL}/**`, async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const origin = request.headers().origin
      const cors = origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {}
      if (request.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-allow-headers': 'Content-Type' } })
      }
      calls.push(`${request.method()} ${url.pathname}`)
      const headers = { origin: 'https://welambot.com', 'sec-fetch-site': 'same-site', 'x-forwarded-for': ip, 'user-agent': request.headers()['user-agent'] ?? 'qa' }
      const type = request.headers()['content-type']
      if (type) headers['content-type'] = type
      const lastEvent = request.headers()['last-event-id']
      if (lastEvent) headers['last-event-id'] = lastEvent
      if (jar.size) headers.cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
      if (url.pathname === '/v1/my/live' && request.method() === 'GET') {
        if (!headers['last-event-id'] && line.lastId) headers['last-event-id'] = line.lastId
        return liveWindow(route, url, headers, cors, line)
      }
      let response
      try {
        // Redirects go back to the browser as they are (Facebook sign-in), not followed here.
        response = await fetch(base + url.pathname + url.search, { method: request.method(), headers, body: request.postDataBuffer() ?? undefined, redirect: 'manual' })
      } catch {
        return route.abort('connectionrefused')
      }
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(';')
        const index = pair.indexOf('=')
        const name = pair.slice(0, index)
        const value = pair.slice(index + 1)
        if (!value || /Max-Age=0\b/.test(line)) jar.delete(name)
        else jar.set(name, value)
      }
      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        // Playwright does not route the request a redirect leads to, so the page moves on by itself:
        // that way the next address (Facebook's dialog, stood in for) is routed as well.
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/html; charset=utf-8' }, body: redirectPage(location) })
      }
      const out = { ...cors }
      for (const [key, value] of response.headers) {
        if (!['set-cookie', 'access-control-allow-origin', 'access-control-allow-credentials', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'vary'].includes(key)) out[key] = value
      }
      return route.fulfill({ status: response.status, headers: out, body: Buffer.from(await response.arrayBuffer()) })
    })
    return { calls, ip, forget: () => jar.clear() }
  }

  /**
   * The app's real-time line (server/src/live.ts) through the stand-in network: Playwright answers a routed
   * request in one piece, so the stream is cut into short windows here. What the server sends in its first
   * second and a half goes to the browser, which opens the next stream a second later (as the stream asks)
   * and is sent what came in between by its last event's id, as with the real 25-second streams. `line`
   * keeps that id: the last one of a whole event in what went to the browser, as the browser keeps it.
   */
  async function liveWindow(route, url, headers, cors, line) {
    const stop = new AbortController()
    let response
    try {
      response = await fetch(base + url.pathname + url.search, { headers, signal: stop.signal })
    } catch {
      return route.abort('connectionrefused').catch(() => undefined)
    }
    const chunks = []
    if (response.ok && response.body) {
      const timer = setTimeout(() => stop.abort(), LIVE_WINDOW_MS)
      const reader = response.body.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(Buffer.from(value))
        }
      } catch {
        // The window ended.
      } finally {
        clearTimeout(timer)
      }
    } else {
      chunks.push(Buffer.from(await response.arrayBuffer()))
    }
    const body = Buffer.concat(chunks)
    if (response.ok) {
      const text = body.toString('utf8')
      const whole = text.slice(0, text.lastIndexOf('\n\n') + 2)
      const last = [...whole.matchAll(/^id: ?(\d+)$/gm)].at(-1)?.[1]
      if (last) line.lastId = last
    }
    const out = { ...cors, 'content-type': response.headers.get('content-type') ?? 'text/event-stream', 'cache-control': 'no-store' }
    // The page may have gone meanwhile (a test moved on): nothing to answer then.
    await route.fulfill({ status: response.status, headers: out, body }).catch(() => undefined)
  }

  return {
    store,
    ids,
    base,
    app,
    attach,
    pushes,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
