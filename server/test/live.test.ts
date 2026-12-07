import assert from 'node:assert/strict'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { lastEventId, LiveHub } from '../src/live.ts'
import type { Notice, User } from '../src/types.ts'
import { addUser, call, readEvents, type Running, signIn, SITE, startApp } from './helpers.ts'

/*
 * Real-time updates (live.ts): the app's stream of changes, the short memory a returning stream is caught up
 * from, the limits, and the API's own events (a notice, an order changed on another device).
 */

const notice = (user: User, kind: Notice['kind'], pageId: string | null = 'pg_1'): Notice => ({
  id: `ntc_${Math.random().toString(36).slice(2, 10)}`,
  audience: 'user',
  userId: user.id,
  kind,
  pageId,
  data: {},
  title: 'x',
  body: 'x',
  createdAt: new Date(),
  createdBy: 'system',
})

describe('the hub', () => {
  /** A real HTTP stream on a throwaway server, so the hub writes to a real response. */
  async function streamFrom(hub: LiveHub, userId: string, last: number | null = null) {
    const server = createServer((_request, response: ServerResponse) => hub.open(userId, response, { 'X-Test': '1' }, last))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    const response = await fetch(`http://127.0.0.1:${port}/`)
    return {
      response,
      close: () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections()
          server.close(() => resolve())
        }),
    }
  }

  test('a stream says hello, asks to come back after a second, and gets its person’s events only', async () => {
    const hub = new LiveHub()
    const mine = await streamFrom(hub, 'usr_a')
    assert.equal(mine.response.status, 200)
    assert.match(mine.response.headers.get('content-type') ?? '', /^text\/event-stream/)
    assert.equal(mine.response.headers.get('cache-control'), 'no-store, no-transform')
    assert.equal(mine.response.headers.get('x-test'), '1')
    setTimeout(() => {
      hub.publish('usr_b', 'account', 'pg_9')
      hub.publish('usr_a', 'notices', 'pg_1')
    }, 50)
    const events = await readEvents(mine.response, (list) => list.some((e) => e.event === 'notices'))
    assert.deepEqual(
      events.map((e) => e.event),
      ['hello', 'notices'],
    )
    assert.equal(events[1]?.data, '{"pageId":"pg_1"}')
    assert.match(events[1]?.id ?? '', /^\d+$/)
    assert.ok(Number(events[1]?.id) > Number(events[0]?.id), 'the hello marks the moment the stream opened; later events come after it')
    await mine.close()
  })

  test('nothing is missed between two streams, even by a browser that has had no event yet (the hello’s id)', async () => {
    const hub = new LiveHub()
    const first = await streamFrom(hub, 'usr_a')
    const [hello] = await readEvents(first.response, (list) => list.length >= 1)
    await first.close()
    assert.match(hello?.id ?? '', /^\d+$/)
    // Between the two streams: one event for this person.
    hub.publish('usr_a', 'account', 'pg_1')
    const next = await streamFrom(hub, 'usr_a', Number(hello?.id))
    const events = await readEvents(next.response, (list) => list.length >= 2)
    assert.deepEqual(
      events.map((e) => e.event),
      ['hello', 'account'],
    )
    // …and once it has come, a stream after that does not have it again.
    const third = await streamFrom(hub, 'usr_a', Number(events[1]?.id))
    const again = await readEvents(third.response, () => false, 300)
    assert.deepEqual(
      again.map((e) => e.event),
      ['hello'],
    )
    await Promise.all([next.close(), third.close()])
  })

  test('a returning stream gets what it missed (after its last id), not what it had', async () => {
    const hub = new LiveHub()
    hub.publish('usr_a', 'notices', 'pg_1')
    const first = hub['recent'].get('usr_a')?.[0]?.id as number
    hub.publish('usr_a', 'notices', 'pg_2')
    hub.publish('usr_a', 'account', null)
    const back = await streamFrom(hub, 'usr_a', first)
    const events = await readEvents(back.response, (list) => list.length >= 3)
    assert.deepEqual(
      events.map((e) => e.event),
      ['hello', 'notices', 'account'],
    )
    await back.close()
  })

  test('a stream ends after its window; too many for one person: the oldest goes', async () => {
    const hub = new LiveHub({ windowMs: 150, perUser: 2 })
    const one = await streamFrom(hub, 'usr_a')
    const ended = await readEvents(one.response, () => false, 1000)
    assert.deepEqual(
      ended.map((e) => e.event),
      ['hello'],
    )
    assert.equal(hub.size, 0)
    await one.close()

    const wide = new LiveHub({ windowMs: 10_000, perUser: 2 })
    const a = await streamFrom(wide, 'usr_a')
    const b = await streamFrom(wide, 'usr_a')
    const c = await streamFrom(wide, 'usr_a')
    assert.equal(wide.size, 2)
    wide.stop()
    assert.equal(wide.size, 0)
    await Promise.all([a.close(), b.close(), c.close()])
  })

  test('ids grow with time; a last id is read only when it is a number', () => {
    const hub = new LiveHub()
    hub.publish('usr_a', 'notices')
    hub.publish('usr_a', 'notices')
    const [x, y] = hub['recent'].get('usr_a') ?? []
    assert.ok(x && y && y.id > x.id && x.id >= x.at * 100)
    assert.equal(lastEventId('123', null), 123)
    assert.equal(lastEventId(undefined, '77'), 77)
    assert.equal(lastEventId('12a', null), null)
    assert.equal(lastEventId(undefined, null), null)
  })
})

