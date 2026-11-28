import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { loadConfig } from '../src/config.ts'
import { checkPackageChange, startingPackages } from '../src/packages.ts'
import { hashPassword, needsRehash, newToken, normaliseEmail, passwordProblem, tokenId, verifyPassword } from '../src/security.ts'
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
