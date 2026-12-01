// The published site in a real browser (welambot.com), on a desktop and a phone: the landing page, then the admin
// console signed in as the super admin (ADMIN_EMAIL, ADMIN_PASSWORD from GitHub's secrets): every section must
// open with its data, read only (nothing is changed), then sign out. Each result is an annotation on the run.
import { chromium } from 'playwright'

const SITE = 'https://welambot.com'
const SECTIONS = ['overview', 'accounts', 'pages', 'shop', 'orders', 'sales', 'packages', 'notices', 'app', 'backups', 'logs', 'me']
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env
/** none | backup | backup-and-image: what the desktop run also takes from the Backups section. */
const TAKE = process.env.TAKE_BACKUPS ?? 'none'
let failed = false
const note = (title, text) => console.log(`::notice title=${title}::${text}`)
const fail = (title, text) => {
  failed = true
  console.log(`::error title=${title}::${text}`)
}
if (!email || !password) {
  fail('Site check', 'the ADMIN_EMAIL and ADMIN_PASSWORD secrets are needed')
  process.exit(1)
}

/**
 * The Backups section: the server's helper has reported its lists (images from Contabo, data backups on the
 * server). On request, the desktop run takes a data backup (and a full image) and waits for the report.
 */
async function backups(page, device) {
  const section = page.locator('[data-qa=admin-backups]')
  try {
    await section.waitFor({ timeout: 20000 })
  } catch {
    const shown = await page.locator('[data-qa=backups-unavailable], [data-qa=backups-preparing]').first().innerText().catch(() => 'nothing')
    fail(`Console · ${device} · backups`, `no lists: ${shown.slice(0, 160)}`)
    return
  }
  const count = (qa) => page.locator(`[data-qa=${qa}]`).count()
  const imagesOff = await page.locator('[data-qa=backups-take-image]').count() === 0
  if (imagesOff) fail(`Console · ${device} · backups`, 'full images are off: Contabo’s keys are not on the server')
  note(`Backups · ${device}`, `${await count('backup-image')} full images, ${await count('backup-data')} data backups shown`)
  if (device !== 'desktop' || TAKE === 'none') return
  const done = async (action, timeout) => {
    const last = page.locator(`[data-qa=backups-last][data-action=${action}]`)
    await last.waitFor({ timeout })
    return { ok: (await last.getAttribute('data-ok')) === 'true', text: (await last.innerText()).replace(/\s+/g, ' ').slice(0, 200) }
  }
  let started = Date.now()
  await page.click('[data-qa=backups-take-backup]')
  const backup = await done('backup', 120000)
  if (backup.ok) note('Backups · data backup from the console', `done in ${Math.round((Date.now() - started) / 1000)} s: ${backup.text}`)
  else fail('Backups · data backup from the console', backup.text)
  if (TAKE !== 'backup-and-image' || imagesOff) return
  started = Date.now()
  await page.click('[data-qa=backups-take-image]')
  await page.locator('[role=dialog][data-qa="admin-confirm"][data-state=open]').first().waitFor({ state: 'attached', timeout: 5000 })
  await page.click('[data-qa=admin-confirm-button]')
  const image = await done('image', 180000)
  if (image.ok) note('Backups · full image from the console', `asked of Contabo in ${Math.round((Date.now() - started) / 1000)} s: ${image.text}`)
  else fail('Backups · full image from the console', image.text)
  await page.waitForFunction(() => document.querySelector('[data-qa=backup-image]')?.dataset.kind === 'admin', null, { timeout: 60000 }).catch(() => undefined)
  const first = await page.locator('[data-qa=backup-image]').first().getAttribute('data-kind').catch(() => null)
  if (first !== 'admin') fail('Backups · full image from the console', 'the new image is not first in the list')
}

