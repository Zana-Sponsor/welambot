import { iso } from './kit.ts'
import { currentPrice } from './plans.ts'
import { newId } from './security.ts'
import { erbilDay } from './time.ts'
import type { Notice, Package, Page, SpecialOffer } from './types.ts'

/*
 * Special offers: an admin sends one page a package at a special price until a day (see types.ts).
 *
 *   - One open offer per page: sending another withdraws the one before (and its notice).
 *   - Only a paid package on sale, below its price, until a day within a year, to a page that is not blocked.
 *   - It serves one order of that package for that page, while it lasts and is below today's price. That order
 *     may be placed while the page's plan still runs: once paid, its months go on the end of that plan.
 *   - An order turned down gives it back (while it lasts); a refund does not.
 */

/** The admin's words with an offer, at most. */
export const OFFER_NOTE_MAX = 300

/** The page's offer, if an order of `pkg` can use it now: open, not over, for that package, below today's price. */
export function usableOffer(offer: SpecialOffer | null | undefined, pkg: Package, now: Date): SpecialOffer | null {
  if (!offer || offer.status !== 'open' || offer.endsAt <= now || offer.packageId !== pkg.id) return null
  return offer.price < currentPrice(pkg, now) ? offer : null
}

/** As the console shows it. */
export function specialOfferJson(offer: SpecialOffer) {
  return {
    id: offer.id,
    pageId: offer.pageId,
    packageId: offer.packageId,
    price: offer.price,
    note: offer.note,
    endsAt: iso(offer.endsAt),
    status: offer.status,
    orderId: offer.orderId,
    createdAt: iso(offer.createdAt),
    createdBy: offer.createdBy,
  }
}

/** As its customer sees it: what, how much, until when, and the admin's words. */
export function customerOfferJson(offer: SpecialOffer) {
  return { id: offer.id, pageId: offer.pageId, packageId: offer.packageId, price: offer.price, note: offer.note, endsAt: iso(offer.endsAt) }
}

/**
 * The notice that tells the page's owner. The app words it in the customer's language from its data; the
 * Kurdish title and body are for an app too old to know the kind.
 */
export function offerNotice(page: Pick<Page, 'id' | 'ownerId' | 'name'>, offer: SpecialOffer, now: Date): Notice {
  const price = offer.price.toLocaleString('en-US')
  return {
    id: newId('ntc'),
    audience: 'user',
    userId: page.ownerId,
    kind: 'special_offer',
    pageId: page.id,
    data: { packageId: offer.packageId, price: offer.price, endsAt: offer.endsAt.toISOString(), note: offer.note, pageName: page.name },
    title: 'ئۆفەرێکی تایبەت بۆ تۆ',
    body: `ئۆفەرێکی تایبەت بۆ ${page.name}: ${price} د.ع، تا ${erbilDay(offer.endsAt)}.`,
    createdAt: now,
    createdBy: 'system',
  }
}
