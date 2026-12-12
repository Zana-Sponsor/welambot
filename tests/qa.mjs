// Welambot QA: every screen at every width, language and theme; every flow and button;
// speed, smoothness and stability. Run after `npm run build:qa`.
// Writes qa-report/report.md, report.json and screenshots/. Locally: CHROME_PATH=/path/to/chrome.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import {
  CONTENT_ICONS,
  DEFAULT_ROWS,
  DIST,
  FONT_FILES,
  FONTS_PRESENT,
  ICON_COLORS,
  RABAR,
  ROOT,
  LANGS,
  OUT,
  PALETTE,
  QA_ADMIN,
  SHOTS,
  auditInPage,
  check,
  clean,
  ctx,
  dialog,
  frames,
  group,
  memory,
  metrics,
  near,
  openPage,
  overlayState,
  ready,
  renderedFont,
  results,
  round,
  settle,
  signIn,
  startServer,
  step,
  tapTime,
  timing,
  unexpected,
  cloudflareHeaders,
  siteHeaders,
  vercel,
  waitClosed,
  waitOpen,
  warnIf,
} from './qa-lib.mjs'
import { adminConsoleFlows, adminLayout } from './qa-admin.mjs'
import { composerDesign, composerFlows, composerStatic, previewMatchesServer, voiceFlows, wavEncoder } from './qa-composer.mjs'
import { emptyStates } from './qa-states.mjs'

const MOBILE_WIDTHS = [320, 360, 375, 390, 414, 430, 768]
const DESKTOP_WIDTHS = [1024, 1280, 1440, 1920]
const TYPE_SCALE = new Set(['11/14', '12/18', '14/22', '16/24', '18/28', '20/30', '24/34', '30/40', '40/52'])
const CLIPS = ['hero', 'step-1', 'step-2', 'step-3']

const SCREENS = [
  { name: 'landing', route: '/', wait: '[data-qa=landing]' },
  { name: 'login', route: '/login', wait: '[data-qa=login]' },
  { name: 'privacy', route: '/privacy', wait: '[data-qa=legal]' },
  { name: 'terms', route: '/terms', wait: '[data-qa=legal]' },
  { name: 'not-found', route: '/no-such-page', wait: '[data-qa=not-found]' },
  { name: 'select-page', route: '/select-page', wait: '[data-qa=select-page]', session: true },
  { name: 'home', route: '/home', wait: '[data-qa=home]', session: true, app: true },
  { name: 'posts', route: '/posts', wait: '[data-qa=posts-screen]', session: true, app: true },
  { name: 'reels', route: '/reels', wait: '[data-qa=reels-screen]', session: true, app: true },
  { name: 'templates', route: '/templates', wait: '[data-qa=templates-screen]', session: true, app: true },
  { name: 'template-new', route: '/templates/new', wait: '[data-qa=template-form]', session: true, app: true },
  { name: 'template-edit', route: '/templates/t1', wait: '[data-qa=template-form]', session: true, app: true },
  { name: 'plans', route: '/plans', wait: '[data-qa=plans-screen]', session: true, app: true },
  { name: 'stats', route: '/stats', wait: '[data-qa=stats-screen]', session: true, app: true },
  { name: 'history', route: '/plans/history', wait: '[data-qa=history]', session: true, app: true },
  { name: 'profile', route: '/profile', wait: '[data-qa=profile-screen]', session: true, app: true },
]

/**
 * The demo account as a new Facebook account: it never had the free plan, and the page that ran it (p2) has no
 * plan now. So p2 and p3 can have it; p1 and p4 keep their paid plans. Saved, then the page is read again.
 */
const newAccount = async (page) => {
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('welambot.demo.v5'))
    data.freeUsed = false
    data.pages = data.pages.map((p) => ({ ...p, freeUsed: false, plan: p.plan?.packageId === 'free' ? null : p.plan }))
    localStorage.setItem('welambot.demo.v5', JSON.stringify(data))
  })
  await page.reload()
}
const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), fullPage, type: 'jpeg', quality: 82 })
const BASE = () => ctx.BASE
const go = async (page, route, wait) => {
  await page.goto(BASE() + route)
  if (wait) await page.locator(wait).first().waitFor()
  await ready(page)
}
const text = (page, selector) => page.locator(selector).first().innerText()
const count = (page, selector) => page.locator(selector).count()
/** The Plans screen's plan card as drawn: its state, the day it ends and its posts (empty strings without one). */
const planCard = (page) =>
  page.evaluate(() => {
    const card = document.querySelector('section[data-qa=plan-card]')
    const read = (qa) => card?.querySelector(`[data-qa=${qa}]`)?.innerText.trim() ?? ''
    return { status: read('plan-status'), ends: read('plan-ends'), posts: read('plan-posts') }
  })
/** A day as the app writes it: year/month/day. */
const YMD = /^20\d\d\/\d\d\/\d\d$/
/** Whole days from today to a year/month/day (the browser and these checks share the machine's clock and zone). */
const daysTo = (ymd) => {
  const [y, m, d] = ymd.trim().split('/').map(Number)
  const now = new Date()
  return Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
}
const toastText = async (page) => {
  await page.locator('[data-qa=toast]').last().waitFor({ timeout: 3000 })
  return page.locator('[data-qa=toast]').last().innerText()
}

// ---------------------------------------------------------------- run
async function main() {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(SHOTS, { recursive: true })
  const server = await startServer()
  ctx.BASE = `http://127.0.0.1:${server.address().port}`
  ctx.browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    // The fake microphone (a beeping sound, no permission question) is what the voice recorder's tests record with.
    args: ['--no-sandbox', '--force-color-profile=srgb', '--font-render-hinting=none', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const only = process.env.QA_ONLY ? new Set(process.env.QA_ONLY.split(',')) : null
  const run = async (name, fn) => {
    if (!only || only.has(name)) await fn()
  }
  try {
    await run('static', staticChecks)
    await run('layout', layoutMatrix)
    await run('landing', landingFlows)
    await run('signin', signInFlows)
    await run('home', homeFlows)
    await run('media', postsAndReels)
    await run('pictures', pictureFlows)
    await run('pages', pageSwitching)
    await run('templates', templateFlows)
    await run('composer', async () => {
      await composerStatic()
      await previewMatchesServer()
      await wavEncoder()
      await composerFlows()
    })
    await run('voice', voiceFlows)
    await run('composer-design', composerDesign)
    await run('states', emptyStates)
    await run('plans', planFlows)
    await run('stats', statsFlows)
    await run('questions', questionFlows)
    await run('paused', pausedFlows)
    await run('back', backButtons)
    await run('profile', profileFlows)
    await run('notifications', notificationFlows)
    await run('menu', menuAndSidebar)
    await run('panels', panelBehaviour)
    await run('database', databaseFlows)
    await run('admin', adminConsoleFlows)
    await run('admin-layout', adminLayout)
    await run('history', historyFlows)
    await run('keyboard', keyboardAndA11y)
    await run('resilience', resilience)
    await run('speed', speed)
    await run('stability', stability)
  } finally {
    await ctx.browser.close()
    server.close()
  }
  writeReport()
}

// ---------------------------------------------------------------- Cloudflare (the move from Vercel, December 2026)
async function cloudflareChecks() {
  const { default: media, byteRange } = await import(new URL('../worker/media.js', import.meta.url).href)
  const { default: worker, ADMIN_ROBOTS, isAdminPath } = await import(new URL('../worker/index.js', import.meta.url).href)
  // vercel.json stays for a week after the move as the way back, so it must send what Cloudflare sends: the same
  // headers on the same paths, apart from HSTS (Vercel added its own) and Cloudflare's own addresses.
  // The admin console's noindex is in worker/index.js on Cloudflare: its addresses have no file of their own, and
  // Cloudflare's rules for a path only reach real files.
  const shape = (rules) => JSON.stringify(rules.map((rule) => [rule.pattern, rule.headers.map((h) => `${h.key}: ${h.value}`).sort()]).sort())
  const fromVercel = vercel.headers.map((rule) => ({ pattern: rule.source.replace('(.*)', '*'), headers: rule.headers }))
  const onPaths = cloudflareHeaders
    .filter((rule) => rule.pattern.startsWith('/'))
    .map((rule) => ({ ...rule, headers: rule.headers.filter((h) => h.key !== 'Strict-Transport-Security') }))
  const vercelAdmin = fromVercel.filter((rule) => rule.pattern === '/admin' || rule.pattern === '/admin/*')
  check(
    'Cloudflare (public/_headers) and Vercel (vercel.json, the way back) send the same headers on the same paths',
    shape(onPaths) === shape(fromVercel.filter((rule) => !vercelAdmin.includes(rule))),
    `${onPaths.length} and ${fromVercel.length - vercelAdmin.length} rules`,
  )
  check(
    '…and on the admin console, the same noindex from the worker',
    vercelAdmin.length === 2 && vercelAdmin.every((rule) => rule.headers.length === 1 && rule.headers[0].key === 'X-Robots-Tag' && rule.headers[0].value === ADMIN_ROBOTS),
  )
  check('…and HSTS as Vercel sent it: two years, subdomains included, preload', siteHeaders('/')['strict-transport-security'] === 'max-age=63072000; includeSubDomains; preload')
  const hosts = cloudflareHeaders.filter((rule) => !rule.pattern.startsWith('/'))
  check(
    '…Cloudflare’s own addresses (workers.dev, the previews) and the test address stay out of search engines',
    ['https://:version.:subdomain.workers.dev/*', 'https://next.welambot.com/*'].every((pattern) => hosts.some((rule) => rule.pattern === pattern && rule.headers.some((h) => h.key === 'X-Robots-Tag' && h.value === 'noindex'))),
    hosts.map((rule) => rule.pattern).join(' '),
  )
  const wrangler = JSON.parse(
    readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n'),
  )
  check(
    'wrangler.jsonc: the files from dist, index.html for a screen’s address, code only for /media/* and /admin, and no address of the site attached (that happens at the move)',
    wrangler.assets?.directory === './dist' &&
      wrangler.assets?.not_found_handling === 'single-page-application' &&
      JSON.stringify(wrangler.assets?.run_worker_first) === '["/media/*","/admin","/admin/*"]' &&
      wrangler.main === 'worker/index.js' &&
      !('routes' in wrangler) &&
      !('route' in wrangler),
  )

  // Cloudflare sends a static file whole even when only part was asked for; Safari will not play a video that way,
  // so worker/media.js answers /media/* in parts.
  const video = readFileSync(path.join(DIST, 'media/hero-ckb.mp4'))
  const size = video.length
  const assets = {
    fetch: async (request) =>
      request.headers.get('If-None-Match') === '"v1"'
        ? new Response(null, { status: 304, headers: { ETag: '"v1"' } })
        : new Response(request.method === 'HEAD' ? null : video, { headers: { 'Content-Type': 'video/mp4', ETag: '"v1"', 'Content-Length': String(size) } }),
  }
  const ask = (headers = {}, method = 'GET') => media.fetch(new Request('https://welambot.com/media/hero-ckb.mp4', { method, headers }), { ASSETS: assets })
  const bytes = async (response) => Buffer.from(await response.arrayBuffer())
  const whole = await ask()
  check('Cloudflare, a video asked for whole: 200, the whole file, and it says parts may be asked for', whole.status === 200 && whole.headers.get('accept-ranges') === 'bytes' && (await bytes(whole)).equals(video))
  const first = await ask({ Range: 'bytes=0-1' })
  check(
    '…its first two bytes (what Safari asks first): 206 with Content-Range, those two bytes only',
    first.status === 206 && first.headers.get('content-range') === `bytes 0-1/${size}` && first.headers.get('content-length') === '2' && (await bytes(first)).equals(video.subarray(0, 2)),
    `${first.status} ${first.headers.get('content-range')}`,
  )
  const rest = await ask({ Range: 'bytes=1000-' })
  const last = await ask({ Range: 'bytes=-500' })
  check(
    '…from a byte to the end, and its last 500 bytes',
    rest.status === 206 && rest.headers.get('content-range') === `bytes 1000-${size - 1}/${size}` && (await bytes(rest)).equals(video.subarray(1000)) && last.status === 206 && (await bytes(last)).equals(video.subarray(size - 500)),
  )
  const past = await ask({ Range: `bytes=${size}-` })
  const several = await ask({ Range: 'bytes=0-1, 5-9' })
  const changed = await ask({ Range: 'bytes=0-1', 'If-Range': '"v0"' })
  check(
    '…past the end: 416 with the size; several parts at once, or a part of an older copy: the whole file',
    past.status === 416 && past.headers.get('content-range') === `bytes */${size}` && several.status === 200 && (await bytes(several)).length === size && changed.status === 200 && (await bytes(changed)).length === size,
  )
  const current = await ask({ 'If-None-Match': '"v1"' })
  const head = await ask({}, 'HEAD')
  check('…a copy the browser already has: 304, unchanged; a HEAD request: 200 with no body', current.status === 304 && head.status === 200 && head.headers.get('accept-ranges') === 'bytes' && (await bytes(head)).length === 0)
  check(
    '…a header that is not one plain byte range is ignored (the whole file), as the standard allows',
    byteRange('bytes=5-2', 10) === null && byteRange('items=0-1', 10) === null && byteRange('bytes=-', 10) === null && byteRange('bytes=-0', 10) === 'unsatisfiable' && JSON.stringify(byteRange('bytes=8-20', 10)) === '{"start":8,"end":9}',
  )

  // worker/index.js: what runs first sends videos to the part above and adds the admin console's noindex.
  const page = readFileSync(path.join(DIST, 'index.html'))
  const site = {
    fetch: async (request) =>
      new URL(request.url).pathname.startsWith('/media/')
        ? assets.fetch(request)
        : new Response(page, { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': siteHeaders('/')['content-security-policy'] } }),
  }
  const open = (pathname, headers = {}) => worker.fetch(new Request(`https://welambot.com${pathname}`, { headers }), { ASSETS: site })
  const [adminPage, user, home, clip] = await Promise.all([open('/admin'), open('/admin/users'), open('/'), open('/media/hero-ckb.mp4', { Range: 'bytes=0-1' })])
  check(
    'Cloudflare, the admin console (/admin and below): noindex, nofollow added to the page Cloudflare sends; other pages untouched; videos still in parts',
    adminPage.headers.get('x-robots-tag') === ADMIN_ROBOTS &&
      user.headers.get('x-robots-tag') === ADMIN_ROBOTS &&
      user.status === 200 &&
      (await bytes(user)).equals(page) &&
      Boolean(user.headers.get('content-security-policy')) &&
      home.headers.get('x-robots-tag') === null &&
      clip.status === 206 &&
      clip.headers.get('content-range') === `bytes 0-1/${size}`,
    `${adminPage.headers.get('x-robots-tag')} · ${home.headers.get('x-robots-tag')} · ${clip.status}`,
  )
  check('…and nothing else counts as the console', !isAdminPath('/administrator') && !isAdminPath('/') && isAdminPath('/admin/packages'))
}

// ---------------------------------------------------------------- build and assets
async function staticChecks() {
  group('Build and assets')
  const html = readFileSync(path.join(DIST, 'index.html'), 'utf8')
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)
  const hash = inline ? `sha256-${createHash('sha256').update(inline[1]).digest('base64')}` : ''
  const csp = siteHeaders('/')['content-security-policy'] ?? ''
  check('Security policy allows the startup script by hash', Boolean(hash) && csp.includes(`'${hash}'`), hash)
  check('No unsafe-inline or unsafe-eval in the policy', !/unsafe-(inline|eval)/.test(csp))
  await cloudflareChecks()
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  let jsGzip = 0
  let cssGzip = 0
  for (const asset of assets) {
    const body = readFileSync(path.join(DIST, asset))
    const gz = gzipSync(body, { level: 9 }).length
    if (asset.endsWith('.js')) jsGzip += gz
    if (asset.endsWith('.css')) cssGzip += gz
  }
  metrics.jsGzipKB = round(jsGzip / 1024)
  metrics.cssGzipKB = round(cssGzip / 1024)
  // Budget measured on the real Vite build: 124.5 KB in CI with the app's own icons and CSS motion; raised to
  // 150 KB by the owner for lucide-react, shadcn/ui (buttons, switches, tabs) and motion (December 2026). The
  // offline bundler's figure here counts only the entry file.
  check('JavaScript ≤ 150 KB gzip (React included, all three languages)', jsGzip <= 150 * 1024, `${metrics.jsGzipKB} KB`)
  check('CSS ≤ 15 KB gzip', cssGzip <= 15 * 1024, `${metrics.cssGzipKB} KB`)
  const entry = assets.find((asset) => asset.endsWith('.js'))
  check(
    'The long legal texts are not in the first download (they come with their page)',
    Boolean(entry) && !readFileSync(path.join(DIST, entry), 'utf8').includes('delete-data') && readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js')).length > 1,
    entry,
  )
  check(
    'index.html shows the loading sign until the app starts: the Welambot mark inside the ring, over the window',
    /<div id="root"><\/div>\s*<!--[\s\S]*?-->\s*<div id="wb-boot" class="wb-boot" role="status"/.test(html) && /<svg class="wb-ring" viewBox="0 0 56 56"/.test(html) && !/linearGradient/.test(html) && html.includes('class="wb-boot-mark"'),
  )
  const fontKB = FONTS_PRESENT ? round(FONT_FILES.reduce((n, f) => n + statSync(path.join(DIST, 'fonts', f)).size, 0) / 1024) : 0
  metrics.fontKB = fontKB
  warnIf('Font files present (public/fonts)', FONTS_PRESENT, FONTS_PRESENT ? `${fontKB} KB for the three languages (each page loads one pair)` : `add ${FONT_FILES.join(', ')} to public/fonts`)
  // The page's first script preloads its language's pair (it knows the language before anything else loads).
  check(
    'Fonts are preloaded, the pair of the page’s language',
    html.includes("link.rel = 'preload'") &&
      html.includes("'/fonts/rabar-' + name + '.woff2'") &&
      html.includes("lang === 'en' ? 'arabic-v2' : 'arabic-' + lang + '-v2'") &&
      html.includes("[arabic, 'latin-v2']"),
  )
  check('Theme colour is white (light) before the app starts', html.includes('<meta name="theme-color" content="#ffffff"'))

  // What Welambot is, in plain English, for search engines, link previews and AI assistants: most of them read the
  // page without running it. The same facts in the description, the link preview, the schema.org data and llms.txt.
  const meta = (name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1] ?? ''
  const english = (text) => /^[\x20-\x7E]+$/.test(text) && /Facebook/.test(text)
  const email = readFileSync(path.join(ROOT, 'src/data/catalog.ts'), 'utf8').match(/email: '([^']+)'/)?.[1]
  let graph = []
  try {
    graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '{}')['@graph'] ?? []
  } catch {
    graph = []
  }
  const node = (type) => graph.find((item) => item['@type'] === type)
  const app = node('WebApplication')
  const org = node('Organization')
  const pages = graph.filter((item) => item['@type'] === 'WebPage').map((item) => item.url).join()
  const image = meta('og:image')
  check(
    'For search engines, link previews and AI: an English description, its link preview (title, text, the logo at an https address) and Welambot’s name',
    english(meta('description')) &&
      meta('description').length <= 160 &&
      english(meta('og:title')) &&
      meta('og:description') === meta('description') &&
      meta('og:type') === 'website' &&
      meta('og:site_name') === 'Welambot' &&
      meta('application-name') === 'Welambot' &&
      meta('twitter:card') === 'summary' &&
      image === 'https://welambot.com/brand/welambot-icon-512.png' &&
      existsSync(path.join(DIST, 'brand/welambot-icon-512.png')),
    `${meta('description')} | ${meta('og:title')} | ${image}`,
  )
  check(
    'Schema.org data that parses: who makes it (its support email, as the app’s), the web app in three languages with what it does, and its two policies',
    org?.name === 'Welambot' &&
      org?.email === email &&
      org?.contactPoint?.email === email &&
      app?.applicationCategory === 'BusinessApplication' &&
      app?.inLanguage?.join() === 'ckb,ar,en' &&
      english(app?.description ?? '') &&
      (app?.featureList?.length ?? 0) >= 5 &&
      // Orders and products were taken out of Welambot: what it does says nothing of them.
      !(app?.featureList ?? []).some((line) => /order|product/i.test(line)) &&
      node('WebSite')?.url === 'https://welambot.com/' &&
      pages === 'https://welambot.com/privacy,https://welambot.com/terms' &&
      !html.includes('7XX'),
    JSON.stringify({ types: graph.map((item) => item['@type']), email: org?.email, pages }),
  )
  const llms = existsSync(path.join(DIST, 'llms.txt')) ? readFileSync(path.join(DIST, 'llms.txt'), 'utf8') : ''
  check(
    'llms.txt for AI assistants: Welambot in plain English (its name, a one-line summary, then sections), with the privacy policy, the terms of use and the support email',
    llms.startsWith('# Welambot\n\n> ') &&
      /^[\n\x20-\x7E]+$/.test(llms) &&
      llms.includes('](https://welambot.com/privacy)') &&
      llms.includes('](https://welambot.com/terms)') &&
      llms.includes(`Email: ${email}`) &&
      !/order form|take orders|products/i.test(llms) &&
      (llms.match(/^## /gm)?.length ?? 0) >= 4,
    `${llms.length} characters`,
  )
  check(
    'Without JavaScript the page still says, in English, what Welambot is and links its policies',
    /<noscript>[\s\S]*Welambot automatically replies[\s\S]*href="\/privacy"[\s\S]*href="\/terms"[\s\S]*<\/noscript>/.test(html),
  )

  const media = path.join(DIST, 'media')
  const missing = []
  let videoKB = 0
  let bad = []
  for (const clip of CLIPS) {
    for (const lang of LANGS) {
      for (const ext of ['mp4', 'webp']) {
        const file = path.join(media, `${clip}-${lang}.${ext}`)
        if (!existsSync(file)) {
          missing.push(`${clip}-${lang}.${ext}`)
          continue
        }
        const bytes = readFileSync(file)
        if (ext === 'mp4') {
          videoKB += bytes.length / 1024
          // ISO media with H.264 ('avc1'), the format every browser plays.
          if (bytes.subarray(4, 8).toString() !== 'ftyp' || !bytes.includes(Buffer.from('avc1'))) bad.push(`${clip}-${lang}.mp4`)
          if (bytes.length > 700 * 1024) bad.push(`${clip}-${lang}.mp4 ${round(bytes.length / 1024)} KB`)
        } else if (bytes.subarray(8, 12).toString() !== 'WEBP') bad.push(`${clip}-${lang}.webp`)
      }
    }
  }
  check('Demo recordings: 4 clips × 3 languages, video and poster', missing.length === 0, missing.length ? `missing ${missing.slice(0, 4).join(', ')}` : `${CLIPS.length * LANGS.length} clips`)
  check('Recordings are H.264 MP4 under 700 KB each, posters are WebP', bad.length === 0, bad.length ? bad.join(', ') : `${round(videoKB / LANGS.length)} KB of video per language`)
  metrics.videoKBPerLanguage = round(videoKB / LANGS.length)
  const brand = existsSync(path.join(DIST, 'brand')) ? readdirSync(path.join(DIST, 'brand')) : []
  check(
    'Official Facebook and Instagram logo files are there (public/brand: the owner’s own files)',
    ['facebook-logo.png', 'instagram-logo.png'].every((f) => brand.includes(f)),
    brand.join(', '),
  )
}

// ---------------------------------------------------------------- layout matrix
async function layoutMatrix() {
  group('Layout and design rules (every screen × width × language)')
  const tally = new Map()
  const note = (screen, name, ok, label, detail, level = 'fail') => {
    const key = `${screen}|${name}`
    const entry = tally.get(key) ?? { screen, name, level, runs: 0, fails: [] }
    entry.runs += 1
    if (!ok) entry.fails.push(`${label}: ${detail}`)
    tally.set(key, entry)
  }
  const combos = []
  for (const width of [...MOBILE_WIDTHS, ...DESKTOP_WIDTHS]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
  for (const width of [390, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'dark' })

  for (const { width, lang, theme } of combos) {
    const mobile = width < 1024
    const { context, page, log } = await openPage({ width, lang, theme, route: '/', waitFor: '[data-qa=landing]' })
    let signed = false
    const label = `${width}px ${lang} ${theme}`
    for (const screen of SCREENS) {
      if (screen.session && !signed) {
        await signIn(page)
        signed = true
      }
      await go(page, screen.route, screen.wait)
      await settle(page)
      const a = await page.evaluate(auditInPage, {
        minTarget: mobile ? 40 : 32,
        palette: [...PALETTE[theme], ...PALETTE.shared],
        iconColors: ICON_COLORS[theme],
        contentIcons: CONTENT_ICONS,
      })
      const s = screen.name
      note(s, 'no sideways scrolling', a.overflowX <= 0, label, `${a.overflowX}px too wide`)
      note(s, `touch targets ≥ 40px on phones, 32px on desktop`, a.small.length === 0, label, a.small.slice(0, 2).map((t) => `${t.el} ${t.w}×${t.h}`).join('; '))
      note(s, 'every control has a name', a.unnamed.length === 0, label, a.unnamed.slice(0, 2).map((t) => t.el).join('; '))
      note(s, 'no clipped text', a.truncated.length === 0, label, a.truncated.slice(0, 2).join('; '), FONTS_PRESENT ? 'fail' : 'warn')
      note(s, 'text contrast meets WCAG AA', a.contrastFails.length === 0, label, a.contrastFails.slice(0, 2).map((c) => `${c.el} ${c.ratio}:1`).join('; '))
      const offScale = Object.keys(a.typeScale).filter((k) => !TYPE_SCALE.has(k))
      note(s, 'sizes only from the type scale', offScale.length === 0, label, offScale.map((k) => `${k} ${a.typeScale[k].sample[0]}`).join('; '))
      note(s, 'one font family (Rabar; for Kurdish and Arabic with their letters drawn higher, to the middle)', a.families.length === 1 && a.families[0] === RABAR[lang], label, a.families.join(', '))
      note(s, 'corners from the radius scale (6, 8, 10, 12 px, a bubble or a pill)', a.rounded.length === 0, label, a.rounded.slice(0, 2).join('; '))
      note(s, 'buttons of one shape: the control height, 10px corners, 16px sides, at least 96px wide, 16px icons', a.buttons.length === 0, label, a.buttons.slice(0, 2).join('; '))
      note(s, 'colours only from the palette (one blue)', a.offPalette.length === 0, label, a.offPalette.slice(0, 2).join('; '))
      note(
        s,
        'icons only where needed, water blue, stroke 2',
        a.icons.misplaced.length === 0 && a.icons.offColor.length === 0 && a.icons.offStroke === 0 && a.images === 0,
        label,
        [...a.icons.misplaced, ...a.icons.offColor].slice(0, 2).join('; ') + (a.icons.offStroke ? ` ${a.icons.offStroke} off stroke` : '') + (a.images ? ` ${a.images} images` : ''),
      )
      const navNeeded = !mobile && (screen.app || s === 'landing')
      note(s, 'one h1; main, header and navigation landmarks', a.headings === 1 && a.landmarks.main === 1 && a.landmarks.header >= 1 && (!navNeeded || a.landmarks.nav >= 1), label, `h1=${a.headings} main=${a.landmarks.main} nav=${a.landmarks.nav}`)
      note(s, 'language and direction', a.lang === lang && a.dir === (lang === 'en' ? 'ltr' : 'rtl'), label, `${a.lang} ${a.dir}`)
      const bg = theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(11, 17, 27)'
      note(s, theme === 'light' ? 'white background' : 'dark background', a.bodyBg === bg && a.dark === (theme === 'dark'), label, a.bodyBg)
      if (screen.app) {
        const bar = a.appBar
        const expected = mobile ? ['menu-button', 'bell'] : ['bell']
        note(s, 'app bar: only the menu and the bell (bell only on desktop), no logo', bar && JSON.stringify(bar.buttons) === JSON.stringify(expected) && !bar.logo && bar.text === '', label, JSON.stringify(bar))
        if (mobile && a.boxes.menuButton) {
          const onStart = lang === 'en' ? a.boxes.menuButton.left < width / 2 : a.boxes.menuButton.right > width / 2
          note(s, 'menu button on the start side, bell on the end side', onStart && (lang === 'en' ? a.boxes.bell.left > width / 2 : a.boxes.bell.right < width / 2), label, JSON.stringify(a.boxes.menuButton))
        }
        if (!mobile) {
          const sb = a.sidebar
          const order = ['/home', '/posts', '/reels', '/templates', '/stats', '/plans', '/profile']
          const ok =
            sb &&
            sb.logo &&
            sb.switcher &&
            sb.account &&
            sb.openPage?.href === 'https://www.facebook.com/aras.shop' &&
            sb.openPage.target === '_blank' &&
            /noopener/.test(sb.openPage.rel) &&
            JSON.stringify(sb.nav.map((n) => n.href)) === JSON.stringify(order) &&
            sb.nav.every((n) => n.icon) &&
            sb.nav.filter((n) => n.current === 'page').length === 1
          note(s, 'sidebar: logo, page switch, open page, seven sections with icons, account', ok, label, JSON.stringify(sb).slice(0, 160))
        } else {
          note(s, 'phones: no sidebar until the menu opens', !a.sidebar, label, 'sidebar present')
          // Only the app bar stays on top while the page scrolls: no bar or card pinned in the content.
          const pinned = await page.evaluate(() =>
            [...document.querySelectorAll('main *')].filter((el) => ['sticky', 'fixed'].includes(getComputedStyle(el).position)).map((el) => el.dataset.qa ?? el.tagName),
          )
          note(s, 'phones: nothing pinned in the content (everything scrolls together)', pinned.length === 0, label, pinned.join(', '))
        }
      }
      if (s === 'home') {
        const cards = await count(page, '[data-qa=post-card]')
        const expected = width >= 1280 ? 6 : width >= 768 ? 4 : 3
        note(s, 'latest posts fill whole rows (3 / 4 / 6)', cards === expected, label, `${cards} cards`)
        const stats = await count(page, '[data-qa^=stat]')
        note(s, 'no statistics on the home screen', stats === 0, label, `${stats} stat elements`)
      }
      if (s === 'home' || s === 'posts' || s === 'reels') {
        const marks = await page.evaluate(() =>
          [...document.querySelectorAll('[data-qa=post-card]')].map((c) => {
            const state = c.querySelector('[data-qa=post-state]')
            return {
              active: c.dataset.active === 'true',
              on: c.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'true',
              colour: state ? getComputedStyle(state).color : '',
              marks: state ? state.querySelectorAll('svg, [data-qa=check]').length + c.querySelectorAll('header [data-qa=check]').length : -1,
              words: c.querySelectorAll('[data-qa=post-caption], [data-qa=post-template]').length,
            }
          }),
        )
        const grey = await page.evaluate(() => {
          const probe = document.createElement('span')
          probe.className = 'text-fg-3'
          document.body.append(probe)
          const colour = getComputedStyle(probe).color
          probe.remove()
          return colour
        })
        note(
          s,
          'every card: its state and date in one grey line, on or off alike (no tick, no clock, no blue), the switch saying which; no words, no template line',
          marks.length > 0 && marks.every((m) => m.active === m.on && m.colour === grey && m.marks === 0 && m.words === 0),
          label,
          JSON.stringify(marks.slice(0, 3)),
        )
      }
      if (width === 390 && lang === 'ckb' && theme === 'light' && s === 'home') {
        const cdp = await context.newCDPSession(page)
        await cdp.send('DOM.enable')
        await cdp.send('CSS.enable')
        for (const sel of ['#screen-title', '[data-qa=plan-card] p', '[data-qa=post-card] header p', '[data-qa=reply-button]']) {
          const used = await renderedFont(cdp, sel)
          const ok = /^Rabar(?! \(system\))/.test(used) && !used.includes('+')
          ;(FONTS_PRESENT ? check : warnIf)(`Rendered font for ${sel} is Rabar`, ok, used)
        }
      }
      const shootAll = (width === 390 || width === 1440) && lang === 'ckb' && theme === 'light'
      const shootSome = ['home', 'posts', 'landing', 'templates', 'profile', 'plans'].includes(s) && (width === 390 || width === 1440) && (theme === 'dark' || lang !== 'ckb')
      if (shootAll || shootSome || (width === 320 && lang === 'ckb' && ['home', 'posts', 'landing', 'profile'].includes(s))) {
        await shot(page, `${s}-${width}-${lang}-${theme}`)
      }
    }
    const bad = unexpected(log)
    note('all screens', 'no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, label, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  }
  for (const entry of tally.values()) {
    const detail = entry.fails.length ? `${entry.fails.length}/${entry.runs} failed — ${entry.fails.slice(0, 3).join(' · ')}` : `${entry.runs} checks`
    check(`${entry.screen}: ${entry.name}`, entry.fails.length === 0, detail, entry.level)
  }
}

// ---------------------------------------------------------------- landing
async function landingFlows() {
  group('Landing page')
  await step('Landing: links, sections, videos', async () => {
    const { context, page, log } = await openPage({ width: 1440, route: '/', waitFor: '[data-qa=landing]' })
    const historyLength = await page.evaluate(() => history.length)
    for (const id of ['how', 'packages', 'about', 'contact']) {
      await page.click(`header nav a[href="#${id}"]`)
      await page.waitForTimeout(900)
      const s = await page.evaluate((id) => {
        const section = document.getElementById(id)
        return {
          top: Math.round(section.getBoundingClientRect().top),
          focus: document.activeElement?.id,
          url: location.pathname + location.hash,
          length: history.length,
        }
      }, id)
      const reachedEnd = await page.evaluate(() => Math.ceil(window.scrollY + innerHeight) >= document.documentElement.scrollHeight - 2)
      check(
        `Header link “${id}” scrolls to its section and focuses its heading`,
        (near(s.top, 64, 6) || reachedEnd) && s.focus === `${id}-title` && s.url === '/' && s.length === historyLength,
        `top ${s.top}px, focus ${s.focus}, url ${s.url}`,
      )
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(600)
    const hero = await page.evaluate(() => {
      const v = document.querySelector('[data-qa=demo-video]')
      return { src: v.currentSrc, poster: v.poster, paused: v.paused, muted: v.muted, loop: v.loop, inline: v.playsInline }
    })
    check('Hero video: the recording for this language, muted, looping, inline', /\/media\/hero-ckb\.mp4$/.test(hero.src) && /hero-ckb\.webp$/.test(hero.poster) && hero.muted && hero.loop && hero.inline, hero.src)
    await page.waitForFunction(() => !document.querySelector('[data-qa=demo-video]').paused, null, { timeout: 4000 })
    check('Hero video plays while on screen', true)
    await page.evaluate(() => document.getElementById('contact').scrollIntoView())
    await page.waitForTimeout(500)
    const pausedAway = await page.evaluate(() => document.querySelector('[data-qa=demo-video]').paused)
    check('…and pauses once scrolled away (saves battery)', pausedAway)
    await page.evaluate(() => document.getElementById('how').scrollIntoView())
    await page.waitForFunction(() => [...document.querySelectorAll('#how [data-qa=demo-video]')].every((v) => !v.paused), null, { timeout: 4000 })
    const how = await page.evaluate(() => ({
      videos: document.querySelectorAll('#how [data-qa=demo-video]').length,
      steps: [...document.querySelectorAll('[data-qa=how-step]')].map((b) => b.getAttribute('aria-current')),
      src: document.querySelector('#how [data-qa=demo-video]').currentSrc,
      features: Boolean(document.getElementById('features')),
    }))
    check('Three steps: one phone beside the numbered steps, playing the first one; no features section', how.videos === 1 && how.steps.join() === 'step,,' && /step-1-ckb\.mp4$/.test(how.src) && !how.features, JSON.stringify(how))
    await page.click('[data-qa=how-step][data-step="2"]')
    await page.waitForFunction(() => /step-2-ckb\.mp4$/.test(document.querySelector('#how [data-qa=demo-video]').currentSrc), null, { timeout: 4000 })
    await page.waitForFunction(() => !document.querySelector('#how [data-qa=demo-video]').paused, null, { timeout: 4000 })
    check('A tap on a step shows and plays its recording', (await page.getAttribute('[data-qa=how-step][data-step="2"]', 'aria-current')) === 'step')
    // Playing starts before the length is known on a busy machine: wait for it, then jump to the end.
    await page.waitForFunction(() => Number.isFinite(document.querySelector('#how [data-qa=demo-video]').duration), null, { timeout: 5000 })
    await page.evaluate(() => {
      const video = document.querySelector('#how [data-qa=demo-video]')
      video.currentTime = Math.max(0, video.duration - 0.05)
    })
    await page.waitForFunction(() => document.querySelector('[data-qa=how-step][data-step="3"]').getAttribute('aria-current') === 'step', null, { timeout: 5000 })
    check('When a step’s recording ends, the next step follows', /step-3-ckb\.mp4$/.test(await page.evaluate(() => document.querySelector('#how [data-qa=demo-video]').currentSrc)))
    // The step's recording was just swapped for the next one: its size is known once its first data has come.
    await page.waitForFunction(() => [...document.querySelectorAll('[data-qa=demo-video]')].every((v) => v.readyState >= 1), null, { timeout: 5000 })
    const decoded = await page.evaluate(() => [...document.querySelectorAll('[data-qa=demo-video]')].map((v) => `${v.videoWidth}×${v.videoHeight}`))
    check('Recordings decode at 2× (sharp on phones and retina screens)', decoded.every((d) => d === '780×1520' || d === '780×1040'), decoded.join(', '))

    await page.selectOption('[data-qa=language-select] >> nth=0', 'en')
    await page.waitForFunction(() => document.documentElement.lang === 'en')
    const en = await page.evaluate(() => ({ dir: document.documentElement.dir, title: document.getElementById('screen-title').textContent, src: document.querySelector('[data-qa=demo-video]').currentSrc || document.querySelector('[data-qa=demo-video] source').src }))
    check('Language select: English text, left-to-right, English recordings', en.dir === 'ltr' && /Reply to every comment/.test(en.title) && /hero-en\.mp4$/.test(en.src), `${en.dir} ${en.src.split('/').pop()}`)
    await page.reload()
    await page.locator('[data-qa=landing]').waitFor()
    check('Language choice is kept after reload', (await page.evaluate(() => document.documentElement.lang)) === 'en')

    const contact = await page.evaluate(() => [...document.querySelectorAll('#contact a')].map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })))
    check(
      'Contact: e-mail and Telegram are links (Telegram opens safely in a new tab); the sample phone is not',
      contact.length === 2 && contact[0].href.startsWith('mailto:') && contact[1].href.startsWith('https://t.me/') && contact[1].target === '_blank' && /noopener/.test(contact[1].rel ?? ''),
      JSON.stringify(contact),
    )
    const about = await page.evaluate(() => {
      const el = document.getElementById('about')
      return {
        tag: el.tagName,
        logo: Boolean(el.querySelector('svg[aria-label=Welambot]')),
        icons: el.querySelector('div.grid').querySelectorAll('svg, img').length,
        columns: getComputedStyle(el.querySelector('div.grid')).gridTemplateColumns.split(' ').length,
        policies: [...el.querySelectorAll('a[href^="/privacy"], a[href^="/terms"]')].map((a) => a.getAttribute('href')),
        social: [...el.querySelectorAll('[data-qa=about-social]')].map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
        address: el.querySelector('[data-qa=about-address]')?.textContent.trim() ?? '',
        text: el.querySelectorAll('p').length,
      }
    })
    check(
      'About: policies (privacy, terms, refunds), Facebook (new tab, safely) and the address; no logo or name (the bar has them), no icons, nothing repeated from Contact',
      about.tag === 'FOOTER' &&
        !about.logo &&
        about.icons === 0 &&
        about.policies.join() === '/privacy,/terms,/terms#refunds' &&
        about.social.length === 1 &&
        about.social.every((s) => /^https:\/\//.test(s.href) && s.target === '_blank' && /noopener/.test(s.rel ?? '')) &&
        about.address.length > 0 &&
        about.text === 1,
      `${about.policies.join(' ')} · ${about.social.map((s) => s.href.replace('https://', '')).join(' ')} · ${about.address} · ${about.icons} icons · ${about.columns} columns`,
    )
    const packages = await count(page, '[data-qa=landing-package]')
    check('Package cards: the free plan and three paid packages', packages === 4, `${packages}`)
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => {
        const box = card.getBoundingClientRect()
        const icon = card.querySelector('[data-qa=package-icon]').getBoundingClientRect()
        const lines = [...card.querySelectorAll('[data-qa=package-features] li')]
        return {
          id: card.dataset.package,
          // the sign sits in the middle of the card
          centred: Math.abs(icon.left + icon.width / 2 - (box.left + box.width / 2)) <= 1,
          dots: lines.map((li) => Boolean(li.querySelector('[data-qa=bullet]')) && !li.querySelector('svg')),
          rows: lines.map((li) => Math.round(li.getBoundingClientRect().top)),
          button: Math.round(card.querySelector('a').getBoundingClientRect().bottom),
        }
      }),
    )
    check(
      'Package cards are balanced: the sign, name and price centred; only the package’s own lines (posts at once, months), each with a dot, level across the row; the buttons line up',
      cards.every((c) => c.centred && c.dots.length === 2 && c.dots.every(Boolean)) &&
        cards.every((c) => c.rows.join() === cards[0].rows.join()) &&
        new Set(cards.map((c) => c.button)).size === 1,
      cards.map((c) => `${c.id} ${c.dots.length}`).join(' · '),
    )
    const shared = await page.evaluate(() => document.querySelectorAll('#packages [data-qa=package-includes] li').length)
    check('What every package has is listed once, under the cards', shared === 5, String(shared))
    check('No questions-and-answers section', (await count(page, '#faq, [data-qa=faq-item]')) === 0)
    await page.click('[data-qa=landing-package][data-package=basic] [data-qa=package-start]')
    await page.waitForURL(/\/login\?next=%2Fplans%3Fpackage%3Dbasic$/)
    check('A package’s “Get started” goes straight to sign-in, remembering the package', true)
    await page.goBack()
    await page.locator('[data-qa=landing]').waitFor()
    await page.click('footer a[href="/privacy"]')
    await page.locator('[data-qa=legal]').waitFor()
    const privacy = await page.evaluate(() => ({
      h1: document.querySelector('h1').textContent,
      sections: document.querySelectorAll('main section h2').length,
      deletion: Boolean(document.getElementById('delete-data')),
      // Orders through Messenger were taken out of Welambot, and with them their section.
      orders: Boolean(document.getElementById('orders')) || /order form|Messenger orders|Orders through/i.test(document.querySelector('main')?.innerText ?? ''),
    }))
    check('Privacy policy page: title, 12 sections (none about orders in Messenger), and a data-deletion section with its own address', privacy.h1 === 'Privacy policy' && privacy.sections === 12 && privacy.deletion && !privacy.orders, JSON.stringify(privacy))
    await page.click('main a[href="/terms"]')
    await page.waitForURL('**/terms')
    const terms = await page.evaluate(() => ({ sections: document.querySelectorAll('main section h2').length, refunds: document.getElementById('refunds')?.querySelectorAll('li').length ?? 0 }))
    check('Terms of use page: 14 sections with refunds in detail, linked from the privacy page', terms.sections === 14 && terms.refunds >= 4, JSON.stringify(terms))
    await page.click('header [data-qa=back]')
    await page.waitForURL('**/privacy')
    await page.click('header [data-qa=back]')
    await page.locator('[data-qa=landing]').waitFor()
    check('The way back (in the header) returns through the pages opened: terms, privacy, then the landing page', true)
    await page.click('#about a[href="/terms#refunds"]')
    await page.waitForURL('**/terms#refunds')
    await page.locator('[data-qa=legal]').waitFor()
    await page.waitForTimeout(400)
    const refunds = await page.evaluate(() => Math.round(document.getElementById('refunds').getBoundingClientRect().top))
    check('The refund policy link opens the terms at the refunds section', refunds >= 0 && refunds <= 120, `${refunds}px from the top`)
    await page.goBack()
    await page.locator('[data-qa=landing]').waitFor()
    const bad = unexpected(log)
    check('Landing: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Landing: reduced motion', async () => {
    const { context, page } = await openPage({ width: 390, route: '/', reducedMotion: 'reduce', waitFor: '[data-qa=landing]' })
    await page.waitForTimeout(1200)
    const v = await page.evaluate(() => [...document.querySelectorAll('[data-qa=demo-video]')].map((x) => ({ paused: x.paused, preload: x.preload, poster: Boolean(x.poster) })))
    check('With reduced motion the recordings stay still and show their poster', v.length === 2 && v.every((x) => x.paused && x.preload === 'none' && x.poster), JSON.stringify(v[0]))
    await context.close()
  })

  await step('The loading sign: while the app starts, a legal page loads, or a video buffers', async () => {
    const slowly = (ms) => async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms))
      await route.continue().catch(() => {})
    }
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const { context, page } = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', perf: false, reducedMotion })
      // A slow line on the first visit: the app's code arrives late.
      await page.route(/\/assets\/index-[^/]+\.js$/, slowly(1500))
      await page.reload({ waitUntil: 'commit' })
      await page.waitForTimeout(900)
      const boot = await page.evaluate(() => {
        const box = document.getElementById('wb-boot')
        const orbit = box?.querySelector('svg.wb-ring')
        const comet = orbit?.querySelector('.wb-ring-arc')
        return box && orbit && comet
          ? {
              opacity: getComputedStyle(box).opacity,
              role: box.getAttribute('role'),
              mark: Boolean(box.querySelector('svg.wb-boot-mark')),
              turn: getComputedStyle(orbit).animationName,
              breathe: getComputedStyle(comet).animationName,
              // Its drawn size (the box of a turning square changes as it turns).
              size: orbit.width.baseVal.value,
            }
          : null
      })
      if (reducedMotion === 'reduce') {
        check('With reduced motion the ring stays still and its arc only breathes', boot?.turn === 'none' && boot.breathe === 'wb-ring-breathe', JSON.stringify(boot))
      } else {
        check(
          'A slow first visit shows the loading sign (the Welambot mark inside the turning ring) until the app starts',
          boot && Number(boot.opacity) > 0.95 && boot.role === 'status' && boot.mark && boot.turn === 'wb-ring-turn' && boot.breathe === 'none' && boot.size === 56,
          JSON.stringify(boot),
        )
      }
      await page.locator('[data-qa=landing]').waitFor()
      if (reducedMotion === 'reduce') {
        // With reduced motion it does not fade: it goes as the app comes.
        const gone = await page.waitForFunction(() => !document.querySelector('.wb-boot'), null, { timeout: 1000 }).then(() => true, () => false)
        check('…and with reduced motion it goes at once when the app is up', gone)
        await context.close()
        continue
      }
      // It fades away over the app (220 ms), then is gone.
      const fading = await page.evaluate(() => {
        const box = document.querySelector('.wb-boot')
        return box ? { fades: box.getAnimations().some((a) => !(a instanceof CSSAnimation)), events: getComputedStyle(box).pointerEvents, role: box.getAttribute('role') } : null
      })
      check('…then fades away over the app, letting taps through meanwhile', fading === null || (fading.fades && fading.events === 'none' && fading.role === null), JSON.stringify(fading))
      await page.waitForFunction(() => !document.querySelector('.wb-boot'), null, { timeout: 2000 })
      check('…and it is gone once the app is up', (await count(page, '.wb-boot')) === 0)
      await page.unroute(/\/assets\/index-[^/]+\.js$/)
      // The legal texts are a separate download: on a slow line the loading sign holds the page meanwhile.
      await page.route(/\/assets\/(?!index-)[^/]+\.js$/, slowly(1500))
      await page.evaluate(() => document.getElementById('about').scrollIntoView())
      await page.click('#about a[href="/privacy"]')
      await page.waitForTimeout(700)
      const legal = await page.evaluate(() => {
        const box = document.querySelector('[data-qa=screen-loader]')
        return box ? { role: box.getAttribute('role'), text: box.textContent.trim(), opacity: getComputedStyle(box).opacity, mark: Boolean(box.querySelector('[data-qa=loader]')), header: Boolean(document.querySelector('header')) } : null
      })
      check(
        'Opening the privacy policy on a slow line: the page header, then the loading sign with “Loading…”, announced to screen readers',
        legal && legal.role === 'status' && legal.text === 'بار دەکرێت…' && Number(legal.opacity) > 0.95 && legal.mark && legal.header,
        JSON.stringify(legal),
      )
      const orbit = await page.evaluate(() => {
        const svg = document.querySelector('[data-qa=screen-loader] svg.wb-ring')
        const track = svg?.querySelector('.wb-ring-track')
        return svg && track
          ? { size: svg.width.baseVal.value, turn: getComputedStyle(svg).animationName, time: getComputedStyle(svg).animationDuration, stroke: track.getAttribute('stroke-width'), gradients: svg.querySelectorAll('linearGradient').length }
          : null
      })
      check('…the loading ring: 24 px, a 2 px stroke in one flat colour, turning once every 0.8 s', orbit?.size === 24 && orbit.stroke === '2' && orbit.turn === 'wb-ring-turn' && orbit.time === '0.8s' && orbit.gradients === 0, JSON.stringify(orbit))
      await page.locator('[data-qa=legal]').waitFor()
      check('…then the policy itself', (await count(page, '[data-qa=screen-loader]')) === 0)
      // The sign does not vanish: a picture of it stays a moment over the policy and fades (no name, no role).
      const ghost = await page.evaluate(() => {
        const copy = [...document.body.children].find((el) => el.getAttribute('aria-hidden') === 'true' && el.querySelector('svg.wb-ring'))
        return copy ? { role: copy.getAttribute('role'), qa: copy.querySelector('[data-qa]') !== null, fixed: getComputedStyle(copy).position, events: getComputedStyle(copy).pointerEvents } : null
      })
      check('…while the sign fades away over it, taking no taps and with no name of its own', ghost === null || (ghost.role === null && !ghost.qa && ghost.fixed === 'fixed' && ghost.events === 'none'), JSON.stringify(ghost))
      await page.waitForFunction(() => ![...document.body.children].some((el) => el.querySelector?.('svg.wb-ring') && el.getAttribute('aria-hidden') === 'true'), null, { timeout: 2000 })
      check('…and is gone a moment later', true)
      await context.close()
    }
    // A video that has to wait for data shows the same sign over its first frame.
    const { context, page } = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', perf: false })
    await page.route(/\.mp4$/, slowly(4000))
    await page.reload()
    await page.locator('[data-qa=landing]').waitFor()
    const buffering = await page.locator('[data-qa=video-loader]').first().waitFor({ timeout: 3000 }).then(() => true, () => false)
    check('A video waiting for data on a slow line shows the loading sign over it', buffering)
    await context.close()
  })

  await step('Landing: the official Facebook logo; the Telegram slot; our partners', async () => {
    const { context, page } = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]' })
    // The About marks load lazily: scroll down so every slot has tried its file.
    await page.evaluate(() => document.getElementById('about').scrollIntoView())
    await page.waitForTimeout(600)
    // The partners' strip carries its own marks (below); elsewhere only Facebook's.
    const marks = await page.evaluate(() => [...document.querySelectorAll('[data-qa=brand-mark]')].filter((img) => !img.closest('[data-qa=partners]')).map((img) => ({ src: img.getAttribute('src'), ok: img.complete && img.naturalWidth > 0 })))
    check('Facebook’s own logo shows where Facebook is the subject (hero, header), every one loaded; none in About', marks.length >= 2 && marks.every((m) => m.ok && m.src.includes('facebook-logo')) && (await count(page, '#about [data-qa=brand-mark]')) === 0, JSON.stringify(marks.map((m) => `${m.src}:${m.ok}`)))
    const instagram = await page.evaluate(() => {
      const strip = document.querySelector('[data-qa=partners]')
      const text = [...document.body.querySelectorAll('main > *, header, footer')].filter((el) => el !== strip).map((el) => el.innerText).join(' ')
      return text.includes('ئینستاگرام') || text.includes('Instagram')
    })
    check('Instagram is not promised outside the partners (Welambot works with Facebook pages)', !instagram)

    // Our partners, under the opening: Meta, Facebook, Instagram and FastPay, each by its own mark and name,
    // on even pills that glide from left to right; the strip never overflows the page.
    await page.locator('[data-qa=partners]').scrollIntoViewIfNeeded()
    await page.waitForTimeout(900)
    const partners = await page.evaluate(() => {
      const section = document.querySelector('[data-qa=partners]')
      const pills = [...section.querySelectorAll('[data-qa=partner]')]
      const shown = pills.filter((pill) => pill.getBoundingClientRect().right > 0 && pill.getBoundingClientRect().left < innerWidth)
      return {
        after: section.previousElementSibling?.getAttribute('aria-labelledby'),
        before: section.nextElementSibling?.id,
        title: section.querySelector('h2')?.innerText,
        order: pills.slice(0, 4).map((pill) => `${pill.dataset.partner}:${pill.innerText.trim()}`),
        heights: [...new Set(pills.map((pill) => Math.round(pill.getBoundingClientRect().height)))],
        loaded: shown.every((pill) => { const img = pill.querySelector('img'); return img && img.complete && img.naturalWidth > 0 }),
        x: section.querySelector('[data-qa=partners-track]').getBoundingClientRect().x,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        named: [...section.querySelectorAll('ul.sr-only li')].map((li) => li.textContent),
      }
    })
    check('Our partners: under the opening, before how it works, titled as such', partners.after === 'screen-title' && partners.before === 'how' && partners.title === 'هاوبەشەکانمان', JSON.stringify(partners).slice(0, 200))
    check('…Meta, Facebook, Instagram and FastPay, each by its own mark and name, on pills of one height; the ones shown loaded', partners.order.join() === 'meta:Meta,facebook:Facebook,instagram:Instagram,fastpay:FastPay' && partners.heights.length === 1 && partners.loaded && partners.named.join() === 'Meta,Facebook,Instagram,FastPay', JSON.stringify(partners).slice(0, 240))
    await page.waitForTimeout(700)
    const moved = await page.evaluate(() => document.querySelector('[data-qa=partners-track]').getBoundingClientRect().x)
    check('…gliding from left to right, never wider than the page', moved > partners.x && partners.overflow <= 0, `${partners.x} → ${moved}, overflow ${partners.overflow}`)
    // Light and even on a phone and a computer: one calm speed (about 60 px a second; two or three pills in view
    // on a phone), its own layer from the start, faded ends without a mask (a mask redraws the whole strip every
    // frame), and nothing laid out or styled again while it glides.
    const glide = async (on) => {
      await on.locator('[data-qa=partners]').scrollIntoViewIfNeeded()
      await on.waitForTimeout(400)
      const looks = await on.evaluate(() => {
        const track = document.querySelector('[data-qa=partners-track]')
        const strip = track.parentElement
        const timing = track.getAnimations()[0]?.effect?.getComputedTiming()
        const pills = [...track.querySelectorAll('[data-qa=partner]')]
        return {
          pxPerSecond: Math.round(track.scrollWidth / 2 / ((Number(timing?.duration) || 1) / 1000)),
          inView: pills.filter((pill) => { const box = pill.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth }).length,
          willChange: getComputedStyle(track).willChange,
          mask: getComputedStyle(strip).maskImage || getComputedStyle(strip).webkitMaskImage || 'none',
        }
      })
      const cdp = await on.context().newCDPSession(on)
      await cdp.send('Performance.enable')
      const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((item) => [item.name, item.value]))
      // The strip's own cost, measured over its quietest 1.5 s of three: whenever anything else on the page asks
      // for a frame (a video, the browser itself), a running animation's style is worked out again in that frame
      // too, which says nothing about the strip.
      let best = null
      for (let i = 0; i < 3 && !(best && best.layouts === 0 && best.styles <= 2); i++) {
        const before = await metrics()
        await on.waitForTimeout(1500)
        const after = await metrics()
        const window = { layouts: after.LayoutCount - before.LayoutCount, styles: after.RecalcStyleCount - before.RecalcStyleCount }
        if (!best || window.layouts + window.styles < best.layouts + best.styles) best = window
      }
      await cdp.detach()
      return { ...looks, ...best }
    }
    const phoneGlide = await glide(page)
    const desk = await openPage({ width: 1280, route: '/', waitFor: '[data-qa=landing]' })
    const deskGlide = await glide(desk.page)
    await desk.context.close()
    check(
      '…at one calm speed on a phone and a computer (about 60 px a second; two or three pills in view on a phone), on its own layer, its ends faded without a mask; nothing laid out or styled again as it glides',
      [phoneGlide, deskGlide].every((one) => one.pxPerSecond >= 45 && one.pxPerSecond <= 70 && one.willChange === 'transform' && one.mask === 'none' && one.layouts === 0 && one.styles <= 2) && phoneGlide.inView >= 2 && Math.abs(phoneGlide.pxPerSecond - deskGlide.pxPerSecond) <= 8,
      JSON.stringify({ phone: phoneGlide, computer: deskGlide }),
    )
    await context.close()
    const still = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', reducedMotion: 'reduce' })
    await still.page.locator('[data-qa=partners]').scrollIntoViewIfNeeded()
    const resting = await still.page.evaluate(() => ({ shown: [...document.querySelectorAll('[data-qa=partner]')].filter((pill) => pill.getBoundingClientRect().width > 0).length, x: document.querySelector('[data-qa=partners-track]').getBoundingClientRect().x }))
    await still.page.waitForTimeout(500)
    const rested = await still.page.evaluate(() => document.querySelector('[data-qa=partners-track]').getBoundingClientRect().x)
    check('With reduced motion the partners stand still, each once', resting.shown === 4 && rested === resting.x, JSON.stringify({ ...resting, rested }))
    await still.context.close()
    const second = await openPage({ width: 390, route: '/login', waitFor: '[data-qa=login]' })
    await second.page.locator('[data-qa=facebook-login] [data-qa=brand-mark]').waitFor()
    const size = await second.page.locator('[data-qa=facebook-login] [data-qa=brand-mark]').boundingBox()
    check('The Facebook button carries Facebook’s logo at 24px', size && near(size.width, 24) && near(size.height, 24), JSON.stringify(size))
    await second.context.close()
  })
}

