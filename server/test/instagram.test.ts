import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { instagramDialogUrl, openToken, readStateCookie, stateCookieValue } from '../src/fbkit.ts'
import { withInstagramResult } from '../src/facebook.ts'
import { handleOf, imageInfo, instagramUsername, truncateBytes } from '../src/meta.ts'
import { commentsIn, tapsIn } from '../src/replies.ts'
import { APP_TEXTS } from '../src/answers.ts'
import { MEDIA_UNUSED_MS } from '../src/sweep.ts'
import type { Template } from '../src/types.ts'
import { APP_ID, FakeGraph, GraphError, IG_ACCOUNT, IG_MEDIA, IG_REEL, PAGE_FB, POST } from './fake-graph.ts'
import { wav } from './fixtures.ts'
import { addUser, call, FACEBOOK_OFF, type Running, SITE, startApp } from './helpers.ts'

/*
 * Instagram accounts (connected through Meta's Unified Login, answered like pages) and the pictures a private
 * message offers (uploaded, served to Meta, and sent when the person taps the message's button), with the
 * fake Meta of fake-graph.ts.
 */

const SECRET = 'test-app-secret'
const KEY = randomBytes(32)
const IG_CONFIG = '4262234680578916'
const FACEBOOK_IG = { appSecret: SECRET, tokenKey: KEY, configId: '', igConfigId: IG_CONFIG }
const CALLBACK = 'https://api.welambot.com/v1/auth/facebook/callback'

let app: Running
let graph: FakeGraph

/** Instagram offered to every customer (an admin's switch; off until Meta has approved the permissions). */
async function openInstagram() {
  await app.store.saveAppSettings({ ...(await app.store.getAppSettings()), instagram: true })
  // The API reads its settings at most every few seconds: a fresh app reads them now.
}

beforeEach(async () => {
  graph = new FakeGraph()
  app = await startApp({ facebook: FACEBOOK_IG, graph, random: () => 0 })
  await openInstagram()
})

afterEach(async () => {
  await app.close()
})

/** A request that does not follow redirects, with the cookies given. */
async function visit(path: string, ...cookies: string[]) {
  const cookie = cookies.filter(Boolean).join('; ')
  const response = await fetch(app.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
  return { status: response.status, location: response.headers.get('location') ?? '', cookies: response.headers.getSetCookie(), text: await response.text() }
}

const cookiePart = (cookies: string[], name: string) => cookies.find((line) => line.startsWith(`${name}=`))?.split(';')[0] ?? ''

async function signInWithFacebook() {
  const start = await visit('/v1/auth/facebook/start')
  const state = new URL(start.location).searchParams.get('state') ?? ''
  const back = await visit(`/v1/auth/facebook/callback?code=CODE-1&state=${state}`, cookiePart(start.cookies, 'wb_fb_state'))
  return cookiePart(back.cookies, 'wb_session')
}

/** The whole Instagram trip for a signed-in customer: start, Meta's answer (`answer`: the query back), back to the app. */
async function connectInstagram(session: string, next = '/home', answer = 'code=IG-CODE-1') {
  const start = await visit(`/v1/auth/instagram/start?next=${encodeURIComponent(next)}`, session)
  assert.equal(start.status, 302, start.text)
  const state = new URL(start.location).searchParams.get('state') ?? ''
  const back = await visit(`/v1/auth/facebook/callback?${answer}&state=${state}`, session, cookiePart(start.cookies, 'wb_fb_state'))
  return { start, back }
}

const as = (cookie: string) => ({
  get: (path: string) => call(app.base, 'GET', path, { cookie }),
  post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
  put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  del: (path: string) => call(app.base, 'DELETE', path, { cookie }),
  upload: async (bytes: Buffer, type: string) => {
    const response = await fetch(`${app.base}/v1/my/media`, { method: 'POST', headers: { origin: SITE, cookie, 'content-type': type }, body: bytes })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  },
})

async function notify(body: unknown) {
  const raw = JSON.stringify(body)
  const response = await fetch(`${app.base}/v1/facebook/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` },
    body: raw,
  })
  assert.equal(response.status, 200)
}

/** A JPEG's first bytes: SOI, a JFIF header, the frame with its size, then `extra` bytes of "data". */
function jpeg(width: number, height: number, extra = 64): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  const frame = Buffer.alloc(19)
  frame.set([0xff, 0xc0], 0)
  frame.writeUInt16BE(17, 2)
  frame[4] = 8
  frame.writeUInt16BE(height, 5)
  frame.writeUInt16BE(width, 7)
  frame.set([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 9)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, frame, randomBytes(extra), Buffer.from([0xff, 0xd9])])
}

/** A PNG's first bytes: the signature and its IHDR chunk. */
function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(45)
  bytes.writeUInt32BE(0x89504e47, 0)
  bytes.writeUInt32BE(0x0d0a1a0a, 4)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes.set([8, 2, 0, 0, 0], 24)
  return bytes
}

const igComment = (id: string, options: { media?: string; from?: { id?: string; username?: string } | null; parent?: string; account?: string; field?: string } = {}) => ({
  object: 'instagram',
  entry: [
    {
      id: options.account ?? IG_ACCOUNT,
      time: 1764320000,
      changes: [
        {
          field: options.field ?? 'comments',
          value: {
            id,
            text: 'How much is it?',
            ...(options.from === null ? {} : { from: options.from ?? { id: 'igsid_5', username: 'sara.k' } }),
            media: { id: options.media ?? IG_MEDIA, media_product_type: 'FEED' },
            ...(options.parent ? { parent_id: options.parent } : {}),
          },
        },
      ],
    },
  ],
})

const fbComment = (id: string) => ({
  object: 'page',
  entry: [{ id: PAGE_FB, time: 1764320000, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: id, post_id: POST, parent_id: POST, from: { id: 'psid_77', name: 'Sara' } } }] }],
})

/** A tap on a quick reply (Meta's `messages` event); each tap has its own message id unless the test says otherwise. */
let taps = 0
const tap = (object: 'page' | 'instagram', account: string, sender: string, payload: string, mid = `m_${++taps}`) => ({
  object,
  entry: [{ id: account, time: 1764320000, messaging: [{ sender: { id: sender }, recipient: { id: account }, timestamp: 1764320000, message: { mid, text: 'See the photos', quick_reply: { payload } } }] }],
})

/** A tap on a card's button (Meta's `messaging_postbacks` event). */
const postback = (object: 'page' | 'instagram', account: string, sender: string, payload: string, mid = `pb_${++taps}`) => ({
  object,
  entry: [{ id: account, time: 1764320000, messaging: [{ sender: { id: sender }, recipient: { id: account }, timestamp: 1764320000, postback: { mid, title: 'Order', payload } }] }],
})

/** The buyer writing a message of their own instead of tapping. */
const written = (object: 'page' | 'instagram', account: string, sender: string, text = 'Hello', mid = `w_${++taps}`) => ({
  object,
  entry: [{ id: account, time: 1764320000, messaging: [{ sender: { id: sender }, recipient: { id: account }, timestamp: 1764320000, message: { mid, text } }] }],
})

/** The console's activity log, once the events written in the background are in. */
async function activity() {
  await new Promise((resolve) => setTimeout(resolve, 20))
  return app.store.listEvents({ kind: 'activity', limit: 100 })
}

