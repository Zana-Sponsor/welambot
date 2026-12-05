import type { KeyedLock } from './kit.ts'
import type { Logger } from './log.ts'
import { planNotice, sendNotice } from './notices.ts'
import { daysBefore } from './push-words.ts'
import { newId } from './security.ts'
import type { Store } from './store.ts'

/*
 * Plans that end. Every few minutes (see main.ts), each page whose plan has ended gets its posts switched off
 * (each keeps its template and its like setting, so turning it on again after a new plan is one tap) and its
 * owner is told, once. Comments already stop being answered the moment the plan ends (replies.ts); this makes
 * the app show the same. A plan that ended long before this was done (an old record) is finished without a
 * notice. Pages are handled under the page lock, so a plan renewed at the same moment is left as it is.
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
 * Pictures and recordings no template uses (its blocks, its products, its questions) and no offer still
 * waiting needs are deleted once they are this old: a day leaves time to finish a template after uploading.
 */
export const MEDIA_UNUSED_MS = 24 * 60 * 60 * 1000

export interface SweepResult {
  /** Plans finished. */
  closed: number
  /** Owners told their plan ends in 5 days. */
  reminded: number
  /** Posts switched off. */
  posts: number
  /** Unused pictures and recordings deleted. */
  media: number
}

export interface PlanSweep {
  /** Finishes the plans that have ended (one run at a time: a second call while one runs joins it). */
  run(): Promise<SweepResult>
}

export function createPlanSweep({ store, lock, log, now }: { store: Store; lock: KeyedLock; log: Logger; now: () => Date }): PlanSweep {
  let running: Promise<SweepResult> | null = null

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
        const stopped = await store.deactivatePosts(page.id, at)
        await store.updatePage(page.id, { plan: { ...plan, closedAt: at } }, at)
        if (at.getTime() - plan.endsAt.getTime() <= NOTIFY_WITHIN_MS) {
          await sendNotice(store, log, planNotice('plan_ended', page, { packageId: plan.packageId, posts: stopped }, at))
        }
        await store
          .addEvent({
            id: newId('evt'),
            at,
            kind: 'activity',
            action: 'plan.ended',
            userId: page.ownerId,
            ip: null,
            path: null,
            status: null,
            message: null,
            requestId: null,
            details: { pageId: page.id, packageId: plan.packageId, stopped },
          })
          .catch((error: unknown) => log.error('event.failed', { action: 'plan.ended', error }))
        result.closed += 1
        result.posts += stopped
      })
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
