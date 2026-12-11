import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { dialogUrl, openToken, parseSignedRequest, safeNext, sealToken, validSignature, verifyToken } from '../src/fbkit.ts'
import { freeMarkKey, pageMark, personMark } from '../src/free.ts'
import { GraphError, type GraphPage } from '../src/graph.ts'
import { commentsIn, pickReply } from '../src/replies.ts'
import { FakeGraph, PAGE_FB, POST } from './fake-graph.ts'
import { addUser, call, FACEBOOK_OFF, type Running, signIn, SITE, startApp } from './helpers.ts'

/*
 * Facebook sign-in, the pages it connects, the webhook and the replies, with a fake Facebook that records
 * every call.
 */

const SECRET = 'test-app-secret'
const KEY = randomBytes(32)
const FACEBOOK_ON = { appSecret: SECRET, tokenKey: KEY, configId: '998877665544' }
let app: Running
let graph: FakeGraph

beforeEach(async () => {
  graph = new FakeGraph()
  app = await startApp({ facebook: FACEBOOK_ON, graph, random: () => 0 })
})

afterEach(async () => {
  await app.close()
})

/** A request that does not follow redirects. */
async function visit(path: string, cookie?: string) {
  const response = await fetch(app.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
  return { status: response.status, location: response.headers.get('location') ?? '', cookies: response.headers.getSetCookie(), text: await response.text() }
}

const cookiePart = (cookies: string[], name: string) => cookies.find((line) => line.startsWith(`${name}=`))?.split(';')[0] ?? ''

/** The whole sign-in: start, Facebook's answer, back to the site. Returns the session cookie. */
async function signInWithFacebook(next = '/home') {
  const start = await visit(`/v1/auth/facebook/start?next=${encodeURIComponent(next)}`)
  assert.equal(start.status, 302)
  const state = new URL(start.location).searchParams.get('state') ?? ''
  const back = await visit(`/v1/auth/facebook/callback?code=CODE-1&state=${state}`, cookiePart(start.cookies, 'wb_fb_state'))
  return { back, session: cookiePart(back.cookies, 'wb_session') }
}

const as = (cookie: string) => ({
  get: (path: string) => call(app.base, 'GET', path, { cookie }),
  post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
  put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  del: (path: string) => call(app.base, 'DELETE', path, { cookie }),
})

function signed(body: unknown) {
  const raw = JSON.stringify(body)
  return { raw, signature: `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` }
}

async function notify(body: unknown, signature?: string) {
  const { raw, signature: right } = signed(body)
  const response = await fetch(`${app.base}/v1/facebook/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature ?? right },
    body: raw,
  })
  return { status: response.status, body: await response.json() }
}

const comment = (id: string, options: { post?: string; parent?: string; from?: string | null; page?: string } = {}) => ({
  object: 'page',
  entry: [
    {
      id: options.page ?? PAGE_FB,
      time: 1764320000,
      changes: [
        {
          field: 'feed',
          value: {
            item: 'comment',
            verb: 'add',
            comment_id: id,
            post_id: options.post ?? POST,
            parent_id: options.parent ?? options.post ?? POST,
            // null: the notification does not say who wrote it (Facebook may leave it out).
            ...(options.from === null ? {} : { from: { id: options.from ?? 'psid_77', name: 'Sara' } }),
            message: 'How much is it?',
            created_time: 1764320000,
          },
        },
      ],
    },
  ],
})

/** The console's activity log, once the events written in the background are in. */
async function activity() {
  await new Promise((resolve) => setTimeout(resolve, 20))
  return app.store.listEvents({ kind: 'activity', limit: 50 })
}

/** Signs in, makes a template and switches the first post on with it. */
async function readyToReply(template: Record<string, unknown> = {}) {
  const { session } = await signInWithFacebook()
  const me = as(session)
  const pageId = (await app.store.findPageByExternalId('facebook', PAGE_FB))?.id ?? ''
  // A new page has no plan: its owner starts the free plan.
  const free = await me.post(`/v1/my/pages/${pageId}/free`)
  assert.equal(free.status, 200, JSON.stringify(free.body))
  const made = await me.post('/v1/my/templates', { name: 'Welcome', replies: ['Thank you! Check your messages.', 'Hello, we sent you the price.'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...template })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const on = await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true, autoLike: true, templateId: made.body.template.id })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  return { session, me, pageId, templateId: made.body.template.id as string }
}

describe('the small pieces', () => {
  test('page tokens are sealed: only the same key opens them, and a changed one does not open', () => {
    const sealed = sealToken(KEY, 'PAGE-TOKEN')
    assert.ok(sealed.startsWith('v1.') && !sealed.includes('PAGE-TOKEN'))
    assert.equal(openToken(KEY, sealed), 'PAGE-TOKEN')
    assert.equal(openToken(randomBytes(32), sealed), null)
    assert.equal(openToken(KEY, `${sealed.slice(0, -2)}AA`), null)
    assert.notEqual(sealToken(KEY, 'PAGE-TOKEN'), sealed, 'a new random start each time')
  })

  test('notifications and signed requests are checked against the app secret', () => {
    const body = Buffer.from('{"object":"page"}')
    const right = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
    assert.equal(validSignature(SECRET, body, right), true)
    assert.equal(validSignature('other', body, right), false)
    assert.equal(validSignature(SECRET, body, undefined), false)
    const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: 'fbu_1' })).toString('base64url')
    const signature = createHmac('sha256', SECRET).update(payload).digest('base64url')
    assert.deepEqual(parseSignedRequest(SECRET, `${signature}.${payload}`)?.user_id, 'fbu_1')
    assert.equal(parseSignedRequest('other', `${signature}.${payload}`), null)
  })

  test('sign-in returns only to the site’s own paths', () => {
    assert.equal(safeNext('/plans?package=pro3'), '/plans?package=pro3')
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', 'home', '', null, '/a b']) assert.equal(safeNext(bad), '/home', String(bad))
  })

  test('the dialog uses the Login for Business configuration, or the scopes without one', () => {
    const withConfig = new URL(dialogUrl({ ...FACEBOOK_OFF, ...FACEBOOK_ON }, 'STATE'))
    assert.equal(withConfig.origin + withConfig.pathname, 'https://www.facebook.com/v27.0/dialog/oauth')
    assert.equal(withConfig.searchParams.get('config_id'), '998877665544')
    assert.equal(withConfig.searchParams.get('response_type'), 'code')
    assert.equal(withConfig.searchParams.get('override_default_response_type'), 'true')
    assert.equal(withConfig.searchParams.get('redirect_uri'), 'https://api.welambot.com/v1/auth/facebook/callback')
    assert.equal(withConfig.searchParams.get('scope'), null)
    const withScopes = new URL(dialogUrl({ ...FACEBOOK_OFF, ...FACEBOOK_ON, configId: '' }, 'STATE'))
    assert.match(withScopes.searchParams.get('scope') ?? '', /pages_manage_engagement/)
  })

  test('only new comments on a page’s posts are read from a notification', () => {
    const found = commentsIn({
      object: 'page',
      entry: [{ id: PAGE_FB, changes: [comment('c1').entry[0]?.changes[0], { field: 'feed', value: { item: 'reaction', verb: 'add' } }, { field: 'feed', value: { item: 'comment', verb: 'edited', comment_id: 'c2', post_id: POST } }] }],
    })
    // Not the commenter's name (Facebook mentions by id), and the words only to read for questions (then dropped).
    assert.deepEqual(found, [{ platform: 'facebook', pageExternalId: PAGE_FB, commentId: 'c1', postId: POST, parentId: POST, fromId: 'psid_77', fromName: null, text: 'How much is it?' }])
    assert.deepEqual(commentsIn({ object: 'instagram', entry: [] }), [])
    assert.equal(pickReply(['a', 'b', 'c'], () => 0.99), 'c')
  })
})

describe('signing in with Facebook', () => {
  test('signed out, the first-screen request answers “nobody” rather than refusing', async () => {
    const answer = await call(app.base, 'GET', '/v1/my/state')
    assert.equal(answer.status, 200)
    assert.equal(answer.body.user, null)
    assert.equal(answer.body.facebook.ready, true)
  })

  test('until the secrets are set, sign-in goes back to the site and says so', async () => {
    await app.close()
    app = await startApp({ graph: null })
    const start = await visit('/v1/auth/facebook/start')
    assert.equal(start.status, 302)
    assert.equal(start.location, `${SITE}/login?error=facebook_unavailable`)
    const status = await call(app.base, 'GET', '/v1/facebook/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1')
    assert.equal(status.status, 503)
  })

  test('start: off to Facebook’s dialog with a random state, kept in a short cookie for the callback only', async () => {
    const start = await visit('/v1/auth/facebook/start?next=%2Fplans%3Fpackage%3Dpro3')
    assert.equal(start.status, 302)
    const dialog = new URL(start.location)
    assert.equal(dialog.hostname, 'www.facebook.com')
    assert.equal(dialog.searchParams.get('client_id'), FACEBOOK_OFF.appId)
    const state = dialog.searchParams.get('state') ?? ''
    assert.ok(state.length >= 32)
    const cookie = start.cookies.find((line) => line.startsWith('wb_fb_state=')) ?? ''
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Lax/)
    assert.match(cookie, /Path=\/v1\/auth\/facebook/)
    assert.ok(cookie.includes(state))
  })

  test('the callback: the account, the page (no plan yet) and its sealed token, subscribed, signed in, back where asked', async () => {
    const { back, session } = await signInWithFacebook('/plans?package=pro3')
    assert.equal(back.status, 302)
    assert.equal(back.location, `${SITE}/plans?package=pro3`)
    assert.ok(session.startsWith('wb_session='))
    assert.deepEqual(graph.named('exchangeCode')[0]?.args, ['CODE-1', 'https://api.welambot.com/v1/auth/facebook/callback'])
    assert.deepEqual(graph.named('pages')[0]?.args, ['LONG-USER-TOKEN'])
    assert.deepEqual(graph.named('subscribePage')[0]?.args, [PAGE_FB, 'PAGE-TOKEN-1001', ['feed', 'messages', 'messaging_postbacks']], 'its comments, and the taps on its messages’ buttons')
    assert.deepEqual(graph.named('businesses')[0]?.args, ['LONG-USER-TOKEN'], 'the business portfolios are read at sign-in')

    const user = await app.store.findUserByFacebookId('fbu_1')
    assert.equal(user?.name, 'Shilan Ahmad')
    assert.equal(user?.role, 'user')
    const page = await app.store.findPageByExternalId('facebook', PAGE_FB)
    assert.equal(page?.ownerId, user?.id)
    assert.equal(page?.plan, null, 'nothing is given at sign-in: the customer starts the free plan')
    assert.equal(page?.freeTrialAt, null)
    const link = await app.store.findPageLink(page?.id ?? '')
    assert.equal(link?.subscribed, true)
    assert.deepEqual(link?.fields, ['feed', 'messages', 'messaging_postbacks'])
    assert.equal(link?.problem, null)
    assert.ok(link?.token && !link.token.includes('PAGE-TOKEN'), 'the token is stored sealed')
    assert.equal(openToken(KEY, link?.token ?? ''), 'PAGE-TOKEN-1001')

    const state = await as(session).get('/v1/my/state')
    assert.equal(state.status, 200)
    assert.equal(state.body.user.name, 'Shilan Ahmad')
    // The Facebook profile picture: its address here, which sends the browser on to Facebook's copy.
    assert.equal(state.body.user.picture, '/v1/my/picture')
    const picture = await as(session).get('/v1/my/picture')
    assert.equal(picture.status, 302)
    assert.match(picture.headers.get('location') ?? '', /^https:\/\/scontent\.example\/[\w-]+\.jpg$/)
    await as(session).get('/v1/my/picture')
    assert.equal(graph.calls.filter((entry) => entry.name === 'picture').length, 1, 'looked up once, then kept')
    assert.equal(state.body.facebook.ready, true)
    assert.equal(state.body.pages.length, 1)
    assert.equal(state.body.pages[0].handle, 'shilanshop')
    assert.equal(state.body.pages[0].connected, true)
    assert.equal(state.body.pages[0].plan, null)
    assert.equal(state.body.pages[0].freeUsed, false)
    assert.match(state.body.pages[0].picture, /graph\.facebook\.com\/v27\.0\/1001\/picture/)
    assert.equal(JSON.stringify(state.body).includes('PAGE-TOKEN'), false, 'no token ever reaches the site')
  })

  test('signing in again: the same account and page, no second free plan, the token brought up to date', async () => {
    const { session } = await signInWithFacebook()
    const started = await as(session).post(`/v1/my/pages/${(await app.store.findPageByExternalId('facebook', PAGE_FB))?.id}/free`)
    assert.equal(started.status, 200)
    const page = await app.store.findPageByExternalId('facebook', PAGE_FB)
    app.clock.advance(40 * 24 * 60 * 60 * 1000)
    graph.pageList = [{ ...(graph.pageList[0] as GraphPage), name: 'Shilan Shop Erbil', accessToken: 'PAGE-TOKEN-NEW' }]
    await signInWithFacebook()
    const pages = await app.store.listPages({ limit: 10, now: app.clock.now() })
    assert.equal(pages.length, 1)
    assert.equal(pages[0]?.name, 'Shilan Shop Erbil')
    assert.equal(pages[0]?.plan?.endsAt.getTime(), page?.plan?.endsAt.getTime(), 'the free plan is not given again')
    assert.ok(pages[0]?.freeTrialAt)
    assert.equal(openToken(KEY, (await app.store.findPageLink(page?.id ?? ''))?.token ?? ''), 'PAGE-TOKEN-NEW')
  })

  test('a wrong or missing state, a cancelled dialog, a closed app and a suspended account each go back with their reason', async () => {
    const start = await visit('/v1/auth/facebook/start')
    const state = new URL(start.location).searchParams.get('state') ?? ''
    const stateCookie = cookiePart(start.cookies, 'wb_fb_state')
    assert.equal((await visit(`/v1/auth/facebook/callback?code=X&state=${state}`)).location, `${SITE}/login?error=facebook_state`)
    assert.equal((await visit(`/v1/auth/facebook/callback?code=X&state=other${state}`, stateCookie)).location, `${SITE}/login?error=facebook_state`)
    assert.equal((await visit(`/v1/auth/facebook/callback?error=access_denied&state=${state}`, stateCookie)).location, `${SITE}/login?error=facebook_cancelled`)
    assert.equal(graph.named('exchangeCode').length, 0)

    await app.store.saveAppSettings({ open: false, message: 'Back soon', paused: [], instagram: false, weeklyOffers: true, updatedAt: app.clock.now(), updatedBy: null })
    await new Promise((resolve) => setTimeout(resolve, 5100))
    const closed = await signInWithFacebook()
    assert.equal(closed.back.location, `${SITE}/login?error=app_closed`)
    assert.equal(closed.session, '')
  })

  test('a page another Welambot account connected first stays theirs', async () => {
    const other = await addUser(app.store, { email: 'other@example.com', name: 'Other' })
    await app.store.createPage({ id: 'pg_other', ownerId: other.id, platform: 'facebook', externalId: PAGE_FB, name: 'Shilan Shop', url: null, status: 'active', plan: null, freeTrialAt: null, createdAt: app.clock.now(), updatedAt: app.clock.now() })
    const { session } = await signInWithFacebook()
    const state = await as(session).get('/v1/my/state')
    assert.equal(state.body.pages.length, 0)
    assert.equal((await app.store.findPage('pg_other'))?.ownerId, other.id)
  })

  test('the free plan: started with a button, once per page, for the days an admin set; not while a plan runs or while it is off', async () => {
    const { session } = await signInWithFacebook()
    const me = as(session)
    const pageId = (await me.get('/v1/my/state')).body.pages[0].id
    await app.store.updatePackage('free', { enabled: false }, 'admin', app.clock.now())
    assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).body.error, 'free_off', 'an admin turned it off')
    await app.store.updatePackage('free', { enabled: true, days: 14 }, 'admin', app.clock.now())
    const started = await me.post(`/v1/my/pages/${pageId}/free`)
    assert.equal(started.status, 200, JSON.stringify(started.body))
    assert.equal(started.body.page.plan.packageId, 'free')
    assert.equal(started.body.page.freeUsed, true)
    assert.equal(Date.parse(started.body.page.plan.endsAt) - Date.parse(started.body.page.plan.startsAt), 14 * 86_400_000, 'the days an admin set')
    assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).body.error, 'has_plan')
    // Its days are over: still not a second time.
    const page = await app.store.findPage(pageId)
    await app.store.updatePage(pageId, { plan: { ...(page?.plan as NonNullable<typeof page>['plan'] & object), endsAt: new Date(app.clock.now().getTime() - 1000) } }, app.clock.now())
    assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).body.error, 'free_used', 'once per page')
    assert.equal((await me.post('/v1/my/pages/pg_nope/free')).status, 404)
    const events = (await app.store.listEvents({ limit: 20, kind: 'activity' })).filter((entry) => entry.action === 'plan.free_started')
    assert.equal(events.length, 1)
  })

  test('the free plan: one tap starts it on every page that can have it, once per Facebook account; a running plan is kept', async () => {
    graph.pageList = [
      ...graph.pageList,
      { id: '1002', name: 'Second Shop', username: null, link: null, accessToken: 'PAGE-TOKEN-1002', tasks: ['MODERATE'] },
      { id: '1003', name: 'Paid Shop', username: null, link: null, accessToken: 'PAGE-TOKEN-1003', tasks: ['MODERATE'] },
    ]
    const { session } = await signInWithFacebook()
    const me = as(session)
    const before = (await me.get('/v1/my/state')).body
    assert.equal(before.user.freeUsed, false, 'a new account is offered the free plan')
    assert.deepEqual(before.pages.map((page: { freeUsed: boolean }) => page.freeUsed), [false, false, false])
    // One page already has a paid plan running: it keeps it.
    const paid = (await app.store.findPageByExternalId('facebook', '1003'))?.id ?? ''
    const now = app.clock.now()
    await app.store.updatePage(paid, { plan: { packageId: 'pro', postLimit: 1000, startsAt: now, endsAt: new Date(now.getTime() + 20 * 86_400_000), orderId: null, source: 'admin', closedAt: null } }, now)
    await app.store.updatePackage('free', { days: 14 }, 'admin', now)

    const started = await me.post('/v1/my/free')
    assert.equal(started.status, 200, JSON.stringify(started.body))
    assert.equal(started.body.freeUsed, true)
    const byId = new Map((started.body.pages as Array<{ id: string; plan: { packageId: string; startsAt: string; endsAt: string } | null; freeUsed: boolean }>).map((page) => [page.id, page]))
    const first = (await app.store.findPageByExternalId('facebook', PAGE_FB))?.id ?? ''
    const second = (await app.store.findPageByExternalId('facebook', '1002'))?.id ?? ''
    for (const id of [first, second]) {
      assert.equal(byId.get(id)?.plan?.packageId, 'free', 'every page without a plan gets it')
      assert.equal(byId.get(id)?.freeUsed, true)
      assert.equal(Date.parse(byId.get(id)?.plan?.endsAt ?? '') - Date.parse(byId.get(id)?.plan?.startsAt ?? ''), 14 * 86_400_000, 'the days an admin set')
    }
    assert.equal(byId.get(paid)?.plan?.packageId, 'pro', 'a running paid plan is not replaced')
    assert.equal(byId.get(paid)?.freeUsed, false)
    // The account and the pages that had it are marked: one-way hashes, not their ids.
    const key = freeMarkKey(KEY)
    const user = await app.store.findUserByFacebookId('fbu_1')
    const marks = await app.store.findFreeMarks([personMark(key, { id: user?.id ?? '', facebookId: 'fbu_1' }), ...[first, second, paid].map((id) => pageMark(key, { id, platform: 'facebook', externalId: id === first ? PAGE_FB : id === second ? '1002' : '1003' }))])
    assert.equal(marks.length, 3, 'the account and its two pages, not the paid one')
    assert.ok(marks.every((mark) => /^[0-9a-f]{64}$/.test(mark.id) && !mark.id.includes('fbu_1')))
    // Once: a second tap, or one from the old app on a page, is refused.
    assert.equal((await me.post('/v1/my/free')).body.error, 'free_used')
    await app.store.updatePage(second, { plan: null }, now)
    assert.equal((await me.post(`/v1/my/pages/${second}/free`)).body.error, 'free_used', 'once per account, not once per page')
    assert.equal((await me.get('/v1/my/state')).body.user.freeUsed, true)
    const events = (await activity()).filter((entry) => entry.action === 'plan.free_started')
    assert.equal(events.length, 1)
    assert.deepEqual((events[0]?.details as { pages: string[] }).pages.sort(), [first, second].sort())
  })

  test('the free plan: an account with nothing to start it on is told so; an admin turning it off stops it', async () => {
    const { session } = await signInWithFacebook()
    const me = as(session)
    await app.store.updatePackage('free', { enabled: false }, 'admin', app.clock.now())
    assert.equal((await me.post('/v1/my/free')).body.error, 'free_off')
    await app.store.updatePackage('free', { enabled: true }, 'admin', app.clock.now())
    const pageId = (await me.get('/v1/my/state')).body.pages[0].id
    await app.store.updatePage(pageId, { status: 'blocked' }, app.clock.now())
    assert.equal((await me.post('/v1/my/free')).body.error, 'has_plan', 'no page can have it now')
    assert.equal((await me.get('/v1/my/state')).body.user.freeUsed, false, 'still offered once a page can')
  })

  test('Facebook failing during sign-in goes back with “facebook_failed”, signed out', async () => {
    graph.failures.set('exchangeCode', [new GraphError(400, 100, null, 'code was used')])
    const { back, session } = await signInWithFacebook()
    assert.equal(back.location, `${SITE}/login?error=facebook_failed`)
    assert.equal(session, '')
  })
})

describe('posts and templates', () => {
  test('posts and reels come from Facebook, with how each answers', async () => {
    const { me, pageId } = await readyToReply()
    const list = await me.get(`/v1/my/pages/${pageId}/posts`)
    assert.equal(list.status, 200)
    const [post, reel] = list.body.posts
    assert.equal(post.id, POST)
    assert.equal(post.type, 'post')
    assert.equal(post.active, true)
    assert.equal(post.autoLike, true)
    assert.equal(post.image, 'https://scontent.example/p.jpg')
    assert.equal(reel.type, 'reel')
    assert.equal(reel.active, false)
    // Read once a minute at most.
    await me.get(`/v1/my/pages/${pageId}/posts`)
    assert.equal(graph.named('posts').length, 1)
  })

  test('a reel’s video: Facebook’s address for it, asked once in a while; a post without one, or another page’s, is not found', async () => {
    const { me, pageId } = await readyToReply()
    const reel = await me.get(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5002/video`)
    assert.equal(reel.status, 200, JSON.stringify(reel.body))
    assert.equal(reel.body.url, 'https://video.xx.fbcdn.net/v/5002.mp4')
    const asked = graph.named('video')
    assert.equal(asked.length, 1)
    assert.equal(asked[0]?.args[0], `${PAGE_FB}_5002`)
    assert.equal(asked[0]?.args[2], 'facebook')
    // Remembered for a while: Facebook is asked once.
    assert.equal((await me.get(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5002/video`)).body.url, 'https://video.xx.fbcdn.net/v/5002.mp4')
    assert.equal(graph.named('video').length, 1)
    assert.equal((await me.get(`/v1/my/pages/${pageId}/posts/${POST}/video`)).body.error, 'no_video', 'a post without a video')
    assert.equal((await me.get(`/v1/my/pages/${pageId}/posts/999_1/video`)).status, 404, 'a post of another page')
    assert.equal((await me.get(`/v1/my/pages/pg_nope/posts/${PAGE_FB}_5002/video`)).status, 404, 'another page')
    graph.fail('video', new GraphError(500, 2, null, 'down'))
    assert.equal((await me.get(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5003/video`)).body.error, 'facebook_error')
  })

  test('switching a post on needs a template, a running plan and a free place; someone else’s page or post is not found', async () => {
    const { session } = await signInWithFacebook()
    const me = as(session)
    const pageId = (await me.get('/v1/my/state')).body.pages[0].id
    const template = (await me.post('/v1/my/templates', { name: 'T', replies: ['Hi'] })).body.template
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true, templateId: template.id })).body.error, 'no_plan', 'no plan until one is started')
    assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true })).body.error, 'needs_template')
    // The free plan has the free package's places.
    const free = await app.store.findPackage('free')
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true, templateId: template.id })).status, 200)
    // Fill the free plan's places, then one more is refused.
    for (let n = 1; n < (free?.postLimit ?? 1); n++) assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_60${n}`, { active: true, templateId: template.id })).status, 200)
    const over = await me.put(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5002`, { active: true, templateId: template.id })
    assert.equal(over.body.error, 'limit')
    assert.equal(over.body.limit, free?.postLimit)
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/999_1`, { active: true })).status, 404, 'a post of another page')
    assert.equal((await me.put(`/v1/my/pages/pg_nope/posts/${POST}`, { active: true })).status, 404)
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    assert.equal((await me.put(`/v1/my/pages/${pageId}/posts/${PAGE_FB}_5003`, { active: true, templateId: template.id })).body.error, 'no_plan')
  })

  test('templates: checked, kept per account; deleting one switches off the posts that used it', async () => {
    const { me, pageId, templateId } = await readyToReply()
    assert.equal((await me.post('/v1/my/templates', { name: '', replies: ['x'] })).body.field, 'name')
    assert.equal((await me.post('/v1/my/templates', { name: 'x', replies: [] })).body.field, 'replies')
    assert.equal((await me.post('/v1/my/templates', { name: 'x', replies: ['a'], dm: true, dmText: '' })).body.field, 'dmText')
    const changed = await me.put(`/v1/my/templates/${templateId}`, { name: 'Welcome 2', replies: ['One', ' ', 'Two'] })
    assert.deepEqual(changed.body.template.replies, ['One', 'Two'])
    const removed = await me.del(`/v1/my/templates/${templateId}`)
    assert.equal(removed.body.released, 1)
    const post = (await me.get(`/v1/my/pages/${pageId}/posts`)).body.posts[0]
    assert.equal(post.active, false)
    assert.equal(post.templateId, null)
  })

  test('a paid plan moves to another of the customer’s pages; the free plan does not', async () => {
    graph.pageList = [...graph.pageList, { id: '1002', name: 'Second Shop', username: null, link: null, accessToken: 'PAGE-TOKEN-1002', tasks: ['MODERATE'] }]
    const { me, pageId } = await readyToReply()
    const second = (await app.store.findPageByExternalId('facebook', '1002'))?.id ?? ''
    assert.equal((await me.post(`/v1/my/pages/${pageId}/transfer`, { toPageId: second })).body.error, 'free_not_transferable')
    const pkg = await app.store.findPackage('pro')
    const now = app.clock.now()
    await app.store.updatePage(pageId, { plan: { packageId: 'pro', postLimit: pkg?.postLimit ?? 30, startsAt: now, endsAt: new Date(now.getTime() + 20 * 86_400_000), orderId: null, source: 'admin', closedAt: null } }, now)
    await app.store.updatePage(second, { plan: null }, now)
    const moved = await me.post(`/v1/my/pages/${pageId}/transfer`, { toPageId: second })
    assert.equal(moved.status, 200, JSON.stringify(moved.body))
    assert.equal((await app.store.findPage(second))?.plan?.packageId, 'pro')
    assert.equal((await app.store.findPage(pageId))?.plan, null)
    assert.equal(await app.store.countActivePosts(pageId), 0, 'the page it left stops answering')
    assert.equal((await me.post(`/v1/my/pages/${pageId}/transfer`, { toPageId: 'pg_nope' })).status, 404)
  })

  test('“all off” switches every post of the page off and says which, so it can be undone', async () => {
    const { me, pageId } = await readyToReply()
    const off = await me.post(`/v1/my/pages/${pageId}/posts/off`)
    assert.deepEqual(off.body.ids, [POST])
    assert.equal(await app.store.countActivePosts(pageId), 0)
  })
})

describe('plans that end', () => {
  test('when a plan ends its posts switch off (each keeps its template) and the owner is told, once', async () => {
    const { me, pageId, templateId } = await readyToReply()
    assert.equal(await app.store.countActivePosts(pageId), 1)
    assert.deepEqual(await app.app.sweep.run(), { closed: 0, reminded: 0, posts: 0, media: 0 }, 'nothing while the plan runs')
    // The plan ends in an hour.
    const page = await app.store.findPage(pageId)
    await app.store.updatePage(pageId, { plan: { ...(page?.plan as NonNullable<typeof page>['plan'] & object), endsAt: new Date(app.clock.now().getTime() + 60 * 60 * 1000) } }, app.clock.now())
    app.clock.advance(2 * 60 * 60 * 1000)
    assert.deepEqual(await app.app.sweep.run(), { closed: 1, reminded: 0, posts: 1, media: 0 })
    assert.equal(await app.store.countActivePosts(pageId), 0)
    const post = (await me.get(`/v1/my/pages/${pageId}/posts`)).body.posts[0]
    assert.equal(post.active, false)
    assert.equal(post.templateId, templateId, 'the template stays with the post')
    const notices = (await me.get('/v1/my/state')).body.notices.filter((notice: { kind: string }) => notice.kind === 'plan_ended')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].pageId, pageId)
    assert.deepEqual(notices[0].data, { packageId: 'free', posts: 1, pageName: 'Shilan Shop' })
    assert.ok((await app.store.findPage(pageId))?.plan?.closedAt, 'the plan is marked finished')
    assert.deepEqual(await app.app.sweep.run(), { closed: 0, reminded: 0, posts: 0, media: 0 }, 'once')
  })

  test('a plan that ended long ago with no post on is finished quietly (no notice)', async () => {
    const { me, pageId } = await readyToReply()
    // Posts it would stop are never stopped quietly (posts.test.ts): here none is on.
    assert.equal((await me.post(`/v1/my/pages/${pageId}/posts/off`)).status, 200)
    const page = await app.store.findPage(pageId)
    await app.store.updatePage(pageId, { plan: { ...(page?.plan as NonNullable<typeof page>['plan'] & object), endsAt: new Date(app.clock.now().getTime() - 20 * 86_400_000) } }, app.clock.now())
    assert.deepEqual(await app.app.sweep.run(), { closed: 1, reminded: 0, posts: 0, media: 0 })
    assert.equal((await me.get('/v1/my/state')).body.notices.length, 0)
  })
})

describe('the webhook and the replies', () => {
  test('Facebook’s address check gets its challenge back only with the right token', async () => {
    const right = await visit(`/v1/facebook/webhook?hub.mode=subscribe&hub.verify_token=${verifyToken({ ...FACEBOOK_OFF, ...FACEBOOK_ON })}&hub.challenge=1158201444`)
    assert.equal(right.status, 200)
    assert.equal(right.text, '1158201444')
    assert.equal((await visit('/v1/facebook/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status, 403)
  })

  test('a notification without the app’s signature is refused', async () => {
    await readyToReply()
    const answer = await notify(comment('c_bad'), 'sha256=00')
    assert.equal(answer.status, 401)
    assert.equal(app.store.replyJobList().length, 0)
  })

  test('a new comment on a post that is on: a reply with one of the texts, a like and the private message, once', async () => {
    await readyToReply()
    assert.equal((await notify(comment('c_1'))).status, 200)
    await app.app.replier.idle()
    assert.deepEqual(graph.named('reply')[0]?.args, ['c_1', 'PAGE-TOKEN-1001', 'Thank you! Check your messages.'])
    assert.deepEqual(graph.named('like')[0]?.args, ['c_1', 'PAGE-TOKEN-1001'])
    assert.deepEqual(graph.named('privateReply')[0]?.args, [PAGE_FB, 'PAGE-TOKEN-1001', 'c_1', { text: 'The price is 25,000 IQD.' }], 'no button without pictures')
    assert.deepEqual(graph.named('comment')[0]?.args, ['c_1', 'PAGE-TOKEN-1001'], 'the comment is read before it is answered')
    const [job] = app.store.replyJobList()
    assert.equal(job?.status, 'done')
    assert.equal(job?.fromId, null, 'the commenter’s id is not kept')

    // Facebook sends the same notification again: nothing more goes out.
    await notify(comment('c_1'))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 1)
  })

  test('not answered: the page’s own comments, replies in a thread, posts that are off, pages without a plan', async () => {
    const { pageId } = await readyToReply()
    await notify(comment('c_own', { from: PAGE_FB }))
    await notify(comment('c_thread', { parent: 'c_1' }))
    await notify(comment('c_off', { post: `${PAGE_FB}_5002` }))
    await notify(comment('c_unknown', { page: '424242' }))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 0)
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    await notify(comment('c_noplan'))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 0)
    assert.equal(app.store.replyJobList().length, 0)
    // Why each was left is in the console's log (the page's own comments are not worth a line).
    await new Promise((resolve) => setTimeout(resolve, 20))
    const seen = (await app.store.listEvents({ limit: 50, kind: 'activity' })).filter((event) => event.action === 'facebook.comment').map((event) => event.details.result)
    assert.deepEqual(seen.sort(), ['no_page', 'no_plan', 'post_off', 'thread'])
  })

  test('each reply that ends is in the console’s log: page, post and what was sent, never the comment or the commenter', async () => {
    await readyToReply()
    await notify(comment('c_logged'))
    await app.app.replier.idle()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const events = await app.store.listEvents({ limit: 50, kind: 'activity' })
    const reply = events.find((event) => event.action === 'facebook.reply')
    assert.equal(reply?.details.status, 'done')
    assert.equal(reply?.details.replied, true)
    assert.equal(reply?.details.messaged, true)
    assert.equal(JSON.stringify(events).includes('psid_77'), false, 'no commenter id')
    assert.equal(JSON.stringify(events).includes('How much'), false, 'no comment text')
  })

  test('the commenter is mentioned first when the template says so; if Facebook refuses the mention, the text still goes', async () => {
    await readyToReply({ tag: true, dm: false, dmText: '' })
    await notify(comment('c_tag'))
    await app.app.replier.idle()
    assert.equal(graph.named('reply')[0]?.args[2], '@[psid_77] Thank you! Check your messages.')
    assert.equal(graph.named('privateReply').length, 0)

    graph.failures.set('reply', [new GraphError(400, 100, null, 'cannot mention')])
    await notify(comment('c_tag2'))
    await app.app.replier.idle()
    const replies = graph.named('reply').filter((entry) => entry.args[0] === 'c_tag2')
    assert.deepEqual(
      replies.map((entry) => entry.args[2]),
      ['@[psid_77] Thank you! Check your messages.', 'Thank you! Check your messages.'],
    )
  })

  test('Facebook’s can_reply_privately is not trusted to skip the message: the message is tried, and Facebook’s answer decides', async () => {
    await readyToReply()
    graph.commentInfo.set('c_private', { fromId: 'psid_8', canReplyPrivately: false })
    await notify(comment('c_private', { from: 'psid_8' }))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 1)
    assert.equal(graph.named('privateReply').length, 1, 'tried')
    const job = app.store.replyJobList().find((entry) => entry.id === 'c_private')
    assert.equal(job?.status, 'done')
    assert.equal(job?.messaged, true)
    assert.equal(job?.error, null)
    const event = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(event?.details.canReplyPrivately, false)
    assert.equal(event?.details.dm, 'sent')
    assert.equal(event?.details.author, 'other')
  })

  test('a private reply Facebook refuses (10903: a Page, or the person’s settings) is kept with its code, not retried; a deleted comment is left', async () => {
    await readyToReply()
    graph.failures.set('privateReply', [new GraphError(400, 10903, null, "This user can't reply to this activity")])
    await notify(comment('c_blocked'))
    await app.app.replier.idle()
    const blocked = app.store.replyJobList().find((entry) => entry.id === 'c_blocked')
    assert.equal(blocked?.status, 'done')
    assert.equal(blocked?.replied, true)
    assert.equal(blocked?.messaged, false)
    assert.equal(blocked?.error, 'dm_blocked')
    assert.equal(graph.named('privateReply').length, 1, 'tried once')
    const event = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(event?.details.dm, 'blocked')
    assert.equal(event?.details.dmCode, 10903)
    assert.equal(event?.details.messagingTask, true)

    graph.failures.set('comment', [new GraphError(400, 100, 33, 'Object does not exist')])
    await notify(comment('c_deleted'))
    await app.app.replier.idle()
    const deleted = app.store.replyJobList().find((entry) => entry.id === 'c_deleted')
    assert.equal(deleted?.status, 'failed')
    assert.equal(deleted?.error, 'comment_gone')
    assert.equal(graph.named('reply').filter((entry) => entry.args[0] === 'c_deleted').length, 0)
  })

  test('a comment written as another page on Welambot gets the public reply and the like, and no message (Facebook never lets a Page message a Page)', async () => {
    await readyToReply()
    // The same person runs a second page, connected to Welambot too, and comments while switched into it.
    const other = await app.store.findPageByExternalId('facebook', PAGE_FB)
    assert.ok(other)
    await app.store.createPage({ ...other, id: 'pg_second', externalId: '2002', name: 'Second page', plan: null })
    await notify(comment('c_as_page', { from: '2002' }))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 1)
    assert.equal(graph.named('like').length, 1)
    assert.equal(graph.named('privateReply').length, 0, 'not tried')
    const job = app.store.replyJobList().find((entry) => entry.id === 'c_as_page')
    assert.equal(job?.status, 'done')
    assert.equal(job?.error, 'dm_page')
    const event = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(event?.details.author, 'page')
    assert.equal(event?.details.dm, 'page')
    assert.equal(JSON.stringify(event).includes('2002'), false, 'no Facebook id in the event')
  })

  test('the page’s own comment, when the notification does not say who wrote it, is not answered at all', async () => {
    await readyToReply()
    graph.commentInfo.set('c_own', { fromId: PAGE_FB, canReplyPrivately: false })
    await notify(comment('c_own', { from: null }))
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 0)
    assert.equal(graph.named('like').length, 0)
    assert.equal(graph.named('privateReply').length, 0)
    const job = app.store.replyJobList().find((entry) => entry.id === 'c_own')
    assert.equal(job?.status, 'failed')
    assert.equal(job?.error, 'own_comment')
    const events = await activity()
    assert.equal(events.find((entry) => entry.action === 'facebook.comment')?.details.fromKnown, false)
    assert.equal(events.find((entry) => entry.action === 'facebook.reply')?.details.author, 'own')
  })

  test('another refusal of the message (before App Review: not a person with a role on the app) is kept with its code; the public reply stands', async () => {
    await readyToReply()
    graph.failures.set('privateReply', [new GraphError(400, 10, 2018108, 'Your app does not have the permission to message the user')])
    await notify(comment('c_role'))
    await app.app.replier.idle()
    const job = app.store.replyJobList().find((entry) => entry.id === 'c_role')
    assert.equal(job?.status, 'done')
    assert.equal(job?.replied, true)
    assert.equal(job?.error, 'dm_failed')
    assert.equal(graph.named('privateReply').length, 1, 'not retried')
    const event = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.equal(event?.details.dmCode, 10)
    assert.equal(event?.details.dmSubcode, 2018108)
  })

  test('a token Facebook no longer accepts: the page is marked to connect again, and nothing is retried', async () => {
    const { pageId } = await readyToReply()
    graph.failures.set('reply', [new GraphError(400, 190, 460, 'Session has been invalidated')])
    await notify(comment('c_gone'))
    await app.app.replier.idle()
    const link = await app.store.findPageLink(pageId)
    assert.equal(link?.token, null)
    assert.equal(link?.problem, 'token_gone')
    assert.equal(app.store.replyJobList()[0]?.error, 'token_gone')
  })

  test('after a restart, comments waiting to be answered are picked up again, without repeating what was done', async () => {
    await readyToReply()
    // A job as a restart leaves it: the reply went out, the like did not.
    const pageId = (await app.store.findPageByExternalId('facebook', PAGE_FB))?.id ?? ''
    await app.store.addReplyJob({ id: 'c_resume', pageId, postId: POST, fromId: 'psid_9', fromName: null, status: 'pending', attempts: 1, replied: true, liked: false, messaged: false, error: null, createdAt: app.clock.now(), updatedAt: app.clock.now() })
    assert.equal(await app.app.replier.resume(), 1)
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 0)
    assert.equal(graph.named('like').length, 1)
    assert.equal(graph.named('privateReply').length, 1)
  })
})

describe('statistics', () => {
  test('a page’s statistics: totals, every day of the period, the posts that answered most; the page’s own comments left out', async () => {
    const { me, pageId } = await readyToReply()
    // Three comments today on the post; one the page wrote itself (the notification did not say who wrote it).
    await notify(comment('c_s1'))
    graph.failures.set('privateReply', [new GraphError(400, 10903, null, "This user can't reply to this activity")])
    await notify(comment('c_s2'))
    graph.commentInfo.set('c_s_own', { fromId: PAGE_FB, canReplyPrivately: false })
    await notify(comment('c_s_own', { from: null }))
    await app.app.replier.idle()
    // Two days ago (Erbil time): one more, answered.
    await app.store.addReplyJob({ id: 'c_old', pageId, postId: POST, fromId: null, fromName: null, status: 'done', attempts: 1, replied: true, liked: false, messaged: false, error: null, createdAt: new Date(app.clock.time - 2 * 24 * 60 * 60 * 1000), updatedAt: app.clock.now() })
    // 40 days ago: outside the period.
    await app.store.addReplyJob({ id: 'c_older', pageId, postId: POST, fromId: null, fromName: null, status: 'done', attempts: 1, replied: true, liked: true, messaged: true, error: null, createdAt: new Date(app.clock.time - 40 * 24 * 60 * 60 * 1000), updatedAt: app.clock.now() })

    const month = await me.get(`/v1/my/pages/${pageId}/stats`)
    assert.equal(month.status, 200, JSON.stringify(month.body))
    assert.equal(month.body.days, 30)
    assert.equal(month.body.daily.length, 30)
    assert.deepEqual(month.body.totals, { comments: 3, replied: 3, liked: 2, messaged: 1, notMessaged: 1, topics: {} })
    assert.equal(month.body.daily.at(-1).day, '2026-11-28', 'the last day is today (Erbil)')
    assert.deepEqual(month.body.daily.at(-1), { day: '2026-11-28', comments: 2, replied: 2, liked: 2, messaged: 1, notMessaged: 1 })
    assert.equal(month.body.daily.at(-3).comments, 1)
    assert.equal(month.body.daily.at(0).day, '2026-10-30')
    assert.deepEqual(month.body.posts, [{ postId: POST, comments: 3, replied: 3, liked: 2, messaged: 1, notMessaged: 1, topics: {} }])
    assert.equal(month.body.since, '2026-10-29T21:00:00.000Z', 'midnight in Erbil')

    const week = await me.get(`/v1/my/pages/${pageId}/stats?days=7`)
    assert.equal(week.body.daily.length, 7)
    assert.equal(week.body.totals.comments, 3)

    // Someone else's page answers as if there were none.
    await addUser(app.store, { email: 'other@example.com', password: 'Other-pass-2026!', name: 'Other' })
    const other = await signIn(app.base, 'other@example.com', 'Other-pass-2026!')
    assert.equal((await as(other).get(`/v1/my/pages/${pageId}/stats`)).status, 404)
    assert.equal((await call(app.base, 'GET', `/v1/my/pages/${pageId}/stats`)).status, 401)
  })
})

describe('the admin console', () => {
  test('a super admin sees whether Facebook works, the pages connected and the addresses for Meta; customers do not', async () => {
    await readyToReply()
    await addUser(app.store, { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026', role: 'super_admin', name: 'Admin' })
    const admin = await signIn(app.base, 'admin@welambot.com', 'Strong-admin-pass-2026')
    const status = await as(admin).get('/v1/admin/facebook')
    assert.equal(status.status, 200)
    assert.equal(status.body.ready, true)
    assert.equal(status.body.configId, '998877665544')
    assert.equal(status.body.addresses.redirect, 'https://api.welambot.com/v1/auth/facebook/callback')
    assert.equal(status.body.verifyToken, verifyToken({ ...FACEBOOK_OFF, ...FACEBOOK_ON }))
    assert.deepEqual(status.body.pages, { connected: 1, total: 1, problems: {}, messages: 1 })
    assert.deepEqual(status.body.instagram, { ready: false, configId: null, accounts: { connected: 0, total: 0, problems: {}, messages: 0 } })
    assert.equal(JSON.stringify(status.body).includes(SECRET), false, 'never the app secret itself')
    const { session } = await signInWithFacebook()
    assert.equal((await as(session).get('/v1/admin/facebook')).status, 403)
    const subscribed = await as(admin).post('/v1/admin/facebook/subscribe')
    assert.equal(subscribed.status, 200)
    assert.deepEqual(graph.named('subscribeApp')[0]?.args, ['https://api.welambot.com/v1/facebook/webhook', verifyToken({ ...FACEBOOK_OFF, ...FACEBOOK_ON }), 'page', ['feed', 'messages', 'messaging_postbacks']])
    assert.equal(graph.named('subscribeApp').length, 1, 'no Instagram until its configuration is set')
    assert.equal(subscribed.body.pageMessages, true)
    assert.equal(subscribed.body.instagram, null)
  })
})

describe('Facebook’s callbacks', () => {
  function signedRequest(payload: Record<string, unknown>) {
    const body = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', issued_at: 1764320000, ...payload })).toString('base64url')
    return `${createHmac('sha256', SECRET).update(body).digest('base64url')}.${body}`
  }
  const post = (path: string, signed: string) =>
    fetch(app.base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ signed_request: signed }).toString() })

  test('removing the app: the pages’ tokens are dropped and the person is signed out', async () => {
    const { session, pageId } = await readyToReply()
    const answer = await post('/v1/facebook/deauthorize', signedRequest({ user_id: 'fbu_1' }))
    assert.equal(answer.status, 200)
    assert.equal((await app.store.findPageLink(pageId))?.token, null)
    assert.equal((await as(session).get('/v1/my/state')).body.user, null, 'signed out')
    assert.equal((await post('/v1/facebook/deauthorize', 'bad.request')).status, 400)
  })

  test('a deletion request deletes the account and all it kept; the free plan’s mark stays, so the same Facebook account does not get it again', async () => {
    const { session, pageId } = await readyToReply()
    const user = await app.store.findUserByFacebookId('fbu_1')
    assert.ok(user)
    assert.ok((await app.store.findPage(pageId))?.freeTrialAt, 'it had the free plan')
    const answer = await post('/v1/facebook/data-deletion', signedRequest({ user_id: 'fbu_1' }))
    assert.equal(answer.status, 200)
    // The account and everything it kept are gone.
    assert.equal(await app.store.findUserByFacebookId('fbu_1'), null, 'the account')
    assert.equal(await app.store.findPage(pageId), null, 'its page')
    assert.equal(await app.store.findPageLink(pageId), null, 'the page’s token')
    assert.equal((await app.store.listPostSettings(pageId)).length, 0, 'its posts’ settings')
    assert.equal((await app.store.listTemplates(user.id)).length, 0, 'its templates')
    assert.equal((await app.store.listEvents({ limit: 50, userId: user.id })).length, 0, 'its log')
    assert.equal((await app.store.listUserSessions(user.id)).length, 0, 'its devices')
    assert.equal((await as(session).get('/v1/my/state')).body.user, null, 'signed out')
    // What stays: the marks, one-way hashes.
    const key = freeMarkKey(KEY)
    assert.equal((await app.store.findFreeMarks([personMark(key, { id: user.id, facebookId: 'fbu_1' }), pageMark(key, { id: pageId, platform: 'facebook', externalId: PAGE_FB })])).length, 2)
    // Back with the same Facebook account: a new account, known at once to have had the free plan.
    const again = await signInWithFacebook()
    const state = (await as(again.session).get('/v1/my/state')).body
    assert.notEqual(state.user.id, user.id, 'a new account')
    assert.equal(state.user.freeUsed, true, 'not offered the free plan')
    assert.equal(state.pages[0].plan, null)
    assert.equal(state.pages[0].freeUsed, true)
    assert.equal((await as(again.session).post('/v1/my/free')).body.error, 'free_used')
  })

  test('a deletion request from an account that never had the free plan leaves nothing; back again, it is offered', async () => {
    const { session } = await signInWithFacebook()
    const user = await app.store.findUserByFacebookId('fbu_1')
    const pageId = (await as(session).get('/v1/my/state')).body.pages[0].id
    assert.equal((await post('/v1/facebook/data-deletion', signedRequest({ user_id: 'fbu_1' }))).status, 200)
    const key = freeMarkKey(KEY)
    assert.equal((await app.store.findFreeMarks([personMark(key, { id: user?.id ?? '', facebookId: 'fbu_1' }), pageMark(key, { id: pageId, platform: 'facebook', externalId: PAGE_FB })])).length, 0, 'no mark')
    const again = await signInWithFacebook()
    assert.equal((await as(again.session).get('/v1/my/state')).body.user.freeUsed, false)
    assert.equal((await as(again.session).post('/v1/my/free')).status, 200)
  })

  test('“Delete account” in the app: everything goes as on Facebook’s request, this device is signed out, the free plan stays had', async () => {
    const { session, pageId } = await readyToReply()
    const user = await app.store.findUserByFacebookId('fbu_1')
    assert.ok(user)
    const gone = await as(session).post('/v1/my/account/delete')
    assert.equal(gone.status, 204)
    assert.ok(gone.cookies.some((line) => line.startsWith('wb_session=;') && /Max-Age=0/i.test(line)), 'the cookie is cleared')
    assert.equal(await app.store.findUserByFacebookId('fbu_1'), null, 'the account')
    assert.equal(await app.store.findPage(pageId), null, 'its page')
    assert.equal((await app.store.listTemplates(user.id)).length, 0, 'its templates')
    assert.equal((await app.store.listUserSessions(user.id)).length, 0, 'its devices')
    assert.equal((await as(session).get('/v1/my/state')).body.user, null, 'signed out')
    // Asked again with the old cookie: nobody is signed in any more.
    assert.equal((await as(session).post('/v1/my/account/delete')).status, 401)
    // Back with the same Facebook account: a new account, not offered the free plan again.
    const again = await signInWithFacebook()
    const state = (await as(again.session).get('/v1/my/state')).body
    assert.notEqual(state.user.id, user.id)
    assert.equal(state.user.freeUsed, true)
    assert.equal((await as(again.session).post('/v1/my/free')).body.error, 'free_used')
  })

  test('“Delete account” needs a signed-in customer: not signed in, refused; a super admin’s own account is not deleted this way', async () => {
    assert.equal((await call(app.base, 'POST', '/v1/my/account/delete')).status, 401)
    await addUser(app.store, { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026', role: 'super_admin', name: 'Admin' })
    const admin = await signIn(app.base, 'admin@welambot.com', 'Strong-admin-pass-2026')
    assert.equal((await call(app.base, 'POST', '/v1/my/account/delete', { cookie: admin })).status, 403)
    assert.ok(await app.store.findUserByEmail('admin@welambot.com'), 'still there')
  })

  test('a deletion request: tokens, settings and templates go, and Facebook gets a code and where to check it', async () => {
    const { pageId } = await readyToReply()
    const answer = await post('/v1/facebook/data-deletion', signedRequest({ user_id: 'fbu_1' }))
    const body = (await answer.json()) as { url: string; confirmation_code: string }
    assert.equal(answer.status, 200)
    assert.ok(body.confirmation_code.length >= 10)
    assert.equal(body.url, `${SITE}/privacy?deletion=${body.confirmation_code}`)
    assert.equal(await app.store.findPageLink(pageId), null)
    assert.equal((await app.store.listTemplates((await app.store.findUserByFacebookId('fbu_1'))?.id ?? '')).length, 0)
    assert.equal(await app.store.countActivePosts(pageId), 0)
  })
})
