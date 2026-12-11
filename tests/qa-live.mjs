// The live app: the production build (npm run build) against Welambot's own server code, with Meta stood in
// for. Signing in goes through Facebook's dialog and back; the page arrives with no plan and its owner starts
// the free plan with one tap on Home (once per Facebook account); its posts are read from "Facebook"; a template is made with pictures and a post
// switched on; a comment is answered, and a tap on the message's button sends the pictures; a change the
// server refuses is undone with the reason; a post's settings are saved one after another, an older answer
// never undoes a newer tap, one changed elsewhere is refused with the latest state and why, and replies a
// plan's end turns off say why on the post; an order waits for its payment; a plan that ends switches the
// posts off and says so in the bell; a template's question answers the price by itself, and a notice reaches the
// open app at once; an Instagram account is connected through Unified Login and answered like a page; the
// message builder's parts (pictures, text, a voice recorded in the browser) go in order after the first tap; an
// order is paid with FastPay (stood in for) in its app, by its QR and on its website, and
// refunded from the console; a sign-in error is explained; signing out ends it. Run after the production build:
// node tests/qa-live.mjs
import { createDecipheriv, createECDH, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { chromium } from 'playwright'
import { QA_ADMIN, redirectPage, startRealApi } from './qa-api.mjs'
import { check, ctx, dialog, group, OUT, openPage, results, ROOT, settle, SHOTS, startServer, step, unexpected, waitClosed, waitOpen } from './qa-lib.mjs'

const SECRET = 'qa-live-app-secret'
const PAGE_FB = '777001'
const IG_ACCOUNT = '17841400000000777'
const IG_CONFIG = '4262234680578916'
const DAY = 24 * 60 * 60 * 1000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAwMBAQCz4dEAAAAASUVORK5CYII=', 'base64')

/** A real PNG of one colour, `size` pixels square (the app makes it a JPEG before it sends it). */
function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    let c = (crc ^ byte) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
function solidPng(size, rgb) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size * 3 }, (_, i) => rgb[i % 3]))])
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}

