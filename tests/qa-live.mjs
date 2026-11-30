// The live app: the production build (npm run build) against Welambot's own server code, with Facebook
// stood in for. Signing in goes through Facebook's dialog and back; the page arrives with no plan and its
// owner starts the free plan with one tap; its posts are read from "Facebook"; a template is made and a post
// switched on; a comment is answered; a change the server refuses is undone with the reason; an order waits
// for its payment; a plan that ends switches the posts off and says so in the bell; a sign-in error is
// explained; signing out ends it. Run after the production build: node tests/qa-live.mjs
import { createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { redirectPage, startRealApi } from './qa-api.mjs'
import { check, ctx, dialog, group, OUT, openPage, results, SHOTS, startServer, step, unexpected, waitClosed, waitOpen } from './qa-lib.mjs'

const SECRET = 'qa-live-app-secret'
const PAGE_FB = '777001'
const DAY = 24 * 60 * 60 * 1000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAwMBAQCz4dEAAAAASUVORK5CYII=', 'base64')

/** Facebook's API as the server uses it, answering with one person, one page and its posts. */
class FakeGraph {
  calls = []
  async exchangeCode(code) {
    this.calls.push(['exchangeCode', code])
    return 'SHORT'
  }
  async longLived() {
    return 'LONG'
  }
  async me() {
    return { id: 'fbu_live', name: 'شیلان ئەحمەد' }
  }
  async pages() {
    return [{ id: PAGE_FB, name: 'شیلان شۆپ', username: 'shilanshop', link: 'https://www.facebook.com/shilanshop', accessToken: 'PAGE-TOKEN', tasks: ['MODERATE', 'MESSAGING', 'CREATE_CONTENT'] }]
  }
  async businesses() {
    return [{ id: 'biz_live', name: 'Shilan Trading' }]
  }
  async comment(commentId) {
    this.calls.push(['comment', commentId])
    return { fromId: 'psid_42', canReplyPrivately: true }
  }
  async subscribePage(pageId) {
    this.calls.push(['subscribePage', pageId])
  }
  async subscribeApp() {}
  async posts() {
    const day = (n) => new Date(Date.now() - n * DAY).toISOString()
    return [
      { id: `${PAGE_FB}_9001`, message: 'جلی زستانەی نوێ گەیشت', createdAt: day(1), image: 'https://scontent.qa/9001.jpg', link: null, reel: false },
      { id: `${PAGE_FB}_9002`, message: 'داشکاندنی کۆتایی هەفتە', createdAt: day(2), image: 'https://scontent.qa/9002.jpg', link: null, reel: false },
      { id: `${PAGE_FB}_9003`, message: 'پێڵاوی نوێ', createdAt: day(3), image: null, link: null, reel: false },
      { id: `${PAGE_FB}_9004`, message: 'ڕیڵێکی کورت', createdAt: day(4), image: null, link: 'https://www.facebook.com/reel/9004', reel: true },
    ]
  }
  async reply(commentId, _token, message) {
    this.calls.push(['reply', commentId, message])
    return `${commentId}_r`
  }
  async like(commentId) {
    this.calls.push(['like', commentId])
  }
  async privateReply(_page, _token, commentId, text) {
    this.calls.push(['privateReply', commentId, text])
  }
  async picture(personId) {
    this.calls.push(['picture', personId])
    return `https://scontent.qa/${personId}.jpg`
  }
}

async function main() {
  // Next to the main QA's report, which stays.
  mkdirSync(SHOTS, { recursive: true })
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `live-${name}.jpg`), type: 'jpeg', quality: 80, fullPage: true })
  const server = await startServer()
  ctx.BASE = `http://127.0.0.1:${server.address().port}`
  ctx.browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] })
  const graph = new FakeGraph()
  const api = await startRealApi({ facebook: { appSecret: SECRET, tokenKey: randomBytes(32), siteUrl: ctx.BASE }, graph })

  /** Facebook's dialog says yes at once and returns to the API with a code; pictures come from "Facebook". */
  async function standInFacebook(context) {
    await context.route('https://www.facebook.com/**', (route) => {
      const url = new URL(route.request().url())
      const back = `${url.searchParams.get('redirect_uri')}?code=QA-CODE&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}`
      return route.fulfill({ status: 200, contentType: 'text/html', body: redirectPage(back) })
    })
    for (const host of ['https://scontent.qa/**', 'https://graph.facebook.com/**']) await context.route(host, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  }

  const notify = async (commentId, postId, fromId = 'psid_42') => {
    const body = JSON.stringify({
      object: 'page',
      entry: [{ id: PAGE_FB, time: 1, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: commentId, post_id: postId, parent_id: postId, from: { id: fromId, name: 'Sara' }, message: 'نرخی چەندە؟' } }] }],
    })
    const signature = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
    const response = await fetch(`${api.base}/v1/facebook/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body })
    await api.app.replier.idle()
    return response.status
  }

  try {
    group('Live app: Facebook sign-in, posts, replies, orders')
    let pageId = ''

    await step('Sign-in through Facebook and back; the free plan started with one tap', async () => {
      const { context, page, log, db } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      const home = await page.evaluate(() => ({
        title: document.getElementById('screen-title')?.innerText ?? '',
        page: document.querySelector('[data-qa=home-page-switch]')?.innerText ?? '',
        plan: document.querySelector('[data-qa=plan-card]')?.innerText ?? '',
      }))
      check('Back from Facebook signed in, on Home, with the page chosen (it is the only one)', home.title.includes('شیلان') && home.page.includes('شیلان شۆپ'), JSON.stringify(home).slice(0, 160))
      check('The new page has no plan yet, and the free plan is the main button', home.plan.includes('بێ پلان') && (await page.locator('[data-qa=start-free]').count()) === 1, home.plan.replace(/\s+/g, ' ').slice(0, 80))
      check('The server asked the page to send its comments', graph.calls.some(([name, id]) => name === 'subscribePage' && id === PAGE_FB))
      await page.click('[data-qa=start-free]')
      await page.waitForFunction(() => document.querySelector('[data-qa=plan-card]')?.dataset.status === 'active', null, { timeout: 8000 })
      const stored = await api.store.findPageByExternalId('facebook', PAGE_FB)
      pageId = stored?.id ?? ''
      check('One tap: the server starts the free plan (30 days), once for this page', stored?.plan?.packageId === 'free' && Boolean(stored?.freeTrialAt) && Math.round((stored.plan.endsAt - stored.plan.startsAt) / DAY) === 30 && (await page.locator('[data-qa=start-free]').count()) === 0)

      await page.locator('[data-qa=post-card]').first().waitFor()
      const cards = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => ({ id: c.dataset.post, img: c.querySelector('[data-qa=picture] img:not([data-qa=picture-mark])')?.getAttribute('src') ?? null })))
      check('Its posts come from Facebook, with their pictures', cards.length === 3 && cards[0].id === `${PAGE_FB}_9001` && cards[0].img === 'https://scontent.qa/9001.jpg', JSON.stringify(cards).slice(0, 160))
      await shot(page, 'home')

      // Switching a post on without a template: the panel asks for one; a new one is made right there.
      await page.click(`[data-post="${PAGE_FB}_9001"] [data-qa=post-switch]`)
      await waitOpen(page, 'reply')
      await page.click('[data-qa=new-template]')
      await page.fill(`${dialog('reply')} [data-qa=template-name]`, 'بەخێرهاتن')
      await page.fill(`${dialog('reply')} [data-qa=reply-text]`, 'سوپاس، نرخەکەمان بۆ ناردیت')
      await page.click(`${dialog('reply')} [data-qa=dm-switch]`)
      await page.fill(`${dialog('reply')} [data-qa=dm-text]`, 'نرخی ئەم جلە ٢٥ هەزار دینارە.')
      check('Live, the template has no image option (one private message per comment: the text)', (await page.locator(`${dialog('reply')} [data-qa=images-switch]`).count()) === 0)
      await page.click(`${dialog('reply')} [data-qa=template-save]`)
      await page.locator(`${dialog('reply')} [data-qa=template-option]`).first().waitFor()
      await page.click('[data-qa=reply-save]')
      await waitClosed(page, 'reply')
      await page.waitForFunction((id) => document.querySelector(`[data-post="${id}"]`)?.dataset.active === 'true', `${PAGE_FB}_9001`)
      let setting = null
      for (let i = 0; i < 40 && !setting?.active; i++) {
        await page.waitForTimeout(100)
        setting = await api.store.findPostSetting(pageId, `${PAGE_FB}_9001`)
      }
      const templates = await api.store.listTemplates(stored?.ownerId ?? '')
      check('The template and the switch are saved on the server', setting?.active === true && templates.length === 1 && setting.templateId === templates[0]?.id, JSON.stringify({ active: setting?.active, template: setting?.templateId, templates: templates.map((t) => t.id) }))

      // A comment on that post is answered: the text, and the private message.
      check('Facebook’s notification is accepted', (await notify('cmt_1', `${PAGE_FB}_9001`)) === 200)
      const reply = graph.calls.find(([name, id]) => name === 'reply' && id === 'cmt_1')
      const dm = graph.calls.find(([name, id]) => name === 'privateReply' && id === 'cmt_1')
      // New templates mention the commenter by default: their name starts the reply.
      const mention = templates[0]?.tag ? '@[psid_42] ' : ''
      check('The comment gets the template’s reply (the commenter mentioned first) and the private message', reply?.[2] === `${mention}سوپاس، نرخەکەمان بۆ ناردیت` && dm?.[2] === 'نرخی ئەم جلە ٢٥ هەزار دینارە.', JSON.stringify([reply, dm]))
      await notify('cmt_2', `${PAGE_FB}_9002`)
      check('A comment on a post that is off is left alone', !graph.calls.some(([name, id]) => name === 'reply' && id === 'cmt_2'))

      // Statistics, counted by the server from what really happened: one comment, replied and messaged (the post
      // does not like comments: new posts start with liking off).
      await page.click('[data-qa=menu-button]')
      await waitOpen(page, 'menu')
      await page.click(`${dialog('menu')} [data-qa=nav-item][href="/stats"]`)
      await page.locator('[data-qa=stats-figures]').waitFor({ timeout: 8000 })
      const figures = await page.evaluate(() => [...document.querySelectorAll('[data-qa=stats-figures] [data-qa=figure-value]')].map((v) => v.innerText.trim()))
      const bars = await page.locator('[data-qa=stats-chart] [data-qa=chart-bar]').count()
      check('Statistics come from the server: 1 comment, 1 reply, no like, 1 private message; today’s column', figures.join() === '1,1,0,1' && bars === 1, `${figures.join()} · ${bars} column`)
      await page.goto(`${ctx.BASE}/home`)
      await page.locator('[data-qa=post-card]').first().waitFor()

      // The server refuses a change the app allowed (the plan ended meanwhile): undone, with the reason.
      await api.store.updatePage(pageId, { plan: null }, new Date())
      await page.click(`[data-post="${PAGE_FB}_9002"] [data-qa=post-switch]`)
      await waitOpen(page, 'reply')
      await page.locator(`${dialog('reply')} [data-qa=template-option]`).first().click()
      await page.click('[data-qa=reply-save]')
      await waitClosed(page, 'reply')
      await page.waitForFunction((id) => document.querySelector(`[data-post="${id}"]`)?.dataset.active === 'false', `${PAGE_FB}_9002`, { timeout: 5000 })
      const toasts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText))
      check('A change the server refuses is undone and the reason shows', toasts.some((t) => t.includes('پلانی چالاکی نییە')), JSON.stringify(toasts))

      const bad = unexpected(log, [/409 \/v1\/my\/pages/, /status of 409/])
      check('No console errors or failed requests (besides the refusal itself)', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))

      // An ended plan: a package is ordered, and the order waits for its payment.
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 10, startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      await page.goto(`${ctx.BASE}/plans`)
      // On a timeout, say where the page was and what it showed (CI has no screen to look at).
      const where = async (what) => {
        const state = await page.evaluate(() => ({ path: location.pathname, main: (document.querySelector('main') ?? document.body).innerText.replace(/\s+/g, ' ').slice(0, 300) })).catch(() => ({}))
        return `${what} — at ${state.path}: ${state.main} | errors: ${[...log.errors, ...log.failed].slice(-3).join(' | ')}`
      }
      const until = (selector, what) => page.locator(selector).first().waitFor({ timeout: 15000 }).catch(async (error) => {
        throw new Error(`${error.message.split('\n')[0]} waiting for ${await where(what)}`)
      })
      await until('[data-qa=plans-screen]', 'Plans')
      await until('[data-qa=package-option]', 'the packages')
      await page.click('[data-qa=package-option][data-package=basic]')
      await page.click('[data-qa=buy]')
      await page.waitForURL('**/plans/checkout/basic')
      await until('[data-qa=checkout]', 'the order summary')
      const checkout = await page.evaluate(() => ({ text: document.querySelector('[data-qa=checkout]')?.innerText ?? '', pay: document.querySelector('[data-qa=pay]')?.innerText ?? '' }))
      check('Live, the checkout sends an order (no payment in the app yet), and says how it is paid', checkout.pay.includes('ناردنی داواکاری') && checkout.text.includes('پەیوەندیت پێوە دەکات'), checkout.pay)
      await page.click('[data-qa=pay]')
      await until('[data-qa=checkout-success]', 'the order sent')
      check('…the order is sent, and its summary opens at its own address, waiting for payment', (await page.innerText('[data-qa=checkout-success]')).includes('داواکارییەکە نێردرا') && /\/plans\/history\/[A-Za-z0-9_-]+$/.test(page.url()) && (await page.getAttribute('[data-qa=receipt] [data-qa=order-status]', 'data-status')) === 'pending')
      await page.goto(`${ctx.BASE}/plans`)
      await until('[data-qa=plans-pending]', 'the order waiting for payment')
      check('Plans now shows the order waiting for payment, with nothing else to buy', (await page.locator('[data-qa=package-option]').count()) === 0)
      await shot(page, 'plans-pending')
      const orders = await api.store.listOrders({ limit: 10, pageId })
      check('The server has the order, waiting for payment', orders.length === 1 && orders[0]?.status === 'pending' && orders[0]?.packageId === 'basic', JSON.stringify(orders.map((o) => o.status)))
      await page.goto(`${ctx.BASE}/plans/history`)
      await page.locator('[data-qa=history]').waitFor()
      check('History lists it as waiting for payment', (await page.innerText('[data-qa=order-status]')).includes('چاوەڕێی پارەدان'))

      // The plan that ended yesterday: the server switches the page's posts off and tells its owner, in the bell
      // (the stand-in's other pages with an ended plan are finished too: that is why `closed` may be more).
      const swept = await api.app.sweep.run()
      const after = await api.store.findPostSetting(pageId, `${PAGE_FB}_9001`)
      check('A plan that ended: its post is switched off on the server (the template stays)', swept.closed >= 1 && swept.posts === 1 && after?.active === false && Boolean(after?.templateId), JSON.stringify(swept))
      await page.goto(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      const told = await page.evaluate(() => [...document.querySelectorAll('[data-qa=notification]')].map((n) => n.innerText.replace(/\s+/g, ' ')))
      check('…and the bell says so in Kurdish, with the page and the posts that stopped', told.some((line) => line.includes('پلانەکەت کۆتایی هات') && line.includes('شیلان شۆپ') && line.includes('1 پۆست')), told.join(' | ').slice(0, 240))
      await page.keyboard.press('Escape')
      await waitClosed(page, 'notifications')

      // Profile: the Facebook profile picture comes through the API (its redirect to Facebook's copy is checked
      // by the server's tests; here, that the account card asks for it).
      await page.goto(`${ctx.BASE}/profile`)
      await page.locator('[data-qa=profile-screen]').waitFor()
      for (let i = 0; i < 50 && !db.calls.includes('GET /v1/my/picture'); i++) await page.waitForTimeout(100)
      const asked = db.calls.includes('GET /v1/my/picture')
      check('Profile shows the Facebook picture: the account card asks the API for it', asked && graph.calls.some(([name]) => name === 'picture'), db.calls.filter((c) => c.includes('picture')).join(', '))

      // Signing out.
      await page.click('[data-qa=logout]')
      await waitOpen(page, 'confirm')
      await page.click('[data-qa=confirm-yes]')
      await page.locator('[data-qa=landing]').waitFor()
      await page.goto(`${ctx.BASE}/home`)
      await page.waitForURL(/\/login\?next=/)
      check('Signed out, the app screens ask to sign in again', true)
      await context.close()
    })

    await step('A sign-in that came back without signing in says why', async () => {
      const { context, page } = await openPage({ width: 390, route: '/login?error=facebook_cancelled', api, waitFor: '[data-qa=login]' })
      await page.locator('[data-qa=login-error]').waitFor()
      check('The reason shows above the Facebook button', (await page.innerText('[data-qa=login-error]')).includes('تەواو نەکرا'))
      await shot(page, 'login-error')
      await context.close()
    })
  } finally {
    await ctx.browser.close()
    await api.close()
    server.close()
    const failed = results.filter((r) => r.status === 'fail')
    writeFileSync(path.join(OUT, 'live-report.json'), JSON.stringify({ results }, null, 2))
    console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (live app).`)
    process.exitCode = failed.length ? 1 : 0
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
