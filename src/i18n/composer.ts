import type { ReplyBlock } from '../data/demo'
import type { ComposerStrings, PresetId } from '../screens/compose'
import type { Lang } from './types'

/*
 * The words of the "Message to the buyer" composer: the six ready layouts, the parts a message is made of (text,
 * voice, pictures, products), the voice recorder, the products' editor, and the preview's own labels. They load with
 * the template editor (a download of its own), so the first download stays small. What the buyer reads is not here:
 * those are the app's own words in Kurdish (screens/compose.ts `BUYER`), the same ones the server sends.
 */

/** Why a voice could not be recorded, read from a file, or kept: one line each, saying what to do. */
export interface VoiceErrors {
  blocked: string
  nomic: string
  busy: string
  unsupported: string
  failed: string
  lost: string
  short: string
  type: string
  size: string
  long: string
  upload: string
  invalid: string
  tooMany: string
}

export interface ComposerMessages {
  title: string
  hint: string
  presetsLabel: string
  presets: Record<PresetId, string>
  /** The inline question when a ready layout would take away what is already filled in. */
  presetLoses: (what: string) => string
  presetSwitch: string
  presetKeep: string
  blocks: Record<ReplyBlock, string>
  /** Under a part's name: the first part goes as the first message, the others after the buyer's tap or reply. */
  sentFirst: string
  sentAfter: string
  moveUp: (block: string) => string
  moveDown: (block: string) => string
  remove: (block: string) => string
  removed: (block: string) => string
  addTitle: string
  add: (block: string) => string
  blocksEmpty: string
  /** The words before the voice, the pictures' card, the products' cover card: one field for the first of those. */
  headline: Record<'voice' | 'images' | 'products', { label: string; hint: string }>
  moreButton: { label: string; hint: string }
  voice: {
    record: string
    stop: string
    upload: string
    play: string
    pause: string
    again: string
    remove: string
    recording: string
    ready: string
    preparing: string
    uploading: string
    maxNote: string
    empty: string
    /** The Kurdish voice's title, shown only beside the Arabic one. */
    kurdish: string
    arabic: string
    arabicHint: string
    seconds: (n: number) => string
    level: string
    /** The browser could not play the recording back. */
    playFailed: string
    errors: VoiceErrors
  }
  pictures: { hint: (max: number) => string }
  products: {
    hint: string
    add: string
    untitled: string
    count: (n: number, max: number) => string
    pictures: string
    picturesHint: (max: number) => string
    name: string
    namePlaceholder: string
    nameAr: string
    price: string
    pricePlaceholder: string
    line: string
    linePlaceholder: string
    lineAr: string
    left: (n: number) => string
    over: (n: number) => string
    sizes: string
    colors: string
    choicesHint: string
    inStock: string
    inStockHint: string
    stockOn: string
    stockOff: string
    moveUp: (name: string) => string
    moveDown: (name: string) => string
    duplicate: (name: string) => string
    remove: (name: string) => string
    removed: (name: string) => string
    open: (name: string) => string
    close: (name: string) => string
    /** In the order form: the product and its price now come from the products. */
    orderNote: string
  }
  preview: {
    first: string
    after: string
    platform: string
    facebook: string
    instagram: string
    tapNote: (label: string) => string
    noMore: string
    voice: (seconds: number) => string
    album: (n: number) => string
    instagramNote: string
    /** The sample post's words, and the platform's own words under a post and a comment. */
    post: string
    like: string
    comment: string
    share: string
    reply: string
    now: string
    /** The sample post's counts, as the platform words them: its likes (Instagram), and its two comments. */
    likes: (n: number) => string
    comments: string
    /** Which of the template's reply texts the preview shows: one is chosen at random for each comment. */
    replyOf: (n: number, total: number) => string
  }
  lock: { title: string; body: string; action: string; chip: string }
  /** The checks before saving (screens/compose.ts `checkComposer`). */
  errors: ComposerStrings
}

