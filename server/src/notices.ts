import type { Logger } from './log.ts'
import { newId } from './security.ts'
import type { Store } from './store.ts'
import type { Notice, NoticeData, NoticeKind, Page } from './types.ts'

/*
 * The app's own notices to a customer about one page's plan: it is active (an order was marked paid, or an
 * admin gave or moved a plan to it), an order was turned down, or the plan ended. (A special offer's notice
 * is made in special-offers.ts.) The customer's app words them in its own language from the kind and the data;
 * the Kurdish title and body are only for an app too old to know the kind.
 */

export type PlanNoticeKind = Exclude<NoticeKind, 'message' | 'special_offer' | 'shop_order'>

const FALLBACK: Record<PlanNoticeKind, { title: string; body: (page: string) => string }> = {
  plan_active: { title: 'پلانەکەت چالاک کرا', body: (page) => `پلانی ${page} چالاک کرا.` },
  order_cancelled: { title: 'داواکارییەکەت ڕەتکرایەوە', body: (page) => `داواکاریی پلانی ${page} ڕەتکرایەوە.` },
  plan_ended: { title: 'پلانەکەت کۆتایی هات', body: (page) => `پلانی ${page} کۆتایی هات و وەڵامدانەوەی پۆستەکانی ڕاگیرا.` },
}

/** A notice to the page's owner about its plan. */
export function planNotice(kind: PlanNoticeKind, page: Pick<Page, 'id' | 'ownerId' | 'name'>, data: NoticeData, now: Date): Notice {
  const words = FALLBACK[kind]
  return {
    id: newId('ntc'),
    audience: 'user',
    userId: page.ownerId,
    kind,
    pageId: page.id,
    data: { ...data, pageName: page.name },
    title: words.title,
    body: words.body(page.name),
    createdAt: now,
    createdBy: 'system',
  }
}

/** Keeps the notice; a failure is logged and never fails what caused it (the change itself is done). */
export async function sendNotice(store: Store, log: Logger, notice: Notice): Promise<void> {
  try {
    await store.createNotice(notice)
  } catch (error) {
    log.error('notice.failed', { kind: notice.kind, error })
  }
}

/**
 * A customer's notices as the app lists them: the newest 50, and beside them the newest 20 about buyers' new
 * orders (so a busy shop's orders never push out its plan's notices or an admin's message).
 */
export async function customerNotices(store: Store, userId: string): Promise<Notice[]> {
  const [others, orders] = await Promise.all([store.listNotices({ limit: 50, userId, notKind: 'shop_order' }), store.listNotices({ limit: 20, userId, kind: 'shop_order' })])
  return [...others, ...orders].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
}
