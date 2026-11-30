import type { Lang } from './types'

/*
 * Words only the live app uses (the production build, on Welambot's server): sign-in errors, a page that
 * is not connected, an order that waits for its payment, a change the server refused. Kept apart from the
 * main texts and read only where the live app is, so the demo builds leave them out.
 */

export interface LiveMessages {
  sync: { failed: string; codes: Record<string, string> }
  loginErrors: Record<string, string>
  opening: string
  noPages: string
  noPagesBody: string
  connectPages: string
  postsFailed: string
  retry: string
  notConnected: string
  notConnectedBody: string
  reconnect: string
  checkoutNote: string
  order: string
  ordering: string
  ordered: string
  orderedBody: (page: string) => string
  pendingTitle: string
  pendingBody: (pkg: string) => string
  contact: string
  pending: string
  refunded: string
}

const ckb: LiveMessages = {
  sync: {
    failed: 'گۆڕانکارییەکە پاشەکەوت نەکرا؛ تکایە دووبارە هەوڵ بدەرەوە.',
    codes: {
      offline: 'پەیوەندی بە ئینتەرنێتەوە نییە؛ تکایە ئینتەرنێتەکەت بپشکنە.',
      signed_out: 'کاتی چوونەژوورەوەکەت بەسەرچووە؛ تکایە دووبارە بچۆ ژوورەوە.',
      limit: 'سنووری پۆستە چالاکەکانی پلانەکەت پڕ بووە.',
      no_plan: 'ئەم پەیجە پلانی چالاکی نییە.',
      needs_template: 'سەرەتا قاڵبێک بۆ ئەم پۆستە هەڵبژێرە.',
      page_blocked: 'ئەم پەیجە ڕاگیراوە. پەیوەندی بە پشتگیرییەوە بکە.',
      page_not_connected: 'ئەم پەیجە بە فەیسبووکەوە نەبەستراوەتەوە. دووبارە بە فەیسبووک بچۆ ژوورەوە.',
      app_closed: 'Welambot ئێستا داخراوە. کەمێکی تر هەوڵ بدەوە.',
      too_many_requests: 'داواکاری زۆر لە ماوەیەکی کەمدا. چەند چرکەیەک چاوەڕێ بکە.',
      facebook_error: 'فەیسبووک وەڵامی نەدایەوە. کەمێکی تر هەوڵ بدەوە.',
      plan_running: 'ئەم پەیجە پلانێکی چالاکی هەیە.',
      too_many_pending: 'چەند داواکارییەکت هێشتا چاوەڕێی پارەدانن.',
      too_many_templates: 'گەیشتوویتە زۆرترین ژمارەی قاڵبەکان.',
      not_found: 'ئەمە نەدۆزرایەوە؛ لاپەڕەکە نوێ بکەوە.',
    },
  },
  loginErrors: {
    facebook_cancelled: 'چوونەژوورەوە تەواو نەکرا. دووبارە هەوڵ بدەوە.',
    facebook_unavailable: 'چوونەژوورەوە بە فەیسبووک هێشتا ئامادە نییە. کەمێکی تر هەوڵ بدەوە.',
    facebook_failed: 'فەیسبووک چوونەژوورەوەکەی تەواو نەکرد. دووبارە هەوڵ بدەوە.',
    facebook_state: 'کاتی چوونەژوورەوە بەسەرچوو. دووبارە هەوڵ بدەوە.',
    app_closed: 'Welambot ئێستا داخراوە. کەمێکی تر هەوڵ بدەوە.',
    suspended: 'ئەم هەژمارە ڕاگیراوە. پەیوەندی بە پشتگیرییەوە بکە.',
    too_many_requests: 'هەوڵی زۆر درا. چەند خولەکێک چاوەڕێ بکە.',
  },
  opening: 'فەیسبووک دەکرێتەوە…',
  noPages: 'هیچ پەیجێک نەبەسترایەوە',
  noPagesBody: 'تکایە دووبارە بچۆ ژوورەوە و لە پەنجەرەی فەیسبووکدا پەیجەکانت هەڵبژێرە.',
  connectPages: 'بەستنەوەی پەیجەکان',
  postsFailed: 'پۆستەکان لە فەیسبووکەوە نەخوێندرانەوە.',
  retry: 'دووبارە هەوڵدانەوە',
  notConnected: 'ئەم پەیجە بە Welambot نەبەستراوەتەوە',
  notConnectedBody: 'بۆ ئەوەی وەڵام بداتەوە، دووبارە بە فەیسبووک بچۆ ژوورەوە و ڕێگە بەم پەیجە بدە.',
  reconnect: 'دووبارە بەستنەوە',
  checkoutNote: 'دوای ناردنی داواکارییەکە، تیمی Welambot بۆ پارەدان پەیوەندیت پێوە دەکات؛ پلانەکەت دوای پارەدان دەست پێدەکات.',
  order: 'ناردنی داواکاری',
  ordering: 'دەنێردرێت…',
  ordered: 'داواکارییەکە نێردرا',
  orderedBody: (page) => `بەم زووانە بۆ پارەدان پەیوەندیت پێوە دەکەین؛ پلانی ${page} دوای پارەدان چالاک دەبێت.`,
  pendingTitle: 'داواکارییەکەت چاوەڕێی پارەدانە',
  pendingBody: (pkg) => `داواکاریی ${pkg} گەیشت؛ بۆ پارەدان لە ڕێگەی تێلێگرامەوە پەیوەندیمان پێوە بکە.`,
  contact: 'پەیوەندی لە تێلێگرام',
  pending: 'چاوەڕێی پارەدان',
  refunded: 'گەڕێندرایەوە',
}

