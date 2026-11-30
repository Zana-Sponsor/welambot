import { useSyncExternalStore } from 'react'
import { fetchCatalog, type AppStatus, type PackageRow } from './api'

/**
 * Packages: their prices, limits and offers come from the database (table `packages`), set in the price
 * panel at /admin. Until the database answers, this device shows the prices it saw last time; on a first
 * visit the price lists show the loading sign meanwhile, and fall back to the defaults below if the
 * database cannot be reached.
 */

export type PackageId = 'free' | 'basic' | 'pro' | 'pro3'

export const isPackageId = (value: unknown): value is PackageId => value === 'free' || value === 'basic' || value === 'pro' || value === 'pro3'

export interface Package {
  id: PackageId
  /** Months of service the package adds. */
  months: number
  /** Posts and reels that can auto-reply at the same time on one page. */
  postLimit: number
  /** Price in Iraqi dinars for the whole period. */
  price: number
  /** The free plan: started once per page with a button (an admin offers it or not), cannot be bought or moved. */
  free: boolean
  /** The free plan: whether an admin offers it now (the paid packages are always on sale). */
  enabled?: boolean
  /** The free plan's length in days, set by an admin (the paid packages count `months`). */
  days?: number | null
  /** Highlighted on the site and in Plans. One package at most. */
  recommended?: boolean
  /** An offer: the reduced price for the whole period ... */
  salePrice?: number | null
  /** ... until this moment (ISO); none: until the offer is removed. */
  saleEndsAt?: string | null
}

/** The packages as they were when this version was built (the same as the database's first rows). */
export const DEFAULT_PACKAGES: readonly Package[] = [
  { id: 'free', months: 1, postLimit: 10, price: 0, free: true, enabled: true, days: 30 },
  { id: 'basic', months: 1, postLimit: 50, price: 15000, free: false },
  { id: 'pro', months: 1, postLimit: 150, price: 30000, free: false, recommended: true },
  { id: 'pro3', months: 3, postLimit: 150, price: 80000, free: false },
]

const IDS: readonly PackageId[] = ['free', 'basic', 'pro', 'pro3']
// v2: packages carry the free plan's switch and days.
const CACHE_KEY = 'welambot.packages.v2'

export function packageFromRow(row: PackageRow): Package | null {
  if (!IDS.includes(row.id as PackageId)) return null
  return {
    id: row.id as PackageId,
    months: row.months,
    postLimit: row.post_limit,
    price: row.price,
    free: row.id === 'free',
    enabled: row.enabled,
    days: row.days,
    recommended: row.recommended || undefined,
    salePrice: row.sale_price,
    saleEndsAt: row.sale_ends_at,
  }
}

function fromRows(rows: PackageRow[]): Package[] | null {
  const list = rows.map(packageFromRow).filter((p): p is Package => p !== null)
  return list.length > 0 ? list : null
}

function readCache(): Package[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Package[] | null
    return Array.isArray(saved) && saved.length > 0 && saved.every((p) => IDS.includes(p.id)) ? saved : null
  } catch {
    return null
  }
}

interface CatalogState {
  packages: readonly Package[]
  /** 'loading': a first visit, the database has not answered yet. */
  status: 'loading' | 'ready'
  /** Whether the app is open (from the same answer); open until the server says otherwise. */
  app: AppStatus
}

const cached = typeof window === 'undefined' ? null : readCache()
let state: CatalogState = { packages: cached ?? DEFAULT_PACKAGES, status: cached ? 'ready' : 'loading', app: { open: true, message: '', paused: [] } }
const listeners = new Set<() => void>()

function setState(next: CatalogState) {
  state = next
  for (const listener of listeners) listener()
}

/** Puts packages in place everywhere (after the database answers, or after an admin saves). */
export function setPackages(packages: readonly Package[]) {
  setState({ ...state, packages, status: 'ready' })
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(packages))
  } catch {
    // Private mode: the prices are fetched again next time.
  }
}

let loading: Promise<void> | null = null
/** When the last request went out (so a refresh never repeats one that is still on its way). */
let askedAt = 0
const sameApp = (a: AppStatus, b: AppStatus) => a.open === b.open && a.message === b.message && JSON.stringify(a.paused) === JSON.stringify(b.paused)

