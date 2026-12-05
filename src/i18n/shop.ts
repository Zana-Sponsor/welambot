import type { OrderField } from '../data/demo'
import type { Lang } from './types'

/*
 * The words of what came with orders: the Orders screen, and the few the message builder (a template that has
 * one) and an order's details share. They load with those parts (downloads of their own), so the first download
 * stays small. Orders' name in the menu, and the template list's summary, are in the main texts.
 */

export type ShopField = 'phone' | 'city' | 'address' | OrderField
export type ShopStatus = 'incomplete' | 'received' | 'approved' | 'rejected' | 'shipped' | 'delivered' | 'cancelled'

export interface ShopMessages {
  // ---------------------------------------------------------------- the message builder and an order's details
  arabicDm: string
  arabicEmpty: string
  newWord: string
  addWord: string
  removeWord: (word: string) => string
  product: string
  price: string
  fields: Record<ShopField, string>
  // ---------------------------------------------------------------- the Orders screen
  ordersHint: string
  all: string
  statuses: Record<ShopStatus, string>
  exportExcel: string
  exporting: string
  exported: string
  exportFailed: string
  emptyTitle: string
  emptyBody: string
  emptyFilter: string
  emptyFilterBody: string
  /** Its way back: every order. */
  showAll: string
  instagramTitle: string
  instagramBody: string
  /** The Orders screen of a page with no plan beyond the free one (and no orders yet). */
  freeTitle: string
  freeBody: string
  freeAction: string
  loadMore: string
  failed: string
  /** Under the failure: what to check. */
  failedBody: string
  retry: string
  buyer: string
  quantity: (n: number) => string
  stepAt: (field: string) => string
  orderTitle2: string
  call: string
  whatsapp: string
  copy: string
  copied: string
  placedAt: string
  startedAt: string
  statusTitle: string
  notify: string
  notifyHint: string
  notifyClosed: string
  changed: (status: string) => string
  told: string
  notTold: string
  /** Outside Messenger's 24 hours: the buyer is told when they next write to the page. */
  queued: string
  toldReceipt: string
  /** A message waits for the buyer to write again. */
  waiting: string
  code: string
  receipt: string
  receiptPdf: string
  receiptImage: string
  receiptMaking: string
  receiptFailed: string
  /** The receipt itself (an image for the buyer, a PDF for the owner), in its own language. */
  doc: {
    title: string
    /** The buyer's picture's first line, once approved. */
    approved: string
    order: string
    delivery: string
    date: string
    status: string
    total: string
    thanks: string
    madeWith: string
  }
  deleteOrder: string
  deleteTitle: string
  deleteBody: string
  deleted: string
  keep: string
  saveFailed: string
  close: string
}

