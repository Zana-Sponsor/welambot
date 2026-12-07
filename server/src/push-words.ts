import type { NoticeData, PackageId, PushLang } from './types.ts'

/*
 * The words of a notification on a customer's device, in the language their app was in: the same title and
 * sentence the app's bell shows for the plan's three notices and the weekly offer (src/i18n, notifications). Dates and times are
 * Erbil's, where Welambot counts plans, written as the app writes them (Latin digits, the 24-hour clock).
 */

export type PushKind = 'plan_active' | 'plan_ending' | 'plan_ended' | 'weekly_offer'

export interface PushWords {
  title: string
  body: string
}

const ERBIL_MS = 3 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const MONTHS: Record<PushLang, readonly string[]> = {
  ckb: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

const PACKAGES: Record<PushLang, Record<PackageId, string>> = {
  ckb: { free: 'بێبەرامبەر', basic: 'یەک مانگ', pro: 'پرۆ', pro2: 'دوو مانگ', pro3: 'سێ مانگ' },
  ar: { free: 'مجاني', basic: 'شهر واحد', pro: 'برو', pro2: 'شهران', pro3: 'ثلاثة أشهر' },
  en: { free: 'Free', basic: '1 month', pro: 'Pro', pro2: '2 months', pro3: '3 months' },
}

const arabicRules = new Intl.PluralRules('ar')
type Forms = { zero?: string; one: string; two: string; few: string; many: string; other: string }
const plural = (n: number, forms: Forms) => {
  const category = arabicRules.select(n) as keyof Forms
  return (forms[category] ?? forms.other).replace('{n}', String(n))
}
const arabicDays = (n: number) => plural(n, { zero: 'اليوم', one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' })
const arabicPosts = (n: number) => plural(n, { zero: 'لا منشورات', one: 'منشور واحد', two: 'منشوران', few: '{n} منشورات', many: '{n} منشورًا', other: '{n} منشور' })
const english = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const pad = (n: number) => String(n).padStart(2, '0')

/** A moment as its date and time in Erbil, as the app writes them ("23ی کانوونی یەکەمی 2026، کاتژمێر 14:30"). */
export function whenText(lang: PushLang, at: Date): string {
  const erbil = new Date(at.getTime() + ERBIL_MS)
  const date = `${erbil.getUTCDate()}${lang === 'ckb' ? 'ی' : ''} ${MONTHS[lang][erbil.getUTCMonth()]}${lang === 'ckb' ? 'ی' : ''} ${erbil.getUTCFullYear()}`
  const time = `${pad(erbil.getUTCHours())}:${pad(erbil.getUTCMinutes())}`
  if (lang === 'ckb') return `${date}، کاتژمێر ${time}`
  if (lang === 'ar') return `${date}، الساعة ${time}`
  return `${date} at ${time}`
}

interface Words {
  active: (pkg: string, page: string, when: string) => PushWords
  ending: (page: string, days: number, when: string) => PushWords
  ended: (page: string, posts: number) => PushWords
  offer: (percent: number, page: string, when: string) => PushWords
}

const WORDS: Record<PushLang, Words> = {
  ckb: {
    active: (pkg, page, when) => ({ title: 'پلانەکەت چالاک کرا', body: `پلانی ${pkg} بۆ ${page} چالاک کرا و تا ${when} بەردەوام دەبێت.` }),
    ending: (page, days, when) => ({ title: `پلانی ${page} ${days} ڕۆژی ماوە`, body: `کارایە تا ${when}.` }),
    ended: (page, posts) => ({
      title: 'پلانەکەت کۆتایی هات',
      body:
        posts > 0
          ? `پلانی ${page} کۆتایی هات و وەڵامدانەوەی ${posts} پۆست ڕاگیرا؛ بۆ بەردەوامبوون، بەشداری یەکێک لە پلانەکان بکە.`
          : `پلانی ${page} کۆتایی هات؛ بۆ بەردەوامبوونی وەڵامدانەوە، بەشداری یەکێک لە پلانەکان بکە.`,
    }),
    offer: (percent, page, when) => ({ title: 'ئۆفەری تایبەت بۆتۆ!', body: `داشکاندنی ${percent}% لە هەموو پاکێجەکان بۆ ${page}، تا ${when}.` }),
  },
  ar: {
    active: (pkg, page, when) => ({ title: 'تم تفعيل خطتك', body: `تم تفعيل خطة ${pkg} لصفحة ${page} وتستمر حتى ${when}.` }),
    ending: (page, days, when) => ({ title: `تنتهي خطة ${page} خلال ${arabicDays(days)}`, body: `سارية حتى ${when}.` }),
    ended: (page, posts) => ({
      title: 'انتهت خطتك',
      body: posts > 0 ? `انتهت خطة ${page} وتوقف الرد في ${arabicPosts(posts)}؛ للمتابعة، اشترك في إحدى الخطط.` : `انتهت خطة ${page}؛ لمواصلة الرد التلقائي، اشترك في إحدى الخطط.`,
    }),
    offer: (percent, page, when) => ({ title: 'عرض خاص لك!', body: `خصم ${percent}% على كل الباقات لصفحة ${page}، حتى ${when}.` }),
  },
  en: {
    active: (pkg, page, when) => ({ title: 'Your plan is active', body: `The ${pkg} plan for ${page} is active until ${when}.` }),
    ending: (page, days, when) => ({ title: `${page}: plan ends in ${english(days, 'day', 'days')}`, body: `Valid until ${when}.` }),
    ended: (page, posts) => ({
      title: 'Your plan has ended',
      body: posts > 0 ? `The plan for ${page} has ended and replies stopped on ${english(posts, 'post', 'posts')}; subscribe to a plan to continue.` : `The plan for ${page} has ended; subscribe to a plan to keep replying.`,
    }),
    offer: (percent, page, when) => ({ title: 'A special offer for you!', body: `${percent}% off every package for ${page}, until ${when}.` }),
  },
}

/**
 * Whole days from `from` to the plan's end, counted up (4 days and 20 hours is 5), at least 1: what "5 days
 * left" says (the app counts the same way from the notice's own time).
 */
export function daysBefore(endsAt: Date, from: Date): number {
  return Math.max(1, Math.ceil((endsAt.getTime() - from.getTime()) / DAY_MS))
}

/** A notification's words for one of the plan's notices or the weekly offer, in `lang`; `sentAt` is the notice's own time. */
export function pushWords(kind: PushKind, data: NoticeData, lang: PushLang, sentAt: Date): PushWords {
  // The page's name kept apart from the sentence around it (a Latin name in a Kurdish sentence), as the app does.
  const page = data.pageName ? `⁨${data.pageName}⁩` : ''
  const pkg = data.packageId ? PACKAGES[lang][data.packageId] : ''
  const end = data.endsAt ? new Date(data.endsAt) : null
  const when = end && Number.isFinite(end.getTime()) ? whenText(lang, end) : ''
  if (kind === 'plan_active') return WORDS[lang].active(pkg, page, when)
  if (kind === 'plan_ending') return WORDS[lang].ending(page, data.days ?? (end ? daysBefore(end, sentAt) : 5), when)
  if (kind === 'weekly_offer') return WORDS[lang].offer(data.percent ?? 10, page, when)
  return WORDS[lang].ended(page, data.posts ?? 0)
}
