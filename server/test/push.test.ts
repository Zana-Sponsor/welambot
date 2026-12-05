import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createPrivateKey, createPublicKey, type ECDH, hkdfSync, randomBytes, verify } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { encryptPush, makePushKeys, pushEndpointOk, vapidAuthorization } from '../src/push.ts'
import { daysBefore, pushWords, whenText } from '../src/push-words.ts'
import { newId } from '../src/security.ts'
import type { Page, PagePlan } from '../src/types.ts'
import { addUser, call, type Running, SITE, signIn, startApp } from './helpers.ts'

const DAY = 24 * 60 * 60 * 1000
const FCM = 'https://fcm.googleapis.com/fcm/send/'

/** What a browser does with a message: decrypts it with its own key and secret (RFC 8291), padding off. */
function decrypt(body: Buffer, browser: ECDH, auth: Buffer): string {
  const salt = body.subarray(0, 16)
  assert.equal(body.readUInt32BE(16), 4096, 'record size')
  const idLength = body[20] ?? 0
  const serverKey = body.subarray(21, 21 + idLength)
  const sealed = body.subarray(21 + idLength)
  const shared = browser.computeSecret(serverKey)
  const ikm = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), serverKey]), 32))
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const decipher = createDecipheriv('aes-128-gcm', key, nonce)
  decipher.setAuthTag(sealed.subarray(sealed.length - 16))
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()])
  let end = plain.length - 1
  while (end > 0 && plain[end] === 0) end -= 1
  assert.equal(plain[end], 2, 'the last record’s delimiter')
  return plain.subarray(0, end).toString()
}