const ckb: ComposerMessages = {
  title: 'نامە بۆ کڕیار',
  hint: 'بلۆکی یەکەم یەکسەر دەچێت؛ ئەوانی تر دوای وەڵامی کڕیار.',
  presetsLabel: 'شێوازی ئامادە',
  presets: { text: 'دەق', textVoice: 'دەق و دەنگ', voice: 'تەنها دەنگ', voicePictures: 'دەنگ و وێنە', textPictures: 'دەق و وێنە', products: 'بەرهەمەکان' },
  presetLoses: (what) => `ئەم گۆڕینە ئەمانە لادەبات: ${what}`,
  presetSwitch: 'گۆڕین',
  presetKeep: 'هێشتنەوە',
  blocks: { text: 'دەق', voice: 'دەنگ', images: 'وێنە', products: 'بەرهەمەکان' },
  sentFirst: 'وەک یەکەم نامە دەچێت',
  sentAfter: 'دوای داگرتن یان وەڵام دەچێت',
  moveUp: (block) => `بردنە سەرەوەی «${block}»`,
  moveDown: (block) => `بردنە خوارەوەی «${block}»`,
  remove: (block) => `لابردنی «${block}»`,
  removed: (block) => `«${block}» لابرا`,
  addTitle: 'زیادکردن بۆ نامەکە',
  add: (block) => `زیادکردنی ${block}`,
  blocksEmpty: 'هێشتا هیچ بلۆکێک نییە؛ شێوازێک هەڵبژێرە یان لە خوارەوە بلۆکێک زیاد بکە.',
  headline: {
    voice: { label: 'دێڕێک پێش دەنگەکە (ئینستاگرام)', hint: 'لە فەیسبووک دەنگەکە بە تەنها دەچێت؛ لە ئینستاگرام ئەم دێڕە دەچێت و دوای ئەوە دوگمەی «گوێ بگرە». بەتاڵ = دێڕێکی ئامادە.' },
    images: { label: 'سەردێڕی کارتی وێنەکان', hint: 'بەتاڵ = یەکەم دێڕی دەقەکە، یان دێڕێکی ئامادە.' },
    products: { label: 'سەردێڕی کارتی بەرهەمەکان', hint: 'کاتێک چەند بەرهەمێک هەبێت دەردەکەوێت و ژمارەی جۆرەکانی لەگەڵ دەنووسرێت.' },
  },
  moreButton: { label: 'وشەی دوگمەی بەردەوامبوون', hint: 'ئەو دوگمەیەی کڕیار دایدەگرێت تا بەشی تری نامەکە بگات. بەتاڵ = وشەیەکی ئامادە کە لەگەڵ بلۆکی دواتر دێت. تا 20 پیت.' },
  voice: {
    record: 'تۆمارکردن',
    stop: 'وەستاندن',
    upload: 'بارکردنی فایل',
    play: 'لێدان',
    pause: 'ڕاگرتن',
    again: 'دووبارە تۆمارکردن',
    remove: 'سڕینەوەی دەنگ',
    recording: 'تۆمار دەکرێت…',
    ready: 'دەنگەکە ئامادەیە',
    preparing: 'دەنگەکە ئامادە دەکرێت…',
    uploading: 'دەنگەکە دەنێردرێت…',
    maxNote: 'تا 2 خولەک',
    empty: 'دەنگێک تۆمار بکە یان فایلێکی دەنگ بار بکە.',
    kurdish: 'دەنگی کوردی',
    arabic: 'دەنگی عەرەبی',
    arabicHint: 'ئارەزوومەندانە: ئەگەر بەتاڵ بێت، دەنگە کوردییەکە دەچێت.',
    seconds: (n) => `${n} چرکە`,
    level: 'ئاستی دەنگ',
    playFailed: 'دەنگەکە نەلێدرا؛ تکایە دووبارە هەوڵ بدەرەوە.',
    errors: {
      blocked: 'مایکرۆفۆن ڕێگەپێنەدراوە. لە ڕێکخستنەکانی وێبگەڕ ڕێگەی پێ بدە بۆ ئەم ماڵپەڕە، یان فایلێکی دەنگ بار بکە.',
      nomic: 'هیچ مایکرۆفۆنێک نەدۆزرایەوە. مایکرۆفۆنێک بلکێنە یان فایلێکی دەنگ بار بکە.',
      busy: 'مایکرۆفۆن لەلایەن بەرنامەیەکی ترەوە بەکاردێت. دایبخە و دووبارە هەوڵ بدەرەوە.',
      unsupported: 'ئەم وێبگەڕە ناتوانێت تۆمار بکات. فایلێکی دەنگ بار بکە.',
      failed: 'تۆمارکردن سەرنەکەوت؛ تکایە دووبارە هەوڵ بدەرەوە.',
      lost: 'مایکرۆفۆن پچڕا؛ ئەوەی تۆمارکرابوو هەڵگیرا.',
      short: 'دەنگەکە زۆر کورتە؛ بەلانی کەم نیو چرکە تۆمار بکە.',
      type: 'ئەم فایلە وەک دەنگ نەخوێنرایەوە. فایلی m4a، mp3، aac، wav یان ogg بەکاربهێنە.',
      size: 'فایلەکە لە 10 مێگابایت گەورەترە.',
      long: 'دەنگەکە لە 2 خولەک درێژترە.',
      upload: 'دەنگەکە نەنێردرا؛ تکایە دووبارە هەوڵ بدەرەوە.',
      invalid: 'سێرڤەر ئەم دەنگەی قبووڵ نەکرد؛ تکایە دووبارە تۆماری بکە.',
      tooMany: 'گەیشتوویتە زۆرترین ژمارەی دەنگە هەڵگیراوەکان؛ چەند دەنگێک لە قاڵبەکانت بسڕەوە.',
    },
  },
  pictures: { hint: (max) => `تا ${max} وێنە.` },
  products: {
    hint: 'هەر بەرهەمێک کارتێکی جیایە لە نامەکەدا. تا 10 بەرهەم.',
    add: 'زیادکردنی بەرهەم',
    untitled: 'بەرهەمی نوێ',
    count: (n, max) => `${n} لە ${max}`,
    pictures: 'وێنەی بەرهەم',
    picturesHint: (max) => `تا ${max} وێنە؛ یەکەمیان لەسەر کارتەکە دەردەکەوێت.`,
    name: 'ناوی بەرهەم',
    namePlaceholder: 'نموونە: پێڵاوی وەرزشی',
    nameAr: 'ناوی بەرهەم بە عەرەبی',
    price: 'نرخ',
    pricePlaceholder: 'نموونە: 25,000 دینار',
    line: 'دێڕێکی کورت',
    linePlaceholder: 'نموونە: قەبارەی 40 تا 45',
    lineAr: 'دێڕی کورت بە عەرەبی',
    left: (n) => `${n} پیت ماوە`,
    over: (n) => `${n} پیت زیادە`,
    sizes: 'قەبارەکان',
    colors: 'ڕەنگەکان',
    choicesHint: 'کڕیار لە فۆڕمی داواکاری لەمانە هەڵدەبژێرێت. بەتاڵ = لیستی گشتیی فۆڕمەکە.',
    inStock: 'بەردەستە',
    inStockHint: 'ئەگەر بکوژێنرێتەوە، کارتی ئەم بەرهەمە نانێردرێت.',
    stockOn: 'بەردەستە',
    stockOff: 'تەواو بووە',
    moveUp: (name) => `بردنە سەرەوەی «${name}»`,
    moveDown: (name) => `بردنە خوارەوەی «${name}»`,
    duplicate: (name) => `لەبەرگرتنەوەی «${name}»`,
    remove: (name) => `سڕینەوەی «${name}»`,
    removed: (name) => `«${name}» سڕایەوە`,
    open: (name) => `کردنەوەی «${name}»`,
    close: (name) => `داخستنی «${name}»`,
    orderNote: 'بەرهەم و نرخ لە بلۆکی بەرهەمەکانەوە وەردەگیرێن؛ هەر کارتێک دوگمەی «داواکردن»ی خۆی هەیە.',
  },
  preview: {
    first: 'نامەی یەکەم',
    after: 'دوای داگرتن',
    platform: 'پلاتفۆرم',
    facebook: 'فەیسبووک',
    instagram: 'ئینستاگرام',
    tapNote: (label) => `دوای داگرتنی «${label}»، یان کاتێک کڕیار یەکەم وەڵام دەنووسێت`,
    noMore: 'دوای نامەی یەکەم هیچی تر نانێردرێت.',
    voice: (seconds) => `پەیامی دەنگی · ${seconds} چرکە`,
    album: (n) => `${n} وێنە`,
    instagramNote: 'ئینستاگرام: نامەی یەکەم تەنها دەقە و دوگمەکان وەک وەڵامی خێرا دەردەکەون.',
    post: 'کاڵای نوێمان گەیشت. بۆ زانینی نرخ کۆمێنت بنووسە.',
    like: 'لایک',
    comment: 'کۆمێنت',
    share: 'هاوبەشکردن',
    reply: 'وەڵام',
    now: 'ئێستا',
    likes: (n) => `${n} لایک`,
    comments: '2 کۆمێنت',
    replyOf: (n, total) => `وەڵامی ${n} لە ${total}`,
  },
  lock: {
    title: 'دەنگ و بەرهەم بۆ پلانە پارەدارەکانن',
    body: 'دەق و وێنە لە هەموو پلانەکاندا هەیە.',
    action: 'بینینی پلانەکان',
    chip: 'پارەدار',
  },
  errors: {
    noBlocks: 'تکایە بەلانی کەم یەک بلۆک بۆ نامەکە زیاد بکە.',
    text: 'تکایە دەقی نامەکە بنووسە.',
    textLong: 'نامەکە زۆر درێژە؛ ئینستاگرام تەنها نامەی کورتتر وەردەگرێت. تکایە کورتی بکەرەوە.',
    voice: 'تکایە دەنگێک تۆمار بکە یان فایلێک بار بکە.',
    voiceBusy: 'تکایە چاوەڕێ بکە تا دەنگەکە ئامادە دەبێت.',
    images: 'تکایە بەلانی کەم یەک وێنە زیاد بکە.',
    imagesBusy: 'تکایە چاوەڕێ بکە تا وێنەکان ئامادە دەبن.',
    products: 'تکایە بەلانی کەم یەک بەرهەم زیاد بکە.',
    productName: 'تکایە ناوی بەرهەمەکە بنووسە.',
    productImages: 'تکایە بەلانی کەم یەک وێنە بۆ بەرهەمەکە زیاد بکە.',
    productImagesBusy: 'تکایە چاوەڕێ بکە تا وێنەکانی بەرهەم ئامادە دەبن.',
    productLine: 'نرخ و دێڕە کورتەکە پێکەوە دەبێت لە 80 پیت زیاتر نەبن.',
  },
}