const ckb: ShopMessages = {
  arabicDm: 'نامەی تایبەت بە عەرەبی',
  arabicEmpty: 'ئەگەر بەتاڵ بێت، دەقە کوردییەکە دەچێت.',
  newWord: 'وشەیەکی نوێ',
  addWord: 'زیادکردن',
  removeWord: (word) => `لابردنی «${word}»`,
  product: 'ناوی بەرهەم',
  price: 'نرخ',
  fields: {
    phone: 'مۆبایل',
    city: 'شار',
    address: 'ناونیشان',
    model: 'مۆدێل',
    size: 'قەبارە',
    age: 'تەمەن',
    color: 'ڕەنگ',
    flavor: 'تام',
    weight: 'کێش',
    quantity: 'دانە',
    date: 'کاتی گەیاندن',
    message: 'نووسین',
    notes: 'تێبینی',
  },
  ordersHint: 'داواکارییەکانی ئەم پەیجە کە لە ماسنجەر نێردراون.',
  all: 'هەموو',
  statuses: {
    incomplete: 'ناتەواو',
    received: 'وەرگیراوە',
    approved: 'پەسەندکرا',
    rejected: 'ڕەتکرایەوە',
    shipped: 'نێردرا',
    delivered: 'گەیەندرا',
    cancelled: 'هەڵوەشێنرایەوە',
  },
  exportExcel: 'داگرتنی Excel',
  exporting: 'ئامادە دەکرێت…',
  exported: 'فایلی Excel داگیرا',
  exportFailed: 'داگرتن سەرکەوتوو نەبوو؛ تکایە دووبارە هەوڵ بدەرەوە.',
  emptyTitle: 'هێشتا هیچ داواکارییەک نییە',
  emptyBody: 'داواکارییە نوێیەکان لێرە دەردەکەون.',
  emptyFilter: 'هیچ داواکارییەک بەم دۆخە نییە',
  emptyFilterBody: 'کە گەیشتنە ئەم دۆخە، لێرە دەردەکەون.',
  showAll: 'هەموو داواکارییەکان',
  instagramTitle: 'داواکاری تەنها بۆ فەیسبووکە',
  instagramBody: 'پەیجێکی فەیسبووک هەڵبژێرە.',
  freeTitle: 'پلانی بێبەرامبەر داواکاریی نییە',
  freeBody: 'پلانێک داواکاری لە ماسنجەر وەردەگرێت.',
  freeAction: 'بینینی پلانەکان',
  loadMore: 'زیاتر',
  failed: 'داواکارییەکان بار نەبوون',
  failedBody: 'پەیوەندی ئینتەرنێتەکەت بپشکنە.',
  retry: 'دووبارە هەوڵبدەوە',
  buyer: 'کڕیار',
  quantity: (n) => `${n} دانە`,
  stepAt: (field) => `ماوە: ${field}`,
  orderTitle2: 'داواکاری',
  call: 'پەیوەندی',
  whatsapp: 'واتساپ',
  copy: 'لەبەرگرتنەوە',
  copied: 'لەبەرگیرایەوە',
  placedAt: 'کاتی داواکردن',
  startedAt: 'دەستیپێکرد',
  statusTitle: 'دۆخی داواکاری',
  notify: 'ئاگادارکردنەوەی کڕیار لە ماسنجەر',
  notifyHint: 'لەگەڵ کۆدی داواکاری دەچێت؛ کاتی پەسەندکردنیش پسووڵەکەی بۆ دەچێت.',
  notifyClosed: 'ماوەی 24 کاتژمێرەکەی ماسنجەر تێپەڕیوە؛ ئاگادارکردنەوەکە دەچێت هەر کاتێک کڕیار نامە بۆ پەیجەکە بنووسێت.',
  changed: (status) => `دۆخ گۆڕا: ${status}`,
  told: 'کڕیار لە ماسنجەر ئاگادار کرایەوە',
  notTold: 'دۆخ گۆڕا، بەڵام کڕیار ئاگادار نەکرایەوە',
  queued: 'دۆخ گۆڕا؛ کاتێک کڕیار نامە بنووسێت ئاگادار دەکرێتەوە',
  toldReceipt: 'کڕیار ئاگادار کرایەوە و پسووڵەکەی وەک PDF بۆ چوو',
  waiting: 'ئاگادارکردنەوەیەک چاوەڕێی نامەی کڕیارە',
  code: 'کۆدی داواکاری',
  receipt: 'پسووڵە',
  receiptPdf: 'PDF',
  receiptImage: 'وێنە',
  receiptMaking: 'ئامادە دەکرێت…',
  receiptFailed: 'پسووڵەکە ئامادە نەکرا؛ تکایە دووبارە هەوڵ بدەرەوە.',
  doc: {
    title: 'پسووڵەی داواکاری',
    approved: 'داواکارییەکەت پەسەندکرا',
    order: 'وردەکاری داواکاری',
    delivery: 'زانیاری گەیاندن',
    date: 'بەروار',
    status: 'دۆخ',
    total: 'کۆی گشتی',
    thanks: 'سوپاس بۆ متمانەکەت',
    madeWith: 'ئەم پسووڵەیە لە ڕێگەی Welambot دروستکراوە',
  },
  deleteOrder: 'سڕینەوەی داواکاری',
  deleteTitle: 'ئەم داواکارییە بسڕیتەوە؟',
  deleteBody: 'زانیارییەکانی کڕیار بە یەکجاری دەسڕدرێنەوە.',
  deleted: 'داواکارییەکە سڕایەوە',
  keep: 'نەخێر، بمێنێتەوە',
  saveFailed: 'گۆڕانکارییەکە نەگەیشت؛ تکایە دووبارە هەوڵ بدەرەوە.',
  close: 'داخستن',
}

