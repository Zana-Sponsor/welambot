import type { Lang } from './types'

// The plural words these texts need, as the language files write them.
const arRules = new Intl.PluralRules('ar')
type Forms = { zero?: string; one: string; two: string; few: string; many: string; other: string }
const plural = (n: number, forms: Forms) => (forms[arRules.select(n) as keyof Forms] ?? forms.other).replace('{n}', String(n))
const days = (n: number) => plural(n, { zero: 'اليوم', one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' })
const postsCount = (n: number) => plural(n, { zero: 'لا منشورات', one: 'منشور واحد', two: 'منشوران', few: '{n} منشورات', many: '{n} منشورًا', other: '{n} منشور' })
const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/*
 * The Profile screen's words and moving a plan, in their own module: they load with Profile (a download of its
 * own). The language picker's name and "sign out" stay in the main texts (the first download uses them).
 */

export interface ProfileMessages {
  profile: {
    title: string
    reconnect: string
    settings: string
    theme: string
    themes: { light: string; dark: string; system: string }
    transferTitle: string
    transferBody: string
    transferButton: string
    freeNotTransferable: string
    noPaidPlan: string
    deactivateTitle: string
    deactivateBody: (count: number, page: string) => string
    deactivateButton: string
  }
  /** The Meta account card: what is connected and in what state, and how access and data are removed. */
  meta: {
    title: string
    body: string
    connected: string
    attention: string
    pages: string
    /** A page or an Instagram account that cannot answer: why, in a word or two, and the button that connects it again. */
    notConnected: string
    notConnectedInstagram: string
    noComments: string
    reconnect: string
    deleteTitle: string
    deleteBody: string
    deleteButton: string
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
}

const ckb: ProfileMessages = {
  profile: {
    title: 'پڕۆفایل',
    reconnect: 'دووبارە بەستنەوەی فەیسبووک',
    settings: 'ڕێکخستنەکان',
    theme: 'ڕووکار',
    themes: { light: 'ڕووناک', dark: 'تاریک', system: 'سیستەم' },
    transferTitle: 'گواستنەوەی پلان',
    transferBody: 'دەتوانیت پلانی پەیجەکەت بگوازیتەوە بۆ پەیجێکی دیکەی هەژمارەکەت.',
    transferButton: 'گواستنەوەی پلان',
    freeNotTransferable: 'پلانی بێبەرامبەر ناگوازرێتەوە.',
    noPaidPlan: 'ئەم پەیجە پلانێکی پارەپێدراوی چالاکی نییە.',
    deactivateTitle: 'ناچالاککردنی هەموو پۆستەکان',
    deactivateBody: (count, page) => `${count} پۆست و ڕیڵی چالاک لە ${page}`,
    deactivateButton: 'ناچالاککردنی هەموو',
  },
  meta: {
    title: 'هەژماری Meta',
    body: 'ئەو هەژمار و پەیجانەی Welambot کاریان پێ دەکات.',
    connected: 'بەستراوە',
    attention: 'پێویستی بە دووبارە بەستنەوەیە',
    pages: 'پەیج و هەژمارە بەستراوەکان',
    notConnected: 'نەبەستراوەتەوە',
    notConnectedInstagram: 'نەبەستراوەتەوە',
    noComments: 'ڕێگەی کۆمێنتەکان نەدراوە',
    reconnect: 'دووبارە بەستنەوە',
    deleteTitle: 'لابردنی دەستگەیشتن و سڕینەوەی داتا',
    deleteBody: 'بۆ سڕینەوە، Welambot لە ڕێکخستنەکانی فەیسبووک لاببە.',
    deleteButton: 'چۆنیەتیی سڕینەوە',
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
}

const ar: ProfileMessages = {
  profile: {
    title: 'الملف الشخصي',
    reconnect: 'إعادة ربط فيسبوك',
    settings: 'الإعدادات',
    theme: 'المظهر',
    themes: { light: 'فاتح', dark: 'داكن', system: 'النظام' },
    transferTitle: 'نقل الخطة',
    transferBody: 'يمكنك نقل خطة صفحتك إلى صفحة أخرى في حسابك.',
    transferButton: 'نقل الخطة',
    freeNotTransferable: 'الخطة المجانية لا تُنقل.',
    noPaidPlan: 'ليس لهذه الصفحة خطة مدفوعة فعّالة.',
    deactivateTitle: 'إيقاف كل المنشورات',
    deactivateBody: (count, page) => `${postsCount(count)} فعّالة في ${page}`,
    deactivateButton: 'إيقاف الكل',
  },
  meta: {
    title: 'حساب Meta',
    body: 'الحساب والصفحات التي يعمل بها Welambot.',
    connected: 'مربوط',
    attention: 'يحتاج إلى إعادة ربط',
    pages: 'الصفحات والحسابات المربوطة',
    notConnected: 'غير مربوطة',
    notConnectedInstagram: 'غير مربوط',
    noComments: 'لم يُمنح إذن التعليقات',
    reconnect: 'إعادة الربط',
    deleteTitle: 'إزالة الوصول وحذف البيانات',
    deleteBody: 'للحذف، أزل Welambot من إعدادات فيسبوك.',
    deleteButton: 'كيف يتم الحذف',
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
}

const en: ProfileMessages = {
  profile: {
    title: 'Profile',
    reconnect: 'Reconnect Facebook',
    settings: 'Settings',
    theme: 'Appearance',
    themes: { light: 'Light', dark: 'Dark', system: 'System' },
    transferTitle: 'Transfer plan',
    transferBody: 'You can move your page’s plan to another page in your account.',
    transferButton: 'Transfer plan',
    freeNotTransferable: 'The free plan cannot be transferred.',
    noPaidPlan: 'This page has no active paid plan.',
    deactivateTitle: 'Turn off all posts',
    deactivateBody: (count, page) => `${s(count, 'active post', 'active posts')} on ${page}`,
    deactivateButton: 'Turn off all',
  },
  meta: {
    title: 'Meta account',
    body: 'The account and pages Welambot works with.',
    connected: 'Connected',
    attention: 'Needs reconnecting',
    pages: 'Connected pages and accounts',
    notConnected: 'Not connected',
    notConnectedInstagram: 'Not connected',
    noComments: 'Comments permission not given',
    reconnect: 'Connect again',
    deleteTitle: 'Remove access and delete data',
    deleteBody: 'To delete, remove Welambot in Facebook’s settings.',
    deleteButton: 'How deletion works',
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
}

export const profileText: Record<Lang, ProfileMessages> = { ckb, ar, en }