const ar: ComposerMessages = {
  title: 'رسالة للمشتري',
  hint: 'يُرسل الجزء الأول فورًا؛ والبقية بعد رد المشتري.',
  presetsLabel: 'تخطيط جاهز',
  presets: { text: 'نص', textVoice: 'نص وصوت', voice: 'صوت فقط', voicePictures: 'صوت وصور', textPictures: 'نص وصور', products: 'المنتجات' },
  presetLoses: (what) => `هذا التغيير يزيل: ${what}`,
  presetSwitch: 'تغيير',
  presetKeep: 'إبقاء ما لدي',
  blocks: { text: 'النص', voice: 'الصوت', images: 'الصور', products: 'المنتجات' },
  sentFirst: 'يُرسل أولًا',
  sentAfter: 'يُرسل بعد الضغط أو الرد',
  moveUp: (block) => `تحريك «${block}» للأعلى`,
  moveDown: (block) => `تحريك «${block}» للأسفل`,
  remove: (block) => `إزالة «${block}»`,
  removed: (block) => `تمت إزالة «${block}»`,
  addTitle: 'إضافة إلى الرسالة',
  add: (block) => `إضافة ${block}`,
  blocksEmpty: 'لا توجد أجزاء بعد؛ اختر تخطيطًا جاهزًا أو أضف جزءًا أدناه.',
  headline: {
    voice: { label: 'سطر قبل الصوت (إنستغرام)', hint: 'في فيسبوك يُرسل الصوت وحده؛ وفي إنستغرام يُرسل هذا السطر ثم زر «استمع». إن تُرك فارغًا يُستخدم سطر جاهز.' },
    images: { label: 'عنوان بطاقة الصور', hint: 'إن تُرك فارغًا يُستخدم أول سطر من النص أو سطر جاهز.' },
    products: { label: 'عنوان بطاقة المنتجات', hint: 'يظهر عند وجود عدة منتجات، ويُضاف إليه عدد الأنواع.' },
  },
  moreButton: { label: 'نص زر المتابعة', hint: 'الزر الذي يضغطه المشتري ليصله باقي الرسالة. إن تُرك فارغًا يُستخدم نص جاهز يناسب الجزء التالي. حتى 20 حرفًا.' },
  voice: {
    record: 'تسجيل',
    stop: 'إيقاف',
    upload: 'رفع ملف',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    again: 'إعادة التسجيل',
    remove: 'حذف الصوت',
    recording: 'جارٍ التسجيل…',
    ready: 'الصوت جاهز',
    preparing: 'جارٍ تجهيز الصوت…',
    uploading: 'جارٍ إرسال الصوت…',
    maxNote: 'حتى دقيقتين',
    empty: 'سجّل صوتًا أو ارفع ملفًا صوتيًا.',
    kurdish: 'الصوت بالكردية',
    arabic: 'الصوت بالعربية',
    arabicHint: 'اختياري: إن تُرك فارغًا يُرسل الصوت الكردي.',
    seconds: (n) => `${n} ثانية`,
    level: 'مستوى الصوت',
    playFailed: 'تعذّر تشغيل الصوت؛ يرجى المحاولة مرة أخرى.',
    errors: {
      blocked: 'الميكروفون غير مسموح به. اسمح به لهذا الموقع من إعدادات المتصفح، أو ارفع ملفًا صوتيًا.',
      nomic: 'لم يُعثر على ميكروفون. وصّل ميكروفونًا أو ارفع ملفًا صوتيًا.',
      busy: 'الميكروفون مستخدم من تطبيق آخر. أغلقه وحاول مرة أخرى.',
      unsupported: 'هذا المتصفح لا يدعم التسجيل. ارفع ملفًا صوتيًا.',
      failed: 'تعذّر التسجيل؛ يرجى المحاولة مرة أخرى.',
      lost: 'انقطع الميكروفون؛ حُفظ ما سُجّل.',
      short: 'التسجيل قصير جدًا؛ سجّل نصف ثانية على الأقل.',
      type: 'تعذّرت قراءة هذا الملف كصوت. استخدم ملف m4a أو mp3 أو aac أو wav أو ogg.',
      size: 'الملف أكبر من 10 ميغابايت.',
      long: 'الصوت أطول من دقيقتين.',
      upload: 'لم يُرسل الصوت؛ يرجى المحاولة مرة أخرى.',
      invalid: 'لم يقبل الخادم هذا الصوت؛ يرجى تسجيله مرة أخرى.',
      tooMany: 'وصلت إلى الحد الأقصى للتسجيلات المحفوظة؛ احذف بعضها من قوالبك.',
    },
  },
  pictures: { hint: (max) => `حتى ${max} صور.` },
  products: {
    hint: 'كل منتج بطاقة مستقلة في الرسالة. حتى 10 منتجات.',
    add: 'إضافة منتج',
    untitled: 'منتج جديد',
    count: (n, max) => `${n} من ${max}`,
    pictures: 'صور المنتج',
    picturesHint: (max) => `حتى ${max} صور؛ الأولى تظهر على البطاقة.`,
    name: 'اسم المنتج',
    namePlaceholder: 'مثال: حذاء رياضي',
    nameAr: 'اسم المنتج بالعربية',
    price: 'السعر',
    pricePlaceholder: 'مثال: 25,000 دينار',
    line: 'سطر قصير',
    linePlaceholder: 'مثال: المقاسات من 40 إلى 45',
    lineAr: 'السطر القصير بالعربية',
    left: (n) => `بقي ${n} حرفًا`,
    over: (n) => `زاد ${n} حرفًا`,
    sizes: 'المقاسات',
    colors: 'الألوان',
    choicesHint: 'يختار المشتري منها في استمارة الطلب. إن تُركت فارغة تُستخدم قائمة الاستمارة العامة.',
    inStock: 'متوفر',
    inStockHint: 'إن أُوقف لا تُرسل بطاقة هذا المنتج.',
    stockOn: 'متوفر',
    stockOff: 'نفد',
    moveUp: (name) => `تحريك «${name}» للأعلى`,
    moveDown: (name) => `تحريك «${name}» للأسفل`,
    duplicate: (name) => `نسخ «${name}»`,
    remove: (name) => `حذف «${name}»`,
    removed: (name) => `تم حذف «${name}»`,
    open: (name) => `فتح «${name}»`,
    close: (name) => `طيّ «${name}»`,
    orderNote: 'يؤخذ المنتج والسعر من جزء المنتجات؛ ولكل بطاقة زر «طلب» خاص بها.',
  },
  preview: {
    first: 'الرسالة الأولى',
    after: 'بعد الضغط',
    platform: 'المنصة',
    facebook: 'فيسبوك',
    instagram: 'إنستغرام',
    tapNote: (label) => `بعد ضغط «${label}»، أو عندما يكتب المشتري أول رد`,
    noMore: 'لا يُرسل شيء بعد الرسالة الأولى.',
    voice: (seconds) => `رسالة صوتية · ${seconds} ثانية`,
    album: (n) => `${n} صور`,
    instagramNote: 'إنستغرام: الرسالة الأولى نص فقط، وتظهر الأزرار كردود سريعة.',
    post: 'وصلت بضاعتنا الجديدة. اكتب تعليقًا لمعرفة السعر.',
    like: 'أعجبني',
    comment: 'تعليق',
    share: 'مشاركة',
    reply: 'رد',
    now: 'الآن',
    likes: (n) => `${n} إعجابًا`,
    comments: 'تعليقان',
    replyOf: (n, total) => `الرد ${n} من ${total}`,
  },
  lock: {
    title: 'الصوت والمنتجات للخطط المدفوعة',
    body: 'النص والصور متاحان في كل الخطط.',
    action: 'عرض الخطط',
    chip: 'مدفوع',
  },
  errors: {
    noBlocks: 'يرجى إضافة جزء واحد على الأقل إلى الرسالة.',
    text: 'يرجى كتابة نص الرسالة.',
    textLong: 'الرسالة طويلة جدًا؛ يقبل إنستغرام رسائل أقصر فقط. يرجى تقصيرها.',
    voice: 'يرجى تسجيل صوت أو رفع ملف.',
    voiceBusy: 'يرجى الانتظار حتى يجهز الصوت.',
    images: 'يرجى إضافة صورة واحدة على الأقل.',
    imagesBusy: 'يرجى الانتظار حتى تجهز الصور.',
    products: 'يرجى إضافة منتج واحد على الأقل.',
    productName: 'يرجى كتابة اسم المنتج.',
    productImages: 'يرجى إضافة صورة واحدة على الأقل للمنتج.',
    productImagesBusy: 'يرجى الانتظار حتى تجهز صور المنتج.',
    productLine: 'يجب ألا يزيد السعر والسطر القصير معًا على 80 حرفًا.',
  },
}

