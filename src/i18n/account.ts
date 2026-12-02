import type { Lang } from './types'

/*
 * Profile's account tools: the signed-in devices and what was done on each, and clearing the app's cached data.
 * They load with Profile (a download of its own).
 */

export interface AccountMessages {
  devices: {
    title: string
    body: string
    current: string
    kinds: { phone: string; tablet: string; desktop: string }
    other: string
    lastSeen: (when: string) => string
    signOut: (name: string) => string
    signOutOthers: string
    confirmOthers: (count: number) => string
    confirm: string
    signedOut: string
    signedOutOthers: (count: number) => string
    failed: string
    retry: string
  }
  activity: {
    title: string
    body: string
    all: string
    empty: string
    emptyBody: string
    otherDevice: string
    now: string
    yesterday: string
    more: string
    actions: Record<string, string>
  }
  cache: {
    title: string
    body: string
    button: string
    working: string
  }
}

const ckb: AccountMessages = {
  devices: {
    title: 'ئامێرەکان',
    body: 'ئەمانە ئەو ئامێرانەن کە بە هەژمارەکەت چوونەتە ژوورەوە.',
    current: 'ئەم ئامێرە',
    kinds: { phone: 'مۆبایل', tablet: 'تابلێت', desktop: 'کۆمپیوتەر' },
    other: 'وێبگەڕ',
    lastSeen: (when) => `دوایین چالاکی: ${when}`,
    signOut: (name) => `چوونەدەرەوە لە ${name}`,
    signOutOthers: 'چوونەدەرەوە لە هەموو ئامێرەکانی تر',
    confirmOthers: (count) => `دڵنیایت لە چوونەدەرەوە لە ${count} ئامێر؟`,
    confirm: 'دڵنیاکردنەوە',
    signedOut: 'لەو ئامێرە چوویتە دەرەوە.',
    signedOutOthers: (count) => `لە ${count} ئامێر چوویتە دەرەوە.`,
    failed: 'ئامێرەکان بار نەبوون، تکایە دووبارە هەوڵ بدەرەوە.',
    retry: 'دووبارە هەوڵدانەوە',
  },
  activity: {
    title: 'مێژووی چالاکی',
    body: 'ئەو کارانەی لە هەژمارەکەتدا ئەنجامت داون، بەپێی ڕۆژ.',
    all: 'هەموو ئامێرەکان',
    empty: 'هێشتا هیچ چالاکییەک تۆمار نەکراوە.',
    emptyBody: 'چوونەژوورەوەکان و گۆڕانکارییەکانی قاڵب و پۆستەکانت لێرە ڕیز دەکرێن.',
    otherDevice: 'ئامێرێکی تر',
    now: 'ئێستا',
    yesterday: 'دوێنێ',
    more: 'پیشاندانی زیاتر',
    actions: {
      'auth.login': 'چوونەژوورەوە',
      'auth.logout': 'چوونەدەرەوە',
      'account.created': 'دروستکردنی هەژمار',
      'device.signed_out': 'چوونەدەرەوە لە ئامێرێک',
      'devices.signed_out_others': 'چوونەدەرەوە لە ئامێرەکانی تر',
      'order.created': 'داواکردنی پلان',
      'post.changed': 'گۆڕینی ڕێکخستنی پۆست',
      'page.connected': 'بەستنەوەی پەیج',
      'page.plan_transferred': 'گواستنەوەی پلان',
      'template.created': 'دروستکردنی قاڵب',
      'template.deleted': 'سڕینەوەی قاڵب',
    },
  },
  cache: {
    title: 'پاککردنەوەی کاش',
    body: 'بەکاردێت بۆ پاککردنەوەی داتا کۆنەکان و خێراکردنی ئەپەکە.',
    button: 'پاککردنەوەی کاش',
    working: 'پاکدەکرێتەوە…',
  },
}

