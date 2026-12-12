// Shared helpers for the QA run: results, static server, pages, timing and the in-page design audit.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DIST = path.join(ROOT, 'dist')
export const OUT = path.join(ROOT, 'qa-report')
export const SHOTS = path.join(OUT, 'screenshots')
export const LANGS = ['ckb', 'ar', 'en']
// Shared CI machines are noisy: timing checks are strict locally and advisory on CI.
export const ON_CI = process.env.CI === 'true'
// Rabar: one Latin file for every language; Kurdish and Arabic letters drawn higher in their own files (index.css).
export const FONT_FILES = ['rabar-latin-v2.woff2', 'rabar-arabic-v2.woff2', 'rabar-arabic-ckb-v2.woff2', 'rabar-arabic-ar-v2.woff2']
export const FONTS_PRESENT = FONT_FILES.every((f) => existsSync(path.join(DIST, 'fonts', f)))

// ---------------------------------------------------------------- results
export const results = []
export const metrics = {}
let currentGroup = 'Setup'

export function group(name) {
  currentGroup = name
  console.log(`\n▸ ${name}`)
}

export function check(name, ok, detail = '', level = 'fail') {
  const status = ok ? 'pass' : level
  results.push({ group: currentGroup, name, status, detail: String(detail) })
  const mark = status === 'pass' ? '✓' : status === 'warn' ? '!' : '✗'
  console.log(`  ${mark} ${name}${detail ? ` — ${detail}` : ''}`)
  return ok
}

export const warnIf = (name, ok, detail) => check(name, ok, detail, 'warn')
/** Timing checks: fail locally, warn on CI. */
export const timing = (name, ok, detail) => check(name, ok, detail, ON_CI ? 'warn' : 'fail')

export async function step(name, fn) {
  try {
    await fn()
  } catch (error) {
    if (process.env.QA_DEBUG) console.log(error)
    check(name, false, `threw: ${String(error?.message ?? error).split("\n")[0]}`)
  }
}

export const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d
export const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance

// ---------------------------------------------------------------- static server (public/_headers, gzip, ranges)
// The site's headers as Cloudflare sends them (public/_headers). vercel.json keeps the same headers for the week
// after the move, while Vercel stays ready as the way back; the build checks compare the two.
export const vercel = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))

/**
 * The rules of a Cloudflare _headers file: an address on its own line (a path, or https:// with a host), its
 * headers indented below it; # starts a comment.
 * @returns {{ pattern: string, headers: { key: string, value: string }[] }[]}
 */
export function headersFileRules(text) {
  const rules = []
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), headers: [] })
      continue
    }
    const colon = line.indexOf(':')
    rules.at(-1)?.headers.push({ key: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() })
  }
  return rules
}
export const cloudflareHeaders = headersFileRules(readFileSync(path.join(ROOT, 'public/_headers'), 'utf8'))

/** The admin console's X-Robots-Tag: on Cloudflare a Transform Rule of the zone, since its addresses have no file. */
export const ADMIN_ROBOTS = 'noindex, nofollow'

/** Whether a _headers path matches (a * at the end matches the rest). Rules for a host (Cloudflare's own addresses) never match here. */
export const headersRuleMatches = (pattern, pathname) => pattern.startsWith('/') && (pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern)

/** The headers Cloudflare adds to a path, by name in lower case: rules in file order, the same header from two rules joined with a comma. */
export function siteHeaders(pathname) {
  const headers = {}
  for (const rule of cloudflareHeaders) {
    if (!headersRuleMatches(rule.pattern, pathname)) continue
    for (const { key, value } of rule.headers) {
      const name = key.toLowerCase()
      headers[name] = headers[name] ? `${headers[name]}, ${value}` : value
    }
  }
  return headers
}
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

