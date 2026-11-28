import { ar } from './ar'
import { ckb } from './ckb'
import { en } from './en'
import type { Lang, Messages } from './types'

export type { Lang, Messages } from './types'

export const messages: Record<Lang, Messages> = { ckb, ar, en }

export const LANGS: readonly Lang[] = ['ckb', 'ar', 'en']

/** Each language is named in its own language, so anyone can find theirs. */
export const LANG_NAMES: Record<Lang, string> = { ckb: 'کوردی', ar: 'العربية', en: 'English' }

export const dirOf = (lang: Lang): 'rtl' | 'ltr' => (lang === 'en' ? 'ltr' : 'rtl')

// Western digits in all three languages, as agreed for Welambot.
const numberFormat = new Intl.NumberFormat('en-US')

export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

/** Parses a YYYY-MM-DD date as a local calendar date, so it never shifts by time zone. */
export function parseDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1)
}
