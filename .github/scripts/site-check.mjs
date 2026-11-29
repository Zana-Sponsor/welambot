// The published site in a real browser (welambot.com), on a desktop and a phone: the landing page, then the admin
// console signed in as the super admin (ADMIN_EMAIL, ADMIN_PASSWORD from GitHub's secrets): every section must
// open with its data, read only (nothing is changed), then sign out. Each result is an annotation on the run.
import { chromium } from 'playwright'

const SITE = 'https://welambot.com'
const SECTIONS = ['overview', 'accounts', 'pages', 'orders', 'sales', 'packages', 'notices', 'app', 'logs', 'me']
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env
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
    }

    // Signing out ends the session: a reload shows the sign-in again.
    if (phone) await openMenu()
    await page.click('[data-qa=admin-sign-out]')
    await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 15000 })
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 15000 })

    note(`Site · ${device}`, `landing page ${landingMs} ms; console sign-in ${signInMs} ms; sections opened ${opened.length}/${SECTIONS.length}: ${opened.join(', ')}; signed out`)
  } catch (error) {
    fail(`Site · ${device}`, String(error.message ?? error).split('\n')[0].slice(0, 300))
  }
  if (errors.length) fail(`Site · ${device} · browser console`, [...new Set(errors)].slice(0, 5).join(' | '))
  if (refused.length) fail(`Site · ${device} · refused requests`, [...new Set(refused)].slice(0, 8).join(', '))
  await context.close()
}
await browser.close()
process.exit(failed ? 1 : 0)
