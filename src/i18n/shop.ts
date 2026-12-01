import type { Lang } from './types'

/*
 * The words of what came with orders and answers by question: the template editor's new parts (what a
 * private message sends, Arabic replies, questions, the order form) and the Orders screen. They load with
 * those parts (downloads of their own), so the first download stays small. Orders' name in the menu, and the
 * template list's summary, are in the main texts.
 */

export type ShopTopicKind = 'price' | 'address' | 'delivery' | 'phone' | 'hours' | 'size' | 'custom'
export type ShopCategory = 'clothing' | 'shoes' | 'beauty' | 'cleaning' | 'food' | 'electronics' | 'other'
export type ShopField = 'phone' | 'city' | 'address' | 'size' | 'color' | 'quantity' | 'notes'
export type ShopStatus = 'incomplete' | 'received' | 'approved' | 'rejected' | 'shipped' | 'delivered' | 'cancelled'

export interface ShopMessages {
  // ---------------------------------------------------------------- the editor
  sendLegend: string
  send: { text: string; both: string; images: string }
  /** Under "images only": Meta's one message per comment, so a short text goes with the button. */
  imagesOnlyNote: string
  /** What that short text says (the app's, as the commenter receives it in Kurdish). */
  imagesOnlyText: string
  /** Beside the title of a part only the plans open. */
  paid: string
  /** For an account with no plan beyond the free one, in place of those parts: what they are, three of what they
   * add, the way to the plans. */
  lockedTitle: string
  lockedBody: string
  lockedPoints: readonly [string, string, string]
  lockedAction: string
  arabic: string
  arabicHint: string
  arabicReplies: string
  arabicReply: (n: number) => string
  arabicDm: string
  arabicEmpty: string
  topicsTitle: string
  topicsHint: string
  addTopic: string
  topicKinds: Record<ShopTopicKind, string>
  topicName: string
  topicNamePlaceholder: string
  words: string
  wordsHint: string
  newWord: string
  addWord: string
  removeWord: (word: string) => string
  topicReply: string
  topicMessage: string
  topicMessagePlaceholder: Record<ShopTopicKind, string>
  topicReplyAr: string
  topicMessageAr: string
  removeTopic: (name: string) => string
  openTopic: (name: string) => string
  /** The replies a new question starts with, in the language the owner writes (Kurdish, Arabic). */
  defaultReply: Record<ShopTopicKind, string>
  defaultReplyAr: Record<ShopTopicKind, string>
  orderTitle: string
  orderHint: string
  orderOn: string
  orderOnHint: string
  facebookOnly: string
  category: string
  categories: Record<ShopCategory, string>
  product: string
  productPlaceholder: string
  price: string
  pricePlaceholder: string
  optional: string
  questions: string
  questionsHint: string
  fields: Record<ShopField, string>
  always: string
  sizes: string
  colors: string
  cities: string
  choicesHint: string
  orderWords: string
  orderWordsHint: string
  howTitle: string
  howSteps: [string, string, string, string]
  /** The cities a new form offers, in the owner's language. */
  defaultCities: string[]
  errors: {
    words: string
    reply: string
    message: string
    images: string
    name: string
    product: string
    tooManyWords: string
  }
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
  emptyAction: string
  emptyFilter: string
  instagramTitle: string
  instagramBody: string
  /** The Orders screen of a page with no plan beyond the free one (and no orders yet). */
  freeTitle: string
  freeBody: string
  freePoints: readonly [string, string, string]
  freeAction: string
  loadMore: string
  failed: string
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
  deleteOrder: string
  deleteTitle: string
  deleteBody: string
  deleted: string
  keep: string
  saveFailed: string
  close: string
}

