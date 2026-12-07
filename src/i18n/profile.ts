import type { Lang } from './types'

// The plural words these texts need, as the language files write them.
const arRules = new Intl.PluralRules('ar')
type Forms = { zero?: string; one: string; two: string; few: string; many: string; other: string }
const plural = (n: number, forms: Forms) => (forms[arRules.select(n) as keyof Forms] ?? forms.other).replace('{n}', String(n))
const days = (n: number) => plural(n, { zero: 'اليوم', one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' })
const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/*
 * The Profile screen's words, deleting the account (Profile opens it) and moving a plan (Plans opens it), in
 * their own module: they load with those screens. The language picker's name and "sign out" stay in the main
 * texts (the first download uses them).
 */

export interface ProfileMessages {
  profile: {
    title: string
    reconnect: string
    settings: string
    theme: string
    themes: { light: string; dark: string; system: string }
    transferTitle: string
  }
  /** The account's state. */
  meta: {
    connected: string
    attention: string
  }
  transfer: {
    title: string
    from: string
    choose: string
    hasPlan: string
    summary: (days: number, page: string) => string
    warning: (page: string) => string
    confirm: string
  }
  /**
   * Deleting the account, its own full screen: the title (also Profile's row and the button at its foot), the one
   * sentence, the tick that turns the button on, and the button while the server deletes, then its outcome.
   */
  leave: {
    title: string
    body: string
    check: string
    busy: string
    done: string
    failed: string
  }
}

const ckb: ProfileMessages = {
  profile: {
    title: 'پڕۆفایل',
    reconnect: 'دووبارە بەستنەوەی فەیسبووک',
    settings: 'ڕێکخستنەکان',
    theme: 'ڕووکار',
    themes: { light: 'ڕووناک', dark: 'تاریک', system: 'سیستەم' },
    transferTitle: 'گواستنەوەی پلان',
  },
  meta: {
    connected: 'بەستراوە',
    attention: 'پێویستی بە دووبارە بەستنەوەیە',
  },
  transfer: {
    title: 'گواستنەوەی پلان',
    from: 'لە پەیجی',
    choose: 'پەیجی مەبەست هەڵبژێرە',
    hasPlan: 'پلانێکی پارەپێدراوی هەیە',
    summary: (days, page) => `${days} ڕۆژ دەگوازرێتەوە بۆ ${page}.`,
    warning: (page) => `پۆستە چالاکەکانی ${page} ناچالاک دەبن.`,
    confirm: 'گواستنەوە',
  },
  leave: {
    title: 'سڕینەوەی هەژمار',
    body: 'بە سڕینەوەی هەژمارەکەت، هەموو داتا و پەیجەکانت بە هەمیشەیی دەسڕدرێنەوە و ناتوانرێت بگەڕێندرێنەوە.',
    check: 'بەڵێ، دەمەوێت هەژمارەکەم بسڕمەوە.',
    busy: 'دەسڕدرێتەوە…',
    done: 'هەژمارەکەت سڕایەوە.',
    failed: 'هەژمارەکە نەسڕایەوە. دووبارە هەوڵ بدەرەوە.',
  },
}

const ar: ProfileMessages = {
  profile: {
    title: 'الملف الشخصي',
    reconnect: 'إعادة ربط فيسبوك',
    settings: 'الإعدادات',
    theme: 'المظهر',
    themes: { light: 'فاتح', dark: 'داكن', system: 'النظام' },
    transferTitle: 'نقل الخطة',
  },
  meta: {
    connected: 'مربوط',
    attention: 'يحتاج إلى إعادة ربط',
  },
  transfer: {
    title: 'نقل الخطة',
    from: 'من صفحة',
    choose: 'اختر الصفحة المستهدفة',
    hasPlan: 'لديها خطة مدفوعة',
    summary: (n, page) => `سيُنقل ${days(n)} إلى ${page}.`,
    warning: (page) => `ستتوقف المنشورات الفعّالة في ${page}.`,
    confirm: 'نقل',
  },
  leave: {
    title: 'حذف الحساب',
    body: 'بحذف حسابك، تُحذف جميع بياناتك وصفحاتك نهائيًا ولا يمكن استعادتها.',
    check: 'نعم، أريد حذف حسابي.',
    busy: 'جارٍ الحذف…',
    done: 'تم حذف حسابك.',
    failed: 'تعذّر حذف الحساب. حاول مرة أخرى.',
  },
}

const en: ProfileMessages = {
  profile: {
    title: 'Profile',
    reconnect: 'Reconnect Facebook',
    settings: 'Settings',
    theme: 'Appearance',
    themes: { light: 'Light', dark: 'Dark', system: 'System' },
    transferTitle: 'Transfer plan',
  },
  meta: {
    connected: 'Connected',
    attention: 'Needs reconnecting',
  },
  transfer: {
    title: 'Transfer plan',
    from: 'From',
    choose: 'Choose the page',
    hasPlan: 'Has a paid plan',
    summary: (days, page) => `${s(days, 'day', 'days')} move to ${page}.`,
    warning: (page) => `Active posts on ${page} will turn off.`,
    confirm: 'Transfer',
  },
  leave: {
    title: 'Delete account',
    body: "When you delete your account, all your data and pages are permanently deleted and can't be restored.",
    check: 'Yes, I want to delete my account.',
    busy: 'Deleting…',
    done: 'Your account was deleted.',
    failed: "Couldn't delete the account. Try again.",
  },
}

export const profileText: Record<Lang, ProfileMessages> = { ckb, ar, en }
