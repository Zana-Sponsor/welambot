/*
 * Dates as Welambot's customers count them: in Erbil time (UTC+3 all year; Iraq has no summer time).
 */

const ERBIL_OFFSET_MS = 3 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** The calendar day in Erbil, e.g. 2026-11-28. */
export function erbilDay(date: Date): string {
  return new Date(date.getTime() + ERBIL_OFFSET_MS).toISOString().slice(0, 10)
}

/** Midnight in Erbil at the start of that day. */
export function startOfErbilDay(date: Date): Date {
  const shifted = date.getTime() + ERBIL_OFFSET_MS
  return new Date(Math.floor(shifted / DAY_MS) * DAY_MS - ERBIL_OFFSET_MS)
}

/** Midnight in Erbil on the first day of that month. */
export function startOfErbilMonth(date: Date): Date {
  const shifted = new Date(date.getTime() + ERBIL_OFFSET_MS)
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - ERBIL_OFFSET_MS)
}

/** The same time `months` calendar months later; the 31st becomes the month's last day when it has fewer. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime())
  const day = result.getUTCDate()
  result.setUTCDate(1)
  result.setUTCMonth(result.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate()
  result.setUTCDate(Math.min(day, lastDay))
  return result
}
