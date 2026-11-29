import type { Lang } from './types'

/*
 * Profile's account tools: the WhatsApp number, the signed-in devices and what was done on each, and clearing
 * the app's cached data. They load with Profile (a download of its own).
 */

export interface AccountMessages {
  whatsapp: {
    title: string
    body: string
    label: string
    placeholder: string
    hint: string
    save: string
    change: string
    remove: string
    invalid: string
    saved: string
    removed: string
    failed: string
  }
  devices: {
    title: string
    body: string
    current: string
    kinds: { phone: string; tablet: string; desktop: string }
    other: string
    lastSeen: (when: string) => string
    signOut: (name: string) => string
    signOutLabel: string
    signOutOthers: string
    confirmOthers: (count: number) => string
    confirm: string
    signedOut: string
    signedOutOthers: (count: number) => string
    failed: string
    retry: string
    activity: (name: string) => string
  }
  activity: {
    title: string
    all: string
    empty: string
    otherDevice: string
    now: string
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
  whatsapp: {
    title: 'ژمارەی واتسئاپ',
    body: 'بۆ وەرگرتنی ئاگادارکردنەوە و نوێکارییەکانی Welambot.',
    label: 'ژمارەی مۆبایل',
    placeholder: '0750 123 4567',
    hint: 'تەنها یەک ژمارە بۆ هەر هەژمارێک.',
    save: 'پاشەکەوتکردن',
    change: 'گۆڕین',
    remove: 'لابردن',
    invalid: 'ژمارەی مۆبایل دروست نییە',
    saved: 'ژمارەکە پاشەکەوت کرا',
    removed: 'ژمارەکە لابرا',
    failed: 'پاشەکەوتکردن سەرکەوتوو نەبوو',
  },
  devices: {
    title: 'ئامێرەکان',
    body: 'ئەو ئامێرانەی بەم هەژمارە چوونەتە ژوورەوە.',
    current: 'ئەم ئامێرە',
    kinds: { phone: 'مۆبایل', tablet: 'تابلێت', desktop: 'کۆمپیوتەر' },
    other: 'وێبگەڕ',
    lastSeen: (when) => `دوایین چالاکی: ${when}`,
    signOut: (name) => `چوونەدەرەوە لە ${name}`,
    signOutLabel: 'چوونەدەرەوە',
    signOutOthers: 'چوونەدەرەوە لە ئامێرەکانی تر',
    confirmOthers: (count) => `چوونەدەرەوە لە ${count} ئامێر؟`,
    confirm: 'دڵنیاکردنەوە',
    signedOut: 'چوونەدەرەوە ئەنجامدرا',
    signedOutOthers: (count) => `چوونەدەرەوە لە ${count} ئامێر ئەنجامدرا`,
    failed: 'بارکردنی ئامێرەکان سەرکەوتوو نەبوو.',
    retry: 'دووبارە هەوڵدانەوە',
    activity: (name) => `چالاکییەکانی ${name}`,
  },
  activity: {
    title: 'مێژووی چالاکی',
    all: 'هەموو ئامێرەکان',
    empty: 'هیچ چالاکییەک تۆمار نەکراوە',
    otherDevice: 'ئامێرێکی تر',
    now: 'ئێستا',
    actions: {
      'auth.login': 'چوونەژوورەوە',
      'auth.logout': 'چوونەدەرەوە',
      'account.created': 'دروستکردنی هەژمار',
      'account.phone_set': 'پاشەکەوتکردنی ژمارەی واتسئاپ',
      'account.phone_removed': 'لابردنی ژمارەی واتسئاپ',
      'device.signed_out': 'چوونەدەرەوە لە ئامێرێک',
      'devices.signed_out_others': 'چوونەدەرەوە لە ئامێرەکانی تر',
      'order.created': 'داواکاری پلان',
      'post.changed': 'گۆڕینی ڕێکخستنی پۆست',
      'page.connected': 'بەستنەوەی پەیج',
      'page.plan_transferred': 'گواستنەوەی پلان',
      'template.created': 'دروستکردنی قاڵب',
      'template.deleted': 'سڕینەوەی قاڵب',
    },
  },
  cache: {
    title: 'پاککردنەوەی کاش',
    body: 'داتای کاتی ئەپ دەسڕێتەوە؛ هەژمار، ڕێکخستن و پەیجەکان دەمێننەوە.',
    button: 'پاککردنەوە',
    working: 'پاککردنەوە…',
  },
}

const ar: AccountMessages = {
  whatsapp: {
    title: 'رقم واتساب',
    body: 'لتلقي إشعارات Welambot وتحديثاته.',
    label: 'رقم الهاتف المحمول',
    placeholder: '0750 123 4567',
    hint: 'رقم واحد فقط لكل حساب.',
    save: 'حفظ',
    change: 'تغيير',
    remove: 'إزالة',
    invalid: 'رقم الهاتف غير صحيح',
    saved: 'تم حفظ الرقم',
    removed: 'تمت إزالة الرقم',
    failed: 'تعذّر الحفظ',
  },
  devices: {
    title: 'الأجهزة',
    body: 'الأجهزة التي سجّلت الدخول بهذا الحساب.',
    current: 'هذا الجهاز',
    kinds: { phone: 'هاتف', tablet: 'جهاز لوحي', desktop: 'حاسوب' },
    other: 'متصفح',
    lastSeen: (when) => `آخر نشاط: ${when}`,
    signOut: (name) => `تسجيل الخروج من ${name}`,
    signOutLabel: 'تسجيل الخروج',
    signOutOthers: 'تسجيل الخروج من الأجهزة الأخرى',
    confirmOthers: (count) => `تسجيل الخروج من ${count} جهاز؟`,
    confirm: 'تأكيد',
    signedOut: 'تم تسجيل الخروج',
    signedOutOthers: (count) => `تم تسجيل الخروج من ${count} جهاز`,
    failed: 'تعذّر تحميل الأجهزة.',
    retry: 'إعادة المحاولة',
    activity: (name) => `نشاط ${name}`,
  },
  activity: {
    title: 'سجل النشاط',
    all: 'كل الأجهزة',
    empty: 'لا يوجد نشاط مسجّل',
    otherDevice: 'جهاز آخر',
    now: 'الآن',
    actions: {
      'auth.login': 'تسجيل الدخول',
      'auth.logout': 'تسجيل الخروج',
      'account.created': 'إنشاء الحساب',
      'account.phone_set': 'حفظ رقم واتساب',
      'account.phone_removed': 'إزالة رقم واتساب',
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
    body: 'تُحذف بيانات التطبيق المؤقتة؛ يبقى الحساب والإعدادات والصفحات.',
    button: 'مسح',
    working: 'جارٍ المسح…',
  },
}

const en: AccountMessages = {
  whatsapp: {
    title: 'WhatsApp number',
    body: 'For Welambot notices and updates.',
    label: 'Mobile number',
    placeholder: '0750 123 4567',
    hint: 'One number per account.',
    save: 'Save',
    change: 'Change',
    remove: 'Remove',
    invalid: 'Enter a valid mobile number',
    saved: 'Number saved',
    removed: 'Number removed',
    failed: 'Could not save',
  },
  devices: {
    title: 'Devices',
    body: 'Devices signed in to this account.',
    current: 'This device',
    kinds: { phone: 'Phone', tablet: 'Tablet', desktop: 'Computer' },
    other: 'Browser',
    lastSeen: (when) => `Last active: ${when}`,
    signOut: (name) => `Sign out of ${name}`,
    signOutLabel: 'Sign out',
    signOutOthers: 'Sign out of other devices',
    confirmOthers: (count) => `Sign out of ${count} ${count === 1 ? 'device' : 'devices'}?`,
    confirm: 'Confirm',
    signedOut: 'Signed out',
    signedOutOthers: (count) => `Signed out of ${count} ${count === 1 ? 'device' : 'devices'}`,
    failed: 'The devices could not be loaded.',
    retry: 'Try again',
    activity: (name) => `Activity on ${name}`,
  },
  activity: {
    title: 'Activity history',
    all: 'All devices',
    empty: 'No activity recorded',
    otherDevice: 'Another device',
    now: 'Now',
    actions: {
      'auth.login': 'Signed in',
      'auth.logout': 'Signed out',
      'account.created': 'Account created',
      'account.phone_set': 'WhatsApp number saved',
      'account.phone_removed': 'WhatsApp number removed',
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
    body: 'Removes the app’s temporary data; your account, settings and pages stay.',
    button: 'Clear',
    working: 'Clearing…',
  },
}

export const accountText: Record<Lang, AccountMessages> = { ckb, ar, en }