// ---------------------------------------------------------------- sign-in and guards
async function signInFlows() {
  group('Sign-in, first page choice and guards')
  await step('Guards and first sign-in', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home' })
    await page.waitForURL('**/login?next=%2Fhome')
    check('A signed-in screen without a session opens sign-in (and remembers where to return)', true)
    await go(page, '/select-page')
    await page.waitForURL('**/login')
    check('Choosing a page also needs sign-in', true)
    await go(page, '/templates', '[data-qa=login]')
    await page.click('[data-qa=facebook-login]')
    await page.waitForURL('**/select-page?next=%2Ftemplates')
    const options = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=select-page-option]')].map((b) => ({ id: b.dataset.page, text: b.innerText.replace(/\s+/g, ' ') })),
    )
    check('First sign-in asks which page to manage, with each page’s plan', options.length === 4 && options[0].text.includes('23'), JSON.stringify(options.map((o) => o.text)))
    const marks = await page.evaluate(() => [...document.querySelectorAll('[data-qa=select-page-option]')].map((b) => b.querySelector('[data-qa=platform-badge]')?.dataset.platform ?? 'facebook'))
    check('…an Instagram account among them, with Instagram’s mark on its picture (Facebook pages without one)', marks.join() === 'facebook,facebook,facebook,instagram', marks.join())
    const picker = await page.evaluate(() => {
      const visible = (el) => el && el.getBoundingClientRect().width > 0
      const mark = [...document.querySelectorAll('header svg.text-logo')].find(visible)?.getBoundingClientRect()
      const language = document.querySelector('header [data-qa=language-select]')?.getBoundingClientRect()
      const list = document.querySelector('[data-qa=select-page] main ul')?.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      return {
        // The header's two ends on the content's edges, 16px in: the mark (right to left: its right edge), the language box.
        mark: mark && Math.round((width - mark.right) * 10) / 10,
        language: language && Math.round(language.left * 10) / 10,
        // The header's mark is the screen's only one; the list as wide as the content (the sign-in card's width at most).
        logos: document.querySelectorAll('[data-qa=select-page] main svg.text-logo').length,
        list: list && Math.round(list.width),
      }
    })
    check('The page picker: the header’s mark and language box 16px in from either edge, no second mark, the list as wide as the content', picker.mark === 16 && picker.language === 16 && picker.logos === 0 && picker.list === 358, JSON.stringify(picker))
    await page.click('[data-qa=select-page-option][data-page=p1]')
    await page.waitForURL('**/templates')
    check('…then continues to the screen that was asked for', (await count(page, '[data-qa=templates-screen]')) === 1)
    await go(page, '/login')
    await page.waitForURL('**/home')
    check('Signed in, the sign-in page forwards to the home screen', true)
    await context.close()
  })

  await step('Sign out', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-screen]' })
    await page.click('[data-qa=logout]')
    await waitOpen(page, 'confirm')
    await page.click('[data-qa=confirm-yes]')
    await page.locator('[data-qa=landing]').waitFor()
    const s = await overlayState(page)
    check('Sign out asks first, then returns to the landing page with nothing left open', clean(s) && new URL(page.url()).pathname === '/', JSON.stringify(s))
    await go(page, '/home')
    await page.waitForURL('**/login?next=%2Fhome')
    check('After signing out, the app screens need sign-in again', true)
    await page.click('[data-qa=facebook-login]')
    await page.waitForURL('**/home')
    check('Signing in again goes straight back (the page choice is remembered)', true)
    await context.close()
  })
}

// ---------------------------------------------------------------- home and post cards
async function homeFlows() {
  group('Home and post cards')
  await step('Home content', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    const h1 = await text(page, 'h1')
    check('Welcome back with the person’s name', h1.includes('ئاراس'), h1)
    const plan = await page.evaluate(() => {
      const card = document.querySelector('[data-qa=plan-card]')
      const ends = card.querySelector('[data-qa=plan-ends]')
      return {
        href: card.getAttribute('href'),
        name: card.querySelector('[data-qa=plan-name]')?.innerText,
        status: card.querySelector('[data-qa=plan-status]')?.innerText,
        tone: card.querySelector('[data-qa=plan-status]')?.dataset.tone,
        left: Number(card.querySelector('[data-qa=plan-progress]')?.getAttribute('aria-valuenow') ?? -1),
        ends: ends?.innerText.trim(),
        endsLines: ends ? Math.round(ends.getBoundingClientRect().height / parseFloat(getComputedStyle(ends).lineHeight)) : 0,
        lines: card.querySelectorAll('p').length,
        ring: Boolean(card.querySelector('[data-qa=plan-progress] svg circle')),
      }
    })
    // The one-month plan, 23 of its 30 days left (the ring about three quarters full), ending 23 days from today:
    // the card says only that (the plan, the day it ends, as year/month/day; no time), nothing to read or press
    // beyond it, and opens Plans.
    const day = new Date()
    day.setDate(day.getDate() + 23)
    const ends = `${day.getFullYear()}/${String(day.getMonth() + 1).padStart(2, '0')}/${String(day.getDate()).padStart(2, '0')}`
    check(
      'Plan card: a ring of the time left, the plan, “active”, the end date (year/month/day, no time) on one line; it opens Plans',
      plan.ring && plan.name === 'یەک مانگ' && plan.status === 'چالاک' && plan.tone === 'good' && plan.left > 70 && plan.left < 85 && plan.ends === `کارایە تا ${ends}` && plan.endsLines === 1 && plan.lines === 2 && plan.href === '/plans',
      `${plan.name} · ${plan.status} · ${plan.left}% · ${plan.ends} (${plan.endsLines}) · ${plan.href}`,
    )
    const latestPosts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    check('Latest shows published posts only (scheduled ones wait in Posts)', latestPosts.length === 3 && latestPosts.every((id) => /^p1-post-\d+$/.test(id)), latestPosts.join(', '))
    // The app has no footer: Home ends with its own content (the landing page keeps the footer, with the policies).
    check('Home in the app ends with its content: no About footer', (await count(page, '[data-qa=site-footer]')) === 0)
    await page.click('[data-qa=home-tabs] [data-value=reel]')
    await page.waitForURL('**/home/reels')
    const reels = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    check('Latest: the reels tab has its own address (/home/reels) and shows this page’s reels', reels.length === 3 && reels.every((id) => /^p1-reel-\d+$/.test(id)), reels.join(', '))
    await page.click('[data-qa=see-all]')
    await page.waitForURL('**/reels')
    check('“See all” opens the matching section', (await count(page, '[data-qa=reels-screen]')) === 1)
    check('No screen of the app ends with the footer: Reels neither', (await count(page, '[data-qa=site-footer]')) === 0)
    await page.goBack()
    await page.waitForURL('**/home/reels')
    check('Back returns to the reels tab', (await page.getAttribute('[data-qa=home-tabs] [data-value=reel]', 'aria-selected')) === 'true')
    await page.click('[data-qa=home-tabs] [data-value=post]')
    await page.waitForURL(/\/home$/)

    const card = (id) => `[data-qa=post-card][data-post="${id}"]`
    // The posts in use are counted on Plans' card (Home's keeps to the plan itself).
    const usage = async () => {
      await go(page, '/posts', '[data-qa=media-usage]')
      const value = (await text(page, '[data-qa=media-usage]')).replace(/\D/g, '')
      await go(page, '/home', `${card('p1-post-1')}`)
      return value
    }
    const before = await usage()
    const offMs = await tapTime(page, () => page.click(`${card('p1-post-1')} [data-qa=post-switch]`), { attr: [`${card('p1-post-1')} [data-qa=post-switch]`, 'aria-checked', 'false'] })
    const off = await page.evaluate((sel) => ({ active: document.querySelector(sel).dataset.active, state: document.querySelector(`${sel} [data-qa=post-state]`).innerText }), card('p1-post-1'))
    const after = await usage()
    check('One tap turns a post off: its state says so, the plan count drops', off.active === 'false' && off.state.includes('ناچالاک') && before === '8' && after === '7', `${off.state} · ${before} → ${after}`)
    timing('…and responds within 100 ms', offMs <= 100, `${offMs} ms`)
    await page.click(`${card('p1-post-1')} [data-qa=post-switch]`)
    check('One tap turns it back on (it has a template)', (await page.getAttribute(card('p1-post-1'), 'data-active')) === 'true')

    await page.click(`${card('p1-post-3')} [data-qa=post-switch]`)
    await waitOpen(page, 'reply')
    const sheet = await page.evaluate(() => ({
      note: document.querySelector('[data-qa=reply]').innerText,
      save: document.querySelector('[data-qa=reply-save]').disabled,
      label: document.querySelector('[data-qa=reply-save]').innerText,
    }))
    check('Turning on a post without a template asks for one first', sheet.save && sheet.label.includes('چالاککردن'), sheet.label)
    await page.click(`${dialog('reply')} [data-qa=template-option][data-template=t1]`)
    check('Choosing a template marks it with ✓', (await page.getAttribute(`${dialog('reply')} [data-template=t1]`, 'aria-checked')) === 'true' && (await count(page, `${dialog('reply')} [data-template=t1] [data-qa=selected]`)) === 1 && (await count(page, `${dialog('reply')} [data-qa=selected]`)) === 1)
    await page.click('[data-qa=reply-save]')
    await waitClosed(page, 'reply')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    const on = await page.getAttribute(card('p1-post-3'), 'data-active')
    const used = await page.getAttribute(card('p1-post-3'), 'data-template')
    check('“Save and turn on”: the post is on, uses the template, and a message confirms it', on === 'true' && used === 't1' && toast.length > 0, `${toast} · ${used}`)

    const like = `${card('p1-post-3')} [data-qa=auto-like]`
    await page.click(like)
    const likeState = () =>
      page.evaluate((sel) => ({ pressed: document.querySelector(sel).getAttribute('aria-pressed'), icon: document.querySelector(`${sel} svg[data-icon]`)?.dataset.icon }), like)
    const liked = await likeState()
    await page.click(like)
    const unliked = await likeState()
    check(
      'One tap turns comment likes on (solid blue thumb, blue text) and off (outline)',
      liked.pressed === 'true' && liked.icon === 'thumbs-up-active' && unliked.pressed === 'false' && unliked.icon === 'thumbs-up',
      `${JSON.stringify(liked)} ${JSON.stringify(unliked)}`,
    )
    const replyState = () =>
      page.evaluate((sel) => {
        const button = document.querySelector(sel)
        return { icon: button.querySelector('svg[data-icon]')?.dataset.icon, blue: button.classList.contains('text-accent-text') }
      }, `${card('p1-post-3')} [data-qa=reply-button]`)
    const replyOn = await replyState()
    await page.click(`${card('p1-post-3')} [data-qa=post-switch]`)
    const replyOff = await replyState()
    await page.click(`${card('p1-post-3')} [data-qa=post-switch]`)
    const replyBack = await replyState()
    check(
      'Reply is a solid blue bubble with blue text while the post replies, an outline when it is off',
      replyOn.icon === 'message-circle-active' && replyOn.blue && replyOff.icon === 'message-circle' && !replyOff.blue && replyBack.icon === 'message-circle-active',
      `${JSON.stringify(replyOn)} ${JSON.stringify(replyOff)}`,
    )

    await page.click(`${card('p1-post-1')} [data-qa=reply-button]`)
    await waitOpen(page, 'reply')
    check('Replies opens with the post’s current template ticked', (await page.getAttribute(`${dialog('reply')} [data-template=t1]`, 'aria-checked')) === 'true')
    await page.click(`${dialog('reply')} [data-template=t2]`)
    await page.click('[data-qa=reply-save]')
    await waitClosed(page, 'reply')
    check('Changing the template applies it to the post', (await page.getAttribute(card('p1-post-1'), 'data-template')) === 't2')
    check('Focus returns to the Replies button', (await overlayState(page)).focus === 'reply-button')

    await page.click(`${card('p1-post-2')} [data-qa=reply-button]`)
    await waitOpen(page, 'reply')
    await page.click('[data-qa=new-template]')
    await page.fill(`${dialog('reply')} [data-qa=template-name]`, 'QA template')
    await page.fill(`${dialog('reply')} [data-qa=reply-text]`, 'Thanks for your comment')
    await page.click(`${dialog('reply')} [data-qa=template-save]`)
    await page.locator(`${dialog('reply')} [data-qa=template-option]`).first().waitFor()
    const newOne = await page.evaluate(() => [...document.querySelectorAll('[data-qa=reply] [data-qa=template-option]')].map((b) => ({ id: b.dataset.template, name: b.innerText.split('\n')[0], checked: b.getAttribute('aria-checked') })))
    check('A template made inside the panel is added and ticked', newOne[0]?.name === 'QA template' && newOne[0].checked === 'true', JSON.stringify(newOne[0]))
    await page.click('[data-qa=reply-save]')
    await waitClosed(page, 'reply')
    check('…and saving applies it to the post', Boolean(newOne[0]?.id) && (await page.getAttribute(card('p1-post-2'), 'data-template')) === newOne[0].id, newOne[0]?.id)

    await page.reload()
    await page.locator('[data-qa=home]').waitFor()
    const kept = await page.evaluate(() => ({ on: document.querySelector('[data-post="p1-post-3"]').dataset.active, template: document.querySelector('[data-post="p1-post-2"]').dataset.template }))
    check('Changes are kept after reload', kept.on === 'true' && kept.template === newOne[0]?.id, JSON.stringify(kept))
    const bad = unexpected(log)
    check('Home: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('A page without a plan, on an account that has had the free plan', async () => {
    // The demo account: its page p2 ran the free plan, so no page of it is offered it again.
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3' })
    const status = await page.evaluate(() => {
      const card = document.querySelector('[data-qa=plan-card]')
      return {
        text: card.innerText.replace(/\s+/g, ' '),
        tone: card.querySelector('[data-qa=plan-status]')?.dataset.tone,
        left: card.querySelector('[data-qa=plan-progress]')?.getAttribute('aria-valuenow'),
        ends: card.querySelectorAll('[data-qa=plan-ends]').length,
        lines: card.querySelectorAll('p').length,
        actions: card.querySelectorAll('button, a').length + document.querySelectorAll('[data-qa=start-free], [data-qa=plan-action], [data-qa=plan-note], [data-qa=free-offer]').length,
        badge: document.querySelectorAll('[data-qa=home-page-switch] [data-qa=plan-badge]').length,
      }
    })
    check(
      'No plan: “no plan”, inactive, an empty ring; no end date, no notice text, no buttons and no free plan on Home (this account had it); no badge on the page',
      status.text.includes('بێ پلان') && status.text.includes('ناچالاک') && status.tone === 'neutral' && status.left === '0' && status.ends === 0 && status.lines === 2 && status.actions === 0 && status.badge === 0,
      `${status.text} · ${status.left}%`,
    )
    await page.click('[data-qa=post-card] >> nth=0 >> [data-qa=post-switch]')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    const on = await page.getAttribute('[data-qa=post-card] >> nth=0', 'data-active')
    check('Turning a post on without a plan explains why and keeps it off', on === 'false' && toast.length > 0, toast)
    await page.click('[data-qa=plan-card]')
    await page.waitForURL('**/plans')
    await page.locator('[data-qa=package-option]').first().waitFor()
    const ids = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => b.dataset.package))
    check('The card opens Plans, which offers only the paid packages: the free plan is had once per Facebook account', ids.join() === 'basic,pro2,pro3', ids.join())
    await context.close()
  })

  await step('A new account: the free plan offered on Home as one button; one tap starts it on every page that can have it, at once, without a reload', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3' })
    await newAccount(page)
    await page.locator('[data-qa=free-offer]').waitFor()
    await ready(page)
    // The offer as drawn: the plan card's place and shape (16px inside, the 52px mark, its name and line), the
    // button under them across the card on a phone (as tall as the device's controls, 16px below).
    const offer = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect()
      const card = document.querySelector('[data-qa=free-offer]')
      const cs = getComputedStyle(card)
      const c = box(card)
      const inner = { left: c.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: c.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight), top: c.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), bottom: c.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom) }
      const mark = document.querySelector('[data-qa=free-offer-mark]')
      const m = box(mark)
      const title = document.querySelector('[data-qa=free-offer-title]')
      const t = box(title)
      const l = box(document.querySelector('[data-qa=free-offer-line]'))
      const button = document.querySelector('[data-qa=free-activate]')
      const b = box(button)
      const control = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--wb-control'))
      const header = document.querySelector('[data-qa=home-page-switch]').getBoundingClientRect()
      return {
        title: title.innerText.trim(),
        line: document.querySelector('[data-qa=free-offer-line]').innerText.trim(),
        button: button.innerText.trim(),
        describedBy: button.getAttribute('aria-describedby'),
        icon: button.querySelector('svg[data-icon]')?.dataset.icon ?? null,
        planCard: document.querySelectorAll('[data-qa=plan-card]').length,
        padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].join(' '),
        mark: [Math.round(m.width), Math.round(m.height), getComputedStyle(mark).borderRadius],
        markInside: Math.abs(m.right - inner.right) <= 0.5 && Math.abs(m.top - inner.top) <= 0.5,
        // The name and its line, in the middle of the mark's height, 14px from it.
        textMiddle: Math.abs((t.top + l.bottom) / 2 - (m.top + m.bottom) / 2) <= 1,
        textGap: Math.round(m.left - t.right),
        buttonHeight: Math.round(b.height),
        control,
        buttonAcross: Math.abs(b.left - inner.left) <= 0.5 && Math.abs(b.right - inner.right) <= 0.5,
        buttonGap: Math.round(b.top - m.bottom),
        buttonLast: Math.abs(b.bottom - inner.bottom) <= 0.5,
        // Right under the header, where the plan card goes.
        afterHeader: Math.round(c.top - header.bottom),
      }
    })
    check(
      'Offered on Home in the plan card’s place: “Free plan”, its 30 days for every page, and one button, “Activate” (described by the name), with its sparkle',
      offer.planCard === 0 && offer.title === 'پلانی بێبەرامبەر' && offer.line === '30 ڕۆژ بێبەرامبەر، بۆ هەموو پەیجەکانت' && offer.button === 'چالاککردن' && offer.describedBy === 'free-offer-title' && offer.icon === 'sparkles',
      JSON.stringify(offer),
    )
    check(
      'Drawn to measure: 16px inside; the 52px round mark at the start, the name and its line in the middle of it, 14px from it; the button as tall as the controls, across the card, 16px under them, the card’s last thing',
      offer.padding === '16px 16px 16px 16px' && offer.mark.join() === '52,52,9999px' && offer.markInside && offer.textMiddle && offer.textGap === 14 && offer.buttonHeight === offer.control && offer.buttonAcross && offer.buttonGap === 16 && offer.buttonLast,
      JSON.stringify(offer),
    )
    await shot(page, 'free-offer-phone', false)

    // One tap: no reload (a mark left on the window survives), the plan card at once, the focus on it.
    await page.evaluate(() => {
      window.__qaStay = true
    })
    await page.click('[data-qa=free-activate]')
    await page.locator('a[data-qa=plan-card][data-status=active]').waitFor({ timeout: 3000 })
    // The focus follows a frame after the card is drawn.
    await page.waitForFunction(() => document.activeElement?.dataset.qa === 'plan-card', null, { timeout: 2000 }).catch(() => undefined)
    const after = await page.evaluate(() => {
      const card = document.querySelector('[data-qa=plan-card]')
      return {
        stayed: window.__qaStay === true,
        offer: document.querySelectorAll('[data-qa=free-offer]').length,
        text: card.innerText.replace(/\s+/g, ' '),
        left: Number(card.querySelector('[data-qa=plan-progress]').getAttribute('aria-valuenow')),
        focus: document.activeElement?.dataset.qa ?? document.activeElement?.tagName,
        chip: document.querySelector('[data-qa=home-page-switch] [data-qa=plan-badge]')?.textContent ?? null,
        toasts: [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText),
      }
    })
    check(
      'One tap: the plan card at once, without a reload: the free plan, active, the ring full, its end day; the focus moves to it; the page now says “Free”',
      after.stayed && after.offer === 0 && after.text.includes('بێبەرامبەر') && after.text.includes('چالاک') && after.left >= 99 && /کارایە تا 20\d\d\/\d\d\/\d\d/.test(after.text) && after.focus === 'plan-card' && after.chip === 'Free',
      JSON.stringify(after),
    )
    check('…and says it is on for both pages that had no plan', after.toasts.some((t) => t.includes('پلانی بێبەرامبەر بۆ 2 پەیجەکەت چالاک کرا')), JSON.stringify(after.toasts))
    await page.click('[data-qa=home-page-switch]')
    await waitOpen(page, 'pages')
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-qa=page-option]')].map((row) => `${row.dataset.page}:${row.querySelector('[data-qa=plan-badge]')?.textContent ?? '-'}`))
    check('Every page at once: the two without a plan now “Free”, the two paid ones still “Paid”', rows.join() === 'p1:Paid,p2:Free,p3:Free,p4:Paid', rows.join())
    await page.keyboard.press('Escape')
    await waitClosed(page, 'pages')
    await page.waitForTimeout(400)
    const saved = await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('welambot.demo.v5'))
      return { freeUsed: data.freeUsed, pages: data.pages.map((p) => `${p.id}:${p.plan?.packageId ?? '-'}:${p.freeUsed}`) }
    })
    check('Kept: the account has had it now, and so has each page it started on', saved.freeUsed === true && saved.pages.join() === 'p1:basic:false,p2:free:true,p3:free:true,p4:basic:false', JSON.stringify(saved))
    await page.reload()
    await page.locator('[data-qa=plan-card]').waitFor()
    check('…after a reload too: the plan card, and no offer again', (await page.getAttribute('[data-qa=plan-card]', 'data-status')) === 'active' && (await count(page, '[data-qa=free-offer]')) === 0)
    const bad = unexpected(log)
    check('The free plan’s start: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
    await context.close()
  })

  await step('The free plan’s offer on a computer: the button at the end of the row, the card as tall as the plan card that takes its place', async () => {
    for (const lang of ['ckb', 'en']) {
      const { context, page } = await openPage({ width: 1280, lang, route: '/home', session: true, pageId: 'p3' })
      await newAccount(page)
      await page.locator('[data-qa=free-offer]').waitFor()
      await ready(page)
      const measure = (qa) =>
        page.evaluate((qa) => {
          const card = document.querySelector(`[data-qa=${qa}]`)
          const c = card.getBoundingClientRect()
          const cs = getComputedStyle(card)
          const inner = { left: c.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: c.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) }
          const button = card.querySelector('[data-qa=free-activate]')?.getBoundingClientRect()
          const mark = card.querySelector('[data-qa=free-offer-mark], [data-qa=plan-progress]').getBoundingClientRect()
          const rtl = getComputedStyle(document.documentElement).direction === 'rtl'
          return {
            top: Math.round(c.top),
            height: Math.round(c.height),
            width: Math.round(c.width),
            // Its end: the left in Kurdish, the right in English; in the middle of the mark's height.
            buttonAtEnd: button ? Math.abs(rtl ? button.left - inner.left : button.right - inner.right) <= 0.5 : null,
            buttonMiddle: button ? Math.abs((button.top + button.bottom) / 2 - (mark.top + mark.bottom) / 2) <= 0.5 : null,
            buttonWidth: button ? Math.round(button.width) : null,
          }
        }, qa)
      const offer = await measure('free-offer')
      if (lang === 'ckb') await shot(page, 'free-offer-computer', false)
      await page.click('[data-qa=free-activate]')
      await page.locator('a[data-qa=plan-card][data-status=active]').waitFor({ timeout: 3000 })
      const plan = await measure('plan-card')
      check(
        `${lang}: one row, the button at its end in the middle of the mark’s height (not across the card); started, the plan card takes the same place at the same size (nothing below moves)`,
        offer.buttonAtEnd && offer.buttonMiddle && offer.buttonWidth < offer.width / 3 && offer.top === plan.top && offer.height === plan.height && offer.width === plan.width && offer.height === 86,
        JSON.stringify({ offer, plan }),
      )
      if (lang === 'ckb') await shot(page, 'free-started-computer', false)
      await context.close()
    }
  })

  await step('The free plan follows the admin: switched off, a new page only buys', async () => {
    const rows = DEFAULT_ROWS.map((row) => (row.id === 'free' ? { ...row, enabled: false } : row))
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', db: { rows }, waitFor: '[data-qa=package-option]' })
    const ids = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => b.dataset.package))
    check('Plans lists only the paid packages on sale (1, 2 and 3 months): no free plan to start', ids.join() === 'basic,pro2,pro3', ids.join())
    await context.close()
  })
}