const en: ComposerMessages = {
  title: 'Message to the buyer',
  hint: 'The first part goes at once; the rest after the buyer answers.',
  presetsLabel: 'Ready layouts',
  presets: { text: 'Text', textVoice: 'Text and voice', voice: 'Voice only', voicePictures: 'Voice and pictures', textPictures: 'Text and pictures', products: 'Products' },
  presetLoses: (what) => `This switch removes: ${what}`,
  presetSwitch: 'Switch',
  presetKeep: 'Keep mine',
  blocks: { text: 'Text', voice: 'Voice', images: 'Pictures', products: 'Products' },
  sentFirst: 'Sent first',
  sentAfter: 'Sent after a tap or reply',
  moveUp: (block) => `Move ${block} up`,
  moveDown: (block) => `Move ${block} down`,
  remove: (block) => `Remove ${block}`,
  removed: (block) => `${block} removed`,
  addTitle: 'Add to the message',
  add: (block) => `Add ${block}`,
  blocksEmpty: 'Nothing in the message yet. Pick a layout, or add a part below.',
  headline: {
    voice: { label: 'Line before the voice (Instagram)', hint: 'On Facebook the voice goes on its own; on Instagram this line goes first, with a “Listen” button. Left empty, a ready line is used.' },
    images: { label: 'Pictures card headline', hint: 'Left empty, the first line of the text or a ready line is used.' },
    products: { label: 'Products card headline', hint: 'Shown when there are several products; the number of kinds is added to it.' },
  },
  moreButton: { label: 'Continue button', hint: 'What the buyer taps to get the rest. Left empty, a ready word that fits what comes next is used. Up to 20 characters.' },
  voice: {
    record: 'Record',
    stop: 'Stop',
    upload: 'Upload a file',
    play: 'Play',
    pause: 'Pause',
    again: 'Record again',
    remove: 'Remove voice',
    recording: 'Recording…',
    ready: 'Voice ready',
    preparing: 'Preparing the voice…',
    uploading: 'Sending the voice…',
    maxNote: 'Up to 2 minutes',
    empty: 'Record a voice message, or upload an audio file.',
    kurdish: 'Kurdish voice',
    arabic: 'Arabic voice',
    arabicHint: 'Optional. Left empty, the Kurdish voice goes.',
    seconds: (n) => `${n} s`,
    level: 'Sound level',
    playFailed: 'The voice could not be played. Please try again.',
    errors: {
      blocked: 'The microphone is blocked. Allow it for this site in your browser’s settings, or upload an audio file.',
      nomic: 'No microphone was found. Connect one, or upload an audio file.',
      busy: 'Another app is using the microphone. Close it and try again.',
      unsupported: 'This browser cannot record. Upload an audio file instead.',
      failed: 'Recording failed. Please try again.',
      lost: 'The microphone was disconnected; what was recorded is kept.',
      short: 'Too short. Record at least half a second.',
      type: 'This file could not be read as sound. Use an m4a, mp3, aac, wav or ogg file.',
      size: 'The file is larger than 10 MB.',
      long: 'The recording is longer than 2 minutes.',
      upload: 'The voice was not sent. Please try again.',
      invalid: 'The server did not accept this recording. Please record it again.',
      tooMany: 'You have reached the most recordings that can be kept; delete some from your templates.',
    },
  },
  pictures: { hint: (max) => `Up to ${max} pictures.` },
  products: {
    hint: 'Each product is its own card in the message. Up to 10 products.',
    add: 'Add a product',
    untitled: 'New product',
    count: (n, max) => `${n} of ${max}`,
    pictures: 'Product pictures',
    picturesHint: (max) => `Up to ${max}; the first is on the card.`,
    name: 'Product name',
    namePlaceholder: 'e.g. Running shoes',
    nameAr: 'Product name in Arabic',
    price: 'Price',
    pricePlaceholder: 'e.g. 25,000 IQD',
    line: 'Short line',
    linePlaceholder: 'e.g. Sizes 40 to 45',
    lineAr: 'Short line in Arabic',
    left: (n) => `${n} left`,
    over: (n) => `${n} over`,
    sizes: 'Sizes',
    colors: 'Colours',
    choicesHint: 'The buyer picks from these in the order form. Left empty, the form’s own list is used.',
    inStock: 'In stock',
    inStockHint: 'When off, this product’s card is not sent.',
    stockOn: 'In stock',
    stockOff: 'Sold out',
    moveUp: (name) => `Move ${name} up`,
    moveDown: (name) => `Move ${name} down`,
    duplicate: (name) => `Duplicate ${name}`,
    remove: (name) => `Remove ${name}`,
    removed: (name) => `${name} removed`,
    open: (name) => `Open ${name}`,
    close: (name) => `Close ${name}`,
    orderNote: 'The product and its price come from the products; each card has its own “Order” button.',
  },
  preview: {
    first: 'First message',
    after: 'After a tap',
    platform: 'Platform',
    facebook: 'Facebook',
    instagram: 'Instagram',
    tapNote: (label) => `After “${label}” is tapped, or the buyer writes a first reply`,
    noMore: 'Nothing follows the first message.',
    voice: (seconds) => `Voice message · ${seconds} s`,
    album: (n) => `${n} pictures`,
    instagramNote: 'Instagram: the first message is text only; buttons appear as quick replies.',
    post: 'Our new arrivals are in. Comment to ask for the price.',
    like: 'Like',
    comment: 'Comment',
    share: 'Share',
    reply: 'Reply',
    now: 'Just now',
    likes: (n) => `${n} likes`,
    comments: '2 comments',
    replyOf: (n, total) => `Reply ${n} of ${total}`,
  },
  lock: {
    title: 'Voice and products need a paid plan',
    body: 'Text and pictures are in every plan.',
    action: 'See plans',
    chip: 'Paid',
  },
  errors: {
    noBlocks: 'Add at least one part to the message.',
    text: 'Please write the message text.',
    textLong: 'The message is too long; Instagram takes shorter messages only. Please shorten it.',
    voice: 'Please record a voice message, or upload a file.',
    voiceBusy: 'Please wait until the voice is ready.',
    images: 'Please add at least one picture.',
    imagesBusy: 'Please wait until the pictures are ready.',
    products: 'Please add at least one product.',
    productName: 'Please write the product’s name.',
    productImages: 'Please add at least one picture for the product.',
    productImagesBusy: 'Please wait until the product’s pictures are ready.',
    productLine: 'The price and the short line together must be 80 characters or fewer.',
  },
}

export const composerText: Record<Lang, ComposerMessages> = { ckb, ar, en }