describe('Web Push, by the standards', () => {
  test('encryption gives exactly the message of RFC 8291’s own example', () => {
    const plaintext = Buffer.from('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24', 'base64url')
    assert.equal(plaintext.toString(), 'When I grow up, I want to be a watermelon')
    const body = encryptPush(plaintext, 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', {
      salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
      privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'),
    })
    assert.equal(
      body.toString('base64url'),
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    )
  })

  test('a browser decrypts what is sent to it; every message has its own key and salt', () => {
    const browser = createECDH('prime256v1')
    browser.generateKeys()
    const auth = randomBytes(16)
    const one = encryptPush(Buffer.from('{"title":"سڵاو"}'), browser.getPublicKey().toString('base64url'), auth.toString('base64url'))
    const two = encryptPush(Buffer.from('{"title":"سڵاو"}'), browser.getPublicKey().toString('base64url'), auth.toString('base64url'))
    assert.equal(decrypt(one, browser, auth), '{"title":"سڵاو"}')
    assert.notDeepEqual(one.subarray(0, 86), two.subarray(0, 86))
  })

  test('the signature (VAPID): a JWT for the push service’s origin, signed with the server’s key, and that key', () => {
    const now = new Date('2026-12-05T15:00:00Z')
    const keys = makePushKeys(now)
    const point = Buffer.from(keys.publicKey, 'base64url')
    assert.equal(point.length, 65)
    assert.equal(point[0], 4)
    assert.equal(createPrivateKey(keys.privateKey).asymmetricKeyType, 'ec')
    const header = vapidAuthorization(`${FCM}abc`, keys, SITE, now)
    const [, token = '', key = ''] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? []
    assert.equal(key, keys.publicKey)
    const [head = '', claims = '', signature = ''] = token.split('.')
    assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url').toString()), { typ: 'JWT', alg: 'ES256' })
    const body = JSON.parse(Buffer.from(claims, 'base64url').toString())
    assert.equal(body.aud, 'https://fcm.googleapis.com')
    assert.equal(body.sub, SITE)
    assert.ok(body.exp > now.getTime() / 1000 && body.exp <= now.getTime() / 1000 + 24 * 60 * 60, 'under a day (RFC 8292)')
    const publicKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' })
    assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')))
  })

  test('only the push services browsers use are ever sent to', () => {
    for (const ok of [`${FCM}x`, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/QOx', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(pushEndpointOk(ok), ok)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/push', 'https://127.0.0.1/x', 'https://localhost/x', 'https://a:b@fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'not a url', `${FCM}${'x'.repeat(1100)}`])
      assert.equal(pushEndpointOk(bad), false, bad)
  })
})

describe('the words of a notification', () => {
  // 11:30 UTC is half past two in Erbil.
  const ends = '2026-12-10T11:30:00.000Z'

  test('the date and time in Erbil, as the app writes them, in each language', () => {
    assert.equal(whenText('ckb', new Date(ends)), '10ی کانوونی یەکەمی 2026، کاتژمێر 14:30')
    assert.equal(whenText('ar', new Date(ends)), '10 ديسمبر 2026، الساعة 14:30')
    assert.equal(whenText('en', new Date(ends)), '10 Dec 2026 at 14:30')
    // Late in the evening in UTC is the next morning in Erbil.
    assert.equal(whenText('en', new Date('2026-12-31T22:05:00Z')), '1 Jan 2027 at 01:05')
  })

  test('5 days left, active, ended: the title and the sentence the bell shows', () => {
    const sent = new Date(Date.parse(ends) - 5 * DAY + 60_000)
    assert.equal(daysBefore(new Date(ends), sent), 5)
    assert.deepEqual(pushWords('plan_ending', { packageId: 'basic', endsAt: ends, pageName: 'WelamBot' }, 'ckb', sent), {
      title: 'پلانی ⁨WelamBot⁩ 5 ڕۆژی ماوە',
      body: 'کارایە تا 10ی کانوونی یەکەمی 2026، کاتژمێر 14:30.',
    })
    assert.deepEqual(pushWords('plan_ending', { endsAt: ends, pageName: 'Shop' }, 'en', sent), { title: '⁨Shop⁩: plan ends in 5 days', body: 'Valid until 10 Dec 2026 at 14:30.' })
    assert.equal(pushWords('plan_ending', { endsAt: ends, pageName: 'Shop' }, 'ar', sent).title, 'تنتهي خطة ⁨Shop⁩ خلال 5 أيام')
    assert.deepEqual(pushWords('plan_active', { packageId: 'pro3', endsAt: ends, pageName: 'WelamBot' }, 'ckb', sent), {
      title: 'پلانەکەت چالاک کرا',
      body: 'پلانی سێ مانگ بۆ ⁨WelamBot⁩ چالاک کرا و تا 10ی کانوونی یەکەمی 2026، کاتژمێر 14:30 بەردەوام دەبێت.',
    })
    assert.deepEqual(pushWords('plan_ended', { packageId: 'basic', posts: 3, pageName: 'WelamBot' }, 'en', sent), {
      title: 'Your plan has ended',
      body: 'The plan for ⁨WelamBot⁩ has ended and replies stopped on 3 posts; subscribe to a plan to continue.',
    })
  })
})

describe('notifications on devices', () => {
  let app: Running
  let sent: { url: string; headers: Record<string, string>; body: Buffer }[]
  let answer: number
  const browser = createECDH('prime256v1')
  browser.generateKeys()
  const auth = randomBytes(16)
  const subscription = (endpoint = `${FCM}device-1`, lang = 'ckb') => ({ endpoint, keys: { p256dh: browser.getPublicKey().toString('base64url'), auth: auth.toString('base64url') }, lang })
  const CUSTOMER = { email: 'shilan@example.com', password: 'Customer-pass-2026!' }

  beforeEach(async () => {
    sent = []
    answer = 201
    app = await startApp({
      pushPost: async (url, init) => {
        sent.push({ url, headers: init.headers, body: init.body })
        return { status: answer }
      },
    })
  })
  afterEach(async () => {
    await app.close()
  })

  /** A customer signed in, with a page whose plan began `began` days ago and ends `left` days from now. */
  async function customerWithPlan(began: number, left: number) {
    const user = await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Shilan' })
    const cookie = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    const now = app.clock.now()
    const plan: PagePlan = { packageId: 'basic', postLimit: 1_000_000, startsAt: new Date(now.getTime() - began * DAY), endsAt: new Date(now.getTime() + left * DAY), orderId: null, source: 'admin', closedAt: null }
    const page: Page = { id: newId('pag'), ownerId: user.id, platform: 'facebook', externalId: null, name: 'WelamBot', url: null, status: 'active', plan, freeTrialAt: null, createdAt: now, updatedAt: now }
    await app.store.createPage(page)
    return { user, cookie, page }
  }
  /** The notifications go out in the background: a moment for them. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

  test('the key to subscribe with is made once and kept; a device turns notifications on and off', async () => {
    const { user, cookie } = await customerWithPlan(10, 20)
    const key = await call(app.base, 'GET', '/v1/push/key', { cookie })
    assert.equal(key.status, 200)
    assert.equal(Buffer.from(key.body.publicKey, 'base64url').length, 65)
    assert.equal((await call(app.base, 'GET', '/v1/push/key', { cookie })).body.publicKey, key.body.publicKey, 'the same key')
    assert.equal((await call(app.base, 'GET', '/v1/push/key')).status, 401, 'signed in only')
    assert.equal((await call(app.base, 'PUT', '/v1/my/push', { cookie, body: subscription() })).status, 204)
    const [kept] = await app.store.listPushSubscriptions(user.id)
    assert.equal(kept?.lang, 'ckb')
    // The app's language changed on the device: the same subscription, its words now English.
    assert.equal((await call(app.base, 'PUT', '/v1/my/push', { cookie, body: subscription(undefined, 'en') })).status, 204)
    assert.deepEqual((await app.store.listPushSubscriptions(user.id)).map((item) => item.lang), ['en'])
    assert.equal((await call(app.base, 'DELETE', '/v1/my/push', { cookie, body: { endpoint: `${FCM}device-1` } })).status, 204)
    assert.equal((await app.store.listPushSubscriptions(user.id)).length, 0)
  })

  test('what a device sends is checked: a push service’s address, the browser’s keys, a language', async () => {
    const { cookie } = await customerWithPlan(10, 20)
    const bad = async (body: unknown) => (await call(app.base, 'PUT', '/v1/my/push', { cookie, body })).body.field
    assert.equal(await bad({ ...subscription(), endpoint: 'https://evil.example/collect' }), 'endpoint')
    assert.equal(await bad({ ...subscription(), endpoint: 'http://127.0.0.1:27017/' }), 'endpoint')
    assert.equal(await bad({ ...subscription(), keys: { p256dh: randomBytes(64).toString('base64url'), auth: auth.toString('base64url') } }), 'keys.p256dh')
    assert.equal(await bad({ ...subscription(), keys: { p256dh: browser.getPublicKey().toString('base64url'), auth: 'short' } }), 'keys.auth')
    assert.equal(await bad({ ...subscription(), lang: 'fr' }), 'lang')
    assert.equal((await call(app.base, 'PUT', '/v1/my/push', { cookie, body: { ...subscription(), extra: 1 } })).body.error, 'unknown_field')
  })

  test('5 days left: the bell and the device are told once, with the end’s date and time; the device decrypts it', async () => {
    const { user, cookie, page } = await customerWithPlan(25, 5.5)
    await call(app.base, 'PUT', '/v1/my/push', { cookie, body: subscription() })
    assert.equal((await app.app.sweep.run()).reminded, 0, 'five and a half days: not yet')
    app.clock.advance(DAY)
    assert.equal((await app.app.sweep.run()).reminded, 1)
    await settle()
    const notices = (await app.store.listNotices({ limit: 10, userId: user.id })).filter((notice) => notice.kind === 'plan_ending')
    assert.equal(notices.length, 1)
    assert.equal(notices[0]?.data.endsAt, page.plan?.endsAt.toISOString())
    assert.equal(notices[0]?.data.days, 5)
    assert.equal(sent.length, 1)
    const [message] = sent
    assert.equal(message?.url, `${FCM}device-1`)
    assert.equal(message?.headers['Content-Encoding'], 'aes128gcm')
    assert.equal(message?.headers.TTL, String(2 * 24 * 60 * 60))
    assert.match(message?.headers.Authorization ?? '', /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/)
    const payload = JSON.parse(decrypt(message?.body ?? Buffer.alloc(0), browser, auth))
    // 2026-11-28 10:00 UTC + 5.5 days = 3 December, 22:00 UTC: 4 December at 01:00 in Erbil.
    assert.deepEqual(payload, {
      title: 'پلانی ⁨WelamBot⁩ 5 ڕۆژی ماوە',
      body: 'کارایە تا 4ی کانوونی یەکەمی 2026، کاتژمێر 01:00.',
      url: '/plans',
      page: page.id,
      tag: `plan-${page.id}`,
      lang: 'ckb',
      dir: 'rtl',
    })
    assert.equal((await app.app.sweep.run()).reminded, 0, 'once')
    // Renewed: told again when the new end is 5 days away.
    const renewed = await app.store.findPage(page.id)
    await app.store.updatePage(page.id, { plan: { ...(renewed?.plan as PagePlan), endsAt: new Date((renewed?.plan?.endsAt.getTime() ?? 0) + 30 * DAY) } }, app.clock.now())
    assert.equal((await app.app.sweep.run()).reminded, 0)
    app.clock.advance(30 * DAY)
    assert.equal((await app.app.sweep.run()).reminded, 1)
  })

  test('a plan given for 5 days or fewer is not reminded (its notice that it is active said when it ends)', async () => {
    const { user } = await customerWithPlan(0, 3)
    assert.equal((await app.app.sweep.run()).reminded, 0)
    assert.equal((await app.store.listNotices({ limit: 10, userId: user.id })).length, 0)
    assert.equal((await app.app.sweep.run()).reminded, 0, 'and not asked again')
  })

  test('the plan ends: its devices are told at once (urgent); other notices (an admin’s message) are not pushed', async () => {
    const { user, cookie, page } = await customerWithPlan(29, 0.5)
    await call(app.base, 'PUT', '/v1/my/push', { cookie, body: subscription(undefined, 'en') })
    await app.app.sweep.run()
    await settle()
    sent.length = 0
    app.clock.advance(DAY)
    assert.equal((await app.app.sweep.run()).closed, 1)
    await settle()
    assert.equal(sent.length, 1)
    assert.equal(sent[0]?.headers.Urgency, 'high')
    const payload = JSON.parse(decrypt(sent[0]?.body ?? Buffer.alloc(0), browser, auth))
    assert.equal(payload.title, 'Your plan has ended')
    assert.equal(payload.url, '/plans')
    assert.equal(payload.page, page.id)
    await app.store.createNotice({ id: newId('ntc'), audience: 'user', userId: user.id, kind: 'message', pageId: null, data: {}, title: 'Hello', body: 'Hi', createdAt: app.clock.now(), createdBy: 'admin' })
    await settle()
    assert.equal(sent.length, 1, 'only the plan’s notices')
  })

  test('a device that signed out gets nothing more, and is forgotten; so is one the push service no longer knows', async () => {
    const { user, cookie } = await customerWithPlan(25, 5.5)
    await call(app.base, 'PUT', '/v1/my/push', { cookie, body: subscription() })
    assert.equal((await call(app.base, 'POST', '/v1/auth/logout', { cookie })).status, 204)
    app.clock.advance(DAY)
    assert.equal((await app.app.sweep.run()).reminded, 1, 'the bell is still told')
    await settle()
    assert.equal(sent.length, 0)
    assert.equal((await app.store.listPushSubscriptions(user.id)).length, 0)

    const again = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    await call(app.base, 'PUT', '/v1/my/push', { cookie: again, body: subscription(`${FCM}device-2`) })
    answer = 410
    await app.store.createNotice({ id: newId('ntc'), audience: 'user', userId: user.id, kind: 'plan_active', pageId: null, data: { packageId: 'basic', endsAt: new Date(app.clock.now().getTime() + 30 * DAY).toISOString(), pageName: 'WelamBot' }, title: 't', body: 'b', createdAt: app.clock.now(), createdBy: 'system' })
    await settle()
    assert.equal(sent.length, 1)
    assert.equal((await app.store.listPushSubscriptions(user.id)).length, 0, 'gone (410): forgotten')
  })
})
