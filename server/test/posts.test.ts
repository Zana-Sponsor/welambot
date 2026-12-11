import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test, type TestContext } from 'node:test'
import { FakeGraph, PAGE_FB, POST } from './fake-graph.ts'
import { addUser, call, type Running, signIn, startApp } from './helpers.ts'
import type { LogEvent, PagePlan } from '../src/types.ts'

/*
 * A post's settings (its replies, its like, its template): each saved on its own, in the order the taps came, an
 * older view never written over a newer one, and never turned off by Welambot without the post saying why. Every
 * change is logged with what made it.
 */

const KEY = randomBytes(32)
let app: Running
let graph: FakeGraph

beforeEach(async () => {
  graph = new FakeGraph()
  app = await startApp({ facebook: { appSecret: 'test-app-secret', tokenKey: KEY, configId: '998877665544' }, graph, random: () => 0 })
})

afterEach(async () => {
  await app.close()
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const cookiePart = (cookies: string[], name: string) => cookies.find((line) => line.startsWith(`${name}=`))?.split(';')[0] ?? ''

const as = (cookie: string) => ({
  get: (path: string) => call(app.base, 'GET', path, { cookie }),
  post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
  put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  del: (path: string) => call(app.base, 'DELETE', path, { cookie }),
})

const postPath = (pageId: string, postId = POST) => `/v1/my/pages/${pageId}/posts/${postId}`

/** Signed in with Facebook, the free plan started and a template made; no post set yet. */
async function ready() {
  const start = await fetch(`${app.base}/v1/auth/facebook/start?next=%2Fhome`, { redirect: 'manual' })
  const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? ''
  const back = await fetch(`${app.base}/v1/auth/facebook/callback?code=CODE-1&state=${state}`, {
    redirect: 'manual',
    headers: { cookie: cookiePart(start.headers.getSetCookie(), 'wb_fb_state') },
  })
  const me = as(cookiePart(back.headers.getSetCookie(), 'wb_session'))
  const pageId = (await app.store.findPageByExternalId('facebook', PAGE_FB))?.id ?? ''
  assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
  const made = await me.post('/v1/my/templates', { name: 'Welcome', replies: ['Thank you!'] })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const ownerId = (await app.store.findPage(pageId))?.ownerId ?? ''
  return { me, pageId, ownerId, templateId: made.body.template.id as string }
}

/** As `ready`, and the first post replying and liking with the template (each setting at version 1). */
async function replying() {
  const base = await ready()
  const on = await base.me.put(postPath(base.pageId), { active: true, autoLike: true, templateId: base.templateId })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  assert.deepEqual(on.body.post.versions, { active: 1, autoLike: 1, templateId: 1 })
  return base
}

/** The page's copy of its latest posts is old (as after a minute on the screen): only Date.now moves. */
function copyIsOld(t: TestContext, ms: number) {
  const real = Date.now.bind(Date)
  t.mock.method(Date, 'now', () => real() + ms)
}

/** Meta answers the page's posts slowly, each call after its own wait. */
function slowPosts(waits: number[]) {
  const real = graph.posts.bind(graph)
  let calls = 0
  graph.posts = async (...args: Parameters<FakeGraph['posts']>) => {
    await sleep(waits[Math.min(calls++, waits.length - 1)] ?? 0)
    return real(...args)
  }
}

/** The log's lines about posts' settings (the ones written in the background are in after a moment), oldest first. */
async function postChanges(): Promise<LogEvent[]> {
  await sleep(20)
  return (await app.store.listEvents({ kind: 'activity', limit: 200 })).filter((event) => event.action === 'post.changed').reverse()
}

/** The page's plan, ended this long ago. */
async function endPlan(pageId: string, agoMs: number) {
  const page = await app.store.findPage(pageId)
  const plan = page?.plan as PagePlan
  await app.store.updatePage(pageId, { plan: { ...plan, endsAt: new Date(app.clock.now().getTime() - agoMs) } }, app.clock.now())
}

describe('a post’s settings, each saved on its own', () => {
  test('reply and like tapped one after the other while Meta answers slowly: both stay on', async (t) => {
    const { me, pageId, templateId } = await ready()
    // Not among the page's latest posts, so each tap asks Meta for them.
    const later = `${PAGE_FB}_7001`
    assert.equal((await me.put(postPath(pageId, later), { templateId })).status, 200)
    copyIsOld(t, 120_000)
    // The first tap meets a slow answer, the second a quick one: the second is saved first.
    slowPosts([300, 30])
    const reply = me.put(postPath(pageId, later), { active: true })
    await sleep(100)
    const like = me.put(postPath(pageId, later), { autoLike: true })
    const [replied, liked] = await Promise.all([reply, like])
    assert.equal(replied.status, 200, JSON.stringify(replied.body))
    assert.equal(liked.status, 200, JSON.stringify(liked.body))
    const saved = await app.store.findPostSetting(pageId, later)
    assert.deepEqual([saved?.active, saved?.autoLike, saved?.templateId], [true, true, templateId], 'neither tap undid the other')
  })

  test('taps on a post the app shows are saved in the order they came, even with no versions and Meta slow', async (t) => {
    const { me, pageId } = await replying()
    assert.equal(graph.named('posts').length, 1)
    copyIsOld(t, 240_000)
    slowPosts([300, 30])
    const off = me.put(postPath(pageId), { autoLike: false })
    await sleep(50)
    const on = me.put(postPath(pageId), { autoLike: true })
    await Promise.all([off, on])
    assert.equal((await app.store.findPostSetting(pageId, POST))?.autoLike, true, 'the later tap')
    assert.equal(graph.named('posts').length, 1, 'a post the page’s copy has is not read from Meta again')
  })

  test('only the settings sent are written: the others, their versions and why the post is off stay as they are', async () => {
    const { me, pageId, templateId } = await replying()
    await endPlan(pageId, 60_000)
    await app.app.sweep.run()
    const liked = await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })
    assert.equal(liked.status, 200, JSON.stringify(liked.body))
    assert.deepEqual(
      [liked.body.post.active, liked.body.post.autoLike, liked.body.post.templateId, liked.body.post.offReason, liked.body.post.versions],
      [false, false, templateId, 'plan_ended', { active: 2, autoLike: 2, templateId: 1 }],
    )
  })

  test('a tap is never refused because another setting changed (on another device, or by Welambot)', async () => {
    const { me, pageId } = await replying()
    // Another device turns the replies off.
    assert.equal((await me.put(postPath(pageId), { active: false, versions: { active: 1 } })).status, 200)
    // This one still shows them on, at the versions it had: its tap on the like is saved.
    const like = await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })
    assert.equal(like.status, 200, JSON.stringify(like.body))
    assert.deepEqual([like.body.post.active, like.body.post.autoLike], [false, false])
    // Welambot changes the replies (the plan was taken away and given back): the like is still saved.
    const another = await me.put(postPath(pageId), { active: true, versions: { active: 2 } })
    assert.equal(another.status, 200, JSON.stringify(another.body))
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    await app.app.sweep.run()
    const again = await me.put(postPath(pageId), { autoLike: true, versions: { autoLike: 2 } })
    assert.equal(again.status, 200, JSON.stringify(again.body))
    assert.deepEqual([again.body.post.active, again.body.post.autoLike, again.body.post.offReason], [false, true, 'no_plan'])
  })

  test('a setting changed elsewhere is never overwritten by an older view: refused, with the post as it is now', async () => {
    const { me, pageId } = await replying()
    // Another device turns the like off, then on again (version 3).
    assert.equal((await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })).status, 200)
    assert.equal((await me.put(postPath(pageId), { autoLike: true, versions: { autoLike: 2 } })).status, 200)
    // This one saw the like at version 1 (on) and turns it off.
    const old = await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })
    assert.equal(old.status, 409)
    assert.equal(old.body.error, 'stale')
    assert.deepEqual(old.body.fields, ['autoLike'])
    assert.deepEqual([old.body.post.autoLike, old.body.post.versions.autoLike], [true, 3], 'the post as it is now')
    assert.equal((await app.store.findPostSetting(pageId, POST))?.autoLike, true, 'not saved')
    // A setting already as asked is not refused, whatever version was seen.
    const same = await me.put(postPath(pageId), { autoLike: true, versions: { autoLike: 1 } })
    assert.equal(same.status, 200)
    assert.equal(same.body.post.versions.autoLike, 3, 'nothing changed')
  })

  test('the template and the replies in one tap: each judged on its own', async () => {
    const { me, pageId, templateId } = await replying()
    const second = (await me.post('/v1/my/templates', { name: 'Second', replies: ['Hi'] })).body.template.id as string
    const third = (await me.post('/v1/my/templates', { name: 'Third', replies: ['Hello'] })).body.template.id as string
    // Another device picks the second template and turns the replies off.
    assert.equal((await me.put(postPath(pageId), { templateId: second, versions: { templateId: 1 } })).status, 200)
    assert.equal((await me.put(postPath(pageId), { active: false, versions: { active: 1 } })).status, 200)
    // This one has seen the replies go off but not the template change: it picks the third and turns them on.
    const both = await me.put(postPath(pageId), { templateId: third, active: true, versions: { templateId: 1, active: 2 } })
    assert.equal(both.status, 409, JSON.stringify(both.body))
    assert.deepEqual(both.body.fields, ['templateId'], 'only the template is refused')
    assert.deepEqual([both.body.post.active, both.body.post.templateId], [true, second], 'the replies are on, with the template chosen elsewhere')
    const saved = await app.store.findPostSetting(pageId, POST)
    assert.deepEqual([saved?.active, saved?.templateId], [true, second])
    assert.notEqual(saved?.templateId, templateId)
  })

  test('an app opened before versions (none sent) is saved as it comes, and only what it sends', async () => {
    const { me, pageId } = await replying()
    assert.equal((await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })).status, 200)
    const old = await me.put(postPath(pageId), { autoLike: true })
    assert.equal(old.status, 200)
    assert.deepEqual([old.body.post.active, old.body.post.autoLike, old.body.post.versions], [true, true, { active: 1, autoLike: 3, templateId: 1 }])
  })

  test('versions that are not whole numbers of the post’s settings are refused', async () => {
    const { me, pageId } = await replying()
    for (const versions of [7, [1], { autoLike: -1 }, { autoLike: 1.5 }, { autoLike: '1' }, { caption: 1 }]) {
      const answer = await me.put(postPath(pageId), { autoLike: false, versions })
      assert.equal(answer.status, 400, JSON.stringify(versions))
      assert.equal(answer.body.field, 'versions')
    }
    assert.equal((await app.store.findPostSetting(pageId, POST))?.autoLike, true)
  })

  test('every change is logged: who made it, which setting, from what to what, when', async () => {
    const { me, pageId, ownerId, templateId } = await replying()
    assert.equal((await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })).status, 200)
    const changes = await postChanges()
    assert.deepEqual(
      changes.map((event) => [event.details.field, event.details.from, event.details.to, event.details.source]),
      [
        ['active', false, true, 'customer'],
        ['autoLike', false, true, 'customer'],
        ['templateId', null, templateId, 'customer'],
        ['autoLike', true, false, 'customer'],
      ],
    )
    assert.ok(changes.every((event) => event.userId === ownerId && event.details.pageId === pageId && event.details.postId === POST))
    assert.ok(changes.every((event) => event.at.getTime() === app.clock.now().getTime()))
  })

  test('comments answered never change a post’s settings', async () => {
    const { pageId } = await replying()
    const before = await app.store.findPostSetting(pageId, POST)
    const body = JSON.stringify({
      object: 'page',
      entry: [{ id: PAGE_FB, time: 1764320000, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'c_1', post_id: POST, parent_id: POST, from: { id: 'psid_77', name: 'Sara' }, message: 'Price?', created_time: 1764320000 } }] }],
    })
    const { createHmac } = await import('node:crypto')
    const signature = `sha256=${createHmac('sha256', 'test-app-secret').update(body).digest('hex')}`
    const sent = await fetch(`${app.base}/v1/facebook/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body })
    assert.equal(sent.status, 200)
    await app.app.replier.idle()
    assert.equal(graph.named('reply').length, 1, 'the comment was answered')
    assert.deepEqual(await app.store.findPostSetting(pageId, POST), before)
  })
})

describe('switched off by Welambot: never quietly, never over the owner’s other choices', () => {
  test('a plan that ends: replies off and why, like and template kept, logged, the owner’s apps told; turning them on again clears the why', async (t) => {
    const { me, pageId, ownerId, templateId } = await replying()
    await endPlan(pageId, 60_000)
    const told = t.mock.method(app.app.live, 'publish')
    assert.deepEqual(await app.app.sweep.run(), { closed: 1, reminded: 0, posts: 1, media: 0 })
    assert.ok(told.mock.calls.some((call) => call.arguments.join() === [ownerId, 'posts', pageId].join()), 'the open apps read the page’s posts again')
    const [post] = (await me.get(`/v1/my/pages/${pageId}/posts`)).body.posts
    assert.deepEqual(
      [post.active, post.autoLike, post.templateId, post.offReason, post.versions],
      [false, true, templateId, 'plan_ended', { active: 2, autoLike: 1, templateId: 1 }],
    )
    const [change] = (await postChanges()).filter((event) => event.details.source === 'plan_ended')
    assert.deepEqual(change?.details, { pageId, postId: POST, field: 'active', from: true, to: false, source: 'plan_ended', reason: 'plan_ended' })
    assert.equal(change?.userId, ownerId)
    // A new plan, and the replies turned on again: no reason left to show.
    const page = await app.store.findPage(pageId)
    await app.store.updatePage(pageId, { plan: { ...(page?.plan as PagePlan), endsAt: new Date(app.clock.now().getTime() + 86_400_000), closedAt: null } }, app.clock.now())
    const on = await me.put(postPath(pageId), { active: true, versions: { active: 2 } })
    assert.equal(on.status, 200, JSON.stringify(on.body))
    assert.deepEqual([on.body.post.active, on.body.post.offReason], [true, null])
  })

  test('a plan ending at the moment the like is tapped: the like is kept, the replies go off and say why', async () => {
    const { me, pageId } = await replying()
    assert.equal((await me.put(postPath(pageId), { autoLike: false, versions: { autoLike: 1 } })).status, 200)
    await endPlan(pageId, 60_000)
    const [like] = await Promise.all([me.put(postPath(pageId), { autoLike: true, versions: { autoLike: 2 } }), app.app.sweep.run()])
    assert.equal(like.status, 200, JSON.stringify(like.body))
    const saved = await app.store.findPostSetting(pageId, POST)
    assert.deepEqual([saved?.active, saved?.autoLike, saved?.offReason], [false, true, 'plan_ended'])
  })

  test('however long ago a plan ended, posts it stops are never stopped quietly: the owner is told', async () => {
    const { me, pageId } = await replying()
    await endPlan(pageId, 20 * 86_400_000)
    assert.deepEqual(await app.app.sweep.run(), { closed: 1, reminded: 0, posts: 1, media: 0 })
    const notices = (await me.get('/v1/my/state')).body.notices.filter((notice: { kind: string }) => notice.kind === 'plan_ended')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].data.posts, 1)
  })

  test('a template deleted: its posts off and why, the like kept; the app gets each post’s settings; logged', async () => {
    const { me, pageId, templateId } = await replying()
    const removed = await me.del(`/v1/my/templates/${templateId}`)
    assert.equal(removed.status, 200)
    assert.equal(removed.body.released, 1)
    assert.deepEqual(removed.body.posts, [
      { id: POST, pageId, active: false, autoLike: true, templateId: null, versions: { active: 2, autoLike: 1, templateId: 2 }, offReason: 'template_deleted' },
    ])
    const changes = (await postChanges()).filter((event) => event.details.source === 'template_deleted')
    assert.deepEqual(
      changes.map((event) => [event.details.field, event.details.from, event.details.to, event.details.reason]),
      [
        ['active', true, false, 'template_deleted'],
        ['templateId', templateId, null, undefined],
      ],
    )
  })

  test('“all off”: the owner’s own choice, so no reason shows; the app gets each post’s settings; logged', async () => {
    const { me, pageId } = await replying()
    const off = await me.post(`/v1/my/pages/${pageId}/posts/off`)
    assert.deepEqual(off.body.ids, [POST])
    assert.deepEqual(off.body.posts[0].versions, { active: 2, autoLike: 1, templateId: 1 })
    assert.equal(off.body.posts[0].offReason, null)
    const [change] = (await postChanges()).filter((event) => event.details.source === 'all_off')
    assert.deepEqual([change?.details.field, change?.details.to, change?.details.reason], ['active', false, undefined])
  })

  test('the plan moved to another page: the page it left shows why its posts stopped', async () => {
    graph.pageList = [...graph.pageList, { id: '1002', name: 'Second Shop', username: null, link: null, accessToken: 'PAGE-TOKEN-1002', tasks: ['MODERATE'] }]
    const { me, pageId } = await replying()
    const second = (await app.store.findPageByExternalId('facebook', '1002'))?.id ?? ''
    const now = app.clock.now()
    await app.store.updatePage(pageId, { plan: { packageId: 'pro', postLimit: 30, startsAt: now, endsAt: new Date(now.getTime() + 20 * 86_400_000), orderId: null, source: 'admin', closedAt: null } }, now)
    await app.store.updatePage(second, { plan: null }, now)
    const moved = await me.post(`/v1/my/pages/${pageId}/transfer`, { toPageId: second })
    assert.equal(moved.status, 200)
    assert.deepEqual(moved.body.posts, [{ id: POST, pageId, active: false, autoLike: true, templateId: moved.body.posts[0]?.templateId, versions: { active: 2, autoLike: 1, templateId: 1 }, offReason: 'no_plan' }])
    assert.equal((await app.store.findPostSetting(pageId, POST))?.offReason, 'no_plan')
    const [change] = (await postChanges()).filter((event) => event.details.source === 'plan_transferred')
    assert.deepEqual([change?.details.field, change?.details.reason], ['active', 'no_plan'])
  })

  test('an admin removing a plan: posts off and why, logged as the admin’s, the owner’s apps told', async (t) => {
    const { pageId, ownerId } = await replying()
    const told = t.mock.method(app.app.live, 'publish')
    const admin = await addUser(app.store, { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026', role: 'super_admin', name: 'Admin' })
    const cookie = await signIn(app.base, 'admin@welambot.com', 'Strong-admin-pass-2026')
    assert.equal((await call(app.base, 'DELETE', `/v1/admin/pages/${pageId}/plan`, { cookie })).status, 200)
    const saved = await app.store.findPostSetting(pageId, POST)
    assert.deepEqual([saved?.active, saved?.autoLike, saved?.offReason], [false, true, 'no_plan'])
    const [change] = (await postChanges()).filter((event) => event.details.source === 'plan_removed')
    assert.equal(change?.userId, admin.id)
    assert.equal(change?.details.reason, 'no_plan')
    assert.deepEqual(told.mock.calls.map((call) => call.arguments), [[ownerId, 'posts', pageId]])
  })
})

describe('the check for pages with no plan (in the plans’ regular run, not at start-up)', () => {
  test('posts on, on a page whose record says it has no plan: off and why, template and like kept, logged, the owner’s apps told', async (t) => {
    const { pageId, ownerId, templateId } = await replying()
    // As an older version left it: the plan taken away, the post still on.
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    const told = t.mock.method(app.app.live, 'publish')
    assert.deepEqual(await app.app.sweep.run(), { closed: 0, reminded: 0, posts: 1, media: 0 })
    const saved = await app.store.findPostSetting(pageId, POST)
    assert.deepEqual([saved?.active, saved?.autoLike, saved?.templateId, saved?.offReason], [false, true, templateId, 'no_plan'])
    const [change] = (await postChanges()).filter((event) => event.details.source === 'no_plan')
    assert.deepEqual(change?.details, { pageId, postId: POST, field: 'active', from: true, to: false, source: 'no_plan', reason: 'no_plan' })
    assert.equal(change?.userId, ownerId)
    assert.deepEqual(told.mock.calls.map((call) => call.arguments), [[ownerId, 'posts', pageId]])
    assert.deepEqual(await app.app.sweep.run(), { closed: 0, reminded: 0, posts: 0, media: 0 }, 'once')
  })

  test('when the page cannot be read, nothing changes and the problem is logged', async (t) => {
    const { pageId } = await replying()
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    const real = app.store.findPage.bind(app.store)
    t.mock.method(app.store, 'findPage', async (id: string) => {
      if (id === pageId) throw new Error('database away')
      return real(id)
    })
    assert.equal((await app.app.sweep.run()).posts, 0)
    t.mock.restoreAll()
    assert.equal((await app.store.findPostSetting(pageId, POST))?.active, true, 'nothing changed')
    const [problem] = await app.store.listEvents({ kind: 'error', limit: 10 })
    assert.equal(problem?.action, 'posts.no_plan_unsure')
    assert.deepEqual(problem?.details, { pageId, why: 'lookup_failed', error: 'database away' })
  })

  test('when the pages to check cannot be listed, nothing changes and the problem is logged', async (t) => {
    const { pageId } = await replying()
    await app.store.updatePage(pageId, { plan: null }, app.clock.now())
    t.mock.method(app.store, 'listPlanlessWithActivePosts', async () => {
      throw new Error('database away')
    })
    assert.equal((await app.app.sweep.run()).posts, 0)
    assert.equal((await app.store.findPostSetting(pageId, POST))?.active, true)
    const [problem] = await app.store.listEvents({ kind: 'error', limit: 10 })
    assert.deepEqual([problem?.action, problem?.details.why], ['posts.no_plan_unsure', 'lookup_failed'])
  })

  test('a page that is no longer there, or that has a plan when read again, is left as it is', async (t) => {
    const { pageId } = await replying()
    // Listed as having no plan, but read again it has one (given meanwhile).
    t.mock.method(app.store, 'listPlanlessWithActivePosts', async () => [pageId])
    assert.equal((await app.app.sweep.run()).posts, 0)
    assert.equal((await app.store.findPostSetting(pageId, POST))?.active, true)
    assert.equal((await app.store.listEvents({ kind: 'error', limit: 10 })).length, 0, 'not a problem')
    // Gone when read again: not sure, so nothing changes, and it is logged.
    t.mock.method(app.store, 'findPage', async () => null)
    assert.equal((await app.app.sweep.run()).posts, 0)
    t.mock.restoreAll()
    assert.equal((await app.store.findPostSetting(pageId, POST))?.active, true)
    const [problem] = await app.store.listEvents({ kind: 'error', limit: 10 })
    assert.deepEqual([problem?.action, problem?.details.why], ['posts.no_plan_unsure', 'page_missing'])
  })

  test('a page whose plan ended is left to the plans’ own step (why: the plan ended)', async () => {
    const { pageId } = await replying()
    await endPlan(pageId, 60_000)
    assert.deepEqual(await app.store.listPlanlessWithActivePosts(10), [])
    await app.app.sweep.run()
    assert.equal((await app.store.findPostSetting(pageId, POST))?.offReason, 'plan_ended')
  })
})
