import type { Lang } from './types'

/*
 * The Plans screen's words: packages, the order summary (/plans/checkout/<package>), the page's purchase
 * history (/plans/history) and each purchase's summary (/plans/history/<order>). They load with Plans (a
 * download of its own). The word for one month, which the landing page's prices use too, stays in the main texts.
 */

export type PurchaseStatus = 'paid' | 'pending' | 'refunded'

export interface PlansMessages {
  plans: {
    title: string
    packagesTab: string
    historyTab: string
    current: (page: string) => string
    choose: string
    /** The button under the package list that opens the order summary. */
    next: string
    /** The plan card's labels: over the day it ends (while it runs), the day it ended, and its posts. */
    validUntil: string
    expiredOn: string
    posts: string
    /** A multi-month package: what one month comes to. */
    perMonth: (price: string) => string
  }
  history: {
    /** What was paid in all, over the page's purchases. */
    total: string
    open: (name: string) => string
    status: Record<PurchaseStatus, string>
  }
  checkout: {
    title: string
    package: string
    page: string
    duration: string
    limit: string
    /** The last row of the summary: what is paid. */
    price: string
    note: string
    pay: string
    /** On the pay button while the payment goes through. */
    paying: string
    success: string
    successBody: (page: string, date: string) => string
  }
  /** A special offer an admin sent this page: its card in Plans, and its lines in the order summary. */
  offer: {
    title: string
    /** Until when it lasts (the date is formatted). */
    until: (date: string) => string
    /** While a plan runs: its months go on the end of it, so it then ends on this date. */
    extends: (date: string) => string
    take: string
    /** The order summary: when the plan ends once the offer is paid; the note under it. */
    planEnds: string
    note: string
    /** A purchase's summary: it was bought with a special offer. */
    label: string
  }
  /** The weekly offer («ئۆفەری تایبەت بۆتۆ!»): its card over the packages, and its lines in the order summary. */
  weekly: {
    title: string
    /** Under the title: how much off every package. */
    body: (percent: number) => string
    /** Over the countdown. */
    endsIn: string
    hours: string
    minutes: string
    seconds: string
    /** The time left as a screen reader says it (each minute). */
    left: (hours: number, minutes: number) => string
    /** Under the countdown: its day and time. */
    until: (when: string) => string
    /** The order summary: the usual price, then what is taken off it. */
    listPrice: string
    discount: (percent: number) => string
  }
  receipt: {
    title: string
    number: string
    date: string
    paidAt: string
    method: string
    methods: Record<string, string>
    notFound: string
    notFoundBody: string
    support: string
    /** Where an order is, as three steps (the waiting order in Plans, and every purchase's summary): their list's name; sent, its payment, the plan on; said after a step that is done. */
    steps: { label: string; order: string; payment: string; active: string; done: string }
  }
}

const ckb: PlansMessages = {
  plans: {
    title: 'پلانەکان',
    packagesTab: 'پاکێجەکان',
    historyTab: 'مێژووی کڕین',
    current: (page) => `پلانی ئێستای ${page}`,
    choose: 'هەڵبژاردنی پاکێج',
    next: 'بەردەوامبوون',
    validUntil: 'کارایە تا',
    expiredOn: 'بەسەرچوو لە',
    posts: 'پۆستەکان',
    perMonth: (price) => `${price} بۆ هەر مانگێک`,
  },
  history: {
    total: 'کۆی پارەدراو',
    open: (name) => `پوختەی کڕینی ${name}`,
    status: { paid: 'پارەدراو', pending: 'چاوەڕێی پارەدان', refunded: 'گەڕێندرایەوە' },
  },
  checkout: {
    title: 'پوختەی داواکاری',
    package: 'پاکێج',
    page: 'پەیج',
    duration: 'ماوە',
    limit: 'پۆستی چالاک',
    price: 'کۆی گشتی',
    note: 'پلانەکەت دوای پارەدان دەست پێدەکات.',
    pay: 'پارەدان و چالاککردن',
    paying: 'پارەدان…',
    success: 'کڕین سەرکەوتوو بوو',
    successBody: (page, date) => `پلانی ${page} تا ${date} چالاکە.`,
  },
  offer: {
    title: 'ئۆفەری تایبەت بۆ تۆ',
    until: (date) => `ئۆفەرەکە تا ${date} بەردەوامە`,
    extends: (date) => `مانگەکان دەخرێنە سەر کۆتایی پلانەکەت، تا ${date}`,
    take: 'وەرگرتنی ئۆفەر',
    planEnds: 'کۆتایی پلان',
    note: 'دوای پارەدان، مانگەکان دەخرێنە سەر کۆتایی پلانە چالاکەکەت.',
    label: 'ئۆفەر',
  },
  weekly: {
    title: 'ئۆفەری تایبەت بۆتۆ!',
    body: (percent) => `داشکاندنی ${percent}% لە هەموو پاکێجەکان`,
    endsIn: 'کۆتایی دێت لە',
    hours: 'کاتژمێر',
    minutes: 'خولەک',
    seconds: 'چرکە',
    left: (hours, minutes) => `ئۆفەرەکە ${hours} کاتژمێر و ${minutes} خولەکی ماوە`,
    until: (when) => `تا ${when}`,
    listPrice: 'نرخی پاکێج',
    discount: (percent) => `داشکاندن ${percent}%`,
  },
  receipt: {
    title: 'پوختەی کڕین',
    number: 'ژمارەی داواکاری',
    date: 'بەرواری داواکاری',
    paidAt: 'بەرواری پارەدان',
    method: 'شێوازی پارەدان',
    methods: { cash: 'نەختینە', transfer: 'گواستنەوەی بانکی', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'کارتی بانکی', gift: 'دیاری' },
    notFound: 'ئەم کڕینە نەدۆزرایەوە.',
    notFoundBody: 'لەوانەیە هی پەیجێکی تر بێت.',
    support: 'پشتگیری',
    steps: { label: 'قۆناغەکانی داواکاری', order: 'داواکاری', payment: 'پارەدان', active: 'چالاکبوون', done: 'تەواوبوو' },
  },
}