/** Meta's API as the server uses it: one person, one page and its posts; one Instagram account and its posts. */
class FakeGraph {
  calls = []
  async exchangeCode(code) {
    this.calls.push(['exchangeCode', code])
    return 'SHORT'
  }
  async longLived() {
    return 'LONG'
  }
  // Another Facebook account, and one whose sign-in brings no page (none chosen in Facebook's window).
  person = null
  noPages = false
  async me() {
    return this.person ?? { id: 'fbu_live', name: 'شیلان ئەحمەد' }
  }
  async pages() {
    if (this.noPages) return []
    return [{ id: PAGE_FB, name: 'شیلان شۆپ', username: 'shilanshop', link: 'https://www.facebook.com/shilanshop', accessToken: 'PAGE-TOKEN', tasks: ['MODERATE', 'MESSAGING', 'CREATE_CONTENT'] }]
  }
  async businesses() {
    return [{ id: 'biz_live', name: 'Shilan Trading' }]
  }
  async comment(commentId) {
    this.calls.push(['comment', commentId])
    return { fromId: 'psid_42', canReplyPrivately: true }
  }
  async subscribePage(pageId, _token, fields) {
    this.calls.push(['subscribePage', pageId, fields])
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
  /** A reel's video file on Facebook's video server (the posts have none). */
  async video(postId, _token, platform) {
    this.calls.push(['video', postId, platform])
    return postId === `${PAGE_FB}_9004` ? 'https://video.qa.fbcdn.net/9004.mp4' : null
  }
  async reply(commentId, _token, message) {
    this.calls.push(['reply', commentId, message])
    return `${commentId}_r`
  }
  async like(commentId) {
    this.calls.push(['like', commentId])
  }
  /** The private message as sent: its text (null for a voice note or cards), its first quick reply, who sent it, and the whole message. */
  async privateReply(sender, _token, commentId, message) {
    this.calls.push(['privateReply', commentId, message.text ?? null, message.quickReplies?.[0] ?? null, sender, structuredClone(message)])
    return { recipientId: sender === IG_ACCOUNT ? 'igsid_42' : 'psid_42' }
  }
  async sendImages(platform, sender, _token, recipientId, urls) {
    this.calls.push(['sendImages', platform, sender, recipientId, [...urls]])
  }
  /** One file (a voice note) by its address, with quick replies if any. */
  async sendAttachment(platform, sender, _token, recipientId, attachment, quickReplies = null) {
    this.calls.push(['sendAttachment', platform, sender, recipientId, { ...attachment }, quickReplies ? structuredClone(quickReplies) : null])
  }
  /** A message in the buyer's Messenger conversation (the text part, after the first tap). */
  async sendMessage(sender, _token, recipientId, message) {
    this.calls.push(['sendMessage', sender, recipientId, structuredClone(message)])
  }
  async picture(personId) {
    this.calls.push(['picture', personId])
    return `https://scontent.qa/${personId}.jpg`
  }
  // Instagram, through Unified Login.
  async tokenInfo() {
    return { appId: '1873196597026505', valid: true, scopes: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'] }
  }
  async integrationUser() {
    return { id: 'sysu_live', businessId: 'biz_live' }
  }
  async instagramAccounts() {
    this.calls.push(['instagramAccounts'])
    return [{ id: IG_ACCOUNT, username: 'shilan.style', name: 'شیلان ستایل' }]
  }
  async instagramPicture(accountId) {
    return `https://scontent.qa/${accountId}.jpg`
  }
  async subscribeInstagram(accountId, _token, fields) {
    this.calls.push(['subscribeInstagram', accountId, fields])
  }
  async instagramMedia() {
    const day = (n) => new Date(Date.now() - n * DAY).toISOString()
    return [
      { id: '17900000000000771', message: 'قاپووتی زستانە', createdAt: day(1), image: 'https://scontent.qa/ig-1.jpg', link: 'https://www.instagram.com/p/QA1/', reel: false },
      { id: '17900000000000772', message: 'ڕیڵی جلەکان', createdAt: day(2), image: 'https://scontent.qa/ig-2.jpg', link: 'https://www.instagram.com/reel/QA2/', reel: true },
    ]
  }
  async instagramComment(commentId) {
    this.calls.push(['instagramComment', commentId])
    return { fromId: 'igsid_42', canReplyPrivately: null }
  }
  async instagramReply(commentId, _token, message) {
    this.calls.push(['instagramReply', commentId, message])
    return `${commentId}9`
  }
  async instagramLike(accountId, _token, commentId) {
    this.calls.push(['instagramLike', accountId, commentId])
  }
}

async function main() {
  // Next to the main QA's report, which stays.
  mkdirSync(SHOTS, { recursive: true })
  // Taken once the screen has stopped moving (a screen sliding in, a sheet opening), so it shows the screen at rest.
  const shot = async (page, name) => {
    await settle(page)
    return page.screenshot({ path: path.join(SHOTS, `live-${name}.jpg`), type: 'jpeg', quality: 80, fullPage: true })
  }
  const server = await startServer()
  ctx.BASE = `http://127.0.0.1:${server.address().port}`
  // A fake microphone (a tone), allowed without asking: the template editor's recorder is tested for real.
  ctx.browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const graph = new FakeGraph()
  const api = await startRealApi({ facebook: { appSecret: SECRET, tokenKey: randomBytes(32), siteUrl: ctx.BASE, igConfigId: IG_CONFIG }, graph })

  /** Facebook's dialog says yes at once and returns to the API with a code; pictures come from "Facebook". */
  async function standInFacebook(context) {
    await context.route('https://www.facebook.com/**', (route) => {
      const url = new URL(route.request().url())
      const back = `${url.searchParams.get('redirect_uri')}?code=QA-CODE&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}`
      return route.fulfill({ status: 200, contentType: 'text/html', body: redirectPage(back) })
    })
    for (const host of ['https://scontent.qa/**', 'https://graph.facebook.com/**']) await context.route(host, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  }

  /** A signed notification from Meta to the webhook; the replies and pictures it starts are awaited. */
  const deliver = async (payload) => {
    const body = JSON.stringify(payload)
    const signature = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
    const response = await fetch(`${api.base}/v1/facebook/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body })
    await api.app.replier.idle()
    return response.status
  }
  /** The person taps the private message's button (a quick reply carrying its payload); Meta gives every message its own id. */
  let taps = 0
  const tap = (object, account, sender, payload) =>
    deliver({ object, entry: [{ id: account, time: 1, messaging: [{ sender: { id: sender }, recipient: { id: account }, timestamp: 1, message: { mid: `m_qa_${(taps += 1)}`, text: 'وێنەکان ببینە', quick_reply: { payload } } }] }] })

  const notify = async (commentId, postId, fromId = 'psid_42', message = 'نرخی چەندە؟') => {
    const body = JSON.stringify({
      object: 'page',
      entry: [{ id: PAGE_FB, time: 1, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: commentId, post_id: postId, parent_id: postId, from: { id: fromId, name: 'Sara' }, message } }] }],
    })
    const signature = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
    const response = await fetch(`${api.base}/v1/facebook/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body })
    await api.app.replier.idle()
    return response.status
  }

  try {
    group('Live app: Facebook sign-in, posts, replies, plans')
    let pageId = ''

    await step('Sign-in through Facebook and back; the free plan offered on Home and started with one tap, without a reload', async () => {
      const { context, page, log, db } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      const home = await page.evaluate(() => ({
        title: document.getElementById('screen-title')?.innerText ?? '',
        page: document.querySelector('[data-qa=home-page-switch]')?.innerText ?? '',
      }))
      check('Back from Facebook signed in, on Home, with the page chosen (it is the only one)', home.title.includes('شیلان') && home.page.includes('شیلان شۆپ'), JSON.stringify(home).slice(0, 160))
      // A new Facebook account: nothing started by itself; the free plan is offerCard on Home, as one button.
      await page.locator('[data-qa=free-offer]').waitFor({ timeout: 8000 })
      const offerCard = await page.evaluate(() => ({
        title: document.querySelector('[data-qa=free-offer-title]')?.innerText ?? '',
        line: document.querySelector('[data-qa=free-offer-line]')?.innerText ?? '',
        button: document.querySelector('[data-qa=free-activate]')?.innerText ?? '',
        planCard: document.querySelectorAll('[data-qa=plan-card]').length,
      }))
      const before = await api.store.findPageByExternalId('facebook', PAGE_FB)
      check(
        'The new page has no plan yet (none started by itself): Home offers the free plan, “30 days free, for all your pages”, with its button',
        before?.plan === null && offerCard.title === 'پلانی بێبەرامبەر' && offerCard.line.includes('30') && offerCard.button === 'چالاککردن' && offerCard.planCard === 0,
        JSON.stringify(offerCard),
      )
      check('The server asked the page to send its comments', graph.calls.some(([name, id]) => name === 'subscribePage' && id === PAGE_FB))
      // One tap: the server starts it, and Home shows the running plan at once (no reload: a mark on the window stays).
      await page.evaluate(() => {
        window.__qaStay = true
      })
      await page.click('[data-qa=free-activate]')
      await page.waitForFunction(() => document.querySelector('a[data-qa=plan-card]')?.dataset.status === 'active', null, { timeout: 8000 })
      const stored = await api.store.findPageByExternalId('facebook', PAGE_FB)
      pageId = stored?.id ?? ''
      check('One tap: the server starts the free plan (30 days), once for this page', stored?.plan?.packageId === 'free' && Boolean(stored?.freeTrialAt) && Math.round((stored.plan.endsAt - stored.plan.startsAt) / DAY) === 30)
      const atOnce = await page.evaluate(() => ({ stayed: window.__qaStay === true, offer: document.querySelectorAll('[data-qa=free-offer]').length, badge: document.querySelector('[data-qa=home-page-switch] [data-qa=plan-badge]')?.textContent ?? null }))
      check('…shown at once on Home, without a reload: the offer gone, the plan card in its place, the page now “Free”', atOnce.stayed && atOnce.offer === 0 && atOnce.badge === 'Free', JSON.stringify(atOnce))
      // The end as the server keeps it (the moment it started, 30 days on): its day in Erbil, as year/month/day.
      const erbil = new Date((stored?.plan?.endsAt.getTime() ?? 0) + 3 * 60 * 60 * 1000)
      const endDay = `${erbil.getUTCFullYear()}/${String(erbil.getUTCMonth() + 1).padStart(2, '0')}/${String(erbil.getUTCDate()).padStart(2, '0')}`
      const planCard = (await page.locator('[data-qa=plan-card]').innerText()).replace(/\s+/g, ' ')
      check('Home: the free plan, active, until the server’s own end (its day in Erbil, year/month/day; no time)', planCard.includes('بێبەرامبەر') && planCard.includes('چالاک') && planCard.includes(`کارایە تا ${endDay}`) && !planCard.includes('کاتژمێر'), planCard)

      await page.locator('[data-qa=post-card]').first().waitFor()
      // The post's own picture (the card's first picture is the page's, beside its name).
      const cards = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => ({ id: c.dataset.post, img: c.querySelector('[data-qa=post-picture] [data-qa=picture] img:not([data-qa=picture-mark])')?.getAttribute('src') ?? null })))
      check('Its posts come from Facebook, with their pictures', cards.length === 3 && cards[0].id === `${PAGE_FB}_9001` && cards[0].img === 'https://scontent.qa/9001.jpg', JSON.stringify(cards).slice(0, 160))
      await shot(page, 'home')

      // Switching a post on without a template: the panel asks for one; a new one is made right there.
      await page.click(`[data-post="${PAGE_FB}_9001"] [data-qa=post-switch]`)
      await waitOpen(page, 'reply')
      await page.click('[data-qa=new-template]')
      await page.fill(`${dialog('reply')} [data-qa=template-name]`, 'بەخێرهاتن')
      await page.fill(`${dialog('reply')} [data-qa=reply-text]`, 'سوپاس، نرخەکەمان بۆ ناردیت')
      // The private message and a picture, each a row to tick; the pictures are made JPEGs in the browser, sent to
      // the server and shown at once.
      await page.click(`${dialog('reply')} [data-qa=message-switch]`)
      await page.fill(`${dialog('reply')} [data-qa=message-text]`, 'نرخی ئەم جلە ٢٥ هەزار دینارە.')
      await page.click(`${dialog('reply')} [data-qa=picture-switch]`)
      await page.setInputFiles(`${dialog('reply')} [data-qa=picture-input]`, [
        { name: 'red.png', mimeType: 'image/png', buffer: solidPng(96, [220, 40, 60]) },
        { name: 'blue.png', mimeType: 'image/png', buffer: solidPng(80, [30, 90, 220]) },
      ])
      await page.waitForFunction(() => document.querySelectorAll('[data-qa=picture-item]').length === 2 && document.querySelectorAll('[data-qa=picture-uploading]').length === 0, null, { timeout: 10000 })
      const shown = await page.evaluate(() => [...document.querySelectorAll('[data-qa=picture-item] [data-qa=picture] img:not([data-qa=picture-mark])')].map((img) => img.getAttribute('src')))
      check('Live, pictures go to the server and show from their address there', shown.length === 2 && shown.every((src) => /^https:\/\/api\.welambot\.com\/v1\/media\/[A-Za-z0-9_-]{22}\.jpg$/.test(src ?? '')), JSON.stringify(shown))
      check('The preview shows the message with the button that brings them (its ready words), then the pictures after the tap', (await page.locator(`${dialog('reply')} [data-qa=preview-button]`).first().innerText()).includes('وێنەکان ببینە'))
      check('The free plan has the whole form: nothing in it is locked', (await page.locator(`${dialog('reply')} [data-qa=composer-lock], ${dialog('reply')} [data-qa=paid-lock]`).count()) === 0)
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
      const media = await Promise.all((templates[0]?.images ?? []).map((id) => api.store.findMedia(id)))
      check(
        'The template keeps its blocks (text, pictures), its 2 pictures (JPEGs the browser made, at most 1600 pixels) and an empty button (the ready words are used)',
        templates[0]?.blocks?.join() === 'text,images' && templates[0]?.moreButton === '' && media.length === 2 && media.every((m) => m?.type === 'image/jpeg' && m.width >= 80 && m.width <= 1600 && m.data[0] === 0xff && m.data[1] === 0xd8),
        JSON.stringify(media.map((m) => m && [m.type, m.width, m.height, m.size])),
      )

      // A comment on that post is answered: the text, and the private message.
      check('Facebook’s notification is accepted', (await notify('cmt_1', `${PAGE_FB}_9001`)) === 200)
      const reply = graph.calls.find(([name, id]) => name === 'reply' && id === 'cmt_1')
      const dm = graph.calls.find(([name, id]) => name === 'privateReply' && id === 'cmt_1')
      // New templates mention the commenter by default: their name starts the reply.
      const mention = templates[0]?.tag ? '@[psid_42] ' : ''
      check('The comment gets the template’s reply (the commenter mentioned first) and the private message', reply?.[2] === `${mention}سوپاس، نرخەکەمان بۆ ناردیت` && dm?.[2] === 'نرخی ئەم جلە ٢٥ هەزار دینارە.', JSON.stringify([reply, dm]))
      check('…which carries the continue button as a quick reply (Meta allows one message per comment)', dm?.[3]?.title === 'وێنەکان ببینە' && /^WB_MORE:io_[0-9a-f]{24}$/.test(dm?.[3]?.payload ?? ''), JSON.stringify(dm?.[3]))
      // The person taps it: the pictures go, in one message, from the addresses Meta fetches.
      check('The tap’s notification is accepted', (await tap('page', PAGE_FB, 'psid_42', dm?.[3]?.payload)) === 200)
      const sent = graph.calls.find(([name]) => name === 'sendImages')
      check('A tap on the button sends both pictures to that person, once', sent?.[1] === 'facebook' && sent?.[3] === 'psid_42' && sent?.[4]?.length === 2 && sent[4].every((url) => url.startsWith('https://api.welambot.com/v1/media/')), JSON.stringify(sent))
      await tap('page', PAGE_FB, 'psid_42', dm?.[3]?.payload)
      check('…tapped again, nothing more goes', graph.calls.filter(([name]) => name === 'sendImages').length === 1)
      const served = await fetch(`${api.base}${new URL(sent?.[4]?.[0] ?? 'https://x/none').pathname}`)
      check('Meta can fetch each picture from its address: a JPEG, cached for long', served.status === 200 && served.headers.get('content-type') === 'image/jpeg' && /immutable/.test(served.headers.get('cache-control') ?? ''), `${served.status} ${served.headers.get('content-type')}`)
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
      const steps = await page.evaluate(() => [...document.querySelectorAll('[data-qa=plans-pending] [data-qa=pending-steps] li')].map((li) => ({ state: li.dataset.state, now: li.getAttribute('aria-current'), text: li.innerText.trim() })))
      check(
        '…and where it is: sent (done), its payment (now), the plan on (next)',
        steps.map((step) => step.state).join() === 'done,now,next' && steps[1]?.now === 'step' && steps[1]?.text === 'پارەدان' && steps.filter((step) => step.now).length === 1,
        JSON.stringify(steps),
      )
      check('Without FastPay, support on Telegram is its button, and cancelling is under it', (await page.innerText('[data-qa=plans-pending] a.wb-solid[data-qa=pending-contact]')).includes('پەیوەندی لە تێلێگرام') && (await page.innerText('[data-qa=plans-pending] [data-qa=order-cancel]')).includes('هەڵوەشاندنەوەی داواکاری'))
      await shot(page, 'plans-pending')
      const orders = await api.store.listOrders({ limit: 10, pageId })
      check('The server has the order, waiting for payment', orders.length === 1 && orders[0]?.status === 'pending' && orders[0]?.packageId === 'basic', JSON.stringify(orders.map((o) => o.status)))
      await page.goto(`${ctx.BASE}/plans/history`)
      await page.locator('[data-qa=history]').waitFor()
      check('History lists it as waiting for payment', (await page.innerText('[data-qa=order-status]')).includes('چاوەڕێی پارەدان'))
      await shot(page, 'history-pending')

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

      // A special offer from an admin (made here as the console makes it): its notice in the bell, its card in
      // Plans while a plan runs, and an order at its price that the server ties to it.
      for (const waiting of await api.store.listOrders({ limit: 10, pageId, status: 'pending' })) await api.store.updateOrder(waiting.id, { status: 'cancelled' }, new Date())
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(), endsAt: new Date(Date.now() + 10 * DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      const { offerNotice } = await import('../server/src/special-offers.ts')
      const offered = await api.store.findPage(pageId)
      const offer = { id: 'spo_qa_live', pageId, userId: offered.ownerId, packageId: 'pro3', price: 26000, percent: null, note: 'بۆ تۆ', endsAt: new Date(Date.now() + 3 * DAY), status: 'open', orderId: null, noticeId: null, createdAt: new Date(), createdBy: 'usr_admin', updatedAt: new Date() }
      const offerNote = offerNotice(offered, offer, new Date())
      offer.noticeId = offerNote.id
      await api.store.createSpecialOffer(offer)
      await api.store.createNotice(offerNote)
      await page.goto(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      const bell = await page.evaluate(() => [...document.querySelectorAll('[data-qa=notification]')].map((n) => n.innerText.replace(/\s+/g, ' ')))
      check('A special offer: the bell says so, with the package, the page and the price', bell.some((line) => line.includes('ئۆفەرێکی تایبەت بۆ تۆ') && line.includes('سێ مانگ') && line.includes('26,000')), bell.join(' | ').slice(0, 240))
      await page.keyboard.press('Escape')
      await waitClosed(page, 'notifications')
      await page.goto(`${ctx.BASE}/plans`)
      await until('[data-qa=special-offer]', 'the special offer')
      const card = (await page.innerText('[data-qa=special-offer]')).replace(/\s+/g, ' ')
      check('…its card in Plans while the plan runs, at 26,000, its months on the end of the plan', card.includes('26,000') && card.includes('35,000') && (await page.locator('[data-qa=special-offer-extends]').count()) === 1, card.slice(0, 160))
      await page.click('[data-qa=special-offer-take]')
      await until('[data-qa=checkout]', 'the offer’s order summary')
      await page.click('[data-qa=pay]')
      await until('[data-qa=checkout-success]', 'the offer’s order sent')
      const ordered = (await api.store.listOrders({ limit: 10, pageId, status: 'pending' }))[0]
      check(
        '…ordered at its price while the plan runs; the server ties the order to the offer, which is used',
        ordered?.packageId === 'pro3' && ordered.amount === 26000 && ordered.specialOfferId === 'spo_qa_live' && (await api.store.findSpecialOffer('spo_qa_live'))?.status === 'used',
        JSON.stringify(ordered && { pkg: ordered.packageId, amount: ordered.amount, offer: ordered.specialOfferId }),
      )

      // The weekly offer («ئۆفەری تایبەت بۆتۆ!»), made here as the server's weekly run makes it for a page with no plan
      // running: its card counts down in Plans, every package 10% off, and the server prices the order with it.
      for (const waiting of await api.store.listOrders({ limit: 10, pageId, status: 'pending' })) await api.store.updateOrder(waiting.id, { status: 'cancelled' }, new Date())
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - DAY), orderId: null, source: 'admin', closedAt: new Date() } }, new Date())
      await page.goto(`${ctx.BASE}/plans`)
      await until('[data-qa=plans-screen]', 'Plans, the plan ended')
      const noneYet = (await page.locator('[data-qa=weekly-offer]').count()) === 0
      // Written straight to the database, the offer reaches the open app by no real-time line: only by the app
      // reading the account again when it comes back after a minute away.
      const { weeklyOfferNotice, WEEKLY_LASTS_MS } = await import('../server/src/special-offers.ts')
      const weeklyPage = await api.store.findPage(pageId)
      const weekly = { id: 'spo_qa_weekly', pageId, userId: weeklyPage.ownerId, packageId: null, price: null, percent: 10, note: '', endsAt: new Date(Date.now() + WEEKLY_LASTS_MS), status: 'open', orderId: null, noticeId: null, createdAt: new Date(), createdBy: 'system', updatedAt: new Date() }
      const weeklyNote = weeklyOfferNotice(weeklyPage, weekly, new Date())
      weekly.noticeId = weeklyNote.id
      await api.store.createSpecialOffer(weekly)
      await api.store.createNotice(weeklyNote)
      // The phone puts the app away for over a minute, then brings it back (the same page, not reloaded).
      await page.evaluate(() => {
        window.__qaKept = true
        const real = Date.now
        const show = (state) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' })
          document.dispatchEvent(new Event('visibilitychange'))
        }
        show('hidden')
        Date.now = () => real.call(Date) + 61_000
        show('visible')
        Date.now = real
      })
      await until('[data-qa=weekly-offer]', 'the weekly offer, on coming back')
      const kept = await page.evaluate(() => window.__qaKept === true)
      check('Back after a minute away, the app reads the account again: the weekly offer sent meanwhile shows in Plans, without a reload', noneYet && kept, JSON.stringify({ noneYet, kept }))
      const weeklyCard = await page.evaluate(() => ({
        title: document.querySelector('[data-qa=weekly-offer] h2')?.textContent ?? '',
        hours: document.querySelector('[data-qa=countdown-hours]')?.textContent ?? '',
        pro3: document.querySelector('[data-qa=package-option][data-package=pro3] [data-qa=option-price]')?.textContent ?? '',
      }))
      check('The weekly offer: its card in Plans, 47 hours and more left, the 3 months at 31,500', weeklyCard.title === 'ئۆفەری تایبەت بۆتۆ!' && ['47', '48'].includes(weeklyCard.hours) && weeklyCard.pro3 === '31,500', JSON.stringify(weeklyCard))
      await page.click('[data-qa=package-option][data-package=pro3]')
      await page.click('[data-qa=buy]')
      await until('[data-qa=checkout-weekly]', 'the weekly offer’s order summary')
      await page.click('[data-qa=pay]')
      await until('[data-qa=checkout-success]', 'the weekly offer’s order sent')
      const weeklyOrder = (await api.store.listOrders({ limit: 10, pageId, status: 'pending' }))[0]
      check(
        '…ordered at 10% off: the server prices it 31,500 and ties it to the offer, which is used',
        weeklyOrder?.packageId === 'pro3' && weeklyOrder.amount === 31500 && weeklyOrder.specialOfferId === 'spo_qa_weekly' && (await api.store.findSpecialOffer('spo_qa_weekly'))?.status === 'used',
        JSON.stringify(weeklyOrder && { pkg: weeklyOrder.packageId, amount: weeklyOrder.amount, offer: weeklyOrder.specialOfferId }),
      )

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

