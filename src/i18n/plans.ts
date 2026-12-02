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
    /** While a plan runs nothing can be bought: the note in place of the packages. */
    runningTitle: string
    runningBody: (date: string) => string
    /** A multi-month package: what one month comes to. */
    perMonth: (price: string) => string
  }
  history: {
    empty: string
    emptyBody: string
    emptyAction: string
    /** The summary over the page's purchases. */
    count: string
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
    runningTitle: 'پلانەکەت چالاکە',
    runningBody: (date) => `دەتوانیت لە ${date} بەشداری پلانێکی نوێ بکەیت.`,
    perMonth: (price) => `${price} بۆ هەر مانگێک`,
  },
  history: {
    empty: 'هێشتا هیچ کڕینێکت نەکردووە',
    emptyBody: 'هەموو کڕینەکانی ئەم پەیجە لێرە تۆمار دەکرێن.',
    emptyAction: 'بینینی پاکێجەکان',
    count: 'کڕینەکان',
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
  receipt: {
    title: 'پوختەی کڕین',
    number: 'ژمارەی داواکاری',
    date: 'بەرواری داواکاری',
    paidAt: 'بەرواری پارەدان',
    method: 'شێوازی پارەدان',
    methods: { cash: 'نەختینە', transfer: 'گواستنەوەی بانکی', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'کارتی بانکی', gift: 'دیاری' },
    notFound: 'ئەم کڕینە نەدۆزرایەوە.',
    notFoundBody: 'لەوانەیە هی پەیجێکی تر بێت؛ کڕینەکانی ئەم پەیجە لە مێژووی کڕیندان.',
    support: 'پشتگیری',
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
    runningTitle: 'خطتك فعّالة',
    runningBody: (date) => `يمكنك الاشتراك في خطة جديدة في ${date}.`,
    perMonth: (price) => `${price} لكل شهر`,
  },
  history: {
    empty: 'لم تقم بأي عملية شراء بعد',
    emptyBody: 'تُسجَّل هنا جميع مشتريات هذه الصفحة.',
    emptyAction: 'عرض الباقات',
    count: 'المشتريات',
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
  receipt: {
    title: 'ملخص الشراء',
    number: 'رقم الطلب',
    date: 'تاريخ الطلب',
    paidAt: 'تاريخ الدفع',
    method: 'طريقة الدفع',
    methods: { cash: 'نقدًا', transfer: 'تحويل بنكي', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'بطاقة مصرفية', gift: 'هدية' },
    notFound: 'لم يُعثر على هذا الشراء.',
    notFoundBody: 'ربما يخصّ صفحة أخرى؛ مشتريات هذه الصفحة في سجل المشتريات.',
    support: 'الدعم',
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
    runningTitle: 'Your plan is active',
    runningBody: (date) => `You can subscribe to a new plan on ${date}.`,
    perMonth: (price) => `${price} per month`,
  },
  history: {
    empty: 'You have not made any purchases yet',
    emptyBody: 'Every purchase for this page is recorded here.',
    emptyAction: 'See packages',
    count: 'Purchases',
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
  receipt: {
    title: 'Purchase summary',
    number: 'Order number',
    date: 'Order date',
    paidAt: 'Payment date',
    method: 'Payment method',
    methods: { cash: 'Cash', transfer: 'Bank transfer', fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', card: 'Bank card', gift: 'Gift' },
    notFound: 'This purchase was not found.',
    notFoundBody: 'It may belong to another page; this page’s purchases are in the purchase history.',
    support: 'Support',
  },
}

export const plansText: Record<Lang, PlansMessages> = { ckb, ar, en }