const ar: LiveMessages = {
  sync: {
    failed: 'لم يُحفظ التغيير. حاول مرة أخرى.',
    codes: {
      offline: 'لا اتصال بالخادم. تحقق من الإنترنت.',
      signed_out: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
      limit: 'امتلأ حد المنشورات النشطة في خطتك.',
      no_plan: 'لا توجد خطة نشطة لهذه الصفحة.',
      needs_template: 'اختر قالبًا أولًا.',
      page_blocked: 'هذه الصفحة موقوفة. تواصل مع الدعم.',
      page_not_connected: 'هذه الصفحة غير مربوطة بفيسبوك. سجّل الدخول بفيسبوك مرة أخرى.',
      app_closed: 'Welambot مغلق الآن. حاول بعد قليل.',
      too_many_requests: 'طلبات كثيرة في وقت قصير. انتظر بضع ثوانٍ.',
      facebook_error: 'لم يستجب فيسبوك. حاول بعد قليل.',
      plan_running: 'لهذه الصفحة خطة نشطة.',
      too_many_pending: 'لديك عدة طلبات ما زالت بانتظار الدفع.',
      too_many_templates: 'بلغ عدد القوالب الحد الأقصى.',
      not_found: 'لم يُعثر على هذا؛ حدّث الصفحة.',
    },
  },
  loginErrors: {
    facebook_cancelled: 'لم يكتمل تسجيل الدخول. حاول مرة أخرى.',
    facebook_unavailable: 'تسجيل الدخول بفيسبوك غير جاهز بعد. حاول بعد قليل.',
    facebook_failed: 'لم يكمل فيسبوك تسجيل الدخول. حاول مرة أخرى.',
    facebook_state: 'انتهت مهلة تسجيل الدخول. حاول مرة أخرى.',
    app_closed: 'Welambot مغلق الآن. حاول بعد قليل.',
    suspended: 'هذا الحساب موقوف. تواصل مع الدعم.',
    too_many_requests: 'محاولات كثيرة. انتظر بضع دقائق.',
  },
  opening: 'جارٍ فتح فيسبوك…',
  noPages: 'لم تصل أي صفحة مع تسجيل دخولك',
  noPagesBody: 'سجّل الدخول مرة أخرى واختر صفحاتك في نافذة فيسبوك.',
  connectPages: 'ربط الصفحات',
  postsFailed: 'تعذّر قراءة المنشورات من فيسبوك.',
  retry: 'إعادة',
  notConnected: 'هذه الصفحة غير مربوطة بـ Welambot',
  notConnectedBody: 'لكي تردّ، سجّل الدخول بفيسبوك مرة أخرى واسمح بهذه الصفحة.',
  reconnect: 'إعادة الربط',
  checkoutNote: 'بعد إرسال الطلب يتواصل معك فريق Welambot للدفع؛ وتبدأ الخطة فور وصول المبلغ.',
  order: 'إرسال الطلب',
  ordering: 'جارٍ الإرسال…',
  ordered: 'أُرسل الطلب',
  orderedBody: (page) => `سنتواصل معك للدفع؛ وتُفعَّل خطة ${page} فور وصول المبلغ.`,
  pendingTitle: 'طلبك بانتظار الدفع',
  pendingBody: (pkg) => `وصل طلب ${pkg}. تواصل معنا على تيليجرام للدفع؛ تبدأ الخطة بعد الدفع.`,
  contact: 'تواصل على تيليجرام',
  pending: 'بانتظار الدفع',
  refunded: 'مُسترد',
}

