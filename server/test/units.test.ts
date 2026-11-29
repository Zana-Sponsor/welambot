import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { loadConfig } from '../src/config.ts'
import { deviceOf, maskIp, publicDeviceId, whatsappNumber } from '../src/devices.ts'
import { createWhatsApp, sendToAll, whatsappConfig } from '../src/whatsapp.ts'
import { RateLimiter } from '../src/http.ts'
import { KeyedLock } from '../src/kit.ts'
import { checkPackageChange, startingPackages } from '../src/packages.ts'
import { currentPrice, daysLeft, grantPlan, planAfterRefund } from '../src/plans.ts'
import { BusyError, Gate, hashPassword, needsRehash, newToken, normaliseEmail, passwordProblem, tokenId, verifyPassword } from '../src/security.ts'
import { addMonths, erbilDay, startOfErbilDay, startOfErbilMonth } from '../src/time.ts'
import { COST } from './helpers.ts'

const now = new Date('2026-11-28T10:00:00Z')
const [free, basic, pro] = startingPackages(now)

describe('passwords', () => {
  test('hash and check; the same password hashes differently each time', async () => {
    const a = await hashPassword('correct horse battery', COST)
    const b = await hashPassword('correct horse battery', COST)
    assert.notEqual(a, b)
    assert.match(a, /^scrypt\$10\$8\$1\$[\w-]{22}\$[\w-]{86}$/)
    assert.equal(await verifyPassword('correct horse battery', a), true)
    assert.equal(await verifyPassword('correct horse batterz', a), false)
    assert.equal(await verifyPassword('anything', 'not-a-hash'), false)
  })

  test('weaker hashes are made again at the next sign-in', async () => {
    const weak = await hashPassword('correct horse battery', COST)
    assert.equal(needsRehash(weak, 17), true)
    assert.equal(needsRehash(weak, COST), false)
  })

  test('rules for new passwords', () => {
    assert.equal(passwordProblem('short', null), 'password_too_short')
    assert.equal(passwordProblem('aaaaaaaaaaaaaaa', null), 'password_too_simple')
    assert.equal(passwordProblem('Zana.Admin.Welambot', 'zana.admin.welambot@gmail.com'), 'password_is_email')
    assert.equal(passwordProblem('Strong-admin-pass-2026', 'admin@welambot.com'), null)
  })
})

describe('tokens and e-mails', () => {
  test('tokens are long and random; only their hash is stored', () => {
    const token = newToken()
    assert.equal(token.length, 43)
    assert.notEqual(token, newToken())
    assert.match(tokenId(token), /^[0-9a-f]{64}$/)
  })

  test('e-mails are trimmed and lower-cased; junk is refused', () => {
    assert.equal(normaliseEmail('  Zana@Welambot.COM '), 'zana@welambot.com')
    assert.equal(normaliseEmail('not an email'), null)
    assert.equal(normaliseEmail(42), null)
  })
})

