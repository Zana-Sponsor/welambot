/**
 * Packages and contact details shown on the site and in Plans.
 * SAMPLE VALUES: replace prices, limits and contact details with the real ones before launch.
 */

export type PackageId = 'free' | 'basic' | 'pro' | 'pro3'

export interface Package {
  id: PackageId
  /** Months of service the package adds. */
  months: number
  /** Posts and reels that can auto-reply at the same time on one page. */
  postLimit: number
  /** Price in Iraqi dinars. */
  price: number
  /** The free month: given once per page, cannot be bought or transferred. */
  free: boolean
  /** Highlighted on the site and in Plans. One package at most. */
  recommended?: boolean
}

export const PACKAGES: readonly Package[] = [
  { id: 'free', months: 1, postLimit: 10, price: 0, free: true },
  { id: 'basic', months: 1, postLimit: 50, price: 15000, free: false },
  { id: 'pro', months: 1, postLimit: 150, price: 30000, free: false, recommended: true },
  { id: 'pro3', months: 3, postLimit: 150, price: 80000, free: false },
]

export const PAID_PACKAGES = PACKAGES.filter((p) => !p.free)

export function findPackage(id: string): Package | undefined {
  return PACKAGES.find((p) => p.id === id)
}

/** What a longer package saves against the one-month package with the same limit, paid month by month. */
export function packageSaving(pkg: Package): number {
  if (pkg.free || pkg.months <= 1) return 0
  const monthly = PACKAGES.find((p) => !p.free && p.months === 1 && p.postLimit === pkg.postLimit)
  return monthly ? Math.max(0, monthly.price * pkg.months - pkg.price) : 0
}

export const CONTACT = {
  phone: '+964 7XX XXX XXXX',
  email: 'support@welambot.com',
  telegram: '@welambot',
}
