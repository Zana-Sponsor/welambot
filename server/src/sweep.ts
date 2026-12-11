import type { KeyedLock } from './kit.ts'
import type { Logger } from './log.ts'
import { planNotice, sendNotice } from './notices.ts'
import { daysBefore } from './push-words.ts'
import { newId } from './security.ts'
import { postChangeDetails, type PostSettingChange, type Store } from './store.ts'
import type { Page, PostChangeSource } from './types.ts'

/*
 * Plans that end. Every few minutes (see main.ts), each page whose plan has ended gets its posts switched off
 * (each keeps its template and its like setting, so turning it on again after a new plan is one tap, and shows
 * why it went off) and its owner is told, once. Comments already stop being answered the moment the plan ends
 * (replies.ts); this makes the app show the same. A plan that ended long before this was done (an old record)
 * with no post on is finished without a notice. Pages are handled under the page lock, so a plan renewed at the
 * same moment is left as it is. Every post switched off is logged, with what did it.
 *
 * The same run switches off posts still on, on a page with no plan (left so by an older version, or by a change
 * cut short), each showing why: only once the page's own record, read again in its turn, says it has no plan.
 * When that cannot be read, or the page is no longer there, nothing changes and the problem is logged.
 *
 * The same run tells the owner of a plan with 5 days left when it ends, once for that end (a plan renewed or
 * cut short is told again for its new end). A plan given for 5 days or fewer is not: its notice that it is
 * active already said when it ends.
 *
 * The same run deletes the pictures and voice recordings for private messages that nothing uses any more.
 */

/** Pages finished per run (the next run takes the rest). */
const BATCH = 200
/** Only plans that ended this recently are worth a notice. */
const NOTIFY_WITHIN_MS = 7 * 24 * 60 * 60 * 1000
/** The owner is told this long before the plan ends. */
export const REMIND_BEFORE_MS = 5 * 24 * 60 * 60 * 1000
/**
 * Pictures and recordings no template uses (its blocks, its questions) and no offer still
 * waiting needs are deleted once they are this old: a day leaves time to finish a template after uploading.
 */
export const MEDIA_UNUSED_MS = 24 * 60 * 60 * 1000

export interface SweepResult {
  /** Plans finished. */
  closed: number
  /** Owners told their plan ends in 5 days. */
  reminded: number
  /** Posts switched off (their plan ended, or their page has no plan). */
  posts: number
  /** Unused pictures and recordings deleted. */
  media: number
}

export interface PlanSweep {
  /** Finishes the plans that have ended (one run at a time: a second call while one runs joins it). */
  run(): Promise<SweepResult>
}

