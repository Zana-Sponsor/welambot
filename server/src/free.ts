import { createHash, createHmac } from 'node:crypto'
import type { Store } from './store.ts'
import type { FreeMark, Page, User } from './types.ts'

/*
 * The free plan is given once per Facebook account, to all of its pages at once (content.ts), and never again
 * to a page that has had it. What had it is remembered by a mark (types.ts, FreeMark): a keyed one-way hash of
 * the Facebook account's id or the page's, so it outlives the account's data being deleted (facebook.ts)
 * without keeping the id, a name, or anything else. Signing up again with the same Facebook account finds the
 * mark at once, and the free plan is not offered.
 */

/**
 * The key the marks are made with: drawn from the token key (the secret page tokens are sealed with, so it
 * lives as long as they do). Without one (tests, or Facebook not set up) a fixed key stands in.
 */
export function freeMarkKey(tokenKey: Buffer | null): Buffer {
  const base = tokenKey ?? createHash('sha256').update('welambot').digest()
  return createHmac('sha256', base).update('welambot:free-plan-marks').digest()
}

const mark = (key: Buffer, text: string) => createHmac('sha256', key).update(text).digest('hex')

/** The account's mark: its Facebook id's (an account without one, by its own id). */
export const personMark = (key: Buffer, user: Pick<User, 'id' | 'facebookId'>) => mark(key, user.facebookId ? `person:${user.facebookId}` : `user:${user.id}`)

/** A page's mark: its id on Facebook or Instagram (a page without one, by its own id). */
export const pageMark = (key: Buffer, page: Pick<Page, 'id' | 'platform' | 'externalId'>) => mark(key, page.externalId ? `page:${page.platform}:${page.externalId}` : `pg:${page.id}`)

export interface FreeState {
  /** The account has had the free plan: its mark, or (from before marks were kept) one of its pages started it. */
  account: boolean
  /** The account's pages that have had it (by their own record, or their mark from an account since deleted). */
  pages: Set<string>
}

/** What of an account, and of its pages, has had the free plan. */
export async function freeState(store: Store, key: Buffer, user: Pick<User, 'id' | 'facebookId'>, pages: readonly Page[]): Promise<FreeState> {
  const person = personMark(key, user)
  const marks = new Map(pages.map((page) => [page.id, pageMark(key, page)]))
  const found = new Set((await store.findFreeMarks([person, ...marks.values()])).map((entry) => entry.id))
  return {
    account: found.has(person) || pages.some((page) => page.freeTrialAt),
    pages: new Set(pages.filter((page) => page.freeTrialAt || found.has(marks.get(page.id) ?? '')).map((page) => page.id)),
  }
}

/**
 * The marks an account leaves (before its data is deleted): its own, when it has had the free plan, and each of
 * its pages' that had it; at the time it was first started.
 */
export function marksToKeep(key: Buffer, user: Pick<User, 'id' | 'facebookId'>, pages: readonly Page[], state: FreeState, now: Date): FreeMark[] {
  const started = pages.flatMap((page) => (page.freeTrialAt ? [page.freeTrialAt] : []))
  const first = started.reduce<Date>((earliest, at) => (at < earliest ? at : earliest), now)
  const own: FreeMark[] = state.account ? [{ id: personMark(key, user), at: first }] : []
  return [...own, ...pages.filter((page) => state.pages.has(page.id)).map((page) => ({ id: pageMark(key, page), at: page.freeTrialAt ?? now }))]
}
