// QA for the admin console (welambot.com/admin): every section's flows against the real server code
// (tests/qa-api.mjs), and the design rules on every section × width × language × theme.
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CONTENT_ICONS,
  FONTS_PRESENT,
  ICON_COLORS,
  RABAR,
  LANGS,
  PALETTE,
  SHOTS,
  auditInPage,
  check,
  ctx,
  dialog,
  group,
  openPage,
  ready,
  settle,
  step,
  timing,
  unexpected,
  waitOpen,
} from './qa-lib.mjs'
import { QA_ADMIN, QA_CUSTOMER, SEED, startRealApi } from './qa-api.mjs'

const SECTIONS = ['overview', 'accounts', 'pages', 'orders', 'sales', 'packages', 'notices', 'app', 'backups', 'logs', 'me']
const pathOf = (section) => (section === 'overview' ? '/admin' : `/admin/${section}`)
// The console's own icons in its content: status marks, the section actions, the log kinds.
const ADMIN_ICONS = ['user-plus', 'search', 'circle-check', 'hourglass', 'ban', 'power', 'server', 'trash-2', 'external-link', 'bug', 'shield-alert', 'activity', 'user-round',
  // the customer app's screens, each with its menu icon, where they are paused and resumed
  'house', 'clapperboard', 'layout-template', 'chart-column',
  // backups and full images: take one, put one back
  'database-backup', 'database', 'rotate-ccw',
  // the marks of the console's empty lists: nothing logged, no notices, no people, no orders
  'scroll-text', 'megaphone', 'users', 'receipt']
const TYPE_SCALE = new Set(['11/14', '12/18', '14/22', '16/24', '18/28', '20/30', '24/34', '30/40', '40/52'])
const DAY = 24 * 60 * 60 * 1000
const ERBIL = 3 * 60 * 60 * 1000
// A wrong password tried on purpose is answered 401 (asking who is signed in never is: /v1/auth/session).
const EXPECTED = [/^401 \/v1\/auth\/login$/]

const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), fullPage, type: 'jpeg', quality: 82 })
const text = (page, selector) => page.locator(selector).first().innerText()
const count = (page, selector) => page.locator(selector).count()
const digits = (value) => Number(String(value).replace(/[^\d]/g, ''))
const toastText = async (page) => {
  await page.locator('[data-qa=toast]').last().waitFor({ timeout: 4000 })
  return page.locator('[data-qa=toast]').last().innerText()
}

async function signInAdmin(page, { email = QA_ADMIN.email, password = QA_ADMIN.password } = {}) {
  await page.locator('[data-qa=admin-sign-in]').waitFor()
  await page.fill('[data-qa=admin-sign-in] input[type=email]', email)
  await page.fill('[data-qa=admin-sign-in] input[type=password]', password)
  await page.click('[data-qa=admin-sign-in-button]')
}

async function openConsole(api, { width = 1280, lang = 'ckb', theme = 'light', section = 'overview' } = {}) {
  const opened = await openPage({ width, lang, theme, route: pathOf(section), waitFor: '[data-qa=admin]', api })
  await signInAdmin(opened.page)
  await opened.page.locator(`[data-qa=admin][data-section=${section}]`).waitFor()
  await ready(opened.page)
  return opened
}

/** Goes to a section with the console's own links (no reload), and waits for its content. */
async function section(page, name, wait) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 1024
  if (mobile) {
    await page.click('[data-qa=admin-menu]')
    await waitOpen(page, 'admin-drawer')
  }
  await page.click(`[data-qa=admin-nav-item][data-section=${name}]`)
  await page.locator(`[data-qa=admin][data-section=${name}]`).waitFor()
  if (wait) await page.locator(wait).first().waitFor()
  await ready(page)
}

const openRow = async (page, id) => {
  await page.locator(`[data-qa=admin-row][data-id="${id}"] [data-qa=admin-row-open]`).first().click()
}

const confirm = async (page) => {
  await waitOpen(page, 'admin-confirm')
  await page.click(`${dialog('admin-confirm')} [data-qa=admin-confirm-button]`)
}

function salesExpected(now = Date.now()) {
  const today = Math.floor((now + ERBIL) / DAY) * DAY - ERBIL
  const paid = SEED.orders.map((order, index) => ({ ...order, at: now - order.daysAgo * DAY - (index + 1) * 60 * 1000 })).filter((order) => order.status === 'paid')
  const sum = (from) => paid.filter((order) => order.at >= from).reduce((total, order) => total + order.amount, 0)
  const shifted = new Date(now + ERBIL)
  const month = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - ERBIL
  return { today: sum(today), last7: sum(today - 6 * DAY), last30: sum(today - 29 * DAY), month: sum(month), all: sum(0), pending: SEED.orders.filter((o) => o.status === 'pending').reduce((t, o) => t + o.amount, 0) }
}

