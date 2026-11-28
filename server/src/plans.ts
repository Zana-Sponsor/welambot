import { addMonths } from './time.ts'
import type { Order, Package, Page, PagePlan, PlanSource } from './types.ts'

/*
 * How plans start, grow and end. Pure functions (no database), so every rule is easy to test:
 *
 *   - More of the same package on a page whose plan is still running adds the months to its end.
 *   - Anything else (another package, an expired plan, no plan) starts a new plan now.
 *   - A refund takes the order's months off the end; a plan left with no time is removed.
 */

/** What a package costs now: the offer price while the offer runs, otherwise the price. */
export function currentPrice(pkg: Package, now: Date): number {
  const onSale = pkg.salePrice !== null && (!pkg.saleEndsAt || pkg.saleEndsAt > now)
  return onSale ? (pkg.salePrice as number) : pkg.price
}

export interface PlanGrant {
  pkg: Package
  months: number
  source: PlanSource
  orderId: string | null
  now: Date
  /** Ends then instead of after `months` (an admin can set the end date itself). */
  endsAt?: Date
}

/** The page's plan after giving it `months` of a package (see the rules above). */
export function grantPlan(current: PagePlan | null, { pkg, months, source, orderId, now, endsAt }: PlanGrant): PagePlan {
  const running = current && current.endsAt > now && current.packageId === pkg.id ? current : null
  const startsAt = running ? running.startsAt : now
  const from = running ? running.endsAt : now
  return {
    packageId: pkg.id,
    postLimit: pkg.postLimit,
    startsAt,
    endsAt: endsAt ?? addMonths(from, months),
    orderId,
    source,
  }
}

/**
 * The page's plan after refunding a paid order: unchanged when the plan is for another package; otherwise
 * the order's months come off its end, and if that leaves no time the plan is removed (null).
 */
export function planAfterRefund(current: PagePlan | null, order: Pick<Order, 'packageId' | 'months'>, now: Date): PagePlan | null | 'unchanged' {
  if (!current || current.packageId !== order.packageId) return 'unchanged'
  const endsAt = addMonths(current.endsAt, -order.months)
  if (endsAt <= now || endsAt <= current.startsAt) return null
  return { ...current, endsAt }
}

/** Whole days left on a plan (0 once it has ended). */
export function daysLeft(plan: PagePlan, now: Date): number {
  return Math.max(0, Math.ceil((plan.endsAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
}

/** Whether a plan can move from one page to another: a running, paid-for or given plan; not the free month. */
export function transferProblem(from: Page, to: Page, now: Date): string | null {
  if (from.id === to.id) return 'same_page'
  if (!from.plan || from.plan.endsAt <= now) return 'no_active_plan'
  if (from.plan.packageId === 'free') return 'free_not_transferable'
  if (to.plan && to.plan.endsAt > now) return 'target_has_plan'
  return null
}
