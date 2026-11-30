import type { Logger } from './log.ts'
import { planNotice, sendNotice } from './notices.ts'
import { grantPlan } from './plans.ts'
import type { Store } from './store.ts'
import type { Order, Page, PagePlan } from './types.ts'

/*
 * What happens when an order is paid, whoever says so: an admin in the console, or FastPay (payments.ts).
 */

/** Activates (or adds to) the page's plan for a paid order; returns the page as it is after, and its plan before. */
export async function applyPaidOrder(store: Store, order: Order, now: Date): Promise<{ page: Page | null; before: PagePlan | null }> {
  const page = await store.findPage(order.pageId)
  const pkg = await store.findPackage(order.packageId)
  if (!page || !pkg) return { page, before: null }
  // Ordered with a special offer: its months go on the end of the plan running then, whatever its package.
  const plan = grantPlan(page.plan, { pkg, months: order.months, source: 'order', orderId: order.id, now, extend: Boolean(order.specialOfferId) })
  return { page: await store.updatePage(page.id, { plan }, now), before: page.plan }
}

/** Tells the page's owner their plan is active (an order paid, a plan given or moved to the page). */
export function tellPlanActive(store: Store, log: Logger, page: Page | null, now: Date): Promise<void> {
  return page?.plan ? sendNotice(store, log, planNotice('plan_active', page, { packageId: page.plan.packageId, endsAt: page.plan.endsAt.toISOString() }, now)) : Promise.resolve()
}
