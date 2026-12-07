import { iso } from './kit.ts'
import { currentPrice } from './plans.ts'
import { newId } from './security.ts'
import { erbilDay, startOfErbilDay } from './time.ts'
import type { Notice, Package, Page, SpecialOffer } from './types.ts'

/*
 * Special offers to one page (see types.ts): an admin's (one package at a special price until a day), or the
 * weekly offer the app sends itself (weekly-offers.ts: `percent` off every paid package for 48 hours).
 *
 *   - One open offer per page: sending another withdraws the one before (and its notice).
 *   - An admin's: only a paid package on sale, below its price, until a day within a year, to a page that is not
 *     blocked.
 *   - It serves one order for that page (an admin's: of its package; the weekly one: of any paid package), while
 *     it lasts and is below today's price. That order may be placed while the page's plan still runs: once paid,
 *     its months go on the end of that plan.
 *   - An order turned down gives it back (while it lasts); a refund does not.
 */

/** The admin's words with an offer, at most. */
export const OFFER_NOTE_MAX = 300

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** The weekly offer: how much off every paid package, and for how long. */
export const WEEKLY_PERCENT = 10
export const WEEKLY_LASTS_MS = 48 * HOUR_MS
/**
 * A customer is sent the weekly offer again four weeks after the last one, whatever came of it: four weeks less
 * a day, so the fourth weekly run after it (the same hour, a few minutes either way) never misses them.
 */
export const WEEKLY_AGAIN_AFTER_MS = 27 * DAY_MS
/**
 * When it goes: every Sunday from 11:00 in Erbil (the first working day, so support is there for the 48 hours),
 * for 6 hours: the runs in that time send it (a server that was off at 11:00 catches up), and nothing goes the
 * rest of the week.
 */
export const WEEKLY_DAY = 0
export const WEEKLY_HOUR = 11
export const WEEKLY_WINDOW_MS = 6 * HOUR_MS

/** Whether `now` is in this week's sending time (Sunday 11:00 to 17:00 in Erbil). */
export function inWeeklyWindow(now: Date): boolean {
  const day = startOfErbilDay(now)
  // Erbil's day of the week: its midnight in UTC is 21:00 the day before, so the day is read 3 hours on.
  const weekday = new Date(day.getTime() + 3 * HOUR_MS).getUTCDay()
  if (weekday !== WEEKLY_DAY) return false
  const from = day.getTime() + WEEKLY_HOUR * HOUR_MS
  return now.getTime() >= from && now.getTime() < from + WEEKLY_WINDOW_MS
}

/** Whether it is the weekly offer (the app's own), not an admin's. */
export const isWeekly = (offer: Pick<SpecialOffer, 'percent'>): boolean => offer.percent !== null && offer.percent > 0

/** The weekly offer's price of a package: `percent` off today's price, in whole dinars. */
export const percentOff = (price: number, percent: number) => Math.round((price * (100 - percent)) / 100)

/** What the offer makes `pkg` cost now, or null when it is not for that package (or no cheaper than today). */
export function offerPrice(offer: SpecialOffer, pkg: Package, now: Date): number | null {
  const today = currentPrice(pkg, now)
  if (isWeekly(offer)) {
    if (pkg.id === 'free') return null
    const price = percentOff(today, offer.percent as number)
    return price < today ? price : null
  }
  if (offer.packageId !== pkg.id || offer.price === null) return null
  return offer.price < today ? offer.price : null
}

/** The page's offer, if an order of `pkg` can use it now: open, not over, for that package, below today's price. */
export function usableOffer(offer: SpecialOffer | null | undefined, pkg: Package, now: Date): SpecialOffer | null {
  if (!offer || offer.status !== 'open' || offer.endsAt <= now) return null
  return offerPrice(offer, pkg, now) === null ? null : offer
}

/** As the console shows it. */
export function specialOfferJson(offer: SpecialOffer) {
  return {
    id: offer.id,
    pageId: offer.pageId,
    packageId: offer.packageId,
    price: offer.price,
    percent: offer.percent,
    note: offer.note,
    endsAt: iso(offer.endsAt),
    status: offer.status,
    orderId: offer.orderId,
    createdAt: iso(offer.createdAt),
    createdBy: offer.createdBy,
  }
}

/** As its customer sees it: what, how much (a price, or how much off), until when, and the admin's words. */
export function customerOfferJson(offer: SpecialOffer) {
  return { id: offer.id, pageId: offer.pageId, packageId: offer.packageId, price: offer.price, percent: offer.percent, note: offer.note, endsAt: iso(offer.endsAt) }
}

/**
 * The notice that tells the page's owner of an admin's offer. The app words it in the customer's language from
 * its data; the Kurdish title and body are for an app too old to know the kind.
 */
export function offerNotice(page: Pick<Page, 'id' | 'ownerId' | 'name'>, offer: SpecialOffer, now: Date): Notice {
  const price = (offer.price ?? 0).toLocaleString('en-US')
  return {
    id: newId('ntc'),
    audience: 'user',
    userId: page.ownerId,
    kind: 'special_offer',
    pageId: page.id,
    data: { ...(offer.packageId ? { packageId: offer.packageId } : {}), price: offer.price ?? 0, endsAt: offer.endsAt.toISOString(), note: offer.note, pageName: page.name },
    title: 'ئۆفەرێکی تایبەت بۆ تۆ',
    body: `ئۆفەرێکی تایبەت بۆ ${page.name}: ${price} د.ع، تا ${erbilDay(offer.endsAt)}.`,
    createdAt: now,
    createdBy: 'system',
  }
}

/** The weekly offer's title, as the owner asked for it; the app words it in the customer's language. */
export const WEEKLY_TITLE = 'ئۆفەری تایبەت بۆتۆ!'

/** The notice that tells the page's owner of the weekly offer (it also goes to their devices: push.ts). */
export function weeklyOfferNotice(page: Pick<Page, 'id' | 'ownerId' | 'name'>, offer: SpecialOffer, now: Date): Notice {
  return {
    id: newId('ntc'),
    audience: 'user',
    userId: page.ownerId,
    kind: 'weekly_offer',
    pageId: page.id,
    data: { percent: offer.percent ?? WEEKLY_PERCENT, endsAt: offer.endsAt.toISOString(), pageName: page.name },
    title: WEEKLY_TITLE,
    body: `داشکاندنی ${offer.percent ?? WEEKLY_PERCENT}% لە هەموو پاکێجەکان بۆ ${page.name}، بۆ 48 کاتژمێر.`,
    createdAt: now,
    createdBy: 'system',
  }
}