const ar: ShopMessages = {
  arabicDm: 'الرسالة الخاصة بالعربية',
  arabicEmpty: 'إذا تُرك فارغًا يُرسل النص الكردي.',
  newWord: 'كلمة جديدة',
  addWord: 'إضافة',
  removeWord: (word) => `إزالة «${word}»`,
  product: 'اسم المنتج',
  price: 'السعر',
  fields: {
    phone: 'الموبايل',
    city: 'المدينة',
    address: 'العنوان',
    model: 'الموديل',
    size: 'القياس',
    age: 'العمر',
    color: 'اللون',
    flavor: 'النكهة',
    weight: 'الوزن',
    quantity: 'العدد',
    date: 'موعد التوصيل',
    message: 'النص',
    notes: 'ملاحظة',
  },
  ordersHint: 'طلبات هذه الصفحة المرسلة من ماسنجر.',
  all: 'الكل',
  statuses: { incomplete: 'غير مكتمل', received: 'مستلم', approved: 'مقبول', rejected: 'مرفوض', shipped: 'تم الشحن', delivered: 'تم التوصيل', cancelled: 'ملغى' },
  exportExcel: 'تنزيل Excel',
  exporting: 'جارٍ التجهيز…',
  exported: 'تم تنزيل ملف Excel',
  exportFailed: 'تعذّر التنزيل، حاول مجددًا.',
  emptyTitle: 'لا توجد طلبات بعد',
  emptyBody: 'تظهر الطلبات الجديدة هنا.',
  emptyFilter: 'لا توجد طلبات بهذه الحالة',
  emptyFilterBody: 'تظهر هنا عند وصولها لهذه الحالة.',
  showAll: 'كل الطلبات',
  instagramTitle: 'الطلبات لفيسبوك فقط',
  instagramBody: 'اختر صفحة فيسبوك.',
  freeTitle: 'الخطة المجانية بلا طلبات',
  freeBody: 'مع خطة، تستقبل الطلبات عبر ماسنجر.',
  freeAction: 'عرض الخطط',
  loadMore: 'المزيد',
  failed: 'تعذّر تحميل الطلبات',
  failedBody: 'تحقّق من اتصالك بالإنترنت.',
  retry: 'إعادة المحاولة',
  buyer: 'الزبون',
  quantity: (n) => `العدد ${n}`,
  stepAt: (field) => `متبقٍ: ${field}`,
  orderTitle2: 'الطلب',
  call: 'اتصال',
  whatsapp: 'واتساب',
  copy: 'نسخ',
  copied: 'تم النسخ',
  placedAt: 'وقت الطلب',
  startedAt: 'بدأ',
  statusTitle: 'حالة الطلب',
  notify: 'إبلاغ الزبون في ماسنجر',
  notifyHint: 'تصل مع رمز الطلب، وعند القبول يصل الإيصال أيضًا.',
  notifyClosed: 'انتهت مهلة الـ 24 ساعة في ماسنجر؛ يصل الإشعار عندما يراسل الزبون الصفحة.',
  changed: (status) => `تغيّرت الحالة: ${status}`,
  told: 'أُبلغ الزبون في ماسنجر',
  notTold: 'تغيّرت الحالة، لكن لم يُبلَّغ الزبون',
  queued: 'تغيّرت الحالة؛ سيُبلَّغ الزبون عندما يراسل الصفحة',
  toldReceipt: 'أُبلغ الزبون ووصله الإيصال بصيغة PDF',
  waiting: 'إشعار ينتظر رسالة من الزبون',
  code: 'رمز الطلب',
  receipt: 'الإيصال',
  receiptPdf: 'PDF',
  receiptImage: 'صورة',
  receiptMaking: 'جارٍ التجهيز…',
  receiptFailed: 'تعذّر تجهيز الإيصال، حاول مجددًا.',
  doc: {
    title: 'إيصال الطلب',
    approved: 'تم قبول طلبك',
    order: 'تفاصيل الطلب',
    delivery: 'معلومات التوصيل',
    date: 'التاريخ',
    status: 'الحالة',
    total: 'المجموع',
    thanks: 'شكرًا لثقتك',
    madeWith: 'أُنشئ هذا الإيصال عبر Welambot',
  },
  deleteOrder: 'حذف الطلب',
  deleteTitle: 'حذف هذا الطلب؟',
  deleteBody: 'تُحذف بيانات الزبون نهائيًا.',
  deleted: 'حُذف الطلب',
  keep: 'لا، أبقِه',
  saveFailed: 'لم يصل التغيير، حاول مجددًا.',
  close: 'إغلاق',
}