describe('package rules', () => {
  test('only what changes is returned', () => {
    assert.deepEqual(checkPackageChange(basic!, { price: 15000, postLimit: 60 }, now), { ok: true, changes: { postLimit: 60 } })
  })

  test('numbers must be whole and in range', () => {
    assert.deepEqual(checkPackageChange(basic!, { price: 15000.5 }, now), { ok: false, error: 'invalid', field: 'price' })
    assert.deepEqual(checkPackageChange(basic!, { months: 0 }, now), { ok: false, error: 'invalid', field: 'months' })
    assert.deepEqual(checkPackageChange(basic!, { postLimit: '50' }, now), { ok: false, error: 'invalid', field: 'postLimit' })
    assert.deepEqual(checkPackageChange(basic!, { price: 0 }, now), { ok: false, error: 'invalid', field: 'price' })
  })

  test('an offer is below the price, also when the price drops under it', () => {
    const offer = checkPackageChange(basic!, { salePrice: 12000 }, now)
    assert.equal(offer.ok, true)
    const withOffer = { ...basic!, salePrice: 12000 }
    assert.deepEqual(checkPackageChange(withOffer, { price: 11000 }, now), { ok: false, error: 'sale_too_high', field: 'salePrice' })
  })

  test('turning an offer off clears its end date', () => {
    const withOffer = { ...basic!, salePrice: 12000, saleEndsAt: new Date('2026-12-31T00:00:00Z') }
    assert.deepEqual(checkPackageChange(withOffer, { salePrice: null }, now), { ok: true, changes: { salePrice: null, saleEndsAt: null } })
  })

  test('end dates: ISO, and not years ahead', () => {
    assert.equal(checkPackageChange(basic!, { salePrice: 1, saleEndsAt: '31/12/2026' }, now).ok, false)
    assert.equal(checkPackageChange(basic!, { salePrice: 1, saleEndsAt: '2030-01-01T00:00:00Z' }, now).ok, false)
  })

  test('the free month: free, no offer, never recommended', () => {
    assert.equal(checkPackageChange(free!, { salePrice: 0 }, now).ok, false)
    assert.equal(checkPackageChange(free!, { recommended: true }, now).ok, false)
    assert.deepEqual(checkPackageChange(free!, { postLimit: 12 }, now), { ok: true, changes: { postLimit: 12 } })
  })

  test('unknown fields and non-objects are refused', () => {
    assert.deepEqual(checkPackageChange(pro!, { id: 'free' }, now), { ok: false, error: 'unknown_field', field: 'id' })
    assert.deepEqual(checkPackageChange(pro!, [1], now), { ok: false, error: 'bad_body' })
  })
})

describe('settings', () => {
  test('a database address is required; safe defaults otherwise', () => {
    assert.throws(() => loadConfig({}), /MONGO_URL/)
    const config = loadConfig({ MONGO_URL: 'mongodb://u:p@mongo:27017/welambot' })
    assert.equal(config.cookieSecure, true)
    assert.equal(config.trustProxy, false)
    assert.equal(config.passwordCost, 17)
    assert.deepEqual(config.corsOrigins, ['https://welambot.com', 'https://www.welambot.com'])
    assert.throws(() => loadConfig({ MONGO_URL: 'mongodb://x', PASSWORD_COST: '12' }), /PASSWORD_COST/)
    assert.throws(() => loadConfig({ MONGO_URL: 'mongodb://x', CORS_ORIGINS: 'javascript:alert(1)' }), /CORS_ORIGINS/)
  })
})

describe('dates in Erbil time', () => {
  test('days start at midnight in Erbil (UTC+3); months keep their day, or the last one', () => {
    assert.equal(erbilDay(new Date('2026-11-28T20:59:59Z')), '2026-11-28')
    assert.equal(erbilDay(new Date('2026-11-28T21:00:00Z')), '2026-11-29')
    assert.equal(startOfErbilDay(new Date('2026-11-28T22:00:00Z')).toISOString(), '2026-11-28T21:00:00.000Z')
    assert.equal(startOfErbilMonth(new Date('2026-11-30T22:00:00Z')).toISOString(), '2026-11-30T21:00:00.000Z')
    assert.equal(addMonths(new Date('2026-01-31T10:00:00Z'), 1).toISOString(), '2026-02-28T10:00:00.000Z')
    assert.equal(addMonths(new Date('2026-03-31T10:00:00Z'), -1).toISOString(), '2026-02-28T10:00:00.000Z')
    assert.equal(addMonths(new Date('2026-11-28T10:00:00Z'), 3).toISOString(), '2027-02-28T10:00:00.000Z')
  })
})