describe('GET /v1/my/live', () => {
  const CUSTOMER = { email: 'live@example.com', password: 'Live-customer-pass-2026!' }
  let app: Running
  let customer: User

  beforeEach(async () => {
    app = await startApp()
    customer = await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Live' })
  })

  afterEach(async () => {
    await app.close()
  })

  test('is for someone signed in, from the site (with its CORS answer)', async () => {
    const out = await call(app.base, 'GET', '/v1/my/live')
    assert.equal(out.status, 401)
    const cookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const response = await fetch(`${app.base}/v1/my/live`, { headers: { cookie, origin: SITE } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), SITE)
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    const events = await readEvents(response, (list) => list.length >= 1)
    assert.equal(events[0]?.event, 'hello')
  })

  test('a notice kept for the person comes at once; one about a plan also asks for the account', async () => {
    const cookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const response = await fetch(`${app.base}/v1/my/live`, { headers: { cookie, origin: SITE } })
    setTimeout(() => {
      void app.store.createNotice(notice(customer, 'message'))
      void app.store.createNotice(notice(customer, 'plan_active'))
    }, 50)
    const events = await readEvents(response, (list) => list.filter((e) => e.event !== 'hello').length >= 3)
    assert.deepEqual(
      events.map((e) => e.event),
      ['hello', 'notices', 'notices', 'account'],
    )
    // The notice itself is kept as before.
    assert.equal((await app.store.listNotices({ limit: 10, userId: customer.id })).length, 2)
  })

  test('a notice to everyone reaches every open app', async () => {
    await addUser(app.store, { email: 'other@example.com', password: 'Other-customer-pass-2026!', role: 'user', name: 'Other' })
    const mine = await fetch(`${app.base}/v1/my/live`, { headers: { cookie: await signIn(app.base, CUSTOMER.email, CUSTOMER.password), origin: SITE } })
    const theirs = await fetch(`${app.base}/v1/my/live`, { headers: { cookie: await signIn(app.base, 'other@example.com', 'Other-customer-pass-2026!'), origin: SITE } })
    setTimeout(() => void app.store.createNotice({ ...notice(customer, 'message', null), audience: 'all', userId: null }), 50)
    const [a, b] = await Promise.all([readEvents(mine, (list) => list.length >= 2), readEvents(theirs, (list) => list.length >= 2)])
    assert.deepEqual(
      a.map((e) => e.event),
      ['hello', 'notices'],
    )
    assert.deepEqual(
      b.map((e) => e.event),
      ['hello', 'notices'],
    )
  })
})