export function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    // Pictures of the demo posts (src/data/demo.ts): sent at once, after 1.5 s, or never (the connection drops,
    // as when a server is down), so the placeholder mark can be checked in each case.
    if (url.pathname.startsWith('/qa-pictures/')) {
      const name = url.pathname.slice('/qa-pictures/'.length)
      if (name === 'broken.jpg') {
        req.socket.destroy()
        return
      }
      // The demo person's Facebook picture is a plain figure (tests/assets); posts get a screen of the app.
      const file = name === 'profile.jpg' ? path.join(ROOT, 'tests/assets/avatar.webp') : path.join(DIST, 'media/step-1-ckb.webp')
      const send = () => res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'no-store' }).end(readFileSync(file))
      if (name === 'slow.jpg') setTimeout(send, 1500)
      else send()
      return
    }
    let file = path.join(DIST, decodeURIComponent(url.pathname))
    if (!file.startsWith(DIST)) {
      res.writeHead(400).end()
      return
    }
    const isFile = path.extname(url.pathname) !== ''
    if (!isFile || !existsSync(file) || statSync(file).isDirectory()) {
      if (isFile) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
        return
      }
      file = path.join(DIST, 'index.html')
    }
    const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', ...siteHeaders(url.pathname) }
    // The admin console's noindex is a Transform Rule of the zone on Cloudflare (README, Hosting).
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) headers['x-robots-tag'] = ADMIN_ROBOTS
    // Served over plain http here, so the https upgrade is dropped; production keeps it.
    if (headers['content-security-policy']) {
      headers['content-security-policy'] = headers['content-security-policy'].replace(/;\s*upgrade-insecure-requests/, '')
    }
    let body = readFileSync(file)
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
    if (range && path.extname(file) === '.mp4') {
      const start = range[1] ? Number(range[1]) : 0
      const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
      headers['content-range'] = `bytes ${start}-${end}/${body.length}`
      headers['content-length'] = end - start + 1
      res.writeHead(206, headers).end(body.subarray(start, end + 1))
      return
    }
    if (/^(text\/|image\/svg|application\/json)/.test(headers['content-type']) && /gzip/.test(req.headers['accept-encoding'] ?? '')) {
      body = gzipSync(body, { level: 9 })
      headers['content-encoding'] = 'gzip'
    }
    headers['content-length'] = body.length
    res.writeHead(200, headers).end(body)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

// ---------------------------------------------------------------- pages
export const PERF_OBSERVERS = () => {
  const perf = { lcp: 0, lcpElement: '', cls: 0, shifts: [], longTasks: [], events: [] }
  window.__perf = perf
  const observe = (type, cb, extra = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(cb)).observe({ type, buffered: true, ...extra })
    } catch {
      // Entry type not supported in this browser.
    }
  }
  observe('largest-contentful-paint', (e) => {
    perf.lcp = e.startTime
    perf.lcpElement = e.element ? `${e.element.tagName.toLowerCase()}${e.element.dataset?.qa ? `[${e.element.dataset.qa}]` : ''}` : ''
  })
  observe('layout-shift', (e) => {
    if (e.hadRecentInput) return
    perf.cls += e.value
    perf.shifts.push({ value: e.value, at: e.startTime, nodes: (e.sources ?? []).map((s) => s.node?.nodeName ?? '?').join(',') })
  })
  observe('longtask', (e) => perf.longTasks.push({ start: e.startTime, duration: e.duration }))
  observe(
    'event',
    (e) =>
      perf.events.push({ name: e.name, duration: e.duration, start: e.startTime, target: e.target?.closest?.('[data-qa]')?.dataset.qa ?? e.target?.nodeName ?? '' }),
    { durationThreshold: 16 },
  )
}

export function attachLog(page) {
  const log = { errors: [], warnings: [], failed: [] }
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.errors.push(msg.text())
    else if (msg.type() === 'warning') log.warnings.push(msg.text())
  })
  page.on('pageerror', (error) => log.errors.push(`pageerror: ${error.message}`))
  page.on('response', (response) => {
    if (response.status() >= 400) log.failed.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  page.on('requestfailed', (request) => {
    const error = request.failure()?.errorText ?? ''
    // The demo's picture that never comes, on purpose (startServer), and pictures dropped when leaving a screen.
    if (/^\/qa-pictures\//.test(new URL(request.url()).pathname)) return
    // Some Chromium builds drop the (unused) body of the answer that clears the cache, once its header has done its work.
    if (new URL(request.url()).pathname === '/cache-reset.txt') return
    // A video request the browser cancels itself (it paused or left the screen) is not a failure.
    if (/ERR_ABORTED/.test(error) && /\.(mp4|webp)$/.test(new URL(request.url()).pathname)) return
    // Nor is the real-time line a page closes as it goes (data/realtime.ts).
    if (/ERR_ABORTED/.test(error) && new URL(request.url()).pathname === '/v1/my/live') return
    log.failed.push(`failed ${new URL(request.url()).pathname}: ${error}`)
  })
  return log
}

/**
 * Errors that are expected: the optional Facebook/Instagram logo files that are added by hand,
 * missing font files in CI, and errors a test provokes on purpose.
 */
export function unexpected(log, allow = []) {
  const allowed = (text) =>
    allow.some((re) => re.test(text)) ||
    /\/brand\/[a-z-]+-logo\.svg/.test(text) ||
    (!FONTS_PRESENT && /rabar-.*\.woff2?/.test(text))
  const errors = log.errors.filter((t) => !allowed(t))
  // "Failed to load resource" console lines repeat a failed request; judge them by the request list.
  const failed = log.failed.filter((t) => !allowed(t))
  return { errors: errors.filter((t) => !/Failed to load resource/.test(t) || failed.length > 0), failed }
}

export const ctx = { BASE: '', browser: null }

export async function ready(page) {
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

export async function signIn(page, pageId = 'p1') {
  await page.goto(`${ctx.BASE}/login`)
  await page.locator('[data-qa=facebook-login]').click()
  await page.locator(`[data-qa=select-page-option][data-page=${pageId}]`).click()
  await page.locator('[data-qa=home]').waitFor()
  // The demo store saves shortly after a change; wait for it before reloading anything.
  await page.waitForFunction(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('welambot.demo.v5') ?? 'null')
      return Boolean(saved?.session && saved.selectedPageId)
    } catch {
      return false
    }
  })
}