describe('plans', () => {
  test('the offer price counts while the offer runs', () => {
    assert.equal(currentPrice(basic as never, now), 15000)
    assert.equal(currentPrice({ ...(basic as object), salePrice: 9000, saleEndsAt: null } as never, now), 9000)
    assert.equal(currentPrice({ ...(basic as object), salePrice: 9000, saleEndsAt: new Date('2026-11-01T00:00:00Z') } as never, now), 15000)
  })

  test('the same package adds to a running plan; anything else starts now', () => {
    const grant = { pkg: pro as never, months: 1, source: 'admin' as const, orderId: null, now }
    const first = grantPlan(null, grant)
    assert.equal(first.endsAt.toISOString(), '2026-12-28T10:00:00.000Z')
    const more = grantPlan(first, grant)
    assert.equal(more.startsAt.toISOString(), first.startsAt.toISOString())
    assert.equal(more.endsAt.toISOString(), '2027-01-28T10:00:00.000Z')
    const other = grantPlan(more, { ...grant, pkg: basic as never })
    assert.equal(other.endsAt.toISOString(), '2026-12-28T10:00:00.000Z')
    const later = new Date('2027-03-01T00:00:00Z')
    const expired = grantPlan(first, { ...grant, now: later })
    assert.equal(expired.startsAt.toISOString(), later.toISOString())
    assert.equal(daysLeft(first, now), 30)
    assert.equal(daysLeft(first, later), 0)
  })

  test('a refund takes its months off; nothing left removes the plan; another package is not touched', () => {
    const plan = grantPlan(null, { pkg: pro as never, months: 2, source: 'order', orderId: 'ord_1', now })
    const after = planAfterRefund(plan, { packageId: 'pro', months: 1 }, now)
    assert.ok(after && after !== 'unchanged')
    assert.equal(after.endsAt.toISOString(), '2026-12-28T10:00:00.000Z')
    assert.equal(planAfterRefund(plan, { packageId: 'pro', months: 2 }, now), null)
    assert.equal(planAfterRefund(plan, { packageId: 'basic', months: 1 }, now), 'unchanged')
    assert.equal(planAfterRefund(null, { packageId: 'pro', months: 1 }, now), 'unchanged')
  })
})

describe('one change at a time', () => {
  test('work for the same key waits its turn; other keys do not wait; a failure does not block the next', async () => {
    const lock = new KeyedLock()
    const order: string[] = []
    const slow = (label: string, ms: number) => async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
      order.push(label)
      return label
    }
    const failing = lock.run('a', async () => {
      throw new Error('no')
    })
    await Promise.all([lock.run('a', slow('a1', 20)), lock.run('a', slow('a2', 1)), lock.run('b', slow('b1', 5)), failing.catch(() => 'failed')])
    assert.deepEqual(order, ['b1', 'a1', 'a2'])
    assert.equal(await lock.runBoth('x', 'y', async () => 'both'), 'both')
  })
})

describe('the hashing gate', () => {
  test('a few at a time, a bounded line, the rest turned away at once; turns pass straight on', async () => {
    const gate = new Gate(2, 2)
    let running = 0
    let most = 0
    const job = () =>
      gate.run(async () => {
        running += 1
        most = Math.max(most, running)
        await new Promise((resolve) => setTimeout(resolve, 15))
        running -= 1
        return 'done'
      })
    const accepted = [job(), job(), job(), job()]
    await assert.rejects(job(), BusyError)
    assert.equal(gate.queued, 2)
    assert.deepEqual(await Promise.all(accepted), ['done', 'done', 'done', 'done'])
    assert.equal(most, 2, 'never more than the limit at once')
    assert.equal(gate.queued, 0)
    assert.equal(await job(), 'done', 'free again afterwards')
  })
})

describe('the rate limiter', () => {
  test('counts per key in a window; old keys leave from the front; memory stays bounded', () => {
    let now = 0
    const limiter = new RateLimiter(2, 1000, () => now, 100)
    assert.equal(limiter.hit('a').ok, true)
    assert.equal(limiter.hit('a').ok, true)
    assert.equal(limiter.hit('a').ok, false)
    assert.equal(limiter.blocked('a').blocked, true)
    now = 1001
    assert.equal(limiter.hit('a').ok, true, 'a new window')
    for (let i = 0; i < 1000; i += 1) limiter.hit(`ip-${i}`)
    assert.ok(limiter.size <= 100, `bounded: ${limiter.size}`)
    now = 5000
    limiter.hit('late')
    assert.equal(limiter.size, 1, 'expired keys are gone')
  })
})