const browser = await chromium.launch()
for (const [device, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const context = await browser.newContext({ viewport, isMobile: device === 'phone', hasTouch: device === 'phone' })
  const page = await context.newPage()
  const errors = []
  const refused = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 160)))
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 160)))
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (response.status() >= 400) refused.push(`${response.status()} ${url.host}${url.pathname}`)
  })
  const phone = device === 'phone'
  const openMenu = async () => {
    await page.click('[data-qa=admin-menu]')
    await page.locator('[role=dialog][data-qa="admin-drawer"][data-state=open]').first().waitFor({ state: 'attached', timeout: 5000 })
  }
  const settled = () => page.waitForFunction(() => !document.querySelector('[data-qa=screen-loader]'), null, { timeout: 20000 })

  try {
    // The landing page.
    let started = Date.now()
    const landing = await page.goto(`${SITE}/`, { waitUntil: 'networkidle' })
    if (landing.status() !== 200) fail(`Site · ${device}`, `the landing page answered ${landing.status()}`)
    const landingMs = Date.now() - started
    // The package cards as visitors see them (prices from the database): each one's price, and what a longer
    // one comes to a month.
    await page.locator('[data-qa=landing-package]').first().waitFor({ timeout: 20000 })
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=landing-package]')].map((card) => {
        // The price follows the package's name.
        const price = card.querySelector('h3 + p')?.textContent ?? ''
        const month = card.querySelector('[data-qa=per-month]')?.textContent ?? ''
        return `${card.dataset.package} ${price.replace(/\s+/g, ' ').trim()}${month ? ` (${month})` : ''}`
      }),
    )
    if (cards.length === 0) fail(`Site · ${device}`, 'no package cards on the landing page')
    else note(`Site · ${device} · packages`, cards.join('; '))

    // The console: its sign-in, kept out of search engines.
    const admin = await page.goto(`${SITE}/admin`, { waitUntil: 'networkidle' })
    const robots = (await admin.allHeaders())['x-robots-tag'] ?? 'missing'
    if (!/noindex/.test(robots)) fail(`Console · ${device}`, `X-Robots-Tag is ${robots}`)
    await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 15000 })
    await page.fill('[data-qa=admin-sign-in] input[type=email]', email)
    await page.fill('[data-qa=admin-sign-in] input[type=password]', password)
    started = Date.now()
    await page.click('[data-qa=admin-sign-in-button]')
    await page.locator('[data-qa=admin][data-section=overview]').waitFor({ timeout: 20000 })
    await settled()
    const signInMs = Date.now() - started

    // Every section, with the console's own links, as a person would.
    const opened = []
    for (const name of SECTIONS) {
      started = Date.now()
      if (name !== 'overview') {
        if (phone) await openMenu()
        await page.click(`[data-qa=admin-nav-item][data-section=${name}]`)
        await page.locator(`[data-qa=admin][data-section=${name}]`).waitFor({ timeout: 15000 })
      }
      await settled()
      await page.waitForLoadState('networkidle')
      const broken = await page.locator('[data-qa=admin-load-failed]').count()
      if (broken) fail(`Console · ${device} · ${name}`, (await page.locator('[data-qa=admin-load-failed]').first().innerText()).slice(0, 200))
      else opened.push(`${name} ${Date.now() - started} ms`)
      if (name === 'backups' && !broken) await backups(page, device)
    }

    // Signing out ends the session: a reload shows the sign-in again.
    if (phone) await openMenu()
    await page.click('[data-qa=admin-sign-out]')
    await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 15000 })
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 15000 })

    note(`Site · ${device}`, `landing page ${landingMs} ms; console sign-in ${signInMs} ms; sections opened ${opened.length}/${SECTIONS.length}: ${opened.join(', ')}; signed out`)
  } catch (error) {
    // Playwright's call log says what stood in the way (hidden, moving, another element over it).
    const lines = String(error.message ?? error).split('\n').map((line) => line.trim()).filter(Boolean)
    fail(`Site · ${device}`, lines.slice(0, 10).join(' | ').slice(0, 900))
    // Where the console's menu button is and what lies over it (the page's structure only, no one's data).
    const where = await page
      .evaluate(() => {
        const button = document.querySelector('[data-qa=admin-menu]')
        const box = button?.getBoundingClientRect()
        const describe = (el) => `${el.tagName.toLowerCase()}${el.dataset?.qa ? `[${el.dataset.qa}]` : ''}${el.getAttribute('role') ? `(${el.getAttribute('role')})` : ''}`
        return {
          section: document.querySelector('[data-qa=admin]')?.dataset.section,
          scrollY: Math.round(scrollY),
          box: box && [box.x, box.y, box.width, box.height].map(Math.round),
          pointer: button ? getComputedStyle(button).pointerEvents : null,
          inert: Boolean(button?.closest('[inert]')),
          dialogs: [...document.querySelectorAll('[role=dialog],dialog')].map((d) => `${d.dataset.qa ?? d.tagName}:${d.dataset.state ?? (d.open ? 'open' : '')}`),
          stack: box ? document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2).slice(0, 8).map(describe) : [],
          html: document.documentElement.getAttribute('style') ?? '',
          body: document.body.getAttribute('style') ?? '',
          // Wider than the screen: the innermost elements that stick out (the console's own words, no one's data).
          width: [document.documentElement.scrollWidth, innerWidth],
          // A phone's page is 390 px: the innermost elements anywhere reaching the page's far edge (or past the
          // screen on the left), the bar on top and the page's own frames aside.
          wide: [...document.body.querySelectorAll('*')]
            .filter((el) => {
              const past = (node) => {
                const rect = node.getBoundingClientRect()
                return rect.width > 0 && (rect.right > document.documentElement.scrollWidth - 8 || rect.left < -1) && !node.closest('[data-qa=admin-bar]') && !['MAIN', 'BODY', 'HTML'].includes(node.tagName) && node.dataset?.qa !== 'admin'
              }
              return past(el) && ![...el.children].some(past)
            })
            .slice(0, 10)
            .map((el) => `${describe(el)}.${String(el.className).slice(0, 70)} [${Math.round(el.getBoundingClientRect().left)}..${Math.round(el.getBoundingClientRect().right)}] ${el.closest('[data-qa^=backups]') ? (el.textContent ?? '').slice(0, 60) : ''}`),
        }
      })
      .catch((reason) => ({ unreadable: String(reason).slice(0, 120) }))
    fail(`Site · ${device} · where`, JSON.stringify(where).slice(0, 900))
  }
  if (errors.length) fail(`Site · ${device} · browser console`, [...new Set(errors)].slice(0, 5).join(' | '))
  if (refused.length) fail(`Site · ${device} · refused requests`, [...new Set(refused)].slice(0, 8).join(', '))
  await context.close()
}
await browser.close()
process.exit(failed ? 1 : 0)