// ---------------------------------------------------------------- the API, stood in for
// The app reads prices and offers from Welambot's server (api.welambot.com), and the price panel signs a
// super admin in and saves there. The test machine has no network, so every page talks to this stand-in,
// which keeps the same rules: everyone reads the packages; only super admins may change them, and one
// package at most is recommended. The real server keeps the sign-in in an HttpOnly cookie; the stand-in
// remembers it per browser. Rows are kept in the panel's shape (post_limit, sale_price, ...).
export const API_URL = 'https://api.welambot.com'
/** "Unlimited" posts: the same number as the server's and the site's. */
export const UNLIMITED = 1_000_000
// As the server starts them: the free plan; unlimited posts for 1, 2 and 3 months; the old Pro off sale.
export const DEFAULT_ROWS = [
  { id: 'free', price: 0, months: 1, post_limit: 10, recommended: false, enabled: true, days: 30, sale_price: null, sale_ends_at: null, sort: 0 },
  { id: 'basic', price: 15000, months: 1, post_limit: UNLIMITED, recommended: false, enabled: true, days: null, sale_price: null, sale_ends_at: null, sort: 1 },
  { id: 'pro2', price: 25000, months: 2, post_limit: UNLIMITED, recommended: false, enabled: true, days: null, sale_price: null, sale_ends_at: null, sort: 2 },
  { id: 'pro3', price: 35000, months: 3, post_limit: UNLIMITED, recommended: true, enabled: true, days: null, sale_price: null, sale_ends_at: null, sort: 3 },
  { id: 'pro', price: 30000, months: 1, post_limit: 150, recommended: false, enabled: false, days: null, sale_price: null, sale_ends_at: null, sort: 4 },
]
export const QA_ADMIN = { email: 'admin@welambot.com', password: 'qa-only-password' }

const API_FIELDS = { price: 'price', months: 'months', postLimit: 'post_limit', recommended: 'recommended', enabled: 'enabled', days: 'days', salePrice: 'sale_price', saleEndsAt: 'sale_ends_at' }
const apiPackage = (row) => ({
  id: row.id,
  price: row.price,
  months: row.months,
  postLimit: row.post_limit,
  recommended: row.recommended,
  enabled: row.enabled ?? true,
  days: row.days ?? (row.id === 'free' ? 30 : null),
  salePrice: row.sale_price,
  saleEndsAt: row.sale_ends_at,
  sort: row.sort,
})

