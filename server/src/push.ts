import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto'
import { HttpError, RateLimiter, readJson } from './http.ts'
import { asObject, HOUR, type Kit, onlyFields, signedIn } from './kit.ts'
import type { Logger } from './log.ts'
import { type PushKind, pushWords } from './push-words.ts'
import type { Store } from './store.ts'
import { type Notice, PUSH_LANGS, type PushKeys, type PushLang, type PushSubscription } from './types.ts'

/*
 * Notifications on customers' devices (Web Push), for the plan's three notices only: it is active, it ends in
 * 5 days, it has ended. Each comes to the bell as before; on the devices whose owner turned notifications on
 * (the bell's switch), it also shows as a notification, in the app's language there.
 *
 * Standard Web Push, with Node's own crypto (no package): the server signs each message with its key pair
 * (VAPID, RFC 8292), made once and kept in the database, and encrypts what it says for that one browser
 * (aes128gcm, RFC 8291), so the push service in between (Google's, Apple's, Mozilla's, Microsoft's) carries it
 * without reading it. A subscription belongs to the signed-in device it was made on: once that device signs out,
 * or its session ends, nothing more goes to it, and a browser the push service no longer knows is forgotten.
 */

export const PUSH_KINDS: readonly PushKind[] = ['plan_active', 'plan_ending', 'plan_ended', 'weekly_offer']
export const isPushKind = (kind: string): kind is PushKind => (PUSH_KINDS as readonly string[]).includes(kind)

/** Where each notification leads in the app, how long the push service keeps it for a device that is off, how urgent. */
const DELIVERY: Record<PushKind, { url: string; ttl: number; urgency: 'normal' | 'high' }> = {
  plan_active: { url: '/home', ttl: 24 * 60 * 60, urgency: 'normal' },
  plan_ending: { url: '/plans', ttl: 2 * 24 * 60 * 60, urgency: 'normal' },
  plan_ended: { url: '/plans', ttl: 24 * 60 * 60, urgency: 'high' },
  // The weekly offer: kept for a device that is off while the offer lasts (48 hours).
  weekly_offer: { url: '/plans', ttl: 48 * 60 * 60, urgency: 'normal' },
}

/** The push services browsers use; nothing else is ever sent to (an endpoint is the browser's word). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/]
const ENDPOINT_MAX = 1024
/** Browsers kept per account: past it, the one used longest ago goes. */
const DEVICES_MAX = 20
const BODY_LIMIT = 4 * 1024

export function pushEndpointOk(endpoint: string): boolean {
  if (endpoint.length > ENDPOINT_MAX) return false
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && PUSH_HOSTS.some((host) => host.test(url.hostname))
  } catch {
    return false
  }
}

const base64url = (data: Uint8Array) => Buffer.from(data).toString('base64url')

/** A new key pair for signing push messages: the public key as browsers take it, the private one as PEM. */
export function makePushKeys(now: Date): PushKeys {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x as string, 'base64url'), Buffer.from(jwk.y as string, 'base64url')])
  return { publicKey: base64url(point), privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), createdAt: now }
}

/** The Authorization header for one push service (VAPID): a JWT for its origin, signed with ES256, and the key. */
export function vapidAuthorization(endpoint: string, keys: PushKeys, subject: string, now: Date, validSeconds = 60 * 60): string {
  const header = base64url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64url(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + validSeconds, sub: subject })))
  const unsigned = `${header}.${claims}`
  const signature = sign('sha256', Buffer.from(unsigned), { key: createPrivateKey(keys.privateKey), dsaEncoding: 'ieee-p1363' })
  return `vapid t=${unsigned}.${base64url(signature)}, k=${keys.publicKey}`
}

/**
 * What one browser can read, encrypted for it (RFC 8291, content coding aes128gcm, RFC 8188): one record, a key
 * of our own made for this message. `fixed` (the tests): the salt and that key, as the RFC's own example has them.
 */
export function encryptPush(plaintext: Buffer, p256dh: string, auth: string, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const browserKey = Buffer.from(p256dh, 'base64url')
  const authSecret = Buffer.from(auth, 'base64url')
  const ecdh = createECDH('prime256v1')
  if (fixed) ecdh.setPrivateKey(fixed.privateKey)
  else ecdh.generateKeys()
  const serverKey = ecdh.getPublicKey()
  const shared = ecdh.computeSecret(browserKey)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, serverKey])
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32))
  const salt = fixed?.salt ?? randomBytes(16)
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  // The last (and only) record ends with the delimiter 2.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const head = Buffer.alloc(21)
  salt.copy(head, 0)
  head.writeUInt32BE(4096, 16)
  head.writeUInt8(serverKey.length, 20)
  return Buffer.concat([head, serverKey, sealed])
}

/** Sends one request to a push service (the tests pass a stand-in). */
export type PushPost = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: Buffer }) => Promise<{ status: number }>

const realPost: PushPost = async (url, init) => {
  const response = await fetch(url, { ...init, body: new Uint8Array(init.body), signal: AbortSignal.timeout(10_000) })
  await response.body?.cancel().catch(() => undefined)
  return { status: response.status }
}

export interface Pusher {
  /** The public key browsers subscribe with (made and kept the first time it is needed). */
  publicKey(): Promise<string>
  /** One of the plan's notices, on its owner's devices that asked for notifications; how many took it. Never throws. */
  notify(notice: Notice): Promise<number>
}

export interface PusherOptions {
  store: Store
  log: Logger
  now: () => Date
  /** Who sends (VAPID's `sub`): the site's address. */
  subject: string
  post?: PushPost
}