const en: LiveMessages = {
  sync: {
    failed: "The change wasn't saved. Try again.",
    codes: {
      offline: "Can't reach the server. Check your internet connection.",
      signed_out: 'Your session ended. Sign in again.',
      limit: "Your plan's active posts are all in use.",
      no_plan: 'This page has no active plan.',
      needs_template: 'Choose a template first.',
      page_blocked: 'This page is blocked. Contact support.',
      page_not_connected: "This page isn't connected to Facebook. Sign in with Facebook again.",
      app_closed: 'Welambot is closed right now. Try again soon.',
      too_many_requests: 'Too many requests at once. Wait a few seconds.',
      facebook_error: "Facebook didn't answer. Try again soon.",
      plan_running: 'This page already has an active plan.',
      too_many_pending: 'You have several orders waiting for payment.',
      too_many_templates: 'You have the most templates allowed.',
      not_found: "That wasn't found; reload the page.",
    },
  },
  loginErrors: {
    facebook_cancelled: "Sign-in wasn't finished. Try again.",
    facebook_unavailable: "Signing in with Facebook isn't ready yet. Try again soon.",
    facebook_failed: "Facebook didn't complete the sign-in. Try again.",
    facebook_state: 'The sign-in timed out. Try again.',
    app_closed: 'Welambot is closed right now. Try again soon.',
    suspended: 'This account is blocked. Contact support.',
    too_many_requests: 'Too many tries. Wait a few minutes.',
  },
  opening: 'Opening Facebook…',
  noPages: 'No page came with your sign-in',
  noPagesBody: "Sign in again and choose your pages in Facebook's window.",
  connectPages: 'Connect pages',
  postsFailed: "Couldn't read the posts from Facebook.",
  retry: 'Try again',
  notConnected: "This page isn't connected to Welambot",
  notConnectedBody: 'To reply, sign in with Facebook again and allow this page.',
  reconnect: 'Connect again',
  checkoutNote: "After you send the order, Welambot's team contacts you to arrange the payment; the plan starts as soon as it's paid.",
  order: 'Send the order',
  ordering: 'Sending…',
  ordered: 'Order sent',
  orderedBody: (page) => `We'll contact you about the payment; ${page}'s plan starts as soon as it's paid.`,
  pendingTitle: 'Your order is waiting for payment',
  pendingBody: (pkg) => `Your ${pkg} order is in. Message us on Telegram to pay; the plan starts right after.`,
  contact: 'Message on Telegram',
  pending: 'Waiting for payment',
  refunded: 'Refunded',
}

export const liveText: Record<Lang, LiveMessages> = { ckb, ar, en }