/** Signs in with Facebook, connects the Instagram account, starts its free plan and switches its first post on. */
async function instagramReady(template: Record<string, unknown> = {}) {
  const session = await signInWithFacebook()
  const me = as(session)
  const { back } = await connectInstagram(session)
  assert.equal(back.location, `${SITE}/home?instagram=connected`)
  const pageId = (await app.store.findPageByExternalId('instagram', IG_ACCOUNT))?.id ?? ''
  assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
  const made = await me.post('/v1/my/templates', { name: 'Coats', replies: ['Thank you! Check your messages.'], tag: true, dm: true, dmText: 'The price is 40,000 IQD.', ...template })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const on = await me.put(`/v1/my/pages/${pageId}/posts/${IG_MEDIA}`, { active: true, autoLike: true, templateId: made.body.template.id })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  return { session, me, pageId, templateId: made.body.template.id as string }
}

/** Signs in with Facebook, uploads pictures, makes a template offering them and switches the page's first post on. */
async function facebookWithPictures(count = 2) {
  const session = await signInWithFacebook()
  const me = as(session)
  const pageId = (await app.store.findPageByExternalId('facebook', PAGE_FB))?.id ?? ''
  assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
  const images: string[] = []
  for (let n = 0; n < count; n++) images.push((await me.upload(jpeg(800 + n, 600), 'image/jpeg')).body.image.id)
  const made = await me.post('/v1/my/templates', { name: 'Dresses', replies: ['Sent you the price!'], dm: true, dmText: 'The price is 25,000 IQD.', images, imageButton: 'See the photos' })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true, templateId: made.body.template.id })).status, 200)
  return { session, me, pageId, images, templateId: made.body.template.id as string }
}

describe('the small pieces (Instagram and pictures)', () => {
  test('connecting Instagram goes to Unified Login with its configuration, back to the sign-in callback', () => {
    const url = new URL(instagramDialogUrl({ ...FACEBOOK_OFF, ...FACEBOOK_IG }, 'STATE'))
    assert.equal(url.origin + url.pathname, 'https://www.facebook.com/v27.0/dialog/oauth')
    assert.equal(url.searchParams.get('client_id'), APP_ID)
    assert.equal(url.searchParams.get('config_id'), IG_CONFIG)
    assert.equal(url.searchParams.get('redirect_uri'), CALLBACK)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('override_default_response_type'), 'true')
    assert.equal(url.searchParams.get('prompt'), 'login', 'both ways in: Instagram and Facebook')
    assert.equal(url.searchParams.get('state'), 'STATE')
    assert.equal(url.searchParams.get('scope'), null, 'what it asks for lives in the configuration')
  })

  test('the state cookie says what the trip was for; cookies from before Instagram still sign in', () => {
    const state = 'A'.repeat(32)
    assert.deepEqual(readStateCookie(stateCookieValue(state, '/plans?package=pro')), { state, next: '/plans?package=pro', kind: 'signin' })
    assert.deepEqual(readStateCookie(stateCookieValue(state, '/home', { kind: 'instagram', userId: 'usr_abc123' })), { state, next: '/home', kind: 'instagram', userId: 'usr_abc123' })
    assert.equal(readStateCookie(`${state}.${Buffer.from('/home').toString('base64url')}.xx.usr_1`), null, 'an unknown kind is refused')
    assert.equal(readStateCookie(`${state}.${Buffer.from('/home').toString('base64url')}.ig`), null, 'Instagram needs its account')
    assert.equal(withInstagramResult('/home', 'connected'), '/home?instagram=connected')
    assert.equal(withInstagramResult('/plans?package=pro', 'none'), '/plans?package=pro&instagram=none')
  })

  test('new Instagram comments are read from a notification; live comments, odd ids and other fields are not', () => {
    const found = commentsIn(igComment('18000000000000001', { parent: '18000000000000000' }))
    assert.deepEqual(found, [
      { platform: 'instagram', pageExternalId: IG_ACCOUNT, commentId: '18000000000000001', postId: IG_MEDIA, parentId: '18000000000000000', fromId: 'igsid_5', fromName: 'sara.k', text: 'How much is it?' },
    ])
    assert.deepEqual(commentsIn(igComment('18000000000000002', { field: 'live_comments' })), [])
    assert.deepEqual(commentsIn(igComment('../x')), [], 'only digits')
    assert.deepEqual(commentsIn(igComment('18000000000000003', { from: { id: 'igsid_5', username: 'bad name!' } }))[0]?.fromName, null)
    assert.deepEqual(commentsIn({ object: 'user', entry: [] }), [])
  })

  test('taps on a private reply’s buttons are read from Facebook and Instagram (quick replies and cards’ postbacks); echoes and other payloads are not', () => {
    const offer = `io_${'a'.repeat(24)}`
    const product = 'pr_0a1b2c3d'
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', `WB_MORE:${offer}`, 'm_x')), [
      { platform: 'facebook', accountIds: [PAGE_FB, PAGE_FB], senderId: 'psid_77', action: 'more', offerId: offer, productId: null, mid: 'm_x' },
    ])
    assert.equal(tapsIn(tap('instagram', IG_ACCOUNT, 'igsid_5', `WB_MORE:${offer}`))[0]?.platform, 'instagram')
    // A card's buttons are postbacks: the same payloads, from another event.
    assert.deepEqual(tapsIn(postback('page', PAGE_FB, 'psid_77', `WB_BUY:${offer}:${product}`, 'pb_x')), [
      { platform: 'facebook', accountIds: [PAGE_FB, PAGE_FB], senderId: 'psid_77', action: 'buy', offerId: offer, productId: product, mid: 'pb_x' },
    ])
    assert.deepEqual(
      tapsIn(postback('instagram', IG_ACCOUNT, 'igsid_5', `WB_PICS:${offer}:${product}`)).map((entry) => [entry.platform, entry.action, entry.productId]),
      [['instagram', 'pictures', product]],
    )
    // The old pictures button of a message sent before blocks still works.
    assert.equal(tapsIn(tap('page', PAGE_FB, 'psid_77', `WB_IMG:${offer}`))[0]?.action, 'legacy')
    // Other payloads, odd ids, a card's button without its product, a product with a wrong id: nothing.
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', 'OTHER:1')), [])
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', 'WB_MORE:io_short')), [])
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', `WB_MORE:${offer}:${product}`)), [], 'a continue button names no product')
    assert.deepEqual(tapsIn(postback('page', PAGE_FB, 'psid_77', `WB_BUY:${offer}`)), [], 'an order button names its product')
    assert.deepEqual(tapsIn(postback('page', PAGE_FB, 'psid_77', `WB_BUY:${offer}:pr_zz`)), [])
    assert.deepEqual(tapsIn(postback('page', PAGE_FB, 'psid_77', `WB_BUY:${offer}:${product}:x`)), [])
    const echo = tap('page', PAGE_FB, 'psid_77', `WB_MORE:${offer}`)
    ;(echo.entry[0]?.messaging[0]?.message as Record<string, unknown>).is_echo = true
    assert.deepEqual(tapsIn(echo), [])
  })

  test('a written reply is read as one, never as a button; the account’s own messages and the form’s answers are not', () => {
    assert.deepEqual(tapsIn(written('page', PAGE_FB, 'psid_77', 'Hello', 'w_x')), [
      { platform: 'facebook', accountIds: [PAGE_FB, PAGE_FB], senderId: 'psid_77', action: 'written', offerId: '', productId: null, mid: 'w_x' },
    ])
    assert.equal(tapsIn(written('instagram', IG_ACCOUNT, 'igsid_5'))[0]?.action, 'written')
    assert.deepEqual(tapsIn(written('page', PAGE_FB, PAGE_FB)), [], 'the page writing to itself')
    // The order form's own buttons (an answer, the form’s «Order») carry a payload that is not a reply's: shop.ts answers them.
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', 'WB_ANS:yes')), [])
    assert.deepEqual(tapsIn(tap('page', PAGE_FB, 'psid_77', `WB_ORD:oo_${'a'.repeat(24)}`)), [])
  })

  test('a picture’s kind and size come from its first bytes; anything else is refused', () => {
    assert.deepEqual(imageInfo(jpeg(1280, 720)), { type: 'image/jpeg', width: 1280, height: 720 })
    assert.deepEqual(imageInfo(png(640, 480)), { type: 'image/png', width: 640, height: 480 })
    assert.equal(imageInfo(Buffer.from('GIF89a........')), null)
    assert.equal(imageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x04, 0, 0])), null, 'image data before any frame')
    assert.equal(imageInfo(Buffer.alloc(0)), null)
  })

  test('Instagram’s 1000 bytes: a longer text is cut at a whole letter, with “…”; handles and usernames', () => {
    const kurdish = 'نرخی ئەم کاڵایە '.repeat(80)
    const cut = truncateBytes(kurdish, 1000)
    assert.ok(Buffer.byteLength(cut, 'utf8') <= 1000)
    assert.ok(cut.endsWith('…'))
    assert.ok(kurdish.startsWith(cut.slice(0, -1)))
    assert.equal(truncateBytes('short', 1000), 'short')
    assert.equal(instagramUsername({ url: 'https://www.instagram.com/shilan.style/' }), 'shilan.style')
    assert.equal(handleOf({ platform: 'instagram', url: 'https://www.instagram.com/shilan.style/' }), 'shilan.style')
    assert.equal(handleOf({ platform: 'facebook', url: 'https://www.facebook.com/shilanshop' }), 'shilanshop')
    assert.equal(instagramUsername({ url: 'https://evil.example/x' }), '')
  })
})

