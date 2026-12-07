import type { ReplyBlock } from '../data/demo'
import type { ComposerStrings, PresetId } from '../screens/compose'
import type { Lang } from './types'

/*
 * The words of the "Message to the buyer" composer: the five ready layouts, the parts a message is made of (text,
 * voice, pictures), the voice recorder, and the preview's own labels. They load with the template editor (a download
 * of its own), so the first download stays small. What the buyer reads is not here: those are the app's own words in
 * Kurdish (screens/compose.ts `BUYER`), the same ones the server sends.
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
  /** The text part's Arabic words, when the message has Arabic (a question's answer has its own labels). */
  arabicText: { label: string; hint: string }
  /** The words before the voice, or the pictures' card's title: one field for the first of those. */
  headline: Record<'voice' | 'images', { label: string; hint: string }>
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
  presets: { text: 'دەق', textVoice: 'دەق و دەنگ', voice: 'تەنها دەنگ', voicePictures: 'دەنگ و وێنە', textPictures: 'دەق و وێنە' },
  presetLoses: (what) => `ئەم گۆڕینە ئەمانە لادەبات: ${what}`,
  presetSwitch: 'گۆڕین',
  presetKeep: 'هێشتنەوە',
  blocks: { text: 'دەق', voice: 'دەنگ', images: 'وێنە' },
  sentFirst: 'وەک یەکەم نامە دەچێت',
  sentAfter: 'دوای داگرتن یان وەڵام دەچێت',
  moveUp: (block) => `بردنە سەرەوەی «${block}»`,
  moveDown: (block) => `بردنە خوارەوەی «${block}»`,
  remove: (block) => `لابردنی «${block}»`,
  removed: (block) => `«${block}» لابرا`,
  addTitle: 'زیادکردن بۆ نامەکە',
  add: (block) => `زیادکردنی ${block}`,
  blocksEmpty: 'هێشتا هیچ بلۆکێک نییە؛ شێوازێک هەڵبژێرە یان لە خوارەوە بلۆکێک زیاد بکە.',
  arabicText: { label: 'نامەی تایبەت بە عەرەبی', hint: 'ئەگەر بەتاڵ بێت، دەقە کوردییەکە دەچێت.' },
  headline: {
    voice: { label: 'دێڕێک پێش دەنگەکە (ئینستاگرام)', hint: 'لە فەیسبووک دەنگەکە بە تەنها دەچێت؛ لە ئینستاگرام ئەم دێڕە دەچێت و دوای ئەوە دوگمەی «گوێ بگرە». بەتاڵ = دێڕێکی ئامادە.' },
    images: { label: 'سەردێڕی کارتی وێنەکان', hint: 'بەتاڵ = یەکەم دێڕی دەقەکە، یان دێڕێکی ئامادە.' },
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
    title: 'دەنگ بۆ پلانە پارەدارەکانە',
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
  },
}

const ar: ComposerMessages = {
  title: 'رسالة للمشتري',
  hint: 'يُرسل الجزء الأول فورًا؛ والبقية بعد رد المشتري.',
  presetsLabel: 'تخطيط جاهز',
  presets: { text: 'نص', textVoice: 'نص وصوت', voice: 'صوت فقط', voicePictures: 'صوت وصور', textPictures: 'نص وصور' },
  presetLoses: (what) => `هذا التغيير يزيل: ${what}`,
  presetSwitch: 'تغيير',
  presetKeep: 'إبقاء ما لدي',
  blocks: { text: 'النص', voice: 'الصوت', images: 'الصور' },
  sentFirst: 'يُرسل أولًا',
  sentAfter: 'يُرسل بعد الضغط أو الرد',
  moveUp: (block) => `تحريك «${block}» للأعلى`,
  moveDown: (block) => `تحريك «${block}» للأسفل`,
  remove: (block) => `إزالة «${block}»`,
  removed: (block) => `تمت إزالة «${block}»`,
  addTitle: 'إضافة إلى الرسالة',
  add: (block) => `إضافة ${block}`,
  blocksEmpty: 'لا توجد أجزاء بعد؛ اختر تخطيطًا جاهزًا أو أضف جزءًا أدناه.',
  arabicText: { label: 'الرسالة الخاصة بالعربية', hint: 'إذا تُرك فارغًا يُرسل النص الكردي.' },
  headline: {
    voice: { label: 'سطر قبل الصوت (إنستغرام)', hint: 'في فيسبوك يُرسل الصوت وحده؛ وفي إنستغرام يُرسل هذا السطر ثم زر «استمع». إن تُرك فارغًا يُستخدم سطر جاهز.' },
    images: { label: 'عنوان بطاقة الصور', hint: 'إن تُرك فارغًا يُستخدم أول سطر من النص أو سطر جاهز.' },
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
    title: 'الصوت للخطط المدفوعة',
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
  },
}

const en: ComposerMessages = {
  title: 'Message to the buyer',
  hint: 'The first part goes at once; the rest after the buyer answers.',
  presetsLabel: 'Ready layouts',
  presets: { text: 'Text', textVoice: 'Text and voice', voice: 'Voice only', voicePictures: 'Voice and pictures', textPictures: 'Text and pictures' },
  presetLoses: (what) => `This switch removes: ${what}`,
  presetSwitch: 'Switch',
  presetKeep: 'Keep mine',
  blocks: { text: 'Text', voice: 'Voice', images: 'Pictures' },
  sentFirst: 'Sent first',
  sentAfter: 'Sent after a tap or reply',
  moveUp: (block) => `Move ${block} up`,
  moveDown: (block) => `Move ${block} down`,
  remove: (block) => `Remove ${block}`,
  removed: (block) => `${block} removed`,
  addTitle: 'Add to the message',
  add: (block) => `Add ${block}`,
  blocksEmpty: 'Nothing in the message yet. Pick a layout, or add a part below.',
  arabicText: { label: 'Private message in Arabic', hint: 'Left empty, the Kurdish text goes.' },
  headline: {
    voice: { label: 'Line before the voice (Instagram)', hint: 'On Facebook the voice goes on its own; on Instagram this line goes first, with a “Listen” button. Left empty, a ready line is used.' },
    images: { label: 'Pictures card headline', hint: 'Left empty, the first line of the text or a ready line is used.' },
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
    title: 'Voice needs a paid plan',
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
  },
}

export const composerText: Record<Lang, ComposerMessages> = { ckb, ar, en }