// ---------------------------------------------------------------- posts and reels
async function postsAndReels() {
  group('Posts and reels')
  await step('Posts', async () => {
    const { context, page } = await openPage({ width: 390, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
    const ids = () => page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    const first = await ids()
    check(
      'Posts shows only this page’s posts, scheduled first, then newest first, six at a time',
      first.length === 6 && first.every((id) => id.startsWith('p1-post-')) && first[0] === 'p1-post-s2' && first[1] === 'p1-post-s1' && first[2] === 'p1-post-1',
      first.join(','),
    )
    await page.click('[data-qa=load-more]')
    const all = await ids()
    check('“Load more” shows the rest and then disappears', all.length === 10 && (await count(page, '[data-qa=load-more]')) === 0, `${all.length}`)
    const cards = () => page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => ({ id: c.dataset.post, on: c.dataset.active, scheduled: c.dataset.scheduled === 'true', text: c.innerText })))
    const tabTo = async (value, url) => {
      await page.click(`[data-qa=media-filter] [data-value=${value}]`)
      await page.waitForURL(url)
      return cards()
    }
    const active = await tabTo('active', '**/posts/filter/active')
    const inactive = await tabTo('inactive', '**/posts/filter/inactive')
    const scheduled = await tabTo('scheduled', '**/posts/filter/scheduled')
    check(
      'Filters have their own address: /posts/filter/active, /inactive and /scheduled',
      active.length === 4 && active.every((c) => c.on === 'true' && !c.scheduled) && inactive.length === 4 && inactive.every((c) => c.on === 'false' && !c.scheduled) && scheduled.length === 2 && scheduled.every((c) => c.scheduled),
      `${active.length} / ${inactive.length} / ${scheduled.length}`,
    )
    // Choosing another tab: its line glides there from the tab before (a 200 ms transition), then rests under it.
    // The glide is caught as it starts (transitionrun), so a slow machine cannot miss it. The glides of the clicks
    // above may still have their events on the way: two frames let them through, and then they are forgotten (on a
    // slow machine one can still come late, so the check asks for this tab's glide among them, not for it alone).
    await page.evaluate(
      () =>
        new Promise((done) => {
          window.__qaGlides = []
          document.addEventListener('transitionrun', (event) => {
            if (event.pseudoElement === '::after' && event.propertyName === 'transform' && event.target.closest('[data-qa=media-filter]')) window.__qaGlides.push(event.target.dataset.value)
          })
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              window.__qaGlides = []
              done()
            }),
          )
        }),
    )
    await page.click('[data-qa=media-filter] [data-value=active]')
    await page.waitForURL('**/posts/filter/active')
    await page.waitForFunction(() => {
      const chosen = document.querySelector('[data-qa=media-filter] [aria-selected=true]')
      return chosen && getComputedStyle(chosen, '::after').transform === 'none'
    })
    // It set off from the tab before (scheduled), not from where an earlier glide began.
    const moving = await page.evaluate(() => {
      const left = (value) => document.querySelector(`[data-qa=media-filter] [data-value=${value}]`).getBoundingClientRect().left
      const chosen = document.querySelector('[data-qa=media-filter] [aria-selected=true]')
      return { chosen: chosen?.dataset.value, glides: window.__qaGlides, from: chosen?.style.getPropertyValue('--tab-from-x') ?? '', expected: `${left('scheduled') - left('active')}px` }
    })
    const lines = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=media-filter] [role=tab]')]
        .map((tab) => ({ value: tab.dataset.value, line: getComputedStyle(tab, '::after') }))
        .filter((tab) => tab.line.content !== 'none')
        .map((tab) => ({ value: tab.value, transform: tab.line.transform, color: tab.line.backgroundColor, height: tab.line.height })),
    )
    check(
      'Choosing another tab, its line glides there from the tab before, then rests under it alone (2px, brand blue)',
      moving.chosen === 'active' && moving.glides.includes('active') && moving.from === moving.expected && lines.length === 1 && lines[0].value === 'active' && lines[0].transform === 'none' && lines[0].color === 'rgb(0, 90, 238)' && lines[0].height === '2px',
      JSON.stringify({ moving, lines }),
    )
    const ready = scheduled.find((c) => c.id === 'p1-post-s1')
    check('A scheduled post says so and when it goes live (one that is on keeps its switch on)', Boolean(ready) && /\d{2}:\d{2}/.test(ready.text) && ready.text.includes('خشتەکراو') && ready.on === 'true', ready?.text.replace(/\s+/g, ' ').slice(0, 90))
    await page.fill('[data-qa=media-search]', 'کۆکراوەی زستان')
    await page.click('[data-qa=media-filter] [data-value=all]')
    await page.waitForURL(/\/posts$/)
    const kept = await page.inputValue('[data-qa=media-search]')
    check('Changing the filter keeps the search', kept === 'کۆکراوەی زستان')
    await page.fill('[data-qa=media-search]', 'جانتای')
    const found = await ids()
    check('Search finds a post by its words', found.length === 1 && found[0] === 'p1-post-2', found.join(','))
    await page.fill('[data-qa=media-search]', 'zzzz')
    check('No match says so in one plain line', (await text(page, '[data-qa=empty-note]')) === 'No results')
    await go(page, '/reels', '[data-qa=reels-screen]')
    const reels = await ids()
    check('Reels shows only this page’s reels', reels.length === 5 && reels.every((id) => id.startsWith('p1-reel-')), reels.join(','))
    await go(page, '/reels/filter/scheduled', '[data-qa=reels-screen]')
    const direct = await page.evaluate(() => ({
      tab: document.querySelector('[data-qa=media-filter] [aria-selected=true]')?.dataset.value,
      ids: [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post),
    }))
    check('Opening a filter’s address directly shows that filter', direct.tab === 'scheduled' && direct.ids.join() === 'p1-reel-s1', JSON.stringify(direct))
    await go(page, '/posts/filter/nothing', '[data-qa=not-found]')
    check('An unknown filter address shows “not found”', (await count(page, '[data-qa=not-found]')) === 1)
    await context.close()
  })

  await step('A post’s words and its template are not on its card, however long: its header (page, state and date), its picture and the post’s own buttons; a long page name on one line, nothing spilling', async () => {
    for (const width of [390, 1024]) {
      const { context, page } = await openPage({ width, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
      const caption = `https://example.com/${'x'.repeat(140)} ${'جلی زستانەی نوێ گەیشت، سەیری بکە و نرخەکەی بپرسە. '.repeat(10)}`
      await page.evaluate((caption) => {
        const key = 'welambot.demo.v5'
        const data = JSON.parse(localStorage.getItem(key))
        data.posts.find((p) => p.id === 'p1-post-1').caption = caption
        data.pages.find((p) => p.id === 'p1').name = 'دوکانی ئاراس بۆ جل و بەرگی ژنان و منداڵان و پێڵاو و جانتا'
        localStorage.setItem(key, JSON.stringify(data))
      }, caption)
      await page.reload()
      await page.locator('[data-qa=post-card][data-post="p1-post-1"]').waitFor()
      const cards = await page.evaluate(() =>
        [...document.querySelectorAll('[data-qa=post-card]')].slice(0, 4).map((card) => {
          const name = card.querySelector('header p')
          const header = card.querySelector('header').getBoundingClientRect()
          return {
            id: card.dataset.post,
            header: Math.round(header.height),
            name: Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight)),
            text: card.innerText,
            spill: card.scrollWidth > card.clientWidth + 1,
          }
        }),
      )
      const long = cards.find((card) => card.id === 'p1-post-1')
      const named = await page.getAttribute('[data-qa=post-card][data-post="p1-post-1"] [data-qa=post-switch]', 'aria-label')
      check(
        `${width}px: no words and no template on the cards (the words still name the switch for screen readers); every header one height (66px), the long page name on one line, nothing spilling`,
        Boolean(long) &&
          cards.every((card) => !card.text.includes('جلی زستانە') && !card.text.includes('example.com') && !card.text.includes('قاڵب') && card.header === 66 && card.name === 1 && !card.spill) &&
          Boolean(named?.includes('example.com')),
        JSON.stringify(cards.map((card) => ({ ...card, text: card.text.length }))),
      )
      await context.close()
    }
  })

  await step('A reel’s picture plays it: across the window, on black, playing at once; Escape, its close button and Back close it, the reel stopped', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/reels', session: true, waitFor: '[data-qa=reels-screen]' })
    const button = await page.evaluate(() => {
      const b = document.querySelector('[data-qa=post-card] [data-qa=reel-play]')
      const r = b?.getBoundingClientRect()
      const mark = b?.querySelector('[data-round]')?.getBoundingClientRect()
      return { label: b?.getAttribute('aria-label') ?? '', popup: b?.getAttribute('aria-haspopup'), h: Math.round(r?.height ?? 0), mark: Math.round(mark?.width ?? 0) }
    })
    check('A reel’s picture is a button that says it plays the reel, its play mark 48px in its middle', button.label.startsWith('سەیرکردنی ڕیڵەکە') && button.popup === 'dialog' && button.h >= 200 && button.mark === 48, JSON.stringify(button))
    const open = async () => {
      await page.click('[data-qa=reel-play] >> nth=0')
      await waitOpen(page, 'reel')
      return page
        .waitForFunction(() => (document.querySelector('[data-qa=reel-video]')?.currentTime ?? 0) > 0, null, { timeout: 6000 })
        .then(() => true)
        .catch(() => false)
    }
    const playing = await open()
    const view = await page.evaluate(() => {
      const panel = document.querySelector('[role=dialog][data-qa=reel]')
      const video = panel?.querySelector('[data-qa=reel-video]')
      const r = panel?.getBoundingClientRect()
      return {
        full: Boolean(r) && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight,
        fill: panel ? getComputedStyle(panel).backgroundColor : '',
        src: video?.getAttribute('src') ?? '',
        controls: video?.controls ?? false,
        inline: video?.playsInline ?? false,
        focus: document.activeElement?.dataset.qa ?? null,
        title: document.getElementById(panel?.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
      }
    })
    check(
      '…across the window on black, the reel playing with its own controls (inline on a phone), named by its words, the focus on its close button',
      playing && view.full && view.fill === 'rgb(0, 0, 0)' && view.src.endsWith('/media/hero-ckb.mp4') && view.controls && view.inline && view.focus === 'panel-close' && view.title.length > 0,
      JSON.stringify({ playing, ...view }),
    )
    const stops = async (close) => {
      await page.evaluate(() => {
        const video = document.querySelector('[data-qa=reel-video]')
        window.__qaReel = video
      })
      await close()
      const paused = await page.evaluate(() => window.__qaReel?.paused ?? true)
      await waitClosed(page, 'reel')
      return paused && new URL(page.url()).pathname === '/reels'
    }
    const escape = await stops(() => page.keyboard.press('Escape'))
    await open()
    const closeButton = await stops(() => page.click(`${dialog('reel')} [data-qa=panel-close]`))
    await open()
    const back = await stops(() => page.evaluate(() => history.back()))
    check('Escape, its close button and Back each close it, the reel stopped at once, back on Reels', escape && closeButton && back, JSON.stringify({ escape, closeButton, back }))
    const bad = unexpected(log)
    check('Watching reels: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
    await context.close()
  })

  await step('A long screen: going back up, a small button near the edge glides back to the top', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
    // Every post, so the screen is long.
    while (await count(page, '[data-qa=load-more]')) await page.click('[data-qa=load-more]')
    const state = () =>
      page.evaluate(() => {
        const b = document.querySelector('[data-qa=scroll-top]')
        const r = b.getBoundingClientRect()
        return {
          state: b.dataset.state,
          inert: b.inert,
          opacity: getComputedStyle(b).opacity,
          label: b.getAttribute('aria-label'),
          y: Math.round(scrollY),
          left: Math.round(r.left),
          bottom: Math.round(innerHeight - r.bottom),
          size: `${Math.round(r.width)}×${Math.round(r.height)}`,
          corner: getComputedStyle(b).borderTopLeftRadius,
          icon: b.querySelector('svg')?.dataset.icon,
        }
      })
    const wheel = async (dy, times) => {
      for (let i = 0; i < times; i++) {
        await page.mouse.wheel(0, dy)
        await page.waitForTimeout(40)
      }
      await page.waitForTimeout(350)
    }
    await page.mouse.move(195, 500)
    const top = await state()
    check('At the top of the screen there is no button (out of sight and out of reach)', top.state === 'hidden' && top.inert === true && top.opacity === '0', JSON.stringify(top))
    await wheel(250, 10)
    const down = await state()
    check('Going down, well down the screen (over 1000px): still none', down.state === 'hidden' && down.y > 1000, JSON.stringify(down))
    await wheel(-120, 2)
    const up = await state()
    check(
      'Starting back up: it shows, 44px with 12px corners and the up arrow, 16px from the left edge (Kurdish) and the bottom, named «گەڕانەوە بۆ سەرەوە»',
      up.state === 'shown' && up.inert === false && up.opacity === '1' && up.size === '44×44' && up.corner === '12px' && up.icon === 'arrow-up' && up.left === 16 && up.bottom === 16 && up.label === 'گەڕانەوە بۆ سەرەوە',
      JSON.stringify(up),
    )
    await wheel(150, 1)
    check('Down again: it goes', (await state()).state === 'hidden')
    await wheel(-150, 1)
    check('…and up again: it is back', (await state()).state === 'shown')
    // A tap: the screen glides (not jumps) to its top; the button goes; the focus is on the screen's title.
    const from = (await state()).y
    await page.evaluate(() => {
      window.__glide = []
      const read = () => {
        window.__glide.push(Math.round(scrollY))
        if (window.__glide.length < 90) requestAnimationFrame(read)
      }
      requestAnimationFrame(read)
    })
    await page.click('[data-qa=scroll-top]')
    await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 })
    await page.waitForTimeout(400)
    const glide = await page.evaluate(() => [...new Set(window.__glide)])
    const after = await state()
    const focus = await page.evaluate(() => document.activeElement?.id)
    check(
      'A tap glides back to the top, through the screen in many small steps; the button goes; the focus is on the screen’s title',
      after.y === 0 && after.state === 'hidden' && focus === 'screen-title' && glide.length >= 8 && glide.every((y, i) => i === 0 || y <= glide[i - 1]),
      JSON.stringify({ from, steps: glide.length, last: after.y, state: after.state, focus }),
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await wheel(250, 10)
    await wheel(-120, 2)
    await page.click('[data-qa=scroll-top]')
    await page.waitForTimeout(60)
    check('With reduced motion it goes to the top at once', (await state()).y === 0)
    const bad = unexpected(log)
    check('Back to the top: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('The back-to-top button on a computer and in the other languages and themes: in its place, by the design rules', async () => {
    const fails = []
    for (const [width, lang, theme] of [[1280, 'ckb', 'light'], [1440, 'en', 'dark'], [390, 'ar', 'dark'], [320, 'en', 'light']]) {
      // A computer's window kept short (600px), so its screen of posts is long enough to have the button.
      const { context, page } = await openPage({ width, height: width >= 1024 ? 600 : 844, lang, theme, colorScheme: theme, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
      while (await count(page, '[data-qa=load-more]')) await page.click('[data-qa=load-more]')
      await page.mouse.move(Math.round(width / 2), 400)
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, 250)
        await page.waitForTimeout(40)
      }
      await page.waitForTimeout(300)
      await page.mouse.wheel(0, -120)
      await page.waitForTimeout(400)
      const label = `${width}px ${lang} ${theme}`
      const place = await page.evaluate(() => {
        const b = document.querySelector('[data-qa=scroll-top]')
        const r = b.getBoundingClientRect()
        // From the page's edge (on a computer, inside the room kept for the scroll bar).
        const page = document.body.getBoundingClientRect()
        return { state: b.dataset.state, end: Math.round(document.documentElement.dir === 'rtl' ? r.left - page.left : page.right - r.right), bottom: Math.round(innerHeight - r.bottom), label: b.getAttribute('aria-label') }
      })
      const gap = width >= 1024 ? 32 : 16
      if (!(place.state === 'shown' && place.end === gap && place.bottom === gap)) fails.push(`${label}: ${JSON.stringify(place)}`)
      if (place.label !== { ckb: 'گەڕانەوە بۆ سەرەوە', ar: 'العودة إلى الأعلى', en: 'Back to top' }[lang]) fails.push(`${label}: named ${place.label}`)
      const a = await page.evaluate(auditInPage, { minTarget: width < 1024 ? 40 : 32, palette: [...PALETTE[theme], ...PALETTE.shared], iconColors: ICON_COLORS[theme], contentIcons: CONTENT_ICONS })
      const problems = [
        a.overflowX > 0 && `${a.overflowX}px too wide`,
        a.small.length && `small ${a.small[0].el}`,
        a.unnamed.length && `unnamed ${a.unnamed[0].el}`,
        a.contrastFails.length && `contrast ${a.contrastFails[0].el} ${a.contrastFails[0].ratio}`,
        a.rounded.length && `radius ${a.rounded[0]}`,
        a.offPalette.length && `colour ${a.offPalette[0]}`,
        (a.icons.misplaced.length || a.icons.offColor.length || a.icons.offStroke) && `icons ${[...a.icons.misplaced, ...a.icons.offColor].join('; ')} ${a.icons.offStroke}`,
      ].filter(Boolean)
      for (const problem of problems) fails.push(`${label}: ${problem}`)
      await shot(page, `scroll-top-${width}-${lang}-${theme}`, false)
      await context.close()
    }
    check('16px from the end edge and the bottom on a phone, 32px on a computer (in Kurdish and Arabic, the left), named in each language; by the design rules', fails.length === 0, fails.slice(0, 3).join(' | '))
  })
}

