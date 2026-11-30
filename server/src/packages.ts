import { PACKAGE_IDS, type Package, type PackageChanges, type PackageId } from './types.ts'

/*
 * The packages and the rules for changing them. Every change is checked here, on the server, whatever the
 * panel already checked: the free plan stays free (an admin turns it on or off and sets its days), an offer is
 * always below the price, at most one package is recommended, and only a package on sale can be.
 */

/** A post limit this high means no limit: the site says "unlimited" (it is also the most a package can have). */
export const UNLIMITED_POSTS = 1_000_000

/**
 * The starting packages (the same as the site's built-in ones): the free plan, then unlimited posts for 1, 2
 * or 3 months, the longer the cheaper each month (15,000; 25,000 = 12,500 a month; 35,000 ≈ 11,700 a month).
 * The 1-month Pro with 150 posts is no longer sold.
 */
export const DEFAULT_PACKAGES: ReadonlyArray<Omit<Package, 'updatedAt' | 'updatedBy'>> = [
  { id: 'free', price: 0, months: 1, postLimit: 10, recommended: false, enabled: true, days: 30, salePrice: null, saleEndsAt: null, sort: 0 },
  { id: 'basic', price: 15000, months: 1, postLimit: UNLIMITED_POSTS, recommended: false, enabled: true, days: null, salePrice: null, saleEndsAt: null, sort: 1 },
  { id: 'pro2', price: 25000, months: 2, postLimit: UNLIMITED_POSTS, recommended: false, enabled: true, days: null, salePrice: null, saleEndsAt: null, sort: 2 },
  { id: 'pro3', price: 35000, months: 3, postLimit: UNLIMITED_POSTS, recommended: true, enabled: true, days: null, salePrice: null, saleEndsAt: null, sort: 3 },
  { id: 'pro', price: 30000, months: 1, postLimit: 150, recommended: false, enabled: false, days: null, salePrice: null, saleEndsAt: null, sort: 4 },
]

/**
 * What the packages saved by earlier versions become once (server/src/mongo.ts): unlimited posts for 1, 2 and
 * 3 months at the prices above, the 3 months recommended, the old Pro no longer sold; offers cleared.
 */
export const UNLIMITED_PLANS_UPDATE: ReadonlyArray<Pick<Package, 'id' | 'price' | 'months' | 'postLimit' | 'recommended' | 'enabled' | 'sort'>> = DEFAULT_PACKAGES.filter(
  (pkg) => pkg.id !== 'free',
).map(({ id, price, months, postLimit, recommended, enabled, sort }) => ({ id, price, months, postLimit, recommended, enabled, sort }))

/** The free plan's days, kept for packages saved before an admin could set them (a month each). */
export const freeDaysOf = (months: number) => Math.max(1, Math.round(months * 30))

export function startingPackages(now: Date): Package[] {
  return DEFAULT_PACKAGES.map((pkg) => ({ ...pkg, updatedAt: now, updatedBy: null }))
}

export function isPackageId(value: string): value is PackageId {
  return (PACKAGE_IDS as readonly string[]).includes(value)
}

/** A package as the API sends it. */
export interface PackageJson {
  id: PackageId
  price: number
  months: number
  postLimit: number
  recommended: boolean
  enabled: boolean
  days: number | null
  salePrice: number | null
  saleEndsAt: string | null
  sort: number
  updatedAt: string
}

export function packageJson(pkg: Package): PackageJson {
  return {
    id: pkg.id,
    price: pkg.price,
    months: pkg.months,
    postLimit: pkg.postLimit,
    recommended: pkg.recommended,
    enabled: pkg.enabled,
    days: pkg.days,
    salePrice: pkg.salePrice,
    saleEndsAt: pkg.saleEndsAt ? pkg.saleEndsAt.toISOString() : null,
    sort: pkg.sort,
    updatedAt: pkg.updatedAt.toISOString(),
  }
}

const PRICE_MAX = 999_999_999
const POST_LIMIT_MAX = UNLIMITED_POSTS
const MONTHS_MAX = 24
/** The free plan lasts at most a year. */
export const FREE_DAYS_MAX = 365
/** An offer can be set to end at most this far ahead. */
const SALE_END_MAX_MS = 2 * 366 * 24 * 60 * 60 * 1000

const FIELDS = ['price', 'months', 'postLimit', 'recommended', 'enabled', 'days', 'salePrice', 'saleEndsAt'] as const