export async function standInDatabase(
  context,
  { rows = DEFAULT_ROWS, delay = 0, offline = false, users = [QA_ADMIN, { email: 'helper@welambot.com', password: QA_ADMIN.password }], admins = [QA_ADMIN.email], app = null } = {},
) {
  // `app`: the app's state as an admin set it (open, message, paused screens); left out, the answer has none.
  const db = { rows: rows.map((row) => ({ ...row })), log: [], signedIn: null, app }
  const userOf = (email) => ({ id: `usr_${email.split('@')[0]}`, email, name: 'QA', role: admins.includes(email) ? 'super_admin' : 'user' })
  await context.route(`${API_URL}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    if (offline) return route.abort('internetdisconnected')
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    const origin = request.headers().origin
    const cors = origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {}
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST, PATCH, DELETE', 'access-control-allow-headers': 'Content-Type' } })
    }
    db.log.push(`${method} ${url.pathname}`)
    if (url.pathname === '/v1/packages' && method === 'GET') return json(200, { packages: [...db.rows].sort((a, b) => a.sort - b.sort).map(apiPackage), ...(db.app ? { app: db.app } : {}) })
    if (url.pathname === '/v1/auth/login' && method === 'POST') {
      const body = JSON.parse(request.postData() ?? '{}')
      const user = users.find((u) => u.email === body.email && u.password === body.password)
      if (!user) return json(401, { error: 'invalid_credentials' })
      db.signedIn = user.email
      return json(200, { user: userOf(user.email) })
    }
    if (url.pathname === '/v1/auth/me' && method === 'GET') return db.signedIn ? json(200, { user: userOf(db.signedIn) }) : json(401, { error: 'signed_out' })
    if (url.pathname === '/v1/auth/session' && method === 'GET') return json(200, { user: db.signedIn ? userOf(db.signedIn) : null })
    if (url.pathname === '/v1/auth/logout' && method === 'POST') {
      db.signedIn = null
      return route.fulfill({ status: 204, headers: cors })
    }
    const edit = /^\/v1\/admin\/packages\/([^/]+)$/.exec(url.pathname)
    if (edit && method === 'PATCH') {
      if (!db.signedIn) return json(401, { error: 'signed_out' })
      if (!admins.includes(db.signedIn)) return json(403, { error: 'forbidden' })
      const row = db.rows.find((r) => r.id === decodeURIComponent(edit[1]))
      if (!row) return json(404, { error: 'not_found' })
      const body = JSON.parse(request.postData() ?? '{}')
      for (const [key, value] of Object.entries(body)) {
        if (!(key in API_FIELDS)) return json(400, { error: 'unknown_field', field: key })
        // The server's rules: the free plan is counted in days, the others in months; any package is switched.
        if (key === 'days' && row.id !== 'free') return json(400, { error: 'free_only', field: key })
        if (key === 'months' && row.id === 'free') return json(400, { error: 'free_uses_days', field: key })
        row[API_FIELDS[key]] = value
      }
      if (body.recommended === true) for (const other of db.rows) if (other !== row) other.recommended = false
      return json(200, { package: apiPackage(row) })
    }
    return json(404, { error: 'not_found' })
  })
  return db
}

export async function openPage({
  width = 390,
  height,
  lang = 'ckb',
  theme = 'light',
  colorScheme = 'light',
  reducedMotion = 'no-preference',
  route = '/',
  session = false,
  pageId = 'p1',
  perf = true,
  init,
  waitFor,
  db: dbOptions,
  /** The real server code (tests/qa-api.mjs) instead of the stand-in. */
  api,
  /** The browser as a phone says it is (an Android phone, say); none: the headless browser's own. */
  userAgent,
  /** The template editor: 'full' (the preview open) or 'plain' (a first visit: the preview closed). */
  editor = 'full',
} = {}) {
  const mobile = width < 1024
  const context = await ctx.browser.newContext({
    viewport: { width, height: height ?? (mobile ? 844 : 900) },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion,
    colorScheme,
    locale: 'en-US',
    ...(userAgent ? { userAgent } : {}),
  })
  await context.addInitScript(
    ({ lang, theme, editor }) => {
      if (sessionStorage.getItem('qa-seeded')) return
      localStorage.setItem('welambot.settings', JSON.stringify({ lang, theme, sidebarCollapsed: false }))
      // The template editor as a device that looks at the preview left it: the preview open. `editor: 'plain'`:
      // as a first visit finds it, the preview closed.
      if (editor !== 'plain') localStorage.setItem('welambot.editor', JSON.stringify({ preview: true }))
      sessionStorage.setItem('qa-seeded', '1')
    },
    { lang, theme, editor },
  )
  if (init) await context.addInitScript(init)
  const db = api ? await api.attach(context) : await standInDatabase(context, dbOptions)
  // Timing observers keep references to clicked elements, so the memory test runs without them.
  if (perf) await context.addInitScript(PERF_OBSERVERS)
  const page = await context.newPage()
  const log = attachLog(page)
  if (session) await signIn(page, pageId)
  if (!session || route !== '/home') await page.goto(ctx.BASE + route)
  await ready(page)
  if (waitFor) await page.locator(waitFor).first().waitFor()
  return { context, page, log, db }
}

export const dialog = (qa) => `[role=dialog][data-qa="${qa}"]`
export const waitOpen = (page, qa) => page.locator(`${dialog(qa)}[data-state=open]`).first().waitFor({ state: 'attached', timeout: 4000 })
export const waitClosed = (page, qa) => page.locator(dialog(qa)).first().waitFor({ state: 'detached', timeout: 4000 })

export function overlayState(page) {
  return page.evaluate(() => ({
    inert: document.getElementById('root')?.hasAttribute('inert') ?? false,
    locked: document.documentElement.classList.contains('overlay-open'),
    dialogs: document.querySelectorAll('[role=dialog]').length,
    overlay: history.state?.overlay ?? null,
    focus: document.activeElement?.dataset?.qa ?? document.activeElement?.id ?? document.activeElement?.tagName,
  }))
}

export const clean = (s) => !s.inert && !s.locked && s.dialogs === 0 && s.overlay === null

/** Waits for running transitions and one-shot animations, so colours are measured at rest. */
export function settle(page) {
  return page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
}

export async function memory(cdp) {
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const heap = await cdp.send('Runtime.getHeapUsage')
  const dom = await cdp.send('Memory.getDOMCounters')
  return { heapMB: heap.usedSize / 1048576, nodes: dom.nodes, listeners: dom.jsEventListeners, documents: dom.documents }
}

/**
 * Time from the person's tap or key press to the visible response, measured inside the page
 * (the test harness's own delays are not counted). `until` is one of:
 * { selector } appears, { gone } disappears, { attr: [selector, name, value] } is set.
 */
export async function tapTime(page, act, until) {
  await page.evaluate((until) => {
    const t = (window.__tap = { start: 0, at: 0 })
    const done = () => {
      if (until.selector) return Boolean(document.querySelector(until.selector))
      if (until.gone) return !document.querySelector(until.gone)
      if (until.attr) return document.querySelector(until.attr[0])?.getAttribute(until.attr[1]) === until.attr[2]
      return false
    }
    const check = () => {
      if (t.start && !t.at && done()) {
        t.at = performance.now()
        observer.disconnect()
      }
    }
    const observer = new MutationObserver(check)
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    const begin = () => {
      if (!t.start) t.start = performance.now()
    }
    document.addEventListener('pointerdown', begin, { once: true, capture: true })
    document.addEventListener('keydown', begin, { once: true, capture: true })
    document.addEventListener('click', begin, { once: true, capture: true })
    // The phone's back button arrives as a history step.
    window.addEventListener('popstate', begin, { once: true, capture: true })
  }, until)
  await act()
  // history.back() from a script fires no input event; its popstate starts the clock instead.
  await page.waitForFunction(() => window.__tap.at > 0, null, { timeout: 5000 })
  return page.evaluate(() => Math.round(window.__tap.at - window.__tap.start))
}

/** Samples frame times while `action` runs, for `ms` milliseconds. */
export async function frames(page, action, ms = 900) {
  await page.evaluate(() => {
    window.__frames = []
    window.__sampling = true
    let last = performance.now()
    const loop = (now) => {
      window.__frames.push(now - last)
      last = now
      if (window.__sampling) requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  })
  await action()
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    window.__sampling = false
    const list = window.__frames.slice(2).sort((a, b) => a - b)
    const at = (q) => list[Math.min(list.length - 1, Math.floor(q * list.length))] ?? 0
    return { count: list.length, p50: at(0.5), p95: at(0.95), max: list[list.length - 1] ?? 0, janky: list.filter((f) => f > 34).length }
  })
}

// ---------------------------------------------------------------- design tokens the audit allows
// Every colour on screen must be one of these (from src/styles/index.css), in light or dark.
export const PALETTE = {
  light: ['#ffffff', '#f6f7f9', '#edf4ff', '#e4e7ec', '#d0d5dd', '#101828', '#475467', '#5d677a', '#0866ff', '#005aee', '#004ddc', '#0041cb', '#0757d9', '#3a8dff', '#b42318', '#fef3f2', '#b54708', '#fffaeb', '#8a94a6', '#d92d20', 'rgba(8,12,20,0.6)'],
  dark: ['#0b111b', '#0f1724', '#131d2c', '#10284d', '#223044', '#34445c', '#e6ebf2', '#b4bdca', '#9aa4b3', '#0866ff', '#005aee', '#004ddc', '#0041cb', '#7db1ff', '#6aa6ff', '#ffffff', '#ff7a6e', '#33191a', '#f5b94f', '#2a2112', '#7b879a', '#d92d20', 'rgba(0,0,0,0.72)'],
  // Overlays drawn on top of artwork (reel play button, remove-image button).
  shared: ['rgba(16,24,40,0.6)', 'rgba(16,24,40,0.7)', '#ffffff'],
}
// Icons: the water blue, the logo blue when a nav item is current, white on blue or on artwork.
export const ICON_COLORS = { light: ['#3a8dff', '#0866ff', '#005aee', '#0757d9', '#ffffff'], dark: ['#6aa6ff', '#7db1ff', '#0866ff', '#005aee', '#ffffff'] }
// The font family per language: Rabar; Kurdish and Arabic under names whose files draw their letters higher,
// so they sit in the middle (index.css).
export const RABAR = { ckb: 'Rabar Sorani', ar: 'Rabar Arabic', en: 'Rabar' }
// Icons allowed inside the content area: ticks, remove, add, add image, back, play, retry,
// the three reply extras (tag, private message, images) in the reply editor,
// and a post's two actions (like comments, reply): outline when off, solid blue when on.
export const CONTENT_ICONS = ['check', 'x', 'plus', 'image-plus', 'arrow-left', 'play', 'refresh-cw', 'at-sign', 'send', 'image', 'thumbs-up', 'thumbs-up-active', 'message-circle', 'message-circle-active',
  // a scheduled post's clock, the sign-in mark (until the official Facebook file is added), FAQ chevrons
  'clock', 'log-in', 'chevron-down',
  // one icon per landing feature, so each reads at a glance
  'shuffle', 'flag', 'arrow-left-right',
  // each package's badge (solid: gift, star, crown, gem), and the posts-at-once line of its features
  'gift', 'star', 'crown', 'gem', 'file-text',
  // statistics: one icon per figure, and the note on private messages; a paused screen's mark; the order
  // summary's note; choosing a page (a row's way in)
  'messages-square', 'info', 'wrench', 'chevron-right',
  // empty states: one mark for what will fill the place (statistics, templates, posts, reels, a search)
  'chart-column', 'layout-template', 'clapperboard', 'search', 'receipt',
  // a plan's last days (the hourglass in the plan card's note)
  'hourglass',
  // Profile's rows (signing out, the language, the theme)
  'log-out', 'languages', 'sun-moon',
  // the plans' lock (in the message builder); an offer's sign (the weekly offer's card, an admin's offer's card, the
  // order summary's band)
  'lock', 'tag',
  // the message composer: recording and playing a voice, moving a part, uploading a file, taking a part out
  'mic', 'pause', 'square', 'arrow-up', 'arrow-down', 'upload', 'trash-2',
  // a template card's two actions: edit (and delete, the composer's trash-2)
  'pencil',
  // the free plan offered on Home: its button's sparkle
  'sparkles',
  // a post card and the reply preview, as the platforms lay a post out: Instagram's heart, the way to the post
  // itself; the marks of empty places (a page to choose, activity, a failure)
  'heart', 'heart-active', 'external-link', 'flag', 'activity', 'triangle-alert']

// ---------------------------------------------------------------- in-page audit
export function auditInPage({ minTarget, palette, iconColors, contentIcons }) {
  const style = (el) => getComputedStyle(el)
  const rectOf = (el) => el.getBoundingClientRect()
  const hiddenForAll = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      if (n.getAttribute('aria-hidden') === 'true' && !n.matches('svg[data-icon], [data-qa=check], [data-qa=selected], [data-round]')) return true
      const s = style(n)
      if (s.display === 'none' || s.visibility === 'hidden') return true
    }
    return false
  }
  const invisible = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = style(n)
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return true
    }
    const r = rectOf(el)
    return r.width === 0 || r.height === 0
  }
  const srOnly = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const r = rectOf(n)
      if (r.width <= 1 && r.height <= 1 && style(n).overflow === 'hidden') return true
    }
    return false
  }
  const opacity = (el) => {
    let o = 1
    for (let n = el; n; n = n.parentElement) o *= parseFloat(style(n).opacity)
    return o
  }
  const parse = (c) => {
    if (!c) return null
    let m = c.match(/rgba?\(([^)]+)\)/)
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
    }
    m = c.match(/color\(srgb ([^)]+)\)/)
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number)
      return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }
    }
    m = c.match(/^#([0-9a-f]{6})$/i)
    if (m) {
      const v = parseInt(m[1], 16)
      return { r: v >> 16, g: (v >> 8) & 255, b: v & 255, a: 1 }
    }
    return null
  }
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  })
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const background = (el) => {
    const layers = []
    for (let n = el; n; n = n.parentElement) {
      const c = parse(style(n).backgroundColor)
      if (c && c.a > 0) {
        layers.push(c)
        if (c.a >= 1) break
      }
    }
    let base = parse(style(document.body).backgroundColor) ?? { r: 255, g: 255, b: 255, a: 1 }
    for (let i = layers.length - 1; i >= 0; i--) base = blend(layers[i], base)
    return base
  }
  const describe = (el) => {
    const qa = el.closest('[data-qa]')?.dataset.qa
    return `${el.tagName.toLowerCase()}${qa ? `@${qa}` : ''} "${(el.textContent ?? '').trim().slice(0, 24)}"`
  }
  const tokens = palette.map(parse).filter(Boolean)
  const inPalette = (c) => tokens.some((t) => Math.abs(t.r - c.r) <= 3 && Math.abs(t.g - c.g) <= 3 && Math.abs(t.b - c.b) <= 3 && Math.abs(t.a - c.a) <= 0.05)
  const skipArt = (el) => el.closest('[role=img], video, [data-qa=brand-mark]') !== null

  // Text: contrast, type scale, font family
  const texts = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  while (walker.nextNode()) {
    const node = walker.currentNode
    const el = node.parentElement
    if (!el || seen.has(el) || !node.textContent?.trim() || el.closest('script,style,noscript,option')) continue
    seen.add(el)
    if (hiddenForAll(el) || srOnly(el) || invisible(el)) continue
    texts.push(el)
  }
  const contrast = []
  const typeScale = {}
  const families = new Set()
  for (const el of texts) {
    const s = style(el)
    const size = parseFloat(s.fontSize)
    const lh = s.lineHeight === 'normal' ? 'normal' : Math.round(parseFloat(s.lineHeight))
    const key = `${Math.round(size)}/${lh}`
    ;(typeScale[key] ??= []).push(describe(el))
    // A word in another language (the language picker) or the unread count's digits use their own files.
    const island = el.closest('[lang]') && el.closest('[lang]') !== document.documentElement
    if (!island) families.add(s.fontFamily.split(',')[0].replace(/["']/g, '').trim())
    const color = parse(s.color)
    const o = opacity(el)
    // Disabled controls are exempt from contrast rules (WCAG 1.4.3).
    if (!color || color.a === 0 || o < 0.6 || el.closest(':disabled, [aria-disabled=true]')) continue
    const bg = background(el)
    const fg = blend({ ...color, a: color.a * o }, bg)
    const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05)
    const need = size >= 24 ? 3 : 4.5
    contrast.push({ el: describe(el), ratio: Math.round(ratio * 100) / 100, need })
  }

  // Interactive elements: size and name. Links inside running text are exempt from the size rule (WCAG 2.5.8).
  const interactive = [...document.querySelectorAll('a[href], button, [role=button], [role=switch], [role=tab], [role=radio], select, input:not([type=file]):not([type=radio]), textarea, label:has(> input[type=radio])')].filter(
    (el) => !hiddenForAll(el) && !srOnly(el) && !invisible(el) && !el.closest('[inert]'),
  )
  const targets = interactive.map((el) => {
    const r = rectOf(el)
    const input = el.matches('label') ? el.querySelector('input') : null
    const labelled = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : ''
    const name = (el.getAttribute('aria-label') || el.textContent || input?.value || el.getAttribute('placeholder') || labelled || el.closest('label')?.textContent || '').trim()
    return { el: describe(el), w: Math.round(r.width), h: Math.round(r.height), named: name.length > 0, inline: Boolean(el.closest('p') && el.matches('a')) }
  })
  const small = targets.filter((t) => !t.inline && (t.w < minTarget || t.h < minTarget))
  const unnamed = targets.filter((t) => !t.named)

  // Clipped text (ellipsis in use)
  const all = [...document.body.querySelectorAll('*')]
  const truncated = all
    .filter((el) => {
      if (hiddenForAll(el) || srOnly(el) || invisible(el)) return false
      const s = style(el)
      return s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1
    })
    .map(describe)

  // Corners from one scale (index.css --radius-*): 6 px (tags and small marks), 8 px (fields, rows), 10 px
  // (cards and buttons), 12 px (sheets, dialogs, menus), 16 px (a chat bubble in the reply preview) or a pill.
  // Anything else is off-scale.
  const RADII = [6, 8, 10, 12, 16]
  const rounded = []
  // Every colour from the palette (artwork and videos excepted).
  const offPalette = new Map()
  for (const el of all) {
    if (el.closest('[inert]') || invisible(el) || skipArt(el)) continue
    const s = style(el)
    // Visually hidden controls (1px, clipped) show no corners; newer Chrome gives native radios a 50% radius.
    if (!el.closest('[data-round]') && !el.closest('svg') && !srOnly(el)) {
      const corners = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomLeftRadius, s.borderBottomRightRadius]
      const off = corners.find((c) => {
        const r = parseFloat(c)
        return r > 0 && (c.endsWith('%') || (r < 9999 && !RADII.includes(r)))
      })
      if (off) rounded.push(`${describe(el)} ${off}`)
    }
    if (el.closest('svg') && !el.matches('svg')) continue
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    const checks = []
    if (own || el.matches('svg[data-icon]')) checks.push(['color', s.color])
    checks.push(['background', s.backgroundColor])
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') checks.push(['border', s[`border${side}Color`]])
    }
    for (const [prop, value] of checks) {
      const c = parse(value)
      if (!c || c.a === 0) continue
      if (!inPalette(c)) offPalette.set(`${prop} ${value}`, describe(el))
    }
  }

  // Icons: few, in their places, water blue.
  const iconTokens = iconColors.map(parse)
  const icons = [...document.querySelectorAll('svg[data-icon]')].filter((s) => !invisible(s) && !s.closest('[inert]'))
  const misplacedIcons = icons.filter((s) => s.closest('main') && !contentIcons.includes(s.dataset.icon)).map((s) => `${s.dataset.icon} in ${describe(s.parentElement)}`)
  const offColorIcons = icons
    .filter((s) => {
      const c = parse(style(s).color)
      // A status icon (in a pill or a mark that says good, waiting or bad) takes its status colour from the palette;
      // so do the reply preview's, drawn as the platforms draw theirs (grey, a liked heart red).
      if (s.closest('[data-tone], [data-qa=reply-preview]')) return !inPalette(c)
      return !iconTokens.some((t) => Math.abs(t.r - c.r) <= 3 && Math.abs(t.g - c.g) <= 3 && Math.abs(t.b - c.b) <= 3)
    })
    .map((s) => `${s.dataset.icon} ${style(s).color}`)
  // Outline icons are drawn with a 2px stroke; the only solid ones are the package badges and the pages' Paid/Free
  // badges (the same glyphs: the crown, the gift).
  const solidBadge = (s) => s.dataset.style === 'solid' && Boolean(s.closest('[data-qa=package-icon], [data-qa=plan-badge]'))
  const offStroke = icons.filter((s) => s.getAttribute('stroke-width') !== '2' && !solidBadge(s) && !(s.dataset.icon === 'check' && s.closest('[data-qa=check], [data-qa=selected]'))).length

  // Buttons have one shape everywhere (components/ui/button.tsx): as tall as the device's controls, 10px corners,
  // 16px either side of the words and at least 96px wide (a square when it holds an icon alone), its icons 16px.
  const control = parseFloat(style(document.documentElement).getPropertyValue('--wb-control'))
  const offButtons = []
  for (const el of document.querySelectorAll('.wb-solid, .wb-quiet, .wb-ghost')) {
    if (el.closest('[inert]') || invisible(el) || hiddenForAll(el) || srOnly(el)) continue
    const s = style(el)
    const r = rectOf(el)
    const square = Math.abs(r.width - r.height) < 0.5
    const iconSizes = [...el.querySelectorAll('svg')].filter((svg) => !invisible(svg)).map((svg) => Math.round(svg.getBoundingClientRect().width))
    const wrong = [
      Math.abs(r.height - control) > 0.5 && `height ${Math.round(r.height)}`,
      s.borderTopLeftRadius !== '10px' && `corners ${s.borderTopLeftRadius}`,
      !square && (s.paddingInlineStart !== '16px' || s.paddingInlineEnd !== '16px') && `sides ${s.paddingInlineStart}/${s.paddingInlineEnd}`,
      !square && r.width < 95.5 && `width ${Math.round(r.width)}`,
      iconSizes.some((size) => size !== 16) && `icons ${iconSizes.join('/')}`,
    ].filter(Boolean)
    if (wrong.length) offButtons.push(`${describe(el)} ${wrong.join(', ')}`)
  }

  const box = (sel) => {
    const el = document.querySelector(sel)
    return el && !invisible(el) ? el.getBoundingClientRect().toJSON() : null
  }
  const appBar = document.querySelector('[data-qa=app-bar]')
  const sidebar = document.querySelector('[data-qa=sidebar]')
  return {
    dir: document.documentElement.dir,
    lang: document.documentElement.lang,
    dark: document.documentElement.classList.contains('dark'),
    bodyBg: style(document.body).backgroundColor,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    contrastFails: contrast.filter((c) => c.ratio < c.need),
    worstContrast: contrast.sort((a, b) => a.ratio / a.need - b.ratio / b.need).slice(0, 3),
    typeScale: Object.fromEntries(Object.entries(typeScale).map(([k, v]) => [k, { count: v.length, sample: v.slice(0, 2) }])),
    families: [...families],
    targets: targets.length,
    small,
    unnamed,
    truncated,
    rounded,
    buttons: offButtons,
    offPalette: [...offPalette.entries()].map(([k, v]) => `${k} on ${v}`),
    icons: { total: icons.length, names: [...new Set(icons.map((s) => s.dataset.icon))], misplaced: misplacedIcons, offColor: offColorIcons, offStroke },
    // Pictures (a post's, a page's) sit in a [data-qa=picture] box with the Welambot mark: those are content.
    images: [...document.querySelectorAll('img')].filter((i) => !invisible(i) && !i.closest('[data-qa=brand-mark]') && !i.closest('[data-qa=picture]') && !i.matches('[data-round]')).length,
    headings: [...document.querySelectorAll('h1')].filter((h) => !invisible(h) || h.id === 'screen-title').length,
    landmarks: {
      main: document.querySelectorAll('main').length,
      nav: [...document.querySelectorAll('nav')].filter((n) => !invisible(n)).length,
      header: document.querySelectorAll('header').length,
    },
    appBar: appBar
      ? {
          buttons: [...appBar.querySelectorAll('button')].filter((b) => !invisible(b)).map((b) => b.dataset.qa),
          logo: Boolean(appBar.querySelector('svg.text-logo, svg[aria-label=Welambot]')),
          text: appBar.textContent.replace(/\d+/g, '').trim(),
        }
      : null,
    sidebar: sidebar
      ? {
          logo: Boolean(sidebar.querySelector('svg.text-logo')),
          switcher: Boolean(sidebar.querySelector('[data-qa=page-switcher]')),
          openPage: (() => {
            const a = sidebar.querySelector('[data-qa=open-page]')
            return a ? { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') } : null
          })(),
          nav: [...sidebar.querySelectorAll('[data-qa=nav-item]')].map((a) => ({ href: a.getAttribute('href'), icon: a.querySelector('svg[data-icon]')?.dataset.icon ?? '', current: a.getAttribute('aria-current') })),
          account: Boolean(sidebar.querySelector('[data-qa=account]')),
        }
      : null,
    boxes: { menuButton: box('[data-qa=menu-button]'), bell: box('[data-qa=bell]'), main: box('#main') },
  }
}

/** Which font the browser really used for an element's text (from the rendering engine). */
export async function renderedFont(cdp, selector) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
  if (!nodeId) return 'missing'
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
  return fonts.map((f) => `${f.familyName}${f.isCustomFont ? '' : ' (system)'}`).join(' + ')
}