// ---------------------------------------------------------------- page switching
async function pageSwitching() {
  group('Switching pages')
  await step('Every page says its plan: “Paid” or “Free”, in English in every language, one tag everywhere, at the end of its row', async () => {
    // Each badge on screen, as drawn, against its row: the demo's p1 and p4 run paid plans, p2 the free plan, p3 none.
    const badges = (page, scope, row = '[data-page]') =>
      page.evaluate(
        ({ scope, row }) => {
          const token = (name) => {
            const probe = document.createElement('i')
            probe.style.color = `var(${name})`
            document.body.append(probe)
            const value = getComputedStyle(probe).color
            probe.remove()
            return value
          }
          // Paid: solid blue, white words and crown; Free: the soft blue (white in a chosen, blue row), blue words and gift.
          const look = (badge) => {
            const kind = badge.dataset.kind
            const chosen = Boolean(badge.closest('[aria-checked=true]'))
            return kind === 'paid' ? [token('--c-accent'), token('--c-on-accent')] : [token(chosen ? '--c-surface' : '--c-tint'), token('--c-accent-text')]
          }
          return [...document.querySelectorAll(`${scope} [data-qa=plan-badge]`)].map((badge) => {
            const s = getComputedStyle(badge)
            const b = badge.getBoundingClientRect()
            const glyph = badge.querySelector('svg')
            const g = glyph.getBoundingClientRect()
            const holder = badge.closest(row) ?? badge.parentElement
            const h = holder.getBoundingClientRect()
            const rtl = getComputedStyle(badge.parentElement).direction === 'rtl'
            return {
              row: badge.closest('[data-page]')?.dataset.page ?? null,
              text: badge.textContent,
              lang: badge.getAttribute('lang'),
              kind: badge.dataset.kind,
              glyph: glyph.dataset.icon,
              width: Math.round(b.width * 10) / 10,
              // The app's tag: 24px tall, 8px either side, 6px corners, 12px words in Rabar's own (Latin) face, a
              // 14px glyph 6px before the word.
              size: [b.height, s.paddingLeft, s.paddingRight, s.borderRadius, s.fontSize, s.fontFamily.split(',')[0].replace(/["']/g, '').trim(), Math.round(g.width), s.columnGap].join(' '),
              look: [s.backgroundColor, s.color].join() === look(badge).join(),
              // Where its row ends (the side the text runs to), and its middle against the row's.
              end: Math.round((rtl ? b.left : b.right) * 10) / 10,
              middle: Math.round(((b.top + b.bottom) / 2 - (h.top + h.bottom) / 2) * 10) / 10,
            }
          })
        },
        { scope, row },
      )
    const SIZE = '24 8px 8px 6px 12px Rabar 14 6px'
    const drawn = (list) => list.every((b) => b.size === SIZE && b.look && b.lang === 'en' && Math.abs(b.middle) <= 0.5 && b.text === (b.kind === 'paid' ? 'Paid' : 'Free') && b.glyph === (b.kind === 'paid' ? 'crown' : 'gift'))
    // One column: every badge of a list ends at the same place.
    const lined = (list) => list.length > 0 && Math.max(...list.map((b) => b.end)) - Math.min(...list.map((b) => b.end)) <= 0.5
    const rows = (list) => list.map((b) => `${b.row}:${b.text}`).join()

    for (const lang of ['ckb', 'en', 'ar']) {
      const { context, page, log } = await openPage({ width: 390, lang, route: '/home', session: true })
      const chip = await badges(page, '[data-qa=home-page-switch]', '[data-qa=home-page-switch]')
      await page.click('[data-qa=home-page-switch]')
      await waitOpen(page, 'pages')
      const list = await badges(page, dialog('pages'))
      check(
        `${lang}: Home’s page and every row of the page list say their plan in English (“Paid” with the crown, “Free” with the gift; none without a plan), as the app’s tag, in the middle of the row, the list’s badges in one column`,
        chip.length === 1 && chip[0].text === 'Paid' && rows(list) === 'p1:Paid,p2:Free,p4:Paid' && drawn([...chip, ...list]) && lined(list),
        JSON.stringify([...chip, ...list]).slice(0, 400),
      )
      if (lang === 'ckb') await shot(page, 'page-badges-phone', false)
      await page.keyboard.press('Escape')
      await waitClosed(page, 'pages')
      if (lang === 'ckb') {
        // Plans: the pages a paid plan can move to.
        await go(page, '/plans', '[data-qa=transfer-open]')
        await page.click('[data-qa=transfer-open]')
        await waitOpen(page, 'transfer')
        const targets = await badges(page, dialog('transfer'))
        check('Moving a plan (Plans): the pages it can move to say theirs the same way, in one column', rows(targets) === 'p2:Free,p4:Paid' && drawn(targets) && lined(targets), JSON.stringify(targets).slice(0, 300))
        await page.keyboard.press('Escape')
        await waitClosed(page, 'transfer')
        await go(page, '/select-page', '[data-qa=select-page-option]')
        const chooser = await badges(page, '[data-qa=select-page]')
        check('Choosing the page to manage: each page with its plan’s badge, in one column before the tick or arrow', rows(chooser) === 'p1:Paid,p2:Free,p4:Paid' && drawn(chooser) && lined(chooser), JSON.stringify(chooser).slice(0, 300))
      }
      const bad = unexpected(log)
      check(`${lang}: no console errors or failed requests`, bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    }

    // The sidebar on a computer (a narrow card): the badge under the page's name, which keeps the card's width;
    // a name too long even for that is cut short, the badge stays whole.
    const { context, page } = await openPage({ width: 1280, route: '/home', session: true })
    const side = await badges(page, '[data-qa=sidebar] [data-qa=page-switcher]', '[data-qa=plan-badge]')
    const under = await page.evaluate(() => {
      const button = document.querySelector('[data-qa=sidebar] [data-qa=page-switcher]')
      const b = button.querySelector('[data-qa=plan-badge]').getBoundingClientRect()
      const n = button.querySelector('bdi').parentElement.getBoundingClientRect()
      return { gap: Math.round((b.top - n.bottom) * 10) / 10, start: Math.round((b.right - n.right) * 10) / 10 }
    })
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('welambot.demo.v5'))
      data.pages = data.pages.map((p) => (p.id === 'p1' ? { ...p, name: 'دوکانی ئاراس بۆ جلوبەرگی ژنان و پیاوان و منداڵان لە هەولێر' } : p))
      localStorage.setItem('welambot.demo.v5', JSON.stringify(data))
    })
    await page.reload()
    await page.locator('[data-qa=sidebar] [data-qa=page-switcher] [data-qa=plan-badge]').waitFor()
    const long = await page.evaluate(() => {
      const button = document.querySelector('[data-qa=sidebar] [data-qa=page-switcher]')
      const badge = button.querySelector('[data-qa=plan-badge]').getBoundingClientRect()
      const name = button.querySelector('bdi').parentElement
      const chevron = button.querySelector('svg[data-icon=chevrons-up-down]').getBoundingClientRect()
      return {
        cut: name.scrollWidth > name.clientWidth && getComputedStyle(name).textOverflow === 'ellipsis',
        clear: badge.left >= chevron.right + 10 - 0.5,
        inside: badge.top >= button.getBoundingClientRect().top && badge.bottom <= button.getBoundingClientRect().bottom,
      }
    })
    const after = await badges(page, '[data-qa=sidebar] [data-qa=page-switcher]', '[data-qa=plan-badge]')
    check(
      'Sidebar (computer): the page says “Paid” under its name (4px down, lined up with it); a long name is cut short with “…” while the badge keeps its size, clear of the arrows',
      side.length === 1 && side[0].text === 'Paid' && drawn(side) && under.gap === 4 && under.start === 0 && long.cut && after.length === 1 && after[0].width === side[0].width && long.clear && long.inside && drawn(after),
      JSON.stringify({ side, under, long, after }).slice(0, 400),
    )
    await shot(page, 'page-badges-computer', false)
    await context.close()
  })

  await step('Phone: menu → page switcher', async () => {
    const { context, page } = await openPage({ width: 390, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    await page.click(`${dialog('menu')} [data-qa=page-switcher]`)
    await waitOpen(page, 'pages')
    const list = await page.evaluate(() => [...document.querySelectorAll('[data-qa=page-option]')].map((b) => ({ id: b.dataset.page, checked: b.getAttribute('aria-checked'), tick: Boolean(b.querySelector('[data-qa=selected]')) })))
    check('All pages listed, the current one ticked', list.length === 4 && list[0].checked === 'true' && list[0].tick && list.filter((p) => p.tick).length === 1, JSON.stringify(list))
    check('The list offers to connect Instagram as well as a new page', (await count(page, `${dialog('pages')} [data-qa=add-page]`)) === 1 && (await count(page, `${dialog('pages')} [data-qa=connect-instagram]`)) === 1)
    const ms = await tapTime(page, () => page.click('[data-qa=page-option][data-page=p2]'), { selector: '[data-qa=post-card][data-post^="p2-"]' })
    await waitClosed(page, 'pages')
    const ids = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    check('One tap switches the page: the panel closes and the posts are the new page’s', ids.length === 6 && ids.every((id) => id.startsWith('p2-post-')) && toast.includes('ڕووناک'), `${ids.length} posts · ${toast}`)
    timing('…within 150 ms', ms <= 150, `${ms} ms`)
    await go(page, '/home', '[data-qa=home]')
    const status = await page.evaluate(() => ({
      text: document.querySelector('[data-qa=plan-card]').innerText.replace(/\s+/g, ' '),
      left: Number(document.querySelector('[data-qa=plan-progress]').getAttribute('aria-valuenow')),
    }))
    check(
      'Home shows the new page’s plan (the free month, active, 3 of its 30 days left: a short ring, its end date; no warning)',
      status.text.includes('بێبەرامبەر') && status.text.includes('چالاک') && status.left > 5 && status.left < 15 && /کارایە تا 20\d\d\/\d\d\/\d\d/.test(status.text) && !status.text.includes('کاتژمێر') && !status.text.includes('کۆتایی'),
      `${status.text} · ${status.left}%`,
    )
    await page.click('[data-qa=home-page-switch]')
    await waitOpen(page, 'pages')
    check('The page name on home also opens the switcher', true)
    await page.click('[data-qa=page-option][data-page=p1]')
    await waitClosed(page, 'pages')
    await context.close()
  })

  await step('Desktop: sidebar switcher', async () => {
    const { context, page } = await openPage({ width: 1440, route: '/home', session: true })
    await page.click('[data-qa=sidebar] [data-qa=page-switcher]')
    await waitOpen(page, 'pages')
    await page.waitForTimeout(200)
    const pos = await page.evaluate(() => {
      const a = document.querySelector('[data-qa=sidebar] [data-qa=page-switcher]').getBoundingClientRect()
      const p = document.querySelector('[data-qa=pages]').getBoundingClientRect()
      return { gap: p.top - a.bottom, right: Math.round(a.right - p.right) }
    })
    check('Opens as a menu right under the switcher, lined up with it (like Meta Business Suite)', near(pos.gap, 6, 2) && near(pos.right, 0, 2), JSON.stringify(pos))
    await page.click('[data-qa=page-option][data-page=p3]')
    await waitClosed(page, 'pages')
    const name = await text(page, '[data-qa=sidebar] [data-qa=page-switcher]')
    check('The sidebar shows the new page', name.includes('لانا'), name)
    const href = await page.getAttribute('[data-qa=sidebar] [data-qa=open-page]', 'href')
    check('“Open page” points at the new page on Facebook', href === 'https://www.facebook.com/lana.beauty', href)
    await context.close()
  })

  await step('An Instagram account: managed like a page; another one connected from the list', async () => {
    const { context, page, log } = await openPage({ width: 1440, route: '/posts', session: true, waitFor: '[data-qa=posts-screen]' })
    await page.click('[data-qa=sidebar] [data-qa=page-switcher]')
    await waitOpen(page, 'pages')
    await page.click('[data-qa=page-option][data-page=p4]')
    await waitClosed(page, 'pages')
    await page.locator('[data-qa=post-card][data-post^="p4-"]').first().waitFor()
    const ids = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    check('Its own posts show, and nothing of the Facebook pages', ids.length === 3 && ids.every((id) => id.startsWith('p4-post-')), ids.join())
    await page
      .waitForFunction(() => {
        const img = document.querySelector('[data-qa=sidebar] [data-qa=page-switcher] [data-qa=platform-badge] img')
        return Boolean(img?.complete && img.naturalWidth > 0)
      }, null, { timeout: 5000 })
      .catch(() => {})
    const badge = await page.evaluate(() => {
      const mark = document.querySelector('[data-qa=sidebar] [data-qa=page-switcher] [data-qa=platform-badge]')
      const img = mark?.querySelector('img')
      return { platform: mark?.dataset.platform, src: img?.getAttribute('src'), loaded: Boolean(img?.complete && img.naturalWidth > 0) }
    })
    check('The sidebar shows Instagram’s own mark (the owner’s file) on its picture', badge.platform === 'instagram' && badge.src === '/brand/instagram-logo.png' && badge.loaded, JSON.stringify(badge))
    const open = await page.evaluate(() => {
      const link = document.querySelector('[data-qa=sidebar] [data-qa=open-page]')
      return { href: link?.getAttribute('href'), label: link?.textContent?.trim() }
    })
    check('“Open” leads to the account on Instagram and says so', open.href === 'https://www.instagram.com/areez.style/' && open.label === 'کردنەوە لە ئینستاگرام', JSON.stringify(open))
    await page.click('[data-qa=sidebar] [data-qa=page-switcher]')
    await waitOpen(page, 'pages')
    await page.click(`${dialog('pages')} [data-qa=connect-instagram]`)
    await waitClosed(page, 'pages')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    check('Connecting Instagram (Meta’s window stood in for in the demo) says it is connected', toast.includes('ئینستاگرام بەسترایەوە'), toast)
    await page.click('[data-qa=sidebar] [data-qa=page-switcher]')
    await waitOpen(page, 'pages')
    const added = await page.evaluate(() => {
      const option = document.querySelector('[data-qa=page-option][data-page=p5]')
      return { name: option?.textContent ?? '', badge: option?.querySelector('[data-qa=platform-badge]')?.dataset.platform, all: document.querySelectorAll('[data-qa=page-option]').length }
    })
    check('…and the new account is in the list with its mark, no plan yet', added.all === 5 && added.name.includes('نیان') && added.badge === 'instagram' && added.name.includes('بێ پلان'), JSON.stringify(added))
    await page.keyboard.press('Escape')
    await waitClosed(page, 'pages')
    const bad = unexpected(log)
    check('Instagram in the demo: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
    await context.close()
  })
}

// ---------------------------------------------------------------- templates
async function templateFlows() {
  group('Templates')
  await step('The editor as a first visit finds it: its name, the reply, four rows to tick, Save and Back', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates/new', session: true, waitFor: '[data-qa=template-form]', editor: 'plain' })
    const first = await page.evaluate(() => {
      const form = document.querySelector('[data-qa=template-form]')
      const box = (el) => el.getBoundingClientRect()
      const rows = ['tag-switch', 'several-switch', 'message-switch', 'picture-switch'].map((name) => form.querySelector(`[data-qa=${name}]`))
      const save = form.querySelector('[data-qa=template-save]')
      const backButton = save.nextElementSibling
      const row = rows[0].parentElement
      const name = form.querySelector('[data-qa=template-name]')
      const label = name?.labels?.[0]
      const hint = name ? document.getElementById(name.getAttribute('aria-describedby') ?? '') : null
      return {
        rows: rows.map((el) => (el ? `${el.dataset.qa}:${el.dataset.checked}` : 'missing')),
        // Every option card the same soft shape: one height, one width, lightly rounded, on the subtle fill with a
        // hairline and a soft shadow under it.
        heights: [...new Set(rows.map((el) => Math.round(box(el.parentElement).height)))],
        widths: [...new Set(rows.map((el) => Math.round(box(el.parentElement).width)))],
        gaps: [...new Set(rows.slice(1).map((el, i) => Math.round(box(el.parentElement).top - box(rows[i].parentElement).bottom)))],
        soft: { radius: getComputedStyle(row).borderTopLeftRadius, fill: getComputedStyle(row).backgroundColor, line: getComputedStyle(row).borderTopWidth, shadow: getComputedStyle(row).boxShadow !== 'none' },
        fields: form.querySelectorAll('textarea, input:not([type=file]):not([type=checkbox])').length,
        // The name comes first: the form's first field, above the reply, its label shown; that it may be left
        // empty is told to a screen reader, with no line of its own on the screen.
        name: name && {
          first: form.querySelector('textarea, input:not([type=file]):not([type=checkbox])') === name,
          above: box(name).bottom <= box(form.querySelector('[data-qa=reply-text]')).top,
          label: label && box(label).height > 0 ? label.textContent.trim() : '',
          hint: hint?.textContent.trim() ?? '',
          hintShown: hint ? box(hint).height > 1 && box(hint).width > 1 : null,
          value: name.value,
        },
        // One even rhythm, edge to edge: the name's box, the reply's label, the reply's box, the first card, each
        // 16px from the next (no room left under a text box).
        rhythm: (() => {
          const reply = form.querySelector('[data-qa=reply-text]')
          const replyLabel = reply?.labels?.[0]
          if (!name || !reply || !replyLabel) return null
          return [box(replyLabel).top - box(name).bottom, box(row).top - box(reply).bottom].map(Math.round)
        })(),
        switches: form.querySelectorAll('[role=switch]').length,
        // Nothing of what was taken out: "More options", the message builder, Arabic replies, questions.
        removed: ['more-options', 'more-toggle', 'builder-switch', 'arabic-switch', 'topics-section', 'paid-lock', 'composer'].filter((qa) => document.querySelector(`[data-qa=${qa}]`)),
        preview: document.querySelector('[data-qa=preview-row]')?.dataset.open,
        // The form ends with its two buttons, each the card's full width on a phone, Save first.
        buttons: { stacked: box(backButton).top >= box(save).bottom, same: Math.round(box(save).width) === Math.round(box(backButton).width), wide: box(save).width >= box(form.querySelector('[data-qa=template-fields]')).width - 40, submits: form.querySelectorAll('button[type=submit]').length + document.querySelectorAll(`button[form="${form.id}"]`).length },
      }
    })
    check(
      'A new template is one short, soft form: its name, the reply, then four rows to tick (tag the commenter is ticked; several replies, a private message and a picture are not) and the preview, closed; nothing more',
      first.rows.join() === 'tag-switch:true,several-switch:false,message-switch:false,picture-switch:false' && first.fields === 2 && first.switches === 0 && first.removed.length === 0 && first.preview === 'false',
      JSON.stringify(first).slice(0, 300),
    )
    check(
      'The template’s name is the form’s first field, above the reply: its label shown, empty; a screen reader is told a name left empty comes from the first reply (no extra line on the screen)',
      Boolean(first.name?.first && first.name.above) && first.name.label === 'ناوی قاڵب' && first.name.value === '' && first.name.hint === 'بەتاڵ بێت، بە یەکەم وەڵام ناو دەنرێت.' && first.name.hintShown === false,
      JSON.stringify(first.name),
    )
    check('One even rhythm: the name’s box, the reply, and the first card are each 16px from the next, as the cards are', first.rhythm?.join() === '16,16', JSON.stringify(first.rhythm))
    check('Every option card has the same soft shape (52px tall, the form’s width, 16px apart, 8px corners, a hairline on the subtle fill, a soft shadow under it)', first.heights.join() === '52' && first.widths.length === 1 && first.gaps.join() === '16' && first.soft.radius === '8px' && first.soft.fill === 'rgb(246, 247, 249)' && first.soft.line === '1px' && first.soft.shadow, JSON.stringify({ heights: first.heights, gaps: first.gaps, widths: first.widths, soft: first.soft }))
    check('The form ends with Save and Back, each its full width on a phone, Save first; there is no second Save in the title row', first.buttons.stacked && first.buttons.same && first.buttons.wide && first.buttons.submits === 1, JSON.stringify(first.buttons))
    await page.click('[data-qa=template-save]')
    await page.waitForTimeout(100)
    const empty = await page.evaluate(() => ({ alerts: document.querySelectorAll('[data-qa=template-form] [role=alert]').length, focus: document.activeElement?.dataset.qa }))
    check('Saved empty, it asks for the one thing a template must have: a reply', empty.alerts === 1 && empty.focus === 'reply-text', JSON.stringify(empty))
    await page.fill('[data-qa=reply-text]', 'سوپاس بۆ کۆمێنتەکەت، وردەکارییەکانمان لە نامەدا بۆ ناردیت')
    // The preview is one tap away on a phone: its row opens it, in place.
    await page.click('[data-qa=preview-toggle]')
    await page.locator('[data-qa=reply-preview]').waitFor()
    check(
      'The preview’s row opens it, laid out as the platform’s post: the post, the comment and the page’s reply under it; no private chat yet',
      (await text(page, '[data-qa=preview-reply]')).includes('سوپاس بۆ کۆمێنتەکەت') && (await page.getAttribute('[data-qa=preview-post]', 'data-platform')) === 'facebook' && (await count(page, '[data-qa=preview-dm]')) === 0,
    )
    check('Unticked, a row holds nothing to fill in', (await count(page, '[data-qa=message-text]')) === 0 && (await count(page, '[data-qa=picture-input]')) === 0)
    await page.click('[data-qa=message-switch]')
    await page.fill('[data-qa=message-text]', 'سڵاو، ئەمە نرخەکانە')
    check('“Send a private message”, ticked, opens its text inside the row; written, the preview shows the chat', (await page.getAttribute('[data-qa=message-switch]', 'data-checked')) === 'true' && (await text(page, '[data-qa=preview-dm] [data-qa=preview-text]')).includes('ئەمە نرخەکانە'))
    // Like and Reply work in the preview, as on the platform.
    const like = page.locator('[data-qa=preview-like]')
    const unliked = await like.getAttribute('aria-pressed')
    const likes = async () => Number.parseInt(await text(page, '[data-qa=preview-likes]'), 10)
    const likesBefore = await likes()
    await like.click()
    check('Like under the preview’s post marks it liked, and the post’s count of likes goes up by one', unliked === 'false' && (await like.getAttribute('aria-pressed')) === 'true' && likesBefore > 0 && (await likes()) === likesBefore + 1, `${likesBefore} → ${await likes()}`)
    check('With one reply text, Reply under the comment is not a button', (await count(page, '[data-qa=preview-reply-link]')) === 0)
    await page.click('[data-qa=several-switch]')
    // The new box takes the focus in the next frame (after the tick itself has taken it).
    await page.waitForFunction(() => document.activeElement?.dataset.qa === 'reply-text', null, { timeout: 2000 }).catch(() => undefined)
    const second = await page.evaluate(() => ({ boxes: document.querySelectorAll('[data-qa=reply-text]').length, focus: document.activeElement?.dataset.qa, add: document.querySelectorAll('[data-qa=add-reply]').length }))
    check('“Several replies”, ticked, opens a second wording inside the row, ready to type, with the way to add more', second.boxes === 2 && second.focus === 'reply-text' && second.add === 1, JSON.stringify(second))
    await page.locator('[data-qa=reply-text]').nth(1).fill('زۆر سوپاس، سەیری نامەکانت بکە')
    // Unticked, the other wordings are put aside, not lost: ticked again, they are back.
    await page.click('[data-qa=several-switch]')
    const one = await count(page, '[data-qa=reply-text]')
    await page.click('[data-qa=several-switch]')
    check('Unticking “several replies” keeps what was written for when it is ticked again', one === 1 && (await page.locator('[data-qa=reply-text]').nth(1).inputValue()) === 'زۆر سوپاس، سەیری نامەکانت بکە', String(one))
    await page.click('[data-qa=preview-reply-link]')
    check(
      'With several, Reply shows the template’s next reply text, and says which of them it is',
      (await text(page, '[data-qa=preview-reply]')).includes('سەیری نامەکانت بکە') && (await text(page, '[data-qa=preview-reply-turn]')).includes('2'),
      await text(page, '[data-qa=preview-reply]'),
    )
    await page.click('[data-qa=preview-platform] [data-value=instagram]')
    check('The Instagram tab lays the same thread out as Instagram does', (await page.getAttribute('[data-qa=preview-post]', 'data-platform')) === 'instagram' && (await page.getAttribute('[data-qa=preview-dm]', 'data-platform')) === 'instagram')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    const card = (await text(page, '[data-qa=template-card]')).split('\n').map((line) => line.trim()).filter(Boolean)
    check('Saved without a name, the template is named after its first reply (cut at a word)', card[0]?.startsWith('سوپاس بۆ کۆمێنتەکەت') && card[0].endsWith('…') && Array.from(card[0]).length <= 41, card[0])
    await page.locator('[data-qa=template-card] a').first().click()
    await page.locator('[data-qa=template-form]').waitFor()
    const again = await page.evaluate(() => ({
      builder: document.querySelector('[data-qa=template-form]').dataset.builder,
      name: document.querySelector('[data-qa=template-name]')?.value,
      message: document.querySelector('[data-qa=message-text]')?.value,
      replies: document.querySelectorAll('[data-qa=reply-text]').length,
      removed: ['more-options', 'builder-switch', 'composer'].filter((qa) => document.querySelector(`[data-qa=${qa}]`)),
    }))
    check(
      'It opens again as it was written: the name it was given at the top, two reply texts, the message in its ticked row; no message builder',
      again.builder === 'false' && again.name?.startsWith('سوپاس بۆ کۆمێنتەکەت') && again.message === 'سڵاو، ئەمە نرخەکانە' && again.replies === 2 && again.removed.length === 0 && (await page.getAttribute('[data-qa=message-switch]', 'data-checked')) === 'true' && (await page.getAttribute('[data-qa=several-switch]', 'data-checked')) === 'true' && (await page.getAttribute('[data-qa=picture-switch]', 'data-checked')) === 'false',
      JSON.stringify(again),
    )
    const bad = unexpected(log)
    check('The plain editor: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Create, validate, images, save', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    check('Two starter templates, each with its summary', (await count(page, '[data-qa=template-card]')) === 2)
    await page.click('[data-qa=template-new]')
    await page.locator('[data-qa=template-form]').waitFor()
    await page.click('[data-qa=template-save]')
    await page.waitForTimeout(100)
    const errors = await page.evaluate(() => ({ alerts: [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent), focus: document.activeElement?.dataset.qa }))
    check('Saving empty says what is missing (a reply; a name is not asked for) and moves focus to the reply', errors.alerts.length === 1 && errors.focus === 'reply-text', JSON.stringify(errors))
    await page.fill('[data-qa=template-name]', 'Test')
    // More wordings of the reply: the row is ticked first (it opens a second one), then more are added in it.
    await page.click('[data-qa=several-switch]')
    for (let i = 0; i < 12; i++) {
      if (await page.isDisabled('[data-qa=add-reply]')) break
      await page.click('[data-qa=add-reply]')
    }
    const replies = await count(page, '[data-qa=reply-text]')
    check('Up to 10 random replies; “add” stops at 10', replies === 10 && (await page.isDisabled('[data-qa=add-reply]')), `${replies}`)
    const focused = await page.evaluate(() => document.activeElement?.dataset.qa)
    check('A new reply field gets focus, ready to type', focused === 'reply-text' || focused === 'add-reply', focused)
    // Every wording but the first (the form's own field) has its X.
    await page.click('[data-qa=remove-reply] >> nth=8')
    check('A reply can be removed', (await count(page, '[data-qa=reply-text]')) === 9 && (await count(page, '[data-qa=remove-reply]')) === 8)
    for (let i = 0; i < 3; i++) await page.locator('[data-qa=reply-text]').nth(i).fill(`Reply ${i + 1}`)
    // The private message: its words and its pictures, each in a row of its own to tick.
    await page.click('[data-qa=message-switch]')
    await page.click('[data-qa=picture-switch]')
    check('Ticked, the private message’s row and the picture’s row open their text and their pictures', (await count(page, '[data-qa=message-text]')) === 1 && (await count(page, '[data-qa=picture-input]')) === 1)
    await page.click('[data-qa=template-save]')
    const alerts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent))
    check('Ticked rows must be filled (the message text, at least one picture)', alerts.length === 2, alerts.join(' | '))
    await page.fill('[data-qa=message-text]', 'Hello')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const img = (n) => ({ name: `photo-${n}.png`, mimeType: 'image/png', buffer: png })
    await page.setInputFiles('[data-qa=picture-input]', [img(1), img(2)])
    await page.locator('[data-qa=picture-remove]').nth(1).waitFor()
    check('Pictures: two added, shown as thumbnails', (await count(page, '[data-qa=picture-remove]')) === 2)
    await page.setInputFiles('[data-qa=picture-input]', [img(3), img(4), img(5), img(6)])
    await page.waitForTimeout(150)
    const five = await count(page, '[data-qa=picture-remove]')
    const tooMany = await page.evaluate(() => document.querySelector('[data-qa=picture-error]')?.textContent ?? '')
    check('At most 5 pictures; extra ones are refused with a message', five === 5 && tooMany.includes('5') && (await count(page, '[data-qa=picture-add]')) === 0, `${five} · ${tooMany}`)
    await page.click('[data-qa=picture-remove] >> nth=0')
    await page.setInputFiles('[data-qa=picture-input]', [{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }])
    await page.waitForTimeout(100)
    const typeError = await page.evaluate(() => document.querySelector('[data-qa=picture-error]')?.textContent ?? '')
    await page.setInputFiles('[data-qa=picture-input]', [{ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(20 * 1024 * 1024 + 10) }])
    await page.waitForTimeout(100)
    const sizeError = await page.evaluate(() => document.querySelector('[data-qa=picture-error]')?.textContent ?? '')
    check('Only picture files under 20 MB are accepted (each is made a small JPEG before it is kept)', (await count(page, '[data-qa=picture-remove]')) === 4 && typeError.length > 0 && sizeError.length > 0 && typeError !== sizeError, `${typeError} | ${sizeError}`)
    // The buyer's preview: the words first, with the button that brings the rest (its ready words), the pictures after the tap.
    const firstStep = await text(page, '[data-qa=preview-dm]')
    const button = (await page.locator('[data-qa=preview-dm] [data-qa=preview-button]').first().textContent())?.trim() ?? ''
    await page.click('[data-qa=preview-step] [data-value=after]')
    check(
      'The preview shows the words first with the button that brings the rest, and the pictures after the tap',
      firstStep.includes('Hello') && button.length > 0 && (await count(page, '[data-qa=preview-dm] [data-qa=preview-album] [data-qa=picture]')) === 4,
      `${button} | ${firstStep.replace(/\s+/g, ' ').slice(0, 80)}`,
    )
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    const first = await text(page, '[data-qa=template-card]')
    check('Saved: back on the list, the new template first with its summary', first.startsWith('Test') && first.includes('4'), first.replace(/\s+/g, ' '))
    check('Template list after saving: 3', (await count(page, '[data-qa=template-card]')) === 3)

    await page.click('[data-qa=template-card][data-template=t1] a >> nth=0')
    await page.locator('[data-qa=template-form]').waitFor()
    check('Edit opens with the saved values', (await page.inputValue('[data-qa=template-name]')) === 'بەخێرهاتن' && (await count(page, '[data-qa=reply-text]')) === 5)
    await page.fill('[data-qa=template-name]', 'بەخێرهاتنی نوێ')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    check('Edits are saved in place', (await text(page, '[data-qa=template-card][data-template=t1]')).includes('بەخێرهاتنی نوێ'))
    await go(page, '/templates/zzz', `${dialog('template-sheet')} [data-qa=empty-state]`)
    await page.click(`${dialog('template-sheet')} [data-qa=empty-state-action]`)
    await waitClosed(page, 'template-sheet')
    check('An unknown template opens “not found” in its sheet, with the way back to the list', new URL(page.url()).pathname === '/templates' && (await count(page, '[data-qa=template-card]')) === 3, page.url())
    const bad = unexpected(log)
    check('Templates: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Text boxes as tall as their words: one line, a line more for each line, never a blank line under the text; the same without CSS field-sizing', async () => {
    // A browser without CSS field-sizing (an iPhone before iOS 26.2, Firefox before 152): it says it has none and
    // the property does nothing, so the text box's own few lines of script size it.
    const noFieldSizing = () => {
      const supports = CSS.supports.bind(CSS)
      CSS.supports = (...args) => (String(args[0]).includes('field-sizing') ? false : supports(...args))
      // A stylesheet built in script (the page's security policy allows no <style> of its own).
      const sheet = new CSSStyleSheet()
      sheet.replaceSync('textarea { field-sizing: fixed !important; }')
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    }
    for (const fallback of [false, true]) {
      const { context, page, log } = await openPage({ width: 390, route: '/templates/new', session: true, waitFor: '[data-qa=template-form]', editor: 'plain', init: fallback ? noFieldSizing : undefined })
      const how = fallback ? 'without field-sizing' : 'with field-sizing'
      // How many lines tall a box is, from its height, padding and border; and whether any text is hidden in it.
      const measure = (selector, nth = 0) =>
        page.evaluate(
          ({ selector, nth }) => {
            const el = document.querySelectorAll(selector)[nth]
            const s = getComputedStyle(el)
            const frame = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom) + parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth)
            const height = el.getBoundingClientRect().height
            const control = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--wb-control'))
            return { lines: Math.round(((height - frame) / parseFloat(s.lineHeight)) * 100) / 100, height: Math.round(height), control, hidden: el.scrollHeight - el.clientHeight, sizing: s.getPropertyValue('field-sizing'), wider: document.documentElement.scrollWidth - window.innerWidth }
          },
          { selector, nth },
        )
      const sizes = { empty: await measure('[data-qa=reply-text]') }
      await page.fill('[data-qa=reply-text]', 'سوپاس بۆ کۆمێنتەکەت لەنامەی تایبەت وەڵام درایتەوە')
      sizes.one = await measure('[data-qa=reply-text]')
      await page.fill('[data-qa=reply-text]', 'سوپاس بۆ کۆمێنتەکەت\nلەنامەی تایبەت\nوەڵام درایتەوە')
      sizes.three = await measure('[data-qa=reply-text]')
      await page.fill('[data-qa=reply-text]', 'سوپاس')
      sizes.back = await measure('[data-qa=reply-text]')
      check(
        `The comment’s reply box (${how}): one line (the height of the name’s box) empty and with a one-line reply, three for three lines, one again when the text is shorter; nothing hidden, the page no wider`,
        sizes.empty.sizing === (fallback ? 'fixed' : 'content') &&
          Object.values(sizes).every((size) => size.wider <= 0) &&
          ['empty', 'one', 'back'].every((k) => sizes[k].lines === 1 && sizes[k].height === sizes[k].control && sizes[k].hidden <= 0) &&
          sizes.three.lines === 3 &&
          sizes.three.hidden <= 0,
        JSON.stringify(sizes),
      )
      // The other boxes of the form: each wording of several replies, and the private message.
      await page.click('[data-qa=several-switch]')
      await page.locator('[data-qa=reply-text] >> nth=1').waitFor()
      await page.click('[data-qa=message-switch]')
      await page.locator('[data-qa=message-text]').waitFor()
      const others = { wording: await measure('[data-qa=reply-text]', 1), message: await measure('[data-qa=message-text]') }
      await page.fill('[data-qa=message-text]', 'سڵاو، ئەمە نرخەکانە')
      others.written = await measure('[data-qa=message-text]')
      // Up to about eleven lines it grows; after that it scrolls inside instead of filling the screen.
      await page.fill('[data-qa=message-text]', Array.from({ length: 20 }, (_, i) => `دێڕی ${i + 1}`).join('\n'))
      others.long = await measure('[data-qa=message-text]')
      check(
        `A wording of several replies and the private message (${how}): one line empty and for one line of text; a long text stops growing at about eleven lines and scrolls inside`,
        others.wording.lines === 1 && others.message.lines === 1 && others.written.lines === 1 && others.written.hidden <= 0 && others.long.height === 288 && others.long.hidden > 0,
        JSON.stringify(others),
      )
      const bad = unexpected(log)
      check(`Text boxes (${how}): no console errors`, bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    }
  })

  await step('Template cards, and the sheet a template opens in', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    const cards = await page.evaluate(() => {
      const list = [...document.querySelectorAll('[data-qa=template-card]')]
      const card = list[0]
      const edit = card.querySelector('[data-qa=template-edit]')
      const del = card.querySelector('[data-qa=template-delete]')
      const s = (el) => getComputedStyle(el)
      const r = (el) => el.getBoundingClientRect()
      return {
        count: list.length,
        shadows: list.every((c) => s(c).boxShadow !== 'none'),
        name: card.querySelector('h2')?.textContent,
        chips: [...card.querySelectorAll('[data-qa=template-chips] li')].map((li) => li.textContent),
        edit: { fill: s(edit).backgroundColor, border: s(edit).borderTopWidth, icon: edit.querySelector('svg')?.dataset.icon },
        del: { fill: s(del).backgroundColor, border: s(del).borderTopWidth, color: s(del).color, icon: del.querySelector('svg')?.dataset.icon, iconColor: s(del.querySelector('svg')).color },
        // New template, in the title row: a plus, then its words, in the app's one button shape (no stubby block).
        add: (() => {
          const add = document.querySelector('[data-qa=template-new]')
          return { icon: add.querySelector('svg')?.dataset.icon, words: add.textContent.trim(), w: Math.round(r(add).width), h: Math.round(r(add).height), fill: s(add).backgroundColor }
        })(),
        side: { level: Math.round(r(edit).top) === Math.round(r(del).top), same: Math.round(r(edit).width) === Math.round(r(del).width), fill: r(edit).width + r(del).width >= r(card).width - 32 - 8 - 2 },
        // Edit first in the reading order (on the right in Kurdish), Delete after it.
        editFirst: r(edit).left > r(del).left,
      }
    })
    check('Each template is its own card with a soft shadow: its name, what it does as small chips, how many posts use it', cards.count === 2 && cards.shadows && cards.name === 'بەخێرهاتن' && cards.chips.length >= 2, JSON.stringify(cards).slice(0, 300))
    check(
      'Its two actions side by side, half the card each, drawn as every button in the app: Edit white in its frame with a pencil, then Delete the same with red words and a red trash',
      cards.side.level &&
        cards.side.same &&
        cards.side.fill &&
        cards.editFirst &&
        cards.edit.fill === 'rgb(255, 255, 255)' &&
        cards.edit.border === '1px' &&
        cards.edit.icon === 'pencil' &&
        cards.del.fill === 'rgb(255, 255, 255)' &&
        cards.del.border === '1px' &&
        cards.del.color === 'rgb(180, 35, 24)' &&
        cards.del.icon === 'trash-2' &&
        cards.del.iconColor === 'rgb(180, 35, 24)',
      JSON.stringify({ edit: cards.edit, del: cards.del, side: cards.side, editFirst: cards.editFirst }),
    )
    check(
      '“New template” is the app’s solid blue button with a plus before its words: a phone’s 40px tall and wider than it is stubby (at least 96px)',
      cards.add.icon === 'plus' && cards.add.words === 'قاڵبی نوێ' && cards.add.h === 40 && cards.add.w >= 96 && cards.add.fill === 'rgb(0, 90, 238)',
      JSON.stringify(cards.add),
    )

    // The sheet fades in as it rises a little, over the list.
    await page.evaluate(() => {
      window.__rise = []
      const t0 = performance.now()
      const tick = () => {
        const panel = document.querySelector('[role=dialog][data-qa=template-sheet]')
        if (panel) window.__rise.push({ t: Math.round(performance.now() - t0), opacity: Number(getComputedStyle(panel).opacity), y: Math.round(panel.getBoundingClientRect().top) })
        if (performance.now() - t0 < 1200) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await page.click('[data-qa=template-new]')
    await waitOpen(page, 'template-sheet')
    await page.waitForTimeout(600)
    const rise = await page.evaluate(() => window.__rise)
    const start = rise[0]
    const done = rise.find((f) => f.opacity === 1 && f.y === 0)
    check(
      'A new template opens in a sheet that fades in as it rises (from 16px lower, in about a quarter of a second)',
      Boolean(start && done) && start.opacity < 0.5 && start.y >= 8 && done.t - start.t <= 450 && rise.every((f, i) => i === 0 || f.y <= rise[i - 1].y),
      JSON.stringify({ start, done, frames: rise.length }),
    )
    const sheet = await page.evaluate(() => {
      const panel = document.querySelector('[role=dialog][data-qa=template-sheet]')
      const r = panel.getBoundingClientRect()
      const foot = panel.querySelector('[data-qa=template-save]').parentElement
      return {
        full: r.top === 0 && r.left === 0 && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight,
        inert: document.getElementById('root').inert,
        list: Boolean(document.querySelector('#root [data-qa=templates-screen]')),
        path: location.pathname,
        title: document.getElementById(panel.getAttribute('aria-labelledby'))?.textContent,
        foot: { fill: getComputedStyle(foot).backgroundColor, line: getComputedStyle(foot).borderTopWidth },
        scrolls: getComputedStyle(panel.querySelector('[data-qa=template-body]')).overflowY,
      }
    })
    check('On a phone the sheet takes the whole screen, over the list (kept behind it, inert), at its own address', sheet.full && sheet.inert && sheet.list && sheet.path === '/templates/new', JSON.stringify(sheet))
    check('Its title row, the form scrolling inside it, and Save and Back at its foot on a light band', sheet.title === 'قاڵبی نوێ' && sheet.scrolls === 'auto' && sheet.foot.fill === 'rgb(246, 247, 249)' && sheet.foot.line === '1px', JSON.stringify(sheet))
    await page.keyboard.press('Escape')
    await waitClosed(page, 'template-sheet')
    const after = await page.evaluate(() => ({ path: location.pathname, inert: document.getElementById('root').inert, focus: document.activeElement?.dataset.qa }))
    check('Escape (or Back) closes it to the list, the focus back on “New template”', after.path === '/templates' && !after.inert && after.focus === 'template-new', JSON.stringify(after))
    const bad = unexpected(log)
    check('Template cards and the sheet: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()

    // A tablet: the sheet as wide as a form reads well, centred; its title, its form and its Save on one edge.
    const tablet = await openPage({ width: 768, height: 1024, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await tablet.page.click('[data-qa=template-new]')
    await waitOpen(tablet.page, 'template-sheet')
    await tablet.page.waitForTimeout(450)
    const mid = await tablet.page.evaluate(() => {
      const panel = document.querySelector('[role=dialog][data-qa=template-sheet]')
      const r = panel.getBoundingClientRect()
      const layer = panel.parentElement.getBoundingClientRect()
      const rtl = getComputedStyle(panel).direction === 'rtl'
      const start = (el) => Math.round(rtl ? el.getBoundingClientRect().right : el.getBoundingClientRect().left)
      return {
        width: Math.round(r.width),
        top: Math.round(r.top),
        centred: Math.abs((r.left + r.right) / 2 - (layer.left + layer.right) / 2) < 2,
        edges: [document.getElementById(panel.getAttribute('aria-labelledby')), panel.querySelector('[data-qa=template-fields]'), panel.querySelector('[data-qa=template-save]')].map(start),
      }
    })
    check('On a tablet the sheet is as wide as a form reads well (600px), centred, standing on the bottom edge; its title, its form and its Save line up on one edge', mid.width === 600 && mid.top === 24 && mid.centred && new Set(mid.edges).size === 1, JSON.stringify(mid))
    await tablet.context.close()

    const desk = await openPage({ width: 1440, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await desk.page.click('[data-qa=template-card][data-template=t1] [data-qa=template-edit]')
    await waitOpen(desk.page, 'template-sheet')
    await desk.page.waitForTimeout(450)
    const wide = await desk.page.evaluate(() => {
      const panel = document.querySelector('[role=dialog][data-qa=template-sheet]')
      const r = panel.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        // Centred on its layer (the window, less the scroll bar's place the page keeps).
        centred: Math.abs((r.left + r.right) / 2 - (panel.parentElement.getBoundingClientRect().left + panel.parentElement.getBoundingClientRect().right) / 2) < 2,
        corners: getComputedStyle(panel).borderTopLeftRadius,
        beside: Boolean(panel.querySelector('[data-qa=reply-preview]')) && !panel.querySelector('[data-qa=preview-row]'),
        path: location.pathname,
      }
    })
    check('On a computer it is a tall sheet standing on the bottom edge (24px of the darkened page above it, 12px corners), centred, the preview beside the form', wide.top === 24 && wide.bottom === 900 && wide.width === 1080 && wide.centred && wide.corners === '12px' && wide.beside && wide.path === '/templates/t1', JSON.stringify(wide))
    await desk.page.mouse.click(12, 12)
    await desk.page.waitForTimeout(400)
    check('A tap on the darkened page leaves it open: a long form is not lost to a stray tap', (await count(desk.page, dialog('template-sheet'))) === 1)
    await desk.page.click(`${dialog('template-sheet')} [data-qa=panel-close]`)
    await waitClosed(desk.page, 'template-sheet')
    check('Its close button closes it to the list', new URL(desk.page.url()).pathname === '/templates')
    await desk.context.close()
  })

  await step('Delete', async () => {
    const { context, page } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await page.click('[data-qa=template-card][data-template=t2] [data-qa=template-delete]')
    await waitOpen(page, 'confirm')
    const body = await text(page, dialog('confirm'))
    await page.click('[data-qa=confirm-no]')
    await waitClosed(page, 'confirm')
    check('Delete asks first and says how many posts will stop (cancel keeps it)', /4/.test(body) && (await count(page, '[data-qa=template-card]')) === 2, body.replace(/\s+/g, ' ').slice(0, 80))
    await page.click('[data-qa=template-card][data-template=t2] [data-qa=template-delete]')
    await waitOpen(page, 'confirm')
    await page.click('[data-qa=confirm-yes]')
    await waitClosed(page, 'confirm')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    check('Deleted, with a message', (await count(page, '[data-qa=template-card]')) === 1 && toast.length > 0, toast)
    await go(page, '/posts', '[data-qa=posts-screen]')
    const p2 = await page.getAttribute('[data-post="p1-post-2"]', 'data-active')
    check('Posts that used it are turned off (nothing left to reply with)', p2 === 'false')
    await context.close()
  })
}

// ---------------------------------------------------------------- plans
async function planFlows() {
  group('Plans, packages and purchase history')
  await step('A running plan: nothing to buy until it ends', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, waitFor: '[data-qa=plans-screen]' })
    const state = { ...(await planCard(page)), options: await count(page, '[data-qa=package-option]'), buy: await count(page, '[data-qa=buy]') }
    check(
      'One month runs on this page: one plain card (“Active”, the day it ends as year/month/day, “Unlimited” posts); no packages and no buy button',
      state.status === 'Active' && YMD.test(state.ends) && daysTo(state.ends) > 0 && state.posts === 'Unlimited' && state.options === 0 && state.buy === 0,
      JSON.stringify(state),
    )
    await page.click('[data-qa=plans-tabs] [data-value=history]')
    await page.waitForURL('**/plans/history')
    check('Purchase history is still there', (await count(page, '[data-qa=history-row]')) === 2)
    await context.close()
  })

  await step('The plan card: one plain card, its state in English in every language (“Active”, “Expired”), the day it ends as year/month/day and its posts; nothing else, no blue', async () => {
    const LABELS = { ckb: ['کارایە تا', 'بەسەرچوو لە', 'پۆستەکان'], ar: ['سارية حتى', 'انتهت في', 'المنشورات'], en: ['Valid until', 'Expired on', 'Posts'] }
    const drawn = (page) =>
      page.evaluate(() => {
        const card = document.querySelector('section[data-qa=plan-card]')
        if (!card) return null
        const tag = card.querySelector('[data-qa=plan-status]')
        const list = card.querySelector('dl')
        const probe = document.createElement('div')
        probe.className = 'bg-surface'
        document.body.append(probe)
        const surface = getComputedStyle(probe).backgroundColor
        probe.remove()
        const [t, l] = [tag, list].map((el) => el.getBoundingClientRect())
        const s = getComputedStyle(card)
        return {
          status: tag.innerText.trim(),
          lang: tag.getAttribute('lang'),
          tag: Math.round(t.height),
          inside: [s.paddingTop, s.paddingInlineStart].join(' '),
          gap: Math.round(l.top - t.bottom),
          plain: s.backgroundColor === surface && s.borderTopWidth === '1px',
          labels: [...card.querySelectorAll('dt')].map((dt) => [dt.innerText.trim(), getComputedStyle(dt).fontSize]),
          values: [...card.querySelectorAll('dd')].map((dd) => [dd.innerText.trim(), getComputedStyle(dd).fontSize]),
          columns: getComputedStyle(list).gridTemplateColumns.split(' ').length,
          words: card.innerText.split('\n').map((line) => line.trim()).filter(Boolean).length,
          name: card.getAttribute('aria-label'),
        }
      })
    for (const lang of LANGS) {
      const { context, page } = await openPage({ width: 390, lang, route: '/plans', session: true, waitFor: 'section[data-qa=plan-card]' })
      const on = await drawn(page)
      check(
        `${lang}: “Active” (English, a 28px tag), 16px over two facts side by side: “${LABELS[lang][0]}” over the day as year/month/day, “${LABELS[lang][2]}” over “Unlimited” (12px labels, 18px values); 20px inside, white, a hairline; those five words only`,
        on !== null &&
          on.status === 'Active' &&
          on.lang === 'en' &&
          on.tag === 28 &&
          on.gap === 16 &&
          on.inside === '20px 20px' &&
          on.plain &&
          on.columns === 2 &&
          on.labels[0][0] === LABELS[lang][0] &&
          on.labels[1][0] === LABELS[lang][2] &&
          on.labels.every(([, size]) => size === '12px') &&
          YMD.test(on.values[0][0]) &&
          on.values[1][0] === 'Unlimited' &&
          on.values.every(([, size]) => size === '18px') &&
          on.words === 5 &&
          Boolean(on.name),
        JSON.stringify(on),
      )
      // The plan ended ten days ago: “Expired”, the day it ended, and the packages under it.
      await page.evaluate(() => {
        const key = 'welambot.demo.v5'
        const data = JSON.parse(localStorage.getItem(key))
        const plan = data.pages.find((p) => p.id === 'p1').plan
        const ended = new Date(Date.now() - 10 * 86400000)
        plan.endsAt = `${ended.getFullYear()}-${String(ended.getMonth() + 1).padStart(2, '0')}-${String(ended.getDate()).padStart(2, '0')}`
        plan.endsAtIso = ended.toISOString()
        localStorage.setItem(key, JSON.stringify(data))
      })
      await page.reload()
      await page.locator('section[data-qa=plan-card][data-status=expired]').waitFor()
      const off = await drawn(page)
      const options = await count(page, '[data-qa=package-option]')
      check(
        `${lang}: an ended plan says “Expired” (English), “${LABELS[lang][1]}” over the day it ended (10 days ago), its posts; the packages under it`,
        off !== null && off.status === 'Expired' && off.lang === 'en' && off.labels[0][0] === LABELS[lang][1] && daysTo(off.values[0][0]) === -10 && off.words === 5 && options > 0,
        JSON.stringify(off),
      )
      if (lang === 'ckb') {
        await go(page, '/plans', '[data-qa=plans-screen]')
        await page.evaluate(() => {
          const key = 'welambot.demo.v5'
          const data = JSON.parse(localStorage.getItem(key))
          data.selectedPageId = 'p3'
          localStorage.setItem(key, JSON.stringify(data))
        })
        await page.reload()
        await page.locator('[data-qa=package-option]').first().waitFor()
        check('A page that never had a plan: no plan card, the packages straight away', (await count(page, '[data-qa=plan-card]')) === 0)
      }
      await context.close()
    }
  })

  await step('Buy and history (a page without a plan)', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]' })
    const radios = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => ({ id: b.dataset.package, checked: b.getAttribute('aria-checked'), badge: b.querySelector('[data-qa=package-badge]')?.dataset.badge ?? '', height: Math.round(b.getBoundingClientRect().height), text: b.innerText.replace(/\s+/g, ' ') })))
    // The demo account has had the free plan (on p2): its page without a plan only buys.
    check(
      'A page without a plan (its account had the free plan): 1, 2 and 3 months; the best package (3 months) is chosen',
      radios.map((r) => r.id).join() === 'basic,pro2,pro3' && radios.find((r) => r.checked === 'true')?.id === 'pro3',
      JSON.stringify(radios.map(({ id, checked }) => [id, checked])),
    )
    check(
      'One list, each package a row: its name, its price (15,000, 25,000, 35,000); no card repeating the chosen one',
      radios.map((r) => r.text).every((text, i) => text.includes(['یەک مانگ', 'دوو مانگ', 'سێ مانگ'][i]) && text.includes(['15,000', '25,000', '35,000'][i])) && (await count(page, '[data-qa=package-summary]')) === 0,
      JSON.stringify(radios.map((r) => r.text)),
    )
    // The 3 months is the best package and also the lowest price a month: one tag, "best package".
    check('Tags as the world’s apps show them: “best package” on the 3 months', radios.map((r) => r.badge).join() === ',,best', radios.map((r) => r.badge).join())
    check('Every row the same height (64px)', radios.every((r) => r.height === 64), radios.map((r) => r.height).join(' '))
    const perMonth = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-qa=package-option]')].map((b) => [b.dataset.package, b.querySelector('[data-qa=per-month]')?.textContent ?? ''])))
    check(
      'The 2 and 3 months say what a month comes to (to the nearest hundred): 12,500 and 11,700',
      perMonth.pro2 === 'مانگانە 12,500 د.ع' && perMonth.pro3 === 'مانگانە 11,700 د.ع' && !perMonth.basic && !perMonth.free,
      JSON.stringify(perMonth),
    )
    const plain = await page.evaluate(() => {
      const title = document.getElementById('packages-title')
      const r = title?.getBoundingClientRect()
      return { shared: document.querySelectorAll('[data-qa=plans-includes]').length, titleHidden: Boolean(r && r.width <= 1 && r.height <= 1), title: title?.textContent ?? '' }
    })
    check(
      'Just the list and its button: no heading on screen (its name, for screen readers, stays) and no list of what every package has',
      plain.shared === 0 && plain.titleHidden && plain.title === 'هەڵبژاردنی پاکێج',
      JSON.stringify(plain),
    )
    await page.click('[data-qa=package-option][data-package=basic]')
    check('Choosing another package moves the ✓', (await page.getAttribute('[data-package=basic]', 'aria-checked')) === 'true' && (await count(page, '[data-package=basic] [data-qa=selected]')) === 1 && (await count(page, '[data-qa=plans-screen] [data-qa=selected]')) === 1)
    const buy = await page.evaluate(() => {
      const button = document.querySelector('[data-qa=buy]')
      const r = button.getBoundingClientRect()
      const list = document.querySelector('[role=radiogroup][aria-labelledby=packages-title]').getBoundingClientRect()
      let pinned = false
      for (let el = button; el; el = el.parentElement) pinned ||= ['sticky', 'fixed'].includes(getComputedStyle(el).position)
      return { bottom: Math.round(r.bottom), gap: Math.round(r.top - list.bottom), pinned }
    })
    check('Phones: the button 16px under the list, in the flow (not pinned), in view without scrolling', !buy.pinned && buy.gap === 16 && buy.bottom <= 844, JSON.stringify(buy))
    check('This page has no purchases yet: its history is empty (each page keeps its own)', await (async () => {
      await page.click('[data-qa=plans-tabs] [data-value=history]')
      await page.waitForURL('**/plans/history')
      const empty = await count(page, '[data-qa=history-empty]')
      await page.click('[data-qa=plans-tabs] [data-value=packages]')
      await page.waitForURL(/\/plans$/)
      await page.click('[data-qa=package-option][data-package=basic]')
      return empty === 1
    })())
    await page.click('[data-qa=buy]')
    await page.waitForURL('**/plans/checkout/basic')
    await page.locator('[data-qa=checkout]').waitFor()
    const summary = await text(page, '[data-qa=checkout]')
    check('Order summary at its own address (/plans/checkout/basic): package, page, months, unlimited posts and price', summary.includes('یەک مانگ') && summary.includes('جوانکاری لانا') && summary.includes('بێ سنوور') && summary.includes('15,000') && (await count(page, '[data-qa=checkout] [data-qa=per-month]')) === 0, summary.replace(/\s+/g, ' ').slice(0, 90))
    await page.reload()
    await page.locator('[data-qa=checkout]').waitFor()
    check('The order summary survives a reload', (await text(page, '[data-qa=checkout-total]')).includes('15,000'))
    await page.click('[data-qa=pay]')
    const paying = await page.evaluate(() => {
      const button = document.querySelector('[data-qa=pay]')
      return { busy: button?.getAttribute('aria-busy'), mark: Boolean(button?.querySelector('[data-qa=loader]')), text: button?.innerText.trim() }
    })
    check('Paying: the button shows the loading sign and says it is paying until the payment goes through', paying.busy === 'true' && paying.mark && paying.text === 'پارەدان…', JSON.stringify(paying))
    await page.locator('[data-qa=checkout-success]').waitFor()
    const receipt = await page.evaluate(() => ({ path: location.pathname, text: document.querySelector('[data-qa=receipt]')?.innerText.replace(/\s+/g, ' ') ?? '', status: document.querySelector('[data-qa=order-status]')?.dataset.status }))
    check('Paid: the purchase summary opens at its own address with the result, amount, status and details', /^\/plans\/history\/o[a-z0-9]+$/.test(receipt.path) && receipt.text.includes('15,000') && receipt.text.includes('جوانکاری لانا') && receipt.status === 'paid', `${receipt.path} ${receipt.text.slice(0, 120)}`)
    // Back goes where the person came from (Plans); the history tab lists the purchase.
    await page.click('[data-qa=back]')
    await page.waitForURL(/\/plans$/)
    await page.click('[data-qa=plans-tabs] [data-value=history]')
    await page.waitForURL('**/plans/history')
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-qa=history-row]')].map((r) => r.innerText.replace(/\s+/g, ' ')))
    const total = (await text(page, '[data-qa=history-summary]')).replace(/\s+/g, ' ')
    check('This page’s history: one purchase, under what was paid in all', rows.length === 1 && rows[0].includes('یەک مانگ') && rows[0].includes('15,000') && total.includes('کۆی پارەدراو') && total.includes('15,000'), `${rows.join(' | ')} — ${total}`)
    const list = await page.evaluate(() => {
      const card = document.querySelector('[data-qa=history]')
      const row = document.querySelector('[data-qa=history-row]').getBoundingClientRect()
      const name = document.querySelector('[data-qa=history-row] span span').getBoundingClientRect()
      const words = document.querySelector('[data-qa=history-summary] dt').getBoundingClientRect()
      return {
        card: getComputedStyle(card).borderTopWidth === '1px',
        height: Math.round(row.height),
        // The total's words and the rows' words start on one line, 16px in (right to left: their right edges).
        lined: Math.abs(words.right - name.right) <= 1,
        // Paid is the rule: only a waiting or refunded purchase says its state.
        states: document.querySelectorAll('[data-qa=history] [data-qa=order-status]').length,
      }
    })
    check('One list in one card: 64px rows, their words lined up with the total’s, no state said for a paid purchase', list.card && list.height >= 64 && list.lined && list.states === 0, JSON.stringify(list))
    await page.click('[data-qa=history-row]')
    await page.waitForURL(/\/plans\/history\/o[a-z0-9]+$/)
    check('A row opens that purchase’s summary; the result shows only right after buying', (await count(page, '[data-qa=receipt]')) === 1 && (await count(page, '[data-qa=checkout-success]')) === 0)
    await page.goBack()
    await page.waitForURL('**/plans/history')
    await page.click('[data-qa=plans-tabs] [data-value=packages]')
    await page.waitForURL(/\/plans$/)
    const after = { ...(await planCard(page)), buy: await count(page, '[data-qa=buy]') }
    check('After paying: the plan runs (“Active”, ending a month from now), and nothing to buy until it ends', after.status === 'Active' && daysTo(after.ends) >= 27 && daysTo(after.ends) <= 32 && after.buy === 0, JSON.stringify(after))
    await go(page, '/plans/checkout/pro3', '[data-qa=plans-screen]')
    check('A page whose plan runs cannot open an order summary: back to Plans', new URL(page.url()).pathname === '/plans')
    await context.close()
  })

  await step('A package off sale cannot be ordered; the 3 months’ summary says what a month comes to', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans/checkout/pro', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]' })
    check('An old link to the old Pro’s order summary: back to Plans', new URL(page.url()).pathname === '/plans' && (await count(page, '[data-qa=checkout]')) === 0, page.url())
    await go(page, '/plans?package=pro', '[data-qa=package-option]')
    check('Asked for the old Pro (an old link): the best package is chosen instead', (await page.getAttribute('[data-qa=package-option][data-package=pro3]', 'aria-checked')) === 'true' && (await count(page, '[data-qa=package-option][data-package=pro]')) === 0)
    await go(page, '/plans/checkout/pro3', '[data-qa=checkout]')
    const total = (await text(page, '[data-qa=checkout-total]')).replace(/\s+/g, ' ')
    check('The 3 months’ order summary: 35,000, and 11,700 a month', total.includes('35,000') && total.includes('مانگانە 11,700 د.ع'), total)
    await context.close()
  })

  await step('A new account can also start the free plan from Plans with one tap: on every page that can have it', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]' })
    await newAccount(page)
    await page.locator('[data-qa=package-option][data-package=free]').waitFor()
    const radios = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => `${b.dataset.package}:${b.getAttribute('aria-checked')}`))
    check('A new account’s page: the free plan first, then 1, 2 and 3 months; the best package (3 months) is chosen', radios.join() === 'free:false,basic:false,pro2:false,pro3:true', radios.join())
    await page.click('[data-qa=package-option][data-package=free]')
    const row = (await text(page, '[data-qa=package-option][data-package=free]')).replace(/\s+/g, ' ')
    const button = await text(page, '[data-qa=buy]')
    check(
      'The free plan’s row says its 30 days and its 10 posts; the button starts it (no order summary)',
      row.includes('30 ڕۆژ') && row.includes('10 پۆستی چالاک') && button.includes('بێبەرامبەر'),
      `${row} · ${button}`,
    )
    await page.click('[data-qa=buy]')
    await page.locator('[data-qa=plan-card][data-status=active]').waitFor()
    const toasts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText))
    const started = await planCard(page)
    check(
      'Started: the plan runs on this page (“Active” for its 30 days, its 10 posts), and nothing else to choose until it ends; it is on for the account’s other page without a plan too',
      started.status === 'Active' && daysTo(started.ends) >= 29 && daysTo(started.ends) <= 31 && started.posts === '10' && (await count(page, '[data-qa=package-option]')) === 0 && new URL(page.url()).pathname === '/plans' && toasts.some((t) => t.includes('بۆ 2 پەیجەکەت')),
      `${JSON.stringify(started)} ${JSON.stringify(toasts)}`,
    )
    await page.waitForTimeout(400)
    const plans = await page.evaluate(() => JSON.parse(localStorage.getItem('welambot.demo.v5')).pages.map((p) => `${p.id}:${p.plan?.packageId ?? '-'}`))
    check('…each page that had no plan runs it now; the paid ones keep theirs', plans.join() === 'p1:basic,p2:free,p3:free,p4:basic', plans.join())
    await context.close()
  })

  await step('A special offer while the plan runs (the Instagram account): its card, its order summary, bought at its price; the plan goes on', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p4', waitFor: '[data-qa=special-offer]' })
    const card = await page.evaluate(() => {
      const box = document.querySelector('[data-qa=special-offer]')
      return {
        pkg: box.dataset.package,
        text: box.innerText.replace(/\s+/g, ' '),
        price: box.querySelector('[data-qa=special-price]')?.textContent ?? '',
        month: box.querySelector('[data-qa=per-month]')?.textContent ?? '',
        extend: box.querySelector('[data-qa=special-offer-extends]')?.textContent ?? '',
      }
    })
    check(
      'The 3 months at 28,000 (35,000 crossed out, 20% off), 9,300 a month, until when, and its months on the end of the plan',
      card.pkg === 'pro3' && card.price === '28,000' && card.text.includes('35,000') && card.text.includes('20%') && card.month === 'مانگانە 9,300 د.ع' && card.extend.length > 0,
      card.text.slice(0, 200),
    )
    const daysBefore = daysTo(await text(page, '[data-qa=plan-ends]'))
    await page.click('[data-qa=special-offer-take]')
    await page.waitForURL('**/plans/checkout/pro3')
    await page.locator('[data-qa=checkout]').waitFor()
    const summary = await page.evaluate(() => ({
      badge: document.querySelector('[data-qa=checkout] [data-qa=package-badge]')?.dataset.badge ?? '',
      text: document.querySelector('[data-qa=checkout]').innerText.replace(/\s+/g, ' '),
      total: document.querySelector('[data-qa=checkout-total]').innerText.replace(/\s+/g, ' '),
      discount: [...document.querySelectorAll('[data-qa=checkout-discount]')].map((row) => row.innerText).join(' ').replace(/\s+/g, ' '),
    }))
    check(
      'Its order summary: the special offer’s badge, the day the plan then ends, the usual 35,000 and the 7,000 the offer takes off, the total 28,000, and what happens after paying',
      summary.badge === 'special' && summary.text.includes('کۆتایی پلان') && summary.total.includes('28,000') && !summary.total.includes('35,000') && summary.discount.includes('35,000') && summary.discount.includes('7,000') && summary.text.includes('دەخرێنە سەر کۆتایی'),
      `${summary.discount} · ${summary.text.slice(0, 200)}`,
    )
    await page.click('[data-qa=pay]')
    await page.locator('[data-qa=checkout-success]').waitFor()
    const receipt = (await text(page, '[data-qa=receipt]')).replace(/\s+/g, ' ')
    check('Paid at the offer’s price; the purchase’s summary says it was the special offer', receipt.includes('28,000') && receipt.includes('ئۆفەری تایبەت'), receipt.slice(0, 160))
    await page.click('[data-qa=back]')
    await page.waitForURL(/\/plans/)
    await go(page, '/plans', '[data-qa=plan-card]')
    const daysAfter = daysTo(await text(page, '[data-qa=plan-ends]'))
    const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('welambot.demo.v5')).pages.find((p) => p.id === 'p4')?.plan?.packageId)
    check(
      'Used: no offer any more; the plan is now the 3 months, its days added on the end (the card’s date ~3 months later)',
      (await count(page, '[data-qa=special-offer]')) === 0 && plan === 'pro3' && daysAfter >= daysBefore + 88 && daysAfter <= daysBefore + 93,
      `${daysBefore} → ${daysAfter} · ${plan}`,
    )
    await context.close()
  })

  await step('A special offer on a page without a plan: its card, its package chosen at its price; its notice leads there', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p1', waitFor: '[data-qa=home]' })
    // As the server sends them: an offer for the new page (the 2 months at 20,000, for 5 days) and its notice.
    await page.evaluate(() => {
      const key = 'welambot.demo.v5'
      const data = JSON.parse(localStorage.getItem(key))
      const end = new Date(Date.now() + 5 * 86400000)
      const pad = (n) => String(n).padStart(2, '0')
      const day = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`
      data.offers = [...data.offers, { id: 'so-qa', pageId: 'p3', packageId: 'pro2', price: 20000, note: 'بۆ دەستپێکردن.', endsAt: `${day}T23:59:59` }]
      data.notices = [{ id: 'n-qa', kind: 'specialOffer', pageId: 'p3', packageId: 'pro2', price: 20000, endsAt: day, note: 'بۆ دەستپێکردن.', minutesAgo: 2, read: false }, ...data.notices]
      localStorage.setItem(key, JSON.stringify(data))
    })
    await page.reload()
    await page.locator('[data-qa=home]').waitFor()
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    const told = (await text(page, '[data-qa=notification] >> nth=0')).replace(/\s+/g, ' ')
    check('The bell: “a special offer for you”, the package, the page, the price, until when, and the admin’s words', told.includes('ئۆفەرێکی تایبەت بۆ تۆ') && told.includes('دوو مانگ') && told.includes('جوانکاری لانا') && told.includes('20,000') && told.includes('بۆ دەستپێکردن'), told.slice(0, 160))
    await page.click('[data-qa=notification] >> nth=0')
    await page.waitForURL('**/plans')
    await page.locator('[data-qa=special-offer]').waitFor()
    const state = await page.evaluate(() => ({
      card: document.querySelector('[data-qa=special-offer]')?.dataset.package,
      note: document.querySelector('[data-qa=special-offer-note]')?.textContent ?? '',
      extend: document.querySelectorAll('[data-qa=special-offer-extends]').length,
      chosen: document.querySelector('[data-qa=package-option][aria-checked=true]')?.dataset.package,
      row: document.querySelector('[data-qa=package-option][data-package=pro2]')?.innerText.replace(/\s+/g, ' ') ?? '',
      badge: document.querySelector('[data-qa=package-option][data-package=pro2] [data-qa=package-badge]')?.dataset.badge,
      buy: document.querySelector('[data-qa=buy]')?.innerText ?? '',
    }))
    check(
      'That page’s Plans: the offer’s card (no plan to extend), its package chosen, at 20,000 with 25,000 crossed out and the special badge; the button asks 20,000',
      state.card === 'pro2' && state.note === 'بۆ دەستپێکردن.' && state.extend === 0 && state.chosen === 'pro2' && state.row.includes('20,000') && state.row.includes('25,000') && state.badge === 'special' && state.buy.includes('20,000'),
      JSON.stringify(state),
    )
    await context.close()
  })

  await step('The weekly offer («ئۆفەری تایبەت بۆتۆ!»): its card counts down, every package 10% off, its order summary, bought at its price; its notice; gone when it ends', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3', waitFor: '[data-qa=home]' })
    // As the server sends it: 10% off every package for 48 hours (here, 47 hours and a bit left), and its notice.
    await page.evaluate(() => {
      const key = 'welambot.demo.v5'
      const data = JSON.parse(localStorage.getItem(key))
      const endsAt = new Date(Date.now() + (47 * 60 + 30) * 60000).toISOString()
      data.offers = [{ id: 'wo-qa', pageId: 'p3', packageId: null, price: null, percent: 10, note: '', endsAt }, ...data.offers]
      data.notices = [{ id: 'n-wo', kind: 'weeklyOffer', pageId: 'p3', percent: 10, endsAt: endsAt.slice(0, 10), endsAtIso: endsAt, minutesAgo: 1, read: false }, ...data.notices]
      localStorage.setItem(key, JSON.stringify(data))
    })
    await page.reload()
    await page.locator('[data-qa=home]').waitFor()
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    const told = (await text(page, '[data-qa=notification] >> nth=0')).replace(/\s+/g, ' ')
    check('The bell: «ئۆفەری تایبەت بۆتۆ!», 10% off every package, the page, until its day and time', told.includes('ئۆفەری تایبەت بۆتۆ!') && told.includes('10%') && told.includes('هەموو پاکێجەکان') && told.includes('جوانکاری لانا'), told)
    await page.click('[data-qa=notification] >> nth=0')
    await page.waitForURL('**/plans')
    await page.locator('[data-qa=weekly-offer]').waitFor()
    const read = () =>
      page.evaluate(() => {
        const card = document.querySelector('[data-qa=weekly-offer]')
        const options = Object.fromEntries(
          [...document.querySelectorAll('[data-qa=package-option]')].map((b) => [
            b.dataset.package,
            { price: b.querySelector('[data-qa=option-price]')?.textContent ?? '', was: b.querySelector('[data-qa=was-price]')?.textContent?.replace(/\s+/g, ' ') ?? '', badge: b.querySelector('[data-qa=package-badge]')?.dataset.badge ?? '', height: Math.round(b.getBoundingClientRect().height) },
          ]),
        )
        const part = (key) => card?.querySelector(`[data-qa=countdown-${key}]`)?.textContent ?? ''
        return {
          title: card?.querySelector('h2')?.textContent ?? '',
          percent: card?.querySelector('[data-qa=weekly-percent]')?.textContent ?? '',
          time: [part('hours'), part('minutes'), part('seconds')],
          timer: card?.querySelector('[role=timer]')?.getAttribute('aria-label') ?? '',
          first: Boolean(card && card.parentElement?.firstElementChild === card),
          options,
          buy: document.querySelector('[data-qa=buy]')?.innerText ?? '',
        }
      })
    const before = await read()
    await page.waitForTimeout(1300)
    const after = await read()
    check(
      'Its card first on Plans: the title, −10%, and the time left as hours, minutes and seconds (47 hours), counting down each second; a screen reader hears the hours and minutes',
      before.first && before.title === 'ئۆفەری تایبەت بۆتۆ!' && before.percent.includes('10%') && before.time[0] === '47' && /^\d\d$/.test(before.time[1]) && before.time.join(':') !== after.time.join(':') && before.timer.includes('47'),
      JSON.stringify({ before: before.time, after: after.time, title: before.title, percent: before.percent, timer: before.timer }),
    )
    check(
      'Every package 10% off, its usual price crossed out under it: 13,500, 22,500 and 31,500; the tags stay the packages’ own (the best package), and every row is 64px',
      before.options.basic?.price === '13,500' && before.options.pro2?.price === '22,500' && before.options.pro3?.price === '31,500' && before.options.basic.was.includes('15,000') && before.options.pro3.was.includes('35,000') && before.options.pro3.badge === 'best' && !before.options.basic.badge && Object.values(before.options).every((o) => o.height === 64) && before.buy.includes('31,500'),
      JSON.stringify({ options: before.options, buy: before.buy }),
    )
    await page.click('[data-qa=buy]')
    await page.waitForURL('**/plans/checkout/pro3')
    await page.locator('[data-qa=checkout]').waitFor()
    const summary = await page.evaluate(() => ({
      band: document.querySelector('[data-qa=checkout-weekly]')?.innerText.replace(/\s+/g, ' ') ?? '',
      countdown: document.querySelector('[data-qa=offer-countdown-text]')?.textContent ?? '',
      discount: [...document.querySelectorAll('[data-qa=checkout-discount]')].map((row) => row.innerText).join(' ').replace(/\s+/g, ' '),
      total: document.querySelector('[data-qa=checkout-total]')?.innerText.replace(/\s+/g, ' ') ?? '',
      badge: document.querySelector('[data-qa=checkout] [data-qa=package-badge]')?.dataset.badge ?? '',
    }))
    check(
      'Its order summary: the offer’s band with the time left (hh:mm:ss), the usual 35,000 and 10% (3,500) off, the total 31,500',
      summary.band.includes('ئۆفەری تایبەت بۆتۆ!') && /^\d\d:\d\d:\d\d$/.test(summary.countdown) && summary.discount.includes('35,000') && summary.discount.includes('3,500') && summary.discount.includes('10%') && summary.total.includes('31,500') && summary.badge === 'best',
      JSON.stringify(summary),
    )
    await page.click('[data-qa=pay]')
    await page.locator('[data-qa=checkout-success]').waitFor()
    const receipt = (await text(page, '[data-qa=receipt-amount]')).replace(/\s+/g, ' ')
    check('Paid at the offer’s price (31,500)', receipt.includes('31,500'), receipt)
    await go(page, '/plans', '[data-qa=plans-screen]')
    check('Used: its card is gone', (await count(page, '[data-qa=weekly-offer]')) === 0)
    await context.close()

    // An offer whose time runs out while it is on the screen: its card goes, and the prices are the usual ones.
    const second = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3', waitFor: '[data-qa=home]' })
    await second.page.evaluate(() => {
      const key = 'welambot.demo.v5'
      const data = JSON.parse(localStorage.getItem(key))
      data.offers = [{ id: 'wo-end', pageId: 'p3', packageId: null, price: null, percent: 10, note: '', endsAt: new Date(Date.now() + 4000).toISOString() }, ...data.offers]
      localStorage.setItem(key, JSON.stringify(data))
    })
    await go(second.page, '/plans', '[data-qa=weekly-offer]')
    await second.page.locator('[data-qa=weekly-offer]').waitFor({ state: 'detached', timeout: 8000 })
    const prices = await second.page.evaluate(() => [...document.querySelectorAll('[data-qa=option-price]')].map((el) => el.textContent).join())
    check('When its time runs out on the screen, its card goes and the packages are back at their usual prices', prices === '15,000,25,000,35,000', prices)
    await second.context.close()

    // The weekly offer's screens by the design rules (contrast, palette, corners, icons, targets, width), in each
    // language, light and dark, on a phone and a computer.
    const fails = []
    for (const [width, lang, theme] of [[390, 'ckb', 'light'], [390, 'ckb', 'dark'], [390, 'ar', 'light'], [390, 'en', 'dark'], [1440, 'ckb', 'light'], [1440, 'en', 'dark']]) {
      const view = await openPage({ width, lang, theme, colorScheme: theme, route: '/home', session: true, pageId: 'p3', waitFor: '[data-qa=home]', perf: false })
      await view.page.evaluate(() => {
        const key = 'welambot.demo.v5'
        const data = JSON.parse(localStorage.getItem(key))
        data.offers = [{ id: 'wo-audit', pageId: 'p3', packageId: null, price: null, percent: 10, note: '', endsAt: new Date(Date.now() + 40 * 3600000).toISOString() }, ...data.offers]
        localStorage.setItem(key, JSON.stringify(data))
      })
      for (const [route, wait] of [['/plans', '[data-qa=weekly-offer]'], ['/plans/checkout/pro2', '[data-qa=checkout-weekly]']]) {
        await go(view.page, route, wait)
        await settle(view.page)
        const a = await view.page.evaluate(auditInPage, { minTarget: width < 1024 ? 40 : 32, palette: [...PALETTE[theme], ...PALETTE.shared], iconColors: ICON_COLORS[theme], contentIcons: CONTENT_ICONS })
        const label = `${route} ${width}px ${lang} ${theme}`
        const problems = [
          a.overflowX > 0 && `${a.overflowX}px too wide`,
          a.small.length && `small ${a.small[0].el}`,
          a.unnamed.length && `unnamed ${a.unnamed[0].el}`,
          a.contrastFails.length && `contrast ${a.contrastFails[0].el} ${a.contrastFails[0].ratio}`,
          a.rounded.length && `radius ${a.rounded[0]}`,
          a.buttons.length && `button ${a.buttons[0]}`,
          a.offPalette.length && `colour ${a.offPalette[0]}`,
          a.truncated.length && `clipped ${a.truncated[0]}`,
          (a.icons.misplaced.length || a.icons.offColor.length || a.icons.offStroke) && `icons ${[...a.icons.misplaced, ...a.icons.offColor].join('; ')} ${a.icons.offStroke}`,
          Object.keys(a.typeScale).some((key) => !TYPE_SCALE.has(key)) && `type ${Object.keys(a.typeScale).filter((key) => !TYPE_SCALE.has(key)).join(' ')}`,
        ].filter(Boolean)
        for (const problem of problems) fails.push(`${label}: ${problem}`)
        if (width === 390 && route === '/plans') await shot(view.page, `weekly-offer-${lang}-${theme}`, true)
      }
      await view.context.close()
    }
    check('The weekly offer’s card and order summary keep the design rules in every language, light and dark, on a phone and a computer', fails.length === 0, fails.slice(0, 4).join(' | '))
  })

  await step('Each page keeps its own purchase history; a purchase of another page does not show', async () => {
    const { context, page } = await openPage({ width: 1440, route: '/plans/history', session: true, pageId: 'p1', waitFor: '[data-qa=history]' })
    const rows = await count(page, '[data-qa=history-row]')
    await go(page, '/plans/history/o1', '[data-qa=receipt]')
    const receipt = (await text(page, '[data-qa=receipt]')).replace(/\s+/g, ' ')
    check('The first page: its two purchases, each with its summary (order number, dates, method)', rows === 2 && receipt.includes('o1') && receipt.includes('FastPay'), `${rows} ${receipt.slice(0, 100)}`)
    await go(page, '/plans/history/nope', '[data-qa=receipt]')
    check('An unknown purchase: a clear note and the way back to history', (await count(page, '[data-qa=receipt] [data-qa=empty-state]')) === 1)
    await context.close()
  })
}

// ---------------------------------------------------------------- statistics
async function statsFlows() {
  group('Statistics')
  const figures = (page) => page.evaluate(() => [...document.querySelectorAll('[data-qa=stats-figures] [data-qa=figure-value]')].map((v) => Number(v.innerText.replace(/[^\d]/g, ''))))
  await step('Statistics: the figures, replies per day and the posts that answered most', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    await page.click(`${dialog('menu')} [data-qa=nav-item][href="/stats"]`)
    await page.locator('[data-qa=stats-screen] [data-qa=stats-figures]').waitFor()
    await waitClosed(page, 'menu')
    const s = await page.evaluate(() => ({
      bars: document.querySelectorAll('[data-qa=stats-chart] [data-qa=chart-bar]').length,
      posts: document.querySelectorAll('[data-qa=stats-post]').length,
      period: document.querySelector('[data-qa=stats-screen]').dataset.period,
      current: document.querySelector('[aria-current=page]')?.getAttribute('href') ?? null,
    }))
    const month = await figures(page)
    const [comments, replied, liked, messaged] = month
    check('From the menu: comments, replies, likes and private messages for the page', month.length === 4 && comments >= replied && replied >= liked && liked >= messaged && messaged > 0, month.join(', '))
    check('Replies per day: a column for each day of the 30', s.period === '30' && s.bars >= 25 && s.bars <= 30, `${s.bars} columns`)
    check('The posts that answered most (five at most)', s.posts >= 1 && s.posts <= 5, `${s.posts} posts`)
    const plot = page.locator('[data-qa=stats-chart] [data-qa=chart-plot]')
    await plot.scrollIntoViewIfNeeded()
    const box = await plot.boundingBox()
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(150)
    const tip = (await page.locator('[data-qa=chart-tooltip]').innerText().catch(() => '')).replace(/\s+/g, ' ')
    check('A finger tap on a day shows its replies and comments, and they stay once the finger lifts', /\d/.test(tip) && tip.includes('کۆمێنتەکان'), tip)
    await page.click('[data-qa=stats-chart] [data-qa=chart-table-toggle]')
    check('…and every day is in a table too', (await count(page, '[data-qa=stats-chart] tbody tr')) === 30)
    await page.click('[data-qa=stats-period] [data-value="7"]')
    await page.waitForURL('**/stats/week')
    await page.waitForFunction(() => document.querySelector('[data-qa=stats-screen]')?.dataset.period === '7')
    // The table follows the period a moment later on a slow machine (CI): its 7 days waited for, not caught halfway.
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=stats-chart] tbody tr').length === 7, null, { timeout: 5000 }).catch(() => {})
    const week = await figures(page)
    check('The last 7 days have their own address (/stats/week), with the week’s figures', week[0] > 0 && week[0] < comments && (await count(page, '[data-qa=stats-chart] tbody tr')) === 7, `${week[0]} of ${comments}`)
    await page.goBack()
    await page.locator('[data-qa=home]').waitFor()
    check('Periods do not pile up in history: back leaves Statistics', true)
    const bad = unexpected(log)
    check('Statistics: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Statistics for a page with nothing answering yet', async () => {
    const { context, page } = await openPage({ width: 390, route: '/stats', session: true, pageId: 'p3', waitFor: '[data-qa=stats-empty]' })
    const note = await text(page, '[data-qa=stats-empty]')
    check('No comments yet: it says so in one plain line, and no figures', note === 'No statistics yet' && (await count(page, '[data-qa=stats-figures]')) === 0, note)
    await context.close()
  })
}

// ---------------------------------------------------------------- answers by question
async function questionFlows() {
  group('Answers by question, Arabic replies')
  const DEMO = 'welambot.demo.v5'
  const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), DEMO)

  await step('A template keeps its Arabic replies and questions when it is saved (the editor does not set them up)', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    // The demo's second template answers the price by itself; it is given Arabic here, as an earlier app saved it.
    await page.waitForTimeout(300)
    await page.evaluate((key) => {
      const data = JSON.parse(localStorage.getItem(key))
      data.templates = data.templates.map((t) => (t.id === 't2' ? { ...t, repliesAr: ['شكراً لتعليقك، أرسلنا لك السعر'], dmTextAr: 'الأسعار والمقاسات هنا.' } : t))
      localStorage.setItem(key, JSON.stringify(data))
    }, DEMO)
    await page.reload()
    await page.locator('[data-qa=templates-screen]').waitFor()
    const before = (await stored(page))?.templates?.find((t) => t.id === 't2')
    await page.click('[data-qa=template-card][data-template=t2] a >> nth=0')
    await page.locator('[data-qa=template-form]').waitFor()
    const form = await page.evaluate(() => ({
      builder: document.querySelector('[data-qa=template-form]').dataset.builder,
      name: document.querySelector('[data-qa=template-name]')?.value,
      message: document.querySelector('[data-qa=message-text]')?.value,
      shown: ['more-options', 'builder-switch', 'arabic-switch', 'reply-text-ar', 'dm-text-ar', 'topics-section', 'topic', 'paid-lock'].filter((qa) => document.querySelector(`[data-qa=${qa}]`)),
    }))
    check(
      'It opens as the plain form (its name first, the message in its row), with nothing of its Arabic or its question to set',
      form.builder === 'false' && form.name === 'نرخ و زانیاری' && Boolean(form.message?.startsWith('نرخ و قەبارەکان')) && form.shown.length === 0,
      JSON.stringify(form),
    )
    await page.locator('[data-qa=reply-text]').first().fill('نرخەکەمان لە نامەدا بۆ ناردیت 🌷')
    await page.fill('[data-qa=message-text]', 'نرخ و قەبارەکان لێرەن.')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    await page.waitForTimeout(300)
    const after = (await stored(page))?.templates?.find((t) => t.id === 't2')
    const same = (key) => JSON.stringify(after?.[key]) === JSON.stringify(before?.[key])
    check(
      'Saved: the reply and the message as changed; its Arabic replies, its message in Arabic and its question as they were (and nothing of an order form)',
      after?.replies?.[0] === 'نرخەکەمان لە نامەدا بۆ ناردیت 🌷' &&
        after.dmText === 'نرخ و قەبارەکان لێرەن.' &&
        same('repliesAr') &&
        after.repliesAr?.length === 1 &&
        same('dmTextAr') &&
        after.dmTextAr === 'الأسعار والمقاسات هنا.' &&
        same('topics') &&
        after.topics?.length === 1 &&
        !('order' in after) &&
        !('products' in after),
      JSON.stringify({ repliesAr: after?.repliesAr, dmTextAr: after?.dmTextAr, topics: after?.topics?.length, keys: Object.keys(after ?? {}) }),
    )
    const card = await text(page, '[data-qa=template-card][data-template=t2]')
    check('Its card still says it answers a question (and nothing about orders)', card.includes('1 پرسیار') && !card.includes('داواکاری'), card.replace(/\s+/g, ' '))
    const bad = unexpected(log)
    check('Template editor: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Without a paid plan: nothing in the template editor is locked', async () => {
    const { context, page } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    // Every page on the free plan: the app as such an account sees it.
    await page.waitForTimeout(300)
    await page.evaluate((key) => {
      const data = JSON.parse(localStorage.getItem(key))
      data.pages = data.pages.map((p) => (p.plan ? { ...p, plan: { ...p.plan, packageId: 'free' } } : p))
      localStorage.setItem(key, JSON.stringify(data))
    }, DEMO)
    await page.reload()
    await go(page, '/templates/new', '[data-qa=template-form]')
    check('The free plan: the template editor is the same form, with no plans’ card in it', (await count(page, '[data-qa=paid-lock]')) === 0 && (await count(page, '[data-qa=composer-lock]')) === 0 && (await count(page, '[data-qa=message-switch]')) === 1)
    await context.close()
  })

  await step('Statistics: what the comments asked, in all and per post', async () => {
    const { context, page } = await openPage({ width: 390, route: '/stats', session: true, waitFor: '[data-qa=stats-asked]' })
    const rows = await page.$$eval('[data-qa=asked-row]', (els) => els.map((e) => e.dataset.key))
    check('The questions the comments asked (price), and no line about ordering', rows.includes('price') && !rows.includes('orders'), rows.join(','))
    check('Each post that answered says what its comments asked most', (await count(page, '[data-qa=post-asked]')) >= 1)
    await context.close()
  })
}

// ---------------------------------------------------------------- paused screens, closed app
async function pictureFlows() {
  group('Pictures: the Welambot mark while they load and when they cannot')
  await step('Posts: the mark first, then the picture fades in; a dropped one keeps the mark; nothing moves', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/posts', session: true, waitFor: '[data-qa=post-card]' })
    await page.evaluate(() => {
      window.__shift = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value
      }).observe({ type: 'layout-shift', buffered: true })
    })
    const ids = ['p1-post-1', 'p1-post-2', 'p1-post-3', 'p1-post-4']
    const read = () =>
      page.evaluate((ids) => {
        const out = {}
        for (const id of ids) {
          const box = document.querySelector(`[data-post="${id}"] [data-qa=picture]`)
          const mark = box?.querySelector('[data-qa=picture-mark]')
          const picture = box?.querySelector('img:not([data-qa=picture-mark])')
          out[id] = box
            ? {
                state: box.dataset.state,
                height: Math.round(box.getBoundingClientRect().height * 10) / 10,
                mark: Boolean(mark && mark.complete && mark.naturalWidth > 0 && getComputedStyle(mark).visibility !== 'hidden'),
                markWidth: mark ? Math.round(mark.getBoundingClientRect().width) : 0,
                boxWidth: box.getBoundingClientRect().width,
                picture: picture ? getComputedStyle(picture).opacity : null,
              }
            : null
        }
        return out
      }, ids)
    const early = await read()
    await page.waitForFunction(() => document.querySelector('[data-post="p1-post-3"] [data-qa=picture]')?.dataset.state === 'ready', null, { timeout: 6000 }).catch(() => {})
    await page.waitForTimeout(350)
    const late = await read()
    check('While a picture loads, the Welambot mark (PNG) holds its place', early['p1-post-3']?.state === 'loading' && early['p1-post-3'].mark, JSON.stringify(early['p1-post-3']))
    check('Arrived pictures show in full', late['p1-post-1']?.state === 'ready' && late['p1-post-1'].picture === '1' && late['p1-post-3']?.picture === '1', JSON.stringify([late['p1-post-1'], late['p1-post-3']]))
    check('A picture that cannot come (the connection drops): the mark stays, no broken image', late['p1-post-2']?.state === 'failed' && late['p1-post-2'].mark && late['p1-post-2'].picture === null, JSON.stringify(late['p1-post-2']))
    check('A Facebook post of words alone has no picture box (as on Facebook), from the start', early['p1-post-4'] === null && late['p1-post-4'] === null, JSON.stringify(late['p1-post-4']))
    const boxed = ids.filter((id) => late[id])
    const expected = Math.min(48, Math.max(24, Math.round(late['p1-post-1'].boxWidth * 0.18)))
    check('The mark is the same size in every box: 18% of it, 24 to 48px', boxed.length === 3 && boxed.every((id) => Math.abs(late[id].markWidth - expected) <= 1), `${boxed.map((id) => late[id].markWidth).join(',')} for ${late['p1-post-1'].boxWidth}px boxes`)
    const shift = await page.evaluate(() => window.__shift)
    check('Nothing moves: boxes keep their height, no layout shift', boxed.every((id) => early[id]?.height === late[id].height) && shift === 0, `shift ${shift}; ${boxed.map((id) => `${early[id]?.height}->${late[id].height}`).join(' ')}`)
    // The picture seen once shows at once next time, without the fade (moving inside the app, as a person does).
    const move = (path) => page.evaluate((path) => {
      history.pushState(null, '', path)
      dispatchEvent(new PopStateEvent('popstate'))
    }, path)
    await move('/templates')
    await page.locator('[data-qa=templates-screen]').waitFor()
    await move('/posts')
    await page.locator('[data-post="p1-post-1"] [data-qa=picture]').waitFor()
    const again = await page.evaluate(() => {
      const box = document.querySelector('[data-post="p1-post-1"] [data-qa=picture]')
      return { state: box?.dataset.state, opacity: box ? getComputedStyle(box.querySelector('img:not([data-qa=picture-mark])')).opacity : null }
    })
    check('A picture already seen shows at once on return', again.state === 'ready' && again.opacity === '1', JSON.stringify(again))
    const bad = unexpected(log)
    check('Pictures: no console errors or failed requests (but the one dropped on purpose)', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })
}

async function pausedFlows() {
  group('Paused screens and a closed app')
  await step('A return time and the gears: shown while ahead; the gears turn only here, and stand still for reduced motion', async () => {
    const ahead = new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString()
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const app = { open: true, message: '', paused: [{ screen: 'stats', message: '', until: ahead }, { screen: 'plans', message: '', until: past }] }
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const { context, page, log } = await openPage({ width: 390, route: '/stats', session: true, reducedMotion, waitFor: '[data-qa=paused-screen]', db: { app } })
      const notice = await page.evaluate(() => {
        const until = document.querySelector('[data-qa=paused-until]')
        const gears = [...document.querySelectorAll('[data-gear]')].map((gear) => getComputedStyle(gear).animationName)
        const button = document.querySelector('[data-qa=paused-home]').getBoundingClientRect().height
        const title = parseFloat(getComputedStyle(document.getElementById('screen-title')).fontSize)
        return { until: until?.innerText ?? null, time: until?.querySelector('time')?.getAttribute('datetime') ?? null, gears, button, title }
      })
      if (reducedMotion === 'no-preference') {
        check('Return time shown, formatted, with the exact time in datetime', Boolean(notice.until) && notice.time === ahead && /کاتی گەڕانەوە/.test(notice.until), JSON.stringify(notice))
        check('Two gears that turn (gear-turn)', notice.gears.length === 2 && notice.gears.every((name) => name === 'gear-turn'), notice.gears.join())
        check('Standard sizes: a phone’s 40px button, the 20px title', notice.button === 40 && notice.title === 20, `${notice.button} ${notice.title}`)
        await go(page, '/plans', '[data-qa=paused-screen]')
        check('A return time already past is not shown', (await count(page, '[data-qa=paused-until]')) === 0)
        await go(page, '/home', '[data-qa=home]')
        const elsewhere = await page.evaluate(() => [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).animationName.includes('gear-turn')).length)
        check('The animation exists only on the maintenance notice', elsewhere === 0, String(elsewhere))
      } else check('Reduced motion: the gears stand still', notice.gears.length === 2 && notice.gears.every((name) => name === 'none'), notice.gears.join())
      const bad = unexpected(log)
      check(`Return time (${reducedMotion}): no console errors or failed requests`, bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    }
  })

  await step('A paused screen: a calm notice in its place; the rest of the app works', async () => {
    const app = { open: true, message: '', paused: [{ screen: 'plans', message: 'New prices tonight at 9.' }, { screen: 'stats', message: '' }] }
    const { context, page, log } = await openPage({ width: 390, route: '/plans', session: true, waitFor: '[data-qa=paused-screen]', db: { app } })
    const notice = await page.evaluate(() => ({
      text: document.querySelector('[data-qa=paused-screen]').innerText,
      home: document.querySelector('[data-qa=paused-home]')?.getAttribute('href'),
      support: document.querySelector('[data-qa=paused-support]')?.getAttribute('href'),
      plans: Boolean(document.querySelector('[data-qa=plans-screen]')),
      focus: document.getElementById('screen-title')?.tagName,
    }))
    check('Plans paused: the admin’s message, the way home and support; nothing of Plans', notice.text.includes('New prices tonight at 9.') && notice.home === '/home' && /t\.me/.test(notice.support ?? '') && !notice.plans && notice.focus === 'H1', JSON.stringify(notice).slice(0, 160))
    await go(page, '/stats', '[data-qa=paused-screen]')
    const stats = (await text(page, '[data-qa=paused-screen]')).replace(/\s+/g, ' ')
    check('Statistics paused with no message: the standard words, naming the section', stats.includes('ئامارەکان'), stats.slice(0, 100))
    await page.click('[data-qa=paused-home]')
    await page.locator('[data-qa=home]').waitFor()
    check('Home and the other screens work as usual', (await count(page, '[data-qa=post-card]')) > 0)
    const bad = unexpected(log)
    check('Paused screens: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('A closed app: its own page for the app and sign-in; the landing page keeps a line on top', async () => {
    const app = { open: false, message: 'Back at 22:00.', paused: [] }
    const { context, page } = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', db: { app } })
    await page.locator('[data-qa=app-closed]').waitFor()
    check('Landing: the line on top, with the message', (await text(page, '[data-qa=app-closed]')).includes('22:00'))
    await go(page, '/login', '[data-qa=app-closed-screen]')
    const closed = (await text(page, '[data-qa=app-closed-screen]')).replace(/\s+/g, ' ')
    check('Sign-in: the closed page, with the message and support; no sign-in button', closed.includes('22:00') && (await count(page, '[data-qa=facebook-login]')) === 0 && (await count(page, '[data-qa=paused-support]')) === 1, closed.slice(0, 100))
    await context.close()
  })
}

// ---------------------------------------------------------------- back buttons
async function backButtons() {
  group('Back buttons')
  await step('Closing the template sheet, the policies and choosing a page again', async () => {
    const { context, page } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await page.click('[data-qa=template-new]')
    await waitOpen(page, 'template-sheet')
    const head = await page.evaluate(() => {
      const sheet = document.querySelector('[role=dialog][data-qa=template-sheet]')
      const title = document.getElementById(sheet.getAttribute('aria-labelledby')).getBoundingClientRect()
      const close = sheet.querySelector('[data-qa=panel-close]').getBoundingClientRect()
      return { end: close.right <= title.left + 1, icon: sheet.querySelector('[data-qa=panel-close] svg')?.dataset.icon, backs: sheet.querySelectorAll('[data-qa=back]').length }
    })
    check('Template sheet: its title, and the close button at the end of the row (no arrow back)', head.end && head.icon === 'x' && head.backs === 0, JSON.stringify(head))
    await page.click(`${dialog('template-sheet')} [data-qa=panel-close]`)
    await waitClosed(page, 'template-sheet')
    check('…and it closes to Templates', new URL(page.url()).pathname === '/templates')
    await page.click('[data-qa=template-new]')
    await waitOpen(page, 'template-sheet')
    await page.fill('[data-qa=template-name]', 'From the form')
    await page.fill('[data-qa=template-form] textarea >> nth=0', 'Thanks!')
    const saves = await page.evaluate(() => [...document.querySelectorAll('button[type=submit]')].map((button) => `${button.dataset.qa ?? button.innerText.trim().slice(0, 20)}${button.closest('[role=dialog]') ? '' : ' (outside the sheet)'}`))
    check('Template sheet: its one Save is at its foot (none in the title row)', (await count(page, '[data-qa=template-save-top]')) === 0 && saves.length === 1 && saves[0] === 'template-save', saves.join(', '))
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    check('Template sheet: Save saves and closes to Templates', (await text(page, '[data-qa=templates-screen]')).includes('From the form') && new URL(page.url()).pathname === '/templates')

    await go(page, '/home', '[data-qa=home]')
    await go(page, '/select-page', '[data-qa=select-page]')
    check('Choosing a page again (one is chosen): the way back', (await count(page, 'header [data-qa=back]')) === 1)
    await page.click('header [data-qa=back]')
    await page.locator('[data-qa=home]').waitFor()
    check('…goes back into the app', page.url().endsWith('/home'))
    await context.close()

    const visitor = await openPage({ width: 390, route: '/login', waitFor: '[data-qa=login]' })
    await visitor.page.click('[data-qa=login] a[href="/terms"]')
    await visitor.page.locator('[data-qa=legal]').waitFor()
    await visitor.page.click('header [data-qa=back]')
    await visitor.page.locator('[data-qa=login]').waitFor()
    check('Policies opened from sign-in: back returns to sign-in', visitor.page.url().endsWith('/login'))
    await visitor.page.click('header [data-qa=back]')
    await visitor.page.locator('[data-qa=landing]').waitFor()
    check('Sign-in: back goes to the landing page', new URL(visitor.page.url()).pathname === '/')
    await visitor.context.close()
  })
}

// ---------------------------------------------------------------- profile
async function profileFlows() {
  group('Profile')
  await step('Profile: 16px under the title; one card', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-card]' })
    const gaps = await page.evaluate(() => {
      const title = document.getElementById('screen-title').closest('div.mb-4').getBoundingClientRect()
      const card = document.querySelector('[data-qa=profile-card]').getBoundingClientRect()
      return { title: Math.round(card.top - title.bottom), cards: document.querySelectorAll('[data-qa=profile-screen] .shadow-card').length }
    })
    check('Spacing: 16px under the title; one card holds all of Profile', gaps.title === 16 && gaps.cards === 1, JSON.stringify(gaps))
    await context.close()
  })

  await step('The account at the top of Profile: who, and its state; no list of pages (the page list has them)', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=account-card]' })
    const state = () =>
      page.evaluate(() => ({
        name: document.querySelector('[data-qa=account-card]')?.innerText.replace(/\s+/g, ' ').trim(),
        status: document.querySelector('[data-qa=meta-status]')?.innerText.trim(),
        tone: document.querySelector('[data-qa=meta-status]')?.dataset.state,
        pages: document.querySelectorAll('[data-qa=meta-pages], [data-qa=meta-page], [data-qa=page-reconnect]').length,
        connect: ['reconnect', 'profile-add-page', 'profile-connect-instagram'].map((name) => Boolean(document.querySelector(`[data-qa=connect-section] [data-qa=${name}]`))),
      }))
    const all = await state()
    check(
      'The person (name, “Facebook account”) and “connected” at the row’s end; under them connecting again, a new page and Instagram; no pages listed',
      all.name.includes('ئاراس ئەحمەد') && all.name.includes('هەژماری فەیسبووک') && all.status === 'بەستراوە' && all.tone === 'connected' && all.pages === 0 && all.connect.every(Boolean),
      JSON.stringify(all),
    )
    // One page lost its connection (the owner removed it in Facebook's window, say): the state says so.
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('welambot.demo.v5'))
      data.pages = data.pages.map((item) => (item.id === 'p2' ? { ...item, connected: false } : item))
      localStorage.setItem('welambot.demo.v5', JSON.stringify(data))
    })
    await page.reload()
    await page.locator('[data-qa=account-card]').waitFor()
    const one = await state()
    check('A page that cannot answer: the state asks for attention (connecting again is the row under it)', one.tone === 'attention' && one.status !== all.status && one.pages === 0, JSON.stringify(one))
    const bad = unexpected(log)
    check('The account: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Profile: no devices, activity or tools: the account, settings, and leaving', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-card]' })
    const cards = await page.evaluate(() => [...document.querySelectorAll('[data-qa=profile-screen] [data-qa$=-card]')].map((card) => card.dataset.qa))
    check(
      'Profile has no Devices, Activity or tools (moving a plan is in Plans, turning every post off in Posts, no cache to clear): one card, the account and settings',
      cards.join() === 'profile-card,account-card,settings-card' &&
        (await count(page, '[data-qa=devices], [data-qa=activity], [data-qa=device], [data-qa=tools-card], [data-qa=transfer-open], [data-qa=clear-cache], [data-qa=deactivate-all], [data-qa=delete-data-open]')) === 0,
      cards.join(', '),
    )
    const bad = unexpected(log)
    check('Profile: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Profile is one design: every row the same three columns, in one card, drawn to measure', async () => {
    for (const width of [390, 1280, 320]) {
      const { context, page, log } = await openPage({ width, route: '/profile', session: true, waitFor: '[data-qa=profile-card]' })
      const drawn = await page.evaluate(() => {
        const token = (name) => {
          const probe = document.createElement('i')
          probe.style.color = `var(${name})`
          document.body.append(probe)
          const value = getComputedStyle(probe).color
          probe.remove()
          return value
        }
        const rtl = document.documentElement.dir === 'rtl'
        const card = document.querySelector('[data-qa=profile-card]')
        const c = card.getBoundingClientRect()
        // Where a box starts and ends along the line (the right is the start in Kurdish).
        const start = (b) => (rtl ? b.right : b.left)
        const end = (b) => (rtl ? b.left : b.right)
        const account = card.querySelector('[data-qa=account-card] > div')
        const a = account.getBoundingClientRect()
        const picture = account.querySelector('[data-round]').getBoundingClientRect()
        const name = account.querySelector('.text-body')
        const tag = account.querySelector('[data-qa=meta-status]').getBoundingClientRect()
        const rows = [...card.querySelectorAll('button[data-qa], a[data-qa]')].filter((el) => el.querySelector('[data-qa=row-mark]')).map((row) => {
          const r = row.getBoundingClientRect()
          const cs = getComputedStyle(row)
          const tile = row.querySelector('[data-qa=row-mark]')
          const m = tile.getBoundingClientRect()
          const ms = getComputedStyle(tile)
          const lead = tile.parentElement.getBoundingClientRect()
          const words = row.querySelector('[data-qa=row-mark]').parentElement.nextElementSibling
          const title = words.firstElementChild
          const ts = getComputedStyle(title)
          const last = [...row.children].at(-1).getBoundingClientRect()
          const value = row.querySelector('[data-qa=row-value]')
          return {
            qa: row.dataset.qa,
            height: Math.round(r.height),
            across: Math.abs(r.left - c.left - 1) <= 0.5 && Math.abs(c.right - 1 - r.right) <= 0.5,
            pad: [cs.paddingInlineStart, cs.paddingInlineEnd, cs.paddingTop, cs.paddingBottom, cs.columnGap].join(' '),
            lead: [Math.round(lead.width), Math.round(m.width), Math.round(m.height), ms.borderRadius, Math.round(tile.querySelector('svg, img').getBoundingClientRect().width)].join(' '),
            centre: Math.round((m.left + m.right) / 2),
            words: Math.round(start(words.getBoundingClientRect())),
            ends: Math.round(end(last)),
            middle: Math.abs((m.top + m.bottom) / 2 - (r.top + r.bottom) / 2) <= 0.5,
            tone: ms.backgroundColor === token('--c-danger-tint') ? 'danger' : ms.backgroundColor === token('--c-tint') ? 'plain' : ms.backgroundColor,
            nameColor: ts.color === token('--c-danger') ? 'danger' : ts.color === token('--c-fg') ? 'fg' : ts.color,
            type: `${ts.fontSize} ${ts.lineHeight}`,
            arrow: Boolean(row.querySelector('svg[data-icon=chevron-right]')),
            value: value ? [value.innerText.trim(), getComputedStyle(value).fontSize, getComputedStyle(value).color === token('--c-fg-2')].join(' ') : null,
          }
        })
        return {
          sections: [...card.querySelectorAll(':scope > section')].map((sec) => sec.dataset.qa).join(),
          headings: card.querySelectorAll('h2, h3, legend, fieldset').length,
          account: {
            height: Math.round(a.height),
            picture: `${Math.round(picture.width)}`,
            centre: Math.round((picture.left + picture.right) / 2),
            words: Math.round(start(name.parentElement.getBoundingClientRect())),
            ends: Math.round(end(tag)),
            type: [getComputedStyle(name).fontSize, getComputedStyle(name).lineHeight, getComputedStyle(name.nextElementSibling).fontSize, getComputedStyle(name.nextElementSibling).lineHeight].join(' '),
          },
          rows,
        }
      })
      const side = width < 640 ? '16px' : '20px'
      const rows = drawn.rows
      check(
        `${width}: one card in four parts (the account, connecting, settings, leaving) under hairlines, no headings and no other controls in it`,
        drawn.sections === 'account-card,connect-section,settings-card,logout-section' && drawn.headings === 0,
        `${drawn.sections} · ${drawn.headings} headings`,
      )
      check(
        `${width}: the account at the top, 72px: its 48px picture, its name 16/24 and its line 12/18, its state at the end`,
        drawn.account.height === 72 && drawn.account.picture === '48' && drawn.account.type === '16px 24px 12px 18px',
        JSON.stringify(drawn.account),
      )
      check(
        `${width}: every other row one shape, 64px: across the card (sides ${side}, 12px above and under, 12px between the columns), a 48px leading column with its 40px mark (8px corners, a 20px glyph) in the middle, the name 14/22`,
        rows.length === 7 && rows.every((r) => r.height === 64 && r.across && r.pad === `${side} ${side} 12px 12px 12px` && r.lead === '48 40 40 8px 20' && r.middle && r.type === '14px 22px'),
        JSON.stringify(rows.map((r) => ({ qa: r.qa, height: r.height, pad: r.pad, lead: r.lead, type: r.type }))),
      )
      check(
        `${width}: three straight lines down the card: every mark centred under the picture, every name starting where the account's name starts, every row ending where the account's state ends`,
        rows.every((r) => Math.abs(r.centre - drawn.account.centre) <= 1 && Math.abs(r.words - drawn.account.words) <= 1 && Math.abs(r.ends - drawn.account.ends) <= 1),
        JSON.stringify({ account: drawn.account, rows: rows.map((r) => [r.qa, r.centre, r.words, r.ends]) }),
      )
      check(
        `${width}: blue marks and dark names everywhere but deleting the account (the one red row); arrows where a row opens something; the language and the appearance show their value (14px, grey) before the arrow`,
        rows.map((r) => `${r.qa}:${r.tone}/${r.nameColor}/${r.arrow ? 'arrow' : '-'}`).join() ===
          'reconnect:plain/fg/arrow,profile-add-page:plain/fg/arrow,profile-connect-instagram:plain/fg/arrow,language-open:plain/fg/arrow,theme-open:plain/fg/arrow,logout:plain/fg/-,delete-account:danger/danger/-' &&
          rows.find((r) => r.qa === 'language-open')?.value === 'کوردی 14px true' &&
          rows.find((r) => r.qa === 'theme-open')?.value === 'ڕووناک 14px true',
        rows.map((r) => `${r.qa}:${r.tone}/${r.nameColor}/${r.arrow}/${r.value}`).join(),
      )
      if (width === 390) await shot(page, 'profile-phone', false)
      const bad = unexpected(log)
      check(`${width}: Profile: no console errors or failed requests`, bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    }
  })

  await step('The language and the appearance: a tap on their row opens the three choices; a choice applies at once and closes them', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-card]' })
    const chooser = () =>
      page.evaluate(() => {
        const d = document.querySelector('[role=dialog][data-qa=setting]')
        const options = [...d.querySelectorAll('[data-qa=setting-option]')]
        return {
          title: d.querySelector('h2')?.innerText.trim(),
          options: options.map((o) => `${o.dataset.value}:${o.getAttribute('aria-checked')}:${o.innerText.trim()}`).join(','),
          ticked: options.filter((o) => o.querySelector('[data-qa=selected]')).map((o) => o.dataset.value).join(),
          focus: document.activeElement?.dataset?.value ?? null,
          group: d.querySelector('[role=radiogroup]')?.getAttribute('aria-labelledby') === d.querySelector('h2')?.id,
        }
      })
    await page.click('[data-qa=language-open]')
    await waitOpen(page, 'setting')
    const first = await chooser()
    check(
      'Phone: a sheet named «زمان» with the three languages in their own words, the one in use ticked and in focus',
      first.title === 'زمان' && first.options === 'ckb:true:کوردی,ar:false:العربية,en:false:English' && first.ticked === 'ckb' && first.focus === 'ckb' && first.group,
      JSON.stringify(first),
    )
    await page.click(`${dialog('setting')} [data-qa=setting-option][data-value=en]`)
    await waitClosed(page, 'setting')
    const english = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, value: document.querySelector('[data-qa=language-open] [data-qa=row-value]')?.innerText.trim(), url: location.pathname }))
    check('English chosen: the whole app turns to English at once (left to right), the sheet closes, the row says “English”', english.lang === 'en' && english.dir === 'ltr' && english.value === 'English' && english.url === '/profile', JSON.stringify(english))
    await page.click('[data-qa=language-open]')
    await waitOpen(page, 'setting')
    await page.click(`${dialog('setting')} [data-qa=setting-option][data-value=ckb]`)
    await waitClosed(page, 'setting')
    await page.click('[data-qa=theme-open]')
    await waitOpen(page, 'setting')
    const looks = await chooser()
    check('The appearance: «ڕووکار», light (in use), dark and the system’s', looks.title === 'ڕووکار' && looks.options === 'light:true:ڕووناک,dark:false:تاریک,system:false:سیستەم' && looks.ticked === 'light', JSON.stringify(looks))
    await page.click(`${dialog('setting')} [data-qa=setting-option][data-value=dark]`)
    await waitClosed(page, 'setting')
    const dark = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), value: document.querySelector('[data-qa=theme-open] [data-qa=row-value]')?.innerText.trim(), saved: JSON.parse(localStorage.getItem('welambot.settings') ?? 'null')?.theme }))
    check('Dark chosen: the app turns dark at once, is kept for next time, and the row says «تاریک»', dark.dark && dark.value === 'تاریک' && dark.saved === 'dark', JSON.stringify(dark))
    // The same choice again only closes it.
    await page.click('[data-qa=theme-open]')
    await waitOpen(page, 'setting')
    await page.click(`${dialog('setting')} [data-qa=setting-option][data-value=dark]`)
    await waitClosed(page, 'setting')
    check('Choosing what is already chosen just closes it', (await page.evaluate(() => document.documentElement.classList.contains('dark'))) === true)
    const bad = unexpected(log)
    check('Choosing a setting: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()

    // A computer: a small panel under its row, at the row's end where the value is.
    const desk = await openPage({ width: 1280, route: '/profile', session: true, waitFor: '[data-qa=profile-card]' })
    await desk.page.click('[data-qa=language-open]')
    await waitOpen(desk.page, 'setting')
    await desk.page.waitForTimeout(200)
    const place = await desk.page.evaluate(() => {
      const d = document.querySelector('[role=dialog][data-qa=setting]').getBoundingClientRect()
      const row = document.querySelector('[data-qa=language-row]').getBoundingClientRect()
      return { width: Math.round(d.width), under: Math.round(d.top - row.bottom), end: Math.round(d.left - row.left), close: document.querySelectorAll('[role=dialog][data-qa=setting] [data-qa=panel-close]').length }
    })
    check('Computer: a 280px panel 6px under the row, its end on the row’s end (in Kurdish, the left), no close button (a tap outside or Escape)', place.width === 280 && place.under === 6 && place.end === 0 && place.close === 0, JSON.stringify(place))
    await desk.page.keyboard.press('Escape')
    await waitClosed(desk.page, 'setting')
    await desk.context.close()
  })

  const LEAVE_TEXT = 'بە سڕینەوەی هەژمارەکەت، هەموو داتا و پەیجەکانت بە هەمیشەیی دەسڕدرێنەوە و ناتوانرێت بگەڕێندرێنەوە.'
  /** Profile, then its «Delete account» row: its own screen, open and settled. */
  const openLeave = async (options = {}) => {
    const opened = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-card]', ...options })
    await opened.page.click('[data-qa=delete-account]')
    await waitOpen(opened.page, 'leave')
    await opened.page.waitForTimeout(320)
    return opened
  }
  /** That screen's box (at its top, under the sentence) and its button (at its foot). */
  const leaveFoot = (page) =>
    page.evaluate(() => {
      const d = document.querySelector('[role=dialog][data-qa=leave]')
      const button = d.querySelector('[data-qa=leave-confirm]')
      const box = d.querySelector('[data-qa=leave-check]')
      const words = d.querySelector('[data-qa=leave-text]').getBoundingClientRect()
      const b = button.getBoundingClientRect()
      const x = box.getBoundingClientRect()
      return {
        disabled: button.disabled,
        words: button.innerText.trim(),
        fill: getComputedStyle(button).backgroundColor,
        bottom: Math.round(innerHeight - b.bottom),
        width: Math.round(b.width),
        ticked: box.dataset.checked,
        input: box.querySelector('input').checked,
        check: box.innerText.trim(),
        // The box 20px under the sentence, the button alone at the foot.
        under: Math.round(x.top - words.bottom),
        alone: button.parentElement.children.length === 1 && button.parentElement.dataset.qa === 'leave-foot',
      }
    })

  await step('Deleting the account: a screen of its own, the way back at its top (no Cancel, no ✕); short: the sentence and its box, nothing more', async () => {
    const { context, page, log } = await openLeave()
    const first = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog][data-qa=leave]')
      const r = d.getBoundingClientRect()
      const back = d.querySelector('[data-qa=back]')
      const b = back.getBoundingClientRect()
      const mark = d.querySelector('[data-qa=leave-mark]')
      const m = mark.getBoundingClientRect()
      return {
        screen: [r.left, r.top, r.width, r.height].map(Math.round).join(' '),
        title: d.querySelector('h2')?.innerText.trim(),
        // At the start (the right, in Kurdish), 6px from the edge (its arrow 16px), pointing back (to the right).
        back: [Math.round(innerWidth - b.right), back.getAttribute('aria-label'), back.querySelector('svg')?.dataset.icon, getComputedStyle(back.querySelector('svg')).rotate === '180deg'].join(' '),
        others: d.querySelectorAll('[data-qa=panel-close], [data-qa=confirm-no]').length + [...d.querySelectorAll('button')].filter((x) => /پاشگەزبوونەوە/.test(x.innerText)).length,
        text: d.querySelector('[data-qa=leave-text]')?.innerText.trim(),
        mark: [Math.round(m.width), Math.round(m.height), getComputedStyle(mark).borderRadius, mark.querySelector('svg')?.dataset.icon].join(' '),
        // Nothing but the bin, the sentence and its box in the screen's body: no list, no link, no other words.
        body: [...d.querySelector('[data-qa=leave-body]').querySelectorAll('p, li, a, button, ul')].length,
        words: d.querySelector('[data-qa=leave-body]').innerText.replace(/\s+/g, ' ').trim(),
      }
    })
    check('The whole screen on a phone, titled «سڕینەوەی هەژمار»', first.screen === '0 0 390 844' && first.title === 'سڕینەوەی هەژمار', JSON.stringify(first))
    check('Its one way back: the arrow at its top, at the start, pointing back; no ✕ and no Cancel', first.back === '6 گەڕانەوە arrow-left true' && first.others === 0, `${first.back}; ${first.others}`)
    check('The one sentence chosen, under the soft red bin (48px)', first.text === LEAVE_TEXT && first.mark === '48 48 8px trash-2', `${first.text} | ${first.mark}`)
    check(
      'Short and clean: in its body only the sentence and the box under it, no list of what goes and no explanations',
      first.body === 1 && first.words === `${LEAVE_TEXT} بەڵێ، دەمەوێت هەژمارەکەم بسڕمەوە.`,
      JSON.stringify({ body: first.body, words: first.words }),
    )
    const bad = unexpected(log)
    check('The delete-account screen: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Deleting the account: the red button at its foot works only once its box is ticked; the arrow, Escape and the phone’s Back leave it', async () => {
    const { context, page } = await openLeave()
    const off = await leaveFoot(page)
    check(
      'The box («بەڵێ، دەمەوێت هەژمارەکەم بسڕمەوە.») at the top, 20px under the sentence, unticked; the button alone at the foot, across the screen 16px from its edges, grey: it cannot be used yet',
      off.disabled && off.ticked === 'false' && !off.input && off.check === 'بەڵێ، دەمەوێت هەژمارەکەم بسڕمەوە.' && off.under === 20 && off.words === 'سڕینەوەی هەژمار' && off.bottom === 16 && off.width === 358 && off.alone,
      JSON.stringify(off),
    )
    await page.click('[data-qa=leave-confirm]', { force: true })
    await page.waitForTimeout(300)
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('welambot.demo.v5') ?? 'null')?.session ?? null)
    check('Pressed before the tick: nothing happens', (await count(page, `${dialog('leave')}[data-state=open]`)) === 1 && new URL(page.url()).pathname === '/profile' && kept !== null)
    await page.click('[data-qa=leave-check]')
    // Its colour eases in (150 ms).
    await page.waitForTimeout(250)
    const on = await leaveFoot(page)
    check('Ticked: the button turns red and works', !on.disabled && on.ticked === 'true' && on.input && on.fill !== off.fill, JSON.stringify(on))
    await page.click('[data-qa=leave-check]')
    check('Unticked again: grey again', (await leaveFoot(page)).disabled)
    await page.click('[data-qa=leave-check]')
    await page.click(`${dialog('leave')} [data-qa=back]`)
    await waitClosed(page, 'leave')
    check('The arrow at its top leaves it: Profile, as it was', new URL(page.url()).pathname === '/profile' && (await count(page, '[data-qa=account-card]')) === 1)
    await page.click('[data-qa=delete-account]')
    await waitOpen(page, 'leave')
    const again = await leaveFoot(page)
    check('Opened again: unticked, the button grey', again.disabled && again.ticked === 'false', JSON.stringify(again))
    await page.keyboard.press('Escape')
    await waitClosed(page, 'leave')
    await page.click('[data-qa=delete-account]')
    await waitOpen(page, 'leave')
    await page.evaluate(() => history.back())
    await waitClosed(page, 'leave')
    check('Escape and the phone’s Back leave it too', new URL(page.url()).pathname === '/profile' && (await count(page, '[data-qa=account-card]')) === 1)
    await context.close()
  })

  await step('Deleting the account: one design on phones and computers, light and dark, in the three languages', async () => {
    const fails = []
    const words = {}
    for (const [width, lang, theme] of [[320, 'ckb', 'light'], [390, 'ckb', 'dark'], [390, 'ar', 'light'], [390, 'en', 'dark'], [1440, 'ckb', 'light'], [1440, 'en', 'dark']]) {
      const { context, page } = await openLeave({ width, lang, theme, colorScheme: theme })
      await page.click('[data-qa=leave-check]')
      await page.waitForTimeout(200)
      const label = `${width}px ${lang} ${theme}`
      const a = await page.evaluate(auditInPage, { minTarget: width < 1024 ? 40 : 32, palette: [...PALETTE[theme], ...PALETTE.shared], iconColors: ICON_COLORS[theme], contentIcons: CONTENT_ICONS })
      const offScale = Object.keys(a.typeScale).filter((k) => !TYPE_SCALE.has(k))
      const problems = [
        a.overflowX > 0 && `${a.overflowX}px too wide`,
        a.small.length && `small ${a.small.slice(0, 2).map((t) => `${t.el} ${t.w}×${t.h}`).join('; ')}`,
        a.unnamed.length && `unnamed ${a.unnamed[0].el}`,
        a.truncated.length && FONTS_PRESENT && `clipped ${a.truncated[0]}`,
        a.contrastFails.length && `contrast ${a.contrastFails[0].el} ${a.contrastFails[0].ratio}`,
        offScale.length && `type ${offScale.join(', ')}`,
        a.rounded.length && `radius ${a.rounded[0]}`,
        a.offPalette.length && `colour ${a.offPalette[0]}`,
        (a.icons.misplaced.length || a.icons.offColor.length || a.icons.offStroke) && `icons ${[...a.icons.misplaced, ...a.icons.offColor].join('; ')} ${a.icons.offStroke}`,
      ].filter(Boolean)
      for (const problem of problems) fails.push(`${label}: ${problem}`)
      const shape = await page.evaluate(() => {
        const d = document.querySelector('[role=dialog][data-qa=leave]').getBoundingClientRect()
        const box = document.querySelector('[data-qa=leave-check]').getBoundingClientRect()
        const button = document.querySelector('[data-qa=leave-confirm]').getBoundingClientRect()
        return {
          width: Math.round(d.width),
          // On a computer: the button at the foot's end, 24px in (the sheet's own margin).
          end: Math.round(document.documentElement.dir === 'rtl' ? button.left - d.left : d.right - button.right),
          top: box.top < button.top,
          title: document.getElementById('leave-title')?.innerText.trim(),
          check: document.querySelector('[data-qa=leave-check]').innerText.trim(),
          button: document.querySelector('[data-qa=leave-confirm]').innerText.trim(),
        }
      })
      words[lang] = [shape.title, shape.check, shape.button].join(' / ')
      if (width >= 1024 && !(shape.width === 600 && shape.end === 24 && shape.top)) fails.push(`${label}: the sheet ${shape.width}px, the button ${shape.end}px from its end, the box above it ${shape.top}`)
      if (width === 320 && shape.width !== 320) fails.push(`${label}: ${shape.width}px wide`)
      await shot(page, `leave-${width}-${lang}-${theme}`, false)
      await context.close()
    }
    check('Its design: the rules of every screen (sizes, corners, colours, icons, contrast, nothing clipped); on a computer the tall sheet, 600px, the button at its foot’s end', fails.length === 0, fails.slice(0, 3).join(' | '))
    check(
      'In each language: its title, its box and its button',
      words.ckb === 'سڕینەوەی هەژمار / بەڵێ، دەمەوێت هەژمارەکەم بسڕمەوە. / سڕینەوەی هەژمار' && words.ar === 'حذف الحساب / نعم، أريد حذف حسابي. / حذف الحساب' && words.en === 'Delete account / Yes, I want to delete my account. / Delete account',
      JSON.stringify(words),
    )
  })

  await step('Deleting the account: ticked and pressed, everything goes and the app starts over', async () => {
    const { context, page, log } = await openLeave()
    await page.click('[data-qa=leave-check]')
    await page.click('[data-qa=leave-confirm]')
    await page.waitForURL((url) => url.pathname === '/', { timeout: 5000 })
    await page.waitForTimeout(400)
    const after = await page.evaluate(() => ({
      toasts: [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText.trim()),
      saved: JSON.parse(localStorage.getItem('welambot.demo.v5') ?? 'null'),
      locked: document.getElementById('root')?.hasAttribute('inert') ?? false,
    }))
    check(
      'Deleted: the landing page, signed out, a message says so; the demo starts over (its own pages and templates, as new)',
      after.toasts.some((t) => t.includes('هەژمارەکەت سڕایەوە')) && after.saved?.session === null && after.saved?.pages?.length === 4 && !after.locked,
      JSON.stringify({ toasts: after.toasts, session: after.saved?.session ?? null, locked: after.locked }),
    )
    await page.goto(`${ctx.BASE}/profile`)
    await page.waitForURL((url) => url.pathname !== '/profile', { timeout: 5000 }).catch(() => undefined)
    check('…and Profile is not open to anyone now', new URL(page.url()).pathname !== '/profile', page.url())
    const bad = unexpected(log)
    check('Deleting the account: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Plan transfer (from Plans: one button at the running paid plan’s foot)', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, waitFor: '[data-qa=transfer-open]' })
    const button = await page.evaluate(() => {
      const b = document.querySelector('[data-qa=transfer-open]')
      const r = b.getBoundingClientRect()
      const c = document.querySelector('[data-qa=plan-card]').getBoundingClientRect()
      return {
        inside: Boolean(b.closest('[data-qa=plan-card]')),
        // Across a phone, as wide as the card; 12px under it.
        across: Math.abs(r.width - c.width) <= 1,
        under: Math.round(r.top - c.bottom),
        icon: b.querySelector('svg')?.dataset.icon,
        text: b.innerText.trim(),
      }
    })
    check('Its own quiet button 12px under the plan card (not inside it): across a phone, with its arrows', !button.inside && button.across && button.under === 12 && button.icon === 'arrow-left-right' && button.text === 'گواستنەوەی پلان', JSON.stringify(button))
    await page.click('[data-qa=transfer-open]')
    await waitOpen(page, 'transfer')
    const targets = await page.evaluate(() => [...document.querySelectorAll('[data-qa=transfer-target]')].map((b) => ({ id: b.dataset.page, disabled: b.disabled, checked: b.getAttribute('aria-checked') })))
    // p2, p3, and the Instagram account p4, which has a paid plan of its own (it cannot take another).
    check('Only other pages of this account; one is preselected', targets.length === 3 && targets.some((t) => t.checked === 'true') && targets.find((t) => t.id === 'p4')?.disabled === true, JSON.stringify(targets))
    await page.click('[data-qa=transfer-target][data-page=p3]')
    const summary = await text(page, dialog('transfer'))
    check('The summary says how many days move and warns that this page’s posts stop', summary.includes('23') && summary.includes('جوانکاری لانا') && summary.includes('دوکانی ئاراس'), summary.replace(/\s+/g, ' ').slice(0, 90))
    await page.click('[data-qa=transfer-confirm]')
    await waitClosed(page, 'transfer')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    check('Moved: a message confirms it and this page has nothing left to move (no button)', toast.includes('لانا') && (await count(page, '[data-qa=transfer-open]')) === 0, toast)
    await go(page, '/posts', '[data-qa=posts-screen]')
    await page.click('[data-qa=media-filter] [data-value=active]')
    check('…and this page’s posts are off', (await count(page, '[data-qa=post-card]')) === 0)
    await page.click('[data-qa=menu-button]')
    await page.click(`${dialog('menu')} [data-qa=page-switcher]`)
    await page.click('[data-qa=page-option][data-page=p3]')
    await go(page, '/home', '[data-qa=home]')
    const status = await page.evaluate(() => document.querySelector('[data-qa=plan-card]').innerText)
    check('The other page now has the plan with the same end date', status.includes('یەک مانگ') && status.includes('چالاک'), status.replace(/\s+/g, ' ').slice(0, 80))
    await context.close()
  })

  await step('Free plan cannot be moved', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p2', waitFor: '[data-qa=plan-card]' })
    check('Free plan: Plans has no button to move it', (await count(page, '[data-qa=transfer-open]')) === 0)
    await context.close()
  })

  await step('Turn off every post (Posts: a quiet link beside the count of what is on)', async () => {
    const { context, page } = await openPage({ width: 390, route: '/posts', session: true, waitFor: '[data-qa=deactivate-all]' })
    const link = await page.evaluate(() => {
      const b = document.querySelector('[data-qa=deactivate-all]')
      const title = document.getElementById('screen-title')
      const line = title.nextElementSibling
      const s = getComputedStyle(b)
      return {
        card: Boolean(b.closest('.shadow-card')),
        inLine: Boolean(line?.contains(b)),
        line: Math.round(line.getBoundingClientRect().height),
        lineText: line.innerText.replace(/\s+/g, ' ').trim(),
        icon: b.querySelector('svg') !== null,
        text: b.innerText.trim(),
        tap: Math.round(b.getBoundingClientRect().height),
        type: `${s.fontSize}/${s.lineHeight}`,
        frame: s.borderTopWidth,
        controls: title.closest('.mb-4').querySelectorAll('button, a').length,
      }
    })
    check(
      'No button in the header any more: a quiet blue link on the line that counts what is on (no icon, no frame, 14/22); the line stays 22px, the link 40px to tap; nothing else in the header',
      !link.card && link.inLine && link.line === 22 && link.lineText === 'پۆستی چالاک: 8 · بێ سنوور · ناچالاککردنی هەموو' && !link.icon && link.text === 'ناچالاککردنی هەموو' && link.tap === 40 && link.type === '14px/22px' && link.frame === '0px' && link.controls === 1,
      JSON.stringify(link),
    )
    check('Reels has no such link (it turns the reels off too, from Posts)', await (async () => {
      await go(page, '/reels', '[data-qa=reels-screen]')
      const none = (await count(page, '[data-qa=deactivate-all]')) === 0
      await go(page, '/posts', '[data-qa=deactivate-all]')
      return none
    })())
    const ms = await tapTime(page, () => page.click('[data-qa=deactivate-all]'), { selector: '[data-qa=toast-action]' })
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    await page.waitForTimeout(100)
    const gone = (await count(page, '[data-qa=deactivate-all]')) === 0
    // 7 live posts and reels, plus a scheduled post that is set to start.
    check('One click turns off all 8 posts and reels, with Undo in the message; with nothing on, the link goes', toast.includes('8') && gone && (await count(page, '[role=dialog]')) === 0, `${toast.replace(/\s+/g, ' ')} · ${ms} ms`)
    await page.click('[data-qa=toast-action]')
    await page.locator('[data-qa=deactivate-all]').waitFor()
    const back = await page.locator('[data-qa=toast]').last().innerText()
    check('Undo turns the same 8 back on, and the link is back', back.includes('8'), back)
    await page.click('[data-qa=deactivate-all]')
    await page.waitForTimeout(200)
    await go(page, '/home', '[data-qa=home]')
    check('Home shows them all off', (await count(page, '[data-qa=post-card][data-active=true]')) === 0)
    await context.close()
  })
}

// ---------------------------------------------------------------- notifications
async function notificationFlows() {
  group('Notifications')
  for (const width of [390, 1440]) {
    await step(`Notifications ${width}px`, async () => {
      const { context, page } = await openPage({ width, route: '/home', session: true })
      const label = await page.getAttribute('[data-qa=bell]', 'aria-label')
      check(`${width}px: the bell shows 3 unread (badge and spoken label)`, (await text(page, '[data-qa=bell] [data-qa=badge]')) === '3' && label.includes('3'), label)
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      const notices = await page.$$eval(`${dialog('notifications')} [data-qa=notification]`, (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ')))
      check(`${width}px: the demo’s four notices, none about an order`, notices.length === 4 && notices.every((notice) => !notice.includes('داواکاری')), notices.join(' | ').slice(0, 200))
      if (width >= 1024) {
        const pos = await page.evaluate(() => {
          const b = document.querySelector('[data-qa=bell]').getBoundingClientRect()
          const p = document.querySelector('[data-qa=notifications]').getBoundingClientRect()
          return { gap: Math.round(p.top - b.bottom), left: Math.round(p.left - b.left) }
        })
        check('Desktop: opens under the bell, lined up with it', near(pos.gap, 6, 2) && near(pos.left, 0, 2), JSON.stringify(pos))
      }
      await page.click('[data-qa=mark-all-read]')
      check(`${width}px: “mark all read” clears the badge`, (await count(page, '[data-qa=bell] [data-qa=badge]')) === 0 && (await count(page, '[data-qa=mark-all-read]')) === 0)
      await page.click('[data-qa=notification] >> nth=0')
      await page.waitForURL('**/plans')
      await waitClosed(page, 'notifications')
      // Plans is a download of its own: its card appears once that has arrived.
      await page.locator('[data-qa=plan-card]').waitFor()
      const s = await overlayState(page)
      const name = (await page.getAttribute('[data-qa=plan-card]', 'aria-label')) ?? ''
      check(`${width}px: a plan notice opens that page’s plans (its card named after the page) and closes the panel`, clean(s) && name.includes('ڕووناک'), name)
      await context.close()
    })
  }

  await step('The plan’s news as notifications on this device: a switch at the top of the bell panel', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    const row = () =>
      page.evaluate(() => {
        const box = document.querySelector('[data-qa=notifications] [data-qa=push-row]')
        const list = document.querySelector('[data-qa=notifications] [data-qa=notification]')
        return {
          state: box?.dataset.state,
          text: box?.innerText.replace(/\s+/g, ' ') ?? '',
          checked: box?.querySelector('[data-qa=push-switch]')?.getAttribute('aria-checked'),
          label: box?.querySelector('[data-qa=push-switch]')?.getAttribute('aria-label') ?? '',
          // Above the list: the row comes first.
          first: Boolean(box && list && box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
        }
      })
    const off = await row()
    check(
      'Off at first: what it sends (active, 5 days left, ended), a switch named for it, above the notices',
      off.state === 'off' && off.checked === 'false' && off.text.includes('5 ڕۆژ') && off.label === 'ئاگادارکردنەوە لەسەر ئەم ئامێرە' && off.first,
      off.text,
    )
    await page.click('[data-qa=push-switch]')
    const toastOn = await toastText(page)
    const on = await row()
    check('One tap turns them on, and says so', on.state === 'on' && on.checked === 'true' && toastOn.includes('چالاک کرا'), toastOn)
    await page.reload()
    await page.locator('[data-qa=home]').waitFor()
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    check('…kept on this device', (await row()).checked === 'true')
    await page.click('[data-qa=push-switch]')
    const toastOff = await toastText(page)
    check('One tap turns them off again', (await row()).checked === 'false' && toastOff.includes('ناچالاک'), toastOff)
    const bad = unexpected(log)
    check('Notification switch: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })
}

// ---------------------------------------------------------------- menu and sidebar
async function menuAndSidebar() {
  group('Menu (phones) and sidebar (desktop)')
  for (const lang of ['ckb', 'en']) {
    await step(`Menu ${lang}`, async () => {
      const { context, page } = await openPage({ width: 390, lang, route: '/home', session: true })
      await page.click('[data-qa=menu-button]')
      await waitOpen(page, 'menu')
      // The menu slides in over 320 ms (components/Overlay.tsx): measured once it is in place.
      await page.waitForTimeout(400)
      const info = await page.evaluate(() => {
        const panel = document.querySelector('[data-qa=menu]')
        const r = panel.getBoundingClientRect()
        return {
          left: Math.round(r.left),
          right: Math.round(innerWidth - r.right),
          logo: Boolean(panel.querySelector('svg.text-logo')),
          items: [...panel.querySelectorAll('[data-qa=nav-item]')].map((a) => a.getAttribute('href')),
          current: panel.querySelector('[aria-current=page]')?.getAttribute('href'),
          expanded: document.querySelector('[data-qa=menu-button]').getAttribute('aria-expanded'),
          account: panel.querySelector('[data-qa=account]')?.innerText ?? '',
        }
      })
      const fromStart = lang === 'en' ? info.left === 0 : info.right === 0
      check(`${lang}: the menu slides in from the start edge with the logo, page, sections and account`, fromStart && info.logo && info.items.length === 7 && info.current === '/home' && info.account.includes('ئاراس'), JSON.stringify(info).slice(0, 140))
      const look = await page.evaluate(() => {
        const panel = getComputedStyle(document.querySelector('[data-qa=menu]'))
        const scrim = getComputedStyle(document.querySelector('[data-qa=backdrop]'))
        return { corners: [panel.borderTopLeftRadius, panel.borderTopRightRadius, panel.borderBottomLeftRadius, panel.borderBottomRightRadius], scrim: scrim.backgroundColor, opacity: scrim.opacity }
      })
      check(`${lang}: the menu is one square sheet over a dark scrim (the page behind clearly dimmed)`, look.corners.every((c) => c === '0px') && look.scrim === 'rgba(8, 12, 20, 0.6)' && look.opacity === '1', JSON.stringify(look))
      check(`${lang}: the menu button reports it is open`, info.expanded === 'true')
      let inside = true
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab')
        inside &&= await page.evaluate(() => Boolean(document.activeElement?.closest('[role=dialog]')))
      }
      check(`${lang}: keyboard focus stays inside the open menu`, inside)
      const t0 = Date.now()
      await page.click(`${dialog('menu')} [data-qa=nav-item][href="/templates"]`)
      await page.locator('[data-qa=templates-screen]').waitFor()
      await waitClosed(page, 'menu')
      const s = await overlayState(page)
      check(`${lang}: choosing a section closes the menu, opens it, and focuses its title`, clean(s) && s.focus === 'screen-title', `${Date.now() - t0} ms, focus ${s.focus}`)
      await page.goBack()
      await page.locator('[data-qa=home]').waitFor()
      check(`${lang}: back returns home with no panel open`, clean(await overlayState(page)))
      await context.close()
    })
  }

  await step('Phones: the menu button is the menu alone (no count on it), and the menu has no Orders', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    const button = await page.evaluate(() => ({ badge: document.querySelectorAll('[data-qa=menu-button] [data-qa=badge]').length, label: document.querySelector('[data-qa=menu-button]').getAttribute('aria-label') }))
    check('No count on the menu button, and its usual name', button.badge === 0 && button.label === 'کردنەوەی مینیو', JSON.stringify(button))
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    const items = await page.$$eval(`${dialog('menu')} [data-qa=nav-item]`, (els) => els.map((el) => el.getAttribute('href')))
    check('The menu’s seven sections, without Orders, and no count beside any', items.join() === '/home,/posts,/reels,/templates,/stats,/plans,/profile' && (await count(page, `${dialog('menu')} [data-qa=nav-count]`)) === 0, items.join())
    await context.close()
  })

  for (const [where, width] of [
    ['sidebar', 1280],
    ['menu', 390],
  ]) {
    await step(`A short screen: the ${where}’s middle scrolls, the logo and the account stay`, async () => {
      // 500px tall: shorter than the menu's sections and support together, on a computer as on a phone.
      const { context, page } = await openPage({ width, height: 500, route: '/home', session: true })
      const open = async () => {
        if (where !== 'menu') return
        await page.click('[data-qa=menu-button]')
        await waitOpen(page, 'menu')
        await page.waitForTimeout(350)
      }
      await open()
      const root = where === 'menu' ? dialog('menu') : '[data-qa=sidebar]'
      const measure = () =>
        page.evaluate((root) => {
          const panel = document.querySelector(root)
          const area = panel.querySelector('[data-qa=sidebar-scroll]')
          const box = area.getBoundingClientRect()
          const logo = panel.querySelector('svg.text-logo').getBoundingClientRect()
          const account = panel.querySelector('[data-qa=account]').getBoundingClientRect()
          const support = panel.querySelector('[data-qa=support]').getBoundingClientRect()
          const shown = (r) => r.top >= 0 && r.bottom <= innerHeight + 0.5
          return {
            scrolls: area.scrollHeight > area.clientHeight + 1,
            panelStill: panel.scrollHeight <= panel.clientHeight + 1,
            logo: shown(logo),
            account: shown(account),
            support: support.top >= box.top && support.bottom <= box.bottom + 0.5,
            lineTop: getComputedStyle(area.previousElementSibling).borderBottomColor,
            lineBottom: getComputedStyle(area.nextElementSibling).borderTopColor,
            bar: getComputedStyle(area).scrollbarWidth,
            barColour: getComputedStyle(area).scrollbarColor,
          }
        }, root)
      const clear = 'rgba(0, 0, 0, 0)'
      const before = await measure()
      // On a computer a thin bar in the line colour; on a touch screen the phone's own, shown only while the list
      // moves (a colour of its own made Android keep a bar on screen).
      const barRight = where === 'menu' ? before.bar === 'auto' && before.barColour === 'auto' : before.bar === 'thin' && before.barColour !== 'auto'
      check(
        `${where}: the middle scrolls (${where === 'menu' ? 'the phone’s own bar' : 'a thin bar'}), the logo and the account stay in view, the account above its hairline`,
        before.scrolls && before.panelStill && before.logo && before.account && !before.support && before.lineTop === clear && before.lineBottom !== clear && barRight,
        JSON.stringify(before),
      )
      await page.evaluate((root) => {
        const area = document.querySelector(root).querySelector('[data-qa=sidebar-scroll]')
        area.scrollTop = area.scrollHeight
      }, root)
      await page.waitForTimeout(300)
      const after = await measure()
      // The account is the menu's foot: it always sits above a hairline; the logo's line shows only while the list is scrolled.
      check(`${where}: scrolled to its end, support is in view, a line under the logo, the account still above its hairline`, after.support && after.logo && after.account && after.lineTop !== clear && after.lineBottom !== clear, JSON.stringify(after))
      await page.setViewportSize({ width, height: 1000 })
      await page.waitForTimeout(350)
      const tall = await measure()
      check(`${where}: a tall screen has everything in view, nothing to scroll, no line under the logo`, !tall.scrolls && tall.support && tall.account && tall.lineTop === clear && tall.lineBottom !== clear, JSON.stringify(tall))
      await context.close()
    })
  }

  await step('Growing the window', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    await page.setViewportSize({ width: 1280, height: 900 })
    await waitClosed(page, 'menu')
    const s = await overlayState(page)
    check('Turning a tablet or widening the window swaps the menu for the sidebar cleanly', clean(s) && (await count(page, '[data-qa=sidebar]')) === 1 && (await count(page, '[data-qa=menu-button]')) === 0, JSON.stringify(s))
    await context.close()
  })

  await step('Desktop sidebar', async () => {
    const { context, page } = await openPage({ width: 1440, route: '/home', session: true })
    for (const [href, wait] of [['/posts', '[data-qa=posts-screen]'], ['/reels', '[data-qa=reels-screen]'], ['/templates', '[data-qa=templates-screen]'], ['/plans', '[data-qa=plans-screen]'], ['/profile', '[data-qa=profile-screen]'], ['/home', '[data-qa=home]']]) {
      const ms = await tapTime(page, () => page.click(`[data-qa=sidebar] [data-qa=nav-item][href="${href}"]`), { selector: wait })
      const current = await page.getAttribute('[data-qa=sidebar] [aria-current=page]', 'href')
      timing(`Sidebar → ${href}: opens within 100 ms and marks the section`, ms <= 100 && current === href, `${ms} ms`)
    }
    await page.click('[data-qa=sidebar] [data-qa=account]')
    await page.locator('[data-qa=profile-screen]').waitFor()
    check('The account at the bottom opens the profile', true)
    await context.close()
  })
}

// ---------------------------------------------------------------- every panel: open, close, back
async function panelBehaviour() {
  group('Panels: open, close, back, focus')
  const panels = [
    { qa: 'menu', route: '/home', open: (p) => p.click('[data-qa=menu-button]'), trigger: 'menu-button', mobileOnly: true },
    { qa: 'pages', route: '/home', open: (p) => p.click('[data-qa=home-page-switch]'), trigger: 'home-page-switch' },
    { qa: 'notifications', route: '/home', open: (p) => p.click('[data-qa=bell]'), trigger: 'bell' },
    { qa: 'reply', route: '/home', open: (p) => p.click('[data-qa=reply-button] >> nth=0'), trigger: 'reply-button' },
    { qa: 'transfer', route: '/plans', open: (p) => p.click('[data-qa=transfer-open]'), trigger: 'transfer-open' },
    { qa: 'reel', route: '/reels', open: (p) => p.click('[data-qa=reel-play] >> nth=0'), trigger: 'reel-play', ways: ['Escape', 'close button', 'back button'] },
    { qa: 'confirm', route: '/profile', open: (p) => p.click('[data-qa=logout]'), trigger: 'logout' },
    { qa: 'leave', route: '/profile', open: (p) => p.click('[data-qa=delete-account]'), trigger: 'delete-account', ways: ['Escape', 'back arrow', 'back button'] },
    { qa: 'setting', route: '/profile', open: (p) => p.click('[data-qa=language-open]'), trigger: 'language-open', ways: (width) => (width >= 1024 ? ['Escape', 'tap outside', 'back button'] : ['Escape', 'close button', 'tap outside', 'back button']) },
  ]
  for (const width of [390, 1440]) {
    const { context, page, log } = await openPage({ width, route: '/home', session: true })
    const times = {}
    for (const panel of panels) {
      if (panel.mobileOnly && width >= 1024) continue
      // Buying needs a page without a running plan; every other panel opens on the first page.
      await page.evaluate((id) => {
        const saved = JSON.parse(localStorage.getItem('welambot.demo.v5') ?? 'null')
        if (saved && saved.selectedPageId !== id) localStorage.setItem('welambot.demo.v5', JSON.stringify({ ...saved, selectedPageId: id }))
      }, panel.pageId ?? 'p1')
      await go(page, panel.route)
      const closers = {
        Escape: () => page.keyboard.press('Escape'),
        'close button': () => page.click(`${dialog(panel.qa)} [data-qa=panel-close], ${dialog(panel.qa)} [data-qa=menu-close]`),
        'tap outside': async () => {
          await page.waitForTimeout(260)
          const r = await page.locator(dialog(panel.qa)).boundingBox()
          const vw = width
          const x = r.x > 40 ? 12 : r.x + r.width + 20 < vw ? vw - 12 : vw / 2
          const y = r.y > 60 ? 20 : r.y + r.height + 20 < 844 ? r.y + r.height + 10 : 20
          await page.mouse.click(x, y)
        },
        'back button': () => page.evaluate(() => history.back()),
        // A screen of its own (deleting the account): the arrow at its top.
        'back arrow': () => page.click(`${dialog(panel.qa)} [data-qa=back]`),
      }
      for (const [how, close] of Object.entries(closers)) {
        const ways = typeof panel.ways === 'function' ? panel.ways(width) : panel.ways
        if (ways ? !ways.includes(how) : how === 'back arrow') continue
        if (how === 'close button' && ['notifications', 'pages'].includes(panel.qa) && width >= 1024 && panel.qa === 'notifications') continue
        await step(`${panel.qa} ${how} ${width}`, async () => {
          const url = page.url()
          const openMs = await tapTime(page, () => panel.open(page), { selector: `${dialog(panel.qa)}[data-state=open]` })
          const opened = await overlayState(page)
          const labelled = await page.evaluate((qa) => {
            const d = document.querySelector(`[role=dialog][data-qa="${qa}"]`)
            const label = document.getElementById(d.getAttribute('aria-labelledby') ?? '')
            return Boolean(label && label.textContent.trim()) && d.getAttribute('aria-modal') === 'true'
          }, panel.qa)
          const inside = await page.evaluate((qa) => Boolean(document.activeElement?.closest(`[data-qa="${qa}"]`)), panel.qa)
          await page.waitForTimeout(280)
          if (how === 'Escape') await shot(page, `panel-${panel.qa}-${width}`, false)
          const closeMs = await tapTime(page, close, { gone: `${dialog(panel.qa)}[data-state=open]` })
          await waitClosed(page, panel.qa)
          const after = await overlayState(page)
          times[`${panel.qa} open`] = Math.max(times[`${panel.qa} open`] ?? 0, openMs)
          check(
            `${width}px ${panel.qa}: opens (page behind locked, focus inside, titled) and closes with ${how}, focus back on its button`,
            opened.inert && opened.locked && labelled && inside && clean(after) && after.focus === panel.trigger && page.url() === url,
            `open ${openMs} ms, close ${closeMs} ms, focus ${after.focus}`,
          )
        })
      }
    }
    metrics[`panel_open_ms_${width}`] = times
    timing(`${width}px: every panel opens within 120 ms of the tap`, Object.values(times).every((t) => t <= 120), Object.entries(times).map(([k, v]) => `${k} ${v}`).join(', '))
    await step(`Drag to close ${width}`, async () => {
      if (width >= 640) return
      await go(page, '/home')
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      await page.waitForTimeout(300)
      const handle = await page.locator(`${dialog('notifications')} .cursor-grab`).boundingBox()
      await page.mouse.move(handle.x + handle.width / 2, handle.y + 8)
      await page.mouse.down()
      for (let i = 1; i <= 8; i++) await page.mouse.move(handle.x + handle.width / 2, handle.y + 8 + i * 22)
      await page.mouse.up()
      await waitClosed(page, 'notifications')
      check('Phones: a sheet can be dragged down to close', clean(await overlayState(page)))
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      const reopened = await page.evaluate(() => document.querySelector('[data-qa=notifications]').style.transform)
      check('…and opens normally again after being dragged away', reopened === '', reopened)
      await page.keyboard.press('Escape')
      await waitClosed(page, 'notifications')
    })
    const bad = unexpected(log)
    check(`${width}px panels: no console errors`, bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  }
}

// ---------------------------------------------------------------- prices and offers from the database
async function databaseFlows() {
  group('Prices and offers from the database, and the price panel')
  const future = new Date(Date.now() + 10 * 86400000).toISOString()
  const saleRows = DEFAULT_ROWS.map((row) => (row.id === 'basic' ? { ...row, sale_price: 12000, sale_ends_at: future } : row))

  await step('An offer set in the database shows on the landing page', async () => {
    const { context, page } = await openPage({ width: 1280, route: '/', waitFor: '[data-qa=landing]', db: { rows: saleRows } })
    await page.locator('[data-qa=landing-package]').first().waitFor()
    const basic = await page.evaluate(() => {
      const card = document.querySelector('[data-qa=landing-package][data-package=basic]')
      const was = card.querySelector('[data-qa=was-price]')
      return { text: card.innerText.replace(/\s+/g, ' '), was: was?.innerText ?? '', struck: was ? getComputedStyle(was).textDecorationLine : '' }
    })
    check(
      'The offer price, the old price crossed out, how much off, and until when',
      basic.text.includes('12,000') && basic.was.includes('15,000') && basic.struck.includes('line-through') && basic.text.includes('20%') && basic.text.includes('ئۆفەر تا'),
      basic.text.slice(0, 140),
    )
    const badges = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=landing-package]')].flatMap((card) => {
        const badge = card.querySelector('[data-qa=package-badge]')
        if (!badge) return []
        const b = badge.getBoundingClientRect()
        const c = card.getBoundingClientRect()
        return [{ id: card.dataset.package, kind: badge.dataset.badge, centred: Math.abs(b.left + b.width / 2 - (c.left + c.width / 2)) <= 1, onEdge: Math.abs(b.top + b.height / 2 - c.top) <= 1 }]
      }),
    )
    check(
      'Badges on the cards’ top edge, centred: “best package” on the 3 months (also the lowest price a month)',
      badges.map((b) => `${b.id}:${b.kind}`).join() === 'pro3:best' && badges.every((b) => b.centred && b.onEdge),
      JSON.stringify(badges),
    )
    const level = await page.evaluate(() => [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => Math.round(card.querySelector('[data-qa=package-features]').getBoundingClientRect().top)))
    check('With an offer on one card, the feature lines still start level on every card', new Set(level).size === 1, level.join(' '))
    // Under the price of the 2 and 3 months: what a month comes to, level on every card (an empty line on the
    // others keeps its room), in the person's language.
    const months = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => {
        const line = card.querySelector('[data-qa=per-month]')
        return { id: card.dataset.package, text: line?.textContent ?? null, top: line ? Math.round(line.getBoundingClientRect().top) : null }
      }),
    )
    const byId = Object.fromEntries(months.map((m) => [m.id, m.text]))
    check(
      'The 2 and 3 months say “مانگانە 12,500 د.ع” and “مانگانە 11,700 د.ع” under the price, level across the row',
      byId.pro2 === 'مانگانە 12,500 د.ع' && byId.pro3 === 'مانگانە 11,700 د.ع' && byId.basic === '' && byId.free === '' && new Set(months.map((m) => m.top)).size === 1,
      JSON.stringify(months),
    )
    const unlimited = await page.evaluate(() => [...document.querySelectorAll('[data-qa=landing-package]')].filter((card) => card.dataset.package !== 'free').every((card) => card.querySelector('[data-qa=package-features]').innerText.includes('پۆست و ڕیڵی بێ سنوور')))
    check('Every paid card: unlimited posts and reels', unlimited)
    const title = await page.evaluate(() => document.getElementById('packages-title').textContent)
    const cdp = await context.newCDPSession(page)
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const font = await renderedFont(cdp, '#packages-title')
    check('Titles stretch a joining letter with a kashida (پاکێجـەکان), drawn by Rabar itself', title.includes('\u0640') && /^Rabar/.test(font) && !font.includes('+'), `${title} · ${font}`)
    await context.close()
  })

  await step('…and in Plans, at checkout and in the purchase history', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]', db: { rows: saleRows } })
    await page.click('[data-qa=package-option][data-package=basic]')
    const row = (await text(page, '[data-qa=package-option][data-package=basic]')).replace(/\s+/g, ' ')
    const buy = await text(page, '[data-qa=buy]')
    check('Plans: the offer price with the old one crossed out; the buy button asks the offer price', row.includes('12,000') && row.includes('15,000') && buy.includes('12,000'), `${row} | ${buy}`)
    await page.click('[data-qa=buy]')
    await page.locator('[data-qa=checkout]').waitFor()
    const summary = (await text(page, '[data-qa=checkout]')).replace(/\s+/g, ' ')
    await page.click('[data-qa=pay]')
    await page.locator('[data-qa=checkout-success]').waitFor()
    await page.click('[data-qa=back]')
    await page.waitForURL(/\/plans$/)
    await page.click('[data-qa=plans-tabs] [data-value=history]')
    await page.waitForURL('**/plans/history')
    const first = (await text(page, '[data-qa=history-row]')).replace(/\s+/g, ' ')
    check('Checkout and history: the offer price is what is paid', summary.includes('12,000') && first.includes('12,000'), `${summary.slice(0, 90)} | ${first}`)
    await context.close()
  })

  await step('A first visit waits for the prices with the loading sign; out of reach, the built-in prices show', async () => {
    const slow = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', db: { delay: 4000 } })
    const waiting = await slow.page.evaluate(() => Boolean(document.querySelector('#packages [data-qa=screen-loader]')) && !document.querySelector('[data-qa=landing-package]'))
    await slow.page.locator('[data-qa=landing-package]').first().waitFor({ timeout: 8000 })
    check('A first visit on a slow line: the loading sign where the prices go, then the cards', waiting, String(waiting))
    await slow.context.close()
    const off = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', db: { offline: true } })
    await off.page.locator('[data-qa=landing-package]').first().waitFor({ timeout: 10000 })
    const shown = await off.page.evaluate(() => [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => card.dataset.package))
    check('Database out of reach: the built-in prices show, the page never breaks', shown.join() === 'free,basic,pro2,pro3', shown.join())
    await off.context.close()
  })

  await step('“Get started” on a package: sign in, choose the page, and that package is ready to buy', async () => {
    const { context, page } = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]' })
    await page.click('[data-qa=landing-package][data-package=pro3] [data-qa=package-start]')
    await page.waitForURL(/\/login\?next=/)
    await page.click('[data-qa=facebook-login]')
    await page.click('[data-qa=select-page-option][data-page=p3]')
    await page.waitForURL(/\/plans\?package=pro3$/)
    await page.locator('[data-qa=plans-screen]').waitFor()
    const chosen = await page.getAttribute('[data-qa=package-option][data-package=pro3]', 'aria-checked')
    check('Sign-in, then Plans with that package chosen', chosen === 'true', chosen)
    await context.close()
  })

  await step('The price panel: an admin changes prices, an offer and the recommended package', async () => {
    const { context, page, db } = await openPage({ width: 1280, route: '/admin/packages', waitFor: '[data-qa=admin]' })
    await page.locator('[data-qa=admin-sign-in]').waitFor()
    check('The price panel opens with a sign-in: e-mail and password', (await count(page, '[data-qa=admin-sign-in] input[type=email], [data-qa=admin-sign-in] input[type=password]')) === 2)
    await page.fill('[data-qa=admin-sign-in] input[type=email]', QA_ADMIN.email)
    await page.fill('[data-qa=admin-sign-in] input[type=password]', 'not-the-password')
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=admin-sign-in] [role=alert]').waitFor()
    check('A wrong password is turned away with a clear message', (await text(page, '[data-qa=admin-sign-in] [role=alert]')).length > 0)
    await page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=price-editor]').waitFor()
    // Five to edit (the old Pro, off sale, last); four cards in the preview, as on the site.
    check('An admin sees every package to edit, with a preview of the cards', (await count(page, '[data-qa=package-editor]')) === 5 && (await count(page, '[data-qa=preview-package]')) === 4)
    const basic = '[data-qa=package-editor][data-package=basic]'
    await page.fill(`${basic} [data-qa=admin-price]`, '20000')
    await page.click(`${basic} [data-qa=admin-offer]`)
    await page.fill(`${basic} [data-qa=admin-sale-price]`, '25000')
    check('An offer price above the price is stopped before saving', (await count(page, `${basic} [data-qa=admin-error]`)) === 1 && (await page.isDisabled('[data-qa=admin-save]')))
    await page.fill(`${basic} [data-qa=admin-sale-price]`, '16000')
    const preview = (await text(page, '[data-qa=preview-package][data-package=basic]')).replace(/\s+/g, ' ')
    check('The preview shows the card as visitors will see it, while typing', preview.includes('16,000') && preview.includes('20,000') && preview.includes('20%'), preview.slice(0, 100))
    await page.click('[data-qa=package-editor][data-package=pro2] [data-qa=admin-recommended]')
    await page.click('[data-qa=admin-save]')
    const toast = await toastText(page)
    const saved = db.rows.find((row) => row.id === 'basic')
    const recommended = db.rows.filter((row) => row.recommended).map((row) => row.id)
    check(
      'Saved to the database: the new price, the offer, and one recommended package',
      saved.price === 20000 && saved.sale_price === 16000 && recommended.join() === 'pro2' && toast.length > 0,
      `${JSON.stringify({ price: saved.price, sale: saved.sale_price, recommended })} · ${toast}`,
    )
    await go(page, '/', '[data-qa=landing]')
    await page.locator('[data-qa=landing-package]').first().waitFor()
    const card = (await text(page, '[data-qa=landing-package][data-package=basic]')).replace(/\s+/g, ' ')
    const badges = await page.evaluate(() => [...document.querySelectorAll('[data-qa=landing-package] [data-qa=package-badge]')].map((badge) => `${badge.closest('[data-qa=landing-package]').dataset.package}:${badge.dataset.badge}`))
    // The 2 months recommended now; the 3 months still the lowest a month.
    check('…and the landing page shows them', card.includes('16,000') && badges.join() === 'pro2:best,pro3:lowest', `${card.slice(0, 80)} · ${badges.join()}`)
    await context.close()
  })

  await step('The free plan in the price panel: switched off or set to other days, and the site follows', async () => {
    const { context, page, db } = await openPage({ width: 1280, route: '/admin/packages', waitFor: '[data-qa=admin]' })
    await page.fill('[data-qa=admin-sign-in] input[type=email]', QA_ADMIN.email)
    await page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=price-editor]').waitFor()
    const free = '[data-qa=package-editor][data-package=free]'
    check('The free plan has its switch and its days (not months)', (await count(page, `${free} [data-qa=admin-free-on]`)) === 1 && (await count(page, `${free} [data-qa=admin-days]`)) === 1 && (await count(page, `${free} [data-qa=admin-months]`)) === 0)
    await page.fill(`${free} [data-qa=admin-days]`, '14')
    await page.click('[data-qa=admin-save]')
    await page.waitForFunction(() => document.querySelector('[data-qa=toast]'))
    check('Saved: 14 days', db.rows.find((row) => row.id === 'free').days === 14, JSON.stringify(db.rows.find((row) => row.id === 'free')))
    await go(page, '/', '[data-qa=landing]')
    await page.locator('[data-qa=landing-package]').first().waitFor()
    const shown = await page.evaluate(() => ({ free: document.querySelector('[data-qa=landing-package][data-package=free]')?.innerText.replace(/\s+/g, ' ') ?? '', note: document.querySelector('[data-qa=free-note]')?.innerText ?? '' }))
    check('The landing page: the free card and the note say 14 days', shown.free.includes('14') && shown.note.includes('14'), `${shown.free.slice(0, 60)} · ${shown.note}`)
    await go(page, '/admin/packages', '[data-qa=price-editor]')
    await page.click(`${free} [data-qa=admin-free-on]`)
    await page.click('[data-qa=admin-save]')
    await page.waitForFunction(() => [...document.querySelectorAll('[data-qa=toast]')].length > 0)
    await page.waitForTimeout(300)
    check('Switched off and saved', db.rows.find((row) => row.id === 'free').enabled === false, JSON.stringify(db.rows.find((row) => row.id === 'free')))
    check('The preview leaves the free card out', (await count(page, '[data-qa=preview-package][data-package=free]')) === 0 && (await count(page, '[data-qa=preview-package]')) === 3)
    await go(page, '/', '[data-qa=landing]')
    await page.locator('[data-qa=landing-package]').first().waitFor()
    const after = await page.evaluate(() => ({ cards: [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => card.dataset.package), note: document.querySelectorAll('[data-qa=free-note]').length }))
    check('The landing page: three cards, no free card, no note', after.cards.join() === 'basic,pro2,pro3' && after.note === 0, JSON.stringify(after))
    await context.close()
  })

  await step('The price panel: a discount in one tap, a package off sale, unlimited posts', async () => {
    const { context, page, db } = await openPage({ width: 390, route: '/admin/packages', waitFor: '[data-qa=admin]' })
    await page.fill('[data-qa=admin-sign-in] input[type=email]', QA_ADMIN.email)
    await page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=price-editor]').waitFor()
    // The old Pro: off sale, nothing else to set until it is turned on.
    const pro = '[data-qa=package-editor][data-package=pro]'
    check(
      'The old Pro: off sale, only its switch (no prices, no offer, not recommendable)',
      (await page.getAttribute(`${pro} [data-qa=admin-available]`, 'aria-checked')) === 'false' && (await count(page, `${pro} input, ${pro} [data-qa=admin-offer], ${pro} [data-qa=admin-recommended]`)) === 0,
    )
    // The 3 months: the offer's quick choices, and "for the price of 2 months" (2 × 15,000).
    const pro3 = '[data-qa=package-editor][data-package=pro3]'
    await page.click(`${pro3} [data-qa=admin-offer]`)
    const quick = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-qa=admin-quick]`)].map((b) => `${b.textContent}=${b.dataset.value}`), pro3)
    check('Quick discounts: 10–25% off (to a quarter thousand), and the 3 months for the price of 2', quick.join() === '10%=31500,15%=29750,20%=28000,25%=26250,بە نرخی 2 مانگ=30000', quick.join())
    await page.click(`${pro3} [data-qa=admin-quick][data-value="30000"]`)
    const summary = (await text(page, `${pro3} [data-qa=admin-offer-summary]`)).replace(/\s+/g, ' ')
    check(
      'One tap fills the offer price and says what it comes to: 14% off, 5,000 less, 10,000 a month',
      (await page.inputValue(`${pro3} [data-qa=admin-sale-price]`)) === '30000' && (await page.getAttribute(`${pro3} [data-qa=admin-quick][data-value="30000"]`, 'aria-pressed')) === 'true' && summary.includes('14%') && summary.includes('5,000') && summary.includes('مانگانە 10,000 د.ع'),
      summary,
    )
    // The 2 months off sale: out of the preview; the recommended one cannot be taken off without its badge.
    await page.click('[data-qa=package-editor][data-package=pro2] [data-qa=admin-available]')
    check('Off sale: the card leaves the preview', (await count(page, '[data-qa=preview-package][data-package=pro2]')) === 0 && (await count(page, '[data-qa=preview-package]')) === 3)
    // Every paid package off: refused before saving.
    await page.click('[data-qa=package-editor][data-package=basic] [data-qa=admin-available]')
    await page.click(`${pro3} [data-qa=admin-available]`)
    check('Every package off sale is stopped before saving: something stays on sale', (await count(page, '[data-qa=admin-general-error]')) === 1 && (await page.isDisabled('[data-qa=admin-save]')))
    await page.click('[data-qa=package-editor][data-package=basic] [data-qa=admin-available]')
    await page.click(`${pro3} [data-qa=admin-available]`)
    check('On again, without the recommendation (taken with it)', (await page.getAttribute(`${pro3} [data-qa=admin-recommended]`, 'aria-checked')) === 'false')
    await page.click(`${pro3} [data-qa=admin-recommended]`)
    // Unlimited off on the 1 month: the limit field comes back, and must be filled.
    const basic = '[data-qa=package-editor][data-package=basic]'
    await page.click(`${basic} [data-qa=admin-unlimited]`)
    check('Unlimited off: the limit field shows, and an empty one is stopped', (await count(page, `${basic} [data-qa=admin-limit]`)) === 1 && (await count(page, `${basic} [data-qa=admin-error]`)) === 1)
    await page.click(`${basic} [data-qa=admin-unlimited]`)
    await page.click('[data-qa=admin-save]')
    await toastText(page)
    const rows = Object.fromEntries(db.rows.map((row) => [row.id, row]))
    check(
      'Saved: the 3 months at 30,000 (still recommended), the 2 months off sale, the 1 month still unlimited',
      rows.pro3.sale_price === 30000 && rows.pro3.recommended && rows.pro2.enabled === false && rows.basic.post_limit === 1_000_000 && rows.basic.enabled,
      JSON.stringify({ pro3: [rows.pro3.sale_price, rows.pro3.recommended], pro2: rows.pro2.enabled, basic: rows.basic.post_limit }),
    )
    await go(page, '/', '[data-qa=landing]')
    await page.locator('[data-qa=landing-package]').first().waitFor()
    const cards = await page.evaluate(() => [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => card.dataset.package))
    const three = (await text(page, '[data-qa=landing-package][data-package=pro3]')).replace(/\s+/g, ' ')
    check('The landing page: no 2 months; the 3 months at 30,000, 10,000 a month', cards.join() === 'free,basic,pro3' && three.includes('30,000') && three.includes('مانگانە 10,000 د.ع') && three.includes('35,000'), `${cards.join()} · ${three.slice(0, 120)}`)
    await context.close()
  })

  await step('The price panel: an account that is not an admin cannot change anything', async () => {
    const { context, page } = await openPage({ width: 390, route: '/admin/packages', waitFor: '[data-qa=admin]' })
    await page.fill('[data-qa=admin-sign-in] input[type=email]', 'helper@welambot.com')
    await page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=admin-denied]').waitFor()
    check('Signed in but not an admin: told so, and no prices to edit', (await count(page, '[data-qa=price-editor]')) === 0)
    await context.close()
  })

  await step('Support opens Telegram straight away', async () => {
    const { context, page } = await openPage({ width: 1280, route: '/home', session: true, waitFor: '[data-qa=home]' })
    const link = await page.evaluate(() => {
      const a = document.querySelector('[data-qa=sidebar] [data-qa=support]')
      return a && { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), text: a.innerText.replace(/\s+/g, ' ') }
    })
    check('Menu: “Support” opens Telegram in a new tab, safely', Boolean(link) && /^https:\/\/t\.me\//.test(link.href) && link.target === '_blank' && /noopener/.test(link.rel ?? ''), JSON.stringify(link))
    await context.close()
  })
}