describe('devices', () => {
  test('a user agent gives the browser, the system and the kind of device', () => {
    const cases: [string, [string, string, string]][] = [
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', ['Safari', 'iOS', 'phone']],
      ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', ['Chrome', 'iOS', 'tablet']],
      ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36', ['Samsung Internet', 'Android', 'phone']],
      ['Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', ['Chrome', 'Android', 'tablet']],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0]', ['Facebook', 'iOS', 'phone']],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', ['Safari', 'macOS', 'desktop']],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', ['Firefox', 'Windows', 'desktop']],
      ['', ['Other', 'Other', 'desktop']],
    ]
    for (const [ua, expected] of cases) {
      const device = deviceOf(ua)
      assert.deepEqual([device.browser, device.os, device.kind], expected, ua)
    }
  })

  test('public ids and hidden addresses', () => {
    assert.match(publicDeviceId('abc'), /^[0-9a-f]{16}$/)
    assert.notEqual(publicDeviceId('abc'), publicDeviceId('abd'))
    assert.equal(maskIp('185.12.44.201'), '185.12.•.•')
    assert.equal(maskIp('::ffff:10.1.2.3'), '10.1.•.•')
    assert.equal(maskIp('2a02:4780:1:2::5'), '2a02:4780:•')
    assert.equal(maskIp(null), '')
  })

  test('WhatsApp numbers: E.164; Iraqi mobiles written the local way get +964', () => {
    assert.equal(whatsappNumber('0750 123 4567'), '+9647501234567')
    assert.equal(whatsappNumber('00964 770 123 4567'), '+9647701234567')
    assert.equal(whatsappNumber('+964 (780) 123-4567'), '+9647801234567')
    assert.equal(whatsappNumber('+44 7700 900123'), '+447700900123')
    for (const bad of ['', '0750123456', '+964750123456', '+9641234567890', '+0123456789', 'abc', '+1234567']) assert.equal(whatsappNumber(bad), null, bad)
  })
})

describe('WhatsApp notices', () => {
  test('off until the token, the number id and the template are all set', () => {
    assert.equal(whatsappConfig({}, 'v27.0'), null)
    assert.equal(whatsappConfig({ WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123456789' }, 'v27.0'), null)
    assert.deepEqual(whatsappConfig({ WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123456789', WHATSAPP_TEMPLATE: 'welambot_notice', WHATSAPP_LANG: 'ar' }, 'v27.0'), {
      token: 't',
      phoneNumberId: '123456789',
      template: 'welambot_notice',
      language: 'ar',
      graphVersion: 'v27.0',
    })
  })

  test('a notice goes as the template message, title and text as its two parameters', async () => {
    const sent: { url: string; body: Record<string, unknown>; auth: string }[] = []
    const fake = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).Authorization) })
      return new Response('{}', { status: sent.length === 2 ? 400 : 200 })
    }) as unknown as typeof fetch
    const sender = createWhatsApp({ token: 'tok', phoneNumberId: '123456789', template: 'welambot_notice', language: 'en', graphVersion: 'v27.0' }, fake)
    const result = await sendToAll(sender, ['+9647501234567', '+447700900123'], 'New prices', 'From Sunday', 0)
    assert.deepEqual(result, { sent: 1, failed: 1 })
    assert.equal(sent[0]?.url, 'https://graph.facebook.com/v27.0/123456789/messages')
    assert.equal(sent[0]?.auth, 'Bearer tok')
    assert.deepEqual(sent[0]?.body, {
      messaging_product: 'whatsapp',
      to: '9647501234567',
      type: 'template',
      template: { name: 'welambot_notice', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'New prices' }, { type: 'text', text: 'From Sunday' }] }] },
    })
  })
})