const ar: AccountMessages = {
  devices: {
    title: 'الأجهزة',
    body: 'هذه هي الأجهزة التي سجّلت الدخول إلى حسابك.',
    current: 'هذا الجهاز',
    kinds: { phone: 'هاتف', tablet: 'جهاز لوحي', desktop: 'حاسوب' },
    other: 'متصفح',
    lastSeen: (when) => `آخر نشاط: ${when}`,
    signOut: (name) => `تسجيل الخروج من ${name}`,
    signOutOthers: 'تسجيل الخروج من جميع الأجهزة الأخرى',
    confirmOthers: (count) => `هل تريد تسجيل الخروج من ${count} جهاز؟`,
    confirm: 'تأكيد',
    signedOut: 'تم تسجيل خروجك من ذلك الجهاز.',
    signedOutOthers: (count) => `تم تسجيل خروجك من ${count} جهاز.`,
    failed: 'تعذّر تحميل الأجهزة، يرجى المحاولة مرة أخرى.',
    retry: 'إعادة المحاولة',
  },
  activity: {
    title: 'سجل النشاط',
    body: 'الإجراءات التي قمت بها في حسابك، مرتبة حسب اليوم.',
    all: 'جميع الأجهزة',
    empty: 'لم يُسجَّل أي نشاط بعد.',
    emptyBody: 'ستُدرج هنا عمليات الدخول والتغييرات على قوالبك ومنشوراتك.',
    otherDevice: 'جهاز آخر',
    now: 'الآن',
    yesterday: 'أمس',
    more: 'عرض المزيد',
    actions: {
      'auth.login': 'تسجيل الدخول',
      'auth.logout': 'تسجيل الخروج',
      'account.created': 'إنشاء الحساب',
      'device.signed_out': 'تسجيل الخروج من جهاز',
      'devices.signed_out_others': 'تسجيل الخروج من الأجهزة الأخرى',
      'order.created': 'طلب خطة',
      'post.changed': 'تغيير إعدادات منشور',
      'page.connected': 'ربط صفحة',
      'page.plan_transferred': 'نقل خطة',
      'template.created': 'إنشاء قالب',
      'template.deleted': 'حذف قالب',
    },
  },
  cache: {
    title: 'مسح ذاكرة التخزين المؤقت',
    body: 'يُستخدم لمسح البيانات القديمة وتسريع التطبيق.',
    button: 'مسح ذاكرة التخزين',
    working: 'جارٍ المسح…',
  },
}

const en: AccountMessages = {
  devices: {
    title: 'Devices',
    body: 'These are the devices signed in to your account.',
    current: 'This device',
    kinds: { phone: 'Phone', tablet: 'Tablet', desktop: 'Computer' },
    other: 'Browser',
    lastSeen: (when) => `Last active: ${when}`,
    signOut: (name) => `Sign out of ${name}`,
    signOutOthers: 'Sign out of all other devices',
    confirmOthers: (count) => `Do you want to sign out of ${count} ${count === 1 ? 'device' : 'devices'}?`,
    confirm: 'Confirm',
    signedOut: 'You have signed out of that device.',
    signedOutOthers: (count) => `You have signed out of ${count} ${count === 1 ? 'device' : 'devices'}.`,
    failed: 'The devices could not be loaded. Please try again.',
    retry: 'Try again',
  },
  activity: {
    title: 'Activity history',
    body: 'The actions you have taken in your account, by day.',
    all: 'All devices',
    empty: 'No activity has been recorded yet.',
    emptyBody: 'Sign-ins and changes to your templates and posts will be listed here.',
    otherDevice: 'Another device',
    now: 'Now',
    yesterday: 'Yesterday',
    more: 'Show more',
    actions: {
      'auth.login': 'Signed in',
      'auth.logout': 'Signed out',
      'account.created': 'Account created',
      'device.signed_out': 'Signed out of a device',
      'devices.signed_out_others': 'Signed out of other devices',
      'order.created': 'Plan ordered',
      'post.changed': 'Post settings changed',
      'page.connected': 'Page connected',
      'page.plan_transferred': 'Plan moved',
      'template.created': 'Template created',
      'template.deleted': 'Template deleted',
    },
  },
  cache: {
    title: 'Clear cache',
    body: 'Use it to clear old data and speed up the app.',
    button: 'Clear cache',
    working: 'Clearing…',
  },
}

export const accountText: Record<Lang, AccountMessages> = { ckb, ar, en }