// ---------------------------------------------------------------- history, double taps, fast tapping
async function historyFlows() {
  group('Back, forward, double taps and fast tapping')
  await step('Back and forward', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    // Scrolled well down, with “See all” in view (so the click itself does not scroll the page).
    const scrolled = await page.evaluate(() => {
      const link = document.querySelector('[data-qa=see-all]')
      window.scrollTo(0, Math.max(0, Math.round(link.getBoundingClientRect().top + window.scrollY - 120)))
      return window.scrollY
    })
    await page.waitForTimeout(100)
    await page.click('[data-qa=see-all]')
    await page.locator('[data-qa=posts-screen]').waitFor()
    check('A new screen starts at the top', (await page.evaluate(() => window.scrollY)) === 0)
    await page.goBack()
    await page.locator('[data-qa=home]').waitFor()
    const y = await page.evaluate(() => window.scrollY)
    check('Back returns to the same scroll position', scrolled > 100 && near(y, scrolled, 2), `${y}px (left at ${scrolled}px)`)
    await page.goForward()
    await page.locator('[data-qa=posts-screen]').waitFor()
    check('Forward works too', true)
    await page.click('[data-qa=reply-button] >> nth=0')
    await waitOpen(page, 'reply')
    await page.goBack()
    await waitClosed(page, 'reply')
    check('With a panel open, back closes the panel and stays on the screen', (await count(page, '[data-qa=posts-screen]')) === 1 && clean(await overlayState(page)))
    await page.click('[data-qa=reply-button] >> nth=0')
    await waitOpen(page, 'reply')
    await page.click(`${dialog('reply')} button:has-text("قاڵبەکان")`)
    await page.locator('[data-qa=templates-screen]').waitFor()
    await waitClosed(page, 'reply')
    await page.goBack()
    await page.locator('[data-qa=posts-screen]').waitFor()
    check('Leaving from a panel: back returns to the screen under it, panel closed', clean(await overlayState(page)))
    await context.close()
  })

  await step('Moving between screens: whole pages slide, as in the FastPay app', async () => {
    // Watches for the layers of a move (components/ScreenFrame.tsx): what they are as they arrive, where everything
    // that was in sight stands in the copy of the screen that leaves, how each part moves, and when they go.
    const watch = (page) =>
      page.evaluate(() => {
        window.__moves = []
        const frames = (el) => el?.getAnimations()[0]?.effect?.getKeyframes().map((k) => k.transform ?? k.opacity) ?? null
        new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof HTMLElement) || !node.classList.contains('wb-leaving')) continue
              const copy = node.querySelector('[data-copy]')
              const seen = window.__seen ?? []
              let missing = 0
              let moved = 0
              for (const { path, box } of seen) {
                let el = copy
                for (const i of path) el = el?.children[i]
                if (!el) {
                  missing += 1
                  continue
                }
                const r = el.getBoundingClientRect()
                if (Math.abs(r.left - box[0]) > 0.5 || Math.abs(r.top - box[1]) > 0.5 || Math.abs(r.width - box[2]) > 0.5 || Math.abs(r.height - box[3]) > 0.5) moved += 1
              }
              const old = copy?.parentElement ?? null
              const main = document.querySelector('main')
              const forward = document.documentElement.dataset.nav === 'forward'
              const box = node.getBoundingClientRect()
              window.__moves.push({
                at: performance.now(),
                outside: node.parentElement === document.body && !document.getElementById('root').contains(node),
                silent: node.getAttribute('aria-hidden') === 'true' && node.inert === true,
                named: [...node.querySelectorAll('[id], [data-qa], [name]')].filter((el) => el.hasAttribute('data-qa') || el.hasAttribute('name') || !el.closest('svg')).length,
                media: node.querySelectorAll('audio, video, iframe').length,
                elements: copy ? copy.getElementsByTagName('*').length : 0,
                nav: document.documentElement.dataset.nav,
                stage: [Math.round(box.left), Math.round(box.width), getComputedStyle(node).zIndex],
                main: frames(main),
                lifted: main.style.zIndex,
                ms: main.getAnimations()[0]?.effect?.getTiming().duration ?? null,
                old: frames(old),
                shade: frames(forward ? old?.lastElementChild : node.firstElementChild),
                ground: forward ? frames(node.lastElementChild) : null,
                seen: seen.length,
                missing,
                moved,
                gone: null,
              })
            }
            for (const node of record.removedNodes) {
              const last = window.__moves.at(-1)
              if (node instanceof HTMLElement && node.classList.contains('wb-leaving') && last) last.gone = performance.now()
            }
          }
        }).observe(document.body, { childList: true })
      })
    // Everything of the open screen that is in the window, by its place in the tree and its box.
    const note = (page) =>
      page.evaluate(() => {
        const frame = document.querySelector('main .animate-screen-in')
        window.__seen = []
        for (const el of frame.getElementsByTagName('*')) {
          const r = el.getBoundingClientRect()
          if (r.height === 0 || r.bottom <= 0 || r.top >= window.innerHeight) continue
          const path = []
          for (let at = el; at !== frame; at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at))
          window.__seen.push({ path, box: [r.left, r.top, r.width, r.height] })
        }
        return { elements: frame.getElementsByTagName('*').length, height: Math.round(frame.getBoundingClientRect().height), window: window.innerHeight }
      })
    const moves = (page) => page.evaluate(() => window.__moves)
    const atRest = (page) =>
      page.evaluate(() => {
        const main = document.querySelector('main')
        const style = getComputedStyle(document.querySelector('main .animate-screen-in'))
        return { layers: document.querySelectorAll('.wb-leaving').length, opacity: style.opacity, transform: getComputedStyle(main).transform, z: main.style.zIndex, position: main.style.position }
      })
    const px = (value) => Math.round(parseFloat(String(value).replace('translateX(', '')))

    // A computer, in Kurdish: the sidebar on the right, the page beside it slides (the window less the sidebar and
    // the room kept for the scroll bar: 1280 − 248 − 15).
    const desk = await openPage({ width: 1280, route: '/home', session: true })
    const wide = await desk.page.evaluate(() => Math.round(document.body.getBoundingClientRect().width) - 248)
    const drift = Math.round(wide / 4)
    await watch(desk.page)
    // At rest first: a screen that is still sliding in is copied where it is, not where it will stand.
    await settle(desk.page)
    await note(desk.page)
    await desk.page.click('[data-qa=sidebar] [data-qa=nav-item][href="/posts"]')
    await desk.page.locator('[data-qa=posts-screen]').waitFor()
    let made = await moves(desk.page)
    const first = made[0]
    check('A screen that leaves stays for a moment as a still copy on a page of its own, outside the app, silent to screen readers and to taps', made.length === 1 && first.outside && first.silent, JSON.stringify(made.map((c) => ({ outside: c.outside, silent: c.silent }))))
    check('…with no ids, test names or field names of its own, and nothing that plays', first?.named === 0 && first?.media === 0, `${first?.named} named, ${first?.media} that play`)
    check('…and everything that was in sight stands exactly where it stood', first?.seen > 20 && first?.missing === 0 && first?.moved === 0, `${first?.seen} in sight, ${first?.missing} missing, ${first?.moved} moved`)
    check(`The move covers the page beside the sidebar (0–${wide}px in Kurdish), under the bar on top and the sidebar`, first?.stage[0] === 0 && first?.stage[1] === wide && first?.stage[2] === '2', JSON.stringify(first?.stage))
    check(
      'Forward: the new screen and its ground slide in from the side the reading goes to (in Kurdish, the left) over the old one, which drifts a quarter of the way to the right and darkens; 380 ms',
      first?.nav === 'forward' && px(first.main[0]) === -wide && first.main[1] === 'none' && px(first.ground?.[0]) === -wide && first.old?.[0] === 'none' && px(first.old?.[1]) === drift && JSON.stringify(first.shade) === '["0","0.3"]' && first.lifted === '3' && first.ms === 380,
      JSON.stringify({ main: first?.main, ground: first?.ground, old: first?.old, shade: first?.shade, lifted: first?.lifted, ms: first?.ms }),
    )
    await desk.page.waitForTimeout(650)
    made = await moves(desk.page)
    let rest = await atRest(desk.page)
    check('Its layers are gone once it ends, and the new screen stands at rest (no transform, no layer order of its own)', made[0]?.gone !== null && made[0].gone - made[0].at <= 520 && rest.layers === 0 && rest.opacity === '1' && rest.transform === 'none' && rest.z === '' && rest.position === '', `${round((made[0]?.gone ?? 0) - (made[0]?.at ?? 0), 0)} ms, ${JSON.stringify(rest)}`)
    await note(desk.page)
    await desk.page.goBack()
    await desk.page.locator('[data-qa=home]').waitFor()
    made = await moves(desk.page)
    const back = made[1]
    check(
      'Back, the other way: the screen that leaves slides away to the left, and the one under it comes back from the right as its shade lifts',
      made.length === 2 && back.nav === 'back' && back.old?.[0] === 'none' && px(back.old?.[1]) === -wide && px(back.main?.[0]) === drift && back.main?.[1] === 'none' && JSON.stringify(back.shade) === '["0.3","0"]' && back.lifted === '1' && back.missing === 0 && back.moved === 0,
      JSON.stringify({ old: back?.old, main: back?.main, shade: back?.shade, lifted: back?.lifted, missing: back?.missing, moved: back?.moved }),
    )
    await desk.page.waitForTimeout(650)
    await desk.page.emulateMedia({ reducedMotion: 'reduce' })
    const before = (await moves(desk.page)).length
    await desk.page.click('[data-qa=sidebar] [data-qa=nav-item][href="/posts"]')
    await desk.page.locator('[data-qa=posts-screen]').waitFor()
    made = await moves(desk.page)
    const still = await desk.page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('main .animate-screen-in'))
      return { animation: style.animationName, opacity: style.opacity, moving: document.querySelector('main').getAnimations().length }
    })
    check('With reduced motion there is no move: the new screen is simply there', made.length === before && still.animation === 'none' && still.opacity === '1' && still.moving === 0, `${made.length - before} made, ${JSON.stringify(still)}`)
    await desk.context.close()

    // A phone: screens are reached from the menu; the page still slides, behind it as it closes.
    const phone = await openPage({ width: 390, route: '/home', session: true })
    await watch(phone.page)
    await settle(phone.page)
    await phone.page.click('[data-qa=menu-button]')
    await waitOpen(phone.page, 'menu')
    await phone.page.click(`${dialog('menu')} [data-qa=nav-item][href="/posts"]`)
    await phone.page.locator('[data-qa=posts-screen]').waitFor()
    const sideways = await phone.page.evaluate(() => ({ wide: document.documentElement.scrollWidth - window.innerWidth, x: window.scrollX }))
    made = await moves(phone.page)
    check(
      'From the menu too, the new screen slides in from the left over the one before, across the whole phone (390px); the page never scrolls sideways meanwhile',
      made.length === 1 && px(made[0].main?.[0]) === -390 && made[0].stage[1] === 390 && sideways.wide <= 0 && sideways.x === 0,
      JSON.stringify({ main: made[0]?.main, stage: made[0]?.stage, sideways }),
    )
    await waitClosed(phone.page, 'menu')
    await phone.page.waitForTimeout(500)
    await phone.page.evaluate(() => window.scrollTo(0, 500))
    await phone.page.waitForTimeout(150)
    await settle(phone.page)
    const long = await note(phone.page)
    await phone.page.goBack()
    await phone.page.locator('[data-qa=home]').waitFor()
    made = await moves(phone.page)
    const cut = made[1]
    check('Of a screen longer than the window, only what is in sight is copied (the rest as empty boxes of its size), and it stands exactly where it stood', made.length === 2 && long.height > long.window * 1.5 && cut.elements < long.elements * 0.8 && cut.seen > 20 && cut.missing === 0 && cut.moved === 0, `${cut?.elements} of ${long.elements} elements (${long.height}px screen, ${long.window}px window); ${cut?.seen} in sight, ${cut?.missing} missing, ${cut?.moved} moved`)
    await phone.page.waitForTimeout(650)
    rest = await atRest(phone.page)
    check('…and its layers too are gone when it ends', rest.layers === 0 && rest.opacity === '1' && rest.transform === 'none', JSON.stringify(rest))
    // Another page of the account: Home stays Home, so the old page fades away over the new one and nothing slides.
    await phone.page.evaluate(() => window.scrollTo(0, 0))
    await phone.page.click('[data-qa=home-page-switch]')
    await waitOpen(phone.page, 'pages')
    await phone.page.click(`${dialog('pages')} [data-qa=page-option][data-page=p2]`)
    await waitClosed(phone.page, 'pages')
    made = await moves(phone.page)
    const swap = made[2]
    check('Another page of the account (the same screen): the old page fades away over the new one; nothing slides', made.length === 3 && JSON.stringify(swap?.old) === '["1","0"]' && swap?.main === null, JSON.stringify({ old: swap?.old, main: swap?.main }))
    await phone.context.close()
  })

  await step('Double taps and fast tapping', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await page.dblclick('[data-qa=bell]')
    await page.waitForTimeout(400)
    const s = await overlayState(page)
    check('A double tap on the bell opens it once (the second tap does not close it)', s.overlay === 'notifications' && s.dialogs === 1, JSON.stringify(s))
    await page.keyboard.press('Escape')
    await waitClosed(page, 'notifications')
    // Escape that lands right after the tap (once React has rendered, before the next task) must close the panel.
    // Newer browsers run key presses ahead of other queued work, so this is the order a fast test or person can hit.
    const quick = await page.evaluate(async () => {
      document.querySelector('[data-qa=menu-button]').click()
      await new Promise((resolve) => queueMicrotask(resolve))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 600))
      return history.state?.overlay ?? null
    })
    check('Escape pressed right after the tap still closes the panel', quick === null, String(quick))
    if (quick !== null) {
      await page.keyboard.press('Escape')
      await waitClosed(page, 'menu')
    }
    const sw = '[data-qa=post-card] >> nth=0 >> [data-qa=post-switch]'
    for (let i = 0; i < 15; i++) await page.click(sw, { delay: 0 })
    const state = await page.getAttribute(sw, 'aria-checked')
    check('15 fast taps on a switch end in the right state (odd = off)', state === 'false', state)
    await page.click(sw)
    for (let i = 0; i < 8; i++) {
      await page.click('[data-qa=menu-button]')
      await page.keyboard.press('Escape')
    }
    await page.waitForTimeout(500)
    check('Opening and closing the menu 8 times fast leaves nothing stuck', clean(await overlayState(page)))
    const bad = unexpected(log)
    check('Fast tapping: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })
}

