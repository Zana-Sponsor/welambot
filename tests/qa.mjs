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
  vercel,
  waitClosed,
  waitOpen,
  warnIf,
} from './qa-lib.mjs'
import { adminConsoleFlows, adminLayout } from './qa-admin.mjs'
import { composerDesign, composerFlows, composerStatic, ordersChosenProduct, previewMatchesServer, productFlows, voiceFlows, wavEncoder } from './qa-composer.mjs'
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
  { name: 'orders', route: '/orders', wait: '[data-qa=orders-list]', session: true, app: true },
  { name: 'history', route: '/plans/history', wait: '[data-qa=history]', session: true, app: true },
  { name: 'profile', route: '/profile', wait: '[data-qa=profile-screen]', session: true, app: true },
]

const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), fullPage, type: 'jpeg', quality: 82 })
const BASE = () => ctx.BASE
const go = async (page, route, wait) => {
  await page.goto(BASE() + route)
  if (wait) await page.locator(wait).first().waitFor()
  await ready(page)
}
const text = (page, selector) => page.locator(selector).first().innerText()
const count = (page, selector) => page.locator(selector).count()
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
      await productFlows()
      await ordersChosenProduct()
    })
    await run('voice', voiceFlows)
    await run('composer-design', composerDesign)
    await run('states', emptyStates)
    await run('plans', planFlows)
    await run('stats', statsFlows)
    await run('shop', shopFlows)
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

// ---------------------------------------------------------------- build and assets
async function staticChecks() {
  group('Build and assets')
  const html = readFileSync(path.join(DIST, 'index.html'), 'utf8')
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)
  const hash = inline ? `sha256-${createHash('sha256').update(inline[1]).digest('base64')}` : ''
  const csp = vercel.headers[0].headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
  check('Security policy allows the startup script by hash', Boolean(hash) && csp.includes(`'${hash}'`), hash)
  check('No unsafe-inline or unsafe-eval in the policy', !/unsafe-(inline|eval)/.test(csp))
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
          const order = ['/home', '/posts', '/reels', '/templates', '/orders', '/stats', '/plans', '/profile']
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
          note(s, 'sidebar: logo, page switch, open page, eight sections with icons, account', ok, label, JSON.stringify(sb).slice(0, 160))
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
          [...document.querySelectorAll('[data-qa=post-card]')].map((c) => ({
            active: c.dataset.active === 'true',
            scheduled: c.dataset.scheduled === 'true',
            tick: Boolean(c.querySelector('header [data-qa=check]')),
            clock: Boolean(c.querySelector('header svg[data-icon=clock]')),
            on: c.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'true',
          })),
        )
        note(
          s,
          'active cards show ✓ and an on switch; inactive ones neither; scheduled ones show a clock',
          marks.length > 0 && marks.every((m) => m.active === m.on && (m.scheduled ? m.clock && !m.tick : m.active === m.tick)),
          label,
          JSON.stringify(marks.slice(0, 3)),
        )
      }
      if (width === 390 && lang === 'ckb' && theme === 'light' && s === 'home') {
        const cdp = await context.newCDPSession(page)
        await cdp.send('DOM.enable')
        await cdp.send('CSS.enable')
        for (const sel of ['#screen-title', '[data-qa=plan-card] p', '[data-qa=post-card] p[dir=auto]', '[data-qa=reply-button]']) {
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
      orders: Boolean(document.getElementById('orders')?.querySelectorAll('li').length === 8),
    }))
    check('Privacy policy page: title, 13 sections (orders through Messenger among them), and a data-deletion section with its own address', privacy.h1 === 'Privacy policy' && privacy.sections === 13 && privacy.deletion && privacy.orders, JSON.stringify(privacy))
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
      const until = [...(card.querySelector('[data-qa=plan-days]')?.parentElement.querySelectorAll('dd') ?? [])].pop()
      return {
        text: card.innerText,
        status: card.querySelector('[data-qa=plan-status]')?.innerText,
        tick: Boolean(card.querySelector('[data-qa=plan-status] [data-qa=check]')),
        usage: card.querySelector('[data-qa=plan-usage]')?.innerText,
        until: until?.innerText.trim(),
        untilLines: until ? Math.round(until.getBoundingClientRect().height / parseFloat(getComputedStyle(until).lineHeight)) : 0,
      }
    })
    // 7 live posts are on, plus one scheduled post that is on (it holds its place for when it goes live).
    // The one-month plan has no limit on posts: the count, and "unlimited" under it. The end date is the day
    // and the month (no year while it is near), so it stays on one line of a phone.
    check(
      'Plan card: plan, ✓ status, end date (day and month, on one line) and active posts (unlimited)',
      plan.tick && plan.text.includes('یەک مانگ') && plan.usage === '8' && plan.text.includes('بێ سنوور') && /^تا \d{1,2}ی \S+/.test(plan.until ?? '') && !/20\d\d/.test(plan.until ?? '') && plan.untilLines === 1,
      `${plan.status} · ${plan.usage} · ${plan.until} (${plan.untilLines})`,
    )
    const latestPosts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    check('Latest shows published posts only (scheduled ones wait in Posts)', latestPosts.length === 3 && latestPosts.every((id) => /^p1-post-\d+$/.test(id)), latestPosts.join(', '))
    await page.click('[data-qa=home-tabs] [data-value=reel]')
    await page.waitForURL('**/home/reels')
    const reels = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => c.dataset.post))
    check('Latest: the reels tab has its own address (/home/reels) and shows this page’s reels', reels.length === 3 && reels.every((id) => /^p1-reel-\d+$/.test(id)), reels.join(', '))
    await page.click('[data-qa=see-all]')
    await page.waitForURL('**/reels')
    check('“See all” opens the matching section', (await count(page, '[data-qa=reels-screen]')) === 1)
    await page.goBack()
    await page.waitForURL('**/home/reels')
    check('Back returns to the reels tab', (await page.getAttribute('[data-qa=home-tabs] [data-value=reel]', 'aria-selected')) === 'true')
    await page.click('[data-qa=home-tabs] [data-value=post]')
    await page.waitForURL(/\/home$/)

    const card = (id) => `[data-qa=post-card][data-post="${id}"]`
    const usage = () => text(page, '[data-qa=plan-usage]')
    const before = await usage()
    const offMs = await tapTime(page, () => page.click(`${card('p1-post-1')} [data-qa=post-switch]`), { attr: [`${card('p1-post-1')} [data-qa=post-switch]`, 'aria-checked', 'false'] })
    const off = await page.evaluate((sel) => ({ active: document.querySelector(sel).dataset.active, tick: Boolean(document.querySelector(`${sel} header [data-qa=check]`)) }), card('p1-post-1'))
    const after = await usage()
    check('One tap turns a post off: ✓ goes, the plan count drops', off.active === 'false' && !off.tick && before !== after, `${before} → ${after}`)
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
    const line = await text(page, `${card('p1-post-3')} [data-qa=post-template]`)
    check('“Save and turn on”: the post is on, uses the template, and a message confirms it', on === 'true' && line.includes('بەخێرهاتن') && toast.length > 0, `${toast} · ${line}`)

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
    check('Changing the template updates the card', (await text(page, `${card('p1-post-1')} [data-qa=post-template]`)).includes('نرخ'))
    check('Focus returns to the Replies button', (await overlayState(page)).focus === 'reply-button')

    await page.click(`${card('p1-post-2')} [data-qa=reply-button]`)
    await waitOpen(page, 'reply')
    await page.click('[data-qa=new-template]')
    await page.fill(`${dialog('reply')} [data-qa=template-name]`, 'QA template')
    await page.fill(`${dialog('reply')} [data-qa=reply-text]`, 'Thanks for your comment')
    await page.click(`${dialog('reply')} [data-qa=template-save]`)
    await page.locator(`${dialog('reply')} [data-qa=template-option]`).first().waitFor()
    const newOne = await page.evaluate(() => [...document.querySelectorAll('[data-qa=reply] [data-qa=template-option]')].map((b) => ({ name: b.innerText.split('\n')[0], checked: b.getAttribute('aria-checked') })))
    check('A template made inside the panel is added and ticked', newOne[0]?.name === 'QA template' && newOne[0].checked === 'true', JSON.stringify(newOne[0]))
    await page.click('[data-qa=reply-save]')
    await waitClosed(page, 'reply')
    check('…and saving applies it to the post', (await text(page, `${card('p1-post-2')} [data-qa=post-template]`)).includes('QA template'))

    await page.reload()
    await page.locator('[data-qa=home]').waitFor()
    const kept = await page.evaluate(() => ({ on: document.querySelector('[data-post="p1-post-3"]').dataset.active, line: document.querySelector('[data-post="p1-post-2"] [data-qa=post-template]').textContent }))
    check('Changes are kept after reload', kept.on === 'true' && kept.line.includes('QA template'), JSON.stringify(kept))
    const bad = unexpected(log)
    check('Home: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('A page without a plan', async () => {
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3' })
    const status = await page.evaluate(() => ({
      status: document.querySelector('[data-qa=plan-status]').innerText,
      free: document.querySelector('[data-qa=start-free]')?.className ?? '',
      buy: document.querySelector('[data-qa=plan-action]')?.className ?? '',
      note: document.querySelector('[data-qa=plan-note]').innerText,
    }))
    check(
      'No plan: the status says so, in the formal sentence; a new page starts the free plan (the main button) or buys one',
      status.status.includes('پلان') && status.note.startsWith('بۆ ئەوەی وەڵامدانەوە چالاک بکەیت') && status.free.includes('bg-accent') && status.buy.length > 0 && !status.buy.includes('bg-accent'),
      `${status.status} · ${status.note}`,
    )
    await page.click('[data-qa=post-card] >> nth=0 >> [data-qa=post-switch]')
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    const on = await page.getAttribute('[data-qa=post-card] >> nth=0', 'data-active')
    check('Turning a post on without a plan explains why and keeps it off', on === 'false' && toast.length > 0, toast)
    await page.click('[data-qa=start-free]')
    await page.waitForFunction(() => document.querySelector('[data-qa=plan-card]')?.dataset.status === 'active')
    const started = await page.evaluate(() => ({ toast: [...document.querySelectorAll('[data-qa=toast]')].at(-1)?.innerText ?? '', plan: document.querySelector('[data-qa=plan-card]').innerText, free: document.querySelectorAll('[data-qa=start-free]').length }))
    check('One tap starts the free plan for the days an admin set (30): the card shows it running', started.plan.includes('بێبەرامبەر') && started.plan.includes('30') && started.free === 0 && started.toast.includes('بێبەرامبەر'), `${started.toast} · ${started.plan.replace(/\s+/g, ' ').slice(0, 80)}`)
    await page.reload()
    await page.locator('[data-qa=plan-card]').waitFor()
    check('…kept after a reload; the page cannot start it again', (await page.getAttribute('[data-qa=plan-card]', 'data-status')) === 'active' && (await count(page, '[data-qa=start-free]')) === 0)
    await context.close()
  })

  await step('The free plan follows the admin: switched off, a new page only buys', async () => {
    const rows = DEFAULT_ROWS.map((row) => (row.id === 'free' ? { ...row, enabled: false } : row))
    const { context, page } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p3', db: { rows } })
    await page.locator('[data-qa=plan-action]').waitFor()
    const state = await page.evaluate(() => ({ free: document.querySelectorAll('[data-qa=start-free]').length, buy: document.querySelector('[data-qa=plan-action]').className }))
    check('No free button, and buying is the main button again', state.free === 0 && state.buy.includes('bg-accent'), JSON.stringify(state))
    await go(page, '/plans', '[data-qa=plans-screen]')
    const ids = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => b.dataset.package))
    check('Plans lists only the paid packages on sale (1, 2 and 3 months)', ids.join() === 'basic,pro2,pro3', ids.join())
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
    const ready = scheduled.find((c) => c.id === 'p1-post-s1')
    check('A scheduled post shows when it goes live, and one that is on says its replies start then', Boolean(ready) && /\d{2}:\d{2}/.test(ready.text) && ready.on === 'true' && ready.text.includes('دوای بڵاوبوونەوە'), ready?.text.replace(/\s+/g, ' ').slice(0, 90))
    await page.fill('[data-qa=media-search]', 'کۆکراوەی زستان')
    await page.click('[data-qa=media-filter] [data-value=all]')
    await page.waitForURL(/\/posts$/)
    const kept = await page.inputValue('[data-qa=media-search]')
    check('Changing the filter keeps the search', kept === 'کۆکراوەی زستان')
    await page.fill('[data-qa=media-search]', 'جانتای')
    const found = await ids()
    check('Search finds a post by its words', found.length === 1 && found[0] === 'p1-post-2', found.join(','))
    await page.fill('[data-qa=media-search]', 'zzzz')
    check('No match shows a clear empty message', (await count(page, '[data-qa=empty-state]')) === 1)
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
}