    await step('A reel, watched in the app: its video asked of Facebook when it opens, played across the window from Facebook’s video server; Back closes it', async () => {
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      // Facebook's video server, stood in by one of the site's own recordings (the security policy lets it play).
      const file = readFileSync(path.join(ROOT, 'public/media/hero-ckb.mp4'))
      await context.route('https://video.qa.fbcdn.net/**', (route) => route.fulfill({ status: 200, contentType: 'video/mp4', body: file }))
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.goto(`${ctx.BASE}/reels`)
      await page.locator('[data-qa=reel-play]').first().waitFor({ timeout: 8000 })
      await page.click('[data-qa=reel-play] >> nth=0')
      await waitOpen(page, 'reel')
      const played = await page
        .waitForFunction(() => (document.querySelector('[data-qa=reel-video]')?.currentTime ?? 0) > 0, null, { timeout: 8000 })
        .then(() => true)
        .catch(() => false)
      const seen = await page.evaluate(() => ({ src: document.querySelector('[data-qa=reel-video]')?.getAttribute('src') ?? null, state: document.querySelector('[data-qa=reel-stage]')?.dataset.state ?? null }))
      check(
        'Its picture opens it: the server asks Facebook for the reel’s video, and it plays across the window',
        played && seen.src === 'https://video.qa.fbcdn.net/9004.mp4' && seen.state === 'ready' && graph.calls.some(([name, id, platform]) => name === 'video' && id === `${PAGE_FB}_9004` && platform === 'facebook'),
        JSON.stringify({ played, ...seen }),
      )
      await page.goBack()
      await waitClosed(page, 'reel')
      check('Back closes it, on Reels', new URL(page.url()).pathname === '/reels' && (await page.locator('[data-qa=reels-screen]').count()) === 1)
      // Signed in on Home, the test goes straight on to Reels: on a slow machine the browser cancels the prices Home
      // was still reading, which is not a failure.
      const bad = unexpected(log, [/\/v1\/packages: net::ERR_ABORTED/])
      check('Watching a reel: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    })

    await step('A post’s settings, live: taps saved one after another and never undone by an older answer; one changed elsewhere refused, with the latest state and why; replies Welambot turns off say why', async () => {
      // As this step found them, put back at its end (the steps after it start from there).
      const planBefore = (await api.store.findPage(pageId))?.plan ?? null
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(), endsAt: new Date(Date.now() + 20 * DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      const owner = (await api.store.findPage(pageId))?.ownerId ?? ''
      const [template] = await api.store.listTemplates(owner)
      const post = `${PAGE_FB}_9001`
      const settingBefore = await api.store.findPostSetting(pageId, post)
      await api.store.savePostSetting({ ...settingBefore, active: false, autoLike: false, templateId: template?.id ?? null, offReason: null, updatedAt: new Date() })
      const versions = (setting) => ({ active: setting?.versions?.active ?? 0, autoLike: setting?.versions?.autoLike ?? 0, templateId: setting?.versions?.templateId ?? 0 })
      const saved = () => api.store.findPostSetting(pageId, post)
      // Meta slow, as when settings were seen turning themselves off (the server no longer waits for it on a tap).
      const realPosts = graph.posts.bind(graph)
      graph.posts = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        return realPosts(...args)
      }
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      try {
        await standInFacebook(context)
        // The next save of this post is held back on its way, as on a slow line: its answer comes late.
        let hold = 0
        await context.route(`**/v1/my/pages/*/posts/${post}`, async (route) => {
          if (route.request().method() === 'PUT' && hold) {
            const wait = hold
            hold = 0
            await new Promise((resolve) => setTimeout(resolve, wait))
          }
          return route.fallback()
        })
        // Every save of this post: what it sent, when it went and when its answer came.
        const saves = []
        page.on('request', (request) => {
          if (request.method() === 'PUT' && request.url().endsWith(`/posts/${post}`)) saves.push({ body: request.postDataJSON(), sentAt: Date.now(), request })
        })
        page.on('response', (response) => {
          const save = saves.find((item) => item.request === response.request())
          if (save) save.answeredAt = Date.now()
        })
        const answered = async (count) => {
          for (let i = 0; i < 80 && saves.filter((save) => save.answeredAt).length < count; i++) await page.waitForTimeout(100)
          await page.waitForTimeout(150)
        }
        const card = `[data-post="${post}"]`
        const shown = () =>
          page.evaluate((selector) => {
            const element = document.querySelector(selector)
            const reason = element?.querySelector('[data-qa=post-off-reason]')
            return { active: element?.dataset.active ?? null, like: element?.querySelector('[data-qa=auto-like]')?.getAttribute('aria-pressed') ?? null, reason: reason?.dataset.reason ?? null, line: reason?.innerText.trim() ?? '' }
          }, card)
        await page.click('[data-qa=facebook-login]')
        await page.waitForURL(`${ctx.BASE}/home`)
        await page.goto(`${ctx.BASE}/posts`)
        await page.locator(card).waitFor({ timeout: 8000 })

        // Replies on, then the like 150 ms later, the first answer slow: both stay on, here, on the server, after a reload.
        hold = 900
        await page.click(`${card} [data-qa=post-switch]`)
        await page.waitForTimeout(150)
        await page.click(`${card} [data-qa=auto-like]`)
        await answered(2)
        const both = await shown()
        const server = await saved()
        check(
          'Replies on, then the like a moment later (the first answer slow): both on, here and on the server',
          both.active === 'true' && both.like === 'true' && server?.active === true && server?.autoLike === true,
          JSON.stringify({ both, server: [server?.active, server?.autoLike] }),
        )
        check(
          '…saved one after the other: the like only once the replies’ answer came, each with the version it saw',
          saves.length === 2 && saves[1].sentAt >= saves[0].answeredAt && saves[0].body.active === true && saves[1].body.autoLike === true && typeof saves[0].body.versions?.active === 'number' && typeof saves[1].body.versions?.autoLike === 'number',
          JSON.stringify(saves.map((save) => save.body)),
        )
        await page.reload()
        await page.locator(card).waitFor({ timeout: 8000 })
        const reloaded = await shown()
        check('…and still both on after a reload', reloaded.active === 'true' && reloaded.like === 'true', JSON.stringify(reloaded))

        // The like off, then on again 200 ms later, the first answer held back a second: the later tap shows throughout
        // (the older answer never puts its value back) and is the one saved.
        saves.length = 0
        await page.evaluate((selector) => {
          window.__qaLikes = []
          const button = document.querySelector(selector)
          if (button) new MutationObserver(() => window.__qaLikes.push(button.getAttribute('aria-pressed'))).observe(button, { attributes: true, attributeFilter: ['aria-pressed'] })
        }, `${card} [data-qa=auto-like]`)
        hold = 1000
        await page.click(`${card} [data-qa=auto-like]`)
        await page.waitForTimeout(200)
        await page.click(`${card} [data-qa=auto-like]`)
        await answered(2)
        const likes = await page.evaluate(() => window.__qaLikes)
        const last = await saved()
        check(
          'The like off, then on again before the first answer came back: the screen goes off, then on, and stays on when the older answer arrives',
          likes.join() === 'false,true' && (await shown()).like === 'true',
          JSON.stringify(likes),
        )
        check(
          '…the server has the later tap (on), sent after the first answer with the version that answer gave',
          last?.autoLike === true && saves.length === 2 && saves[0].body.autoLike === false && saves[1].body.autoLike === true && saves[1].body.versions.autoLike === saves[0].body.versions.autoLike + 1,
          JSON.stringify(saves.map((save) => save.body)),
        )

        // Changed elsewhere meanwhile (another device turned the like off and on again): this screen's tap is refused,
        // the latest state shows and the message says why.
        const now = await saved()
        const off = await api.store.changePostSetting(now, { set: { autoLike: false } }, versions(now), new Date())
        await api.store.changePostSetting(off, { set: { autoLike: true } }, versions(off), new Date())
        await page.click(`${card} [data-qa=auto-like]`)
        await page.locator('[data-qa=toast]').filter({ hasText: 'لە شوێنێکی ترەوە گۆڕدرابوو' }).first().waitFor({ timeout: 8000 })
        await page.waitForTimeout(150)
        const toasts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText.trim()))
        check(
          'A setting changed elsewhere meanwhile: the tap is refused, the latest state shows (on), and the message says why',
          (await shown()).like === 'true' && (await saved())?.autoLike === true && toasts.some((text) => text.includes('پاشەکەوت نەکرا، چونکە ئەم ڕێکخستنە لە شوێنێکی ترەوە گۆڕدرابوو. ئێستا نوێترین بارەکەی دەبینیت.')),
          JSON.stringify(toasts),
        )

        // The plan ends while the screen is open: the server turns the replies off and tells the open app, which reads
        // the page's posts again: the post says why at once, its like kept.
        const page0 = await api.store.findPage(pageId)
        await api.store.updatePage(pageId, { plan: { ...page0.plan, endsAt: new Date(Date.now() - 60_000) } }, new Date())
        await api.app.sweep.run()
        await page.locator(`${card} [data-qa=post-off-reason][data-reason=plan_ended]`).waitFor({ timeout: 10000 })
        const ended = await shown()
        check(
          'The plan ends: the post shows its replies off and why (the plan ended; subscribe, then turn it on again), its like kept, without a reload',
          ended.active === 'false' && ended.like === 'true' && ended.line === 'پلانەکە کۆتایی هات و وەڵامدانەوە ڕاگیرا. بەشداری پلانێک بکە، پاشان دووبارە چالاکی بکەرەوە.',
          JSON.stringify(ended),
        )
        await shot(page, 'post-off-reason')
        const bad = unexpected(log, [/409 \/v1\/my\/pages/, /status of 409/])
        check('No console errors or failed requests (besides the refusal itself)', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      } finally {
        graph.posts = realPosts
        await context.close()
        await api.store.updatePage(pageId, { plan: planBefore }, new Date())
        if (settingBefore) await api.store.savePostSetting(settingBefore)
      }
    })

    await step('Screens open at once: the button that goes to Facebook busy on the way, the shapes of the posts while they come, the statistics fetched as their link is pointed at', async () => {
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      try {
        await standInFacebook(context)
        // The way to Facebook and the posts held back a moment, as on a slow line.
        let holdSignIn = 900
        await context.route('**/v1/auth/facebook/start**', async (route) => {
          const wait = holdSignIn
          holdSignIn = 0
          if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
          return route.fallback()
        })
        let holdPosts = 1200
        await context.route(/\/v1\/my\/pages\/[^/]+\/posts(\?|$)/, async (route) => {
          const wait = route.request().method() === 'GET' ? holdPosts : 0
          holdPosts = 0
          if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
          return route.fallback()
        })
        const asked = []
        page.on('request', (request) => {
          const days = /\/stats\?days=(\d+)/.exec(request.url())?.[1]
          if (days) asked.push(Number(days))
        })
        // Tapped and looked at a frame later, in one go: once the browser is on its way to Facebook, Playwright
        // waits for the next page before it looks again. A second tap meanwhile does nothing.
        const leaving = await page.evaluate(async () => {
          const button = document.querySelector('[data-qa=facebook-login]')
          button.click()
          await new Promise((resolve) => requestAnimationFrame(resolve))
          const seen = { busy: button.getAttribute('aria-busy'), ring: Boolean(button.querySelector('[data-qa=loader]')), events: getComputedStyle(button).pointerEvents }
          button.click()
          return seen
        })
        check('On the way to Facebook, its button shows the spinner and takes no second tap', leaving.busy === 'true' && leaving.ring && leaving.events === 'none', JSON.stringify(leaving))
        await page.waitForURL(`${ctx.BASE}/home`)
        await page.locator('[data-qa=posts-loading]').waitFor({ timeout: 8000 })
        const waiting = await page.evaluate(() => {
          const shapes = document.querySelector('[data-qa=posts-loading]')
          return { role: shapes?.getAttribute('role') ?? null, cards: shapes?.querySelectorAll(':scope > div').length ?? 0, bones: shapes?.querySelectorAll('.wb-bone').length ?? 0, ring: document.querySelectorAll('[data-qa=home] [data-qa=screen-loader]').length }
        })
        await page.locator('[data-qa=post-card]').first().waitFor({ timeout: 8000 })
        check('Posts on their way from Facebook: the shapes of their cards in their place (no blank, no lone ring), then the posts', waiting.role === 'status' && waiting.cards === 3 && waiting.bones >= 15 && waiting.ring === 0 && (await page.locator('[data-qa=posts-loading]').count()) === 0, JSON.stringify(waiting))
        // Statistics: pointed at in the menu, their figures are already on their way; the tap opens them.
        await page.click('[data-qa=menu-button]')
        await waitOpen(page, 'menu')
        const link = page.locator(`${dialog('menu')} [data-qa=nav-item][href="/stats"]`)
        await link.hover()
        await page.waitForTimeout(500)
        const ahead = [...asked]
        await link.click()
        await page.locator('[data-qa=stats-figures]').waitFor({ timeout: 8000 })
        await page.waitForTimeout(800)
        check(
          'The statistics are asked for as their link is pointed at (before the tap), once; the screen opens with them, then the other period is fetched ahead',
          JSON.stringify(ahead) === '[30]' && asked.filter((days) => days === 30).length === 1 && asked.includes(7),
          JSON.stringify({ ahead, asked }),
        )
        await page.click('[data-qa=stats-period] [data-value="7"]')
        await page.waitForURL('**/stats/week')
        const week = await page.evaluate(() => ({ figures: document.querySelectorAll('[data-qa=stats-figures]').length, shapes: document.querySelectorAll('[data-qa=stats-loading]').length }))
        check('…so the other period’s tab shows its figures at once (no shapes, no wait)', week.figures === 1 && week.shapes === 0 && asked.filter((days) => days === 7).length === 1, JSON.stringify({ week, asked }))
        const bad = unexpected(log)
        check('No console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      } finally {
        await context.close()
      }
    })

    await step('Notifications on this device: on from the bell; the plan’s news reaches it, encrypted for it; off again, and on signing out', async () => {
      // The browser's side of Web Push, stood in for (a headless browser reaches no push service): a subscription
      // with a real key pair, so what the server sends can be read here as the browser would.
      const device = createECDH('prime256v1')
      device.generateKeys()
      const secret = randomBytes(16)
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await context.addInitScript(
        ({ p256dh, auth }) => {
          // The person says yes when asked (the headless browser has notifications switched off).
          Object.defineProperty(Notification, 'permission', { get: () => 'granted', configurable: true })
          Notification.requestPermission = async () => 'granted'
          // Kept across reloads, as a browser keeps its subscription.
          const endpoint = 'https://fcm.googleapis.com/fcm/send/qa-device'
          const made = () => {
            const kept = localStorage.getItem('qa.push')
            if (!kept) return null
            const applicationServerKey = Uint8Array.from(atob(kept), (char) => char.charCodeAt(0)).buffer
            return {
              endpoint,
              options: { applicationServerKey, userVisibleOnly: true },
              toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
              unsubscribe: async () => (localStorage.removeItem('qa.push'), true),
            }
          }
          PushManager.prototype.getSubscription = async () => made()
          PushManager.prototype.subscribe = async (options) => {
            localStorage.setItem('qa.push', btoa(String.fromCharCode(...new Uint8Array(options.applicationServerKey))))
            return made()
          }
        },
        { p256dh: device.getPublicKey().toString('base64url'), auth: secret.toString('base64url') },
      )
      await standInFacebook(context)
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.locator('[data-qa=plan-card]').waitFor()
      const owner = (await api.store.findPage(pageId))?.ownerId ?? ''
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      await page.locator('[data-qa=push-row][data-state=off]').waitFor({ timeout: 8000 })
      await page.click('[data-qa=push-switch]')
      await page.locator('[data-qa=push-row][data-state=on]').waitFor({ timeout: 8000 })
      const [kept] = await api.store.listPushSubscriptions(owner)
      check('One tap: the browser subscribes with the server’s key, and the server keeps it for this signed-in device, in Kurdish', kept?.endpoint === 'https://fcm.googleapis.com/fcm/send/qa-device' && kept.lang === 'ckb' && Boolean(kept.sessionId), JSON.stringify(kept && { lang: kept.lang }))

      // A plan notice: the bell, and this device.
      const plan = (await api.store.findPage(pageId))?.plan
      const before = api.pushes.length
      await api.store.createNotice({ id: 'ntc_qa_push', audience: 'user', userId: owner, kind: 'plan_active', pageId, data: { packageId: plan?.packageId, endsAt: plan?.endsAt.toISOString(), pageName: 'شیلان شۆپ' }, title: '', body: '', createdAt: new Date(), createdBy: 'system' })
      for (let tries = 0; tries < 40 && api.pushes.length === before; tries += 1) await new Promise((resolve) => setTimeout(resolve, 100))
      const sent = api.pushes.at(-1)
      let payload = null
      try {
        const body = sent.body
        const serverKey = body.subarray(21, 21 + body[20])
        const sealed = body.subarray(21 + body[20])
        const ikm = Buffer.from(hkdfSync('sha256', device.computeSecret(serverKey), secret, Buffer.concat([Buffer.from('WebPush: info\0'), device.getPublicKey(), serverKey]), 32))
        const key = Buffer.from(hkdfSync('sha256', ikm, body.subarray(0, 16), Buffer.from('Content-Encoding: aes128gcm\0'), 16))
        const nonce = Buffer.from(hkdfSync('sha256', ikm, body.subarray(0, 16), Buffer.from('Content-Encoding: nonce\0'), 12))
        const decipher = createDecipheriv('aes-128-gcm', key, nonce)
        decipher.setAuthTag(sealed.subarray(sealed.length - 16))
        const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()])
        payload = JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString())
      } catch {
        payload = null
      }
      const erbil = new Date((plan?.endsAt.getTime() ?? 0) + 3 * 60 * 60 * 1000)
      const clock = `${String(erbil.getUTCHours()).padStart(2, '0')}:${String(erbil.getUTCMinutes()).padStart(2, '0')}`
      const pkgName = { free: 'بێبەرامبەر', basic: 'یەک مانگ', pro: 'پرۆ', pro2: 'دوو مانگ', pro3: 'سێ مانگ' }[plan?.packageId ?? 'free']
      check(
        'The server sends it to the device’s push service, signed (VAPID) and encrypted for it: the bell’s words, the end’s date and time, and where a tap goes',
        api.pushes.length === before + 1 &&
          sent?.url === 'https://fcm.googleapis.com/fcm/send/qa-device' &&
          /^vapid t=/.test(sent?.headers.Authorization ?? '') &&
          payload?.title === 'پلانەکەت چالاک کرا' &&
          payload.body.includes(pkgName) &&
          payload.body.includes('شیلان شۆپ') &&
          payload.body.includes(`کاتژمێر ${clock}`) &&
          payload.url === '/home' &&
          payload.page === pageId &&
          payload.dir === 'rtl',
        JSON.stringify(payload).slice(0, 220),
      )
      const fresh = page.locator('[data-qa=notification]', { hasText: 'پلانەکەت چالاک کرا' }).first()
      await fresh.waitFor({ timeout: 8000 })
      const bell = (await fresh.innerText()).replace(/\s+/g, ' ')
      check('…and the bell has it at once, with the same words', bell.includes('پلانەکەت چالاک کرا') && bell.includes(`کاتژمێر ${clock}`), bell.slice(0, 160))

      await page.click('[data-qa=push-switch]')
      await page.locator('[data-qa=push-row][data-state=off]').waitFor({ timeout: 8000 })
      check('Off again: the server forgets this device', (await api.store.listPushSubscriptions(owner)).length === 0)
      await page.click('[data-qa=push-switch]')
      await page.locator('[data-qa=push-row][data-state=on]').waitFor({ timeout: 8000 })
      await page.keyboard.press('Escape')
      await waitClosed(page, 'notifications')
      await page.goto(`${ctx.BASE}/profile`)
      await page.click('[data-qa=logout]')
      await waitOpen(page, 'confirm')
      await page.click('[data-qa=confirm-yes]')
      await page.locator('[data-qa=landing]').waitFor()
      check('Signing out turns them off on this device (the next account here turns them on for itself)', (await api.store.listPushSubscriptions(owner)).length === 0)
      const bad = unexpected(log)
      check('Notifications: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
      await context.close()
    })

    await step('Answers by question (a paid plan): the template keeps its question; a comment asking the price is answered by it; asking to order is no different from any comment; a notice reaches the open app at once', async () => {
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      // A paid plan, running.
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(), endsAt: new Date(Date.now() + 20 * DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      // Home's own requests (the packages, the posts) finish before the page is left, so none is cut off.
      await page.locator('[data-qa=home]').waitFor()
      await page.waitForLoadState('networkidle')
      // The price, answered by itself: the template has it from an earlier app (the editor does not set it up), as
      // the server keeps it.
      const owner = (await api.store.findPage(pageId))?.ownerId ?? ''
      const [made] = await api.store.listTemplates(owner)
      const { presetWords } = await import('../server/src/words.ts')
      await api.store.saveTemplate({
        ...made,
        topics: [{ id: 't_c0a7c0a7', kind: 'price', name: '', words: presetWords('price'), replies: ['سڵاو بەڕێز، نرخەکەمان لە نامەی تایبەت بۆ ناردیت 🌷'], repliesAr: [], blocks: ['text'], message: 'نرخی قاپووتەکە 25,000 دینارە.', messageAr: '', voice: null, images: [] }],
        updatedAt: new Date(),
      })
      await page.goto(`${ctx.BASE}/templates`)
      await page.locator('[data-qa=template-card]').first().waitFor()
      await page.click('[data-qa=template-card] a >> nth=0')
      await page.locator('[data-qa=template-form]').waitFor({ timeout: 10000 })
      check('The template opens as the plain form: nothing of the question to set, and no order form anywhere', (await page.locator('[data-qa=topics-section], [data-qa=order-section], [data-qa=more-options]').count()) === 0)
      // A new name, saved: the server takes the template back with its question as it was.
      await page.fill('[data-qa=template-name]', 'بەخێرهاتن و نرخ')
      const put = page.waitForResponse((response) => response.url().endsWith(`/v1/my/templates/${made?.id}`) && response.request().method() === 'PUT')
      await page.click('[data-qa=template-save]')
      check('…the server takes the save', (await put).status() === 200)
      await page.locator('[role=dialog][data-qa=template-sheet]').waitFor({ state: 'detached' })
      const template = await api.store.findTemplate(made?.id ?? '')
      check(
        'The server keeps the new name and the price question as it was, and nothing of products or an order form',
        template?.name === 'بەخێرهاتن و نرخ' && template.topics?.[0]?.kind === 'price' && template.topics[0].message === 'نرخی قاپووتەکە 25,000 دینارە.' && !('order' in template) && !('products' in template),
        JSON.stringify({ name: template?.name, topics: template?.topics?.map((t) => t.kind), keys: Object.keys(template ?? {}) }),
      )
      // The post answers with it.
      const setting = await api.store.findPostSetting(pageId, `${PAGE_FB}_9001`)
      await api.store.savePostSetting({ ...setting, active: true, templateId: template?.id ?? '', activatedAt: new Date(), updatedAt: new Date() })

      check('A comment asking the price is accepted', (await notify('cmt_price', `${PAGE_FB}_9001`, 'psid_42', 'نرخی چەندە؟')) === 200)
      const priceReply = graph.calls.find(([name, id]) => name === 'reply' && id === 'cmt_price')
      const priceDm = graph.calls.find(([name, id]) => name === 'privateReply' && id === 'cmt_price')
      check('…its question’s reply under it, and the price in private', priceReply?.[2]?.endsWith('سڵاو بەڕێز، نرخەکەمان لە نامەی تایبەت بۆ ناردیت 🌷') && priceDm?.[2] === 'نرخی قاپووتەکە 25,000 دینارە.', JSON.stringify([priceReply?.[2], priceDm?.[2]]))
      check('A comment asking to order is accepted', (await notify('cmt_order', `${PAGE_FB}_9001`, 'psid_42', 'دەمەوێت 😍')) === 200)
      const orderReply = graph.calls.find(([name, id]) => name === 'reply' && id === 'cmt_order')
      const orderDm = graph.calls.find(([name, id]) => name === 'privateReply' && id === 'cmt_order')
      check(
        '…answered as any comment: one of the template’s replies under it, its own private message, and no order button',
        template.replies.some((reply) => orderReply?.[2]?.endsWith(reply)) && orderDm?.[2] === template.dmText && !JSON.stringify(orderDm ?? []).includes('WB_ORD') && !JSON.stringify(orderReply ?? []).includes('فۆڕمی داواکاری'),
        JSON.stringify([orderReply?.[2], orderDm?.slice(2)]),
      )
      const job = await api.store.findReplyJob('cmt_order')
      check('…and the comment is kept without its writer’s name (Facebook mentions by id) or a mark of ordering', job?.fromName === null && !('order' in (job ?? {})), JSON.stringify(job && { fromName: job.fromName, keys: Object.keys(job) }))

      // Real time: a notice for this account, made while the app is left just as it is (no coming back to it, no
      // reload). It goes down the app's real-time line at once (server/src/live.ts, data/realtime.ts), so it is in
      // the bell within seconds, not at the next minute's check. It comes while no stream is open (between two), so
      // it also shows that what is sent then is not missed: the next stream brings it.
      await page.goto(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      await page.waitForLoadState('networkidle')
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
      await page.waitForTimeout(500)
      let between = api.app.live.size === 0
      for (let i = 0; i < 250 && !between; i++) {
        await page.waitForTimeout(20)
        between = api.app.live.size === 0
      }
      const sentAt = Date.now()
      await api.store.createNotice({ id: 'ntc_qa_live', audience: 'user', userId: owner, kind: 'message', pageId: null, data: {}, title: 'نوێکاری ئەپ', body: 'بەشی داواکاری لابرا.', createdAt: new Date(), createdBy: 'system' })
      const fresh = page.locator(`${dialog('notifications')} [data-qa=notification]`, { hasText: 'نوێکاری ئەپ' }).first()
      await fresh.waitFor({ timeout: 10000 }).catch(() => undefined)
      const took = Date.now() - sentAt
      const told = (await fresh.innerText().catch(() => '')).replace(/\s+/g, ' ')
      check('Real time: a notice made between two streams is in the open bell by itself within seconds (no coming back to the app, no minute’s wait)', between && took < 8000 && told.includes('نوێکاری ئەپ') && told.includes('بەشی داواکاری لابرا.'), `${took} ms, between streams: ${between}, ${told.slice(0, 120)}`)
      await page.keyboard.press('Escape')
      await waitClosed(page, 'notifications')
      const pulse = await page.evaluate(async () => (await fetch('https://api.welambot.com/v1/my/pulse', { credentials: 'include' })).json())
      check('The minute’s check brings the notices alone (no orders’ counts)', Array.isArray(pulse.notices) && Object.keys(pulse).join() === 'notices', Object.keys(pulse).join())
      const bad = unexpected(log)
      check('Answers by question, live: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    })

    await step('Instagram: connected through Unified Login, managed like a page, its comments answered', async () => {
      // An admin has opened Instagram to every customer.
      await api.store.saveAppSettings({ ...(await api.store.getAppSettings()), instagram: true })
      await new Promise((resolve) => setTimeout(resolve, 5200))
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home]').waitFor()
      await page.click('[data-qa=home-page-switch]')
      await waitOpen(page, 'pages')
      check('The page list offers to connect Instagram', (await page.locator(`${dialog('pages')} [data-qa=connect-instagram]`).count()) === 1)
      await page.click(`${dialog('pages')} [data-qa=connect-instagram]`)
      // Meta's window (stood in for) says yes; back on Home with what became of it.
      await page.waitForURL(`${ctx.BASE}/home*`)
      await page.locator('[data-qa=home]').waitFor()
      await page.waitForFunction(() => !location.search.includes('instagram='), null, { timeout: 8000 })
      const toasts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText))
      check('Back from Instagram: “connected” says so once, and the address loses the note', toasts.some((t) => t.includes('ئینستاگرام بەسترایەوە')), JSON.stringify(toasts))
      const account = await api.store.findPageByExternalId('instagram', IG_ACCOUNT)
      check('The server keeps the account like a page (no plan yet), asking it for its comments, messages and the taps on its cards', account?.platform === 'instagram' && account.plan === null && graph.calls.some(([name, id, fields]) => name === 'subscribeInstagram' && id === IG_ACCOUNT && fields.join() === 'comments,messages,messaging_postbacks'))
      await page.click('[data-qa=home-page-switch]')
      await waitOpen(page, 'pages')
      const option = page.locator(`${dialog('pages')} [data-qa=page-option][data-page="${account?.id}"]`)
      check('It is in the page list, with Instagram’s mark on its picture', (await option.count()) === 1 && (await option.locator('[data-qa=platform-badge][data-platform=instagram]').count()) === 1)
      await option.click()
      await waitClosed(page, 'pages')
      // The account had the free plan (on its Facebook page): this new account of it is not offered it, on Home or
      // on Plans. An admin gives it a month instead.
      await page.locator('[data-qa=plan-card]').waitFor()
      check('Connected after the free plan: no offer on Home, “no plan” there', (await page.locator('[data-qa=free-offer]').count()) === 0 && (await page.getAttribute('[data-qa=plan-card]', 'data-status')) === 'none')
      await page.click('[data-qa=plan-card]')
      await page.waitForURL('**/plans')
      await page.locator('[data-qa=package-option]').first().waitFor()
      const offered = await page.evaluate(() => [...document.querySelectorAll('[data-qa=package-option]')].map((b) => b.dataset.package))
      check('…and Plans offers only the paid packages (the free plan is had once per Facebook account)', offered.length > 0 && !offered.includes('free'), offered.join())
      await api.store.updatePage(account?.id ?? '', { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      await page.goto(`${ctx.BASE}/home`)
      await page.waitForFunction(() => document.querySelector('[data-qa=plan-card]')?.dataset.status === 'active', null, { timeout: 8000 })
      await page.locator('[data-qa=post-card]').first().waitFor()
      const cards = await page.evaluate(() => [...document.querySelectorAll('[data-qa=post-card]')].map((c) => ({ id: c.dataset.post, like: Boolean(c.querySelector('[data-qa=auto-like]')) })))
      check('Its posts come from Instagram; liking is not offered without that permission', cards.length === 1 && cards[0].id === '17900000000000771' && cards[0].like === false, JSON.stringify(cards))
      await page.click('[data-qa=menu-button]')
      await waitOpen(page, 'menu')
      const open = await page.getAttribute(`${dialog('menu')} [data-qa=open-page]`, 'href')
      check('“Open” leads to the account on Instagram', open === 'https://www.instagram.com/shilan.style/', open)
      await page.keyboard.press('Escape')
      await waitClosed(page, 'menu')
      await shot(page, 'instagram-home')

      // Switched on with the template that has pictures; a comment is answered from the account. It asks nothing
      // the template has its own answer for (its price question, a paid plan's), so the template's reply answers.
      await page.click('[data-post="17900000000000771"] [data-qa=post-switch]')
      await waitOpen(page, 'reply')
      await page.locator(`${dialog('reply')} [data-qa=template-option]`).first().click()
      await page.click('[data-qa=reply-save]')
      await waitClosed(page, 'reply')
      await page.waitForFunction(() => document.querySelector('[data-post="17900000000000771"]')?.dataset.active === 'true')
      for (let i = 0; i < 40 && !(await api.store.findPostSetting(account?.id ?? '', '17900000000000771'))?.active; i++) await page.waitForTimeout(100)
      const comment = { object: 'instagram', entry: [{ id: IG_ACCOUNT, time: 1, changes: [{ field: 'comments', value: { id: '18000000000000771', text: 'زۆر جوانە', from: { id: 'igsid_42', username: 'sara.k' }, media: { id: '17900000000000771', media_product_type: 'FEED' } } }] }] }
      check('Instagram’s notification is accepted', (await deliver(comment)) === 200)
      const reply = graph.calls.find(([name, id]) => name === 'instagramReply' && id === '18000000000000771')
      const dm = graph.calls.find(([name, id]) => name === 'privateReply' && id === '18000000000000771')
      check('The comment gets the reply (mentioned by @username) and the private message from the account, with its button', reply?.[2] === '@sara.k سوپاس، نرخەکەمان بۆ ناردیت' && dm?.[4] === IG_ACCOUNT && dm?.[3]?.title === 'وێنەکان ببینە', JSON.stringify([reply, dm]))
      await tap('instagram', IG_ACCOUNT, 'igsid_42', dm?.[3]?.payload)
      const sent = graph.calls.filter(([name]) => name === 'sendImages').at(-1)
      check('A tap sends the pictures on Instagram too', sent?.[1] === 'instagram' && sent?.[2] === IG_ACCOUNT && sent?.[3] === 'igsid_42' && sent?.[4]?.length === 2, JSON.stringify(sent))
      const bad = unexpected(log)
      check('Instagram: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    })

    await step('The message builder, live: pictures first (a card), then the text and a voice recorded in the browser; the first tap brings the rest, in order, once', async () => {
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      await context.grantPermissions(['microphone'], { origin: ctx.BASE })
      await api.store.updatePage(pageId, { plan: { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(), endsAt: new Date(Date.now() + 20 * DAY), orderId: null, source: 'admin', closedAt: null } }, new Date())
      await page.click('[data-qa=facebook-login]')
      // The Instagram account of the step before is a second page of this owner: the Facebook page is chosen.
      await page.locator('[data-qa=home], [data-qa=select-page]').first().waitFor()
      if (await page.locator('[data-qa=select-page]').count()) {
        await page.click(`[data-qa=select-page-option][data-page="${pageId}"]`)
        await page.waitForURL(`${ctx.BASE}/home`)
      }
      await page.locator('[data-qa=home]').waitFor()
      await page.waitForLoadState('networkidle')

      // ---- the owner's template, made with the message builder before: its pictures first (two), then its text, still
      // empty. The builder opens for it (a new template no longer has one; the plain rows put the text first): the
      // owner writes the text and adds a voice recording.
      const owner = (await api.store.findPage(pageId))?.ownerId ?? ''
      // Its pictures are JPEGs, as the app makes every picture in the browser before it sends it.
      const kept = async (size, [r, g, b]) => {
        const made = await page.evaluate(
          ({ size, colour }) => {
            const canvas = document.createElement('canvas')
            canvas.width = size
            canvas.height = size
            const paint = canvas.getContext('2d')
            paint.fillStyle = colour
            paint.fillRect(0, 0, size, size)
            return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
          },
          { size, colour: `rgb(${r}, ${g}, ${b})` },
        )
        const data = Buffer.from(made, 'base64')
        const id = `${randomBytes(16).toString('base64url')}.jpg`
        await api.store.addMedia({ id, ownerId: owner, type: 'image/jpeg', size: data.length, width: size, height: size, seconds: 0, data, createdAt: new Date() })
        return id
      }
      const builtId = `tpl_${randomBytes(12).toString('hex')}`
      const pictures = [await kept(120, [220, 40, 60]), await kept(90, [200, 90, 40])]
      await api.store.saveTemplate({
        id: builtId,
        ownerId: owner,
        name: '',
        replies: ['سوپاس'],
        repliesAr: [],
        tag: true,
        dm: true,
        dmText: '',
        dmTextAr: '',
        blocks: ['images', 'text'],
        headline: '',
        moreButton: '',
        voice: null,
        images: pictures,
        topics: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await page.goto(`${ctx.BASE}/templates/${builtId}`)
      await page.locator('[data-qa=template-form][data-builder=true] [data-qa=composer]').waitFor({ timeout: 10000 })
      await page.fill('[data-qa=template-name]', 'پێڵاوی زستان')
      await page.fill('[data-qa=reply-text]', 'سوپاس، وێنەکانمان بۆ ناردیت')
      await page.click('[data-qa=block-add][data-block=voice]')
      check('The parts are in the owner’s order: pictures, text, voice (a paid plan: nothing locked; nothing else to add)', (await page.getAttribute('[data-qa=blocks]', 'data-blocks')) === 'images,text,voice' && (await page.locator('[data-qa=composer-lock]').count()) === 0 && (await page.locator('[data-qa=block-add]').count()) === 0)
      await page.fill('[data-qa=dm-text]', 'کۆکراوەی نوێی پێڵاوی زستان گەیشت')
      await page.click('[data-qa=voice-record]')
      await page.waitForTimeout(1500)
      await page.click('[data-qa=voice-stop]')
      await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
      const recorded = await page.evaluate(() => document.querySelector('[data-qa=voice-time]')?.textContent ?? '')
      check('The voice is recorded in the browser (the fake microphone), kept on the server and ready to play', /^0:00 \/ 0:0[1-3]$/.test(recorded.trim()), recorded)
      await page.click('[data-qa=template-save]')
      await page.locator('[role=dialog][data-qa=template-sheet]').waitFor({ state: 'detached', timeout: 15000 })
      let made = null
      for (let i = 0; i < 80 && !made; i++) {
        await page.waitForTimeout(100)
        made = (await api.store.listTemplates(owner)).find((template) => template.name === 'پێڵاوی زستان') ?? null
      }
      check(
        'The server keeps the template as composed: its parts in order, both pictures, the text and the voice (a WAV)',
        made?.blocks?.join() === 'images,text,voice' && made.images?.join() === pictures.join() && made.dmText === 'کۆکراوەی نوێی پێڵاوی زستان گەیشت' && Boolean(made.voice?.media) && made.voice.seconds >= 1 && !('products' in made) && !('order' in made),
        JSON.stringify(made && { blocks: made.blocks, images: made.images?.length, voice: made.voice, keys: Object.keys(made) }).slice(0, 300),
      )
      const wav = made?.voice?.media ? await api.store.findMedia(made.voice.media) : null
      check('The voice file is a mono 16-bit WAV (RIFF), small enough for Messenger', Boolean(wav) && wav.type === 'audio/wav' && wav.data.subarray(0, 4).toString('latin1') === 'RIFF' && wav.data.subarray(8, 12).toString('latin1') === 'WAVE' && wav.data.readUInt16LE(22) === 1 && wav.data.readUInt16LE(34) === 16 && wav.size < 6 * 1024 * 1024, JSON.stringify(wav && [wav.type, wav.size]))

      // ---- the template goes on a post
      await page.goto(`${ctx.BASE}/home`)
      await page.locator('[data-qa=post-card]').first().waitFor()
      await page.click(`[data-post="${PAGE_FB}_9003"] [data-qa=post-switch]`)
      await waitOpen(page, 'reply')
      await page.locator(`${dialog('reply')} [data-qa=template-option]`, { hasText: 'پێڵاوی زستان' }).click()
      await page.click('[data-qa=reply-save]')
      await waitClosed(page, 'reply')
      for (let i = 0; i < 50 && !(await api.store.findPostSetting(pageId, `${PAGE_FB}_9003`))?.active; i++) await page.waitForTimeout(100)

      // ---- a comment: the first message is a card with the first picture and the text's first line, and the button
      check('Facebook’s notification for the comment is accepted', (await notify('cmt_built', `${PAGE_FB}_9003`, 'psid_42', 'ئەمە جوانە')) === 200)
      const builtDm = graph.calls.find(([name, id]) => name === 'privateReply' && id === 'cmt_built')
      const card = builtDm?.[5]?.cards?.[0]
      check(
        'The one private message is a card: the first picture, the text’s first line as its title, and «See the pictures» (the second picture is next)',
        builtDm?.[5]?.cards?.length === 1 && card?.title === 'کۆکراوەی نوێی پێڵاوی زستان گەیشت' && card.subtitle === '' && card.buttons?.length === 1 && card.buttons[0].title === 'وێنەکان ببینە' && /^WB_MORE:io_[0-9a-f]{24}$/.test(card.buttons[0].payload) && card.imageUrl === `https://api.welambot.com/v1/media/${pictures[0]}`,
        JSON.stringify(builtDm?.[5]).slice(0, 300),
      )

      // ---- the buyer taps it: the rest, in the owner's order, one message each
      const before = graph.calls.length
      const postback = (payload, title) => deliver({ object: 'page', entry: [{ id: PAGE_FB, time: 1, messaging: [{ sender: { id: 'psid_42' }, recipient: { id: PAGE_FB }, timestamp: 1, postback: { title, payload } }] }] })
      check('The tap on the card’s button is accepted', (await postback(card?.buttons?.[0]?.payload, 'وێنەکان ببینە')) === 200)
      const sentAfter = graph.calls.slice(before)
      const kinds = sentAfter.map(([name, , , , what]) => (name === 'sendAttachment' ? `${name}:${what?.type}` : name))
      check('The other picture, then the text, then the voice note: the owner’s order, one message each', kinds.join() === 'sendImages,sendMessage,sendAttachment:audio', kinds.join())
      const album = sentAfter.find(([name]) => name === 'sendImages')
      check('…the picture the card did not show', album?.[4]?.length === 1 && album[4][0] === `https://api.welambot.com/v1/media/${pictures[1]}`, JSON.stringify(album?.[4]))
      const textStep = sentAfter.find(([name]) => name === 'sendMessage')
      check('The text part reads as the owner wrote it', textStep?.[3]?.text === 'کۆکراوەی نوێی پێڵاوی زستان گەیشت', JSON.stringify(textStep?.[3]))
      const voiceStep = sentAfter.find(([name, , , , what]) => name === 'sendAttachment' && what?.type === 'audio')
      const voiceFile = voiceStep?.[4]?.url ? await fetch(api.base + new URL(voiceStep[4].url).pathname) : null
      const voiceBytes = voiceFile?.ok ? Buffer.from(await voiceFile.arrayBuffer()) : Buffer.alloc(0)
      check(
        'The voice note’s address answers audio/wav, with the recording inside (Meta fetches it from there)',
        /^https:\/\/api\.welambot\.com\/v1\/media\/[A-Za-z0-9_-]{22}\.wav$/.test(voiceStep?.[4]?.url ?? '') && voiceFile?.headers.get('content-type') === 'audio/wav' && voiceBytes.subarray(0, 4).toString('latin1') === 'RIFF',
        `${voiceStep?.[4]?.url} ${voiceFile?.status} ${voiceFile?.headers.get('content-type')} ${voiceBytes.length} bytes`,
      )
      const afterFirst = graph.calls.length
      const again = (await postback(card?.buttons?.[0]?.payload, 'وێنەکان ببینە')) === 200
      check('Tapping the card again sends nothing more (the rest goes once)', again && graph.calls.slice(afterFirst).filter(([name]) => name.startsWith('send')).length === 0, graph.calls.slice(afterFirst).map(([name]) => name).join())
      const bad = unexpected(log, [/409 \/v1\/my\/pages/, /status of 409/])
      check('The builder and the voice, live: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    })

    await step('FastPay: paid in the FastPay app (phone), its QR (computer) or its website; refunded from the console', async () => {
      // A server of its own, with FastPay stood in for (server/test/fake-fastpay.ts): the same customer and page.
      const { FakeFastpay } = await import('../server/test/fake-fastpay.ts')
      const fastpay = new FakeFastpay()
      const paying = await startRealApi({ facebook: { appSecret: SECRET, tokenKey: randomBytes(32), siteUrl: ctx.BASE, igConfigId: IG_CONFIG }, graph: new FakeGraph(), fastpay })
      const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
      // FastPay's website and QR pictures, stood in for: on its page the customer pays, or cancels, and is brought back.
      let choice = 'cancel'
      const standInFastpay = (context) =>
        context.route('https://*.fast-pay.iq/**', (route) => {
          const url = new URL(route.request().url())
          if (url.pathname.endsWith('.png')) return route.fulfill({ status: 200, contentType: 'image/png', body: solidPng(184, [20, 20, 20]) })
          const id = url.pathname.split('/').pop()
          const sent = fastpay.started.find((item) => item.orderId === id)
          if (!sent) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'unknown payment' })
          if (choice === 'pay') fastpay.pay(sent.orderId, sent.amount)
          return route.fulfill({ status: 200, contentType: 'text/html', body: redirectPage(choice === 'pay' ? sent.successUrl : sent.cancelUrl) })
        })
      const signedIn = async (options) => {
        const opened = await openPage({ route: '/login', api: paying, waitFor: '[data-qa=login]', ...options })
        await standInFacebook(opened.context)
        await standInFastpay(opened.context)
        await opened.page.click('[data-qa=facebook-login]')
        await opened.page.waitForURL(`${ctx.BASE}/home`)
        await opened.page.locator('[data-qa=home]').waitFor()
        await opened.page.locator('[data-qa=post-card]').first().waitFor()
        return opened
      }
      try {
        const { context, page, log } = await signedIn({ width: 390, userAgent: ANDROID })
        const owner = await paying.store.findPageByExternalId('facebook', PAGE_FB)
        const pageId = owner?.id ?? ''
        const until = (selector, what, where = page) =>
          where.locator(selector).first().waitFor({ timeout: 15000 }).catch(async (error) => {
            const state = await where.evaluate(() => ({ path: location.pathname + location.search, main: (document.querySelector('main') ?? document.body).innerText.replace(/\s+/g, ' ').slice(0, 300) })).catch(() => ({}))
            throw new Error(`${error.message.split('\n')[0]} waiting for ${what} — at ${state.path}: ${state.main} | errors: ${[...log.errors, ...log.failed].slice(-3).join(' | ')}`)
          })
        const buy = async (packageId) => {
          await page.goto(`${ctx.BASE}/plans`)
          await until('[data-qa=package-option]', 'the packages')
          await page.click(`[data-qa=package-option][data-package=${packageId}]`)
          await page.click('[data-qa=buy]')
          await until('[data-qa=checkout]', 'the order summary')
        }
        const endPlan = async () => {
          const now = await paying.store.findPage(pageId)
          await paying.store.updatePage(pageId, { plan: { ...now.plan, startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - DAY) } }, new Date())
        }

        // A phone: the checkout pays with FastPay; the order's summary opens the FastPay app.
        await buy('basic')
        const checkout = await page.evaluate(() => ({ text: document.querySelector('[data-qa=checkout]')?.innerText ?? '', pay: document.querySelector('[data-qa=pay]')?.innerText ?? '', other: document.querySelector('[data-qa=pay-other-way]')?.innerText ?? '' }))
        check('With FastPay, the checkout pays online (its main button) and says how; the order can still be paid another way', checkout.pay.includes('پارەدان بە FastPay') && checkout.text.includes('پەڕەی پارێزراوی FastPay') && checkout.other.includes('ڕێگایەکی تر'), JSON.stringify(checkout).slice(0, 200))
        await shot(page, 'checkout-fastpay')
        await page.click('[data-qa=pay]')
        await until('[data-qa=fastpay-panel][data-way=app] [data-qa=fastpay-app]', 'the FastPay app’s button')
        check('On a phone the order’s summary offers the FastPay app, and FastPay’s website the other way; nothing asked of FastPay yet', (await page.locator('[data-qa=fastpay-panel] [data-qa=fastpay-web]').count()) === 1 && (await page.innerText('[data-qa=fastpay-panel]')).includes('کردنەوەی ئەپی FastPay') && fastpay.qrs.length === 0)
        await shot(page, 'fastpay-app')
        // The app opens (its link is not followed here) and is paid; back on the summary, it is found at once.
        await page.evaluate(() => document.addEventListener('click', (event) => event.target.closest?.('a[href^="appFpp:"]') && event.preventDefault(), true))
        await page.click('[data-qa=fastpay-app]')
        await until('[data-qa=fastpay-waiting]', 'waiting for the app')
        const [first] = await paying.store.listOrders({ limit: 10, pageId })
        const qr = fastpay.qrs[0]
        const link = await page.getAttribute('a[data-qa=fastpay-app]', 'href')
        check(
          'A tap opens the FastPay app: a payment QR for the order’s amount, its link to the app (the button is that link now)',
          first?.status === 'pending' && first.method === 'fastpay' && qr?.amount === 15000 && first.fastpay?.attempts[0] === qr.orderId && link === `appFpp://fast-pay.cash/qrpay?qrdata=fpqr-${qr.orderId}&clientUri=appfpclientWelambot&transactionId=${qr.orderId}`,
          JSON.stringify({ status: first?.status, method: first?.method, qr, link }).slice(0, 260),
        )
        fastpay.pay(qr.orderId, 15000, 'IQD', '+9647504445566')
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await until('[data-qa=fastpay-result][data-state=paid]', 'paid in the app')
        const paidInApp = await paying.store.findOrder(first?.id ?? '')
        check(
          'Paid in the app: the server checks it with FastPay itself; the order paid once, who paid kept for a refund, the plan started',
          paidInApp?.status === 'paid' && paidInApp.fastpay?.paidId === qr.orderId && paidInApp.fastpay.payer === '+9647504445566' && (await paying.store.findPage(pageId))?.plan?.orderId === paidInApp.id,
          JSON.stringify({ status: paidInApp?.status, fastpay: paidInApp?.fastpay }).slice(0, 240),
        )
        const receipt = await page.evaluate(() => ({ text: document.querySelector('[data-qa=fastpay-result]')?.innerText ?? '', status: document.querySelector('[data-qa=receipt] [data-qa=order-status]')?.dataset.status, panel: document.querySelectorAll('[data-qa=fastpay-panel]').length }))
        check('…and the summary says the payment was received, with the page and its plan’s end; nothing more to pay', receipt.text.includes('پارەکە وەرگیرا') && receipt.text.includes('شیلان شۆپ') && receipt.status === 'paid' && receipt.panel === 0, JSON.stringify(receipt).slice(0, 200))
        check('Its owner is told in the bell, once', (await paying.store.listNotices({ limit: 10, userId: paidInApp?.userId, kind: 'plan_active' })).length === 1)
        await shot(page, 'fastpay-paid')

        // FastPay's website, its Cancel button: back on the summary, the order is cancelled too (FastPay asked
        // first), and Plans again, the packages on sale.
        await endPlan()
        await buy('basic')
        await page.click('[data-qa=pay]')
        await until('[data-qa=fastpay-panel] [data-qa=fastpay-web]', 'the summary’s FastPay card')
        const [second] = await paying.store.listOrders({ limit: 10, pageId, status: 'pending' })
        let askedBefore = fastpay.asked.length
        choice = 'cancel'
        await page.click('[data-qa=fastpay-panel] [data-qa=fastpay-web]')
        await page.waitForURL(`${ctx.BASE}/plans`, { timeout: 15000 })
        await until('[data-qa=package-option]', 'Plans again, back from FastPay’s Cancel')
        const sent = fastpay.started[0]
        const cancelledThere = await paying.store.findOrder(second?.id ?? '')
        let toasts = await page.locator('[data-qa=toast]').allInnerTexts()
        check(
          'FastPay’s website: its page for the order’s amount, coming back to its summary; its Cancel button cancels the order too (FastPay asked first), and says so',
          sent?.amount === 15000 && sent.successUrl === `${ctx.BASE}/plans/history/${second?.id}?fastpay=done` && sent.cancelUrl === `${ctx.BASE}/plans/history/${second?.id}?fastpay=cancel` && cancelledThere?.status === 'cancelled' && cancelledThere.cancelledBy === 'customer' && fastpay.asked.length > askedBefore && toasts.some((text) => text.includes('لە FastPay هەڵوەشاندەوە')),
          JSON.stringify({ status: cancelledThere?.status, by: cancelledThere?.cancelledBy, sent, toasts }).slice(0, 260),
        )
        check(
          '…Plans again: no waiting order, the packages on sale; the console’s log says it was cancelled on FastPay',
          (await page.locator('[data-qa=plans-pending]').count()) === 0 && (await paying.store.listEvents({ limit: 10, kind: 'activity' })).some((entry) => entry.action === 'order.cancelled' && entry.details.orderId === second?.id && entry.details.from === 'fastpay'),
        )
        await shot(page, 'fastpay-cancelled')

        // A waiting order paid from Plans: its FastPay button, then FastPay's website.
        await buy('basic')
        await page.click('[data-qa=pay]')
        await until('[data-qa=fastpay-panel] [data-qa=fastpay-web]', 'the summary’s FastPay card')
        const [third] = await paying.store.listOrders({ limit: 10, pageId, status: 'pending' })
        const summary = await page.evaluate(() => {
          const box = (selector) => document.querySelector(selector)?.getBoundingClientRect()
          const steps = [...document.querySelectorAll('[data-qa=receipt-summary] [data-qa=order-status] li')].map((li) => li.dataset.state)
          const [support, cancel, details] = [box('[data-qa=receipt-support]'), box('[data-qa=receipt] [data-qa=order-cancel]'), box('[data-qa=receipt-details]')]
          return {
            steps: steps.join(),
            status: document.querySelector('[data-qa=receipt] [data-qa=order-status]')?.dataset.status,
            // The ways to pay in the order's own card, under its steps.
            panel: document.querySelectorAll('[data-qa=receipt-summary] [data-qa=fastpay-panel]').length,
            pair: Boolean(support && cancel && details) && Math.abs(support.top - cancel.top) < 1 && Math.abs(support.width - cancel.width) < 1 && support.top > details.bottom,
            cancel: document.querySelector('[data-qa=receipt] [data-qa=order-cancel]')?.innerText.trim(),
          }
        })
        check(
          'A waiting order’s summary: its steps (payment now) and the ways to pay in one card; under its details, support and cancelling side by side, as wide as each other',
          summary.steps === 'done,now,next' && summary.status === 'pending' && summary.panel === 1 && summary.pair && summary.cancel === 'هەڵوەشاندنەوە',
          JSON.stringify(summary),
        )
        await shot(page, 'receipt-pending-fastpay')
        await page.goto(`${ctx.BASE}/plans`)
        await until('[data-qa=plans-pending] [data-qa=fastpay-pay]', 'the waiting order with its FastPay button')
        check('Plans: the waiting order’s main button pays it with FastPay now', (await page.innerText('[data-qa=plans-pending] a.wb-solid[data-qa=fastpay-pay]')).includes('پارەدان بە FastPay'))
        const placed = await page.evaluate(() => {
          const list = document.querySelector('[data-qa=plans-pending] [data-qa=pending-steps]').getBoundingClientRect()
          const marks = [...document.querySelectorAll('[data-qa=plans-pending] [data-qa=step-mark]')].map((m) => m.getBoundingClientRect())
          const lines = [...document.querySelectorAll('[data-qa=plans-pending] [data-qa=step-line]')].map((l) => l.getBoundingClientRect())
          const near = (a, b) => Math.abs(a - b) <= 0.5
          const middle = (r) => (r.top + r.bottom) / 2
          if (marks.length !== 3 || lines.length !== 2) return { marks: marks.length, lines: lines.length }
          return {
            edges: near(marks[0].right, list.right) && near(marks[2].left, list.left) && near((marks[1].left + marks[1].right) / 2, (list.left + list.right) / 2),
            clear: near(lines[0].right, marks[0].left - 4) && near(lines[0].left, marks[1].right + 4) && near(lines[1].right, marks[1].left - 4) && near(lines[1].left, marks[2].right + 4),
            level: lines.every((line) => near(middle(line), middle(marks[0]))),
            size: marks.every((m) => near(m.width, 20) && near(m.height, 20)),
          }
        })
        check(
          '…its steps placed exactly: the first mark at the card’s start edge, the middle one centred, the last at its end edge; the lines 4px clear of the marks, through their middles',
          Boolean(placed.edges && placed.clear && placed.level && placed.size),
          JSON.stringify(placed),
        )
        const pair = async () =>
          page.evaluate(() => {
            const box = (qa) => document.querySelector(`[data-qa=plans-pending] [data-qa=${qa}]`)?.getBoundingClientRect()
            const [support, cancel] = [box('pending-contact'), box('order-cancel')]
            const card = document.querySelector('[data-qa=plans-pending]')
            const fits = [...card.querySelectorAll('a, button')].every((b) => b.scrollWidth <= b.clientWidth + 1)
            return { support, cancel, fits, wide: card.scrollWidth <= card.clientWidth + 1, cancelText: document.querySelector('[data-qa=plans-pending] [data-qa=order-cancel]')?.innerText.trim() }
          })
        const side = await pair()
        check(
          '…with support and cancelling side by side under it, as wide as each other, their words whole',
          Boolean(side.support && side.cancel) && Math.abs(side.support.top - side.cancel.top) < 1 && Math.abs(side.support.width - side.cancel.width) < 1 && side.fits && side.wide && side.cancelText === 'هەڵوەشاندنەوە',
          JSON.stringify(side),
        )
        const size = page.viewportSize()
        await page.setViewportSize({ width: 320, height: size.height })
        const narrow = await pair()
        check('On a 320px phone the two are one above the other, full width, nothing cut', Boolean(narrow.support && narrow.cancel) && narrow.cancel.top >= narrow.support.bottom && Math.abs(narrow.support.width - narrow.cancel.width) < 1 && narrow.fits && narrow.wide, JSON.stringify(narrow))
        await page.setViewportSize(size)
        await shot(page, 'plans-pending-fastpay')
        await page.click('[data-qa=plans-pending] [data-qa=fastpay-pay]')
        await until('[data-qa=fastpay-panel] [data-qa=fastpay-web]', 'the waiting order’s summary')
        choice = 'pay'
        await page.click('[data-qa=fastpay-panel] [data-qa=fastpay-web]')
        await until('[data-qa=fastpay-result][data-state=paid]', 'back from FastPay’s website, paid')
        const paidOnWeb = await paying.store.findOrder(third?.id ?? '')
        check('Paid on FastPay’s website: the order paid under its newest page id', paidOnWeb?.status === 'paid' && paidOnWeb.fastpay?.paidId === fastpay.started.at(-1)?.orderId && paidOnWeb.fastpay.payer === '+9647501112233', JSON.stringify(paidOnWeb?.fastpay).slice(0, 200))

        // The FastPay app: its payment declined there (FastPay says DECLINED). Back on the summary (which watches),
        // the order is cancelled too.
        await endPlan()
        await buy('basic')
        await page.click('[data-qa=pay]')
        await until('[data-qa=fastpay-panel][data-way=app] [data-qa=fastpay-app]', 'the FastPay app’s button')
        await page.evaluate(() => document.addEventListener('click', (event) => event.target.closest?.('a[href^="appFpp:"]') && event.preventDefault(), true))
        await page.click('[data-qa=fastpay-app]')
        await until('[data-qa=fastpay-waiting]', 'waiting for the app')
        const [declinedOrder] = await paying.store.listOrders({ limit: 10, pageId, status: 'pending' })
        fastpay.decline(fastpay.qrs.at(-1)?.orderId ?? '', 15000)
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await page.waitForURL(`${ctx.BASE}/plans`, { timeout: 15000 })
        await until('[data-qa=package-option]', 'Plans again, declined in the app')
        const declined = await paying.store.findOrder(declinedOrder?.id ?? '')
        toasts = await page.locator('[data-qa=toast]').allInnerTexts()
        check(
          'The FastPay app: its payment declined there; back on the summary, the order is cancelled too (as its customer’s), said so; Plans again',
          declined?.status === 'cancelled' && declined.cancelledBy === 'customer' && toasts.some((text) => text.includes('هەڵوەشایەوە')) && (await page.locator('[data-qa=plans-pending]').count()) === 0,
          JSON.stringify({ status: declined?.status, by: declined?.cancelledBy, toasts }).slice(0, 220),
        )

        // Not wanted after all: the app opened, not paid; cancelled from Plans' waiting order, asked first.
        await buy('basic')
        await page.click('[data-qa=pay]')
        await until('[data-qa=fastpay-panel][data-way=app] [data-qa=fastpay-app]', 'the FastPay app’s button')
        await page.evaluate(() => document.addEventListener('click', (event) => event.target.closest?.('a[href^="appFpp:"]') && event.preventDefault(), true))
        await page.click('[data-qa=fastpay-app]')
        await until('[data-qa=fastpay-waiting]', 'waiting for the app')
        const unwanted = (await paying.store.listOrders({ limit: 10, pageId, status: 'pending' }))[0]
        await page.goto(`${ctx.BASE}/plans`)
        await until('[data-qa=plans-pending] [data-qa=order-cancel]', 'the waiting order’s cancel button')
        await shot(page, 'plans-pending-cancel')
        await page.click('[data-qa=plans-pending] [data-qa=order-cancel]')
        await until('[data-qa=confirm] [data-qa=confirm-yes]', 'the question before cancelling')
        const question = (await page.innerText('[data-qa=confirm]')).replace(/\s+/g, ' ')
        check('Cancelling asks first: which order and its price, nothing charged, a new order any time; “No, keep it”', question.includes('هەڵدەوەشێنیتەوە') && question.includes('15,000') && question.includes('هیچ پارەیەکت لێ وەرناگیرێت') && question.includes('نا، با بمێنێت'), question.slice(0, 220))
        await settle(page)
        await shot(page, 'order-cancel-question')
        await page.click('[data-qa=confirm-no]')
        await page.locator('[data-qa=confirm-yes]').waitFor({ state: 'detached' })
        check('“No, keep it”: nothing changes, the order still waits', (await paying.store.findOrder(unwanted?.id ?? ''))?.status === 'pending' && (await page.locator('[data-qa=plans-pending]').count()) === 1)
        askedBefore = fastpay.asked.length
        await page.click('[data-qa=plans-pending] [data-qa=order-cancel]')
        await page.click('[data-qa=confirm-yes]')
        await page.locator('[data-qa=plans-pending]').waitFor({ state: 'detached', timeout: 15000 })
        const gone = await paying.store.findOrder(unwanted?.id ?? '')
        toasts = await page.locator('[data-qa=toast]').allInnerTexts()
        check(
          'Cancelled: FastPay asked first (nothing paid), the order cancelled by its customer, said so; Plans has no waiting order and the packages are on sale again',
          gone?.status === 'cancelled' && gone.cancelledBy === 'customer' && fastpay.asked.length > askedBefore && toasts.some((text) => text.includes('هەڵوەشایەوە')) && (await page.locator('[data-qa=package-option]').count()) > 0,
          JSON.stringify({ status: gone?.status, by: gone?.cancelledBy, asked: fastpay.asked.length - askedBefore, toasts }).slice(0, 240),
        )

        // The order sent to be paid another way (through support), as before; its summary can still pay it online.
        await endPlan()
        await buy('basic')
        await page.click('[data-qa=pay-other-way]')
        check('Choosing another way: its row is chosen and the button sends the order', (await page.getAttribute('[data-qa=pay-other-way]', 'aria-checked')) === 'true' && (await page.innerText('[data-qa=pay]')).includes('ناردنی داواکاری'))
        await page.click('[data-qa=pay]')
        await until('[data-qa=checkout-success]', 'the order sent')
        const other = (await paying.store.listOrders({ limit: 10, pageId, status: 'pending' }))[0]
        check('Another way: the order is sent (no FastPay), and its summary still offers to pay it online', other?.method === 'transfer' && !other.fastpay && (await page.locator('[data-qa=receipt] [data-qa=fastpay-panel]').count()) === 1 && (await page.innerText('[data-qa=checkout-success]')).includes('داواکارییەکە نێردرا'), JSON.stringify(other && { method: other.method, fastpay: other.fastpay }))
        await shot(page, 'receipt-other-way')
        // Pictures still on their way when the page moves on (to Plans, to FastPay's page) are dropped by the browser.
        const bad = unexpected(log, [/\.jpg: net::ERR_ABORTED/])
        check('FastPay on a phone: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
        await context.close()

        // A computer: FastPay's QR to scan with the app; paid there, the summary finds it by itself.
        const desk = await signedIn({ width: 1280 })
        await desk.page.goto(`${ctx.BASE}/plans/history/${other?.id}`)
        await until('[data-qa=fastpay-panel][data-way=qr] [data-qa=fastpay-app]', 'the button that shows the QR', desk.page)
        check('On a computer the summary offers the FastPay app by its QR', (await desk.page.innerText('[data-qa=fastpay-app]')).includes('QR'))
        await desk.page.click('[data-qa=fastpay-app]')
        await until('[data-qa=fastpay-panel][data-way=qr] [data-qa=fastpay-qr] img', 'the QR', desk.page)
        const scan = fastpay.qrs.at(-1)
        check('On a computer the summary shows FastPay’s QR, to scan with the app, and waits', (await desk.page.getAttribute('[data-qa=fastpay-qr] img', 'src')) === `https://staging-qr.fast-pay.iq/qr/${scan?.orderId}.png` && (await desk.page.locator('[data-qa=fastpay-waiting]').count()) === 1)
        await settle(desk.page)
        await shot(desk.page, 'fastpay-qr')
        fastpay.pay(scan?.orderId ?? '', 15000, 'IQD', '+9647507778899')
        await until('[data-qa=fastpay-result][data-state=paid]', 'paid with the QR', desk.page)
        check('Scanned and paid: the summary finds it by itself', (await paying.store.findOrder(other?.id ?? ''))?.status === 'paid')
        // Signed in, the test goes straight on to the order's summary: on a slow machine the browser cancels the
        // push key the app was still asking for (as the pictures above), which is not a failure.
        const badDesk = unexpected(desk.log, [/\.jpg: net::ERR_ABORTED/, /\/v1\/push\/key: net::ERR_ABORTED/])
        check('FastPay on a computer: no console errors or failed requests', badDesk.errors.length === 0 && badDesk.failed.length === 0, [...badDesk.errors, ...badDesk.failed].slice(0, 3).join(' | '))
        await desk.context.close()

        // The console: who paid and FastPay's ids; a refund goes back to the FastPay account that paid.
        const consoleTab = await openPage({ width: 1280, route: '/admin/orders', api: paying, waitFor: '[data-qa=admin]' })
        await consoleTab.page.locator('[data-qa=admin-sign-in]').waitFor()
        await consoleTab.page.fill('[data-qa=admin-sign-in] input[type=email]', QA_ADMIN.email)
        await consoleTab.page.fill('[data-qa=admin-sign-in] input[type=password]', QA_ADMIN.password)
        await consoleTab.page.click('[data-qa=admin-sign-in-button]')
        await consoleTab.page.click(`[data-qa=admin-row][data-id="${other?.id}"] [data-qa=admin-row-open]`)
        await waitOpen(consoleTab.page, 'admin-order')
        await consoleTab.page.locator('[data-qa=order-fastpay]').waitFor({ timeout: 10000 })
        const paidByQr = await paying.store.findOrder(other?.id ?? '')
        const facts = (await consoleTab.page.innerText('[data-qa=admin-order]')).replace(/\s+/g, ' ')
        check('The console’s order details show FastPay’s transaction id, the order’s id there and who paid', facts.includes(paidByQr?.fastpay?.transactionId ?? '?') && facts.includes(paidByQr?.fastpay?.paidId ?? '?') && facts.includes('+9647507778899'), facts.slice(0, 240))
        await settle(consoleTab.page)
        await consoleTab.page.screenshot({ path: path.join(SHOTS, 'live-console-order-fastpay.jpg'), type: 'jpeg', quality: 80 })
        await consoleTab.page.click('[data-qa=order-refund]')
        await waitOpen(consoleTab.page, 'admin-confirm')
        const offered = await consoleTab.page.innerText(`${dialog('admin-confirm')} [data-qa=refund-to-fastpay]`)
        check('Its refund offers to send the money back to that FastPay account (on)', offered.includes('+9647507778899') && (await consoleTab.page.getAttribute('[data-qa=refund-to-fastpay-switch]', 'aria-checked')) === 'true', offered.replace(/\s+/g, ' ').slice(0, 160))
        await settle(consoleTab.page)
        await consoleTab.page.screenshot({ path: path.join(SHOTS, 'live-console-refund-fastpay.jpg'), type: 'jpeg', quality: 80 })
        await consoleTab.page.click('[data-qa=admin-confirm-button]')
        await waitClosed(consoleTab.page, 'admin-confirm')
        for (let i = 0; i < 40 && (await paying.store.findOrder(other?.id ?? ''))?.status !== 'refunded'; i++) await consoleTab.page.waitForTimeout(100)
        const refunded = await paying.store.findOrder(other?.id ?? '')
        check(
          'Refunded: the money sent back through FastPay to the account that paid, the order refunded',
          refunded?.status === 'refunded' && fastpay.refunds.length === 1 && fastpay.refunds[0]?.payer === '+9647507778899' && fastpay.refunds[0]?.orderId === paidByQr?.fastpay?.paidId && fastpay.refunds[0]?.amount === 15000 && Boolean(refunded.fastpay?.refundId),
          JSON.stringify({ status: refunded?.status, refunds: fastpay.refunds }).slice(0, 240),
        )
        await consoleTab.context.close()
      } finally {
        await paying.close()
      }
    })

    await step('Deleting the account from Profile: its own screen, ticked first; then the server deletes it and all it kept, this device signed out, the free plan not given again', async () => {
      const { context, page, log } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
      await standInFacebook(context)
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      // Two pages on this account and none chosen on this new device: the app asks which one first.
      await page.locator('[data-qa=home], [data-qa=select-page]').first().waitFor()
      if (await page.locator('[data-qa=select-page]').count()) await page.locator('[data-qa=select-page-option]').first().click()
      await page.locator('[data-qa=home]').waitFor()
      const before = await api.store.findUserByFacebookId('fbu_live')
      const owned = before ? await api.store.listPages({ limit: 50, ownerId: before.id, now: new Date() }) : []
      await page.goto(`${ctx.BASE}/profile`)
      await page.locator('[data-qa=delete-account]').waitFor()
      await page.click('[data-qa=delete-account]')
      await waitOpen(page, 'leave')
      // Its button works only once the box is ticked.
      check('Its own screen: the red button cannot be used before the box is ticked', await page.locator('[data-qa=leave-confirm]').isDisabled())
      await page.click('[data-qa=leave-check]')
      await page.click('[data-qa=leave-confirm]')
      await page.waitForURL((url) => url.pathname === '/', { timeout: 8000 })
      await page.waitForTimeout(300)
      const toasts = await page.evaluate(() => [...document.querySelectorAll('[data-qa=toast]')].map((t) => t.innerText.trim()))
      const after = await api.store.findUserByFacebookId('fbu_live')
      const left = before ? await api.store.listPages({ limit: 50, ownerId: before.id, now: new Date() }) : []
      check(
        'Ticked and pressed, then deleted on the server: the account and its pages are gone; back on the landing page, a message says so',
        Boolean(before) && owned.length > 0 && after === null && left.length === 0 && toasts.some((t) => t.includes('هەژمارەکەت سڕایەوە')),
        JSON.stringify({ owned: owned.length, left: left.length, toasts }),
      )
      await page.goto(`${ctx.BASE}/home`)
      await page.waitForURL((url) => url.pathname !== '/home', { timeout: 8000 }).catch(() => undefined)
      check('This device is signed out: Home is not open now', new URL(page.url()).pathname !== '/home', page.url())
      // The same Facebook account again: a new account, and the free plan is not offered (its mark stayed).
      await page.goto(`${ctx.BASE}/login`)
      await page.locator('[data-qa=login]').waitFor()
      await page.click('[data-qa=facebook-login]')
      await page.waitForURL(`${ctx.BASE}/home`)
      await page.locator('[data-qa=home], [data-qa=select-page]').first().waitFor()
      if (await page.locator('[data-qa=select-page]').count()) await page.locator('[data-qa=select-page-option]').first().click()
      await page.locator('[data-qa=plan-card]').waitFor({ timeout: 8000 })
      const again = await api.store.findUserByFacebookId('fbu_live')
      check(
        'Signed up again with the same Facebook account: a new account, and Home does not offer the free plan',
        Boolean(again) && again?.id !== before?.id && (await page.locator('[data-qa=free-offer]').count()) === 0 && (await page.getAttribute('[data-qa=plan-card]', 'data-status')) === 'none',
      )
      // This step leaves screens while they load (signed out, sent home, signed in again): the browser cancels the
      // prices it was reading then, which is not a failure.
      const bad = unexpected(log, [/\/v1\/packages: net::ERR_ABORTED/])
      check('Deleting the account: no console errors or failed requests', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 3).join(' | '))
      await context.close()
    })

    await step('A sign-in that brings no page: one card, what happened and the ways to connect them', async () => {
      graph.person = { id: 'fbu_nopages', name: 'Nobody Pages' }
      graph.noPages = true
      try {
        const { context, page } = await openPage({ width: 390, route: '/login', api, waitFor: '[data-qa=login]' })
        await standInFacebook(context)
        await page.click('[data-qa=facebook-login]')
        const arrived = await page
          .locator('[data-qa=no-pages]')
          .waitFor({ timeout: 8000 })
          .then(() => true)
          .catch(() => false)
        if (!arrived) {
          await shot(page, 'select-page-none-missing')
          const where = await page.evaluate(() => ({ url: location.pathname + location.search, screens: [...document.querySelectorAll('[data-qa]')].slice(0, 12).map((el) => el.dataset.qa) }))
          check('No page brought: the page picker shows its card', false, JSON.stringify(where))
          await context.close()
          return
        }
        const card = await page.evaluate(() => {
          const box = (selector) => document.querySelector(selector)?.getBoundingClientRect()
          const section = box('[data-qa=no-pages]')
          const [pages, instagram] = [box('[data-qa=connect-pages]'), box('[data-qa=connect-instagram]')]
          return {
            title: document.querySelector('[data-qa=no-pages] h1#screen-title')?.textContent.trim(),
            // The card is the screen: no other heading, no mark of its own.
            headings: document.querySelectorAll('main h1, main h2').length,
            logos: document.querySelectorAll('main svg.text-logo').length,
            width: section && Math.round(section.width),
            // The main way first, full width (24px in from the card's edges); Instagram under it, as wide.
            buttons: Boolean(pages) && Math.round(pages.width) === Math.round(section.width) - 50 && (!instagram || (instagram.top > pages.bottom && Math.abs(instagram.width - pages.width) < 1)),
            primary: document.querySelector('[data-qa=connect-pages]')?.classList.contains('wb-solid'),
          }
        })
        check(
          'No page brought: one card as wide as the content, its heading the screen’s only one (no list, no second mark), then sign in again (main) and Instagram, full width',
          card.title === 'هیچ پەیجێک نەبەسترایەوە' && card.headings === 1 && card.logos === 0 && card.width === 358 && card.buttons && card.primary,
          JSON.stringify(card),
        )
        await shot(page, 'select-page-none')
        // Its main way goes to Facebook: on the way, the spinner in it, and a second tap does nothing (looked at a
        // frame after the tap, in one go, as Playwright waits for the next page once the browser is on its way).
        await context.route('**/v1/auth/facebook/start**', async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 600))
          return route.fallback()
        })
        const starts = []
        page.on('request', (request) => request.url().includes('/v1/auth/facebook/start') && starts.push(request.url()))
        const going = await page.evaluate(async () => {
          const button = document.querySelector('[data-qa=connect-pages]')
          button.click()
          await new Promise((resolve) => requestAnimationFrame(resolve))
          const seen = { busy: button.getAttribute('aria-busy'), ring: Boolean(button.querySelector('[data-qa=loader]')), events: getComputedStyle(button).pointerEvents }
          button.click()
          return seen
        })
        await page.waitForTimeout(200)
        check('“Connect pages” goes to Facebook with the spinner in it, and a second tap does not go again', going.busy === 'true' && going.ring && going.events === 'none' && starts.length === 1, JSON.stringify({ going, starts: starts.length }))
        await context.close()
      } finally {
        graph.person = null
        graph.noPages = false
      }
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