// ---------------------------------------------------------------- keyboard and accessibility
async function keyboardAndA11y() {
  group('Keyboard and accessibility')
  await step('Keyboard', async () => {
    const { context, page } = await openPage({ width: 1280, route: '/home', session: true })
    // A fresh load, so focus starts at the top of the page.
    await go(page, '/home', '[data-qa=home]')
    await page.keyboard.press('Tab')
    const skip = await page.evaluate(() => ({ text: document.activeElement?.textContent, visible: document.activeElement?.getBoundingClientRect().width > 10 }))
    await page.keyboard.press('Enter')
    const main = await page.evaluate(() => document.activeElement?.id)
    check('First Tab shows “skip to content”; Enter jumps to the content', skip.visible && main === 'main', JSON.stringify(skip))
    const seen = []
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      seen.push(
        await page.evaluate(() => {
          const el = document.activeElement
          // Past the last control focus leaves the page for the browser's own toolbar.
          if (!el || el === document.body) return { qa: 'BODY', ring: true }
          const s = getComputedStyle(el)
          return { qa: el.dataset.qa ?? el.tagName, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }
        }),
      )
    }
    check('Every focused control shows a clear focus ring', seen.every((s) => s.ring), seen.filter((s) => !s.ring).map((s) => s.qa).slice(0, 4).join(', '))
    const sw = page.locator('[data-qa=post-switch]').first()
    await sw.focus()
    const before = await sw.getAttribute('aria-checked')
    await page.keyboard.press('Space')
    const after = await sw.getAttribute('aria-checked')
    await page.keyboard.press('Enter')
    check('Switches work with Space and Enter', before !== after && (await sw.getAttribute('aria-checked')) === before)
    const roles = await page.evaluate(() => ({
      switches: [...document.querySelectorAll('[role=switch]')].every((s) => ['true', 'false'].includes(s.getAttribute('aria-checked')) && s.getAttribute('aria-label')),
      tabs: [...document.querySelectorAll('[role=tablist]')].every((l) => l.querySelectorAll('[aria-selected=true]').length === 1),
      likes: [...document.querySelectorAll('[data-qa=auto-like]')].every((b) => ['true', 'false'].includes(b.getAttribute('aria-pressed'))),
    }))
    check('Switches, tabs and like buttons announce their state', roles.switches && roles.tabs && roles.likes, JSON.stringify(roles))
    await page.click('[data-qa=sidebar] [data-qa=page-switcher]')
    await waitOpen(page, 'pages')
    const radios = await page.evaluate(() => [...document.querySelectorAll('[role=radiogroup]')].every((g) => g.querySelectorAll('[aria-checked=true]').length === 1))
    check('Choice lists are radio groups with exactly one choice', radios)
    await context.close()
  })

  await step('Reduced motion', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, reducedMotion: 'reduce' })
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    const d = await page.evaluate(() => getComputedStyle(document.querySelector('[data-qa=menu]')).transitionDuration)
    check('With reduced motion, panels appear without sliding', parseFloat(d) <= 0.001, d)
    await context.close()
  })
}

