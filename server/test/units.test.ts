import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { loadConfig } from '../src/config.ts'
import { deviceOf, maskIp, publicDeviceId } from '../src/devices.ts'
import { RateLimiter } from '../src/http.ts'
import { KeyedLock } from '../src/kit.ts'
import { checkPackageChange, startingPackages, UNLIMITED_POSTS } from '../src/packages.ts'
import { currentPrice, daysLeft, freePlan, freeProblem, grantPlan, planAfterRefund } from '../src/plans.ts'
import { usableOffer } from '../src/special-offers.ts'
import type { SpecialOffer } from '../src/types.ts'
import { BusyError, Gate, hashPassword, needsRehash, newToken, normaliseEmail, passwordProblem, tokenId, verifyPassword } from '../src/security.ts'
import { addMonths, erbilDay, startOfErbilDay, startOfErbilMonth } from '../src/time.ts'
import { COST } from './helpers.ts'

const now = new Date('2026-11-28T10:00:00Z')
const starting = startingPackages(now)
const byId = (id: string) => starting.find((pkg) => pkg.id === id)
const [free, basic, pro, pro3] = [byId('free'), byId('basic'), byId('pro'), byId('pro3')]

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

  test('the free plan: free, no offer, never recommended; an admin turns it on or off and sets its days', () => {
    assert.equal(checkPackageChange(free!, { salePrice: 0 }, now).ok, false)
    assert.equal(checkPackageChange(free!, { recommended: true }, now).ok, false)
    assert.deepEqual(checkPackageChange(free!, { postLimit: 12 }, now), { ok: true, changes: { postLimit: 12 } })
    assert.deepEqual(checkPackageChange(free!, { enabled: false, days: 14 }, now), { ok: true, changes: { enabled: false, days: 14 } })
    assert.deepEqual(checkPackageChange(free!, { days: 0 }, now), { ok: false, error: 'invalid', field: 'days' })
    assert.deepEqual(checkPackageChange(free!, { days: 366 }, now), { ok: false, error: 'invalid', field: 'days' })
    assert.deepEqual(checkPackageChange(free!, { enabled: 'no' }, now), { ok: false, error: 'invalid', field: 'enabled' })
    assert.deepEqual(checkPackageChange(free!, { months: 2 }, now), { ok: false, error: 'free_uses_days', field: 'months' })
    assert.deepEqual(checkPackageChange(basic!, { days: 10 }, now), { ok: false, error: 'free_only', field: 'days' })
  })

  test('any package can be taken off sale (and back); the recommended one stays on sale', () => {
    assert.deepEqual(checkPackageChange(basic!, { enabled: false }, now), { ok: true, changes: { enabled: false } })
    assert.deepEqual(checkPackageChange(pro!, { enabled: true }, now), { ok: true, changes: { enabled: true } })
    assert.deepEqual(checkPackageChange(pro3!, { enabled: false }, now), { ok: false, error: 'recommended_off', field: 'recommended' })
    assert.deepEqual(checkPackageChange(pro3!, { enabled: false, recommended: false }, now), { ok: true, changes: { recommended: false, enabled: false } })
    assert.deepEqual(checkPackageChange(pro!, { recommended: true }, now), { ok: false, error: 'recommended_off', field: 'recommended' })
  })

  test('the packages on sale: unlimited posts for 1, 2 and 3 months, the longer the cheaper a month; the old Pro off sale', () => {
    const sold = starting.filter((pkg) => pkg.id !== 'free' && pkg.enabled)
    assert.deepEqual(
      sold.map((pkg) => [pkg.id, pkg.months, pkg.price, pkg.postLimit, pkg.recommended]),
      [
        ['basic', 1, 15000, UNLIMITED_POSTS, false],
        ['pro2', 2, 25000, UNLIMITED_POSTS, false],
        ['pro3', 3, 35000, UNLIMITED_POSTS, true],
      ],
    )
    assert.equal(byId('pro')?.enabled, false)
    // "Unlimited" is the most a package can have.
    assert.deepEqual(checkPackageChange(basic!, { postLimit: UNLIMITED_POSTS + 1 }, now), { ok: false, error: 'invalid', field: 'postLimit' })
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

  test('an order made with a special offer adds to a running plan whatever its package; without one, another package starts now', () => {
    const running = grantPlan(null, { pkg: basic as never, months: 1, source: 'admin', orderId: null, now })
    const extended = grantPlan(running, { pkg: pro3 as never, months: 3, source: 'order', orderId: 'ord_1', now, extend: true })
    assert.equal(extended.packageId, 'pro3')
    assert.equal(extended.postLimit, UNLIMITED_POSTS)
    assert.equal(extended.startsAt.toISOString(), running.startsAt.toISOString())
    assert.equal(extended.endsAt.toISOString(), '2027-03-28T10:00:00.000Z')
    assert.equal(grantPlan(running, { pkg: pro3 as never, months: 3, source: 'order', orderId: 'ord_1', now }).endsAt.toISOString(), '2027-02-28T10:00:00.000Z')
    // Nothing running: from now either way.
    assert.equal(grantPlan(null, { pkg: pro3 as never, months: 3, source: 'order', orderId: 'ord_1', now, extend: true }).endsAt.toISOString(), '2027-02-28T10:00:00.000Z')
  })

  test('a special offer serves its package while it is open, lasts, and is below today’s price', () => {
    const offer: SpecialOffer = {
      id: 'spo_1',
      pageId: 'pag_1',
      userId: 'usr_1',
      packageId: 'pro3',
      price: 25000,
      percent: null,
      note: '',
      endsAt: new Date('2026-11-30T20:59:59Z'),
      status: 'open',
      orderId: null,
      noticeId: null,
      createdAt: now,
      createdBy: 'usr_admin',
      updatedAt: now,
    }
    assert.equal(usableOffer(offer, pro3!, now)?.id, 'spo_1')
    assert.equal(usableOffer(offer, basic!, now), null, 'another package')
    assert.equal(usableOffer({ ...offer, status: 'used' }, pro3!, now), null, 'used')
    assert.equal(usableOffer(offer, pro3!, new Date('2026-12-01T00:00:00Z')), null, 'over')
    assert.equal(usableOffer(offer, { ...pro3!, salePrice: 24000, saleEndsAt: null }, now), null, 'an offer for everyone is lower')
    assert.equal(usableOffer(null, pro3!, now), null)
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

  test('the free plan: its days from now; once per page, not over a running plan, not while it is off', () => {
    const plan = freePlan({ ...(free as object), days: 14 } as never, now)
    assert.equal(plan.packageId, 'free')
    assert.equal(plan.source, 'free')
    assert.equal(plan.endsAt.toISOString(), '2026-12-12T10:00:00.000Z')
    assert.equal(plan.closedAt, null)
    const page = { plan: null, freeTrialAt: null, status: 'active' as const }
    assert.equal(freeProblem(page, free as never, now), null)
    assert.equal(freeProblem(page, { ...(free as object), enabled: false } as never, now), 'free_off')
    assert.equal(freeProblem(page, null, now), 'free_off')
    assert.equal(freeProblem({ ...page, status: 'blocked' }, free as never, now), 'page_blocked')
    assert.equal(freeProblem({ ...page, freeTrialAt: now }, free as never, now), 'free_used')
    assert.equal(freeProblem({ ...page, plan }, free as never, now), 'has_plan')
    assert.equal(freeProblem({ ...page, plan: { ...plan, endsAt: new Date('2026-11-01T00:00:00Z') } }, free as never, now), null, 'an ended paid plan does not stop a first free plan')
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
})