// ---------------------------------------------------------------- page switching
async function pageSwitching() {
  group('Switching pages')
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
      status: document.querySelector('[data-qa=plan-status]').innerText,
      cls: document.querySelector('[data-qa=plan-status]').className,
      days: document.querySelector('[data-qa=plan-days]')?.innerText ?? '',
      note: document.querySelector('[data-qa=plan-note]')?.innerText ?? '',
    }))
    check(
      'Home shows the new page’s plan (free month, ending soon, in amber: 3 days left and what happens next)',
      status.cls.includes('text-warn') && /3/.test(status.days) && status.note.length > 0,
      `${status.status} · ${status.days} · ${status.note}`,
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
  await step('The editor as a first visit finds it: the reply, four rows to tick, Save and Back', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates/new', session: true, waitFor: '[data-qa=template-form]', editor: 'plain' })
    const first = await page.evaluate(() => {
      const form = document.querySelector('[data-qa=template-form]')
      const box = (el) => el.getBoundingClientRect()
      const rows = ['tag-switch', 'several-switch', 'message-switch', 'picture-switch'].map((name) => form.querySelector(`[data-qa=${name}]`))
      const save = form.querySelector('[data-qa=template-save]')
      const backButton = save.nextElementSibling
      const row = rows[0].parentElement
      return {
        rows: rows.map((el) => (el ? `${el.dataset.qa}:${el.dataset.checked}` : 'missing')),
        // Every option card the same soft shape: one height, one width, lightly rounded, on the subtle fill with a
        // hairline and a soft shadow under it.
        heights: [...new Set(rows.map((el) => Math.round(box(el.parentElement).height)))],
        widths: [...new Set(rows.map((el) => Math.round(box(el.parentElement).width)))],
        gaps: [...new Set(rows.slice(1).map((el, i) => Math.round(box(el.parentElement).top - box(rows[i].parentElement).bottom)))],
        soft: { radius: getComputedStyle(row).borderTopLeftRadius, fill: getComputedStyle(row).backgroundColor, line: getComputedStyle(row).borderTopWidth, shadow: getComputedStyle(row).boxShadow !== 'none' },
        fields: form.querySelectorAll('textarea, input:not([type=file]):not([type=checkbox])').length,
        name: document.querySelectorAll('[data-qa=template-name]').length,
        switches: form.querySelectorAll('[role=switch]').length,
        more: document.querySelector('[data-qa=more-options]')?.dataset.open,
        preview: document.querySelector('[data-qa=preview-row]')?.dataset.open,
        // The form ends with its two buttons, each the card's full width on a phone, Save first.
        buttons: { stacked: box(backButton).top >= box(save).bottom, same: Math.round(box(save).width) === Math.round(box(backButton).width), wide: box(save).width >= box(form.querySelector('[data-qa=template-fields]')).width - 40, submits: form.querySelectorAll('button[type=submit]').length + document.querySelectorAll(`button[form="${form.id}"]`).length },
      }
    })
    check(
      'A new template is one short, soft form: the reply, then four rows to tick (tag the commenter is ticked; several replies, a private message and a picture are not), “More options” and the preview closed',
      first.rows.join() === 'tag-switch:true,several-switch:false,message-switch:false,picture-switch:false' && first.fields === 1 && first.name === 0 && first.switches === 0 && first.more === 'false' && first.preview === 'false',
      JSON.stringify(first).slice(0, 300),
    )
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
      message: document.querySelector('[data-qa=message-text]')?.value,
      replies: document.querySelectorAll('[data-qa=reply-text]').length,
      more: document.querySelector('[data-qa=more-options]')?.dataset.open,
    }))
    check('It opens again as it was written: two reply texts, the message in its ticked row, “More options” still closed', again.builder === 'false' && again.message === 'سڵاو، ئەمە نرخەکانە' && again.replies === 2 && again.more === 'false' && (await page.getAttribute('[data-qa=message-switch]', 'data-checked')) === 'true' && (await page.getAttribute('[data-qa=several-switch]', 'data-checked')) === 'true' && (await page.getAttribute('[data-qa=picture-switch]', 'data-checked')) === 'false', JSON.stringify(again))
    await page.click('[data-qa=more-toggle]')
    await page.locator('[data-qa=template-name]').waitFor()
    check('“More options” holds the rest: the name it was given and the message builder (tagging is one of the form’s own rows)', (await page.inputValue('[data-qa=template-name]')).startsWith('سوپاس بۆ کۆمێنتەکەت') && (await count(page, '[data-qa=tag-switch]')) === 1 && (await count(page, '[data-qa=more-options] [data-qa=tag-switch]')) === 0 && (await count(page, '[data-qa=builder-switch]')) === 1 && (await page.getAttribute('[data-qa=more-toggle]', 'aria-expanded')) === 'true')
    await page.click('[data-qa=builder-switch]')
    await page.locator('[data-qa=composer]').waitFor()
    check(
      'The message builder starts from what the plain rows held: the private message on, one text part with the same words; it takes the two rows’ place',
      (await page.getAttribute('[data-qa=dm-switch]', 'aria-checked')) === 'true' && (await page.getAttribute('[data-qa=blocks]', 'data-blocks')) === 'text' && (await page.inputValue('[data-qa=dm-text]')) === 'سڵاو، ئەمە نرخەکانە' && (await count(page, '[data-qa=message-switch]')) === 0 && (await count(page, '[data-qa=picture-switch]')) === 0,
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
    await page.click('[data-qa=dm-switch]')
    // The private message is made of parts in order; it starts as one text, and a ready layout sets the parts.
    await page.locator('[data-qa=composer]').waitFor()
    check(
      'The private message starts as one text part, with the ready layout “text” chosen',
      (await page.getAttribute('[data-qa=blocks]', 'data-blocks')) === 'text' && (await page.getAttribute('[data-qa=preset][data-preset=text]', 'aria-pressed')) === 'true',
    )
    await page.click('[data-qa=preset][data-preset=textPictures]')
    check('A ready layout puts the parts in order: the text, then the pictures', (await page.getAttribute('[data-qa=blocks]', 'data-blocks')) === 'text,images')
    await page.click('[data-qa=template-save]')
    const alerts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent))
    check('Turned-on parts must be filled (the message text, at least one picture)', alerts.length === 2, alerts.join(' | '))
    await page.fill('[data-qa=dm-text]', 'Hello')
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
    // The word on the button that brings the rest has its ready words; the buyer's preview shows it, and the pictures after the tap.
    const button = (await page.getAttribute('[data-qa=more-button]', 'placeholder')) ?? ''
    const firstStep = await text(page, '[data-qa=preview-dm]')
    await page.click('[data-qa=preview-step] [data-value=after]')
    check(
      'The continue button has its words ready; the preview shows it on the first message and the pictures after the tap',
      button.length > 0 && firstStep.includes(button) && (await count(page, '[data-qa=preview-dm] [data-qa=preview-album] [data-qa=picture]')) === 4,
      `${button} | ${firstStep.replace(/\s+/g, ' ').slice(0, 80)}`,
    )
    // Left empty, the continue button keeps its ready words: the template is saved without asking for them.
    await page.fill('[data-qa=more-button]', '')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    const first = await text(page, '[data-qa=template-card]')
    check('Saved with the continue button empty: back on the list, the new template first with its summary', first.startsWith('Test') && first.includes('4'), first.replace(/\s+/g, ' '))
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
        del: { fill: s(del).backgroundColor, color: s(del).color, icon: del.querySelector('svg')?.dataset.icon, iconColor: s(del.querySelector('svg')).color },
        side: { level: Math.round(r(edit).top) === Math.round(r(del).top), same: Math.round(r(edit).width) === Math.round(r(del).width), fill: r(edit).width + r(del).width >= r(card).width - 32 - 8 - 2 },
        // Edit first in the reading order (on the right in Kurdish), Delete after it.
        editFirst: r(edit).left > r(del).left,
      }
    })
    check('Each template is its own card with a soft shadow: its name, what it does as small chips, how many posts use it', cards.count === 2 && cards.shadows && cards.name === 'بەخێرهاتن' && cards.chips.length >= 2, JSON.stringify(cards).slice(0, 300))
    check(
      'Its two actions side by side, half the card each: Edit light and quiet (the subtle fill, no frame, a pencil), then Delete in a soft pink blush (red words and trash)',
      cards.side.level && cards.side.same && cards.side.fill && cards.editFirst && cards.edit.fill === 'rgb(246, 247, 249)' && cards.edit.border === '0px' && cards.edit.icon === 'pencil' && cards.del.fill === 'rgb(254, 243, 242)' && cards.del.color === 'rgb(180, 35, 24)' && cards.del.icon === 'trash-2' && cards.del.iconColor === 'rgb(180, 35, 24)',
      JSON.stringify({ edit: cards.edit, del: cards.del, side: cards.side, editFirst: cards.editFirst }),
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
    const state = await page.evaluate(() => ({
      note: document.querySelector('[data-qa=plans-running]')?.innerText ?? '',
      options: document.querySelectorAll('[data-qa=package-option]').length,
      buy: document.querySelectorAll('[data-qa=buy]').length,
      plan: document.querySelector('[data-qa=plan-card]')?.innerText ?? '',
    }))
    check('One month runs on this page: the plan and a note with the end date; no packages and no buy button', state.note.includes('2026') && state.options === 0 && state.buy === 0 && state.plan.includes('یەک مانگ'), state.note.replace(/\s+/g, ' '))
    await page.click('[data-qa=plans-tabs] [data-value=history]')
    await page.waitForURL('**/plans/history')
    check('Purchase history is still there', (await count(page, '[data-qa=history-row]')) === 2)
    await context.close()
  })

  await step('Buy and history (a page without a plan)', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]' })
    const radios = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => ({ id: b.dataset.package, checked: b.getAttribute('aria-checked'), badge: b.querySelector('[data-qa=package-badge]')?.dataset.badge ?? '', height: Math.round(b.getBoundingClientRect().height), text: b.innerText.replace(/\s+/g, ' ') })))
    check(
      'A new page: the free plan first, then 1, 2 and 3 months; the best package (3 months) is chosen',
      radios.map((r) => r.id).join() === 'free,basic,pro2,pro3' && radios.find((r) => r.checked === 'true')?.id === 'pro3',
      JSON.stringify(radios.map(({ id, checked }) => [id, checked])),
    )
    check('Every paid package: unlimited posts and reels', radios.filter((r) => r.id !== 'free').every((r) => r.text.includes('پۆست و ڕیڵی بێ سنوور')), radios.map((r) => r.text).join(' | '))
    // The 3 months is the best package and also the lowest price a month: one badge, "best package".
    check('Badges as the world’s apps show them: “best package” on the 3 months', radios.map((r) => r.badge).join() === ',,,best', radios.map((r) => r.badge).join())
    check('Every row the same height', new Set(radios.map((r) => r.height)).size === 1, radios.map((r) => r.height).join(' '))
    const perMonth = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-qa=package-option]')].map((b) => [b.dataset.package, b.querySelector('[data-qa=per-month]')?.textContent ?? ''])))
    check(
      'The 2 and 3 months say what a month comes to (to the nearest hundred): 12,500 and 11,700',
      perMonth.pro2 === 'مانگانە 12,500 د.ع' && perMonth.pro3 === 'مانگانە 11,700 د.ع' && !perMonth.basic && !perMonth.free,
      JSON.stringify(perMonth),
    )
    check('Shared features are listed once under the cards', (await count(page, '[data-qa=plans-screen] li')) >= 4)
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
    check('Phones: the button sits right under the packages, in the flow (not pinned), in view without scrolling', !buy.pinned && buy.gap >= 8 && buy.gap <= 24 && buy.bottom <= 844, JSON.stringify(buy))
    check('This page has no purchases yet: its history is empty (each page keeps its own)', await (async () => {
      await page.click('[data-qa=plans-tabs] [data-value=history]')
      await page.waitForURL('**/plans/history')
      const empty = await count(page, '[data-qa=empty-state]')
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
    check('This page’s history: one purchase, with the summary (count and total paid)', rows.length === 1 && rows[0].includes('یەک مانگ') && rows[0].includes('15,000') && total.includes('15,000'), `${rows.join(' | ')} — ${total}`)
    await page.click('[data-qa=history-row]')
    await page.waitForURL(/\/plans\/history\/o[a-z0-9]+$/)
    check('A row opens that purchase’s summary; the result shows only right after buying', (await count(page, '[data-qa=receipt]')) === 1 && (await count(page, '[data-qa=checkout-success]')) === 0)
    await page.goBack()
    await page.waitForURL('**/plans/history')
    await page.click('[data-qa=plans-tabs] [data-value=packages]')
    await page.waitForURL(/\/plans$/)
    const after = await page.evaluate(() => ({
      plan: document.querySelector('[data-qa=plan-card]')?.innerText ?? '',
      running: Boolean(document.querySelector('[data-qa=plans-running]')),
      buy: document.querySelectorAll('[data-qa=buy]').length,
    }))
    check('After paying: one month runs, and the screen now says a new plan waits for this one to end', after.plan.includes('یەک مانگ') && after.running && after.buy === 0, after.plan.replace(/\s+/g, ' ').slice(0, 80))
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

  await step('A new page starts its free plan from Plans with one tap', async () => {
    const { context, page } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]' })
    await page.click('[data-qa=package-option][data-package=free]')
    const row = (await text(page, '[data-qa=package-option][data-package=free]')).replace(/\s+/g, ' ')
    const button = await text(page, '[data-qa=buy]')
    check('The free plan’s row: its posts and its 30 days; the button starts it (no order summary)', row.includes('10') && row.includes('30') && button.includes('بێبەرامبەر'), `${row} · ${button}`)
    await page.click('[data-qa=buy]')
    await page.locator('[data-qa=plans-running]').waitFor()
    check('Started: the plan runs on this page, and nothing else to choose until it ends', (await text(page, '[data-qa=plan-card]')).includes('بێبەرامبەر') && (await count(page, '[data-qa=package-option]')) === 0 && new URL(page.url()).pathname === '/plans')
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
      'The 3 months at 28,000 (35,000 crossed out, 20% off), 9,300 a month, until when, and its months on the end of the plan; no “wait for the plan to end” note',
      card.pkg === 'pro3' && card.price === '28,000' && card.text.includes('35,000') && card.text.includes('20%') && card.month === 'مانگانە 9,300 د.ع' && card.extend.length > 0 && (await count(page, '[data-qa=plans-running]')) === 0,
      card.text.slice(0, 200),
    )
    const daysBefore = Number((await text(page, '[data-qa=plan-days]')).replace(/\D/g, ''))
    await page.click('[data-qa=special-offer-take]')
    await page.waitForURL('**/plans/checkout/pro3')
    await page.locator('[data-qa=checkout]').waitFor()
    const summary = await page.evaluate(() => ({
      badge: document.querySelector('[data-qa=checkout] [data-qa=package-badge]')?.dataset.badge ?? '',
      text: document.querySelector('[data-qa=checkout]').innerText.replace(/\s+/g, ' '),
      total: document.querySelector('[data-qa=checkout-total]').innerText.replace(/\s+/g, ' '),
    }))
    check(
      'Its order summary: the special offer’s badge, the day the plan then ends, 28,000 with 35,000 crossed out, and what happens after paying',
      summary.badge === 'special' && summary.text.includes('کۆتایی پلان') && summary.total.includes('28,000') && summary.total.includes('35,000') && summary.text.includes('دەخرێنە سەر کۆتایی'),
      summary.text.slice(0, 200),
    )
    await page.click('[data-qa=pay]')
    await page.locator('[data-qa=checkout-success]').waitFor()
    const receipt = (await text(page, '[data-qa=receipt]')).replace(/\s+/g, ' ')
    check('Paid at the offer’s price; the purchase’s summary says it was the special offer', receipt.includes('28,000') && receipt.includes('ئۆفەری تایبەت'), receipt.slice(0, 160))
    await page.click('[data-qa=back]')
    await page.waitForURL(/\/plans/)
    await go(page, '/plans', '[data-qa=plan-card]')
    const daysAfter = Number((await text(page, '[data-qa=plan-days]')).replace(/\D/g, ''))
    const plan = (await text(page, '[data-qa=plan-card]')).replace(/\s+/g, ' ')
    check(
      'Used: no offer any more; the plan is now the 3 months, its days added on the end',
      (await count(page, '[data-qa=special-offer]')) === 0 && plan.includes('سێ مانگ') && daysAfter >= daysBefore + 88 && daysAfter <= daysBefore + 93,
      `${daysBefore} → ${daysAfter} · ${plan.slice(0, 60)}`,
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
    const link = await page.getAttribute('[data-qa=stats-empty] a', 'href')
    check('No comments yet: it says so, with the way to turn a post on', link === '/posts' && (await count(page, '[data-qa=stats-figures]')) === 0, link)
    await context.close()
  })
}

// ---------------------------------------------------------------- orders and answers by question
async function shopFlows() {
  group('Orders in Messenger, answers by question')
  const DEMO = 'welambot.demo.v5'
  const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), DEMO)

  await step('The app and the server suggest the same words for each question and for an order', async () => {
    const client = readFileSync('src/screens/TemplateExtras.tsx', 'utf8')
    const server = readFileSync('server/src/words.ts', 'utf8')
    const lists = (source) => {
      const block = source.slice(source.indexOf('PRESET_WORDS = {'), source.indexOf('} as const', source.indexOf('PRESET_WORDS = {')))
      return block.replace(/\s+/g, ' ')
    }
    check('The suggested words are the same in the app and on the server (server/src/words.ts)', lists(client).length > 500 && lists(client) === lists(server), `${lists(client).length} / ${lists(server).length}`)
    const questions = (source) => {
      const start = source.indexOf('CATEGORY_FIELDS: Readonly')
      return source.slice(start, source.indexOf('\n}\n', start)).replace(/\s+/g, ' ')
    }
    const app = questions(readFileSync('src/data/orderForm.ts', 'utf8'))
    const api = questions(readFileSync('server/src/answers.ts', 'utf8'))
    check('Each kind of shop (23) asks the same questions in the app and on the server (server/src/answers.ts)', app.length > 800 && app === api && (app.match(/ [a-z]+: \[/g) ?? []).length === 23, `${app.length} / ${api.length}`)
  })

  await step('Template editor: questions, Arabic replies and the order form (a paid plan)', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates/t2', session: true, waitFor: '[data-qa=template-form]' })
    await page.locator('[data-qa=topics-section]').waitFor()
    check('A paid plan opens the questions, Arabic and the order form (no lock)', (await count(page, '[data-qa=order-section]')) === 1 && (await count(page, '[data-qa=arabic-switch]')) === 1 && (await count(page, '[data-qa=paid-lock]')) === 0)
    check('The template’s price question is listed, closed', (await count(page, '[data-qa=topic][data-kind=price]')) === 1 && (await count(page, '[data-qa=topic-reply]')) === 0)
    await page.click('[data-qa=topic-add]')
    const kinds = await page.$$eval('[data-qa=topic-kind]', (els) => els.map((e) => e.dataset.kind))
    check('Each kind of question once (price is taken), your own as often as you like', !kinds.includes('price') && kinds.includes('address') && kinds.includes('custom'), kinds.join(','))
    await page.click('[data-qa=topic-kind][data-kind=address]')
    const address = page.locator('[data-qa=topic][data-kind=address]')
    const words = await address.locator('[data-qa=word]').count()
    check('The new question opens with its words and its reply ready', words > 5 && (await address.locator('[data-qa=topic-reply]').inputValue()).length > 0, `${words} words`)
    await address.locator('[data-qa=word-input]').fill('شوێنتان')
    await address.locator('[data-qa=word-input]').press('Enter')
    await address.locator('[data-qa=word-input]').fill('مكانكم')
    await address.locator('[data-qa=word-add]').click()
    check('Words are added with Enter or the button (a word already there is not added twice)', (await address.locator('[data-qa=word]').count()) === words + 1, `${await address.locator('[data-qa=word]').count()}`)
    await address.locator('[data-qa=word]').first().click()
    check('…and a tap on one takes it out', (await address.locator('[data-qa=word]').count()) === words)
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset.qa === 'dm-text' && Boolean(document.activeElement.closest('[data-qa=topic]')), null, { timeout: 2000 }).catch(() => {})
    const refused = await page.evaluate(() => ({ focus: document.activeElement?.dataset.qa, inTopic: Boolean(document.activeElement?.closest('[data-qa=topic]')), path: location.pathname }))
    check('A question without its message is not saved: it says so, its text box takes the focus', refused.focus === 'dm-text' && refused.inTopic && refused.path === '/templates/t2', JSON.stringify(refused))
    await address.locator('[data-qa=dm-text]').fill('هەولێر، شەقامی 60 مەتری، نزیک بازاڕی نیشتمان')
    const parts = await address.locator('[data-qa=block-add]').evaluateAll((els) => els.map((e) => e.dataset.block))
    check(
      'A question’s answer is made of the same parts as the message (text, voice, pictures; no products) and has no ready layouts',
      parts.includes('voice') && parts.includes('images') && !parts.includes('products') && (await address.locator('[data-qa=composer-presets]').count()) === 0,
      parts.join(','),
    )
    await address.locator('[data-qa=block-add][data-block=images]').click()
    await address.locator('[data-qa=block][data-block=text] [data-qa=block-remove]').click()
    check('Taking the text out leaves pictures only: the text box is gone and the answer asks for a picture', (await address.locator('[data-qa=blocks]').getAttribute('data-blocks')) === 'images' && (await address.locator('[data-qa=dm-text]').count()) === 0)
    await address.locator('[data-qa=block-add][data-block=text]').click()
    check('Adding the text again brings its words back as they were', (await address.locator('[data-qa=dm-text]').inputValue()).startsWith('هەولێر'))
    await address.locator('[data-qa=block][data-block=images] [data-qa=block-remove]').click()
    await page.click('[data-qa=arabic-switch]')
    await page.locator('[data-qa=reply-text-ar]').first().fill('شكراً لتعليقك، أرسلنا لك التفاصيل')
    check('Arabic: replies and the message in Arabic, and each question’s reply and answer', (await count(page, '[data-qa=dm-text-ar]')) === 2 && (await address.locator('[data-qa=dm-text-ar]').count()) === 1 && (await address.locator('[data-qa=topic-reply-ar]').count()) === 1)
    const kind = await page.evaluate(() => ({
      current: document.querySelector('[data-qa=order-category-current]')?.dataset.category,
      words: document.querySelector('[data-qa=order-category-field]')?.innerText.replace(/\s+/g, ' ').trim(),
      list: document.querySelectorAll('[data-qa=order-categories]').length,
    }))
    check('The kind of shop is one row (bags, with its mark), its list closed until asked for', kind.current === 'bags' && kind.words.includes('جانتا') && kind.list === 0, JSON.stringify(kind))
    await page.click('[data-qa=order-category-change]')
    const shops = await page.$$eval('[data-qa=order-category]', (els) => els.map((e) => `${e.dataset.category}:${e.getAttribute('aria-checked')}`))
    check(
      '“Change” opens every kind of shop (23), the current one chosen',
      shops.length === 23 && shops.includes('bags:true') && shops.filter((k) => k.endsWith(':true')).length === 1 && (await page.getAttribute('[data-qa=order-category-change]', 'aria-expanded')) === 'true',
      shops.join(' '),
    )
    await page.click('[data-qa=order-category][data-category=shoes]')
    check('Choosing one closes the list and shows it', (await count(page, '[data-qa=order-categories]')) === 0 && (await page.getAttribute('[data-qa=order-category-current]', 'data-category')) === 'shoes')
    const sizes = await page.locator('[data-qa=order-sizes] [data-qa=word]').allInnerTexts()
    const colours = await page.locator('[data-qa=order-colors] [data-qa=word]').allInnerTexts()
    check('Shoes ask their sizes (37 to 44, ready to change); the colours the owner wrote stay', sizes.map((s) => s.trim()).join(',') === '37,38,39,40,41,42,43,44' && colours.map((s) => s.trim()).join(',') === 'قاوەیی,ڕەش', `${sizes.join(',')} | ${colours.join(',')}`)
    await page.click('[data-qa=order-field][data-field=color]')
    check('A question can be left out (colour), and its choices go with it', (await page.getAttribute('[data-qa=order-field][data-field=color]', 'aria-checked')) === 'false' && (await count(page, '[data-qa=order-colors]')) === 0)
    await page.fill('[data-qa=order-product]', '')
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset.qa === 'order-product', null, { timeout: 2000 }).catch(() => {})
    check('The order form needs what is sold: not saved, its field takes the focus', (await page.evaluate(() => document.activeElement?.dataset.qa)) === 'order-product')
    await page.fill('[data-qa=order-product]', 'پێڵاوی وەرزشی')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    const card = await text(page, '[data-qa=template-card][data-template=t2]')
    check('Saved: the list says how many questions, and that the order form is on', card.includes('2 پرسیار') && card.includes('فۆڕمی داواکاری'), card.replace(/\s+/g, ' '))
    await page.waitForTimeout(300)
    const saved = (await stored(page))?.templates?.find((t) => t.id === 't2')
    check(
      'Kept as written: the questions (with their ids), the Arabic, the shoe sizes, no colour',
      saved?.topics?.length === 2 &&
        saved.topics.every((t) => /^t_[0-9a-f]{8}$/.test(t.id)) &&
        saved.topics[1].words.includes('مكانكم') &&
        saved.repliesAr?.[0] === 'شكراً لتعليقك، أرسلنا لك التفاصيل' &&
        saved.order?.category === 'shoes' &&
        !saved.order.fields.includes('color') &&
        saved.order.product === 'پێڵاوی وەرزشی',
      JSON.stringify(saved).slice(0, 200),
    )
    await page.click('[data-qa=template-card][data-template=t2] a >> nth=0')
    await page.locator('[data-qa=topics-section]').waitFor()
    check('Opened again: Arabic is on with its reply, both questions there', (await page.getAttribute('[data-qa=arabic-switch]', 'aria-checked')) === 'true' && (await count(page, '[data-qa=topic]')) === 2)
    const bad = unexpected(log)
    check('Template editor: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  /** What the design rules (the same as every screen's) find on the screen as it is now. */
  const designProblems = async (page, width, theme) => {
    const a = await page.evaluate(auditInPage, { minTarget: width < 1024 ? 40 : 32, palette: [...PALETTE[theme], ...PALETTE.shared], iconColors: ICON_COLORS[theme], contentIcons: CONTENT_ICONS })
    const offScale = Object.keys(a.typeScale).filter((k) => !TYPE_SCALE.has(k))
    return [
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
  }

  // Every page on the free plan (and, with `noOrders`, no orders yet): the app as such an account sees it.
  const freePlan = async (page, noOrders = false) => {
    await page.waitForTimeout(300)
    await page.evaluate(
      ({ key, noOrders }) => {
        const data = JSON.parse(localStorage.getItem(key))
        data.pages = data.pages.map((p) => (p.plan ? { ...p, plan: { ...p.plan, packageId: 'free' } } : p))
        localStorage.setItem(key, JSON.stringify(data))
        if (noOrders) localStorage.setItem('welambot.demo.orders.v1', '[]')
      },
      { key: DEMO, noOrders },
    )
    await page.reload()
  }
  // A plans' card as drawn: the shape of every empty place (components/ui, EmptyState): its mark (a lock) on
  // top in the middle, the title, one line under it, the button last (no list of points: one title and one
  // short line, never a stack of texts); the gaps between them, the sizes of the words, and what the words say.
  const lockOf = async (page, qa) => {
    await page.locator(`[data-qa=${qa}] [data-qa=empty-mark] svg[data-icon]`).first().waitFor({ timeout: 5000 }).catch(() => undefined)
    return page.evaluate((qa) => {
      const card = document.querySelector(`[data-qa=${qa}]`)
      if (!card) return null
      const art = card.querySelector(':scope > [data-qa=empty-mark]')
      const title = card.querySelector('h2')
      const body = card.querySelector('h2 + p')
      const button = card.querySelector(`[data-qa=${qa}-plans]`)
      const [c, i, t, b, n] = [card, art, title, body, button].map((el) => el.getBoundingClientRect())
      const middle = (r) => r.left + r.width / 2
      const lines = (el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))
      return {
        lists: card.querySelectorAll('ul, ol').length,
        lines: [lines(title), lines(body)],
        drawing: art.querySelector('svg[data-icon]')?.dataset.icon === 'lock',
        above: i.bottom <= t.top && Math.abs(middle(i) - middle(c)) <= 1 && Math.abs(middle(n) - middle(c)) <= 1,
        order: t.bottom <= b.top && b.bottom <= n.top,
        gaps: { artTitle: Math.round(t.top - i.bottom), titleBody: Math.round(b.top - t.bottom), bodyButton: Math.round(n.top - b.bottom) },
        inside: [i, t, b, n].every((r) => r.left >= c.left - 0.5 && r.right <= c.right + 0.5),
        sizes: [title, body].map((el) => parseFloat(getComputedStyle(el).fontSize)),
        href: button.getAttribute('href'),
        primary: button.className.includes('text-on-accent'),
        words: card.innerText,
      }
    }, qa)
  }
  const lockRight = (l) =>
    l !== null &&
    l.lists === 0 &&
    l.lines[0] === 1 &&
    l.lines[1] === 1 &&
    l.drawing &&
    l.above &&
    l.order &&
    l.inside &&
    l.gaps.artTitle === 16 &&
    l.gaps.titleBody === 4 &&
    l.gaps.bodyButton === 20 &&
    JSON.stringify(l.sizes) === '[16,14]' &&
    l.href === '/plans' &&
    !l.primary &&
    !l.words.includes('پارەدار')

  await step('Without a paid plan: what the plans add, and the way to them (template editor, Orders)', async () => {
    const { context, page } = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await freePlan(page)
    await go(page, '/templates/new', '[data-qa=template-form]')
    await page.locator('[data-qa=paid-lock]').waitFor()
    check(
      'The free plan: one card in place of questions, Arabic and the order form, with a link to the plans',
      (await count(page, '[data-qa=topics-section]')) === 0 && (await count(page, '[data-qa=arabic-switch]')) === 0 && (await page.getAttribute('[data-qa=paid-lock-plans]', 'href')) === '/plans',
    )
    const editor = await lockOf(page, 'paid-lock')
    check(
      'The editor’s card: the empty places’ shape (the lock mark on top, a one-line title, one short line, then the quiet button: the form’s save stays the one primary)',
      lockRight(editor) && editor.words.includes('بێبەرامبەر'),
      JSON.stringify(editor).slice(0, 220),
    )
    await go(page, '/orders', '[data-qa=orders-screen]')
    await page.locator('[data-qa=orders-list]').waitFor()
    check('Orders already there stay in view (the plan ended after they came)', (await count(page, '[data-qa=order-row]')) === 5)
    await freePlan(page, true)
    await page.locator('[data-qa=orders-lock]').waitFor()
    const orders = await lockOf(page, 'orders-lock')
    check(
      'No orders on the free plan: it says so in one line, one line on what a plan adds, and the button to the plans, in the empty places’ shape',
      lockRight(orders) && orders.words.includes('پلانی بێبەرامبەر داواکاریی نییە') && (await count(page, '[data-qa=empty-state]')) === 0,
      JSON.stringify(orders).slice(0, 220),
    )
    await page.click('[data-qa=orders-lock-plans]')
    await page.locator('[data-qa=plans-screen]').waitFor()
    check('Its button opens the plans', page.url().endsWith('/plans'))
    await context.close()
  })

  await step('The plans’ cards: balanced and within the design rules in every language, width and theme', async () => {
    const fails = []
    const combos = []
    for (const width of [320, 360, 390, 768, 1024, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
    for (const width of [390, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'dark' })
    for (const { width, lang, theme } of combos) {
      const { context, page } = await openPage({ width, lang, theme, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
      await freePlan(page, true)
      for (const [route, qa] of [
        ['/templates/new', 'paid-lock'],
        ['/orders', 'orders-lock'],
      ]) {
        await go(page, route, `[data-qa=${qa}]`)
        await settle(page)
        const label = `${qa} ${width}px ${lang} ${theme}`
        const lock = await lockOf(page, qa)
        if (!lockRight(lock)) fails.push(`${label}: ${JSON.stringify(lock).slice(0, 160)}`)
        const problems = await designProblems(page, width, theme)
        if (problems.length) fails.push(`${label}: ${problems.join(' | ')}`)
        if (width === 390 && theme === 'light') await shot(page, `plan-lock-${qa}-${lang}`, false)
      }
      await context.close()
    }
    check(`Both cards right in ${combos.length} widths, languages and themes: layout, sizes, contrast, colours, corners, icons, touch targets`, fails.length === 0, fails.slice(0, 3).join(' ‖ '))
  })

  await step('Orders: the menu’s count, the lists, a buyer’s details, statuses, deleting, Excel', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    const badge = await text(page, `${dialog('menu')} [data-qa=nav-item][href="/orders"] [data-qa=nav-count]`)
    check('The menu has Orders, with how many are new', badge.trim() === '2', badge)
    await page.click(`${dialog('menu')} [data-qa=nav-item][href="/orders"]`)
    await page.locator('[data-qa=orders-list]').waitFor()
    await waitClosed(page, 'menu')
    const filters = await page.$$eval('[data-qa=order-filter]', (els) => Object.fromEntries(els.map((e) => [e.dataset.filter, Number(e.innerText.replace(/[^\d]/g, ''))])))
    check('All the orders sent (the unfinished one apart), and a list for each status there is', (await count(page, '[data-qa=order-row]')) === 5 && filters.all === 5 && filters.received === 2 && filters.incomplete === 1, JSON.stringify(filters))
    await page.click('[data-qa=order-filter][data-filter=received]')
    await page.waitForURL('**/orders/received')
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=order-row]').length === 2)
    check('Each list has its own address (/orders/received)', true)
    await page.click('[data-qa=order-row] >> nth=0')
    await waitOpen(page, 'order')
    const call = await page.getAttribute(`${dialog('order')} [data-qa=order-call]`, 'href')
    const whatsapp = await page.getAttribute(`${dialog('order')} [data-qa=order-whatsapp]`, 'href')
    const details = await text(page, `${dialog('order')} [data-qa=order-details]`)
    check('An order: the buyer’s phone as people read it, one tap to call or WhatsApp, the address', call === 'tel:+9647501234567' && whatsapp === 'https://wa.me/9647501234567' && details.includes('0750 123 4567') && details.includes('گەڕەکی ئازادی'), `${call} ${whatsapp}`)
    await page.click(`${dialog('order')} [data-qa=order-set-status][data-status=approved]`)
    const told = await toastText(page)
    check('Approved: the buyer is told in Messenger (within its 24 hours), and it says so', told.includes('ئاگادار'), told)
    await page.waitForFunction(() => document.querySelector('[role=dialog][data-qa=order] [data-qa=order-status]')?.dataset.status === 'approved')
    await page.goBack()
    await waitClosed(page, 'order')
    check('Back closes the order and stays on the list', new URL(page.url()).pathname === '/orders/received')
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=order-row]').length === 1)
    check('…which no longer has it (it is approved now)', true)
    await page.click('[data-qa=menu-button]')
    await waitOpen(page, 'menu')
    check('The menu’s count follows: one new order left', (await text(page, `${dialog('menu')} [data-qa=nav-count]`)).trim() === '1')
    await page.keyboard.press('Escape')
    await waitClosed(page, 'menu')
    await page.click('[data-qa=order-filter][data-filter=incomplete]')
    // The unfinished one (not the list before it, still in view for a moment).
    await page.waitForFunction(() => location.pathname === '/orders/incomplete' && document.querySelectorAll('[data-qa=order-row]').length === 1 && document.querySelector('[data-qa=order-row][data-order=so_d6]'))
    check('Orders a buyer left unfinished are apart, with where they stopped', (await text(page, '[data-qa=order-row][data-order=so_d6]')).includes('شار'))
    await page.click('[data-qa=order-filter][data-filter=all]')
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=order-row]').length === 5)
    await page.click('[data-qa=order-row][data-order=so_d5]')
    await waitOpen(page, 'order')
    await page.click(`${dialog('order')} [data-qa=order-delete]`)
    await page.click(`${dialog('order')} [data-qa=order-delete-confirm]`)
    await waitClosed(page, 'order')
    check('Deleting asks first, then the order is gone', (await count(page, '[data-qa=order-row]')) === 4 && (await count(page, '[data-qa=order-row][data-order=so_d5]')) === 0)
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-qa=orders-export]')])
    check('The list downloads for the delivery company (the demo: a CSV; live: Excel)', /^welambot-orders-\d{4}-\d{2}-\d{2}\.csv$/.test(download.suggestedFilename()), download.suggestedFilename())
    await page.goBack()
    await page.locator('[data-qa=home]').waitFor()
    check('Lists do not pile up in history: back leaves Orders', true)
    const bad = unexpected(log)
    check('Orders: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  // A receipt's pixels where the app's colours must be: [x, y] in its picture → the colour there.
  const pixelsOf = (page, bytes, type, points) =>
    page.evaluate(
      async ({ data, type, points }) => {
        const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([raw], { type }))
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)])
      },
      { data: Buffer.from(bytes).toString('base64'), type, points },
    )
  const nearColour = (got, want, tolerance) => got.every((value, index) => Math.abs(value - want[index]) <= tolerance)
  /** The JPEG a receipt's PDF shows (its one picture). */
  const jpegOf = (pdf) => {
    const body = pdf.toString('latin1')
    const start = body.indexOf('stream\n', body.indexOf('/DCTDecode')) + 'stream\n'.length
    return pdf.subarray(start, body.indexOf('\nendstream', start))
  }

  await step('Orders: each order’s code, every answer, and its receipt (a PDF for the owner, a picture for the buyer)', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/orders', session: true, waitFor: '[data-qa=orders-list]' })
    const codes = await page.$$eval('[data-qa=order-row]', (rows) => rows.map((row) => row.querySelector('[data-qa=order-code]')?.textContent.trim()))
    check('Each order shows its short code (6 letters and digits, none that look alike)', codes.length === 5 && new Set(codes).size === 5 && codes.every((c) => /^#[2-9A-HJ-NP-Z]{6}$/.test(c)), codes.join(' '))
    await page.click('[data-qa=order-row][data-order=so_d2]')
    await waitOpen(page, 'order')
    const code = (await text(page, `${dialog('order')} [data-qa=order-code-value]`)).trim()
    check('Its details start with the code, to copy in one tap', code === 'M4XH82' && (await count(page, `${dialog('order')} [data-qa=order-code-copy]`)) === 1, code)
    const labels = await page.$$eval(`${dialog('order')} [data-qa=order-details] dt`, (els) => els.map((e) => e.textContent.trim()))
    check('Every question the form asked is in its details (colour, how many, the note)', ['ڕەنگ', 'دانە', 'تێبینی'].every((label) => labels.includes(label)), labels.join(', '))

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.click(`${dialog('order')} [data-qa=order-receipt][data-kind=pdf]`)])
    const pdfBytes = readFileSync(await pdf.path())
    const body = pdfBytes.toString('latin1')
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(body)
    check(
      'The PDF: one A5 page (148 mm wide, 210 mm or longer) with the receipt drawn sharp, named by its code',
      pdf.suggestedFilename() === 'welambot-M4XH82.pdf' && body.startsWith('%PDF-1.4') && /\/Count 1\b/.test(body) && Number(box?.[1]) === 419.53 && Number(box?.[2]) >= 595 && body.includes('/Width 1260') && body.trimEnd().endsWith('%%EOF') && pdfBytes.length < 1_500_000,
      `${pdf.suggestedFilename()} ${pdfBytes.length} bytes ${box?.[0]}`,
    )
    const [png] = await Promise.all([page.waitForEvent('download'), page.click(`${dialog('order')} [data-qa=order-receipt][data-kind=image]`)])
    const pngBytes = readFileSync(await png.path())
    const size = { width: pngBytes.readUInt32BE(16), height: pngBytes.readUInt32BE(20) }
    check('The picture: a PNG a phone’s width (1080 px), as Messenger shows it', png.suggestedFilename() === 'welambot-M4XH82.png' && pngBytes.readUInt32BE(0) === 0x89504e47 && size.width === 1080 && size.height >= 1500 && size.height <= 6000, JSON.stringify(size))
    // The picture: the app's canvas around the card, the white card, the tick's light blue circle. The PDF: the
    // blue band with Welambot, the white page, the summary's light grey.
    const picture = await pixelsOf(page, pngBytes, 'image/png', [[5, 5], [540, 303], [486, 438]])
    const page1 = await pixelsOf(page, jpegOf(pdfBytes), 'image/jpeg', [[30, 30], [30, 300], [600, 336]])
    check(
      'Both in the app’s colours: the picture’s canvas, card and tick; the PDF’s blue band, white page and grey summary',
      nearColour(picture[0], [246, 247, 249], 1) && nearColour(picture[1], [255, 255, 255], 1) && nearColour(picture[2], [237, 244, 255], 1) && nearColour(page1[0], [0, 90, 238], 8) && nearColour(page1[1], [255, 255, 255], 6) && nearColour(page1[2], [246, 247, 249], 6),
      JSON.stringify({ picture, pdf: page1 }),
    )

    // Approved with "tell the buyer" on (its buyer wrote within 24 hours): the news and the receipt go.
    await page.click(`${dialog('order')} [data-qa=order-set-status][data-status=approved]`)
    const told = await toastText(page)
    check('Approved, the buyer told: the message and the receipt as a PDF go to Messenger, it says so', told === 'کڕیار ئاگادار کرایەوە و پسووڵەکەی وەک PDF بۆ چوو', told)
    await page.goBack()
    await waitClosed(page, 'order')
    // A buyer whose 24 hours have passed.
    await page.click('[data-qa=order-row][data-order=so_d4]')
    await waitOpen(page, 'order')
    const closed = await text(page, `${dialog('order')} [data-qa=order-details]`)
    check(
      'Outside Messenger’s 24 hours, telling the buyer is still on: it says the message goes when they next write',
      !(await page.isDisabled(`${dialog('order')} [data-qa=order-notify]`)) && (await page.getAttribute(`${dialog('order')} [data-qa=order-notify]`, 'aria-checked')) === 'true' && closed.includes('هەر کاتێک کڕیار نامە بۆ پەیجەکە بنووسێت'),
    )
    await page.click(`${dialog('order')} [data-qa=order-set-status][data-status=delivered]`)
    // The approval's toast may still be showing: this change's own.
    const queuedToast = page.locator('[data-qa=toast]', { hasText: 'دۆخ گۆڕا' })
    await queuedToast.first().waitFor({ timeout: 4000 }).catch(() => {})
    const queued = (await queuedToast.count()) ? (await queuedToast.first().innerText()).trim() : await toastText(page)
    await page.locator(`${dialog('order')} [data-qa=order-waiting]`).waitFor({ timeout: 3000 }).catch(() => {})
    check('…changed: it says the buyer is told when they write, and the order shows a message waiting', queued === 'دۆخ گۆڕا؛ کاتێک کڕیار نامە بنووسێت ئاگادار دەکرێتەوە' && (await count(page, `${dialog('order')} [data-qa=order-waiting]`)) === 1, queued)
    const bad = unexpected(log)
    check('Codes and receipts: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()

    // In English and in the dark: the PDF in the owner's language, the picture in the buyer's (Kurdish); paper is
    // light in either theme.
    const dark = await openPage({ width: 1280, lang: 'en', theme: 'dark', colorScheme: 'dark', route: '/orders', session: true, waitFor: '[data-qa=orders-list]' })
    await dark.page.click('[data-qa=order-row][data-order=so_d1]')
    await waitOpen(dark.page, 'order')
    const [enPdf] = await Promise.all([dark.page.waitForEvent('download'), dark.page.click(`${dialog('order')} [data-qa=order-receipt][data-kind=pdf]`)])
    const [enPng] = await Promise.all([dark.page.waitForEvent('download'), dark.page.click(`${dialog('order')} [data-qa=order-receipt][data-kind=image]`)])
    const enPicture = await pixelsOf(dark.page, readFileSync(await enPng.path()), 'image/png', [[5, 5], [540, 303]])
    const enPage = await pixelsOf(dark.page, jpegOf(readFileSync(await enPdf.path())), 'image/jpeg', [[30, 30], [30, 300]])
    check(
      'The dark theme does not darken them (paper stays light), on a desktop they download as K7Q29P’s files',
      enPdf.suggestedFilename() === 'welambot-K7Q29P.pdf' && nearColour(enPicture[0], [246, 247, 249], 1) && nearColour(enPicture[1], [255, 255, 255], 1) && nearColour(enPage[0], [0, 90, 238], 8) && nearColour(enPage[1], [255, 255, 255], 6),
      JSON.stringify({ enPicture, enPage }),
    )
    await dark.context.close()
  })

  await step('The order form for each kind of shop: its own questions and ready answers, any other on request', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates/t2', session: true, waitFor: '[data-qa=template-form]' })
    await page.locator('[data-qa=order-section]').waitFor()
    const pick = async (category) => {
      await page.click('[data-qa=order-category-change]')
      await page.click(`[data-qa=order-category][data-category=${category}]`)
      return page.evaluate(() => ({
        fields: [...document.querySelectorAll('[data-qa=order-field]')].map((e) => `${e.dataset.field}${e.getAttribute('aria-checked') === 'true' ? '' : '-'}`).join(','),
        lists: Object.fromEntries([...document.querySelectorAll('[data-qa^=order-][data-qa$=s]')].filter((e) => e.querySelector('[data-qa=word]')).map((e) => [e.dataset.qa, [...e.querySelectorAll('[data-qa=word]')].map((w) => w.innerText.trim())])),
      }))
    }
    const cake = await pick('sweets')
    check(
      'A cake shop asks the flavour, the weight, when to deliver, what to write, a note; with ready answers for each',
      cake.fields === 'flavor,weight,date,message,notes' && cake.lists['order-flavors']?.length >= 3 && cake.lists['order-weights']?.length >= 3 && cake.lists['order-dates']?.length >= 2,
      JSON.stringify(cake).slice(0, 240),
    )
    await page.click('[data-qa=order-more-fields]')
    const all = await page.$$eval('[data-qa=order-field]', (els) => els.map((e) => `${e.dataset.field}${e.getAttribute('aria-checked') === 'true' ? '' : '-'}`).join(','))
    check('“More questions” offers every other question, off', all === 'model-,size-,age-,color-,flavor,weight,quantity-,date,message,notes', all)
    const phones = await pick('phones')
    check('A phone shop asks the model first, then the colour and how many', phones.fields.startsWith('model,color,quantity,notes'), phones.fields)
    const kids = await pick('kids')
    check('Children’s things ask the child’s age, with ready ages', kids.fields.startsWith('age,color,quantity,notes') && kids.lists['order-ages']?.length >= 3, JSON.stringify(kids).slice(0, 200))
    await page.fill('[data-qa=order-product]', 'جلی منداڵان')
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    await page.waitForTimeout(300)
    const saved = (await stored(page))?.templates?.find((t) => t.id === 't2')?.order
    check('Saved with its kind, questions and ready ages', saved?.category === 'kids' && saved.fields.join() === 'age,color,quantity,notes' && saved.ages.length >= 3, JSON.stringify(saved && { category: saved.category, fields: saved.fields, ages: saved.ages }))
    const bad = unexpected(log)
    check('Kinds of shop: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('The order form and an order’s details follow the design rules (languages, widths, themes)', async () => {
    const fails = []
    const combos = []
    for (const width of [320, 390, 768, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
    for (const lang of LANGS) combos.push({ width: 390, lang, theme: 'dark' })
    for (const { width, lang, theme } of combos) {
      const { context, page } = await openPage({ width, lang, theme, colorScheme: theme, route: '/templates/t2', session: true, waitFor: '[data-qa=template-form]' })
      const label = `${width}px ${lang} ${theme}`
      await page.locator('[data-qa=order-section]').waitFor()
      await page.click('[data-qa=order-category-change]')
      await page.locator('[data-qa=order-categories]').scrollIntoViewIfNeeded()
      await settle(page)
      for (const problem of await designProblems(page, width, theme)) fails.push(`editor ${label}: ${problem}`)
      await go(page, '/orders', '[data-qa=orders-list]')
      await page.click('[data-qa=order-row][data-order=so_d2]')
      await waitOpen(page, 'order')
      await settle(page)
      for (const problem of await designProblems(page, width, theme)) fails.push(`order ${label}: ${problem}`)
      if (width === 390 && theme === 'light') await shot(page, `order-details-${lang}`, false)
      await context.close()
    }
    check(`Kinds of shop and an order’s details right in ${combos.length} combinations: sizes, colours, corners, icons, touch targets`, fails.length === 0, fails.slice(0, 3).join(' ‖ '))
  })

  await step('Orders for an Instagram account, and for a page with no paid plan', async () => {
    const instagram = await openPage({ width: 390, route: '/orders', session: true, pageId: 'p4', waitFor: '[data-qa=orders-screen]' })
    await instagram.page.locator('[data-qa=empty-state]').waitFor()
    check('Instagram: orders are for Facebook pages (Messenger), it says', (await text(instagram.page, '[data-qa=empty-state]')).includes('فەیسبووک'))
    await instagram.context.close()
    const free = await openPage({ width: 390, route: '/orders', session: true, pageId: 'p2', waitFor: '[data-qa=orders-screen]' })
    await free.page.locator('[data-qa=orders-lock]').waitFor()
    check(
      'A page with no paid plan: orders are not on the free plan, with the way to the plans',
      (await free.page.getAttribute('[data-qa=orders-lock-plans]', 'href')) === '/plans' && (await text(free.page, '[data-qa=orders-lock] h2')) === 'پلانی بێبەرامبەر داواکاریی نییە',
    )
    await free.context.close()
  })

  await step('Statistics: what the comments asked, in all and per post', async () => {
    const { context, page } = await openPage({ width: 390, route: '/stats', session: true, waitFor: '[data-qa=stats-asked]' })
    const rows = await page.$$eval('[data-qa=asked-row]', (els) => els.map((e) => e.dataset.key))
    check('The questions the comments asked (price) and how many asked to order', rows.includes('price') && rows.includes('orders'), rows.join(','))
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
  await step('Profile: 16px under the title; cards 12px apart', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=account-card]' })
    const gaps = await page.evaluate(() => {
      const title = document.getElementById('screen-title').closest('div.mb-4').getBoundingClientRect()
      const cards = [...document.querySelectorAll('[data-qa=profile-screen] section[data-qa$=-card]')].map((card) => card.getBoundingClientRect())
      return { title: Math.round(cards[0].top - title.bottom), between: cards.slice(1).map((card, i) => Math.round(card.top - cards[i].bottom)) }
    })
    check('Spacing: 16px under the title, 12px between cards', gaps.title === 16 && gaps.between.every((gap) => gap === 12), JSON.stringify(gaps))
    await context.close()
  })

  await step('The Meta account in one card: every page with its state; one that cannot answer says why', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=account-card]' })
    const rows = () =>
      page.evaluate(() => ({
        status: document.querySelector('[data-qa=meta-status]')?.innerText.trim(),
        pages: [...document.querySelectorAll('[data-qa=meta-page]')].map((row) => ({ id: row.dataset.page, state: row.dataset.state, text: row.innerText.replace(/\s+/g, ' ').trim(), reconnect: row.querySelectorAll('[data-qa=page-reconnect]').length })),
        footer: ['profile-add-page', 'logout'].every((name) => document.querySelector(`[data-qa=account-card] [data-qa=${name}]`)),
        // The card's foot is the card's own surface (a tinted one would run into the page behind it).
        foot: getComputedStyle(document.querySelector('[data-qa=logout]').parentElement).backgroundColor,
      }))
    const all = await rows()
    check(
      'Connected: the card says so, lists the account’s four pages (each connected, none asking to connect again), and ends with connecting more and signing out',
      all.status === 'بەستراوە' && all.pages.length === 4 && all.pages.every((row) => row.state === 'connected' && row.reconnect === 0) && all.footer && all.foot === 'rgba(0, 0, 0, 0)',
      JSON.stringify(all).slice(0, 260),
    )
    // One page lost its connection (the owner removed it in Facebook's window, say).
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('welambot.demo.v5'))
      data.pages = data.pages.map((item) => (item.id === 'p2' ? { ...item, connected: false } : item))
      localStorage.setItem('welambot.demo.v5', JSON.stringify(data))
    })
    await page.reload()
    await page.locator('[data-qa=account-card]').waitFor()
    const one = await rows()
    const lost = one.pages.find((row) => row.id === 'p2')
    check(
      'A page that cannot answer: the card asks for attention, its row says “not connected” in a word and offers the one button that connects it again; the others stay as they were',
      one.status !== all.status && lost?.state === 'attention' && lost.text.includes('نەبەستراوەتەوە') && lost.reconnect === 1 && one.pages.filter((row) => row.state === 'connected').length === 3,
      JSON.stringify(one).slice(0, 260),
    )
    const bad = unexpected(log)
    check('The Meta card: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Devices: this one marked; one or all others signed out; the history of each', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=device]' })
    const devices = await page.evaluate(() => [...document.querySelectorAll('[data-qa=device]')].map((row) => ({ current: row.dataset.current, text: row.innerText.replace(/\s+/g, ' ') })))
    check('Every signed-in device with its name, kind, last activity and hidden address; this one marked', devices.length === 3 && devices.filter((d) => d.current === 'true').length === 1 && devices[0].current === 'true' && devices.every((d) => /•/.test(d.text)), JSON.stringify(devices).slice(0, 200))
    await page.selectOption('[data-qa=activity-device]', 'd2')
    const filtered = await page.evaluate(() => [...document.querySelectorAll('[data-qa=activity-item]')].map((item) => item.innerText.replace(/\s+/g, ' ')))
    check('The history of one device: only what was done on it', filtered.length === 1 && filtered[0].includes('Safari'), filtered.join(' | '))
    await page.selectOption('[data-qa=activity-device]', 'all')
    await page.click('[data-qa=device-sign-out] >> nth=0')
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=device]').length === 2)
    check('One other device signed out', (await count(page, '[data-qa=device]')) === 2)
    await page.click('[data-qa=devices-sign-out-others]')
    check('All others: asked once more, in place', (await count(page, '[data-qa=devices-confirm]')) === 1)
    await page.click('[data-qa=devices-confirm-yes]')
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=device]').length === 1)
    const after = await page.evaluate(() => ({ current: document.querySelector('[data-qa=device]')?.dataset.current, button: Boolean(document.querySelector('[data-qa=devices-sign-out-others]')), latest: document.querySelector('[data-qa=activity-item]')?.dataset.action }))
    check('Only this device stays; the history records it', after.current === 'true' && !after.button && after.latest === 'devices.signed_out_others', JSON.stringify(after))
    const bad = unexpected(log)
    check('Devices: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Clearing the cache keeps the sign-in, settings and data; only cached copies go', async () => {
    const { context, page, log } = await openPage({ width: 390, theme: 'dark', route: '/profile', session: true, waitFor: '[data-qa=cache-card]' })
    const before = await page.evaluate(() => ({ packages: localStorage.getItem('welambot.packages.v2') !== null, demo: localStorage.getItem('welambot.demo.v5') !== null, settings: localStorage.getItem('welambot.settings') }))
    const reset = page.waitForResponse((response) => response.url().endsWith('/cache-reset.txt'))
    const reloaded = page.waitForEvent('load')
    await page.click('[data-qa=clear-cache]')
    const answer = await reset
    await reloaded
    await page.locator('[data-qa=profile-screen]').waitFor()
    const after = await page.evaluate(() => ({ packages: localStorage.getItem('welambot.packages.v2') !== null, demo: localStorage.getItem('welambot.demo.v5') !== null, settings: localStorage.getItem('welambot.settings'), dark: document.documentElement.classList.contains('dark'), signedIn: Boolean(document.querySelector('[data-qa=account-card]')) }))
    const headers = await answer.allHeaders()
    check('The site is asked to drop its cache (Clear-Site-Data: "cache")', headers['clear-site-data'] === '"cache"', headers['clear-site-data'])
    check('After the reload: still signed in, same settings (dark), the data kept', after.signedIn && after.dark && after.demo && after.settings === before.settings && before.demo, JSON.stringify({ before, after }))
    const bad = unexpected(log)
    check('Clearing the cache: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Language and theme', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-screen]' })
    await page.click('[data-qa=reconnect]')
    check('Reconnect Facebook confirms with a message', (await toastText(page)).length > 0)
    await page.click('label:has(input[name=language][value=en])')
    await page.waitForFunction(() => document.documentElement.lang === 'en')
    check('English: text and left-to-right', (await text(page, 'h1')) === 'Profile' && (await page.getAttribute('html', 'dir')) === 'ltr')
    await page.click('label:has(input[name=language][value=ar])')
    await page.waitForFunction(() => document.documentElement.lang === 'ar')
    check('Arabic: text and right-to-left', (await page.getAttribute('html', 'dir')) === 'rtl' && (await text(page, 'h1')) !== 'Profile')
    await page.click('label:has(input[name=theme][value=dark])')
    const dark = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), bg: getComputedStyle(document.body).backgroundColor, meta: document.querySelector('meta[name=theme-color]').content }))
    check('Dark theme: colours and the phone’s status bar colour change', dark.dark && dark.bg === 'rgb(11, 17, 27)' && dark.meta === '#0b111b', JSON.stringify(dark))
    await page.reload()
    await page.locator('[data-qa=profile-screen]').waitFor()
    const kept = await page.evaluate(() => ({ lang: document.documentElement.lang, dark: document.documentElement.classList.contains('dark') }))
    check('Language and theme are kept after reload', kept.lang === 'ar' && kept.dark, JSON.stringify(kept))
    await page.click('label:has(input[name=theme][value=system])')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
    check('System theme follows the phone’s setting live', true)
    await context.close()
  })

  await step('No flash of the wrong theme', async () => {
    const { context, page } = await openPage({ width: 390, route: '/', theme: 'dark' })
    await context.route('**/assets/*.js', (route) => route.abort())
    await page.reload()
    const early = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), meta: document.querySelector('meta[name=theme-color]').content }))
    check('Saved dark theme applies before the app code loads', early.dark && early.meta === '#0b111b', JSON.stringify(early))
    await context.close()
  })

  await step('Plan transfer', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-screen]' })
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
    const disabled = await page.isDisabled('[data-qa=transfer-open]')
    check('Moved: a message confirms it and this page has nothing left to move', toast.includes('لانا') && disabled, toast)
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
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, pageId: 'p2', waitFor: '[data-qa=profile-screen]' })
    const card = await text(page, '[data-qa=transfer-card]')
    check('Free plan: the button is off and the reason is shown', (await page.isDisabled('[data-qa=transfer-open]')) && card.includes('بێبەرامبەر'), card.replace(/\s+/g, ' ').slice(0, 80))
    await context.close()
  })

  await step('Turn off every post', async () => {
    const { context, page } = await openPage({ width: 390, route: '/profile', session: true, waitFor: '[data-qa=profile-screen]' })
    const ms = await tapTime(page, () => page.click('[data-qa=deactivate-all]'), { selector: '[data-qa=toast-action]' })
    const toast = await page.locator('[data-qa=toast]').last().innerText()
    const off = await page.isDisabled('[data-qa=deactivate-all]')
    // 7 live posts and reels, plus a scheduled post that is set to start.
    check('One click turns off all 8 posts and reels, with Undo in the message', toast.includes('8') && off && (await count(page, '[role=dialog]')) === 0, `${toast.replace(/\s+/g, ' ')} · ${ms} ms`)
    await page.click('[data-qa=toast-action]')
    await page.waitForFunction(() => !document.querySelector('[data-qa=deactivate-all]').disabled)
    const back = await page.locator('[data-qa=toast]').last().innerText()
    const body = await text(page, '[data-qa=deactivate-card]')
    check('Undo turns the same 8 back on', back.includes('8') && body.includes('8'), back)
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
      check(`${width}px: the bell shows 4 unread (badge and spoken label)`, (await text(page, '[data-qa=bell] [data-qa=badge]')) === '4' && label.includes('4'), label)
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      const order = (await text(page, `${dialog('notifications')} [data-qa=notification] >> nth=1`)).replace(/\s+/g, ' ')
      check(
        `${width}px: a buyer’s new order is a notice: who, to which page, what, and its code`,
        ['داواکارییەکی نوێ', 'سارا', 'دوکانی ئاراس', 'جانتای چەرمی دەستکرد', 'K7Q29P'].every((part) => order.includes(part)),
        order.slice(0, 160),
      )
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
      const name = await page.evaluate(() => document.querySelector('[data-qa=plan-card]').innerText)
      check(`${width}px: a plan notice opens that page’s plans and closes the panel`, clean(s) && name.includes('ڕووناک'), name.replace(/\s+/g, ' ').slice(0, 60))
      await context.close()
    })
  }

  await step('A new order’s notice opens that page’s orders', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true, pageId: 'p2' })
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    await page.click(`${dialog('notifications')} [data-qa=notification] >> nth=1`)
    await page.locator('[data-qa=orders-list]').waitFor()
    await waitClosed(page, 'notifications')
    const where = await page.evaluate(() => ({ path: location.pathname, page: document.querySelector('[data-qa=orders-screen]')?.innerText.includes('K7Q29P') }))
    check('From another page: it switches to the order’s page and opens Orders, the order in the list', where.path === '/orders' && where.page && clean(await overlayState(page)), JSON.stringify(where))
    const bell = await page.getAttribute('[data-qa=bell]', 'aria-label')
    check('…and that notice is read (the bell counts one less)', bell.includes('3'), bell)
    const bad = unexpected(log)
    check('New-order notice: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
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
      await page.waitForTimeout(300)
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
      check(`${lang}: the menu slides in from the start edge with the logo, page, sections and account`, fromStart && info.logo && info.items.length === 8 && info.current === '/home' && info.account.includes('ئاراس'), JSON.stringify(info).slice(0, 140))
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

  await step('Phones: the page’s new orders are counted on the menu button', async () => {
    const shop = await openPage({ width: 390, route: '/home', session: true })
    const button = await shop.page.evaluate(() => {
      const b = document.querySelector('[data-qa=menu-button]')
      return { badge: b.querySelector('[data-qa=badge]')?.textContent, label: b.getAttribute('aria-label') }
    })
    check('Two new orders: “2” on the menu button, and its name says so', button.badge === '2' && button.label === 'کردنەوەی مینیو، 2 داواکاریی نوێ', JSON.stringify(button))
    await shop.context.close()
    const cafe = await openPage({ width: 390, route: '/home', session: true, pageId: 'p2' })
    const none = await cafe.page.evaluate(() => ({ badge: document.querySelectorAll('[data-qa=menu-button] [data-qa=badge]').length, label: document.querySelector('[data-qa=menu-button]').getAttribute('aria-label') }))
    check('A page with none: no count, the button’s usual name', none.badge === 0 && none.label === 'کردنەوەی مینیو', JSON.stringify(none))
    await cafe.context.close()
  })

  for (const [where, width] of [
    ['sidebar', 1280],
    ['menu', 390],
  ]) {
    await step(`A short screen: the ${where}’s middle scrolls, the logo and the account stay`, async () => {
      const { context, page } = await openPage({ width, height: 560, route: '/home', session: true })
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
    { qa: 'transfer', route: '/profile', open: (p) => p.click('[data-qa=transfer-open]'), trigger: 'transfer-open' },
    { qa: 'confirm', route: '/profile', open: (p) => p.click('[data-qa=logout]'), trigger: 'logout' },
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
      }
      for (const [how, close] of Object.entries(closers)) {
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

  await step('Moving between screens: the one that leaves and the one that opens', async () => {
    // Watches for the still copy of a leaving screen (components/ScreenFrame.tsx): what it is as it arrives,
    // where everything that was in sight stands in it, and when it goes.
    const watch = (page) =>
      page.evaluate(() => {
        window.__copies = []
        new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof HTMLElement) || !node.classList.contains('wb-leaving')) continue
              const seen = window.__seen ?? []
              let missing = 0
              let moved = 0
              for (const { path, box } of seen) {
                let el = node
                for (const i of path) el = el?.children[i]
                if (!el) {
                  missing += 1
                  continue
                }
                const r = el.getBoundingClientRect()
                if (Math.abs(r.left - box[0]) > 0.5 || Math.abs(r.top - box[1]) > 0.5 || Math.abs(r.width - box[2]) > 0.5 || Math.abs(r.height - box[3]) > 0.5) moved += 1
              }
              window.__copies.push({
                at: performance.now(),
                outside: node.parentElement === document.body && !document.getElementById('root').contains(node),
                silent: node.getAttribute('aria-hidden') === 'true' && node.inert === true,
                named: [...node.querySelectorAll('[id], [data-qa], [name]')].filter((el) => el.hasAttribute('data-qa') || el.hasAttribute('name') || !el.closest('svg')).length,
                media: node.querySelectorAll('audio, video, iframe').length,
                elements: node.getElementsByTagName('*').length,
                nav: document.documentElement.dataset.nav,
                slide: node.getAnimations()[0]?.effect?.getKeyframes().at(-1)?.transform ?? null,
                seen: seen.length,
                missing,
                moved,
                gone: null,
              })
            }
            for (const node of record.removedNodes) {
              const last = window.__copies.at(-1)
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
    const copies = (page) => page.evaluate(() => window.__copies)
    const atRest = (page) =>
      page.evaluate(() => {
        const style = getComputedStyle(document.querySelector('main .animate-screen-in'))
        return { copies: document.querySelectorAll('.wb-leaving').length, opacity: style.opacity, transform: style.transform }
      })

    // A computer: the sidebar is beside the page, nothing covers it.
    const desk = await openPage({ width: 1280, route: '/home', session: true })
    await watch(desk.page)
    // At rest first: a screen that is still sliding in is copied where it is, not where it will stand.
    await settle(desk.page)
    await note(desk.page)
    await desk.page.click('[data-qa=sidebar] [data-qa=nav-item][href="/posts"]')
    await desk.page.locator('[data-qa=posts-screen]').waitFor()
    let made = await copies(desk.page)
    const first = made[0]
    check('A screen that leaves stays for a moment as a still copy, outside the app, silent to screen readers and to taps', made.length === 1 && first.outside && first.silent, JSON.stringify(made.map((c) => ({ outside: c.outside, silent: c.silent }))))
    check('…with no ids, test names or field names of its own, and nothing that plays', first?.named === 0 && first?.media === 0, `${first?.named} named, ${first?.media} that play`)
    check('…and everything that was in sight stands exactly where it stood', first?.seen > 20 && first?.missing === 0 && first?.moved === 0, `${first?.seen} in sight, ${first?.missing} missing, ${first?.moved} moved`)
    check('Forward, the copy slides towards the start of the line (in Kurdish: to the right)', first?.nav === 'forward' && first?.slide === 'translateX(12px)', `${first?.nav}, ${first?.slide}`)
    await desk.page.waitForTimeout(450)
    made = await copies(desk.page)
    let rest = await atRest(desk.page)
    check('The copy is gone within a quarter of a second and the new screen stands at rest', made[0]?.gone !== null && made[0].gone - made[0].at <= 300 && rest.copies === 0 && rest.opacity === '1' && rest.transform === 'none', `${round((made[0]?.gone ?? 0) - (made[0]?.at ?? 0), 0)} ms, ${JSON.stringify(rest)}`)
    await note(desk.page)
    await desk.page.goBack()
    await desk.page.locator('[data-qa=home]').waitFor()
    made = await copies(desk.page)
    check('Back, the two move the other way', made.length === 2 && made[1].nav === 'back' && made[1].slide === 'translateX(-12px)' && made[1].missing === 0 && made[1].moved === 0, JSON.stringify(made.slice(1).map((c) => ({ nav: c.nav, slide: c.slide, missing: c.missing, moved: c.moved }))))
    await desk.page.waitForTimeout(450)
    await desk.page.emulateMedia({ reducedMotion: 'reduce' })
    await desk.page.click('[data-qa=sidebar] [data-qa=nav-item][href="/posts"]')
    await desk.page.locator('[data-qa=posts-screen]').waitFor()
    made = await copies(desk.page)
    const still = await desk.page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('main .animate-screen-in'))
      return { animation: style.animationName, opacity: style.opacity }
    })
    check('With reduced motion no copy is made and the new screen is simply there', made.length === 2 && still.animation === 'none' && still.opacity === '1', `${made.length - 2} made, ${JSON.stringify(still)}`)
    await desk.context.close()

    // A phone: screens are reached from the menu, which darkens and covers the page.
    const phone = await openPage({ width: 390, route: '/home', session: true })
    await watch(phone.page)
    await phone.page.click('[data-qa=menu-button]')
    await waitOpen(phone.page, 'menu')
    await phone.page.click(`${dialog('menu')} [data-qa=nav-item][href="/posts"]`)
    await phone.page.locator('[data-qa=posts-screen]').waitFor()
    await waitClosed(phone.page, 'menu')
    made = await copies(phone.page)
    check('Behind the menu, a sheet or a dialog (the page is darkened and mostly covered) no copy is made: the new screen just opens', made.length === 0, `${made.length} made`)
    await phone.page.waitForTimeout(350)
    await phone.page.evaluate(() => window.scrollTo(0, 500))
    await phone.page.waitForTimeout(150)
    await settle(phone.page)
    const long = await note(phone.page)
    await phone.page.goBack()
    await phone.page.locator('[data-qa=home]').waitFor()
    made = await copies(phone.page)
    const cut = made[0]
    check('Of a screen longer than the window, only what is in sight is copied (the rest as empty boxes of its size), and it stands exactly where it stood', made.length === 1 && long.height > long.window * 1.5 && cut.elements < long.elements * 0.8 && cut.seen > 20 && cut.missing === 0 && cut.moved === 0, `${cut?.elements} of ${long.elements} elements (${long.height}px screen, ${long.window}px window); ${cut?.seen} in sight, ${cut?.missing} missing, ${cut?.moved} moved`)
    await phone.page.waitForTimeout(450)
    rest = await atRest(phone.page)
    check('…and it too is gone at once', rest.copies === 0 && rest.opacity === '1', JSON.stringify(rest))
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
    const result = { 'menu opening': open, 'menu closing': close, 'sheet opening': sheetOpen, 'sheet closing': sheetClose, 'scrolling home': scroll, 'scrolling posts': posts }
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