// ---------------------------------------------------------------- resilience
async function resilience() {
  group('Robustness')
  await step('Broken saved data', async () => {
    const { context, page, log } = await openPage({
      width: 390,
      route: '/',
      init: () => {
        if (sessionStorage.getItem('qa-broken')) return
        localStorage.setItem('welambot.demo.v5', '{not json')
        localStorage.setItem('welambot.settings', '[1,2')
        sessionStorage.setItem('qa-broken', '1')
      },
    })
    await page.locator('[data-qa=landing]').waitFor()
    const bad = unexpected(log)
    check('Damaged saved data: the app starts clean instead of crashing', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Storage unavailable', async () => {
    const { context, page, log } = await openPage({
      width: 390,
      route: '/login',
      init: () => {
        Storage.prototype.setItem = () => {
          throw new DOMException('blocked', 'SecurityError')
        }
      },
    })
    await page.click('[data-qa=facebook-login]')
    await page.click('[data-qa=select-page-option][data-page=p1]')
    await page.locator('[data-qa=home]').waitFor()
    await page.click('[data-qa=post-card] >> nth=0 >> [data-qa=post-switch]')
    const bad = unexpected(log)
    check('Private mode (no storage): sign-in and switches still work', bad.errors.length === 0 && (await page.getAttribute('[data-qa=post-card] >> nth=0', 'data-active')) === 'false', bad.errors.slice(0, 1).join(''))
    await context.close()
  })

  await step('A failing screen', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await go(page, '/home?qa=crash', '[data-qa=section-error]')
    const chrome = (await count(page, '[data-qa=app-bar]')) === 1
    await page.click('[data-qa=section-error] button')
    await page.locator('[data-qa=home]').waitFor()
    check('A screen that fails shows “try again” inside the app (menu and bell keep working), and recovers', chrome)
    const bad = unexpected(log, [/QA: screen crash/, /The above error occurred/])
    check('…with no other errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Stale panel entry', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    await page.evaluate(() => {
      const s = history.state
      history.pushState({ ...s, index: s.index + 1, overlay: 'reply', param: 'deleted-post', oid: 'x' }, '')
      history.pushState({ ...s, index: s.index + 2 }, '')
      history.back()
    })
    await page.waitForTimeout(700)
    check('A panel entry for something that no longer exists closes itself', clean(await overlayState(page)))
    await context.close()
  })

  await step('A new version, deployed while the app is kept open', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    const running = await page.evaluate(() => document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? '')
    // The site now names another app script in index.html, as after a deploy; the page's own loads still get the real one.
    let reads = 0
    await page.route(`${BASE()}/`, async (route) => {
      if (route.request().resourceType() !== 'fetch') return route.continue()
      reads += 1
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()).replace(running, '/assets/index-qa-new-version.js') })
    })
    // The phone puts the app away and brings it back (no reload of its own).
    const awayAndBack = () =>
      page.evaluate(async () => {
        for (const state of ['hidden', 'visible']) {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' })
          document.dispatchEvent(new Event('visibilitychange'))
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      })
    // Something being written (the template editor open): it waits.
    await page.click('[data-qa=template-new]')
    await page.locator('[data-qa=template-form]').waitFor()
    await page.evaluate(() => {
      window.__qaKept = true
    })
    await awayAndBack()
    await page.waitForTimeout(1200)
    const kept = await page.evaluate(() => window.__qaKept === true && Boolean(document.querySelector('[data-qa=template-form]')))
    check('Coming back to an app kept open, it reads index.html again; a new version found while a window is open waits (nothing written is lost)', running.startsWith('/assets/') && reads === 1 && kept, JSON.stringify({ running, reads, kept }))
    // Nothing open any more: coming back now loads the new version at once (no second check needed).
    await page.keyboard.press('Escape')
    await page.locator('[data-qa=template-form]').waitFor({ state: 'detached' })
    const reloaded = page.waitForEvent('load', { timeout: 8000 }).then(
      () => true,
      () => false,
    )
    await awayAndBack().catch(() => {})
    const loaded = await reloaded
    await page.unroute(`${BASE()}/`)
    await page.locator('[data-qa=templates-screen]').waitFor()
    const fresh = await page.evaluate(() => window.__qaKept === undefined)
    check('…and as soon as nothing is open, coming back reloads it, on the same screen', loaded && fresh && reads === 1 && new URL(page.url()).pathname === '/templates', JSON.stringify({ loaded, fresh, reads, path: new URL(page.url()).pathname }))
    const bad = unexpected(log)
    check('…with no errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Offline after loading', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await context.setOffline(true)
    await page.click('[data-qa=see-all]')
    await page.locator('[data-qa=posts-screen]').waitFor()
    await page.click('[data-qa=post-card] >> nth=0 >> [data-qa=auto-like]')
    // Chrome asks for the tab icon again after each address change; offline that request fails by itself.
    const bad = unexpected(log, [/favicon\.svg/, /ERR_INTERNET_DISCONNECTED/])
    check('Losing the connection does not break moving around', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })
}

