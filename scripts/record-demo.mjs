// Records the landing page's demo clips from the real app: CDP screencast frames at 2x pixels,
// joined by ffmpeg into silent looping H.264 MP4s, plus a WebP poster of the first frame.
// Usage: npm run build:qa && npm run record:demo [-- hero|step-1|step-2|step-3]
// Needs ffmpeg on PATH. Locally you can point it at an installed Chrome with CHROME_PATH=/path/to/chrome.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const OUT = path.join(ROOT, 'public/media')
const WORK = path.join(tmpdir(), 'welambot-recordings')
const ONLY = process.argv[2] // optional: one clip name, e.g. hero
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/ is missing. Run `npm run build:qa` first.')
  process.exit(1)
}
mkdirSync(OUT, { recursive: true })

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4' }
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  let file = path.join(DIST, decodeURIComponent(url.pathname))
  const isFile = path.extname(url.pathname) !== ''
  if (!file.startsWith(DIST) || (isFile && !existsSync(file))) return res.writeHead(404).end()
  if (!isFile || statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const BASE = `http://127.0.0.1:${server.address().port}`
// Real 2x device pixels: emulated scale alone gives 1x screencast frames.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--force-device-scale-factor=2'] })
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

// A soft blue ring where the finger lands, so viewers can follow the taps.
function touchRipple() {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const size = 44
      const dot = document.createElement('div')
      Object.assign(dot.style, {
        position: 'fixed', left: `${e.clientX - size / 2}px`, top: `${e.clientY - size / 2}px`, width: `${size}px`, height: `${size}px`,
        borderRadius: '50%', background: 'rgba(8,102,255,0.22)', border: '2px solid rgba(8,102,255,0.6)', pointerEvents: 'none', zIndex: '2147483647',
      })
      document.documentElement.appendChild(dot)
      dot.animate([{ transform: 'scale(0.6)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 560, easing: 'cubic-bezier(0.2,0.8,0.2,1)' }).finished.then(() => dot.remove())
    },
    true,
  )
}

async function newPage(lang, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US', bypassCSP: true })
  await context.addInitScript((lang) => {
    if (sessionStorage.getItem('rec-seeded')) return
    localStorage.clear()
    localStorage.setItem('welambot.settings', JSON.stringify({ lang, theme: 'light', sidebarCollapsed: false }))
    sessionStorage.setItem('rec-seeded', '1')
  }, lang)
  await context.addInitScript(touchRipple)
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  return { context, page }
}

async function ready(page) {
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

async function signIn(page) {
  await page.goto(`${BASE}/login`)
  await ready(page)
  await page.locator('[data-qa=facebook-login]').click()
  await page.locator('[data-qa=select-page-option][data-page=p1]').click()
  await page.locator('[data-qa=home]').waitFor()
  await ready(page)
}

async function record(page, name, run) {
  const dir = `${WORK}/${name}`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const frames = []
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`
    writeFileSync(`${dir}/${file}`, Buffer.from(data, 'base64'))
    frames.push({ file, t: metadata.timestamp })
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  const size = page.viewportSize()
  // Device pixels (2x), so the clips stay sharp on phones and retina screens.
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1, maxWidth: size.width * 2, maxHeight: size.height * 2 })
  // Nudge one paint so the first frame arrives at once.
  await page.evaluate(() => document.body.style.setProperty('--rec', '1'))
  await pause(150)
  await run()
  const end = Date.now() / 1000
  await cdp.send('Page.stopScreencast')
  await pause(100)
  if (frames.length < 2) throw new Error(`${name}: only ${frames.length} frames`)
  let list = 'ffconcat version 1.0\n'
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : end
    list += `file '${f.file}'\nduration ${Math.max(0.001, next - f.t).toFixed(4)}\n`
  })
  list += `file '${frames[frames.length - 1].file}'\n`
  writeFileSync(`${dir}/list.txt`, list)
  const mp4 = `${OUT}/${name}.mp4`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`,
    '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-profile:v', 'high',
    '-movflags', '+faststart', '-an', mp4])
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/${frames[0].file}`, '-c:v', 'libwebp', '-quality', '82', `${OUT}/${name}.webp`])
  const duration = (end - frames[0].t).toFixed(1)
  console.log(`${name}: ${frames.length} frames, ${duration}s, ${(statSync(mp4).size / 1024).toFixed(0)} KB mp4, ${(statSync(`${OUT}/${name}.webp`).size / 1024).toFixed(0)} KB poster`)
}

const TEXT = {
  ckb: { name: 'نرخی کاڵاکان', replies: ['سوپاس، نرخەکەمان لە نامەدا بۆ ناردیت', 'زۆر سوپاس، سەیری نامەکانت بکە'], dm: 'سڵاو، نرخ و قەبارەکان لێرەن' },
  ar: { name: 'أسعار المنتجات', replies: ['شكراً لك، أرسلنا السعر في رسالة خاصة', 'شكراً جزيلاً، تفقد رسائلك'], dm: 'مرحباً، إليك الأسعار والمقاسات' },
  en: { name: 'Product prices', replies: ['Thanks! We sent you the price in a message', 'Thank you, please check your messages'], dm: 'Hi! Here are the prices and sizes' },
}

async function smoothScrollBy(page, dy, ms = 700) {
  await page.evaluate(
    ({ dy, ms }) =>
      new Promise((resolve) => {
        const from = window.scrollY
        const start = performance.now()
        const ease = (x) => 1 - Math.pow(1 - x, 3)
        const step = (now) => {
          const p = Math.min(1, (now - start) / ms)
          window.scrollTo(0, from + dy * ease(p))
          if (p < 1) requestAnimationFrame(step)
          else resolve()
        }
        requestAnimationFrame(step)
      }),
    { dy, ms },
  )
}

const CLIPS = {
  // Home: turn on a post that has no template yet, pick one in the sheet, like its comments.
  async hero(lang) {
    const { context, page } = await newPage(lang, 390, 760)
    await signIn(page)
    await pause(300)
    await record(page, `hero-${lang}`, async () => {
      await pause(1000)
      const card = page.locator('[data-qa=post-card][data-post="p1-post-3"]')
      const box = await card.boundingBox()
      await smoothScrollBy(page, Math.max(0, box.y - 120), 900)
      await pause(700)
      await card.locator('[data-qa=post-switch]').tap()
      await page.locator('[data-qa=reply][data-state=open]').waitFor()
      await pause(1100)
      await page.locator('[data-qa=template-option][data-template=t1]').tap()
      await pause(800)
      await page.locator('[data-qa=reply-save]').tap()
      await page.locator('[data-qa=reply]').waitFor({ state: 'detached' })
      await pause(900)
      await card.locator('[data-qa=auto-like]').tap()
      await pause(1500)
      await smoothScrollBy(page, -(await page.evaluate(() => window.scrollY)), 900)
      await pause(900)
    })
    await context.close()
  },
  // Step 1: sign in with Facebook, choose the page.
  async 'step-1'(lang) {
    const { context, page } = await newPage(lang, 390, 520)
    await page.goto(`${BASE}/login`)
    await ready(page)
    await record(page, `step-1-${lang}`, async () => {
      await pause(1000)
      await page.locator('[data-qa=facebook-login]').tap()
      await page.locator('[data-qa=select-page-option]').first().waitFor()
      await pause(1200)
      await page.locator('[data-qa=select-page-option][data-page=p1]').tap()
      await page.locator('[data-qa=home]').waitFor()
      await pause(1800)
    })
    await context.close()
  },
  // Step 2: a template with random replies and a private message.
  async 'step-2'(lang) {
    const { context, page } = await newPage(lang, 390, 520)
    await signIn(page)
    await page.locator('[data-qa=menu-button]').click()
    await page.locator('[data-qa=menu][data-state=open]').waitFor()
    await page.locator('[data-qa=nav-item][href="/templates"]').click()
    await page.locator('[data-qa=template-new]').click()
    await page.locator('[data-qa=template-form]').waitFor()
    await ready(page)
    await pause(400)
    const text = TEXT[lang]
    await record(page, `step-2-${lang}`, async () => {
      await pause(800)
      await page.locator('[data-qa=template-name]').tap()
      await page.keyboard.type(text.name, { delay: 55 })
      await pause(400)
      await page.locator('[data-qa=reply-text]').first().tap()
      await page.keyboard.type(text.replies[0], { delay: 40 })
      await pause(350)
      await page.locator('[data-qa=add-reply]').tap()
      await pause(250)
      await page.keyboard.type(text.replies[1], { delay: 40 })
      await pause(400)
      const dm = page.locator('[data-qa=dm-switch]')
      const box = await dm.boundingBox()
      await smoothScrollBy(page, Math.max(0, box.y - 200), 700)
      await pause(300)
      await dm.tap()
      await pause(450)
      await page.locator('[data-qa=dm-text]').tap()
      await page.keyboard.type(text.dm, { delay: 40 })
      await pause(800)
      // End on the preview: the comment, the tagged reply and the private message the customer gets.
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      const preview = await page.locator('[data-qa=reply-preview]').boundingBox()
      await smoothScrollBy(page, Math.max(0, preview.y - 70), 1000)
      await pause(2400)
    })
    await context.close()
  },
  // Step 3: one tap turns a post on, one tap likes its comments.
  async 'step-3'(lang) {
    const { context, page } = await newPage(lang, 390, 520)
    await signIn(page)
    // Give the post a template first, without turning it on.
    const card = page.locator('[data-qa=post-card][data-post="p1-post-3"]')
    await card.locator('[data-qa=reply-button]').click()
    await page.locator('[data-qa=reply][data-state=open]').waitFor()
    await page.locator('[data-qa=template-option][data-template=t2]').click()
    await page.locator('[data-qa=reply-save]').click()
    await page.locator('[data-qa=reply]').waitFor({ state: 'detached' })
    await pause(3500) // let the toast go
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await ready(page)
    await pause(300)
    await record(page, `step-3-${lang}`, async () => {
      await pause(1100)
      await card.locator('[data-qa=post-switch]').tap()
      await pause(900)
      await card.locator('[data-qa=auto-like]').tap()
      await pause(1900)
    })
    await context.close()
  },
}

for (const [name, clip] of Object.entries(CLIPS)) {
  if (ONLY && ONLY !== name) continue
  for (const lang of ['ckb', 'ar', 'en']) await clip(lang)
}
await browser.close()
server.close()