export type PackageCheck = { ok: true; changes: PackageChanges } | { ok: false; error: string; field?: string }

const wholeIn = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max

/**
 * Checks a change to one package (what the panel sends) against the rules, as the package will be after it.
 * Returns only what actually changes; an offer turned off also clears its end date.
 */
export function checkPackageChange(current: Package, input: unknown, now: Date): PackageCheck {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false, error: 'bad_body' }
  const body = input as Record<string, unknown>
  const unknown = Object.keys(body).find((key) => !(FIELDS as readonly string[]).includes(key))
  if (unknown) return { ok: false, error: 'unknown_field', field: unknown }

  const free = current.id === 'free'
  const next = { ...current }

  if ('price' in body) {
    if (!wholeIn(body.price, 0, PRICE_MAX)) return { ok: false, error: 'invalid', field: 'price' }
    next.price = body.price
  }
  if ('months' in body) {
    // The free plan is counted in days.
    if (free) return { ok: false, error: 'free_uses_days', field: 'months' }
    if (!wholeIn(body.months, 1, MONTHS_MAX)) return { ok: false, error: 'invalid', field: 'months' }
    next.months = body.months
  }
  if ('enabled' in body) {
    if (typeof body.enabled !== 'boolean') return { ok: false, error: 'invalid', field: 'enabled' }
    next.enabled = body.enabled
  }
  if ('days' in body) {
    if (!free) return { ok: false, error: 'free_only', field: 'days' }
    if (!wholeIn(body.days, 1, FREE_DAYS_MAX)) return { ok: false, error: 'invalid', field: 'days' }
    next.days = body.days
  }
  if ('postLimit' in body) {
    if (!wholeIn(body.postLimit, 1, POST_LIMIT_MAX)) return { ok: false, error: 'invalid', field: 'postLimit' }
    next.postLimit = body.postLimit
  }
  if ('recommended' in body) {
    if (typeof body.recommended !== 'boolean') return { ok: false, error: 'invalid', field: 'recommended' }
    next.recommended = body.recommended
  }
  if ('salePrice' in body) {
    if (body.salePrice !== null && !wholeIn(body.salePrice, 0, PRICE_MAX)) return { ok: false, error: 'invalid', field: 'salePrice' }
    next.salePrice = body.salePrice as number | null
  }
  if ('saleEndsAt' in body) {
    if (body.saleEndsAt === null) next.saleEndsAt = null
    else {
      const date = typeof body.saleEndsAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(body.saleEndsAt) ? new Date(body.saleEndsAt) : null
      if (!date || Number.isNaN(date.getTime()) || date.getTime() > now.getTime() + SALE_END_MAX_MS) return { ok: false, error: 'invalid', field: 'saleEndsAt' }
      next.saleEndsAt = date
    }
  }

  // The rules for the package as it will be.
  if (free) {
    if (next.price !== 0) return { ok: false, error: 'free_stays_free', field: 'price' }
    if (next.salePrice !== null) return { ok: false, error: 'free_has_no_offer', field: 'salePrice' }
    if (next.recommended) return { ok: false, error: 'free_not_recommended', field: 'recommended' }
  } else if (next.price < 1) {
    return { ok: false, error: 'invalid', field: 'price' }
  }
  if (next.salePrice !== null && next.salePrice >= next.price) return { ok: false, error: 'sale_too_high', field: 'salePrice' }
  // The recommended package is one customers can buy.
  if (next.recommended && !next.enabled) return { ok: false, error: 'recommended_off', field: 'recommended' }
  if (next.salePrice === null) next.saleEndsAt = null

  const changes: PackageChanges = {}
  if (next.price !== current.price) changes.price = next.price
  if (next.months !== current.months) changes.months = next.months
  if (next.postLimit !== current.postLimit) changes.postLimit = next.postLimit
  if (next.recommended !== current.recommended) changes.recommended = next.recommended
  if (next.enabled !== current.enabled) changes.enabled = next.enabled
  if (next.days !== current.days) changes.days = next.days
  if (next.salePrice !== current.salePrice) changes.salePrice = next.salePrice
  if ((next.saleEndsAt?.getTime() ?? null) !== (current.saleEndsAt?.getTime() ?? null)) changes.saleEndsAt = next.saleEndsAt
  return { ok: true, changes }
}

/** The changes in a form for the audit record (dates as text). */
export function changesForAudit(changes: PackageChanges): Record<string, unknown> {
  return Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value]))
}
