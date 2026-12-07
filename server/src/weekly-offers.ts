import type { KeyedLock } from './kit.ts'
import type { Logger } from './log.ts'
import { sendNotice } from './notices.ts'
import { newId } from './security.ts'
import { inWeeklyWindow, WEEKLY_AGAIN_AFTER_MS, WEEKLY_LASTS_MS, WEEKLY_PERCENT, weeklyOfferNotice } from './special-offers.ts'
import type { Store } from './store.ts'
import type { AppSettings, Page, SpecialOffer } from './types.ts'

/*
 * The weekly offer, «ئۆفەری تایبەت بۆتۆ!»: 10% off every paid package for 48 hours, sent by the app itself each
 * Sunday from 11:00 in Erbil (special-offers.ts: the time and the numbers), to every page with no plan running
 * (its plan ended and was not renewed, or it never had one: a page in its free month has a plan running) whose
 * owner's account is active and was not sent the weekly offer in the last four weeks, whatever came of it. A
 * page with an order waiting for its payment, or with an offer still open (an admin's), is left as it is.
 *
 * Each page gets its own offer (one order of any paid package, at 10% off today's price, until it ends) and its
 * own notice, which also goes to the owner's devices as a notification (push.ts). Pages are handled under the
 * page lock, so a plan bought or an offer sent at the same moment is seen. An admin can stop it in the console
 * (AppSettings.weeklyOffers); offers already sent last their 48 hours.
 */

export interface WeeklyOffers {
  /** Sends this week's offers when it is time; otherwise does nothing (one run at a time: a second call joins it). */
  run(): Promise<{ sent: number }>
}

/** Pages read at a time, and at most in one run (the next run in the same 6 hours takes the rest). */
const PAGES_PER_READ = 200
const PAGES_MAX = 5000
/** Owners looked up at a time. */
const OWNERS_PER_READ = 100

export function createWeeklyOffers({
  store,
  lock,
  log,
  now,
  settings,
}: {
  store: Store
  lock: KeyedLock
  log: Logger
  now: () => Date
  settings: () => Promise<AppSettings>
}): WeeklyOffers {
  let running: Promise<{ sent: number }> | null = null

  /** The active pages with no plan running (ended, or none), newest first. */
  async function pagesWithoutPlan(at: Date): Promise<Page[]> {
    const pages: Page[] = []
    for (const plan of ['expired', 'none'] as const) {
      let before: Date | undefined
      while (pages.length < PAGES_MAX) {
        const batch = await store.listPages({ limit: PAGES_PER_READ, before, status: 'active', plan, now: at })
        pages.push(...batch)
        if (batch.length < PAGES_PER_READ) break
        before = batch[batch.length - 1]?.createdAt
      }
    }
    return pages.slice(0, PAGES_MAX)
  }

  async function send(): Promise<{ sent: number }> {
    const at = now()
    if (!inWeeklyWindow(at)) return { sent: 0 }
    if (!(await settings()).weeklyOffers) return { sent: 0 }
    const byOwner = new Map<string, Page[]>()
    for (const page of await pagesWithoutPlan(at)) byOwner.set(page.ownerId, [...(byOwner.get(page.ownerId) ?? []), page])
    const owners = [...byOwner.keys()]
    let sent = 0
    for (let start = 0; start < owners.length; start += OWNERS_PER_READ) {
      const chunk = owners.slice(start, start + OWNERS_PER_READ)
      const [users, told] = await Promise.all([store.findUsersByIds(chunk), store.weeklyOfferUsersSince(chunk, new Date(at.getTime() - WEEKLY_AGAIN_AFTER_MS))])
      const active = new Set(users.filter((user) => user.status === 'active').map((user) => user.id))
      const toldLately = new Set(told)
      for (const ownerId of chunk) {
        if (!active.has(ownerId) || toldLately.has(ownerId)) continue
        // A page whose order waits for its payment is being bought already.
        const waiting = new Set((await store.listOrders({ limit: 20, userId: ownerId, status: 'pending' })).map((order) => order.pageId))
        for (const found of byOwner.get(ownerId) ?? []) {
          if (waiting.has(found.id)) continue
          await lock.run(found.id, async () => {
            const page = await store.findPage(found.id)
            // Changed meanwhile: blocked, its plan bought, moved to another account.
            if (!page || page.status !== 'active' || page.ownerId !== ownerId || (page.plan && page.plan.endsAt > at)) return
            // An offer still open (an admin's) stays the page's own.
            const [open] = await store.openSpecialOffers([page.id])
            if (open && open.endsAt > at) return
            const offer: SpecialOffer = {
              id: newId('spo'),
              pageId: page.id,
              userId: ownerId,
              packageId: null,
              price: null,
              percent: WEEKLY_PERCENT,
              note: '',
              endsAt: new Date(at.getTime() + WEEKLY_LASTS_MS),
              status: 'open',
              orderId: null,
              noticeId: null,
              createdAt: at,
              createdBy: 'system',
              updatedAt: at,
            }
            const notice = weeklyOfferNotice(page, offer, at)
            offer.noticeId = notice.id
            await store.createSpecialOffer(offer)
            await sendNotice(store, log, notice)
            sent += 1
          })
        }
      }
    }
    return { sent }
  }

  return {
    run() {
      running ??= send().finally(() => {
        running = null
      })
      return running
    },
  }
}
