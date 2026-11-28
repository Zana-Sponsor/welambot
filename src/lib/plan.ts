import type { PlanInfo } from '../data/store'
import type { Messages } from '../i18n'

/** "Basic · 23 days left", for page lists. */
export function planLine(info: PlanInfo, t: Messages): string {
  if (!info.pkg || info.status === 'none') return t.plan.none
  const name = t.packages[info.pkg.id]
  if (info.status === 'expired') return `${name} · ${t.plan.expired}`
  return `${name} · ${t.plan.ending(info.daysLeft)}`
}