const ar: PlansMessages = {
  plans: {
    title: 'الخطط',
    packagesTab: 'الباقات',
    historyTab: 'سجل المشتريات',
    current: (page) => `الخطة الحالية لـ ${page}`,
    choose: 'اختيار الباقة',
    next: 'متابعة',
    validUntil: 'سارية حتى',
    expiredOn: 'انتهت في',
    posts: 'المنشورات',
    perMonth: (price) => `${price} لكل شهر`,
  },
  history: {
    total: 'إجمالي المدفوع',
    open: (name) => `ملخص شراء ${name}`,
    status: { paid: 'مدفوع', pending: 'بانتظار الدفع', refunded: 'مسترد' },
  },
  checkout: {
    title: 'ملخص الطلب',
    package: 'الباقة',
    page: 'الصفحة',
    duration: 'المدة',
    limit: 'المنشورات الفعّالة',
    price: 'الإجمالي',
    note: 'تبدأ خطتك بعد الدفع.',
    pay: 'الدفع والتفعيل',
    paying: 'جارٍ الدفع…',
    success: 'تم الشراء بنجاح',
    successBody: (page, date) => `خطة ${page} فعّالة حتى ${date}.`,
  },
  offer: {
    title: 'عرض خاص لك',
    until: (date) => `العرض متاح حتى ${date}`,
    extends: (date) => `تُضاف الأشهر إلى نهاية خطتك، حتى ${date}`,
    take: 'احصل على العرض',
    planEnds: 'نهاية الخطة',
    note: 'بعد الدفع، تُضاف الأشهر إلى نهاية خطتك الحالية.',
    label: 'العرض',
  },
  weekly: {
    title: 'عرض خاص لك!',
    body: (percent) => `خصم ${percent}% على كل الباقات`,
    endsIn: 'ينتهي خلال',
    hours: 'ساعة',
    minutes: 'دقيقة',
    seconds: 'ثانية',
    left: (hours, minutes) => `يتبقى على العرض ${hours} ساعة و${minutes} دقيقة`,
    until: (when) => `حتى ${when}`,
    listPrice: 'سعر الباقة',
    discount: (percent) => `خصم ${percent}%`,
  },
  receipt: {
    title: 'ملخص الشراء',
    number: 'رقم الطلب',
    date: 'تاريخ الطلب',
    paidAt: 'تاريخ الدفع',
    method: 'طريقة الدفع',
    methods: { cash: 'نقدًا', transfer: 'تحويل بنكي', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'بطاقة مصرفية', gift: 'هدية' },
    notFound: 'لم يُعثر على هذا الشراء.',
    notFoundBody: 'ربما يخصّ صفحة أخرى.',
    support: 'الدعم',
    steps: { label: 'مراحل الطلب', order: 'الطلب', payment: 'الدفع', active: 'التفعيل', done: 'مكتمل' },
  },
}

const en: PlansMessages = {
  plans: {
    title: 'Plans',
    packagesTab: 'Packages',
    historyTab: 'Purchase history',
    current: (page) => `${page}’s current plan`,
    choose: 'Choose a package',
    next: 'Continue',
    validUntil: 'Valid until',
    expiredOn: 'Expired on',
    posts: 'Posts',
    perMonth: (price) => `${price} per month`,
  },
  history: {
    total: 'Total paid',
    open: (name) => `Purchase summary: ${name}`,
    status: { paid: 'Paid', pending: 'Awaiting payment', refunded: 'Refunded' },
  },
  checkout: {
    title: 'Order summary',
    package: 'Package',
    page: 'Page',
    duration: 'Duration',
    limit: 'Active posts',
    price: 'Total',
    note: 'Your plan starts once it is paid.',
    pay: 'Pay and activate',
    paying: 'Paying…',
    success: 'Purchase complete',
    successBody: (page, date) => `${page}’s plan is active until ${date}.`,
  },
  offer: {
    title: 'A special offer for you',
    until: (date) => `The offer lasts until ${date}`,
    extends: (date) => `The months go on the end of your plan, until ${date}`,
    take: 'Take the offer',
    planEnds: 'Plan ends',
    note: 'Once paid, the months go on the end of your current plan.',
    label: 'Offer',
  },
  weekly: {
    title: 'A special offer for you!',
    body: (percent) => `${percent}% off every package`,
    endsIn: 'Ends in',
    hours: 'Hours',
    minutes: 'Minutes',
    seconds: 'Seconds',
    left: (hours, minutes) => `${hours} hours and ${minutes} minutes left on the offer`,
    until: (when) => `Until ${when}`,
    listPrice: 'Package price',
    discount: (percent) => `${percent}% off`,
  },
  receipt: {
    title: 'Purchase summary',
    number: 'Order number',
    date: 'Order date',
    paidAt: 'Payment date',
    method: 'Payment method',
    methods: { cash: 'Cash', transfer: 'Bank transfer', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'Bank card', gift: 'Gift' },
    notFound: 'This purchase was not found.',
    notFoundBody: 'It may belong to another page.',
    support: 'Support',
    steps: { label: 'Order steps', order: 'Order', payment: 'Payment', active: 'Active', done: 'done' },
  },
}

export const plansText: Record<Lang, PlansMessages> = { ckb, ar, en }
