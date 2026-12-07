import { iso } from './kit.ts'
import { daysLeft } from './plans.ts'
import { planState, type Store } from './store.ts'
import type { AppSettings, AuditEntry, LogEvent, Notice, Order, Page, User } from './types.ts'

/*
 * How records are sent: dates as ISO text, never a password hash or a session id. Lists that mention
 * people or pages by id also carry `people` / `pages`, so the panel can show names without more requests.
 */

/** The signed-in account, as the account itself sees it. */
export function selfJson(user: User) {
  return { id: user.id, email: user.email, name: user.name, role: user.role }
}

/** An account as a super admin sees it. */
export function userJson(user: User) {
  return {
    ...selfJson(user),
    phone: user.phone,
    status: user.status,
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
    lastLoginAt: iso(user.lastLoginAt),
    signsInWith: { password: Boolean(user.passwordHash && user.email), facebook: Boolean(user.facebookId) },
  }
}

export function pageJson(page: Page, now: Date) {
  const state = planState(page, now)
  return {
    id: page.id,
    ownerId: page.ownerId,
    platform: page.platform,
    externalId: page.externalId,
    name: page.name,
    url: page.url,
    status: page.status,
    plan: page.plan
      ? {
          packageId: page.plan.packageId,
          postLimit: page.plan.postLimit,
          startsAt: iso(page.plan.startsAt),
          endsAt: iso(page.plan.endsAt),
          orderId: page.plan.orderId,
          source: page.plan.source,
          closedAt: iso(page.plan.closedAt),
          state,
          daysLeft: daysLeft(page.plan, now),
        }
      : null,
    freeTrialAt: iso(page.freeTrialAt),
    createdAt: iso(page.createdAt),
    updatedAt: iso(page.updatedAt),
  }
}

export function orderJson(order: Order) {
  return { ...order, createdAt: iso(order.createdAt), updatedAt: iso(order.updatedAt), paidAt: iso(order.paidAt) }
}

/** An order as its customer sees it: no admin's note, no account or staff ids. */
export function customerOrderJson(order: Order) {
  return {
    id: order.id,
    pageId: order.pageId,
    packageId: order.packageId,
    months: order.months,
    amount: order.amount,
    status: order.status,
    method: order.method,
    createdAt: iso(order.createdAt),
    paidAt: iso(order.paidAt),
    // Ordered with a special offer an admin sent.
    special: Boolean(order.specialOfferId),
  }
}

export function noticeJson(notice: Notice) {
  return { ...notice, createdAt: iso(notice.createdAt) }
}

/** A notice as a customer sees it (no word of who wrote it). The app's own notices carry their kind and facts. */
export function customerNoticeJson(notice: Notice) {
  return { id: notice.id, kind: notice.kind, pageId: notice.pageId, data: notice.data, title: notice.title, body: notice.body, createdAt: iso(notice.createdAt) }
}

export function eventJson(event: LogEvent) {
  return { ...event, at: iso(event.at) }
}

export function auditJson(entry: AuditEntry) {
  return { ...entry, at: iso(entry.at) }
}

export function appJson(settings: AppSettings) {
  return {
    open: settings.open,
    message: settings.message,
    paused: pausedJson(settings.paused),
    instagram: settings.instagram,
    weeklyOffers: settings.weeklyOffers,
    updatedAt: iso(settings.updatedAt),
    updatedBy: settings.updatedBy,
  }
}

/** Paused screens with their return time as ISO text (null when none was set). */
const pausedJson = (paused: AppSettings['paused']) => paused.map((entry) => ({ screen: entry.screen, message: entry.message, until: entry.until ? iso(entry.until) : null }))

/** What every visitor may know of the app's state: open or not (with the message), and the paused screens. */
export function publicAppJson(settings: AppSettings) {
  return { open: settings.open, message: settings.open ? '' : settings.message, paused: pausedJson(settings.paused) }
}

export type PersonJson = { name: string; email: string | null; role: User['role']; status: User['status'] }

/** Names for the accounts these ids belong to (ids that are not accounts are left out). */
export async function peopleFor(store: Store, ids: Iterable<string | null | undefined>): Promise<Record<string, PersonJson>> {
  const wanted = [...new Set([...ids].filter((id): id is string => Boolean(id)))]
  const users = await store.findUsersByIds(wanted)
  return Object.fromEntries(users.map((user) => [user.id, { name: user.name, email: user.email, role: user.role, status: user.status }]))
}

export type PageNameJson = { name: string; platform: Page['platform']; ownerId: string }

export async function pagesFor(store: Store, ids: Iterable<string | null | undefined>): Promise<Record<string, PageNameJson>> {
  const wanted = [...new Set([...ids].filter((id): id is string => Boolean(id)))]
  const pages = await store.findPagesByIds(wanted)
  return Object.fromEntries(pages.map((page) => [page.id, { name: page.name, platform: page.platform, ownerId: page.ownerId }]))
}

/** The `before` for the next page of a list: the last item's date, when the page was full. */
export function nextCursor<T>(items: readonly T[], limit: number, date: (item: T) => Date): string | null {
  const last = items.at(-1)
  return items.length === limit && last ? date(last).toISOString() : null
}