const en: ShopMessages = {
  arabicDm: 'Private message in Arabic',
  arabicEmpty: 'Left empty, the Kurdish text goes.',
  newWord: 'New word',
  addWord: 'Add',
  removeWord: (word) => `Remove “${word}”`,
  product: 'Product',
  price: 'Price',
  fields: {
    phone: 'Mobile',
    city: 'City',
    address: 'Address',
    model: 'Model',
    size: 'Size',
    age: 'Age',
    color: 'Colour',
    flavor: 'Flavour',
    weight: 'Weight',
    quantity: 'Quantity',
    date: 'Delivery time',
    message: 'Message',
    notes: 'Note',
  },
  ordersHint: 'This page’s orders, sent from Messenger.',
  all: 'All',
  statuses: { incomplete: 'Incomplete', received: 'Received', approved: 'Approved', rejected: 'Rejected', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' },
  exportExcel: 'Download Excel',
  exporting: 'Preparing…',
  exported: 'Excel file downloaded',
  exportFailed: 'Could not download; please try again.',
  emptyTitle: 'No orders yet',
  emptyBody: 'New orders show up here.',
  emptyFilter: 'No orders with this status',
  emptyFilterBody: 'They show up here once they reach it.',
  showAll: 'All orders',
  instagramTitle: 'Orders are for Facebook pages',
  instagramBody: 'Choose a Facebook page.',
  freeTitle: 'No orders on the free plan',
  freeBody: 'A plan takes orders in Messenger.',
  freeAction: 'See plans',
  loadMore: 'Show more',
  failed: 'Orders could not load',
  failedBody: 'Check your internet connection.',
  retry: 'Try again',
  buyer: 'Buyer',
  quantity: (n) => `× ${n}`,
  stepAt: (field) => `Left at: ${field}`,
  orderTitle2: 'Order',
  call: 'Call',
  whatsapp: 'WhatsApp',
  copy: 'Copy',
  copied: 'Copied',
  placedAt: 'Ordered',
  startedAt: 'Started',
  statusTitle: 'Order status',
  notify: 'Tell the buyer in Messenger',
  notifyHint: 'Sent with the order code; on approval the receipt goes too.',
  notifyClosed: 'Messenger’s 24 hours have passed; the message goes when the buyer next writes to the page.',
  changed: (status) => `Status changed: ${status}`,
  told: 'The buyer was told in Messenger',
  notTold: 'Status changed; the buyer was not told',
  queued: 'Status changed; the buyer is told when they next write to the page',
  toldReceipt: 'The buyer was told and got the receipt as a PDF',
  waiting: 'A message is waiting for the buyer',
  code: 'Order code',
  receipt: 'Receipt',
  receiptPdf: 'PDF',
  receiptImage: 'Image',
  receiptMaking: 'Preparing…',
  receiptFailed: 'The receipt could not be made; please try again.',
  doc: {
    title: 'Order receipt',
    approved: 'Your order is approved',
    order: 'Order details',
    delivery: 'Delivery details',
    date: 'Date',
    status: 'Status',
    total: 'Total',
    thanks: 'Thank you for your trust',
    madeWith: 'Receipt made with Welambot',
  },
  deleteOrder: 'Delete order',
  deleteTitle: 'Delete this order?',
  deleteBody: 'The buyer’s details are deleted for good.',
  deleted: 'Order deleted',
  keep: 'No, keep it',
  saveFailed: 'The change did not go through; please try again.',
  close: 'Close',
}

export const shopText: Record<Lang, ShopMessages> = { ckb, ar, en }
