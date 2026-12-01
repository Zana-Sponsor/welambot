import type { Logger } from './log.ts'
import { planNotice, sendNotice } from './notices.ts'
import { grantPlan } from './plans.ts'
import type { Store } from './store.ts'
import type { Order, Page, PagePlan } from './types.ts'

/*
 * What happens when an order is paid, whoever says so: an admin in the console, or FastPay (payments.ts); and
 * when one is cancelled, by an admin or by its customer (its special offer goes back to the page).
 */

/**
 * Activates (or adds to) the page's plan for a paid order; returns the page as it is after, and its plan before.
 * `extend`: its months go on the end of the plan running now, whatever its package (an order paid after all,
 * after it was cancelled, so nothing bought since is cut short).
 */
export async function applyPaidOrder(store: Store, order: Order, now: Date, { extend = false }: { extend?: boolean } = {}): Promise<{ page: Page | null; before: PagePlan | null }> {
  const page = await store.findPage(order.pageId)
  const pkg = await store.findPackage(order.packageId)
  if (!page || !pkg) return { page, before: null }
  // Ordered with a special offer: its months go on the end of the plan running then, whatever its package.
  const plan = grantPlan(page.plan, { pkg, months: order.months, source: 'order', orderId: order.id, now, extend: extend || Boolean(order.specialOfferId) })
  return { page: await store.updatePage(page.id, { plan }, now), before: page.plan }
}

/** A cancelled order gives its special offer back to the page, while the offer lasts (and no other was sent since). */
export async function giveOfferBack(store: Store, order: Order, now: Date): Promise<void> {
  if (!order.specialOfferId) return
  const offer = await store.findSpecialOffer(order.specialOfferId)
  const [newer] = await store.openSpecialOffers([order.pageId])
  if (offer && offer.orderId === order.id && offer.endsAt > now && !newer) await store.updateSpecialOffer(offer.id, { status: 'open', orderId: null }, now, 'used')
}

/** An order paid after all (after it was cancelled) takes its special offer again, if the page still has it. */
export async function takeOfferAgain(store: Store, order: Order, now: Date): Promise<void> {
  if (!order.specialOfferId) return
  const offer = await store.findSpecialOffer(order.specialOfferId)
  if (offer && offer.pageId === order.pageId && offer.status === 'open') await store.updateSpecialOffer(offer.id, { status: 'used', orderId: order.id }, now, 'open')
}

/** Tells the page's owner their plan is active (an order paid, a plan given or moved to the page). */
export function tellPlanActive(store: Store, log: Logger, page: Page | null, now: Date): Promise<void> {
  return page?.plan ? sendNotice(store, log, planNotice('plan_active', page, { packageId: page.plan.packageId, endsAt: page.plan.endsAt.toISOString() }, now)) : Promise.resolve()
}
