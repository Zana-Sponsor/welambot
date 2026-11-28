import type { Lang } from './types'

/**
 * Drafts of the privacy policy and terms of use. Have a lawyer review them before launch,
 * and keep the three languages saying the same thing.
 */

export interface LegalSection {
  title: string
  body: string
}

export const LEGAL_UPDATED = '2026-11-28'

export const LEGAL: Record<Lang, { privacy: LegalSection[]; terms: LegalSection[] }> = {
  ckb: {
    privacy: [
      { title: 'چی کۆدەکەینەوە', body: 'ناو و وێنەی پڕۆفایلی فەیسبووکەکەت، لیستی ئەو پەیجانەی بەڕێوەیان دەبەیت، زانیاریی پۆست و ڕیڵەکان (نووسین و وێنە)، ئەو کۆمێنتانەی وەڵامیان دەدرێتەوە، ئەو قاڵبانەی دروستیان دەکەیت و تۆماری کڕینەکانت.' },
      { title: 'بۆچی بەکاریدەهێنین', body: 'تەنها بۆ پێشکەشکردنی خزمەتگوزارییەکە: وەڵامدانەوەی کۆمێنت، ناردنی ئەو نامە و وێنانەی خۆت دیاریت کردوون، پیشاندانی داشبۆرد، پارەدان، پشتگیری و ئاگادارکردنەوە. ئاگادارکردنەوەی واتسئاپ تەنها ئەگەر خۆت چالاکی بکەیت و ژمارەکەت پشتڕاست بکەیتەوە.' },
      { title: 'زانیاریی فەیسبووک', body: 'پابەندی مەرجەکانی پلاتفۆرمی مێتاین. زانیارییەکانت نافرۆشین و بۆ ڕیکلام بەکاریان ناهێنین.' },
      { title: 'پاراستن', body: 'هەموو پەیوەندییەکان بە HTTPS دەپارێزرێن، کلیلی دەستگەیشتنی پەیجەکان بە شێوەی شفرەکراو هەڵدەگیرێن، و تەنها ستافی پێویست دەستیان پێی دەگات.' },
      { title: 'ماوەی هەڵگرتن و سڕینەوە', body: 'هەر کاتێک دەتوانیت پەیوەندییەکە بپچڕێنیت یان داوای سڕینەوەی زانیارییەکانت بکەیت. لە ماوەی 30 ڕۆژدا دەسڕدرێنەوە.' },
      { title: 'هاوبەشکردن', body: 'زانیارییەکانت لەگەڵ کەس هاوبەش ناکەین، جگە لە دابینکەرانی خزمەتگوزاری وەک هۆستینگ و پارەدان بە گرێبەست، یان ئەگەر یاسا داوای بکات.' },
      { title: 'پەیوەندی', body: 'بۆ هەر پرسیارێک یان داوای سڕینەوە، بە ئیمەیڵی support@welambot.com پەیوەندیمان پێوە بکە.' },
    ],
    terms: [
      { title: 'خزمەتگوزارییەکە', body: 'Welambot وەڵامی کۆمێنتەکانی ئەو پەیجانە دەداتەوە کە تۆ بەڕێوەیان دەبەیت، بە پێی ئەو قاڵبانەی خۆت دروستیان دەکەیت.' },
      { title: 'هەژمارەکەت', body: 'دەبێت ئەدمینی پەیجەکە بیت. بەرپرسی ناوەڕۆکی وەڵام و نامەکانیت و دەبێت پابەندی سیاسەتەکانی مێتا بیت.' },
      { title: 'پلان و پارەدان', body: 'هەر پەیجێک پلانی خۆی هەیە و سنوورەکەی ژمارەی پۆستە چالاکەکانە لە یەک کاتدا. هەر پەیجێکی نوێ یەک جار مانگێکی بێبەرامبەری هەیە کە ناگوازرێتەوە. پلانی پارەدار دەگوازرێتەوە بۆ پەیجێکی تری هەمان هەژمار.' },
      { title: 'بەکارهێنانی ڕێگەپێدراو', body: 'بەکارهێنان بۆ سپام، هەڕەشە یان ناوەڕۆکی نایاسایی قەدەغەیە و دەبێتە هۆی ڕاگرتنی هەژمار.' },
      { title: 'بەردەستبوون', body: 'خزمەتگوزارییەکە پشت بە API-ی مێتا دەبەستێت. بەرپرس نین لە گۆڕانکاری یان وەستانی خزمەتگوزارییەکانی مێتا.' },
      { title: 'سنووری بەرپرسیارێتی', body: 'خزمەتگوزارییەکە وەک خۆی پێشکەش دەکرێت و بەرپرسیارێتیمان لە بڕی ئەو پارەیە تێناپەڕێت کە لە کۆتا مانگدا داوتە.' },
      { title: 'گۆڕانکاری و پەیوەندی', body: 'دەکرێت ئەم مەرجانە نوێ بکەینەوە و پێشتر ئاگادارت دەکەینەوە. پرسیار: support@welambot.com' },
    ],
  },
  ar: {
    privacy: [
      { title: 'ما الذي نجمعه', body: 'اسمك وصورة ملفك في فيسبوك، وقائمة الصفحات التي تديرها، وبيانات المنشورات والريلز (النص والصورة)، والتعليقات التي يُرد عليها، والقوالب التي تنشئها، وسجل مشترياتك.' },
      { title: 'لماذا نستخدمه', body: 'فقط لتقديم الخدمة: الرد على التعليقات، وإرسال الرسائل والصور التي حددتها، وعرض لوحة التحكم، والدفع، والدعم، والإشعارات. إشعارات واتساب فقط إذا فعّلتها وأكدت رقمك.' },
      { title: 'بيانات فيسبوك', body: 'نلتزم بشروط منصة ميتا. لا نبيع بياناتك ولا نستخدمها للإعلانات.' },
      { title: 'الحماية', body: 'كل الاتصالات محمية بـ HTTPS، ومفاتيح الوصول إلى الصفحات تُحفظ مشفرة، ولا يصل إليها إلا الموظفون الضروريون.' },
      { title: 'مدة الحفظ والحذف', body: 'يمكنك في أي وقت فصل الربط أو طلب حذف بياناتك، وتُحذف خلال 30 يومًا.' },
      { title: 'المشاركة', body: 'لا نشارك بياناتك مع أحد، إلا مزودي الخدمة مثل الاستضافة والدفع بموجب عقد، أو إذا طلب القانون ذلك.' },
      { title: 'التواصل', body: 'لأي سؤال أو طلب حذف راسلنا على support@welambot.com.' },
    ],
    terms: [
      { title: 'الخدمة', body: 'يرد Welambot على تعليقات الصفحات التي تديرها، وفق القوالب التي تنشئها.' },
      { title: 'حسابك', body: 'يجب أن تكون مسؤولًا عن الصفحة. أنت مسؤول عن محتوى الردود والرسائل وعليك الالتزام بسياسات ميتا.' },
      { title: 'الخطط والدفع', body: 'لكل صفحة خطتها، وحدها عدد المنشورات الفعّالة في الوقت نفسه. لكل صفحة جديدة شهر مجاني واحد لا يُنقل. الخطة المدفوعة تُنقل إلى صفحة أخرى في الحساب نفسه.' },
      { title: 'الاستخدام المسموح', body: 'يُمنع الاستخدام للإزعاج أو التهديد أو المحتوى غير القانوني، وقد يؤدي إلى إيقاف الحساب.' },
      { title: 'التوفر', body: 'تعتمد الخدمة على واجهات ميتا البرمجية، ولسنا مسؤولين عن تغييرات خدمات ميتا أو توقفها.' },
      { title: 'حدود المسؤولية', body: 'تُقدَّم الخدمة كما هي، ولا تتجاوز مسؤوليتنا المبلغ الذي دفعته في الشهر الأخير.' },
      { title: 'التعديلات والتواصل', body: 'قد نحدّث هذه الشروط ونبلغك مسبقًا. للأسئلة: support@welambot.com' },
    ],
  },
  en: {
    privacy: [
      { title: 'What we collect', body: 'Your Facebook name and profile photo, the pages you manage, post and reel details (text and images), the comments we reply to, the templates you create and your purchase records.' },
      { title: 'Why we use it', body: 'Only to run the service: replying to comments, sending the messages and images you set, showing your dashboard, billing, support and notifications. WhatsApp notifications only if you turn them on and verify your number.' },
      { title: 'Facebook data', body: 'We follow the Meta Platform Terms. We never sell your data or use it for advertising.' },
      { title: 'Security', body: 'All traffic uses HTTPS, page access tokens are stored encrypted, and only staff who need them can reach them.' },
      { title: 'Retention and deletion', body: 'You can disconnect or ask us to delete your data at any time. It is deleted within 30 days.' },
      { title: 'Sharing', body: 'We share your data with no one except service providers such as hosting and payments under contract, or when the law requires it.' },
      { title: 'Contact', body: 'For any question or deletion request, email support@welambot.com.' },
    ],
    terms: [
      { title: 'The service', body: 'Welambot replies to comments on the pages you manage, using the templates you create.' },
      { title: 'Your account', body: "You must be an admin of the page. You are responsible for your replies and messages and must follow Meta's policies." },
      { title: 'Plans and payment', body: 'Each page has its own plan, limited by how many posts are active at the same time. Each new page gets one free month, which cannot be transferred. Paid plans can move to another page on the same account.' },
      { title: 'Acceptable use', body: 'Spam, harassment and illegal content are not allowed and can lead to suspension.' },
      { title: 'Availability', body: "The service depends on Meta's APIs. We are not responsible for changes or outages in Meta's services." },
      { title: 'Liability', body: 'The service is provided as is, and our liability is limited to what you paid in the last month.' },
      { title: 'Changes and contact', body: 'We may update these terms and will tell you first. Questions: support@welambot.com' },
    ],
  },
}