const ckb: ShopMessages = {
  sendLegend: 'چی بنێردرێت؟',
  send: { text: 'تەنها دەق', both: 'دەق و وێنە', images: 'تەنها وێنە' },
  imagesOnlyNote: 'فەیسبووک بۆ هەر کۆمێنتێک تەنها یەک نامە ڕێگە دەدات: نامەیەکی کورت لەگەڵ دوگمەی وێنەکان دەچێت و وێنەکان دوای دانانی دوگمەکە دەگەن.',
  imagesOnlyText: 'سڵاو 👋 وێنەکانمان بۆت ئامادە کردووە، دوگمەی خوارەوە دابگرە.',
  paid: 'پلانی پارەپێدراو',
  lockedTitle: 'ئەم تایبەتمەندییانە بۆ پلانی بێبەرامبەر بەردەست نین',
  lockedBody: 'بە بەشداریکردن لە یەکێک لە پلانەکان، ئەم بەشانە لە قاڵبەکانتدا دەکرێنەوە.',
  lockedPoints: ['وەڵامی خۆکار بەپێی پرسیار، وەک «نرخ» و «ناونیشان»', 'فۆڕمی داواکاری لە ماسنجەر', 'وەڵامدانەوەی کۆمێنتی عەرەبی بە عەرەبی'],
  lockedAction: 'بینینی پلانەکان',
  arabic: 'وەڵامی عەرەبی',
  arabicHint: 'کۆمێنتێک کە بە عەرەبی نووسرابێت، وەڵامی عەرەبی وەردەگرێت.',
  arabicReplies: 'وەڵامەکان بە عەرەبی',
  arabicReply: (n) => `وەڵامی عەرەبی ${n}`,
  arabicDm: 'نامەی تایبەت بە عەرەبی',
  arabicEmpty: 'ئەگەر بەتاڵ بێت، دەقە کوردییەکە دەچێت.',
  topicsTitle: 'وەڵام بەپێی پرسیار',
  topicsHint: 'کاتێک کۆمێنتێک یەکێک لە وشەکانی پرسیارێکی تێدابێت (وەک «نرخ»)، وەڵام و نامەی ئەو پرسیارە دەچێت؛ ئەگەر نا، وەڵامە ئاساییەکان.',
  addTopic: 'زیادکردنی پرسیار',
  topicKinds: { price: 'نرخ', address: 'ناونیشان', delivery: 'گەیاندن', phone: 'ژمارەی پەیوەندی', hours: 'کاتی کار', size: 'قەبارە و ڕەنگ', custom: 'پرسیاری تایبەت' },
  topicName: 'ناوی پرسیار',
  topicNamePlaceholder: 'وەک: گەرەنتی',
  words: 'وشەکان',
  wordsHint: 'هەر یەکێک لەم وشانە لە کۆمێنتدا بێت، ئەم وەڵامە دەچێت. نووسینی کوردی و عەرەبی هەردووکیان دەناسرێنەوە.',
  newWord: 'وشەیەکی نوێ',
  addWord: 'زیادکردن',
  removeWord: (word) => `لابردنی «${word}»`,
  topicReply: 'وەڵام لە ژێر کۆمێنت',
  topicMessage: 'نامەی تایبەت',
  topicMessagePlaceholder: {
    price: 'نموونە: نرخی ئەم بەرهەمە 25,000 دینارە.',
    address: 'نموونە: هەولێر، شەقامی 60 مەتری، نزیک بازاڕی …',
    delivery: 'نموونە: گەیاندن بۆ هەموو عێراق، 5,000 دینار.',
    phone: 'نموونە: 0750 123 4567 (واتساپیش)',
    hours: 'نموونە: هەموو ڕۆژێک لە 10ی بەیانی تا 10ی شەو.',
    size: 'نموونە: قەبارەکان S تا XXL، ڕەنگەکان ڕەش و سپی.',
    custom: 'ئەو وەڵامەی دەتەوێت بنێردرێت',
  },
  topicReplyAr: 'وەڵام بە عەرەبی',
  topicMessageAr: 'نامە بە عەرەبی',
  removeTopic: (name) => `سڕینەوەی پرسیاری «${name}»`,
  openTopic: (name) => `پرسیاری «${name}»`,
  defaultReply: {
    price: 'سڵاو بەڕێز، نرخەکەمان لە نامەی تایبەت بۆ ناردیت 🌷',
    address: 'سڵاو بەڕێز، ناونیشانەکەمان لە نامەی تایبەت بۆ ناردیت 📍',
    delivery: 'سڵاو بەڕێز، زانیاری گەیاندنمان لە نامەی تایبەت بۆ ناردیت 🚚',
    phone: 'سڵاو بەڕێز، ژمارەی پەیوەندیمان لە نامەی تایبەت بۆ ناردیت 📞',
    hours: 'سڵاو بەڕێز، کاتی کارکردنمان لە نامەی تایبەت بۆ ناردیت 🕘',
    size: 'سڵاو بەڕێز، قەبارە و ڕەنگەکانمان لە نامەی تایبەت بۆ ناردیت 📏',
    custom: 'سڵاو بەڕێز، وەڵاممان لە نامەی تایبەت بۆ ناردیت 🌷',
  },
  defaultReplyAr: {
    price: 'أهلاً بك، أرسلنا لك السعر في رسالة خاصة 🌷',
    address: 'أهلاً بك، أرسلنا لك العنوان في رسالة خاصة 📍',
    delivery: 'أهلاً بك، أرسلنا لك تفاصيل التوصيل في رسالة خاصة 🚚',
    phone: 'أهلاً بك، أرسلنا لك رقم التواصل في رسالة خاصة 📞',
    hours: 'أهلاً بك، أرسلنا لك أوقات الدوام في رسالة خاصة 🕘',
    size: 'أهلاً بك، أرسلنا لك القياسات والألوان في رسالة خاصة 📏',
    custom: 'أهلاً بك، أرسلنا لك الرد في رسالة خاصة 🌷',
  },
  orderTitle: 'فۆڕمی داواکاری',
  orderHint: 'کاتێک کەسێک لە کۆمێنت دەنووسێت «دەمەوێت»، لە ماسنجەر ژمارەی مۆبایل، شار و ناونیشانی لێ وەردەگیرێت و داواکارییەکە لە بەشی داواکارییەکان دەردەکەوێت.',
  orderOn: 'وەرگرتنی داواکاری لە ماسنجەر',
  orderOnHint: 'تەنها بۆ پەیجی فەیسبووک',
  facebookOnly: 'فۆڕمی داواکاری لە ماسنجەری فەیسبووکدا کار دەکات، نەک لە ئینستاگرام.',
  category: 'جۆری بەرهەم',
  categories: { clothing: 'جلوبەرگ', shoes: 'پێڵاو', beauty: 'جوانکاری', cleaning: 'پاککەرەوە', food: 'خواردن', electronics: 'ئەلیکترۆنی', other: 'هی تر' },
  product: 'ناوی بەرهەم',
  productPlaceholder: 'وەک: قەمیسی زستانە',
  price: 'نرخ',
  pricePlaceholder: 'وەک: 25,000 دینار',
  optional: 'ئارەزوومەندانە',
  questions: 'پرسیارەکان',
  questionsHint: 'مۆبایل، شار و ناونیشان هەمیشە دەپرسرێن؛ ژمارەی مۆبایل دەپشکنرێت کە عێراقی و دروست بێت.',
  fields: { phone: 'مۆبایل', city: 'شار', address: 'ناونیشان', size: 'قەبارە', color: 'ڕەنگ', quantity: 'دانە', notes: 'تێبینی' },
  always: 'هەمیشە',
  sizes: 'قەبارەکان',
  colors: 'ڕەنگەکان',
  cities: 'شارەکان',
  choicesHint: 'وەک دوگمە پیشان دەدرێن؛ کڕیار دەتوانێت شتێکی تریش بنووسێت.',
  orderWords: 'وشەکانی داواکردن',
  orderWordsHint: 'کۆمێنتێک یەکێک لەم وشانەی تێدابێت، فۆڕمی داواکاری بۆ دەچێت.',
  howTitle: 'چۆن کار دەکات',
  howSteps: ['کڕیار لە کۆمێنت دەنووسێت «دەمەوێت»', 'دوگمەی «داواکردن» لە نامەی تایبەتدا بۆی دەچێت', 'لە ماسنجەر پرسیارەکان وەڵام دەداتەوە', 'داواکارییەکە لە بەشی داواکارییەکان دەردەکەوێت'],
  defaultCities: ['هەولێر', 'سلێمانی', 'دهۆک', 'کەرکووک', 'هەڵەبجە', 'زاخۆ', 'ڕانیە', 'سۆران', 'بەغدا', 'بەسرە', 'موسڵ', 'نەجەف'],
  errors: {
    words: 'لانیکەم یەک وشە بنووسە.',
    reply: 'وەڵامێک بۆ ژێر کۆمێنت بنووسە.',
    message: 'نامەکە بنووسە.',
    images: 'لانیکەم یەک وێنە زیاد بکە.',
    name: 'ناوێک بۆ پرسیارەکە بنووسە.',
    product: 'ناوی بەرهەمەکە بنووسە.',
    tooManyWords: 'زۆرترین ژمارەی وشەکان 40ە.',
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
  emptyBody: 'فۆڕمی داواکاری لە قاڵبێکدا چالاک بکە؛ کاتێک کەسێک لە کۆمێنت دەنووسێت «دەمەوێت»، داواکارییەکەی لێرە دەردەکەوێت.',
  emptyAction: 'دانانی فۆڕمی داواکاری',
  emptyFilter: 'هیچ داواکارییەک بەم دۆخە نییە',
  instagramTitle: 'داواکاری تەنها بۆ پەیجی فەیسبووکە',
  instagramBody: 'فۆڕمی داواکاری لە ماسنجەری فەیسبووکدا کار دەکات؛ پەیجێکی فەیسبووک هەڵبژێرە.',
  freeTitle: 'داواکاری بۆ پلانی بێبەرامبەر بەردەست نییە',
  freeBody: 'بە بەشداریکردن لە یەکێک لە پلانەکان، داواکارییەکان لە ماسنجەرەوە وەردەگریت و لێرە بەڕێوەیان دەبەیت.',
  freePoints: ['وەرگرتنی مۆبایل، شار و ناونیشانی کڕیار لە ماسنجەر', 'گۆڕینی دۆخی داواکاری و ئاگادارکردنەوەی کڕیار', 'داگرتنی داواکارییەکان بە Excel بۆ کۆمپانیای گەیاندن'],
  freeAction: 'بینینی پلانەکان',
  loadMore: 'زیاتر',
  failed: 'داواکارییەکان بار نەبوون؛ تکایە دووبارە هەوڵ بدەرەوە.',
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
  notifyHint: 'تا 24 کاتژمێر دوای دوایین نامەی کڕیار دەکرێت.',
  notifyClosed: 'ماوەی 24 کاتژمێرەکەی ماسنجەر تەواو بووە، بۆیە کڕیار ئاگادار ناکرێتەوە.',
  changed: (status) => `دۆخ گۆڕا: ${status}`,
  told: 'کڕیار لە ماسنجەر ئاگادار کرایەوە',
  notTold: 'دۆخ گۆڕا، بەڵام کڕیار ئاگادار نەکرایەوە',
  deleteOrder: 'سڕینەوەی داواکاری',
  deleteTitle: 'ئەم داواکارییە بسڕیتەوە؟',
  deleteBody: 'زانیارییەکانی کڕیار بە یەکجاری دەسڕدرێنەوە.',
  deleted: 'داواکارییەکە سڕایەوە',
  keep: 'نەخێر، بمێنێتەوە',
  saveFailed: 'گۆڕانکارییەکە نەگەیشت؛ تکایە دووبارە هەوڵ بدەرەوە.',
  close: 'داخستن',
}

const ar: ShopMessages = {
  sendLegend: 'ماذا يُرسل؟',
  send: { text: 'نص فقط', both: 'نص وصور', images: 'صور فقط' },
  imagesOnlyNote: 'يسمح فيسبوك برسالة واحدة فقط لكل تعليق: تُرسل رسالة قصيرة مع زر الصور، وتصل الصور بعد الضغط عليه.',
  imagesOnlyText: 'أهلاً 👋 جهّزنا لك الصور، اضغط الزر في الأسفل.',
  paid: 'خطة مدفوعة',
  lockedTitle: 'هذه الميزات غير متاحة في الخطة المجانية',
  lockedBody: 'اشترك في إحدى الخطط لتُفتح هذه الأقسام في قوالبك.',
  lockedPoints: ['رد تلقائي حسب السؤال، مثل «السعر» و«العنوان»', 'استمارة الطلب في ماسنجر', 'الرد على التعليقات العربية بالعربية'],
  lockedAction: 'عرض الخطط',
  arabic: 'ردود بالعربية',
  arabicHint: 'التعليق المكتوب بالعربية يتلقى ردًا بالعربية.',
  arabicReplies: 'الردود بالعربية',
  arabicReply: (n) => `الرد بالعربية ${n}`,
  arabicDm: 'الرسالة الخاصة بالعربية',
  arabicEmpty: 'إذا تُرك فارغًا يُرسل النص الكردي.',
  topicsTitle: 'الرد حسب السؤال',
  topicsHint: 'عندما يحتوي التعليق على إحدى كلمات سؤال (مثل «سعر») يُرسل رد ورسالة ذلك السؤال، وإلا تُرسل الردود العادية.',
  addTopic: 'إضافة سؤال',
  topicKinds: { price: 'السعر', address: 'العنوان', delivery: 'التوصيل', phone: 'رقم التواصل', hours: 'أوقات الدوام', size: 'القياس واللون', custom: 'سؤال خاص' },
  topicName: 'اسم السؤال',
  topicNamePlaceholder: 'مثل: الضمان',
  words: 'الكلمات',
  wordsHint: 'إذا احتوى التعليق على أي من هذه الكلمات يُرسل هذا الرد. يُتعرّف على الكتابة الكردية والعربية كلتيهما.',
  newWord: 'كلمة جديدة',
  addWord: 'إضافة',
  removeWord: (word) => `إزالة «${word}»`,
  topicReply: 'الرد تحت التعليق',
  topicMessage: 'الرسالة الخاصة',
  topicMessagePlaceholder: {
    price: 'مثال: سعر هذا المنتج 25,000 دينار.',
    address: 'مثال: أربيل، شارع 60 متري، قرب سوق …',
    delivery: 'مثال: التوصيل لكل العراق بـ 5,000 دينار.',
    phone: 'مثال: 0750 123 4567 (واتساب أيضًا)',
    hours: 'مثال: كل يوم من 10 صباحًا حتى 10 مساءً.',
    size: 'مثال: القياسات من S إلى XXL، والألوان أسود وأبيض.',
    custom: 'الرد الذي تريد إرساله',
  },
  topicReplyAr: 'الرد بالعربية',
  topicMessageAr: 'الرسالة بالعربية',
  removeTopic: (name) => `حذف سؤال «${name}»`,
  openTopic: (name) => `سؤال «${name}»`,
  defaultReply: {
    price: 'أهلاً بك، أرسلنا لك السعر في رسالة خاصة 🌷',
    address: 'أهلاً بك، أرسلنا لك العنوان في رسالة خاصة 📍',
    delivery: 'أهلاً بك، أرسلنا لك تفاصيل التوصيل في رسالة خاصة 🚚',
    phone: 'أهلاً بك، أرسلنا لك رقم التواصل في رسالة خاصة 📞',
    hours: 'أهلاً بك، أرسلنا لك أوقات الدوام في رسالة خاصة 🕘',
    size: 'أهلاً بك، أرسلنا لك القياسات والألوان في رسالة خاصة 📏',
    custom: 'أهلاً بك، أرسلنا لك الرد في رسالة خاصة 🌷',
  },
  defaultReplyAr: {
    price: 'أهلاً بك، أرسلنا لك السعر في رسالة خاصة 🌷',
    address: 'أهلاً بك، أرسلنا لك العنوان في رسالة خاصة 📍',
    delivery: 'أهلاً بك، أرسلنا لك تفاصيل التوصيل في رسالة خاصة 🚚',
    phone: 'أهلاً بك، أرسلنا لك رقم التواصل في رسالة خاصة 📞',
    hours: 'أهلاً بك، أرسلنا لك أوقات الدوام في رسالة خاصة 🕘',
    size: 'أهلاً بك، أرسلنا لك القياسات والألوان في رسالة خاصة 📏',
    custom: 'أهلاً بك، أرسلنا لك الرد في رسالة خاصة 🌷',
  },
  orderTitle: 'استمارة الطلب',
  orderHint: 'عندما يكتب أحدهم «أريد» في التعليق، يُطلب منه في ماسنجر رقم الموبايل والمدينة والعنوان، ويظهر الطلب في قسم الطلبات.',
  orderOn: 'استلام الطلبات في ماسنجر',
  orderOnHint: 'لصفحات فيسبوك فقط',
  facebookOnly: 'تعمل استمارة الطلب في ماسنجر فيسبوك، وليس في إنستغرام.',
  category: 'نوع المنتج',
  categories: { clothing: 'ملابس', shoes: 'أحذية', beauty: 'تجميل', cleaning: 'منظفات', food: 'طعام', electronics: 'إلكترونيات', other: 'أخرى' },
  product: 'اسم المنتج',
  productPlaceholder: 'مثل: قميص شتوي',
  price: 'السعر',
  pricePlaceholder: 'مثل: 25,000 دينار',
  optional: 'اختياري',
  questions: 'الأسئلة',
  questionsHint: 'الموبايل والمدينة والعنوان تُسأل دائمًا، ويُتحقق من أن رقم الموبايل عراقي وصحيح.',
  fields: { phone: 'الموبايل', city: 'المدينة', address: 'العنوان', size: 'القياس', color: 'اللون', quantity: 'العدد', notes: 'ملاحظة' },
  always: 'دائمًا',
  sizes: 'القياسات',
  colors: 'الألوان',
  cities: 'المدن',
  choicesHint: 'تظهر كأزرار، ويمكن للزبون كتابة غيرها.',
  orderWords: 'كلمات الطلب',
  orderWordsHint: 'التعليق الذي يحتوي على إحدى هذه الكلمات تُرسل له استمارة الطلب.',
  howTitle: 'كيف يعمل',
  howSteps: ['يكتب الزبون «أريد» في التعليق', 'يصله زر «اطلب الآن» في رسالة خاصة', 'يجيب عن الأسئلة في ماسنجر', 'يظهر الطلب في قسم الطلبات'],
  defaultCities: ['أربيل', 'السليمانية', 'دهوك', 'كركوك', 'حلبجة', 'زاخو', 'رانية', 'سوران', 'بغداد', 'البصرة', 'الموصل', 'النجف'],
  errors: {
    words: 'اكتب كلمة واحدة على الأقل.',
    reply: 'اكتب ردًا تحت التعليق.',
    message: 'اكتب الرسالة.',
    images: 'أضف صورة واحدة على الأقل.',
    name: 'اكتب اسمًا للسؤال.',
    product: 'اكتب اسم المنتج.',
    tooManyWords: 'الحد الأقصى 40 كلمة.',
  },
  ordersHint: 'طلبات هذه الصفحة المرسلة من ماسنجر.',
  all: 'الكل',
  statuses: { incomplete: 'غير مكتمل', received: 'مستلم', approved: 'مقبول', rejected: 'مرفوض', shipped: 'تم الشحن', delivered: 'تم التوصيل', cancelled: 'ملغى' },
  exportExcel: 'تنزيل Excel',
  exporting: 'جارٍ التجهيز…',
  exported: 'تم تنزيل ملف Excel',
  exportFailed: 'تعذّر التنزيل، حاول مجددًا.',
  emptyTitle: 'لا توجد طلبات بعد',
  emptyBody: 'فعّل استمارة الطلب في أحد القوالب؛ عندما يكتب أحدهم «أريد» في التعليق يظهر طلبه هنا.',
  emptyAction: 'إعداد استمارة الطلب',
  emptyFilter: 'لا توجد طلبات بهذه الحالة',
  instagramTitle: 'الطلبات لصفحات فيسبوك فقط',
  instagramBody: 'تعمل استمارة الطلب في ماسنجر فيسبوك؛ اختر صفحة فيسبوك.',
  freeTitle: 'الطلبات غير متاحة في الخطة المجانية',
  freeBody: 'اشترك في إحدى الخطط لتستقبل الطلبات عبر ماسنجر وتديرها من هنا.',
  freePoints: ['استلام رقم موبايل المشتري ومدينته وعنوانه في ماسنجر', 'تغيير حالة الطلب وإبلاغ المشتري', 'تنزيل الطلبات بملف Excel لشركة التوصيل'],
  freeAction: 'عرض الخطط',
  loadMore: 'المزيد',
  failed: 'تعذّر تحميل الطلبات، حاول مجددًا.',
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
  notifyHint: 'ممكن خلال 24 ساعة من آخر رسالة للزبون.',
  notifyClosed: 'انتهت مهلة الـ 24 ساعة في ماسنجر، لذا لن يُبلَّغ الزبون.',
  changed: (status) => `تغيّرت الحالة: ${status}`,
  told: 'أُبلغ الزبون في ماسنجر',
  notTold: 'تغيّرت الحالة، لكن لم يُبلَّغ الزبون',
  deleteOrder: 'حذف الطلب',
  deleteTitle: 'حذف هذا الطلب؟',
  deleteBody: 'تُحذف بيانات الزبون نهائيًا.',
  deleted: 'حُذف الطلب',
  keep: 'لا، أبقِه',
  saveFailed: 'لم يصل التغيير، حاول مجددًا.',
  close: 'إغلاق',
}

const en: ShopMessages = {
  sendLegend: 'What to send',
  send: { text: 'Text', both: 'Both', images: 'Images' },
  imagesOnlyNote: 'Facebook allows one message per comment: a short message goes with the images button, and the images arrive once it is tapped.',
  imagesOnlyText: 'Hello 👋 your images are ready, tap the button below.',
  paid: 'Paid plan',
  lockedTitle: 'These features aren’t available on the free plan',
  lockedBody: 'Subscribe to one of the plans to open these sections in your templates.',
  lockedPoints: ['Automatic answers by question, like “price” and “address”', 'Order form in Messenger', 'Arabic replies to Arabic comments'],
  lockedAction: 'See plans',
  arabic: 'Arabic replies',
  arabicHint: 'A comment written in Arabic gets an Arabic reply.',
  arabicReplies: 'Replies in Arabic',
  arabicReply: (n) => `Arabic reply ${n}`,
  arabicDm: 'Private message in Arabic',
  arabicEmpty: 'Left empty, the Kurdish text goes.',
  topicsTitle: 'Answers by question',
  topicsHint: 'When a comment has one of a question’s words (like “price”), that question’s reply and message go; otherwise the usual replies.',
  addTopic: 'Add a question',
  topicKinds: { price: 'Price', address: 'Address', delivery: 'Delivery', phone: 'Contact number', hours: 'Opening hours', size: 'Size and colour', custom: 'Your own question' },
  topicName: 'Question name',
  topicNamePlaceholder: 'e.g. Warranty',
  words: 'Words',
  wordsHint: 'If a comment has any of these words, this answer goes. Kurdish and Arabic spellings are both recognised.',
  newWord: 'New word',
  addWord: 'Add',
  removeWord: (word) => `Remove “${word}”`,
  topicReply: 'Reply under the comment',
  topicMessage: 'Private message',
  topicMessagePlaceholder: {
    price: 'e.g. This product is 25,000 IQD.',
    address: 'e.g. Erbil, 60 Metre Road, near the … market',
    delivery: 'e.g. Delivery across Iraq for 5,000 IQD.',
    phone: 'e.g. 0750 123 4567 (WhatsApp too)',
    hours: 'e.g. Every day from 10 am to 10 pm.',
    size: 'e.g. Sizes S to XXL, in black and white.',
    custom: 'The answer you want to send',
  },
  topicReplyAr: 'Reply in Arabic',
  topicMessageAr: 'Message in Arabic',
  removeTopic: (name) => `Remove the “${name}” question`,
  openTopic: (name) => `The “${name}” question`,
  defaultReply: {
    price: 'Hello, we sent you the price in a private message 🌷',
    address: 'Hello, we sent you our address in a private message 📍',
    delivery: 'Hello, we sent you the delivery details in a private message 🚚',
    phone: 'Hello, we sent you our contact number in a private message 📞',
    hours: 'Hello, we sent you our opening hours in a private message 🕘',
    size: 'Hello, we sent you the sizes and colours in a private message 📏',
    custom: 'Hello, we sent you the answer in a private message 🌷',
  },
  defaultReplyAr: ar.defaultReplyAr,
  orderTitle: 'Order form',
  orderHint: 'When someone writes “I want” in a comment, Messenger asks their mobile number, city and address, and the order shows under Orders.',
  orderOn: 'Take orders in Messenger',
  orderOnHint: 'Facebook pages only',
  facebookOnly: 'The order form works in Facebook Messenger, not on Instagram.',
  category: 'Kind of product',
  categories: { clothing: 'Clothing', shoes: 'Shoes', beauty: 'Beauty', cleaning: 'Cleaning', food: 'Food', electronics: 'Electronics', other: 'Other' },
  product: 'Product',
  productPlaceholder: 'e.g. Winter shirt',
  price: 'Price',
  pricePlaceholder: 'e.g. 25,000 IQD',
  optional: 'Optional',
  questions: 'Questions',
  questionsHint: 'Mobile, city and address are always asked; the mobile number is checked to be a valid Iraqi one.',
  fields: { phone: 'Mobile', city: 'City', address: 'Address', size: 'Size', color: 'Colour', quantity: 'Quantity', notes: 'Note' },
  always: 'Always',
  sizes: 'Sizes',
  colors: 'Colours',
  cities: 'Cities',
  choicesHint: 'Shown as buttons; the buyer can type another.',
  orderWords: 'Order words',
  orderWordsHint: 'A comment with one of these words gets the order form.',
  howTitle: 'How it works',
  howSteps: ['The buyer writes “I want” in a comment', 'An “Order” button comes in a private message', 'They answer the questions in Messenger', 'The order shows under Orders'],
  defaultCities: ['Erbil', 'Sulaymaniyah', 'Duhok', 'Kirkuk', 'Halabja', 'Zakho', 'Ranya', 'Soran', 'Baghdad', 'Basra', 'Mosul', 'Najaf'],
  errors: {
    words: 'Add at least one word.',
    reply: 'Write a reply for under the comment.',
    message: 'Write the message.',
    images: 'Add at least one image.',
    name: 'Give the question a name.',
    product: 'Write the product’s name.',
    tooManyWords: 'At most 40 words.',
  },
  ordersHint: 'This page’s orders, sent from Messenger.',
  all: 'All',
  statuses: { incomplete: 'Incomplete', received: 'Received', approved: 'Approved', rejected: 'Rejected', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' },
  exportExcel: 'Download Excel',
  exporting: 'Preparing…',
  exported: 'Excel file downloaded',
  exportFailed: 'Could not download; please try again.',
  emptyTitle: 'No orders yet',
  emptyBody: 'Turn on the order form in a template; when someone writes “I want” in a comment, their order shows here.',
  emptyAction: 'Set up the order form',
  emptyFilter: 'No orders with this status',
  instagramTitle: 'Orders are for Facebook pages',
  instagramBody: 'The order form works in Facebook Messenger; choose a Facebook page.',
  freeTitle: 'Orders aren’t available on the free plan',
  freeBody: 'Subscribe to one of the plans to receive orders through Messenger and manage them here.',
  freePoints: ['The buyer’s mobile, city and address, collected in Messenger', 'Order statuses, with a message to the buyer', 'Orders as an Excel file for your delivery company'],
  freeAction: 'See plans',
  loadMore: 'Show more',
  failed: 'Orders could not load; please try again.',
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
  notifyHint: 'Possible for 24 hours after the buyer’s last message.',
  notifyClosed: 'Messenger’s 24 hours have passed, so the buyer is not told.',
  changed: (status) => `Status changed: ${status}`,
  told: 'The buyer was told in Messenger',
  notTold: 'Status changed; the buyer was not told',
  deleteOrder: 'Delete order',
  deleteTitle: 'Delete this order?',
  deleteBody: 'The buyer’s details are deleted for good.',
  deleted: 'Order deleted',
  keep: 'No, keep it',
  saveFailed: 'The change did not go through; please try again.',
  close: 'Close',
}

export const shopText: Record<Lang, ShopMessages> = { ckb, ar, en }