describe('connecting Instagram', () => {
  test('signed out, the start sends the visitor to sign in first; signed in, off to Unified Login with a state cookie for this account', async () => {
    const out = await visit('/v1/auth/instagram/start?next=%2Fposts')
    assert.equal(out.status, 302)
    assert.equal(out.location, `${SITE}/login?next=%2Fposts`)
    const session = await signInWithFacebook()
    const start = await visit('/v1/auth/instagram/start?next=%2Fposts', session)
    const dialog = new URL(start.location)
    assert.equal(dialog.searchParams.get('config_id'), IG_CONFIG)
    const cookie = start.cookies.find((line) => line.startsWith('wb_fb_state=')) ?? ''
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /Path=\/v1\/auth\/facebook/)
    const user = await app.store.findUserByFacebookId('fbu_1')
    assert.ok(cookie.includes(`.ig.${user?.id}`), 'the trip belongs to this account')
  })

  test('the callback: the account kept like a page (no plan yet), its sealed token, its notifications; back with “connected”', async () => {
    const session = await signInWithFacebook()
    const { back } = await connectInstagram(session, '/posts')
    assert.equal(back.location, `${SITE}/posts?instagram=connected`)
    assert.deepEqual(graph.named('exchangeCode')[1]?.args, ['IG-CODE-1', CALLBACK], 'the same redirect address as the dialog')
    assert.deepEqual(graph.named('tokenInfo')[0]?.args, ['BUSINESS-TOKEN'])
    assert.deepEqual(graph.named('instagramAccounts')[0]?.args, ['BUSINESS-TOKEN'])
    assert.deepEqual(graph.named('subscribeInstagram')[0]?.args, [IG_ACCOUNT, 'BUSINESS-TOKEN', ['comments', 'messages', 'messaging_postbacks']])

    const page = await app.store.findPageByExternalId('instagram', IG_ACCOUNT)
    const user = await app.store.findUserByFacebookId('fbu_1')
    assert.equal(page?.ownerId, user?.id)
    assert.equal(page?.platform, 'instagram')
    assert.equal(page?.name, 'Shilan Style')
    assert.equal(page?.url, 'https://www.instagram.com/shilan.style/')
    assert.equal(page?.plan, null)
    assert.equal(page?.freeTrialAt, null)
    const link = await app.store.findPageLink(page?.id ?? '')
    assert.equal(openToken(KEY, link?.token ?? ''), 'BUSINESS-TOKEN')
    assert.ok(!link?.token?.includes('BUSINESS-TOKEN'), 'sealed')
    assert.equal(link?.connectedBy, 'sysu_1')
    assert.deepEqual(link?.fields, ['comments', 'messages', 'messaging_postbacks'])
    assert.equal(link?.problem, null)
    assert.ok(link?.tasks.includes('instagram_manage_comments'))

    const state = await as(session).get('/v1/my/state')
    assert.equal(state.body.facebook.instagram, true)
    const account = state.body.pages.find((entry: { platform: string }) => entry.platform === 'instagram')
    assert.equal(account.handle, 'shilan.style')
    assert.equal(account.connected, true)
    assert.equal(account.canLike, true)
    assert.equal(account.canMessage, true)
    assert.equal(account.picture, `https://api.welambot.com/v1/my/pages/${page?.id}/picture`)
    assert.equal(JSON.stringify(state.body).includes('BUSINESS-TOKEN'), false, 'no token ever reaches the site')
    const picture = await as(session).get(`/v1/my/pages/${page?.id}/picture`)
    assert.equal(picture.status, 302)
    assert.equal(picture.headers.get('location'), `https://cdninstagram.example/${IG_ACCOUNT}.jpg`)
    await as(session).get(`/v1/my/pages/${page?.id}/picture`)
    assert.equal(graph.named('instagramPicture').length, 1, 'looked up once, then kept')
    assert.equal((await activity()).filter((entry) => entry.action === 'instagram.connected').length, 1)
  })

  test('connecting again: the same account, its name and token brought up to date', async () => {
    const session = await signInWithFacebook()
    await connectInstagram(session)
    graph.accounts = [{ id: IG_ACCOUNT, username: 'shilan.boutique', name: null }]
    await connectInstagram(session)
    const pages = (await app.store.listPages({ limit: 10, platform: 'instagram', now: app.clock.now() }))
    assert.equal(pages.length, 1)
    assert.equal(pages[0]?.name, 'shilan.boutique', 'no display name: the username')
    assert.equal(pages[0]?.url, 'https://www.instagram.com/shilan.boutique/')
  })

  test('a token for another app, or one that does not work, is never kept', async () => {
    const session = await signInWithFacebook()
    graph.token = { ...graph.token, appId: '999999999' }
    assert.equal((await connectInstagram(session)).back.location, `${SITE}/home?instagram=failed`)
    graph.token = { ...graph.token, appId: APP_ID, valid: false }
    assert.equal((await connectInstagram(session)).back.location, `${SITE}/home?instagram=failed`)
    assert.equal(graph.named('instagramAccounts').length, 0)
    assert.equal((await app.store.listPages({ limit: 10, platform: 'instagram', now: app.clock.now() })).length, 0)
    const security = await app.store.listEvents({ kind: 'security', limit: 10 })
    assert.ok(security.some((entry) => entry.action === 'instagram.bad_token'))
  })

  test('nothing shared, cancelled, Meta failing, or every account someone else’s: back with the reason', async () => {
    const session = await signInWithFacebook()
    graph.accounts = []
    assert.equal((await connectInstagram(session)).back.location, `${SITE}/home?instagram=none`)
    assert.equal((await connectInstagram(session, '/home', 'error=access_denied')).back.location, `${SITE}/home?instagram=cancelled`)
    graph.accounts = [{ id: IG_ACCOUNT, username: 'shilan.style', name: 'Shilan Style' }]
    graph.fail('exchangeCode', new GraphError(400, 100, null, 'code was used'))
    assert.equal((await connectInstagram(session)).back.location, `${SITE}/home?instagram=failed`)
    const other = await addUser(app.store, { email: 'other@example.com', name: 'Other' })
    await app.store.createPage({ id: 'pg_ig_other', ownerId: other.id, platform: 'instagram', externalId: IG_ACCOUNT, name: 'Theirs', url: null, status: 'active', plan: null, freeTrialAt: null, createdAt: app.clock.now(), updatedAt: app.clock.now() })
    assert.equal((await connectInstagram(session)).back.location, `${SITE}/home?instagram=owned`)
    assert.equal((await app.store.findPage('pg_ig_other'))?.ownerId, other.id, 'it stays theirs')
  })

  test('the trip of one account is not finished by another signed in meanwhile', async () => {
    const session = await signInWithFacebook()
    const start = await visit('/v1/auth/instagram/start', session)
    const state = new URL(start.location).searchParams.get('state') ?? ''
    await addUser(app.store, { email: 'second@example.com', password: 'Second-pass-2026!', name: 'Second' })
    const login = await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'second@example.com', password: 'Second-pass-2026!' } })
    const second = cookiePart(login.cookies, 'wb_session')
    const back = await visit(`/v1/auth/facebook/callback?code=IG-CODE-1&state=${state}`, second, cookiePart(start.cookies, 'wb_fb_state'))
    assert.equal(back.location, `${SITE}/login?next=%2Fhome`)
    assert.equal(graph.named('exchangeCode').length, 1, 'only the Facebook sign-in’s code was used')
  })

  test('until an admin opens Instagram to every customer, only super admins and accounts with Instagram already connected are offered it', async () => {
    await app.close()
    graph = new FakeGraph()
    app = await startApp({ facebook: FACEBOOK_IG, graph, random: () => 0 })
    const session = await signInWithFacebook()
    assert.equal((await as(session).get('/v1/my/state')).body.facebook.instagram, false, 'not offered')
    assert.equal((await visit('/v1/auth/instagram/start', session)).location, `${SITE}/home?instagram=unavailable`)
    // An account that has one connected can always connect it again.
    const user = await app.store.findUserByFacebookId('fbu_1')
    await app.store.createPage({ id: 'pg_ig_mine', ownerId: user?.id ?? '', platform: 'instagram', externalId: IG_ACCOUNT, name: 'Mine', url: null, status: 'active', plan: null, freeTrialAt: null, createdAt: app.clock.now(), updatedAt: app.clock.now() })
    assert.equal((await as(session).get('/v1/my/state')).body.facebook.instagram, true)
    assert.match((await visit('/v1/auth/instagram/start', session)).location, /^https:\/\/www\.facebook\.com\//)
    // A super admin opens it to everyone from the console.
    await addUser(app.store, { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026', role: 'super_admin', name: 'Admin' })
    const login = await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' } })
    const admin = as(cookiePart(login.cookies, 'wb_session'))
    const opened = await admin.put('/v1/admin/app', { open: true, message: '', instagram: true })
    assert.equal(opened.status, 200, JSON.stringify(opened.body))
    assert.equal(opened.body.app.instagram, true)
    const kept = await admin.put('/v1/admin/app', { open: true, message: '' })
    assert.equal(kept.body.app.instagram, true, 'left out, it stays as it was')
    assert.equal((await admin.put('/v1/admin/app', { open: true, instagram: 'yes' })).body.field, 'instagram')
    const audit = await app.store.listAudit(10)
    assert.ok(audit.some((entry) => entry.action === 'app.instagram_on'))
  })

  test('without the comments permission the account says so; without Instagram set up the button leads back with “unavailable”', async () => {
    const session = await signInWithFacebook()
    graph.token = { ...graph.token, scopes: ['instagram_basic', 'instagram_manage_messages'] }
    await connectInstagram(session)
    const page = await app.store.findPageByExternalId('instagram', IG_ACCOUNT)
    assert.equal((await app.store.findPageLink(page?.id ?? ''))?.problem, 'no_comments')
    const account = (await as(session).get('/v1/my/state')).body.pages.find((entry: { platform: string }) => entry.platform === 'instagram')
    assert.equal(account.problem, 'no_comments')
    assert.equal(account.canLike, false)

    await app.close()
    app = await startApp({ facebook: { appSecret: SECRET, tokenKey: KEY }, graph, random: () => 0 })
    const again = await signInWithFacebook()
    assert.equal((await visit('/v1/auth/instagram/start', again)).location, `${SITE}/home?instagram=unavailable`)
    assert.equal((await as(again).get('/v1/my/state')).body.facebook.instagram, false)
  })
})

describe('Instagram posts and replies', () => {
  test('posts and reels come from Instagram; a post that is not the account’s cannot be set; liking needs its permission', async () => {
    const { me, pageId } = await instagramReady()
    const list = await me.get(`/v1/my/pages/${pageId}/posts`)
    assert.equal(list.status, 200)
    assert.deepEqual(
      list.body.posts.map((post: { id: string; type: string; active: boolean }) => [post.id, post.type, post.active]),
      [
        [IG_MEDIA, 'post', true],
        [IG_REEL, 'reel', false],
      ],
    )
    assert.deepEqual(graph.named('instagramMedia')[0]?.args, [IG_ACCOUNT, 'BUSINESS-TOKEN', 50])
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/17999999999999999`, { active: false })).status, 404, 'not among the account’s posts')
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5001`, { active: false })).status, 404, 'a Facebook id')

    // The business did not give the engagement permission: no liking.
    const link = await app.store.findPageLink(pageId)
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), tasks: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'] })
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${IG_REEL}`, { autoLike: true })).body.error, 'like_unavailable')
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${IG_REEL}`, { autoLike: false })).status, 200)
  })

  test('a new comment: a reply that mentions them by @username, a like and the private message, from the account', async () => {
    await instagramReady()
    await notify(igComment('18000000000000011'))
    await app.app.replier.idle()
    assert.deepEqual(graph.named('instagramReply')[0]?.args, ['18000000000000011', 'BUSINESS-TOKEN', '@sara.k Thank you! Check your messages.'])
    assert.deepEqual(graph.named('instagramLike')[0]?.args, [IG_ACCOUNT, 'BUSINESS-TOKEN', '18000000000000011'])
    assert.deepEqual(graph.named('privateReply')[0]?.args, [IG_ACCOUNT, 'BUSINESS-TOKEN', '18000000000000011', { text: 'The price is 40,000 IQD.' }])
    assert.equal(graph.named('reply').length + graph.named('like').length, 0, 'never Facebook’s calls')
    const [job] = app.store.replyJobList()
    assert.equal(job?.status, 'done')
    assert.equal(job?.messaged, true)
    assert.equal(job?.fromName, null, 'the commenter’s name is not kept')
    const event = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(event?.details.platform, 'instagram')
    assert.equal(event?.details.like, 'done')
    assert.equal(JSON.stringify(event).includes('sara.k'), false)
  })

  test('not answered: the account’s own comments (by id or by name), replies in a thread', async () => {
    await instagramReady()
    await notify(igComment('18000000000000021', { from: { id: IG_ACCOUNT, username: 'shilan.style' } }))
    await notify(igComment('18000000000000022', { from: { id: 'igsid_own', username: 'Shilan.Style' } }))
    await notify(igComment('18000000000000023', { parent: '18000000000000011' }))
    await app.app.replier.idle()
    assert.equal(graph.named('instagramReply').length, 0)
    assert.equal(app.store.replyJobList().length, 0)
  })

  test('a like Instagram refuses (a private account) or a permission not given never stops the message', async () => {
    const { pageId } = await instagramReady()
    graph.fail('instagramLike', new GraphError(400, 100, null, 'Media from private accounts cannot be liked'))
    await notify(igComment('18000000000000031'))
    await app.app.replier.idle()
    let job = app.store.replyJobList().find((entry) => entry.id === '18000000000000031')
    assert.equal(job?.liked, false)
    assert.equal(job?.messaged, true)
    assert.equal(job?.error, null)
    assert.equal((await activity()).find((entry) => entry.action === 'facebook.reply')?.details.like, 'refused')

    const link = await app.store.findPageLink(pageId)
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), tasks: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'] })
    await notify(igComment('18000000000000032'))
    await app.app.replier.idle()
    assert.equal(graph.named('instagramLike').length, 1, 'not tried without the permission')
    job = app.store.replyJobList().find((entry) => entry.id === '18000000000000032')
    assert.equal(job?.messaged, true)
  })

  test('an older private message longer than Instagram allows is cut to 1000 bytes, not refused', async () => {
    const { templateId } = await instagramReady()
    const template = (await app.store.findTemplate(templateId)) as Template
    await app.store.saveTemplate({ ...template, dmText: 'نرخی ئەم کاڵایە '.repeat(80) })
    await notify(igComment('18000000000000041'))
    await app.app.replier.idle()
    const sent = graph.named('privateReply')[0]?.args[3] as { text: string }
    assert.ok(Buffer.byteLength(sent.text, 'utf8') <= 1000)
    assert.ok(sent.text.endsWith('…'))
  })
})