// ---------------------------------------------------------------- speed and smoothness
async function speed() {
  group('Speed (slow phone: 4× slower CPU, slow 4G)')
  for (const target of [
    { name: 'landing', route: '/', session: false },
    { name: 'home', route: '/home', session: true },
  ]) {
    for (const lang of LANGS) {
      await step(`Cold load ${target.name} ${lang}`, async () => {
        const { context, page } = await openPage({ width: 390, lang, route: '/login', session: target.session, waitFor: target.session ? '[data-qa=home]' : undefined })
        const cdp = await context.newCDPSession(page)
        await cdp.send('Network.enable')
        await cdp.send('Network.clearBrowserCache')
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 })
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await page.goto(ctx.BASE + target.route, { waitUntil: 'load' })
        await page.waitForTimeout(2500)
        const p = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0]
          const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0
          const resources = performance.getEntriesByType('resource')
          const tbt = window.__perf.longTasks.reduce((n, t) => n + Math.max(0, t.duration - 50), 0)
          // Videos, brand files and the posts' own pictures (content, which load on their own) are not the app.
          const media = resources.filter((r) => /\/(media|brand|qa-pictures)\//.test(r.name))
          const app = resources.filter((r) => !/\/(media|brand|qa-pictures)\//.test(r.name))
          return {
            lcp: window.__perf.lcp,
            lcpElement: window.__perf.lcpElement,
            fcp,
            cls: window.__perf.cls,
            tbt,
            requests: app.length + 1,
            transferKB: (app.reduce((n, r) => n + r.transferSize, 0) + nav.transferSize) / 1024,
            mediaKB: media.reduce((n, r) => n + r.transferSize, 0) / 1024,
          }
        })
        metrics[`cold_${target.name}_${lang}`] = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'number' ? round(v, k === 'cls' ? 4 : 0) : v]))
        warnIf(`${target.name} ${lang}: Largest Contentful Paint ≤ 2.5 s`, p.lcp <= 2500, `${round(p.lcp, 0)} ms (${p.lcpElement}), FCP ${round(p.fcp, 0)} ms`)
        timing(`${target.name} ${lang}: Largest Contentful Paint ≤ 4 s`, p.lcp <= 4000, `${round(p.lcp, 0)} ms`)
        check(`${target.name} ${lang}: layout shift (CLS) ≤ 0.02`, p.cls <= 0.02, round(p.cls, 4))
        timing(`${target.name} ${lang}: Total Blocking Time ≤ 300 ms`, p.tbt <= 300, `${round(p.tbt, 0)} ms`)
        // 220 KB: the 200 of before and the room the owner gave the JavaScript for lucide-react, shadcn/ui and motion.
        check(`${target.name} ${lang}: ≤ 8 requests, ≤ 220 KB for the app (videos and pictures load on their own)`, p.requests <= 8 && p.transferKB <= 220, `${p.requests} requests, ${round(p.transferKB)} KB + ${round(p.mediaKB)} KB videos and pictures`)
        await context.close()
      })
    }
  }

  await step('Response on a slow phone', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.evaluate(() => (window.__perf.events = []))
    const t = {}
    const sw = '[data-qa=post-card] >> nth=0 >> [data-qa=post-switch]'
    t['toggle post'] = await tapTime(page, () => page.click(sw), { attr: ['[data-qa=post-card] [data-qa=post-switch]', 'aria-checked', 'false'] })
    t['like comments'] = await tapTime(page, () => page.click('[data-qa=post-card] >> nth=1 >> [data-qa=auto-like]'), { attr: ['[data-qa=post-card]:nth-child(2) [data-qa=auto-like]', 'aria-pressed', 'false'] })
    t['open replies'] = await tapTime(page, () => page.click('[data-qa=reply-button] >> nth=0'), { selector: `${dialog('reply')}[data-state=open]` })
    await page.waitForTimeout(300)
    t['close replies'] = await tapTime(page, () => page.keyboard.press('Escape'), { gone: `${dialog('reply')}[data-state=open]` })
    await waitClosed(page, 'reply')
    t['open menu'] = await tapTime(page, () => page.click('[data-qa=menu-button]'), { selector: `${dialog('menu')}[data-state=open]` })
    await page.waitForTimeout(300)
    t['go to posts'] = await tapTime(page, () => page.click(`${dialog('menu')} [data-qa=nav-item][href="/posts"]`), { selector: '[data-qa=posts-screen]' })
    await waitClosed(page, 'menu')
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    await page.click(`${dialog('menu')} [data-qa=page-switcher]`)
    await waitOpen(page, 'pages')
    await page.waitForTimeout(300)
    t['switch page'] = await tapTime(page, () => page.click('[data-qa=page-option][data-page=p2]'), { selector: '[data-qa=post-card][data-post^="p2-"]' })
    await waitClosed(page, 'pages')
    t['open notifications'] = await tapTime(page, () => page.click('[data-qa=bell]'), { selector: `${dialog('notifications')}[data-state=open]` })
    await page.keyboard.press('Escape')
    await waitClosed(page, 'notifications')
    const events = await page.evaluate(() => window.__perf.events.filter((e) => ['pointerup', 'click', 'keydown', 'pointerdown'].includes(e.name)))
    const worst = events.reduce((w, e) => (e.duration > (w?.duration ?? 0) ? e : w), null)
    metrics.response_ms_slow_phone = t
    metrics.worst_input_ms_slow_phone = round(worst?.duration ?? 0, 0)
    timing('Slowest input response ≤ 200 ms on a slow phone (INP)', (worst?.duration ?? 0) <= 200, `${round(worst?.duration ?? 0, 0)} ms (${worst?.name ?? '-'} on ${worst?.target ?? '-'})`)
    timing('Every tap answers within 150 ms on a slow phone', Object.values(t).every((v) => v <= 150), Object.entries(t).map(([k, v]) => `${k} ${v}ms`).join(', '))
    await context.close()
  })

  group('Smoothness')
  await step('Animation frames', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true })
    const open = await frames(page, () => page.click('[data-qa=menu-button]'), 450)
    const close = await frames(page, () => page.keyboard.press('Escape'), 450)
    const sheetOpen = await frames(page, () => page.click('[data-qa=reply-button] >> nth=0'), 450)
    const sheetClose = await frames(page, () => page.keyboard.press('Escape'), 450)
    const scroll = await frames(page, () => page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })), 1000)
    await go(page, '/posts', '[data-qa=posts-screen]')
    const posts = await frames(page, () => page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })), 1000)
    // Starting back up shows the way to the top; its glide.
    await page.mouse.move(195, 400)
    await page.mouse.wheel(0, -150)
    await page.waitForTimeout(400)
    const glide = await frames(page, () => page.click('[data-qa=scroll-top]'), 1000)
    // Moving between screens: forward from the menu, and back.
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    await page.waitForTimeout(300)
    const forward = await frames(page, () => page.click(`${dialog('menu')} [data-qa=nav-item][href="/templates"]`), 700)
    const backward = await frames(page, () => page.goBack(), 700)
    const result = { 'menu opening': open, 'menu closing': close, 'sheet opening': sheetOpen, 'sheet closing': sheetClose, 'scrolling home': scroll, 'scrolling posts': posts, 'gliding to the top': glide, 'moving to a screen': forward, 'moving back': backward }
    for (const [name, f] of Object.entries(result)) timing(`${name}: no dropped frames`, f.janky <= 1, `p95 ${round(f.p95)} ms, max ${round(f.max)} ms, ${f.count} frames`)
    metrics.frames = Object.fromEntries(Object.entries(result).map(([k, f]) => [k, `p95 ${round(f.p95)} ms`]))
    await context.close()
  })
}

// ---------------------------------------------------------------- stability
async function stability() {
  group('Stability (long use)')
  await step('Memory and listeners', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true, perf: false })
    const cdp = await context.newCDPSession(page)
    const cycle = async () => {
      await page.click('[data-qa=reply-button] >> nth=0')
      await waitOpen(page, 'reply')
      await page.keyboard.press('Escape')
      await waitClosed(page, 'reply')
      await page.click('[data-qa=menu-button]')
      await waitOpen(page, 'menu')
      await page.click(`${dialog('menu')} [data-qa=nav-item][href="/posts"]`)
      await page.locator('[data-qa=posts-screen]').waitFor()
      await waitClosed(page, 'menu')
      await page.click('[data-qa=post-card][data-post="p1-post-1"] [data-qa=post-switch]')
      await page.click('[data-qa=post-card][data-post="p1-post-1"] [data-qa=post-switch]')
      await page.goBack()
      await page.locator('[data-qa=home]').waitFor()
    }
    for (let i = 0; i < 4; i++) await cycle()
    await page.waitForTimeout(3500)
    const start = await memory(cdp)
    for (let i = 0; i < 30; i++) await cycle()
    await page.waitForTimeout(3500)
    const end = await memory(cdp)
    metrics.memory = { heapMB: `${round(start.heapMB)} → ${round(end.heapMB)}`, nodes: `${start.nodes} → ${end.nodes}`, listeners: `${start.listeners} → ${end.listeners}` }
    check('30 rounds of panels, screens and switches: memory stays flat (< 3 MB growth)', end.heapMB - start.heapMB < 3, metrics.memory.heapMB)
    check('…no pile-up of page elements (< 300)', end.nodes - start.nodes < 300, metrics.memory.nodes)
    check('…no pile-up of event listeners (< 40)', end.listeners - start.listeners < 40, metrics.memory.listeners)
    check('…and still exactly one copy of everything open', clean(await overlayState(page)))
    const bad = unexpected(log)
    check('…with no errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })
}

// ---------------------------------------------------------------- report
function writeReport() {
  const tally = (s) => results.filter((r) => r.status === s).length
  const summary = { pass: tally('pass'), warn: tally('warn'), fail: tally('fail') }
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ summary, metrics, results, fontsPresent: FONTS_PRESENT }, null, 2))
  const lines = [
    '# Welambot QA report',
    '',
    `**${summary.pass} passed · ${summary.warn} warnings · ${summary.fail} failed**`,
    '',
    '## Key numbers',
    '',
    '| Measure | Value |',
    '| --- | --- |',
    ...Object.entries(metrics).map(([k, v]) => `| ${k} | ${typeof v === 'object' ? Object.entries(v).map(([a, b]) => `${a}: ${b}`).join(', ') : v} |`),
    '',
  ]
  for (const name of [...new Set(results.map((r) => r.group))]) {
    lines.push(`## ${name}`, '', '| | Check | Detail |', '| --- | --- | --- |')
    for (const r of results.filter((x) => x.group === name)) {
      const mark = r.status === 'pass' ? '✅' : r.status === 'warn' ? '⚠️' : '❌'
      lines.push(`| ${mark} | ${r.name} | ${r.detail.replace(/\|/g, '\\|')} |`)
    }
    lines.push('')
  }
  writeFileSync(path.join(OUT, 'report.md'), lines.join('\n'))
  console.log(`\n${summary.pass} passed, ${summary.warn} warnings, ${summary.fail} failed. Report: qa-report/report.md`)
  process.exitCode = summary.fail > 0 ? 1 : 0
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