function fetchNow(): Promise<void> {
  askedAt = Date.now()
  return fetchCatalog(8000)
    .then(({ rows, app }) => {
      if (!sameApp(app, state.app)) setState({ ...state, app })
      const packages = fromRows(rows)
      if (packages) setPackages(packages)
      else setState({ ...state, status: 'ready' })
    })
    .catch(() => setState({ ...state, status: 'ready' }))
}

/** Fetches the packages and the app's state once per visit. Failing (offline, slow line), what shows stays. */
export function loadPackages(): Promise<void> {
  loading ??= fetchNow()
  return loading
}

/**
 * Asks again when the person comes back to the app or moves to another screen, at most once a minute, so a
 * screen an admin paused (or the app closed) shows as such soon after, without a reload.
 */
export function refreshCatalog(): void {
  if (!loading || Date.now() - askedAt < 60_000) return
  loading = fetchNow()
}

/** The admin's pause on a screen, or null when it works. */
export function pausedScreen(app: AppStatus, screen: string): AppStatus['paused'][number] | null {
  return app.paused.find((entry) => entry.screen === screen) ?? null
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The current packages, and whether a first visit is still waiting for them. Re-renders when they change. */
export function usePackages(): CatalogState {
  return useSyncExternalStore(subscribe, () => state)
}

export function getPackages(): readonly Package[] {
  return state.packages
}

export function paidPackages(packages: readonly Package[] = state.packages): Package[] {
  return packages.filter((p) => !p.free)
}

/** The free plan while an admin offers it (with its days), or null. */
export function freeOffer(packages: readonly Package[] = state.packages): (Package & { days: number }) | null {
  const free = packages.find((p) => p.free)
  if (!free || free.enabled === false) return null
  const days = free.days ?? free.months * 30
  return days > 0 ? { ...free, days } : null
}

export function findPackage(id: string | undefined): Package | undefined {
  return state.packages.find((p) => p.id === id)
}

/** The running offer on a package, if any: its price, how much off in percent, and until when. */
export function saleOf(pkg: Package, now = Date.now()): { price: number; percent: number; endsAt: string | null } | null {
  if (pkg.free || pkg.salePrice == null || pkg.salePrice >= pkg.price) return null
  if (pkg.saleEndsAt && Date.parse(pkg.saleEndsAt) <= now) return null
  return { price: pkg.salePrice, percent: Math.round((1 - pkg.salePrice / pkg.price) * 100), endsAt: pkg.saleEndsAt ?? null }
}

/** What the package costs today: its offer price while an offer runs. */
export function priceOf(pkg: Package): number {
  return saleOf(pkg)?.price ?? pkg.price
}

/**
 * The package with the lowest price for what it gives (today's price per month, per post that can reply), the
 * way the world's apps mark their best deal; ties go to the longer package. Null when there is no paid package.
 */
export function lowestPriceId(packages: readonly Package[] = state.packages): PackageId | null {
  let best: { id: PackageId; unit: number; months: number } | null = null
  for (const pkg of packages) {
    if (pkg.free || pkg.months < 1 || pkg.postLimit < 1) continue
    const unit = priceOf(pkg) / pkg.months / pkg.postLimit
    if (!best || unit < best.unit - 1e-9 || (Math.abs(unit - best.unit) <= 1e-9 && pkg.months > best.months)) best = { id: pkg.id, unit, months: pkg.months }
  }
  return best?.id ?? null
}

/** What a longer package saves against the one-month package with the same limit, paid month by month. */
export function packageSaving(pkg: Package, packages: readonly Package[] = state.packages): number {
  if (pkg.free || pkg.months <= 1) return 0
  const monthly = packages.find((p) => !p.free && p.months === 1 && p.postLimit === pkg.postLimit)
  return monthly ? Math.max(0, priceOf(monthly) * pkg.months - priceOf(pkg)) : 0
}

// Samples until the real ones are confirmed: the phone number, the social accounts (and the address in src/i18n).
export const CONTACT = {
  phone: '+964 7XX XXX XXXX',
  email: 'support@welambot.com',
  telegram: '@welambot',
  facebook: 'https://www.facebook.com/welambot',
}

export const TELEGRAM_URL = `https://t.me/${CONTACT.telegram.replace(/^@/, '')}`