describe('pictures in private messages', () => {
  test('uploaded as JPEG or PNG, checked, kept under a random id, served to anyone with the address', async () => {
    const session = await signInWithFacebook()
    const me = as(session)
    const bytes = jpeg(1200, 900)
    const made = await me.upload(bytes, 'image/jpeg')
    assert.equal(made.status, 201, JSON.stringify(made.body))
    assert.match(made.body.image.id, /^[A-Za-z0-9_-]{22}\.jpg$/)
    assert.equal(made.body.image.url, `https://api.welambot.com/v1/media/${made.body.image.id}`)
    assert.deepEqual([made.body.image.width, made.body.image.height], [1200, 900])
    const served = await fetch(`${app.base}/v1/media/${made.body.image.id}`)
    assert.equal(served.status, 200)
    assert.equal(served.headers.get('content-type'), 'image/jpeg')
    assert.match(served.headers.get('cache-control') ?? '', /public, max-age=31536000, immutable/)
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), bytes, 'the same bytes')
    const head = await fetch(`${app.base}/v1/media/${made.body.image.id}`, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-length'), String(bytes.length))
    assert.equal((await me.upload(png(300, 300), 'image/png')).body.image.id.endsWith('.png'), true)

    assert.equal((await fetch(`${app.base}/v1/media/${'A'.repeat(22)}.jpg`)).status, 404)
    assert.equal((await fetch(`${app.base}/v1/media/..%2Fetc`)).status, 404)
    assert.equal((await me.upload(Buffer.from('GIF89a'), 'image/gif')).status, 415)
    assert.equal((await me.upload(png(300, 300), 'image/jpeg')).body.error, 'invalid_image', 'bytes that are not what they say')
    assert.equal((await me.upload(jpeg(8, 8), 'image/jpeg')).body.error, 'invalid_image', 'too small')
    assert.equal((await me.upload(Buffer.alloc(1_000_001, 1), 'image/jpeg')).status, 413)
    const signedOut = await fetch(`${app.base}/v1/my/media`, { method: 'POST', headers: { origin: SITE, 'content-type': 'image/jpeg' }, body: jpeg(100, 100) })
    assert.equal(signedOut.status, 401)
  })

  test('a template offers at most five of the customer’s own pictures, with the private message and a button', async () => {
    const session = await signInWithFacebook()
    const me = as(session)
    const ids: string[] = []
    for (let n = 0; n < 6; n++) ids.push((await me.upload(jpeg(400 + n, 400), 'image/jpeg')).body.image.id)
    const base = { name: 'P', replies: ['Hi'], dm: true, dmText: 'Price inside.' }
    assert.equal((await me.post('/v1/my/templates', { ...base, images: ids, imageButton: 'Photos' })).body.field, 'images', 'six')
    assert.equal((await me.post('/v1/my/templates', { ...base, images: [ids[0], ids[0]], imageButton: 'Photos' })).body.field, 'images', 'twice the same')
    assert.equal((await me.post('/v1/my/templates', { ...base, dm: false, dmText: '', images: [ids[0]], imageButton: 'Photos' })).body.field, 'images', 'without the message')
    assert.equal((await me.post('/v1/my/templates', { ...base, images: [ids[0]] })).status, 201, 'without a button: the app’s own words')
    assert.equal((await me.post('/v1/my/templates', { ...base, images: [ids[0]], imageButton: 'x'.repeat(21) })).body.field, 'imageButton', 'longer than Meta shows')
    assert.equal((await me.post('/v1/my/templates', { ...base, dmText: 'ئ'.repeat(501) })).body.field, 'dmText', 'more than Instagram’s 1000 bytes')
    // Someone else's picture.
    await addUser(app.store, { email: 'other@example.com', password: 'Other-pass-2026!', name: 'Other' })
    const login = await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'other@example.com', password: 'Other-pass-2026!' } })
    const theirs = (await as(cookiePart(login.cookies, 'wb_session')).upload(jpeg(500, 500), 'image/jpeg')).body.image.id
    assert.equal((await me.post('/v1/my/templates', { ...base, images: [theirs], imageButton: 'Photos' })).status, 404)

    const made = await me.post('/v1/my/templates', { ...base, images: ids.slice(0, 5), imageButton: '  See the photos  ' })
    assert.equal(made.status, 201, JSON.stringify(made.body))
    assert.equal(made.body.template.imageButton, 'See the photos')
    assert.deepEqual(
      made.body.template.images,
      ids.slice(0, 5).map((id) => ({ id, url: `https://api.welambot.com/v1/media/${id}` })),
    )
    const changed = await me.put(`/v1/my/templates/${made.body.template.id}`, { ...base, images: [], imageButton: 'ignored' })
    assert.deepEqual(changed.body.template.images, [])
    assert.equal(changed.body.template.imageButton, '', 'no pictures, no button')
  })

  test('Facebook: the text goes first with the continue button; the commenter’s first tap sends the pictures, once, in order', async () => {
    const { pageId, images } = await facebookWithPictures(3)
    await notify(fbComment('c_pics'))
    await app.app.replier.idle()
    const [, token, commentId, message] = graph.named('privateReply')[0]?.args as [string, string, string, { text: string; quickReplies: { title: string; payload: string }[] }]
    assert.equal(token, 'PAGE-TOKEN-1001')
    assert.equal(commentId, 'c_pics')
    assert.equal(message.text, 'The price is 25,000 IQD.')
    assert.equal(message.quickReplies.length, 1)
    assert.equal(message.quickReplies[0]?.title, 'See the photos')
    const payload = message.quickReplies[0]?.payload ?? ''
    assert.match(payload, /^WB_MORE:io_[0-9a-f]{24}$/)
    const [offer] = app.store.replyOfferList()
    assert.equal(offer?.status, 'pending')
    assert.equal(offer?.recipientId, 'psid_77')
    assert.equal(offer?.pageId, pageId)
    assert.equal(offer?.platform, 'facebook')
    assert.deepEqual(offer?.rest?.blocks, ['images'])
    assert.deepEqual(offer?.rest?.images, images)
    assert.equal(offer?.expiresAt?.getTime(), app.clock.now().getTime() + 7 * 24 * 60 * 60 * 1000, 'good for the 7 days Meta allows a private reply')
    assert.equal((await activity()).find((entry) => entry.action === 'facebook.reply')?.details.offer, 'offered')

    // A tap arriving at another page: nothing goes.
    await notify(tap('page', '9999', 'psid_other', payload))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 0)
    // Someone else’s tap on this page’s message: one polite line, and the offer still waits for the commenter.
    await notify(tap('page', PAGE_FB, 'psid_other', payload))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 0)
    assert.deepEqual(graph.named('sendMessage').map((call) => [call.args[2], (call.args[3] as { text: string }).text]), [['psid_other', APP_TEXTS.ckb.expired]])
    assert.equal(app.store.replyOfferList()[0]?.status, 'pending')

    await notify(tap('page', PAGE_FB, 'psid_77', payload))
    await app.app.replier.idle()
    assert.deepEqual(graph.named('sendImages')[0]?.args, [
      'facebook',
      PAGE_FB,
      'PAGE-TOKEN-1001',
      'psid_77',
      images.map((id) => `https://api.welambot.com/v1/media/${id}`),
    ])
    const sent = app.store.replyOfferList()[0]
    assert.equal(sent?.status, 'sent')
    assert.ok(sent?.sentAt)
    assert.ok(sent?.restSentAt)
    // Tapped again (a notification of its own): the pictures are sent once.
    await notify(tap('page', PAGE_FB, 'psid_77', payload))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1, 'tapped again: sent once')
    const event = (await activity()).find((entry) => entry.action === 'facebook.sequence' && entry.details.status === 'sent')
    assert.equal(event?.details.messages, 1)
    assert.equal(JSON.stringify(await activity()).includes('psid_'), false, 'no one’s id in the console’s log')
  })

  test('the same notification twice is one tap; a tap and the buyer’s written reply bring the pictures once between them', async () => {
    await facebookWithPictures(2)
    await notify(fbComment('c_twice'))
    await app.app.replier.idle()
    const payload = (graph.named('privateReply')[0]?.args[3] as { quickReplies: { payload: string }[] }).quickReplies[0]?.payload ?? ''
    await notify(tap('page', PAGE_FB, 'psid_77', payload, 'm_same'))
    await notify(tap('page', PAGE_FB, 'psid_77', payload, 'm_same'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1)
    await notify(written('page', PAGE_FB, 'psid_77', 'thanks'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1, 'the other blocks go once per offer')
  })

  test('a written reply instead of a tap brings the other blocks, as the first tap would; the form’s answers do not', async () => {
    const { pageId } = await facebookWithPictures(2)
    await notify(fbComment('c_written'))
    await app.app.replier.idle()
    assert.equal(app.store.replyOfferList()[0]?.status, 'pending')
    // Someone else writing to the page: nothing.
    await notify(written('page', PAGE_FB, 'psid_other', 'Hi'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 0)
    // The buyer writing while an order form of theirs is under way: those are its answers, the blocks are not pushed in.
    const order = {
      id: 'so_form',
      code: 'AB12CD',
      ownerId: (await app.store.findPage(pageId))?.ownerId ?? '',
      pageId,
      postId: POST,
      templateId: app.store.replyOfferList()[0]?.templateId ?? '',
      productId: null,
      buyerId: 'psid_77',
      buyerName: 'Sara',
      lang: 'ckb' as const,
      category: 'other' as const,
      product: 'Dress',
      price: '25,000 IQD',
      phone: null,
      city: null,
      address: null,
      model: null,
      size: null,
      age: null,
      color: null,
      flavor: null,
      weight: null,
      quantity: null,
      date: null,
      message: null,
      notes: null,
      status: 'incomplete' as const,
      pending: [],
      steps: ['phone' as const],
      step: 'phone' as const,
      lastMessageId: null,
      lastBuyerAt: app.clock.now(),
      placedAt: null,
      createdAt: app.clock.now(),
      updatedAt: app.clock.now(),
    }
    await app.store.addShopOrder(order)
    await notify(written('page', PAGE_FB, 'psid_77', '07701234567'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 0, 'the buyer is in the form')
    await app.store.deleteShopOrder(order.id)
    await notify(written('page', PAGE_FB, 'psid_77', 'ok, show me'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1)
    assert.equal(app.store.replyOfferList()[0]?.status, 'sent')
  })

  test('a written reply after the 7 days of the comment brings nothing', async () => {
    await facebookWithPictures(1)
    await notify(fbComment('c_late'))
    await app.app.replier.idle()
    app.clock.advance(7 * 24 * 60 * 60 * 1000 + 60_000)
    await notify(written('page', PAGE_FB, 'psid_77', 'hello again'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 0)
    assert.equal(app.store.replyOfferList()[0]?.status, 'pending')
  })

  test('Instagram: the same, from the account: text with the button, the pictures after the tap', async () => {
    const session = await signInWithFacebook()
    const me = as(session)
    await connectInstagram(session)
    const pageId = (await app.store.findPageByExternalId('instagram', IG_ACCOUNT))?.id ?? ''
    assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
    const image = (await me.upload(png(600, 600), 'image/png')).body.image.id
    const made = await me.post('/v1/my/templates', { name: 'IG', replies: ['Check your DMs'], dm: true, dmText: 'Price: 40,000 IQD', images: [image], imageButton: 'وێنەکان ببینە' })
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${IG_MEDIA}`, { active: true, templateId: made.body.template.id })).status, 200)
    graph.recipientId = 'igsid_5'
    await notify(igComment('18000000000000051'))
    await app.app.replier.idle()
    const message = graph.named('privateReply')[0]?.args[3] as { text: string; quickReplies: { title: string; payload: string }[] }
    assert.equal(message.text, 'Price: 40,000 IQD')
    assert.equal(message.quickReplies[0]?.title, 'وێنەکان ببینە')
    await notify(tap('instagram', IG_ACCOUNT, 'igsid_5', message.quickReplies[0]?.payload ?? ''))
    await app.app.replier.idle()
    assert.deepEqual(graph.named('sendImages')[0]?.args, ['instagram', IG_ACCOUNT, 'BUSINESS-TOKEN', 'igsid_5', [`https://api.welambot.com/v1/media/${image}`]])
  })

  test('buttons Meta refuses: the text goes alone (the one message was still unused), and nothing is offered', async () => {
    await facebookWithPictures(1)
    graph.fail('privateReply', new GraphError(400, 100, null, '(#100) Invalid parameter'))
    await notify(fbComment('c_nobutton'))
    await app.app.replier.idle()
    const calls = graph.named('privateReply')
    assert.equal(calls.length, 2)
    assert.ok((calls[0]?.args[3] as { quickReplies?: unknown }).quickReplies)
    assert.deepEqual(calls[1]?.args[3], { text: 'The price is 25,000 IQD.' })
    assert.equal(app.store.replyJobList()[0]?.messaged, true)
    assert.equal(app.store.replyOfferList().length, 0)
    const reply = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(reply?.details.offer, 'dropped')
    assert.equal(reply?.details.shape, 'plain')
  })

  test('pictures Meta refuses are kept as failed with the code; a lost token marks the page to connect again', async () => {
    const { pageId } = await facebookWithPictures(1)
    await notify(fbComment('c_refused'))
    await app.app.replier.idle()
    const payload = (graph.named('privateReply')[0]?.args[3] as { quickReplies: { payload: string }[] }).quickReplies[0]?.payload ?? ''
    graph.fail('sendImages', new GraphError(400, 100, 2018047, 'Upload attachment failure'))
    await notify(tap('page', PAGE_FB, 'psid_77', payload))
    await app.app.replier.idle()
    assert.equal(app.store.replyOfferList()[0]?.status, 'failed')
    assert.equal(app.store.replyOfferList()[0]?.error, 'graph_100')

    await notify(fbComment('c_lost'))
    await app.app.replier.idle()
    const second = (graph.named('privateReply')[1]?.args[3] as { quickReplies: { payload: string }[] }).quickReplies[0]?.payload ?? ''
    graph.fail('sendImages', new GraphError(400, 190, 460, 'Session has been invalidated'))
    await notify(tap('page', PAGE_FB, 'psid_77', second))
    await app.app.replier.idle()
    assert.equal((await app.store.findPageLink(pageId))?.problem, 'token_gone')
    assert.equal(app.store.replyOfferList().find((offer) => offer.commentId === 'c_lost')?.error, 'token_gone')
  })

  test('a page that does not send its messages to the app gets no button (its tap could not come back): the text goes alone', async () => {
    const { pageId } = await facebookWithPictures(2)
    const link = await app.store.findPageLink(pageId)
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), fields: ['feed'] })
    await notify(fbComment('c_notaps'))
    await app.app.replier.idle()
    assert.deepEqual(graph.named('privateReply')[0]?.args[3], { text: 'The price is 25,000 IQD.' })
    assert.equal(app.store.replyOfferList().length, 0)
    assert.equal((await activity()).find((entry) => entry.action === 'facebook.reply')?.details.offer, 'no_taps')
  })

  test('when Meta does not say who the message reached, the text has gone and there is no one to offer the pictures to', async () => {
    await facebookWithPictures(1)
    graph.recipientId = null
    await notify(fbComment('c_noone'))
    await app.app.replier.idle()
    assert.equal(app.store.replyJobList()[0]?.messaged, true)
    assert.equal(app.store.replyOfferList().length, 0)
  })

  test('a restart in the middle of sending pictures: they are sent when the API starts again', async () => {
    const { images, pageId } = await facebookWithPictures(1)
    const now = app.clock.now()
    await app.store.addReplyOffer({
      id: `io_${'b'.repeat(24)}`,
      pageId,
      platform: 'facebook',
      recipientId: 'psid_77',
      commentId: 'c_x',
      postId: POST,
      buyerName: '',
      lang: 'ckb',
      templateId: '',
      rest: null,
      images,
      status: 'sending',
      attempts: 0,
      error: null,
      progress: 0,
      restSentAt: null,
      createdAt: now,
      updatedAt: now,
      sentAt: null,
      expiresAt: null,
    })
    assert.equal(await app.app.replier.resume(), 1)
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1)
    assert.equal(app.store.replyOfferList()[0]?.status, 'sent')
  })

  test('a message sent before blocks (its button is `WB_IMG:`) still sends its pictures on a tap, to whoever taps it at that page', async () => {
    const { images, pageId } = await facebookWithPictures(2)
    const now = app.clock.now()
    const id = `io_${'d'.repeat(24)}`
    await app.store.addReplyOffer({
      id,
      pageId,
      platform: 'facebook',
      recipientId: 'psid_77',
      commentId: 'c_old',
      postId: '',
      buyerName: '',
      lang: 'ckb',
      templateId: '',
      rest: null,
      images,
      status: 'pending',
      attempts: 0,
      error: null,
      progress: 0,
      restSentAt: null,
      createdAt: now,
      updatedAt: now,
      sentAt: null,
      expiresAt: null,
    })
    await notify(tap('page', PAGE_FB, 'psid_77', `WB_IMG:${id}`))
    await app.app.replier.idle()
    assert.deepEqual(graph.named('sendImages')[0]?.args[4], images.map((image) => `https://api.welambot.com/v1/media/${image}`))
    assert.equal(app.store.replyOfferList()[0]?.status, 'sent')
    // A new button (`WB_MORE:`) cannot open an old offer, nor the old one a new offer.
    await notify(tap('page', PAGE_FB, 'psid_77', `WB_MORE:${id}`))
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length, 1)
  })

  test('pictures and recordings nothing uses are deleted after a day; those a template or a waiting offer needs stay', async () => {
    const session = await signInWithFacebook()
    const me = as(session)
    const user = await app.store.findUserByFacebookId('fbu_1')
    const [kept, offered, unused] = [(await me.upload(jpeg(300, 300), 'image/jpeg')).body.image.id, (await me.upload(jpeg(301, 300), 'image/jpeg')).body.image.id, (await me.upload(jpeg(302, 300), 'image/jpeg')).body.image.id]
    const heard = (await me.upload(wav(2), 'audio/wav')).body.voice.id as string
    const forgotten = (await me.upload(wav(2), 'audio/wav')).body.voice.id as string
    await me.post('/v1/my/templates', { name: 'Keep', replies: ['Hi'], dm: true, dmText: 'Price', images: [kept], imageButton: 'Photos' })
    await me.post('/v1/my/templates', { name: 'Voice', replies: ['Hi'], dm: true, blocks: ['voice'], voice: { media: heard, mediaAr: null } })
    const now = app.clock.now()
    await app.store.addReplyOffer({
      id: `io_${'c'.repeat(24)}`,
      pageId: 'pg_x',
      platform: 'facebook',
      recipientId: 'psid_1',
      commentId: 'c_y',
      postId: '',
      buyerName: '',
      lang: 'ckb',
      templateId: '',
      rest: { blocks: ['images'], text: '', voice: null, images: [offered], products: [], order: false },
      images: [],
      status: 'pending',
      attempts: 0,
      error: null,
      progress: 0,
      restSentAt: null,
      createdAt: now,
      updatedAt: now,
      sentAt: null,
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    })
    assert.equal((await app.app.sweep.run()).media, 0, 'not yet a day')
    app.clock.advance(MEDIA_UNUSED_MS + 60_000)
    assert.equal((await app.app.sweep.run()).media, 2)
    assert.ok(await app.store.findMedia(kept))
    assert.ok(await app.store.findMedia(offered))
    assert.ok(await app.store.findMedia(heard))
    assert.equal(await app.store.findMedia(unused), null)
    assert.equal(await app.store.findMedia(forgotten), null)
    assert.equal(await app.store.countMediaOf(user?.id ?? '', 'voice'), 1)
  })

  test('an account keeps at most 600 pictures and 60 recordings, counted apart; a deletion request takes them all', async () => {
    const session = await signInWithFacebook()
    const user = await app.store.findUserByFacebookId('fbu_1')
    const file = (type: 'image/jpeg' | 'audio/wav', extension: string) => ({
      id: `${randomBytes(16).toString('base64url')}.${extension}`,
      ownerId: user?.id ?? '',
      type,
      size: 10,
      width: 20,
      height: 20,
      seconds: type === 'audio/wav' ? 2 : 0,
      data: Buffer.alloc(10),
      createdAt: app.clock.now(),
    })
    for (let n = 0; n < 600; n++) await app.store.addMedia(file('image/jpeg', 'jpg'))
    assert.equal((await as(session).upload(jpeg(300, 300), 'image/jpeg')).body.error, 'too_many_images')
    assert.equal((await as(session).upload(wav(2), 'audio/wav')).status, 201, 'recordings are counted apart from pictures')
    for (let n = 0; n < 59; n++) await app.store.addMedia(file('audio/wav', 'wav'))
    assert.equal((await as(session).upload(wav(2), 'audio/wav')).body.error, 'too_many_recordings')
    assert.equal(await app.store.countMediaOf(user?.id ?? '', 'image'), 600)
    assert.equal(await app.store.countMediaOf(user?.id ?? '', 'voice'), 60)
    const body = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', issued_at: 1764320000, user_id: 'fbu_1' })).toString('base64url')
    const signed = `${createHmac('sha256', SECRET).update(body).digest('base64url')}.${body}`
    const answer = await fetch(`${app.base}/v1/facebook/data-deletion`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request: signed }).toString() })
    assert.equal(answer.status, 200)
    assert.equal(await app.store.countMediaOf(user?.id ?? '', 'image'), 0)
    assert.equal(await app.store.countMediaOf(user?.id ?? '', 'voice'), 0)
  })
})

