import type { Lang } from './types'

/*
 * The Plans screen's and the order summary's words, in their own module: they load with Plans (a download of
 * its own). The word for one month, which the landing page's prices use too, stays in the main texts.
 */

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
    historyEmpty: string
    paid: string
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
}

const ckb: PlansMessages = {
  plans: {
    title: 'پلانەکان',
    packagesTab: 'پاکێجەکان',
    historyTab: 'مێژووی کڕین',
    current: (page) => `پلانی ئێستای ${page}`,
    choose: 'پاکێجێک هەڵبژێرە',
    next: 'بەردەوامبوون',
    runningTitle: 'پلانەکەت چالاکە',
    runningBody: (date) => `پلانێکی نوێ تەنها دوای کۆتاییهاتنی ئەم پلانە دەکڕدرێت، لە ${date}.`,
    historyEmpty: 'هێشتا هیچ کڕینێکت نەکردووە',
    paid: 'پارەدراو',
  },
  checkout: {
    title: 'پوختەی داواکاری',
    package: 'پاکێج',
    page: 'پەیج',
    duration: 'ماوە',
    limit: 'پۆستی چالاک',
    price: 'کۆی گشتی',
    note: 'دەروازەی پارەدان لە قۆناغی داهاتوودا دەبەسترێت. لەم وەشانەدا کڕین ڕاستەوخۆ تۆمار دەکرێت.',
    pay: 'پارەدان و چالاککردن',
    paying: 'پارەدان…',
    success: 'کڕینەکە سەرکەوتوو بوو',
    successBody: (page, date) => `پلانی ${page} تا ${date} چالاکە.`,
  },
}

const ar: PlansMessages = {
  plans: {
    title: 'الخطط',
    packagesTab: 'الباقات',
    historyTab: 'سجل المشتريات',
    current: (page) => `الخطة الحالية لـ ${page}`,
    choose: 'اختر باقة',
    next: 'متابعة',
    runningTitle: 'خطتك فعّالة',
    runningBody: (date) => `يمكن شراء خطة جديدة بعد انتهاء هذه الخطة فقط، في ${date}.`,
    historyEmpty: 'لم تشترِ أي باقة بعد',
    paid: 'مدفوع',
  },
  checkout: {
    title: 'ملخص الطلب',
    package: 'الباقة',
    page: 'الصفحة',
    duration: 'المدة',
    limit: 'المنشورات الفعّالة',
    price: 'المجموع',
    note: 'تُربط بوابة الدفع في المرحلة القادمة. في هذه النسخة يُسجَّل الشراء مباشرة.',
    pay: 'الدفع والتفعيل',
    paying: 'جارٍ الدفع…',
    success: 'تمت عملية الشراء',
    successBody: (page, date) => `خطة ${page} فعّالة حتى ${date}.`,
  },
}

const en: PlansMessages = {
  plans: {
    title: 'Plans',
    packagesTab: 'Packages',
    historyTab: 'Purchase history',
    current: (page) => `${page}: current plan`,
    choose: 'Choose a package',
    next: 'Continue',
    runningTitle: 'Your plan is active',
    runningBody: (date) => `A new plan can be bought only after this one ends, on ${date}.`,
    historyEmpty: 'No purchases yet',
    paid: 'Paid',
  },
  checkout: {
    title: 'Order summary',
    package: 'Package',
    page: 'Page',
    duration: 'Duration',
    limit: 'Active posts',
    price: 'Total',
    note: 'The payment gateway connects in the next phase. In this version the purchase is recorded directly.',
    pay: 'Pay and activate',
    paying: 'Paying…',
    success: 'Purchase complete',
    successBody: (page, date) => `${page}'s plan is active until ${date}.`,
  },
}

export const plansText: Record<Lang, PlansMessages> = { ckb, ar, en }