/** `changed`: tells the owner's open apps that a page's posts changed, so they read them again. */
export function createPlanSweep({ store, lock, log, now, changed }: { store: Store; lock: KeyedLock; log: Logger; now: () => Date; changed?: (userId: string, pageId: string) => void }): PlanSweep {
  let running: Promise<SweepResult> | null = null

  const event = (at: Date, kind: 'activity' | 'error', action: string, userId: string | null, details: Record<string, unknown>) =>
    store
      .addEvent({ id: newId('evt'), at, kind, action, userId, ip: null, path: null, status: null, message: null, requestId: null, details })
      .catch((error: unknown) => log.error('event.failed', { action, error }))

  /** Each post setting the run turned, in the log (as its owner's): what did it and why, and when. */
  async function logChanges(page: Page, changes: readonly PostSettingChange[], source: PostChangeSource, at: Date): Promise<void> {
    for (const details of postChangeDetails(changes, source)) await event(at, 'activity', 'post.changed', page.ownerId, details)
  }

  /**
   * A problem in the check for pages with no plan, in the server's log and the console's: it could not be sure
   * (`posts.no_plan_unsure`: nothing changed), or a change failed (`posts.no_plan_failed`).
   */
  async function problem(at: Date, action: 'posts.no_plan_unsure' | 'posts.no_plan_failed', pageId: string | null, why: string, error?: unknown): Promise<void> {
    log.error(action, { pageId, why, error })
    await event(at, 'error', action, null, { pageId, why, ...(error instanceof Error ? { error: error.message } : {}) })
  }

  async function sweep(): Promise<SweepResult> {
    const at = now()
    const result: SweepResult = { closed: 0, reminded: 0, posts: 0, media: 0 }
    // Pictures and recordings left behind (a template deleted, one taken out, an upload never saved).
    try {
      const unused = await store.unusedMedia(new Date(at.getTime() - MEDIA_UNUSED_MS), BATCH)
      if (unused.length) result.media = await store.deleteMedia(unused)
    } catch (error) {
      log.error('media.sweep_failed', { error })
    }
    for (const found of await store.listEndedPlans(at, BATCH)) {
      await lock.run(found.id, async () => {
        const page = await store.findPage(found.id)
        // Renewed, removed or already finished meanwhile: nothing to do.
        if (!page?.plan || page.plan.endsAt > at || page.plan.closedAt) return
        const plan = page.plan
        const stopped = await store.deactivatePosts(page.id, 'plan_ended', at)
        await store.updatePage(page.id, { plan: { ...plan, closedAt: at } }, at)
        // Posts that stopped are never stopped quietly, however long ago the plan ended.
        if (stopped.length || at.getTime() - plan.endsAt.getTime() <= NOTIFY_WITHIN_MS) {
          await sendNotice(store, log, planNotice('plan_ended', page, { packageId: plan.packageId, posts: stopped.length }, at))
        }
        await logChanges(page, stopped, 'plan_ended', at)
        if (stopped.length) changed?.(page.ownerId, page.id)
        await event(at, 'activity', 'plan.ended', page.ownerId, { pageId: page.id, packageId: plan.packageId, stopped: stopped.length })
        result.closed += 1
        result.posts += stopped.length
      })
    }
    // Posts on, on pages with no plan: switched off only when the page's record, read again in turn, says so.
    let planless: string[] = []
    try {
      planless = await store.listPlanlessWithActivePosts(BATCH)
    } catch (error) {
      await problem(at, 'posts.no_plan_unsure', null, 'lookup_failed', error)
    }
    for (const pageId of planless) {
      await lock
        .run(pageId, async () => {
          let page: Page | null
          try {
            page = await store.findPage(pageId)
          } catch (error) {
            await problem(at, 'posts.no_plan_unsure', pageId, 'lookup_failed', error)
            return
          }
          if (!page) {
            await problem(at, 'posts.no_plan_unsure', pageId, 'page_missing')
            return
          }
          // Given a plan meanwhile: nothing to do.
          if (page.plan !== null) return
          const stopped = await store.deactivatePosts(page.id, 'no_plan', at)
          await logChanges(page, stopped, 'no_plan', at)
          if (stopped.length) {
            log.info('posts.no_plan_stopped', { pageId: page.id, posts: stopped.length })
            changed?.(page.ownerId, page.id)
          }
          result.posts += stopped.length
        })
        .catch((error: unknown) => problem(at, 'posts.no_plan_failed', pageId, 'change_failed', error))
    }
    // Plans with 5 days left (or less: the server was off when they got there), their owners not told yet.
    for (const found of await store.listEndingPlans(at, new Date(at.getTime() + REMIND_BEFORE_MS), BATCH)) {
      await lock.run(found.id, async () => {
        const page = await store.findPage(found.id)
        const plan = page?.plan
        // Ended, renewed or told meanwhile: nothing to do.
        if (!page || !plan || plan.closedAt || plan.endsAt <= at || plan.endsAt.getTime() - at.getTime() > REMIND_BEFORE_MS) return
        if (plan.endingNoticeFor?.getTime() === plan.endsAt.getTime()) return
        await store.updatePage(page.id, { plan: { ...plan, endingNoticeFor: plan.endsAt } }, at)
        if (plan.endsAt.getTime() - plan.startsAt.getTime() <= REMIND_BEFORE_MS) return
        await sendNotice(store, log, planNotice('plan_ending', page, { packageId: plan.packageId, endsAt: plan.endsAt.toISOString(), days: daysBefore(plan.endsAt, at) }, at))
        result.reminded += 1
      })
    }
    return result
  }

  return {
    run() {
      running ??= sweep().finally(() => {
        running = null
      })
      return running
    },
  }
}