describe('Meta’s notifications for the app and its accounts', () => {
  test('the app asks for the pages’ comments, messages and cards’ taps, and Instagram’s; fewer fields if Meta refuses, the comments alone at the last', async () => {
    const first = await app.app.facebook.subscribeApp()
    assert.deepEqual(
      graph.named('subscribeApp').map((entry) => entry.args.slice(2)),
      [
        ['page', ['feed', 'messages', 'messaging_postbacks']],
        ['instagram', ['comments', 'messages', 'messaging_postbacks']],
      ],
    )
    assert.deepEqual([first.ok, first.pageMessages, first.instagram, first.error], [true, true, true, null])
    graph.calls = []
    // The card’s taps refused: the messages and comments still come.
    graph.fail('subscribeApp', new GraphError(400, 200, null, 'messaging_postbacks needs pages_messaging'))
    const second = await app.app.facebook.subscribeApp()
    assert.deepEqual(
      graph.named('subscribeApp').map((entry) => entry.args.slice(2)),
      [
        ['page', ['feed', 'messages', 'messaging_postbacks']],
        ['page', ['feed', 'messages']],
        ['instagram', ['comments', 'messages', 'messaging_postbacks']],
      ],
    )
    assert.deepEqual([second.ok, second.pageMessages, second.instagram], [true, true, true])
    graph.calls = []
    // The messages refused too: the comments alone.
    const refusal = new GraphError(400, 200, null, 'messages needs pages_messaging')
    graph.fail('subscribeApp', refusal, refusal)
    const third = await app.app.facebook.subscribeApp()
    assert.deepEqual(
      graph.named('subscribeApp').map((entry) => entry.args.slice(2)),
      [
        ['page', ['feed', 'messages', 'messaging_postbacks']],
        ['page', ['feed', 'messages']],
        ['page', ['feed']],
        ['instagram', ['comments', 'messages', 'messaging_postbacks']],
      ],
    )
    assert.deepEqual([third.ok, third.pageMessages, third.instagram], [true, false, true])
    assert.match(third.error ?? '', /page feed\+messages\+messaging_postbacks: graph_200/)
  })

  test('pages connected before cards’ buttons are asked for their taps too, once: a page with comments only, and one that already had messages', async () => {
    await signInWithFacebook()
    const page = await app.store.findPageByExternalId('facebook', PAGE_FB)
    const link = await app.store.findPageLink(page?.id ?? '')
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), fields: ['feed'] })
    graph.calls = []
    assert.equal(await app.app.facebook.resubscribePages(), 1)
    assert.deepEqual(graph.named('subscribePage')[0]?.args, [PAGE_FB, 'PAGE-TOKEN-1001', ['feed', 'messages', 'messaging_postbacks']])
    assert.deepEqual((await app.store.findPageLink(page?.id ?? ''))?.fields, ['feed', 'messages', 'messaging_postbacks'])
    assert.equal(await app.app.facebook.resubscribePages(), 0, 'already done')

    // A page that had its messages (the pictures’ button) but not the cards’ taps.
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), fields: ['feed', 'messages'] })
    graph.calls = []
    assert.equal(await app.app.facebook.resubscribePages(), 1)
    assert.deepEqual((await app.store.findPageLink(page?.id ?? ''))?.fields, ['feed', 'messages', 'messaging_postbacks'])
  })

  test('an Instagram account connected before cards’ buttons is asked for their taps too', async () => {
    const session = await signInWithFacebook()
    await connectInstagram(session)
    const account = await app.store.findPageByExternalId('instagram', IG_ACCOUNT)
    const link = await app.store.findPageLink(account?.id ?? '')
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), fields: ['comments', 'messages'] })
    graph.calls = []
    assert.ok((await app.app.facebook.resubscribePages()) >= 1)
    assert.deepEqual(graph.named('subscribeInstagram')[0]?.args, [IG_ACCOUNT, 'BUSINESS-TOKEN', ['comments', 'messages', 'messaging_postbacks']])
    assert.deepEqual((await app.store.findPageLink(account?.id ?? ''))?.fields, ['comments', 'messages', 'messaging_postbacks'])
  })

  test('a page that refuses the messages still sends its comments', async () => {
    const refusal = new GraphError(400, 200, null, 'needs pages_messaging')
    graph.fail('subscribePage', refusal, refusal)
    await signInWithFacebook()
    const page = await app.store.findPageByExternalId('facebook', PAGE_FB)
    const link = await app.store.findPageLink(page?.id ?? '')
    assert.deepEqual(link?.fields, ['feed'])
    assert.equal(link?.subscribed, true)
    assert.equal(link?.problem, null)
  })

  test('the admin console shows the Instagram accounts and whether Instagram is set up', async () => {
    const session = await signInWithFacebook()
    await connectInstagram(session)
    await addUser(app.store, { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026', role: 'super_admin', name: 'Admin' })
    const login = await call(app.base, 'POST', '/v1/auth/login', { body: { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' } })
    const status = await as(cookiePart(login.cookies, 'wb_session')).get('/v1/admin/facebook')
    assert.deepEqual(status.body.instagram, { ready: true, configId: IG_CONFIG, accounts: { connected: 1, total: 1, problems: {}, messages: 1 } })
    assert.equal(JSON.stringify(status.body).includes('BUSINESS-TOKEN'), false)
  })

  test('ordinary messages, reads and echoes reach the webhook too: answered, and nothing is done with them', async () => {
    await facebookWithPictures(1)
    await notify({ object: 'page', entry: [{ id: PAGE_FB, messaging: [{ sender: { id: 'psid_1' }, recipient: { id: PAGE_FB }, message: { mid: 'm', text: 'secret words' } }, { sender: { id: 'psid_1' }, recipient: { id: PAGE_FB }, read: { watermark: 1 } }] }] })
    await notify({ object: 'instagram', entry: [{ id: IG_ACCOUNT, messaging: [{ sender: { id: IG_ACCOUNT }, recipient: { id: 'igsid_1' }, message: { mid: 'm', text: 'x', is_echo: true } }] }] })
    await app.app.replier.idle()
    assert.equal(graph.named('sendImages').length + graph.named('reply').length + graph.named('privateReply').length, 0)
    const events = await activity()
    assert.equal(JSON.stringify(events).includes('secret words'), false, 'a message’s words are never kept')
  })
})