export function createPusher({ store, log, now, subject, post = realPost }: PusherOptions): Pusher {
  let keys: Promise<PushKeys> | null = null
  const loadKeys = (): Promise<PushKeys> => {
    if (!keys) {
      const loading = (async () => (await store.getPushKeys()) ?? (await store.savePushKeys(makePushKeys(now()))))()
      // Not reached (the database down): asked again next time.
      loading.catch(() => {
        if (keys === loading) keys = null
      })
      keys = loading
    }
    return keys
  }

  /** The device's session still runs (signed in, not expired, the same account): otherwise its subscription goes. */
  async function stillSignedIn(subscription: PushSubscription, at: Date): Promise<boolean> {
    const session = await store.findSession(subscription.sessionId)
    return Boolean(session && session.userId === subscription.userId && session.expiresAt > at)
  }

  return {
    async publicKey() {
      return (await loadKeys()).publicKey
    },

    async notify(notice) {
      if (notice.audience !== 'user' || !notice.userId || !isPushKind(notice.kind)) return 0
      const kind = notice.kind
      try {
        const subscriptions = await store.listPushSubscriptions(notice.userId)
        if (subscriptions.length === 0) return 0
        const signing = await loadKeys()
        const at = now()
        const delivery = DELIVERY[kind]
        let sent = 0
        for (const subscription of subscriptions) {
          if (!(await stillSignedIn(subscription, at))) {
            await store.deletePushSubscription(subscription.endpoint)
            continue
          }
          if (!pushEndpointOk(subscription.endpoint)) continue
          const words = pushWords(kind, notice.data, subscription.lang, notice.createdAt)
          // One notification per page and kind of news: a newer one about the plan replaces the last, and an
          // offer never hides news about the plan.
          const tag = `${kind === 'weekly_offer' ? 'offer' : 'plan'}-${notice.pageId ?? 'all'}`
          const payload = { ...words, url: delivery.url, page: notice.pageId, tag, lang: subscription.lang, dir: subscription.lang === 'en' ? 'ltr' : 'rtl' }
          const host = new URL(subscription.endpoint).hostname
          try {
            const { status } = await post(subscription.endpoint, {
              method: 'POST',
              headers: {
                Authorization: vapidAuthorization(subscription.endpoint, signing, subject, at),
                'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream',
                TTL: String(delivery.ttl),
                Urgency: delivery.urgency,
              },
              body: encryptPush(Buffer.from(JSON.stringify(payload)), subscription.p256dh, subscription.auth),
            })
            if (status >= 200 && status < 300) sent += 1
            // The browser unsubscribed, or the push service dropped it: forgotten.
            else if (status === 404 || status === 410) await store.deletePushSubscription(subscription.endpoint)
            else log.warn('push.refused', { kind, host, status })
          } catch (error) {
            log.warn('push.failed', { kind, host, error })
          }
        }
        if (sent > 0) log.info('push.sent', { kind, devices: sent })
        return sent
      } catch (error) {
        log.error('push.error', { kind, error })
        return 0
      }
    },
  }
}

/**
 * The app's side: the public key to subscribe with, and this device's subscription kept (turned on, or the
 * app's language changed) or dropped (turned off).
 */
export function pushRoutes(kit: Kit, pusher: Pusher): void {
  const { store, route } = kit
  const changesPerHour = new RateLimiter(30, HOUR)

  route('GET', '/v1/push/key', 'customer', async () => ({ status: 200, body: { publicKey: await pusher.publicKey() } }))

  route('PUT', '/v1/my/push', 'customer', async (context) => {
    const { user, session } = signedIn(context)
    if (!changesPerHour.hit(user.id).ok) throw new HttpError(429, 'too_many_requests')
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['endpoint', 'keys', 'lang'])
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
    if (!pushEndpointOk(endpoint)) throw new HttpError(400, 'invalid', { field: 'endpoint' })
    const keys = asObject(body.keys)
    onlyFields(keys, ['p256dh', 'auth'])
    const p256dh = typeof keys.p256dh === 'string' ? Buffer.from(keys.p256dh, 'base64url') : Buffer.alloc(0)
    const auth = typeof keys.auth === 'string' ? Buffer.from(keys.auth, 'base64url') : Buffer.alloc(0)
    if (p256dh.length !== 65 || p256dh[0] !== 4) throw new HttpError(400, 'invalid', { field: 'keys.p256dh' })
    if (auth.length !== 16) throw new HttpError(400, 'invalid', { field: 'keys.auth' })
    const lang = typeof body.lang === 'string' && (PUSH_LANGS as readonly string[]).includes(body.lang) ? (body.lang as PushLang) : null
    if (!lang) throw new HttpError(400, 'invalid', { field: 'lang' })
    const mine = await store.listPushSubscriptions(user.id)
    const kept = mine.find((item) => item.endpoint === endpoint)
    if (!kept && mine.length >= DEVICES_MAX) {
      const oldest = [...mine].sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())[0]
      if (oldest) await store.deletePushSubscription(oldest.endpoint)
    }
    await store.savePushSubscription({
      endpoint,
      userId: user.id,
      sessionId: session.id,
      p256dh: base64url(p256dh),
      auth: base64url(auth),
      lang,
      createdAt: kept?.createdAt ?? context.now,
      updatedAt: context.now,
    })
    return { status: 204 }
  })

  route('DELETE', '/v1/my/push', 'customer', async (context) => {
    const { user } = signedIn(context)
    if (!changesPerHour.hit(user.id).ok) throw new HttpError(429, 'too_many_requests')
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['endpoint'])
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
    // Only this account's: another's is left as it is (and answers the same).
    if ((await store.listPushSubscriptions(user.id)).some((item) => item.endpoint === endpoint)) await store.deletePushSubscription(endpoint)
    return { status: 204 }
  })
}