// ---------------------------------------------------------------- flows
export async function adminConsoleFlows() {
  group('Admin console: every section works, against the real server code')
  const api = await startRealApi()
  try {
    await step('Sign-in, then the overview shows the real numbers', async () => {
      const { context, page, log } = await openPage({ width: 1280, route: '/admin', waitFor: '[data-qa=admin]', api })
      await signInAdmin(page, { password: 'not-the-password-1' })
      await page.locator('[data-qa=admin-sign-in] [role=alert]').waitFor()
      check('A wrong password is turned away, and logged as a security event', (await api.store.listEvents({ limit: 20, kind: 'security' })).some((event) => event.action === 'auth.login_failed' && event.details.email === QA_ADMIN.email))
      await page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
      const started = Date.now()
      await page.click('[data-qa=admin-sign-in-button]')
      await page.locator('[data-qa=admin-overview]').waitFor()
      timing('The overview is ready within 1.5 s of signing in', Date.now() - started < 1500, `${Date.now() - started} ms`)
      const expected = salesExpected()
      const hero = digits(await text(page, '[data-qa=admin-hero]'))
      check('This month’s sales is the hero number, from paid orders only', hero === expected.month, `${hero} vs ${expected.month}`)
      const tile = async (qa) => ({ value: digits(await text(page, `[data-qa=${qa}] [data-qa=tile-value]`)), sub: await text(page, `[data-qa=${qa}] [data-qa=tile-sub]`) })
      const waiting = await tile('admin-tile-waiting')
      check('Waiting orders: their number and their total', waiting.value === 2 && digits(waiting.sub) === expected.pending, JSON.stringify(waiting))
      const plans = await tile('admin-tile-plans')
      check('Pages with a running plan, and how many expired', plans.value === 3 && digits(plans.sub) === 1, JSON.stringify(plans))
      const customers = await tile('admin-tile-customers')
      check('Customers, and how many are blocked', customers.value === 6 && digits(customers.sub) === 1, JSON.stringify(customers))
      check('The app is open; the database answers', (await count(page, '[data-qa=admin-app-card] [data-tone=good]')) === 1 && (await page.locator('[data-qa=admin-db-status]').getAttribute('data-tone')) === 'good')
      const bars = await count(page, '[data-qa=admin-week-chart] [data-qa=chart-bar]')
      check('The last 7 days of sales as columns (days with sales only)', bars === 2, `${bars} bars`)
      await page.locator('[data-qa=admin-week-chart] [data-qa=chart-plot]').focus()
      await page.keyboard.press('End')
      const tip = await text(page, '[data-qa=chart-tooltip]')
      check('Arrow keys and End read each day’s sales in the tooltip (keyboard as well as pointer)', digits(tip.split('\n')[0]) === expected.today, tip.replace(/\s+/g, ' '))
      await page.click('[data-qa=admin-tile-waiting]')
      await page.locator('[data-qa=admin][data-section=orders]').waitFor()
      await page.locator('[data-qa=admin-orders]').waitFor()
      const rows = await count(page, '[data-qa=admin-row]')
      check('A tile opens its section, already filtered (waiting orders)', rows === 2 && (await page.locator('[data-qa=admin-filter] [aria-checked=true]').getAttribute('data-value')) === 'pending', `${rows} rows`)
      await shot(page, 'admin-overview-1280-ckb')
      const bad = unexpected(log, EXPECTED)
      check('No console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    })

    await step('Accounts: search, open, block and unblock, change the role, create, set a password', async () => {
      const { context, page } = await openConsole(api, { width: 390, section: 'accounts' })
      await page.locator('[data-qa=admin-accounts]').waitFor()
      check('Every account is listed (customers and the admin)', (await count(page, '[data-qa=admin-row]')) === 7)
      await page.fill('[data-qa=admin-search]', 'karwan')
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 1)
      check('Search by name finds one account', (await count(page, '[data-qa=admin-row]')) === 1)
      await page.fill('[data-qa=admin-search]', '770 333')
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 1 && document.querySelector('[data-qa=admin-row]').dataset.id === 'usr_qa_dara')
      check('Search by phone finds the account', true)
      await page.fill('[data-qa=admin-search]', '')
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 7)
      await page.click('[data-qa=admin-filter] [data-value=blocked]')
      await page.locator('[data-qa=admin-row][data-id=usr_qa_blocked]').waitFor()
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 1)
      check('The blocked filter shows the blocked account (and only it)', (await page.locator('[data-qa=admin-row]').getAttribute('data-id')) === 'usr_qa_blocked')
      await page.click('[data-qa=admin-filter] [data-value=all]')
      await page.locator('[data-qa=admin-row][data-id=usr_qa_karwan]').waitFor()

      const customer = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', api })
      const customerSignIn = await customer.page.evaluate(
        async ({ email, password }) => (await fetch('https://api.welambot.com/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).status,
        QA_CUSTOMER,
      )
      await openRow(page, 'usr_qa_karwan')
      await waitOpen(page, 'admin-account')
      await page.locator(`${dialog('admin-account')} [data-qa=account-block]`).waitFor()
      check('An account opens with its pages and orders', (await page.locator(dialog('admin-account')).innerText()).includes('Aras Shop'))
      await page.click(`${dialog('admin-account')} [data-qa=account-block]`)
      await confirm(page)
      await page.locator(`${dialog('admin-account')} [data-qa=user-status][data-tone=bad]`).waitFor()
      const blocked = await api.store.findUserById('usr_qa_karwan')
      const meAfter = await customer.page.evaluate(async () => (await fetch('https://api.welambot.com/v1/auth/me', { credentials: 'include' })).status)
      check('Block: stored, and the customer is signed out at once', customerSignIn === 200 && blocked.status === 'suspended' && meAfter === 401, `sign-in ${customerSignIn}, status ${blocked.status}, then /me ${meAfter}`)
      const audit = await api.store.listAudit(1)
      check('…and the audit says who blocked whom', audit[0]?.action === 'user.blocked' && audit[0]?.target === 'usr_qa_karwan' && audit[0]?.actorId === api.ids.users.admin)
      await page.click(`${dialog('admin-account')} [data-qa=account-unblock]`)
      await confirm(page)
      await page.locator(`${dialog('admin-account')} [data-qa=user-status][data-tone=good]`).waitFor()
      check('Unblock lets them back', (await api.store.findUserById('usr_qa_karwan')).status === 'active')

      await page.click(`${dialog('admin-account')} [data-qa=account-password]`)
      await page.fill(`${dialog('admin-account')} [data-qa=account-password-form] input`, 'short')
      await page.click(`${dialog('admin-account')} [data-qa=account-password-save]`)
      const tooShort = await page.locator(`${dialog('admin-account')} [data-qa=account-password-form] input:invalid`).count()
      await page.fill(`${dialog('admin-account')} [data-qa=account-password-form] input`, 'A-new-customer-pass-1')
      await page.click(`${dialog('admin-account')} [data-qa=account-password-save]`)
      await toastText(page)
      const newPassword = await customer.page.evaluate(
        async ({ email }) => (await fetch('https://api.welambot.com/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'A-new-customer-pass-1' }) })).status,
        QA_CUSTOMER,
      )
      check('Set a customer’s password: too short is stopped; the new one works', tooShort === 1 && newPassword === 200, `${tooShort} ${newPassword}`)
      await customer.context.close()
      await page.click(`${dialog('admin-account')} [data-qa=panel-close]`)

      await page.click('[data-qa=admin-add-account]')
      await waitOpen(page, 'admin-new-account')
      await page.fill('[data-qa=new-account-name]', 'Hawre Jamal')
      await page.fill('[data-qa=new-account-phone]', '+964 750 999 8877')
      await page.click('[data-qa=new-account-create]')
      await waitOpen(page, 'admin-account')
      const created = (await api.store.listUsers({ limit: 1 }))[0]
      check('Create a customer: stored with the phone, and opened', created?.name === 'Hawre Jamal' && created.phone === '+964 750 999 8877' && created.role === 'user')
      await page.click(`${dialog('admin-account')} [data-qa=panel-close]`)

      await page.click('[data-qa=admin-add-account]')
      await waitOpen(page, 'admin-new-account')
      await page.click(`${dialog('admin-new-account')} label:has(input[value=super_admin])`)
      await page.fill('[data-qa=new-account-name]', 'Second admin')
      await page.fill('[data-qa=new-account-email]', 'second@welambot.com')
      await page.fill('[data-qa=new-account-password]', 'Second-admin-pass-9')
      await page.click('[data-qa=new-account-create]')
      await waitOpen(page, 'admin-account')
      const second = await api.store.findUserByEmail('second@welambot.com')
      check('Create a super admin: needs an e-mail and a strong password', second?.role === 'super_admin' && Boolean(second.passwordHash))
      await page.click(`${dialog('admin-account')} [data-qa=account-role]`)
      await confirm(page)
      await toastText(page)
      check('Change a role (super admin → customer), confirmed first', (await api.store.findUserByEmail('second@welambot.com')).role === 'user')
      await shot(page, 'admin-account-390-ckb', false)
      await context.close()
    })

    await step('Pages: activate a plan, add months, move it, remove it, block the page', async () => {
      const { context, page } = await openConsole(api, { width: 1280, lang: 'en', section: 'pages' })
      await page.locator('[data-qa=admin-pages]').waitFor()
      check('Every page is listed with its owner and plan', (await count(page, '[data-qa=admin-row]')) === SEED.pages.length)
      await page.click('[data-qa=admin-filter] [data-value=expired]')
      await page.locator('[data-qa=admin-row][data-id=pag_qa_old]').waitFor()
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 1)
      check('Filter: expired plans', (await page.locator('[data-qa=admin-row]').getAttribute('data-id')) === 'pag_qa_old')
      await page.click('[data-qa=admin-filter] [data-value=all]')
      await page.locator('[data-qa=admin-row][data-id=pag_qa_zin]').waitFor()
      await openRow(page, 'pag_qa_zin')
      await waitOpen(page, 'admin-page')
      await page.click(`${dialog('admin-page')} [data-qa=page-activate]`)
      // The packages on sale and the free plan to choose from (the old Pro is no longer sold); the 2 months
      // starts at its own 2 months.
      const offered = await page.evaluate(() => [...document.querySelectorAll('[data-qa=activate-package] option')].map((o) => o.value))
      check('Activate: the free plan and the packages on sale', offered.join() === 'free,basic,pro2,pro3', offered.join())
      await page.selectOption('[data-qa=activate-package]', 'pro2')
      check('The 2 months starts at 2 months', (await page.inputValue('[data-qa=activate-months]')) === '2')
      await page.click('[data-qa=activate-form-submit]')
      await toastText(page)
      let zin = await api.store.findPage('pag_qa_zin')
      const days = Math.round((zin.plan.endsAt - Date.now()) / DAY)
      check('Activate 2 months: stored, from now, with unlimited posts', zin.plan?.packageId === 'pro2' && days >= 58 && days <= 62 && zin.plan.source === 'admin' && zin.plan.postLimit === 1_000_000, `${zin.plan?.packageId} ${days} days`)
      await page.click(`${dialog('admin-page')} [data-qa=page-activate]`)
      await page.selectOption('[data-qa=activate-package]', 'pro2')
      await page.fill('[data-qa=activate-months]', '1')
      await page.click('[data-qa=activate-form-submit]')
      await toastText(page)
      zin = await api.store.findPage('pag_qa_zin')
      const more = Math.round((zin.plan.endsAt - Date.now()) / DAY)
      check('The same package again adds its months to the end', more >= 88 && more <= 93, `${more} days`)

      await page.click(`${dialog('admin-page')} [data-qa=page-transfer]`)
      await page.fill('[data-qa=transfer-target]', 'بغداد')
      await page.locator('[data-qa=picker-option]').first().waitFor()
      await page.locator('[data-qa=picker-option]').first().click()
      await page.click('[data-qa=transfer-form-submit]')
      await toastText(page)
      const from = await api.store.findPage('pag_qa_zin')
      const to = await api.store.findPage('pag_qa_baghdad')
      check('Move a plan to another page: the same end date, gone from the first', from.plan === null && to.plan?.packageId === 'pro2' && to.plan.source === 'transfer' && to.plan.endsAt.getTime() === zin.plan.endsAt.getTime())
      await page.locator(`${dialog('admin-page')} [data-qa=page-remove-plan]`).waitFor()
      // Both pages have a plan at some point, so the button alone does not say which page shows: wait for its name.
      const moved = await page
        .waitForFunction((selector) => document.querySelector(selector)?.innerText.includes('بغداد'), dialog('admin-page'), { timeout: 4000 })
        .then(() => true)
        .catch(() => false)
      check('…and the moved-to page opens, with the plan', moved)
      await page.click(`${dialog('admin-page')} [data-qa=page-remove-plan]`)
      await confirm(page)
      await toastText(page)
      check('Remove a plan, confirmed first', (await api.store.findPage('pag_qa_baghdad')).plan === null)
      await page.click(`${dialog('admin-page')} [data-qa=page-block]`)
      await confirm(page)
      await toastText(page)
      check('Block a page', (await api.store.findPage('pag_qa_baghdad')).status === 'blocked')
      const actions = (await api.store.listAudit(10)).map((entry) => entry.action)
      check('Each change is in the audit', ['page.plan_activated', 'page.plan_transferred', 'page.plan_removed', 'page.blocked'].every((action) => actions.includes(action)), actions.join(', '))
      await shot(page, 'admin-page-1280-en', false)
      await context.close()
    })

    await step('Pages: send a page a special offer (one tap for the price), see it in the page, withdraw it', async () => {
      const { context, page } = await openConsole(api, { width: 1280, section: 'pages' })
      // Nawroz Electronics: the 3 months running (64 days), its owner Dara.
      await page.locator('[data-qa=admin-row][data-id=pag_qa_nawroz]').waitFor()
      await openRow(page, 'pag_qa_nawroz')
      await waitOpen(page, 'admin-page')
      await page.click(`${dialog('admin-page')} [data-qa=page-offer-send]`)
      await page.locator('[data-qa=offer-form]').waitFor()
      const form = await page.evaluate(() => ({
        package: document.querySelector('[data-qa=offer-package]')?.value,
        options: [...document.querySelectorAll('[data-qa=offer-package] option')].map((o) => o.value),
        quick: [...document.querySelectorAll('[data-qa=offer-form] [data-qa=admin-quick]')].map((b) => `${b.textContent}=${b.dataset.value}`),
        running: document.querySelector('[data-qa=offer-running]')?.textContent ?? '',
      }))
      check(
        'The form: the packages on sale (the 3 months first chosen), quick prices (10–25% off, the price of 2 months), and that a running plan is extended',
        form.package === 'pro3' && form.options.join() === 'basic,pro2,pro3' && form.quick.join() === '10%=31500,15%=29750,20%=28000,25%=26250,بە نرخی 2 مانگ=30000' && form.running.length > 0,
        JSON.stringify(form),
      )
      // A price at the package's price is stopped before sending.
      await page.fill('[data-qa=offer-price]', '35000')
      await page.click('[data-qa=offer-form-submit]')
      check('A price not below the package’s is stopped before sending', (await page.locator('[data-qa=offer-form] [role=alert]').count()) >= 1 && (await api.store.openSpecialOffers(['pag_qa_nawroz'])).length === 0)
      await page.click('[data-qa=offer-form] [data-qa=admin-quick][data-value="28000"]')
      const summary = (await page.textContent('[data-qa=offer-form] [data-qa=admin-offer-summary]')).replace(/\s+/g, ' ')
      check('One tap fills the price, and what it comes to shows (20% off, 7,000 less, 9,300 a month)', (await page.inputValue('[data-qa=offer-price]')) === '28000' && summary.includes('20%') && summary.includes('7,000') && summary.includes('9,300'), summary)
      await page.fill('[data-qa=offer-note]', 'Thanks for staying with us.')
      await page.click('[data-qa=offer-form-submit]')
      await toastText(page)
      await page.locator(`${dialog('admin-page')} [data-qa=page-offer]`).waitFor()
      const [stored] = await api.store.openSpecialOffers(['pag_qa_nawroz'])
      const notices = await api.store.listNotices({ limit: 10, userId: 'usr_qa_dara', kind: 'special_offer' })
      check(
        'Sent: stored for the page (the 3 months at 28,000, until the day chosen, the words), and its owner told',
        stored?.packageId === 'pro3' && stored.price === 28000 && stored.note === 'Thanks for staying with us.' && stored.endsAt > new Date() && notices.length === 1 && notices[0].data.price === 28000,
        JSON.stringify({ stored: stored && { pkg: stored.packageId, price: stored.price }, notices: notices.length }),
      )
      const shown = (await page.textContent(`${dialog('admin-page')} [data-qa=page-offer]`)).replace(/\s+/g, ' ')
      check('The page shows its offer: the package, the price, until when, the words', shown.includes('سێ مانگ') && shown.includes('28,000') && shown.includes('Thanks for staying with us.'), shown)
      await page.click(`${dialog('admin-page')} [data-qa=page-offer-withdraw]`)
      await confirm(page)
      await toastText(page)
      await page.waitForFunction((selector) => !document.querySelector(selector), `${dialog('admin-page')} [data-qa=page-offer]`, { timeout: 4000 })
      check(
        'Withdrawn: gone from the page, the stored offer, and the owner’s notices',
        (await api.store.openSpecialOffers(['pag_qa_nawroz'])).length === 0 && (await api.store.listNotices({ limit: 10, userId: 'usr_qa_dara', kind: 'special_offer' })).length === 0,
      )
      const actions = (await api.store.listAudit(10)).map((entry) => entry.action)
      check('Both are in the audit', actions.includes('page.offer_sent') && actions.includes('page.offer_withdrawn'), actions.join(', '))
      await context.close()
    })

    await step('Orders: record one, mark it paid once (the plan starts), refund it', async () => {
      const { context, page } = await openConsole(api, { width: 1280, lang: 'ar', section: 'orders' })
      await page.locator('[data-qa=admin-orders]').waitFor()
      check('Every order is listed', (await count(page, '[data-qa=admin-row]')) === SEED.orders.length)
      await page.click('[data-qa=admin-add-order]')
      await waitOpen(page, 'admin-new-order')
      await page.fill('[data-qa=new-order-page]', 'Zin')
      await page.locator('[data-qa=picker-option]').first().waitFor()
      await page.locator('[data-qa=picker-option]').first().click()
      await page.selectOption('[data-qa=new-order-package]', 'basic')
      await page.selectOption('[data-qa=new-order-method]', 'fastpay')
      const placeholder = await page.locator('[data-qa=new-order-amount]').getAttribute('placeholder')
      check('Today’s price is the default amount', placeholder === '15000', placeholder)
      await page.fill('[data-qa=new-order-amount]', '12000')
      await page.click('[data-qa=new-order-create]')
      await waitOpen(page, 'admin-order')
      const order = (await api.store.listOrders({ limit: 1 }))[0]
      check('Recorded as waiting, with the discount', order?.status === 'pending' && order.amount === 12000 && order.method === 'fastpay' && order.pageId === 'pag_qa_zin')
      await page.click(`${dialog('admin-order')} [data-qa=order-mark-paid]`)
      await waitOpen(page, 'admin-confirm')
      // Two clicks on "confirm" at once: the order is paid once, and the plan gets one month.
      await page.locator(`${dialog('admin-confirm')} [data-qa=admin-confirm-button]`).dblclick()
      await toastText(page)
      const paid = await api.store.findOrder(order.id)
      const zin = await api.store.findPage('pag_qa_zin')
      const days = Math.round((zin.plan.endsAt - Date.now()) / DAY)
      check('Mark paid: the plan starts, once (a double click pays once)', paid.status === 'paid' && zin.plan?.packageId === 'basic' && zin.plan.orderId === order.id && days >= 27 && days <= 32, `${paid.status} ${zin.plan?.packageId} ${days} days`)
      await page.locator(`${dialog('admin-order')} [data-qa=order-refund]`).click()
      await confirm(page)
      await toastText(page)
      const refunded = await api.store.findOrder(order.id)
      check('Refund: the order is refunded and its month comes off (no plan left)', refunded.status === 'refunded' && (await api.store.findPage('pag_qa_zin')).plan === null)
      check('A refunded order cannot be paid again (no button for it)', (await count(page, `${dialog('admin-order')} [data-qa=order-mark-paid]`)) === 0)
      await page.click(`${dialog('admin-order')} [data-qa=panel-close]`)
      await page.click('[data-qa=admin-filter] [data-value=pending]')
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-row]').length === 2 && document.querySelector('[data-qa=admin-row][data-id=ord_qa_6]'))
      await openRow(page, 'ord_qa_6')
      await waitOpen(page, 'admin-order')
      await page.click(`${dialog('admin-order')} [data-qa=order-cancel]`)
      await confirm(page)
      await toastText(page)
      check('Cancel a waiting order', (await api.store.findOrder('ord_qa_6')).status === 'cancelled')
      await shot(page, 'admin-orders-1280-ar', false)
      await context.close()
    })

    await step('Sales: totals, the chart and its table, by package and payment method', async () => {
      const { context, page } = await openConsole(api, { width: 1280, section: 'sales' })
      await page.locator('[data-qa=admin-sales]').waitFor()
      const report = await page.evaluate(async () => (await fetch('https://api.welambot.com/v1/admin/sales?days=30', { credentials: 'include' })).json())
      const expected = salesExpected()
      const today = digits(await text(page, '[data-qa=sales-today] [data-qa=tile-value]'))
      const all = digits(await text(page, '[data-qa=sales-all] [data-qa=tile-value]'))
      check('Today and all time match the paid orders (refunds and waiting orders left out)', today === expected.today && all === expected.all && report.totals.all.amount === expected.all, `${today}/${expected.today} ${all}/${report.totals.all.amount}`)
      const bars = await count(page, '[data-qa=admin-sales-chart] [data-qa=chart-bar]')
      check('One column per day with sales (30 days)', bars === report.byDay.filter((day) => day.amount > 0).length && report.byDay.length === 30, `${bars} bars`)
      await page.click('[data-qa=admin-sales-chart] [data-qa=chart-table-toggle]')
      const rows = await count(page, '[data-qa=admin-sales-chart] tbody tr')
      check('The same numbers as a table (every value without hovering)', rows === 30, `${rows} rows`)
      const packages = await count(page, '[data-qa=sales-by-package] [data-qa=rank-row]')
      const methods = await count(page, '[data-qa=sales-by-method] [data-qa=rank-row]')
      check('By package and by payment method', packages === report.byPackage.length && methods === report.byMethod.length && packages > 0, `${packages} packages, ${methods} methods`)
      await page.click('[data-qa=admin-filter] [data-value="7"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=admin-sales-chart] tbody tr').length === 7)
      check('The period filter scopes the chart (7 days)', true)
      await shot(page, 'admin-sales-1280-ckb')
      await context.close()
    })

    await step('Notices: to every customer and to one; each sees theirs; take one back', async () => {
      const { context, page } = await openConsole(api, { width: 390, lang: 'en', section: 'notices' })
      await page.locator('[data-qa=notice-compose]').waitFor()
      await page.fill('[data-qa=notice-title]', 'New: faster replies')
      await page.fill('[data-qa=notice-body]', 'Welambot now answers in under a second.')
      await page.click('[data-qa=notice-send]')
      await toastText(page)
      await page.click('[data-qa=notice-compose] label:has(input[value=user])')
      await page.fill('[data-qa=notice-customer]', 'Karwan')
      await page.locator('[data-qa=picker-option]').first().waitFor()
      await page.locator('[data-qa=picker-option]').first().click()
      await page.fill('[data-qa=notice-title]', 'Your plan')
      await page.fill('[data-qa=notice-body]', 'Your Pro plan renews soon.')
      await page.click('[data-qa=notice-send]')
      await toastText(page)
      const customer = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', api })
      const seen = await customer.page.evaluate(async ({ email }) => {
        await fetch('https://api.welambot.com/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'A-new-customer-pass-1' }) })
        return (await (await fetch('https://api.welambot.com/v1/notifications', { credentials: 'include' })).json()).notices.map((n) => n.title)
      }, QA_CUSTOMER)
      check('The customer sees the notice to everyone and the one to them', seen[0] === 'Your plan' && seen.includes('New: faster replies'), seen.join(' | '))
      await page.locator('[data-qa=notice-row]').first().locator('[data-qa=notice-delete]').click()
      await confirm(page)
      await toastText(page)
      const after = await customer.page.evaluate(async () => (await (await fetch('https://api.welambot.com/v1/notifications', { credentials: 'include' })).json()).notices.map((n) => n.title))
      check('Take one back: it is gone for the customer', !after.includes('Your plan'), after.join(' | '))
      await customer.context.close()
      await context.close()
    })

    await step('App status: close with a message (customers refused, admins carry on), then reopen', async () => {
      const { context, page } = await openConsole(api, { width: 1280, section: 'app' })
      await page.locator('[data-qa=app-close]').waitFor()
      await page.fill('[data-qa=app-message]', 'Welambot is being updated. Back at 22:00.')
      await page.click('[data-qa=app-close]')
      await confirm(page)
      await page.locator('[data-qa=app-status][data-tone=bad]').waitFor()
      const customer = await openPage({ width: 390, route: '/', waitFor: '[data-qa=landing]', api })
      const closed = await customer.page.evaluate(async ({ email }) => {
        const status = await (await fetch('https://api.welambot.com/v1/status')).json()
        const login = await fetch('https://api.welambot.com/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'A-new-customer-pass-1' }) })
        return { status, login: login.status, body: await login.json() }
      }, QA_CUSTOMER)
      check('Closed: the site is told, with the message', closed.status.open === false && closed.status.message.includes('22:00'), JSON.stringify(closed.status))
      check('Closed: a customer cannot sign in (503 with the message)', closed.login === 503 && closed.body.error === 'app_closed', `${closed.login} ${JSON.stringify(closed.body)}`)
      await customer.page.reload()
      await customer.page.locator('[data-qa=app-closed]').waitFor({ timeout: 4000 })
      const notice = await customer.page.locator('[data-qa=app-closed]').innerText()
      check('Closed: the site shows a notice with the message on every page', notice.includes('22:00'), notice)
      await section(page, 'overview', '[data-qa=admin-overview]')
      check('Closed: the console keeps working, and the overview says it is closed', (await count(page, '[data-qa=admin-app-card] [data-tone=bad]')) === 1)
      await section(page, 'app', '[data-qa=app-open]')
      await page.click('[data-qa=app-open]')
      await confirm(page)
      await page.locator('[data-qa=app-status][data-tone=good]').waitFor()
      const reopened = await customer.page.evaluate(async () => (await (await fetch('https://api.welambot.com/v1/status')).json()).open)
      check('Reopen: customers are let back in', reopened === true)
      const actions = (await api.store.listAudit(5)).map((entry) => entry.action)
      check('Both are in the audit', actions.includes('app.closed') && actions.includes('app.opened'), actions.join(', '))
      await customer.context.close()
      await context.close()
    })

    await step('Screens: pause one with a message; customers see a notice in its place; resume', async () => {
      const { context, page } = await openConsole(api, { width: 1280, section: 'app' })
      await page.locator('[data-qa=admin-screens]').waitFor()
      const before = await page.evaluate(() => [...document.querySelectorAll('[data-qa=admin-screen]')].map((row) => `${row.dataset.screen}:${row.dataset.paused}`))
      check('Every screen of the customer app is listed, all working', before.join() === 'home:false,posts:false,reels:false,templates:false,plans:false,stats:false,profile:false', before.join())
      await page.click('[data-qa=admin-screen][data-screen=plans] [data-qa=admin-screen-switch]')
      await page.fill('[data-qa=admin-screen][data-screen=plans] [data-qa=admin-screen-message]', 'New prices tonight.')
      // A return time, in the admin's own clock, three hours from now (to the minute).
      const back = new Date(Date.now() + 3 * 60 * 60 * 1000)
      const local = new Date(back.getTime() - back.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      await page.fill('[data-qa=admin-screen][data-screen=plans] [data-qa=admin-screen-until]', local)
      await page.click('[data-qa=admin-screens-save]')
      await toastText(page)
      const saved = (await api.store.getAppSettings()).paused
      check('Pause Plans with a message and a return time: kept on the server', saved.length === 1 && saved[0].screen === 'plans' && saved[0].message === 'New prices tonight.' && Math.abs((saved[0].until?.getTime() ?? 0) - back.getTime()) < 60_000, JSON.stringify(saved))
      const customer = await openPage({ width: 390, route: '/plans', session: true, waitFor: '[data-qa=paused-screen]', api })
      const notice = (await customer.page.locator('[data-qa=paused-screen]').innerText()).replace(/\s+/g, ' ')
      check('The customer sees the notice in place of Plans, with the message and the return time', notice.includes('New prices tonight.') && (await customer.page.locator('[data-qa=paused-until]').count()) === 1, notice.slice(0, 120))
      await page.click('[data-qa=admin-screen][data-screen=plans] [data-qa=admin-screen-switch]')
      await page.click('[data-qa=admin-screens-save]')
      await toastText(page)
      check('Resume: nothing paused any more', (await api.store.getAppSettings()).paused.length === 0)
      const actions = (await api.store.listAudit(5)).map((entry) => entry.action)
      check('Both changes are in the audit', actions.filter((action) => action === 'app.screens_changed').length >= 2, actions.join(', '))
      await customer.context.close()
      await context.close()
    })

    await step('Logs: errors, security events, customer activity and admin actions', async () => {
      const { context, page } = await openConsole(api, { width: 1280, lang: 'en', section: 'logs' })
      await page.locator('[data-qa=admin-log] [data-qa=log-row]').first().waitFor()
      check('Errors: the server error with its request id', (await page.locator('[data-qa=admin-log]').innerText()).includes('Server error'))
      await page.locator('[data-qa=log-row] summary').first().click()
      check('An entry opens to its details (request id, path)', (await page.locator('[data-qa=log-row] details[open]').innerText()).includes('0123456789abcdef'))
      for (const [tab, expected] of [
        ['security', 'Wrong password'],
        ['activity', 'Signed in'],
        ['admin', 'Account blocked'],
      ]) {
        await page.click(`[data-qa=admin-log-tabs] [data-value=${tab}]`)
        await page.locator('[data-qa=admin-log] [data-qa=log-row]').first().waitFor()
        const body = await page.locator('[data-qa=admin-log]').innerText()
        check(`${tab === 'admin' ? 'Admin actions' : tab === 'activity' ? 'Customer activity' : 'Security'}: “${expected}” is there`, body.includes(expected), body.slice(0, 120).replace(/\s+/g, ' '))
      }
      const all = JSON.stringify([...(await api.store.listEvents({ limit: 500 })), ...(await api.store.listAudit(500))])
      check('No password is ever in the logs', !all.includes(QA_ADMIN.password) && !all.includes('A-new-customer-pass-1') && !all.includes('Second-admin-pass-9'))
      await shot(page, 'admin-logs-1280-en')
      await context.close()
    })

    await step('My account: change the password (wrong current refused; the new one works)', async () => {
      const { context, page } = await openConsole(api, { width: 390, section: 'me' })
      await page.fill('[data-qa=me-current]', 'wrong-current-pass')
      await page.fill('[data-qa=me-next]', 'Brand-new-admin-pass-1')
      await page.fill('[data-qa=me-repeat]', 'Brand-new-admin-pass-2')
      await page.click('[data-qa=me-change]')
      const mismatch = await text(page, '[data-qa=admin-form-error]')
      await page.fill('[data-qa=me-repeat]', 'Brand-new-admin-pass-1')
      await page.click('[data-qa=me-change]')
      await page.waitForFunction((before) => document.querySelector('[data-qa=admin-form-error]')?.textContent !== before, mismatch)
      const wrong = await text(page, '[data-qa=admin-form-error]')
      await page.fill('[data-qa=me-current]', QA_ADMIN.password)
      await page.click('[data-qa=me-change]')
      await toastText(page)
      const fresh = await openPage({ width: 390, route: '/admin', waitFor: '[data-qa=admin]', api })
      await signInAdmin(fresh.page, { password: 'Brand-new-admin-pass-1' })
      await fresh.page.locator('[data-qa=admin-overview]').waitFor()
      check('Mismatch and a wrong current password are explained; the new password signs in', mismatch.length > 0 && wrong.length > 0 && mismatch !== wrong)
      // Back to the QA password for the sections that follow.
      const { hashPassword } = await import('../server/src/security.ts')
      await api.store.updateUser(api.ids.users.admin, { passwordHash: await hashPassword(QA_ADMIN.password, 10) }, new Date())
      await fresh.context.close()
      await context.close()
    })

    await step('A sign-in that ends mid-way returns to the sign-in form', async () => {
      const { context, page } = await openConsole(api, { width: 1280, section: 'accounts' })
      await page.locator('[data-qa=admin-accounts]').waitFor()
      await api.store.deleteUserSessions(api.ids.users.admin)
      await page.click('[data-qa=admin-filter] [data-value=customers]')
      await page.locator('[data-qa=admin-sign-in]').waitFor({ timeout: 4000 })
      check('Signed out on the server: the console asks to sign in again (no broken screen)', (await count(page, '[data-qa=admin-sign-in]')) === 1)
      await context.close()
    })

    await step('Blocked from the console: customers and signed-out visitors', async () => {
      const { context, page } = await openPage({ width: 390, route: '/admin/orders', waitFor: '[data-qa=admin]', api })
      await signInAdmin(page, { email: QA_CUSTOMER.email, password: 'A-new-customer-pass-1' })
      await page.locator('[data-qa=admin-denied]').waitFor()
      const raw = await page.evaluate(async () => (await fetch('https://api.welambot.com/v1/admin/orders', { credentials: 'include' })).status)
      check('A customer is told they are not an admin, and the server refuses them (403)', (await count(page, '[data-qa=admin-orders]')) === 0 && raw === 403, String(raw))
      await context.close()
    })
  } finally {
    await api.close()
  }
  await backupsFlows()
}

// ---------------------------------------------------------------- the server's backup helper, stood around
const OPS = fileURLToPath(new URL('../server/deploy/bin/ops.py', import.meta.url))
const HOUR = 60 * 60 * 1000

/**
 * The server's backup helper (server/deploy/bin/ops.py) as it runs on the server: started the moment a request
 * file appears (systemd's path unit, stood in for), with the server's backup and restore scripts as small
 * fakes and Contabo as a local server holding two nightly images. `serve: false` only writes its first report.
 */
async function opsWorld({ serve = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'welambot-ops-qa-'))
  const ops = path.join(root, 'ops')
  const backups = path.join(root, 'backups')
  const bin = path.join(root, 'bin')
  for (const dir of [path.join(ops, 'requests'), path.join(ops, 'state'), backups, bin]) mkdirSync(dir, { recursive: true })
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  for (let i = 0; i < 10; i += 1) writeFileSync(path.join(backups, `daily-${stamp(Date.now() - (i + 1) * DAY)}.archive.gz`), Buffer.alloc(180_000 * (i + 1)))
  writeFileSync(path.join(backups, `pre-deploy-${stamp(Date.now() - 3 * HOUR)}.archive.gz`), Buffer.alloc(900_000))
  writeFileSync(path.join(bin, 'backup.sh'), `#!/usr/bin/env bash\nset -e\nf="${backups}/$1-$(date -u +%Y%m%d-%H%M%S).archive.gz"\nhead -c 1200000 /dev/zero >"$f"\necho "backup: $(basename "$f")"\n`)
  writeFileSync(path.join(bin, 'restore.sh'), `#!/usr/bin/env bash\nset -e\necho "$1" >>"${root}/restored"\necho "restore: the database is back to $1"\n`)
  chmodSync(path.join(bin, 'backup.sh'), 0o755)
  chmodSync(path.join(bin, 'restore.sh'), 0o755)

  const iso = (ms) => new Date(ms).toISOString()
  const contabo = {
    images: [
      { snapshotId: 'snap1001', name: 'auto-20261129-0445', createdDate: iso(Date.now() - 2 * DAY), autoDeleteDate: iso(Date.now() + 28 * DAY) },
      { snapshotId: 'snap1002', name: 'auto-20261130-0445', createdDate: iso(Date.now() - DAY), autoDeleteDate: iso(Date.now() + 29 * DAY) },
    ],
    calls: [],
  }
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const reply = (status, json = {}) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(json))
      }
      const url = request.url ?? ''
      contabo.calls.push(`${request.method} ${url}`)
      if (url === '/token') return reply(200, { access_token: 'qa-token' })
      if (request.headers.authorization !== 'Bearer qa-token') return reply(401)
      if (request.method === 'GET' && url.startsWith('/v1/compute/instances?')) return reply(200, { data: [{ instanceId: 4242, ipConfig: { v4: { ip: '203.0.113.7' } } }] })
      if (request.method === 'GET' && url === '/v1/compute/instances/4242') return reply(200, { data: [{ instanceId: 4242, status: 'running' }] })
      if (request.method === 'GET' && url.startsWith('/v1/compute/instances/4242/snapshots')) return reply(200, { data: contabo.images })
      if (request.method === 'POST' && url === '/v1/compute/instances/4242/snapshots') {
        if (contabo.images.length >= 2) return reply(409, { message: 'no free slot' })
        const { name } = JSON.parse(body)
        contabo.images.push({ snapshotId: `snap${1000 + contabo.calls.length}`, name, createdDate: iso(Date.now()), autoDeleteDate: iso(Date.now() + 30 * DAY) })
        return reply(201, { data: [contabo.images.at(-1)] })
      }
      if (request.method === 'DELETE') {
        contabo.images = contabo.images.filter((image) => !url.endsWith(`/${image.snapshotId}`))
        return reply(204)
      }
      if (request.method === 'POST' && url.endsWith('/rollback')) return reply(200, { data: [] })
      return reply(404)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  writeFileSync(path.join(root, 'contabo.env'), 'CONTABO_CLIENT_ID=qa\nCONTABO_CLIENT_SECRET=qa\nCONTABO_API_USER=qa@example.com\nCONTABO_API_PASSWORD=qa\nVPS_HOST=203.0.113.7\n')
  const env = {
    ...process.env,
    WELAMBOT_OPS_ROOT: ops,
    WELAMBOT_BACKUPS: backups,
    WELAMBOT_BIN: bin,
    WELAMBOT_CONTABO_ENV: path.join(root, 'contabo.env'),
    CONTABO_AUTH_URL: `${url}/token`,
    CONTABO_API_URL: url,
  }
  const runs = []
  const run = (command) =>
    new Promise((resolve) => {
      const child = spawn('python3', [OPS, command], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      child.stdout.on('data', (chunk) => (out += chunk))
      child.stderr.on('data', (chunk) => (out += chunk))
      child.on('exit', (code) => {
        runs.push({ command, code, out })
        resolve(code)
      })
    })
  await run('refresh')
  let working = false
  const timer = serve
    ? setInterval(async () => {
        if (working || !readdirSync(path.join(ops, 'requests')).some((name) => name.endsWith('.json'))) return
        working = true
        await run('run')
        working = false
      }, 150)
    : null
  return {
    ops,
    contabo,
    runs,
    restored: () => (existsSync(path.join(root, 'restored')) ? readFileSync(path.join(root, 'restored'), 'utf8').split('\n').filter(Boolean) : []),
    close: async () => {
      if (timer) clearInterval(timer)
      while (working) await new Promise((resolve) => setTimeout(resolve, 100))
      server.closeAllConnections()
      server.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

async function backupsFlows() {
  const world = await opsWorld()
  const api = await startRealApi({ opsDir: world.ops })
  try {
    await step('Backups and restore: a data backup and a full image with one click; each put back with YES', async () => {
      const { context, page, log } = await openConsole(api, { width: 1280, section: 'backups' })
      await page.locator('[data-qa=admin-backups]').waitFor()
      const images = () => page.locator('[data-qa=backup-image]').evaluateAll((rows) => rows.map((row) => ({ id: row.dataset.id, kind: row.dataset.kind, text: row.innerText })))
      const data = () => page.locator('[data-qa=backup-data]').evaluateAll((rows) => rows.map((row) => ({ name: row.dataset.name, kind: row.dataset.kind })))
      const lastDone = async (action) => {
        const last = page.locator(`[data-qa=backups-last][data-action=${action}]`)
        await last.waitFor({ timeout: 20000 })
        return last.getAttribute('data-ok')
      }
      const first = await images()
      check('The two nightly full images are listed, newest first, with when they were taken', first.length === 2 && first[0].id === 'snap1002' && first.every((row) => row.kind === 'auto' && /auto-2026/.test(row.text)), JSON.stringify(first.map((row) => row.id)))
      const shown = await data()
      check('Data backups, newest first: 8 shown, then all of them', shown.length === 8 && shown[0].kind === 'pre-deploy', JSON.stringify(shown.slice(0, 2)))
      await page.click('[data-qa=backups-show-all]')
      check('“Show all” lists every backup (10 daily, 1 before an update)', (await data()).length === 11)
      check('The server’s start time and the free space are shown', /\d/.test(await text(page, '[data-qa=backups-status]')) && (await text(page, '[data-qa=backups-data]')).includes('GB'))

      // One click: a data backup now.
      await page.click('[data-qa=backups-take-backup]')
      check('A data backup now: done by the server’s helper within seconds', (await lastDone('backup')) === 'true')
      const after = await data()
      check('…and it is the newest in the list, taken from the console', after.length === 12 && after[0].kind === 'manual', JSON.stringify(after[0]))

      // One click (and a question, since the oldest image goes): a full image now.
      await page.click('[data-qa=backups-take-image]')
      await waitOpen(page, 'admin-confirm')
      const replaces = await text(page, '[data-qa=backups-replaces]')
      check('Before a full image the console says which old image makes room for it', replaces.includes('auto-20261129-0445'), replaces)
      await page.click(`${dialog('admin-confirm')} [data-qa=admin-confirm-button]`)
      check('A full image now: asked of Contabo by the helper', (await lastDone('image')) === 'true')
      await page.waitForFunction(() => document.querySelector('[data-qa=backup-image]')?.dataset.kind === 'admin', null, { timeout: 10000 })
      const swapped = await images()
      check('The new image comes first (from the console), the oldest nightly one is gone; two kept', swapped.length === 2 && swapped[0].kind === 'admin' && swapped[1].id === 'snap1002', JSON.stringify(swapped.map((row) => `${row.id}:${row.kind}`)))
      check('Contabo was asked to delete the oldest, then to take the new one', world.contabo.calls.some((call) => call === 'DELETE /v1/compute/instances/4242/snapshots/snap1001') && world.contabo.calls.some((call) => call === 'POST /v1/compute/instances/4242/snapshots'))

      // A restore of the data: the word YES first.
      const target = (await data()).find((row) => row.kind === 'daily')
      await page.locator(`[data-qa=backup-data][data-name="${target.name}"] [data-qa=backup-data-restore]`).click()
      await waitOpen(page, 'backups-restore')
      const button = page.locator('[data-qa=backups-restore-confirm]')
      const disabledAtFirst = await button.isDisabled()
      await page.fill('[data-qa=backups-restore-word]', 'yes')
      const disabledLower = await button.isDisabled()
      await page.fill('[data-qa=backups-restore-word]', 'YES')
      check('The restore button waits for YES (in capitals)', disabledAtFirst && disabledLower && !(await button.isDisabled()))
      await button.click()
      check('The data goes back to the chosen backup (the server’s restore script, with its name)', (await lastDone('restore-backup')) === 'true' && world.restored().includes(target.name), world.restored().join())
      const audit = await api.store.listAudit(20)
      check('Each request is in the audit record, with who asked', ['backup.requested', 'image.requested', 'backup.restore_requested'].every((action) => audit.some((entry) => entry.action === action && entry.actorId === api.ids.users.admin)))

      // The whole server back to an image: the console waits for the server to stop and come back.
      const image = (await images())[1]
      await page.locator(`[data-qa=backup-image][data-id="${image.id}"] [data-qa=backup-image-restore]`).click()
      await waitOpen(page, 'backups-restore')
      await page.fill('[data-qa=backups-restore-word]', 'YES')
      await page.click('[data-qa=backups-restore-confirm]')
      await page.locator('[data-qa=backups-returning]').waitFor()
      check('Restoring the whole server: the console says so and waits for the server', (await page.locator('[data-qa=backups-returning] [data-phase]').getAttribute('data-phase')) === 'asked')
      const start = Date.now()
      while (!world.contabo.calls.some((call) => call.endsWith(`/snapshots/${image.id}/rollback`)) && Date.now() - start < 10000) await page.waitForTimeout(200)
      check('Contabo is asked to put the whole server back to that image', world.contabo.calls.some((call) => call === `POST /v1/compute/instances/4242/snapshots/${image.id}/rollback`))
      // The server goes away for a while (Contabo restores it), then answers again: the page opens again by itself.
      const away = (route) => route.abort('connectionrefused')
      await page.route('**/v1/admin/backups', away)
      await page.locator('[data-qa=backups-returning] [data-phase=down]').waitFor({ timeout: 10000 })
      await page.unroute('**/v1/admin/backups', away)
      await page.waitForEvent('load', { timeout: 15000 })
      await page.locator('[data-qa=admin-backups]').waitFor({ timeout: 15000 })
      check('…and when the server is back, the console opens again by itself', (await count(page, '[data-qa=backups-returning]')) === 0)

      const bad = unexpected(log, [...EXPECTED, /failed \/v1\/admin\/backups: net::ERR_CONNECTION_REFUSED/])
      check('No console errors or failed requests (but the server stopped on purpose)', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      check('The helper never failed and never printed a secret', world.runs.every((run) => run.code === 0 && !run.out.includes('CONTABO_CLIENT_SECRET')), world.runs.filter((run) => run.code !== 0).map((run) => run.out.slice(-200)).join(' | '))
      await shot(page, 'admin-backups-1280-ckb')
      await context.close()
    })

    await step('Backups on a phone: the same, one column; a restore can be cancelled', async () => {
      const { context, page } = await openConsole(api, { width: 390, lang: 'en', section: 'backups' })
      await page.locator('[data-qa=admin-backups]').waitFor()
      await page.locator('[data-qa=backup-data-restore]').first().click()
      await waitOpen(page, 'backups-restore')
      await page.click(`${dialog('backups-restore')} button:has-text("Cancel")`)
      await page.locator(dialog('backups-restore')).waitFor({ state: 'hidden' })
      const restoredBefore = world.restored().length
      await page.waitForTimeout(600)
      check('Cancelled: nothing is restored', world.restored().length === restoredBefore)
      const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check('No sideways scrolling at 390px', tooWide <= 0, `${tooWide}px`)
      await shot(page, 'admin-backups-390-en')
      await context.close()
    })

    await step('A phone, with long names: an address or an image’s name wraps; nothing pushes the menu button off the screen', async () => {
      const { context, page } = await openConsole(api, { width: 390, lang: 'ckb', section: 'backups' })
      await page.locator('[data-qa=backups-last], [data-qa=backups-running]').first().waitFor()
      // An admin's address and an image's name, long and without a space (the live server's console once widened to
      // 421px on a phone, and the menu button went past the screen's edge).
      const LONG = 'a.very.long.address.without.any.spaces.at.all@welambot-example.com'
      const spill = () =>
        page.evaluate(() => {
          const root = document.querySelector('[data-qa=admin]')
          root.style.overflowX = 'visible'
          const wide = document.documentElement.scrollWidth - window.innerWidth
          root.style.overflowX = ''
          return wide
        })
      const lengthen = (selectors) =>
        page.evaluate(
          ({ selectors, LONG }) => selectors.map((selector) => {
            const el = document.querySelector(selector)
            if (el) el.append(` · ${LONG}`)
            return Boolean(el)
          }),
          { selectors, LONG },
        )
      const backupsFound = await lengthen(['[data-qa=backups-last] p, [data-qa=backups-running] p', '[data-qa=backup-image] p', '[data-qa=backup-image] bdi'])
      const backupsSpill = await spill()
      check('Backups: a long address (who asked) and a long image name wrap within the screen', backupsFound.every(Boolean) && backupsSpill <= 0, `${JSON.stringify(backupsFound)} ${backupsSpill}px too wide`)
      await page.click('[data-qa=admin-menu]')
      await page.locator('[role=dialog][data-qa="admin-drawer"][data-state=open]').first().waitFor({ state: 'attached', timeout: 5000 })
      await page.click('[data-qa=admin-nav-item][data-section=logs]')
      await page.locator('[data-qa=admin][data-section=logs]').waitFor()
      await page.locator('[data-qa=log-row]').first().waitFor()
      const logsFound = await lengthen(['[data-qa=log-row] summary bdi', '[data-qa=log-row] summary > span.min-w-0 > span'])
      const logsSpill = await spill()
      check('Logs: a long address (who, what) wraps within the screen', logsFound.every(Boolean) && logsSpill <= 0, `${JSON.stringify(logsFound)} ${logsSpill}px too wide`)
      // The safety net: even something wider than the screen cannot widen the page past the menu button.
      await page.evaluate(() => {
        const wide = document.createElement('div')
        wide.dataset.qaWide = ''
        wide.style.width = '700px'
        wide.style.height = '4px'
        document.querySelector('main').append(wide)
      })
      const frame = await page.evaluate(() => {
        const box = document.querySelector('[data-qa=admin-menu]').getBoundingClientRect()
        return { wide: document.documentElement.scrollWidth - window.innerWidth, inner: window.innerWidth, left: Math.round(box.left), right: Math.round(box.right) }
      })
      check('Even a row wider than the screen does not widen the page; the menu button stays on the screen', frame.wide <= 0 && frame.inner === 390 && frame.left >= 0 && frame.right <= 390, JSON.stringify(frame))
      await page.click('[data-qa=admin-menu]', { timeout: 5000 })
      await page.locator('[role=dialog][data-qa="admin-drawer"][data-state=open]').first().waitFor({ state: 'attached', timeout: 5000 })
      check('…and it opens the menu', (await count(page, '[role=dialog][data-qa="admin-drawer"][data-state=open]')) >= 1)
      await context.close()
    })

    await step('A phone: no squeezed columns (the last backup, Facebook’s card with its button); the filter chips run to the screen’s edges and keep the chosen one in view', async () => {
      const { context, page } = await openConsole(api, { width: 390, lang: 'ckb', section: 'backups' })
      // The live server's console once showed the last backup's details as a column one word wide beside its state.
      await page.locator('[data-qa=backups-last]').waitFor({ timeout: 20000 })
      await settle(page)
      const backup = await page.evaluate(() => {
        const panel = document.querySelector('[data-qa=backups-status] > div')
        const details = document.querySelector('[data-qa=backups-last] > div')
        const pad = parseFloat(getComputedStyle(panel).paddingInlineStart) + parseFloat(getComputedStyle(panel).paddingInlineEnd)
        return { room: Math.round(panel.clientWidth - pad), details: Math.round(details.getBoundingClientRect().width) }
      })
      check('Backups: the last action’s details take the card’s full width, under its state', backup.details >= backup.room - 1, JSON.stringify(backup))
      await shot(page, 'admin-backups-status-390-ckb', false)

      // Facebook ready, as on the live server: its button once squeezed every line into a narrow column beside it.
      await context.route('**/v1/admin/facebook', (route) =>
        route.fulfill({
          json: {
            ready: true,
            appId: '1234567890',
            configId: '987654321012345',
            graphVersion: 'v27.0',
            secrets: { appSecret: true, tokenKey: true },
            addresses: { redirect: 'https://api.welambot.com/v1/auth/facebook/callback', webhook: 'https://api.welambot.com/v1/facebook/webhook', deauthorize: 'https://api.welambot.com/v1/facebook/deauthorize', dataDeletion: 'https://api.welambot.com/v1/facebook/data-deletion' },
            verifyToken: 'qa-verify-token',
            webhook: { ok: true, pageMessages: true, instagram: true, at: new Date().toISOString(), error: null },
            pages: { connected: 6, total: 6, problems: {}, messages: 6 },
            instagram: { ready: true, configId: '4262234680578916', accounts: { connected: 0, total: 0, problems: {}, messages: 0 } },
          },
        }),
      )
      await section(page, 'overview', '[data-qa=admin-facebook-subscribe]')
      await settle(page)
      const facebook = await page.evaluate(() => {
        const body = document.querySelector('[data-qa=admin-facebook-card] > div')
        const pad = parseFloat(getComputedStyle(body).paddingInlineStart) + parseFloat(getComputedStyle(body).paddingInlineEnd)
        const lines = [...body.querySelectorAll(':scope > p')]
        const button = document.querySelector('[data-qa=admin-facebook-subscribe]').getBoundingClientRect()
        return {
          room: Math.round(body.clientWidth - pad),
          narrowest: Math.round(Math.min(...lines.map((line) => line.getBoundingClientRect().width))),
          below: button.top >= lines[lines.length - 1].getBoundingClientRect().bottom - 0.5,
        }
      })
      check('Facebook ready: its lines take the card’s full width; the button sits under them', facebook.narrowest >= facebook.room - 1 && facebook.below, JSON.stringify(facebook))
      await page.locator('[data-qa=admin-facebook-card]').screenshot({ path: path.join(SHOTS, 'admin-facebook-ready-390-ckb.jpg'), type: 'jpeg', quality: 82 })
      const app = await page.evaluate(() => {
        const words = document.querySelector('[data-qa=admin-app-card] p')
        const link = document.querySelector('[data-qa=admin-app-card] a').getBoundingClientRect()
        return { below: link.top >= words.getBoundingClientRect().bottom - 0.5 }
      })
      check('The app’s card on a phone: its button under its words', app.below, JSON.stringify(app))

      // The chips: from one edge of the screen to the other, the first in line with the page (16px in); the chosen
      // one (All, first) in full view, and a chip tapped at the far edge scrolled into full view.
      // Measured at rest: a section comes in with a short slide, the page's content moving with it.
      await section(page, 'orders', '[data-qa=admin-row]')
      await settle(page)
      await shot(page, 'admin-orders-chips-390-ckb', false)
      const row = () =>
        page.evaluate(() => {
          const el = document.querySelector('[data-qa=admin-filter]')
          const box = el.getBoundingClientRect()
          const chips = [...el.querySelectorAll('[role=radio]')].map((chip) => {
            const r = chip.getBoundingClientRect()
            return { value: chip.dataset.value, checked: chip.getAttribute('aria-checked') === 'true', left: Math.round(r.left), right: Math.round(r.right) }
          })
          return { left: Math.round(box.left), right: Math.round(box.right), overflows: el.scrollWidth > el.clientWidth, chips }
        })
      const before = await row()
      const first = before.chips[0]
      const chosen = before.chips.find((chip) => chip.checked)
      check(
        'Orders’ chips: edge to edge, All first and chosen, in line with the page, in full view',
        before.left === 0 && before.right === 390 && first.value === 'all' && chosen?.value === 'all' && first.right === 390 - 16 && chosen.left >= 16,
        JSON.stringify(before),
      )
      // Tapped where it shows (the mouse, not Playwright's click, which would scroll it into view itself).
      const last = before.chips[before.chips.length - 1]
      const target = await page.locator(`[data-qa=admin-filter] [data-value=${last.value}]`).boundingBox()
      await page.mouse.click((Math.max(target.x, 0) + Math.min(target.x + target.width, 390)) / 2, target.y + target.height / 2)
      await page.waitForTimeout(400)
      await settle(page)
      await page.waitForTimeout(300)
      const after = await row()
      const tapped = after.chips.find((chip) => chip.value === last.value)
      check('A chip tapped at the far edge is scrolled into full view', !before.overflows || (tapped.checked && tapped.left >= 16 - 1 && tapped.right <= 390 - 16 + 1), JSON.stringify({ overflows: before.overflows, tapped }))
      await context.close()
    })
  } finally {
    await api.close()
    await world.close()
  }
}

// ---------------------------------------------------------------- design rules, every section
export async function adminLayout() {
  group('Admin console: design rules (every section × width × language × theme)')
  const world = await opsWorld({ serve: false })
  const api = await startRealApi({ opsDir: world.ops })
  const tally = new Map()
  const note = (screen, name, ok, label, detail) => {
    const key = `${screen}|${name}`
    const entry = tally.get(key) ?? { screen, name, runs: 0, fails: [] }
    entry.runs += 1
    if (!ok) entry.fails.push(`${label}: ${detail}`)
    tally.set(key, entry)
  }
  const combos = []
  for (const width of [320, 390, 768, 1280, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
  for (const width of [390, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'dark' })
  try {
    for (const { width, lang, theme } of combos) {
      const mobile = width < 1024
      const label = `${width}px ${lang} ${theme}`
      const { context, page, log } = await openConsole(api, { width, lang, theme })
      for (const name of SECTIONS) {
        if (name !== 'overview') await page.goto(ctx.BASE + pathOf(name))
        await page.locator(`[data-qa=admin][data-section=${name}]`).waitFor()
        await page.waitForFunction(() => !document.querySelector('[data-qa=screen-loader]'), null, { timeout: 5000 }).catch(() => undefined)
        await ready(page)
        await settle(page)
        const a = await page.evaluate(auditInPage, {
          minTarget: mobile ? 40 : 32,
          palette: [...PALETTE[theme], ...PALETTE.shared],
          iconColors: ICON_COLORS[theme],
          contentIcons: [...CONTENT_ICONS, ...ADMIN_ICONS],
        })
        // Measured without the console's sideways clip too: the clip is a safety net, not a way to hide a wide row.
        const spill = await page.evaluate(() => {
          const root = document.querySelector('[data-qa=admin]')
          root.style.overflowX = 'visible'
          const wide = document.documentElement.scrollWidth - window.innerWidth
          root.style.overflowX = ''
          return wide
        })
        note(name, 'no sideways scrolling (even without the console’s clip)', a.overflowX <= 0 && spill <= 0, label, `${Math.max(a.overflowX, spill)}px too wide`)
        note(name, 'touch targets ≥ 40px on phones, 32px on desktop', a.small.length === 0, label, a.small.slice(0, 2).map((t) => `${t.el} ${t.w}×${t.h}`).join('; '))
        note(name, 'every control has a name', a.unnamed.length === 0, label, a.unnamed.slice(0, 2).map((t) => t.el).join('; '))
        note(name, 'no clipped text', a.truncated.length === 0 || !FONTS_PRESENT, label, a.truncated.slice(0, 2).join('; '))
        note(name, 'text contrast meets WCAG AA', a.contrastFails.length === 0, label, a.contrastFails.slice(0, 2).map((c) => `${c.el} ${c.ratio}:1`).join('; '))
        const offScale = Object.keys(a.typeScale).filter((k) => !TYPE_SCALE.has(k))
        note(name, 'sizes only from the type scale', offScale.length === 0, label, offScale.map((k) => `${k} ${a.typeScale[k].sample[0]}`).join('; '))
        note(name, 'one font family (Rabar; for Kurdish and Arabic with their letters drawn higher, to the middle)', a.families.length === 1 && a.families[0] === RABAR[lang], label, a.families.join(', '))
        note(name, 'corners from the radius scale', a.rounded.length === 0, label, a.rounded.slice(0, 2).join('; '))
        note(name, 'buttons of one shape: the control height, 10px corners, 16px sides, at least 96px wide, 16px icons', a.buttons.length === 0, label, a.buttons.slice(0, 2).join('; '))
        note(name, 'colours only from the palette', a.offPalette.length === 0, label, a.offPalette.slice(0, 2).join('; '))
        note(name, 'icons: allowed ones, water blue (status icons in their status colour), stroke 2', a.icons.misplaced.length === 0 && a.icons.offColor.length === 0 && a.icons.offStroke === 0, label, [...a.icons.misplaced, ...a.icons.offColor].slice(0, 2).join('; ') + (a.icons.offStroke ? ` ${a.icons.offStroke} off stroke` : ''))
        note(name, 'one h1; main, header and navigation landmarks', a.headings === 1 && a.landmarks.main === 1 && a.landmarks.header >= 1 && (mobile || a.landmarks.nav >= 1), label, `h1=${a.headings} main=${a.landmarks.main} header=${a.landmarks.header} nav=${a.landmarks.nav}`)
        note(name, 'language and direction', a.lang === lang && a.dir === (lang === 'en' ? 'ltr' : 'rtl'), label, `${a.lang} ${a.dir}`)
        const current = await page.evaluate(() => [...document.querySelectorAll('[data-qa=admin-nav-item][aria-current=page]')].map((link) => link.dataset.section))
        note(name, 'desktop: the sidebar marks this section; phones: the menu button opens it', mobile ? (await count(page, '[data-qa=admin-menu]')) === 1 && current.length === 0 : current.join() === name, label, current.join())
        const frame = await page.evaluate(() => {
          const root = document.querySelector('[data-qa=admin]')
          const aside = root.querySelector('aside')
          const bar = document.querySelector('[data-qa=admin-bar]')
          return { bg: getComputedStyle(root).backgroundColor, aside: aside ? Math.round(aside.getBoundingClientRect().width) : 0, barBg: bar ? getComputedStyle(bar).backgroundColor : null }
        })
        const canvas = theme === 'light' ? 'rgb(246, 247, 249)' : 'rgb(11, 17, 27)'
        note(name, 'the customer app’s frame: the pale page, the bar on top, the 248px sidebar on desktop', frame.bg === canvas && frame.barBg === canvas && frame.aside === (mobile ? 0 : 248), label, JSON.stringify(frame))
        if ((width === 390 || width === 1440) && (lang === 'ckb' || theme === 'dark' || name === 'overview')) await shot(page, `admin-${name}-${width}-${lang}-${theme}`)
      }
      const bad = unexpected(log, EXPECTED)
      note('all sections', 'no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, label, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    }
  } finally {
    await api.close()
    await world.close()
  }
  for (const entry of tally.values()) {
    const detail = entry.fails.length ? `${entry.fails.length}/${entry.runs} failed — ${entry.fails.slice(0, 3).join(' · ')}` : `${entry.runs} checks`
    check(`admin ${entry.screen}: ${entry.name}`, entry.fails.length === 0, detail)
  }
}
