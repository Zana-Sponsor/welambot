import type { Lang } from './types'

/**
 * The privacy policy and terms of use, in the three languages. They are drafts: have a lawyer review them
 * before launch, confirm the refund rules (7 days, 72 hours, 14 days) and the governing law, and keep the
 * three languages saying the same thing. Section ids are stable addresses, e.g. /privacy#delete-data
 * (give that one to Meta as the data deletion instructions URL).
 */

export interface LegalSection {
  id: string
  title: string
  body?: string
  points?: string[]
}

export interface LegalDoc {
  intro: string
  sections: LegalSection[]
}

export const LEGAL_UPDATED = '2026-12-01'

export const LEGAL: Record<Lang, { privacy: LegalDoc; terms: LegalDoc }> = {
  ckb: {
    privacy: {
      intro: "ئەم سیاسەتە ڕوونی دەکاتەوە Welambot چ زانیارییەک کۆدەکاتەوە، چۆن بەکاری دەهێنێت و دەیپارێزێت، و چ هەڵبژاردنێکت هەیە. Welambot خزمەتگوزارییەکە بۆ وەڵامدانەوەی خۆکاری کۆمێنتەکانی ئەو پەیجانەی فەیسبووک کە بەڕێوەیان دەبەیت.",
      sections: [
        { id: "collect", title: "چی کۆدەکەینەوە", body: "تەنها ئەوەی خزمەتگوزارییەکە بۆ کارکردن پێویستی پێیەتی:", points: [
          "هەژماری فەیسبووکەکەت: ناو، وێنەی پڕۆفایل و ناسنامەی هەژمار، لە ڕێگەی چوونەژوورەوەی فەیسبووکەوە.",
          "ئەو پەیجانەی خۆت هەڵیاندەبژێریت، و ئەو دەسەڵاتەی ڕێگەمان دەدات وەڵامیان لەسەر بدەینەوە.",
          "پۆست و ڕیڵەکانی ئەو پەیجانە (نووسین، وێنە و بەروار)، و ئەو کۆمێنتانەی وەڵامیان دەدەینەوە لەگەڵ ناوی نووسەرەکەیان.",
          "ئەو زانیارییانەی کڕیاران لە فۆڕمی داواکاری لە ماسنجەردا دەینووسن، وەک لە بەشی «داواکاری لە ماسنجەر» ڕوون کراوەتەوە.",
          "ئەو قاڵب، وەڵام، نامە و وێنانەی خۆت دروستیان دەکەیت.",
          "تۆمارە دەنگییەکان و وێنەی بەرهەمەکان کە خاوەنی پەیج بار دەکات، بۆ قاڵبەکانی هەڵدەگیرێن و لە ناونیشانێک دەخرێنە بەردەست کە ناکرێت حەزر بکرێت، بۆ ئەوەی ماسنجەر و ئینستاگرام بتوانن بیانگەیەنن. کاتێک هیچ قاڵبێک یان نامەیەکی چاوەڕوانکراو بەکاریان نەهێنێت دەسڕدرێنەوە.",
          "مایکرۆفۆن تەنها لەکاتی تۆمارکردن لە دەستکاریکەری قاڵبدا بەکاردێت، و تەنها بۆ ئەو تۆمارکردنە.",
          "کڕینەکانت: پاکێج، بڕ و بەروار. هەرگیز زانیاریی کارتی بانکی نابینین و هەڵیناگرین.",
          "ڕێکخستنەکانی وەک زمان و ڕووکار، و تۆماری تەکنیکیی سەرەتایی (کات و هەڵە) بۆ سەلامەتیی خزمەتگوزارییەکە.",
        ] },
        { id: "use", title: "چۆن بەکاری دەهێنین", body: "تەنها بۆ پێشکەشکردنی خزمەتگوزارییەکە بە تۆ: وەڵامدانەوە و لایککردنی کۆمێنت، ناردنی ئەو نامە و وێنە تایبەتانەی دیاریت کردوون، پیشاندانی داشبۆردەکەت، پارەدان و پشتگیری، و ناردنی ئەو ئاگادارکردنەوانەی خۆت چالاکیان دەکەیت. داتاکانت بۆ ڕیکلام بەکارناهێنین و هەرگیز نایانفرۆشین." },
        { id: "orders", title: "داواکاری لە ماسنجەر", body: "کاتێک کەسێک بە فۆڕمی داواکاری لە ماسنجەرەوە داوای بەرهەمێک لە پەیجێک دەکات، ئەم زانیارییانە لە جیاتی خاوەنی پەیجەکە وەردەگرین و هەڵیاندەگرین:", points: [
          "ناوی کڕیار وەک لە فەیسبووک دەردەکەوێت، ژمارەی مۆبایل، شار و ناونیشان، و ناسنامەی ماسنجەرەکەی بۆ ئەوەی نامەی بۆ بنێرین.",
          "وردەکاری داواکارییەکە: بەرهەم و نرخ، وەڵامی پرسیارەکانی فۆڕمەکە (وەک قەبارە، ڕەنگ، مۆدێل، تەمەن، تام، کێش، ژمارەی دانە، کاتی گەیاندن، ئەو نووسینەی داوای دەکات و تێبینی)، و کۆدێکی کورت کە داواکارییەکەی پێ دەناسرێتەوە.",
          "کاتێک خاوەنی پەیج داواکارییەکە پەسەند دەکات، پسووڵەیەک بە وردەکاری داواکارییەکە دروست دەکرێت و بە زمانی کڕیار لە ماسنجەر بۆی دەنێردرێت.",
          "پسووڵەی کڕیار ئێستا PDFە. تەنها هەتا دەنێردرێت لەسەر سێرڤەرەکەمان دەمێنێتەوە (زۆرترین 7 ڕۆژ) و کاتژمێرێک دوای ناردنی دەسڕدرێتەوە.",
          "تەنها بۆ گەیاندنی داواکارییەکە بە خاوەنی پەیج و ناردنی نامە دەربارەی داواکارییەکە بۆ کڕیار بەکاریان دەهێنین. بۆ ڕیکلام بەکاریان ناهێنین و هەرگیز نایانفرۆشین.",
          "تەنها خاوەنی پەیجەکە دەیانبینێت، لەگەڵ ئەو ستافەی بۆ پشتگیری پێویستیان پێیەتی. خاوەنی پەیج دەتوانێت داواکارییەکان بە فایلی Excel دابگرێت، بۆ نموونە بۆ کۆمپانیای گەیاندن، و لەو کاتەوە بەرپرسیاری ئەو فایلەیە.",
          "داواکارییەکی ناتەواو دوای 30 ڕۆژ بە شێوەی خۆکار دەسڕدرێتەوە. داواکارییەکانی تر دەمێننەوە هەتا خاوەنی پەیج دەیانسڕێتەوە یان داوای سڕینەوەی داتاکانی دەکات.",
          "کڕیار دەتوانێت داوا لە پەیجەکە بکات زانیارییەکانی بسڕێتەوە، یان نامەمان بۆ بنووسێت: support@welambot.com.",
        ] },
        { id: "meta", title: "داتای فەیسبووک", body: "پابەندی مەرجەکانی پلاتفۆرم و سیاسەتەکانی گەشەپێدەری Meta ین. تەنها ئەو دەسەڵاتانە داوا دەکەین کە بۆ خوێندنەوەی کۆمێنت، وەڵامدانەوە، لایک و ناردنی نامە لەسەر ئەو پەیجانەی پەیوەستیان دەکەیت پێویستن. هەر کاتێک بتەوێت دەتوانیت دەسەڵاتی Welambot لە ڕێکخستنەکانی فەیسبووک، بەشی Business integrations، لابەریت." },
        { id: "sharing", title: "لەگەڵ کێ هاوبەشی دەکەین", body: "لەگەڵ هیچ کەسێک، تەنها ئەو دابینکەرانەی یارمەتیمان دەدەن خزمەتگوزارییەکە بەڕێوە ببەین، وەک هۆستینگ و پرۆسەی پارەدان، کە تەنها بۆ ئەو مەبەستە بەکاری دەهێنن و دەبێت بە نهێنی بیهێڵنەوە، یان ئەو کاتەی یاسا داوای دەکات." },
        { id: "security", title: "چۆن دەیپارێزین", body: "هەموو پەیوەندییەکان بە HTTPS شفرە دەکرێن، دەسەڵاتی پەیجەکان بە شفرەکراوی هەڵدەگیرێن، و تەنها ئەو ستافەی بۆ پشتگیری پێویستیان پێیەتی دەگەنە داتاکانت." },
        { id: "retention", title: "چەند هەڵیدەگرین", body: "هەتا هەژمارەکەت چالاکە. کاتێک پەیوەندییەکە دەپچڕێنیت یان داوای سڕینەوە دەکەیت، لە ماوەی 30 ڕۆژدا دەیسڕینەوە. تۆماری کڕینەکان تەنها ئەوەندە هەڵدەگیرێن کە یاسای ژمێریاری داوای دەکات." },
        { id: "delete-data", title: "سڕینەوەی داتاکانت", body: "هەر کاتێک بتەوێت بە یەکێک لەم دوو ڕێگایە دەتوانیت داتاکانت بسڕیتەوە:", points: [
          "لە فەیسبووک بڕۆ بۆ Settings، پاشان Business integrations، و Welambot لابەرە. ئەمە هەموو دەسەڵاتێک دەوەستێنێت و سڕینەوەکە دەست پێدەکات.",
          "یان لە هەژماری ئەدمینەکەوە ئیمەیڵ بنێرە بۆ support@welambot.com لەگەڵ ناوی پەیجەکە. کاتێک سڕینەوەکە تەواو بوو، لە ماوەی 30 ڕۆژدا ئاگادارت دەکەینەوە.",
        ] },
        { id: "rights", title: "مافەکانت", body: "دەتوانیت داوای بینین، ڕاستکردنەوە، داگرتن یان سڕینەوەی ئەو داتایانە بکەیت کە دەربارەی تۆمان هەیە، و هەر کاتێک ڕەزامەندییەکەت بکشێنیتەوە. نامەمان بۆ بنووسە، لە ماوەی 30 ڕۆژدا وەڵام دەدەینەوە." },
        { id: "children", title: "منداڵان", body: "Welambot خزمەتگوزارییەکی بازرگانییە و بۆ کەسانی خوار 18 ساڵ نییە." },
        { id: "storage", title: "هەڵگرتن لە وێبگەڕەکەتدا", body: "زمان، ڕووکار و چوونەژوورەوەکەت لە بیرگەی وێبگەڕەکەتدا هەڵدەگرین تا ئەپەکە کار بکات. هیچ کووکی یان ئامرازێکی شوێنکەوتنی ڕیکلام بەکارناهێنین." },
        { id: "changes", title: "گۆڕانکاری لەم سیاسەتەدا", body: "ئەگەر ئەم سیاسەتە بگۆڕین، بەروارەکەی سەرەوە نوێ دەکەینەوە و پێش جێبەجێبوونی گۆڕانکارییە گرنگەکان لە ئەپەکەدا ئاگادارت دەکەینەوە." },
        { id: "contact", title: "پەیوەندی", body: "بۆ هەر پرسیار یان داوایەک دەربارەی داتاکانت: support@welambot.com." },
      ],
    },
    terms: {
      intro: "ئەم مەرجانە لە کاتی بەکارهێنانی Welambot جێبەجێ دەبن. بە چوونەژوورەوە یان کڕینی پاکێجێک ڕازی دەبیت پێیان.",
      sections: [
        { id: "service", title: "خزمەتگوزارییەکە", body: "Welambot بە شێوەی خۆکار و بە قاڵبەکانی خۆت وەڵامی کۆمێنتی ئەو پۆست و ڕیڵانەی فەیسبووک دەداتەوە کە هەڵیاندەبژێریت، و دەتوانێت کۆمێنتەکان لایک بکات و نامەیەکی تایبەت لەگەڵ وێنە بنێرێت. Welambot پەیوەندیی بە Meta ـوە نییە و Meta پشتگیری یان سپۆنسەری نەکردووە. Facebook نیشانەی بازرگانیی Meta Platforms, Inc. ـە." },
        { id: "account", title: "هەژمارەکەت", body: "دەبێت تەمەنت 18 ساڵ یان زیاتر بێت و ئەدمینی هەر پەیجێک بیت کە پەیوەستی دەکەیت. بەرپرسیاری ئەو وەڵام، نامە و وێنانەیت کە دایاندەنێیت، و پاراستنی هەژماری فەیسبووکەکەت." },
        { id: "plans", title: "پاکێج و سنوور", points: [
          "هەر پەیجێک پلانی خۆی هەیە. سنووری پاکێج ژمارەی ئەو پۆست و ڕیڵانەیە کە لە یەک کاتدا وەڵام دەدەنەوە.",
          "هەر پەیجێکی نوێ تەنها یەک جار مانگێکی بێبەرامبەری هەیە. بەهای پارەیی نییە و ناگوازرێتەوە.",
          "پلانەکان خۆکار نوێ نابنەوە. کاتێک پلانێک کۆتایی دێت، وەڵامدانەوە دەوەستێت هەتا دووبارە دەیکڕیتەوە.",
          "کاتێک پەیجێک پلانێکی چالاکی هەیە، هیچ پاکێجێکی تری بۆ ناکڕدرێت؛ پاکێجی نوێ دوای کۆتاییهاتنی پلانەکە هەڵدەبژێردرێت.",
        ] },
        { id: "payment", title: "نرخ و پارەدان", points: [
          "نرخەکان بە دیناری عێراقین و پێش پارەدان پیشان دەدرێن. پارەی هەموو ماوەکە پێشوەختە دەدەیت.",
          "ئەگەر پێش کۆتاییهاتنی پلانێک دووبارە بیکڕیتەوە، ماوە نوێیەکە دەخرێتە سەر کۆتایی ماوەی ئێستا.",
          "دەکرێت نرخەکان بۆ داهاتوو بگۆڕین؛ ئەو پلانەی پارەکەیت داوە ناگۆڕێت.",
        ] },
        { id: "refunds", title: "گەڕاندنەوەی پارە", points: [
          "لە ماوەی 7 ڕۆژ لە کڕینەوە، ئەگەر هیچ پۆستێکت بەو پلانە چالاک نەکردبێت، بە داواکردن هەموو پارەکەت دەگەڕێندرێتەوە.",
          "دوای ئەوە، یان کاتێک پلانەکە بەکارهاتبێت، پارەی ماوەی ماوە ناگەڕێندرێتەوە.",
          "ئەگەر بە هۆی ئێمەوە خزمەتگوزارییەکە زیاتر لە 72 کاتژمێری بەردەوام وەستابێت، ڕۆژە لەدەستچووەکان دەخەینە سەر پلانەکەت یان پارەکەیان دەگەڕێنینەوە، هەرکامیان تۆ بتەوێت.",
          "پارەی مانگی بێبەرامبەر و پلانە گوازراوەکان ناگەڕێندرێتەوە.",
          "بۆ داواکردنی گەڕاندنەوە، ئیمەیڵ بنێرە بۆ support@welambot.com لەگەڵ ناوی پەیجەکە و بەرواری کڕین. لە ماوەی 14 ڕۆژدا پارەکە بە هەمان ڕێگای پارەدانەکەت دەگەڕێندرێتەوە.",
        ] },
        { id: "transfer", title: "گواستنەوەی پلان بۆ پەیجێکی تر", body: "پلانی پارەپێدراو دەگوازرێتەوە بۆ پەیجێکی تری هەمان هەژمار کە پلانێکی پارەپێدراوی چالاکی نییە. ڕۆژە ماوەکان لەگەڵی دەگوازرێنەوە و پۆستەکانی پەیجی یەکەم وەڵامدانەوەیان دەوەستێت. مانگی بێبەرامبەر ناگوازرێتەوە." },
        { id: "cancel", title: "وەستاندن", body: "هەر کاتێک بتەوێت دەتوانیت پۆستەکان بکوژێنیتەوە یان پەیوەندییەکە بپچڕێنیت. پلانەکەت هەتا بەرواری کۆتایی دەمێنێت؛ پارە تەنها بەپێی بەشی «گەڕاندنەوەی پارە» دەگەڕێندرێتەوە." },
        { id: "acceptable", title: "بەکارهێنانی ڕێگەپێدراو", body: "Welambot بۆ سپام، هەراسانکردن، ناوەڕۆکی هەڵخەڵەتێنەر یان نایاسایی، یان هەر شتێک کە سیاسەتەکانی Meta دەشکێنێت بەکارمەهێنە. دەکرێت ئەو هەژمارانەی وا دەکەن ڕابگرین." },
        { id: "availability", title: "بەردەستبوون", body: "خزمەتگوزارییەکە پشت بە سیستەمەکانی Meta دەبەستێت، کە دەکرێت بگۆڕێن یان دەسەڵات سنووردار بکەن. هەوڵ دەدەین بەردەوام کار بکات، بەڵام ناتوانین بەڵێن بدەین کە هەرگیز نەوەستێت." },
        { id: "content", title: "ناوەڕۆکی تۆ", body: "قاڵب، وەڵام و وێنەکانت هی خۆتن. تەنها ڕێگەمان دەدەیت بۆ پێشکەشکردنی خزمەتگوزارییەکە بە تۆ بەکاریان بهێنین." },
        { id: "liability", title: "سنووری بەرپرسیارێتی", body: "خزمەتگوزارییەکە وەک خۆی پێشکەش دەکرێت. بەرپرسیاری زیانی ناڕاستەوخۆ نین. کۆی بەرپرسیارێتیمان لە بڕی ئەو پارەیە تێناپەڕێت کە لە سێ مانگی ڕابردوودا داوتە." },
        { id: "suspension", title: "ڕاگرتن و کۆتاییهێنان", body: "دەکرێت بەهۆی شکاندنی ئەم مەرجانە دەسەڵات ڕابگرین یان کۆتایی پێبهێنین، و ئەگەر بکرێت پێشتر هۆکارەکەت پێدەڵێین. تۆش هەر کاتێک بتەوێت دەتوانیت واز لە Welambot بهێنیت." },
        { id: "law", title: "گۆڕانکاری و یاسای جێبەجێکراو", body: "دەکرێت ئەم مەرجانە نوێ بکەینەوە و پێش جێبەجێبوونی گۆڕانکارییە گرنگەکان لە ئەپەکەدا ئاگادارت دەکەینەوە. ئەم مەرجانە بەپێی ئەو یاسایانەن کە لە هەرێمی کوردستانی عێراق کاریان پێدەکرێت." },
        { id: "contact", title: "پەیوەندی", body: "بۆ هەر پرسیارێک دەربارەی ئەم مەرجانە: support@welambot.com." },
      ],
    },
  },
  ar: {
    privacy: {
      intro: "توضح هذه السياسة ما يجمعه Welambot، وكيف نستخدمه ونحميه، والخيارات المتاحة لك. Welambot خدمة للرد التلقائي على تعليقات صفحات فيسبوك التي تديرها.",
      sections: [
        { id: "collect", title: "ما الذي نجمعه", body: "فقط ما تحتاجه الخدمة لتعمل:", points: [
          "حسابك في فيسبوك: الاسم وصورة الملف الشخصي ومعرّف الحساب، عبر تسجيل الدخول بفيسبوك.",
          "الصفحات التي تختار ربطها، والصلاحية التي تتيح لنا الرد عليها.",
          "منشورات وريلز تلك الصفحات (النص والصورة والتاريخ)، والتعليقات التي نرد عليها مع اسم كاتبها.",
          "المعلومات التي يكتبها المشترون في استمارة الطلب في ماسنجر، كما يوضح قسم «الطلبات عبر ماسنجر».",
          "القوالب والردود والرسائل والصور التي تنشئها.",
          "التسجيلات الصوتية وصور المنتجات التي يرفعها صاحب الصفحة تُحفظ لقوالبه وتُقدَّم عبر عناوين لا يمكن تخمينها، ليتمكن ماسنجر وإنستغرام من إيصالها. وتُحذف عندما لا يستخدمها أي قالب أو رسالة منتظرة.",
          "يُستخدم الميكروفون فقط أثناء تسجيل صاحب الصفحة في محرر القالب، ولهذا التسجيل فقط.",
          "مشترياتك: الباقة والمبلغ والتاريخ. لا نرى بيانات البطاقات المصرفية ولا نحفظها أبدًا.",
          "إعدادات مثل اللغة والمظهر، وسجلات تقنية أساسية (الوقت والأخطاء) للحفاظ على أمان الخدمة.",
        ] },
        { id: "use", title: "كيف نستخدمه", body: "فقط لتقديم الخدمة لك: الرد على التعليقات والإعجاب بها، وإرسال الرسائل والصور الخاصة التي تحددها، وعرض لوحة التحكم، والدفع والدعم، وإرسال الإشعارات التي تفعّلها. لا نستخدم بياناتك للإعلانات ولا نبيعها أبدًا." },
        { id: "orders", title: "الطلبات عبر ماسنجر", body: "عندما يطلب شخص منتجًا من صفحة عبر استمارة الطلب في ماسنجر، نجمع المعلومات التالية ونحفظها نيابةً عن صاحب الصفحة:", points: [
          "اسم المشتري كما يظهر في فيسبوك، ورقم الموبايل، والمدينة، والعنوان، ومعرّفه في ماسنجر لنتمكن من مراسلته.",
          "تفاصيل الطلب: المنتج والسعر، وإجابات أسئلة الاستمارة (مثل القياس واللون والموديل والعمر والنكهة والوزن والكمية وموعد التوصيل والنص المطلوب والملاحظات)، ورمز قصير يُعرف به الطلب.",
          "عندما يقبل صاحب الصفحة الطلب، يُنشأ إيصال بتفاصيل الطلب ويُرسل إلى المشتري في ماسنجر بلغته.",
          "إيصال المشتري أصبح الآن ملف PDF. يبقى على خادمنا حتى إرساله فقط (7 أيام كحد أقصى) ويُحذف بعد ساعة من إرساله.",
          "نستخدمها فقط لإيصال الطلب إلى صاحب الصفحة ولمراسلة المشتري بشأن طلبه. لا نستخدمها للإعلانات ولا نبيعها أبدًا.",
          "لا يراها إلا صاحب الصفحة، والموظفون الذين يحتاجونها للدعم. يمكن لصاحب الصفحة تنزيل الطلبات بملف Excel، مثلًا لشركة التوصيل، ويصبح عندها مسؤولًا عن ذلك الملف.",
          "يُحذف الطلب غير المكتمل تلقائيًا بعد 30 يومًا، وتبقى الطلبات الأخرى حتى يحذفها صاحب الصفحة أو يطلب حذف بياناته.",
          "يمكن للمشتري أن يطلب من الصفحة حذف معلوماته، أو أن يراسلنا على support@welambot.com.",
        ] },
        { id: "meta", title: "بيانات فيسبوك", body: "نلتزم بشروط منصة Meta وسياسات المطورين. نطلب فقط الصلاحيات اللازمة لقراءة التعليقات والرد والإعجاب وإرسال الرسائل على الصفحات التي تربطها. يمكنك إزالة صلاحية Welambot في أي وقت من إعدادات فيسبوك، قسم Business integrations." },
        { id: "sharing", title: "مع من نشاركه", body: "لا أحد، سوى المزوّدين الذين يساعدوننا في تشغيل الخدمة، مثل الاستضافة ومعالجة الدفع، والذين لا يستخدمونه إلا لهذا الغرض وعليهم الحفاظ على سريته، أو عندما يطلب القانون ذلك." },
        { id: "security", title: "كيف نحميه", body: "كل الاتصالات مشفّرة بـ HTTPS، وصلاحيات الصفحات محفوظة مشفّرة، ولا يصل إلى بياناتك إلا الموظفون الذين يحتاجونها للدعم." },
        { id: "retention", title: "مدة الاحتفاظ", body: "طالما حسابك نشط. عند فصل الربط أو طلب الحذف، نحذف بياناتك خلال 30 يومًا. نحتفظ بسجلات الشراء فقط للمدة التي يفرضها قانون المحاسبة." },
        { id: "delete-data", title: "حذف بياناتك", body: "يمكنك حذف بياناتك في أي وقت بإحدى هاتين الطريقتين:", points: [
          "في فيسبوك، اذهب إلى Settings ثم Business integrations وأزل Welambot. هذا يوقف كل الصلاحيات ويبدأ الحذف.",
          "أو راسل support@welambot.com من حساب المسؤول مع اسم الصفحة. نؤكد لك عند اكتمال الحذف، خلال 30 يومًا.",
        ] },
        { id: "rights", title: "حقوقك", body: "يمكنك طلب الاطلاع على بياناتك لدينا أو تصحيحها أو تنزيلها أو حذفها، وسحب موافقتك في أي وقت. راسلنا ونرد خلال 30 يومًا." },
        { id: "children", title: "الأطفال", body: "Welambot خدمة تجارية وليست موجهة لمن هم دون 18 عامًا." },
        { id: "storage", title: "التخزين في متصفحك", body: "نحفظ لغتك ومظهرك وتسجيل دخولك في تخزين المتصفح ليعمل التطبيق. لا نستخدم ملفات تعريف ارتباط إعلانية أو أدوات تتبع." },
        { id: "changes", title: "التغييرات على هذه السياسة", body: "إذا غيّرنا هذه السياسة سنحدّث التاريخ في الأعلى، ونبلغك داخل التطبيق قبل سريان التغييرات المهمة." },
        { id: "contact", title: "التواصل", body: "لأي سؤال أو طلب بخصوص بياناتك: support@welambot.com." },
      ],
    },
    terms: {
      intro: "تسري هذه الشروط عند استخدامك Welambot. بتسجيل الدخول أو شراء باقة فإنك توافق عليها.",
      sections: [
        { id: "service", title: "الخدمة", body: "يرد Welambot تلقائيًا على تعليقات منشورات وريلز فيسبوك التي تختارها باستخدام قوالبك، ويمكنه الإعجاب بالتعليقات وإرسال رسالة خاصة مع صور. Welambot غير تابع لشركة Meta ولا تدعمه أو ترعاه. Facebook علامة تجارية لشركة Meta Platforms, Inc." },
        { id: "account", title: "حسابك", body: "يجب أن يكون عمرك 18 عامًا أو أكثر وأن تكون مسؤولًا عن كل صفحة تربطها. أنت مسؤول عن الردود والرسائل والصور التي تحددها، وعن أمان حسابك في فيسبوك." },
        { id: "plans", title: "الباقات والحدود", points: [
          "لكل صفحة خطتها. حد الباقة هو عدد المنشورات والريلز التي ترد في الوقت نفسه.",
          "تحصل كل صفحة جديدة على شهر مجاني واحد، مرة واحدة. ليست له قيمة نقدية ولا يُنقل.",
          "لا تتجدد الخطط تلقائيًا. عند انتهاء الخطة تتوقف الردود حتى تشتري من جديد.",
          "ما دامت للصفحة خطة فعّالة لا يمكن شراء باقة أخرى لها؛ تُختار الباقة الجديدة بعد انتهاء الخطة.",
        ] },
        { id: "payment", title: "الأسعار والدفع", points: [
          "الأسعار بالدينار العراقي وتُعرض قبل الدفع. تدفع مقدمًا عن المدة كاملة.",
          "إذا اشتريت مجددًا قبل انتهاء الخطة، تُضاف المدة الجديدة إلى نهاية المدة الحالية.",
          "قد نغيّر الأسعار مستقبلًا؛ الخطة التي دفعت ثمنها لا تتغير.",
        ] },
        { id: "refunds", title: "استرداد المبلغ", points: [
          "خلال 7 أيام من الشراء، إذا لم تفعّل أي منشور بتلك الخطة، يُعاد إليك المبلغ كاملًا عند الطلب.",
          "بعد ذلك، أو عند استخدام الخطة، لا تُسترد قيمة المدة المتبقية.",
          "إذا توقفت الخدمة بسببنا أكثر من 72 ساعة متواصلة، نضيف الأيام الضائعة إلى خطتك أو نعيد قيمتها، كما تفضّل.",
          "الشهر المجاني والخطط المنقولة غير قابلة للاسترداد.",
          "لطلب الاسترداد، راسل support@welambot.com مع اسم الصفحة وتاريخ الشراء. يُعاد المبلغ خلال 14 يومًا بطريقة الدفع نفسها.",
        ] },
        { id: "transfer", title: "نقل الخطة إلى صفحة أخرى", body: "يمكن نقل الخطة المدفوعة إلى صفحة أخرى في الحساب نفسه ليس لديها خطة مدفوعة سارية. تنتقل الأيام المتبقية معها، وتتوقف ردود منشورات الصفحة الأولى. لا يمكن نقل الشهر المجاني." },
        { id: "cancel", title: "الإيقاف", body: "يمكنك إيقاف المنشورات أو فصل الربط في أي وقت. تبقى خطتك حتى تاريخ انتهائها، ولا يُعاد المبلغ إلا وفق قسم «استرداد المبلغ»." },
        { id: "acceptable", title: "الاستخدام المسموح", body: "لا تستخدم Welambot للرسائل المزعجة أو التحرش أو المحتوى المضلل أو غير القانوني أو أي شيء يخالف سياسات Meta. قد نوقف الحسابات التي تفعل ذلك." },
        { id: "availability", title: "التوفر", body: "تعتمد الخدمة على أنظمة Meta التي قد تتغير أو تقيّد الوصول. نعمل على استمرارها، لكن لا يمكننا أن نعد بعدم انقطاعها أبدًا." },
        { id: "content", title: "محتواك", body: "قوالبك وردودك وصورك تبقى ملكك. تسمح لنا باستخدامها فقط لتقديم الخدمة لك." },
        { id: "liability", title: "حدود المسؤولية", body: "تُقدَّم الخدمة كما هي. لسنا مسؤولين عن الخسائر غير المباشرة. لا تتجاوز مسؤوليتنا الإجمالية ما دفعته لنا في الأشهر الثلاثة الأخيرة." },
        { id: "suspension", title: "التعليق والإنهاء", body: "قد نعلّق الوصول أو ننهيه بسبب مخالفة هذه الشروط، ونخبرك بالسبب مسبقًا متى أمكن. ويمكنك التوقف عن استخدام Welambot في أي وقت." },
        { id: "law", title: "التعديلات والقانون المطبّق", body: "قد نحدّث هذه الشروط ونبلغك داخل التطبيق قبل سريان التغييرات المهمة. تخضع هذه الشروط للقوانين النافذة في إقليم كوردستان العراق." },
        { id: "contact", title: "التواصل", body: "لأي سؤال حول هذه الشروط: support@welambot.com." },
      ],
    },
  },
  en: {
    privacy: {
      intro: "This policy explains what Welambot collects, how we use and protect it, and the choices you have. Welambot is a service that replies to comments on the Facebook pages you manage.",
      sections: [
        { id: "collect", title: "What we collect", body: "Only what the service needs to work:", points: [
          "Your Facebook account: name, profile photo and account ID, from Facebook Login.",
          "The pages you choose to connect, and the access that lets us reply on them.",
          "Posts and reels of those pages (text, image and date), and the comments we reply to, with the name of the person who wrote them.",
          "What buyers write in the order form in Messenger, as described under Orders through Messenger.",
          "The templates, replies, messages and images you create.",
          "Voice recordings and product pictures an owner uploads are kept for their templates and served at addresses that cannot be guessed, so Messenger and Instagram can deliver them. They are deleted when no template or waiting message uses them.",
          "The microphone is used only while the owner records in the template editor, and only for that recording.",
          "Your purchases: package, amount and date. We never see or store card details.",
          "Settings such as language and theme, and basic technical logs (time and errors) to keep the service safe.",
        ] },
        { id: "use", title: "How we use it", body: "Only to run the service for you: replying to and liking comments, sending the private messages and images you set, showing your dashboard, handling payments and support, and sending the notices you turn on. We do not use your data for advertising and we never sell it." },
        { id: "orders", title: "Orders through Messenger", body: "When someone orders from a page through the order form in Messenger, we collect and keep the following on behalf of the page owner:", points: [
          "The buyer's name as shown on Facebook, mobile number, city and address, and their Messenger ID so we can message them.",
          "The order's details: the product and price, the answers to the form's questions (such as size, colour, model, age, flavour, weight, quantity, delivery time, the text to write and notes), and a short code the order is known by.",
          "When the page owner approves an order, a receipt with its details is made and sent to the buyer in Messenger, in the buyer's language.",
          "The buyer's receipt is now a PDF, kept only until it is sent (7 days at most) and deleted an hour after.",
          "We use them only to pass the order to the page owner and to message the buyer about their order. We do not use them for advertising and we never sell them.",
          "Only the page owner sees them, and the staff who need them for support. The page owner can download orders as an Excel file, for example for a delivery company, and is then responsible for that file.",
          "An unfinished order is deleted automatically after 30 days. Other orders stay until the page owner deletes them or asks us to delete their data.",
          "A buyer can ask the page to delete their details, or write to us at support@welambot.com.",
        ] },
        { id: "meta", title: "Facebook data", body: "We follow Meta's Platform Terms and Developer Policies. We ask only for the permissions needed to read comments, reply, like and send messages on the pages you connect. You can remove Welambot's access at any time in Facebook settings, under Business integrations." },
        { id: "sharing", title: "Who we share it with", body: "No one, except the providers that help us run the service, such as hosting and payment processing, who may use it only for that purpose and must keep it confidential, or where the law requires it." },
        { id: "security", title: "How we protect it", body: "All traffic is encrypted with HTTPS, page access is stored encrypted, and only the staff who need it for support can reach your data." },
        { id: "retention", title: "How long we keep it", body: "While your account is active. When you disconnect or ask us to delete your data, we delete it within 30 days. Purchase records are kept only as long as accounting law requires." },
        { id: "delete-data", title: "Deleting your data", body: "You can delete your data at any time in either of these ways:", points: [
          "In Facebook, go to Settings, then Business integrations, and remove Welambot. This stops all access and starts the deletion.",
          "Or email support@welambot.com from the admin account with the page name. We confirm when the deletion is done, within 30 days.",
        ] },
        { id: "rights", title: "Your rights", body: "You can ask to see the data we hold about you, correct it, download it or delete it, and withdraw your permission at any time. Write to us and we reply within 30 days." },
        { id: "children", title: "Children", body: "Welambot is a business service and is not meant for anyone under 18." },
        { id: "storage", title: "Storage in your browser", body: "We keep your language, theme and sign-in in your browser's storage so the app works. We use no advertising cookies or trackers." },
        { id: "changes", title: "Changes to this policy", body: "If we change this policy we will update the date at the top, and tell you in the app before important changes take effect." },
        { id: "contact", title: "Contact", body: "For any question or request about your data: support@welambot.com." },
      ],
    },
    terms: {
      intro: "These terms apply when you use Welambot. By signing in or buying a package you agree to them.",
      sections: [
        { id: "service", title: "The service", body: "Welambot replies automatically to comments on the Facebook posts and reels you choose, using your templates. It can also like comments and send a private message with images. Welambot is not affiliated with, endorsed or sponsored by Meta. Facebook is a trademark of Meta Platforms, Inc." },
        { id: "account", title: "Your account", body: "You must be 18 or older and an admin of every page you connect. You are responsible for the replies, messages and images you set, and for keeping your Facebook account secure." },
        { id: "plans", title: "Packages and limits", points: [
          "Each page has its own plan. A package's limit is how many posts and reels can reply at the same time.",
          "Every new page gets one free month, once. It has no cash value and cannot be transferred.",
          "Plans do not renew automatically. When a plan ends, replies stop until you buy again.",
          "While a page has a running plan, no other package can be bought for it; a new one is chosen once the plan ends.",
        ] },
        { id: "payment", title: "Prices and payment", points: [
          "Prices are in Iraqi dinars and are shown before you pay. You pay in advance for the whole period.",
          "Buying again before a plan ends adds the new period to the end of the current one.",
          "We may change prices in the future; a plan you have already paid for does not change.",
        ] },
        { id: "refunds", title: "Refunds", points: [
          "Within 7 days of a purchase, if no post has been turned on with that plan, you get a full refund on request.",
          "After that, or once the plan has been used, the remaining period is not refunded.",
          "If the service is unavailable because of us for more than 72 hours in a row, we add the lost days to your plan or refund them, as you prefer.",
          "The free month and transferred plans are not refundable.",
          "To ask for a refund, email support@welambot.com with the page name and the purchase date. Refunds are paid within 14 days, to the method you paid with.",
        ] },
        { id: "transfer", title: "Moving a plan to another page", body: "A paid plan can move to another page of the same account that has no running paid plan. The remaining days move with it, and the first page's posts stop replying. The free month cannot be moved." },
        { id: "cancel", title: "Stopping", body: "You can turn posts off or disconnect at any time. Your plan stays until its end date; money is returned only as described under Refunds." },
        { id: "acceptable", title: "Acceptable use", body: "Do not use Welambot for spam, harassment, misleading or illegal content, or anything that breaks Meta's policies. We may suspend accounts that do." },
        { id: "availability", title: "Availability", body: "The service depends on Meta's systems, which can change or limit access. We work to keep it running, but cannot promise it will never be interrupted." },
        { id: "content", title: "Your content", body: "Your templates, replies and images stay yours. You allow us to use them only to provide the service to you." },
        { id: "liability", title: "Limitation of liability", body: "The service is provided as it is. We are not responsible for indirect losses. Our total liability is limited to the amount you paid us in the last three months." },
        { id: "suspension", title: "Suspension and ending", body: "We may suspend or end access for a breach of these terms, and tell you why beforehand when we can. You can stop using Welambot at any time." },
        { id: "law", title: "Changes and governing law", body: "We may update these terms and will tell you in the app before important changes take effect. These terms are governed by the laws in force in the Kurdistan Region of Iraq." },
        { id: "contact", title: "Contact", body: "For any question about these terms: support@welambot.com." },
      ],
    },
  },
}
