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
  /** Under it (Facebook or Instagram). */
  postsFailedBody: string
  retry: string
  notConnected: string
  notConnectedBody: string
  reconnect: string
  /** An Instagram account that has to be connected again (Unified Login, not Facebook's sign-in). */
  notConnectedInstagram: string
  notConnectedInstagramBody: string
  /** An Instagram account connected without the comments permission. */
  noComments: string
  noCommentsBody: string
  /** Back from Meta's Unified Login: what became of connecting Instagram (instagram=… in the address). */
  instagram: Record<string, string>
  postsFailedInstagram: string
  checkoutNote: string
  order: string
  ordering: string
  ordered: string
  orderedBody: (page: string) => string
  pendingTitle: string
  pendingBody: string
  contact: string
  pending: string
  refunded: string
  /** Paying an order online with FastPay (once the server has its keys), and coming back from its page. */
  fastpay: {
    note: string
    pay: string
    opening: string
    otherWay: string
    pendingBody: string
    checking: string
    paid: string
    paidBody: (page: string, date: string) => string
    cancelled: string
    cancelledBody: string
    /** Cancelled on FastPay's page (its Cancel button): the order is cancelled too. */
    cancelledThere: string
    unconfirmed: string
    unconfirmedBody: string
    checkAgain: string
    /** Paying in the FastPay app: opened from a phone, its QR scanned from a computer; or on FastPay's website. */
    appBody: string
    scanBody: string
    openApp: string
    showQr: string
    preparing: string
    web: string
    waiting: string
    qrAlt: string
  }
  /** A customer who does not want to pay cancels an order that waits for its payment (asked first). */
  cancelOrder: {
    button: string
    title: string
    body: (pkg: string, price: string) => string
    special: string
    confirm: string
    keep: string
    done: string
    paid: string
  }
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
      page_not_connected: 'ئەم پەیجە نەبەستراوەتەوە؛ دووبارە بیبەستەوە.',
      app_closed: 'Welambot ئێستا داخراوە. کەمێکی تر هەوڵ بدەوە.',
      too_many_requests: 'داواکاری زۆر لە ماوەیەکی کەمدا. چەند چرکەیەک چاوەڕێ بکە.',
      facebook_error: 'فەیسبووک وەڵامی نەدایەوە. کەمێکی تر هەوڵ بدەوە.',
      plan_running: 'ئەم پەیجە پلانێکی چالاکی هەیە.',
      package_off: 'ئەم پاکێجە ئێستا بۆ کڕین بەردەست نییە.',
      too_many_pending: 'چەند داواکارییەکت هێشتا چاوەڕێی پارەدانن.',
      payments_off: 'پارەدانی ئۆنلاین ئێستا بەردەست نییە؛ بۆ پارەدان پەیوەندیمان پێوە بکە.',
      payment_unavailable: 'FastPay ئێستا وەڵام ناداتەوە؛ کەمێکی تر هەوڵ بدەوە.',
      too_many_attempts: 'هەوڵی زۆر بۆ پارەدانی ئەم داواکارییە درا؛ پەیوەندیمان پێوە بکە.',
      order_not_waiting: 'ئەم داواکارییە چاوەڕێی پارەدان نییە.',
      too_many_templates: 'گەیشتوویتە زۆرترین ژمارەی قاڵبەکان.',
      not_found: 'ئەمە نەدۆزرایەوە؛ لاپەڕەکە نوێ بکەوە.',
      like_unavailable: 'ئینستاگرام ڕێگەی لایککردنی بۆ ئەم هەژمارە نەداوە.',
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
  postsFailedBody: 'زۆرجار کاتییە؛ دوای کەمێک دووبارە هەوڵ بدەرەوە.',
  retry: 'دووبارە هەوڵدانەوە',
  notConnected: 'ئەم پەیجە بە Welambot نەبەستراوەتەوە',
  notConnectedBody: 'بۆ ئەوەی وەڵام بداتەوە، دووبارە بە فەیسبووک بچۆ ژوورەوە و ڕێگە بەم پەیجە بدە.',
  reconnect: 'دووبارە بەستنەوە',
  notConnectedInstagram: 'ئەم هەژمارەی ئینستاگرامە بە Welambot نەبەستراوەتەوە',
  notConnectedInstagramBody: 'بۆ ئەوەی وەڵام بداتەوە، دووبارە ئینستاگرامەکە ببەستەوە و ڕێگە بەم هەژمارە بدە.',
  noComments: 'ڕێگەی کۆمێنتەکان نەدراوە',
  noCommentsBody: 'بۆ وەڵامدانەوەی کۆمێنتەکان، ئینستاگرامەکە دووبارە ببەستەوە و ڕێگە بە بەڕێوەبردنی کۆمێنتەکان بدە.',
  instagram: {
    connected: 'ئینستاگرام بەسترایەوە؛ ئێستا لە لیستی پەیجەکاندا هەڵیبژێرە.',
    none: 'هیچ هەژمارێکی ئینستاگرام نەبەسترایەوە. دڵنیابە هەژمارەکەت پرۆفیشناڵە و لە پەنجەرەکەدا هەڵیبژێرە.',
    cancelled: 'بەستنەوەی ئینستاگرام تەواو نەکرا.',
    failed: 'ئینستاگرام نەبەسترایەوە؛ تکایە دووبارە هەوڵ بدەرەوە.',
    owned: 'ئەم هەژمارەی ئینستاگرامە پێشتر بە هەژمارێکی تری Welambot بەستراوەتەوە.',
    unavailable: 'بەستنەوەی ئینستاگرام هێشتا بەردەست نییە.',
    closed: 'Welambot ئێستا داخراوە. کەمێکی تر هەوڵ بدەوە.',
    too_many_requests: 'هەوڵی زۆر درا. چەند خولەکێک چاوەڕێ بکە.',
  },
  postsFailedInstagram: 'پۆستەکان لە ئینستاگرامەوە نەخوێندرانەوە.',
  checkoutNote: 'دوای ناردنی داواکارییەکە، تیمی Welambot بۆ پارەدان پەیوەندیت پێوە دەکات؛ پلانەکەت دوای پارەدان دەست پێدەکات.',
  order: 'ناردنی داواکاری',
  ordering: 'دەنێردرێت…',
  ordered: 'داواکارییەکە نێردرا',
  orderedBody: (page) => `بەم زووانە بۆ پارەدان پەیوەندیت پێوە دەکەین؛ پلانی ${page} دوای پارەدان چالاک دەبێت.`,
  pendingTitle: 'داواکارییەکەت چاوەڕێی پارەدانە',
  pendingBody: 'داواکارییەکەت تۆمارکرا! پەیوەندیمان پێوە بکە بۆ تەواوکردنی پڕۆسەی پارەدان.',
  contact: 'پەیوەندی لە تێلێگرام',
  pending: 'چاوەڕێی پارەدان',
  refunded: 'گەڕێندرایەوە',
  fastpay: {
    note: 'پارەدان لە پەڕەی پارێزراوی FastPay دەکرێت؛ پلانەکەت یەکسەر دوای پارەدان چالاک دەبێت.',
    pay: 'پارەدان بە FastPay',
    opening: 'FastPay دەکرێتەوە…',
    otherWay: 'ناردنی داواکاری و پارەدان بە ڕێگایەکی تر',
    pendingBody: 'بە FastPay پارەکەی بدە تا پلانەکەت یەکسەر چالاک بێت، یان بۆ ڕێگایەکی تری پارەدان پەیوەندیمان پێوە بکە.',
    checking: 'پارەدانەکەت لە FastPay دەپشکنرێت…',
    paid: 'پارەکە وەرگیرا',
    paidBody: (page, date) => `سوپاس! پلانی ${page} چالاکە تا ${date}.`,
    cancelled: 'پارەدانەکە تەواو نەبوو',
    cancelledBody: 'داواکارییەکەت چاوەڕێی پارەدانە؛ دەتوانیت ئێستا پارەکەی بدەیت.',
    cancelledThere: 'پارەدانەکەت لە FastPay هەڵوەشاندەوە، بۆیە داواکارییەکەش هەڵوەشایەوە. هەر کاتێک بتەوێت دەتوانیت داواکارییەکی نوێ بکەیت.',
    unconfirmed: 'پارەدانەکە هێشتا پشتڕاست نەکراوەتەوە',
    unconfirmedBody: 'ئەگەر پارەت داوە، هەر کە FastPay پشتڕاستی بکاتەوە پلانەکەت چالاک دەبێت.',
    checkAgain: 'دووبارە پشکنینەوە',
    appBody: 'ئەپی FastPay دەکرێتەوە؛ پارەکە بدە و بگەڕێوە ئێرە، پلانەکەت یەکسەر چالاک دەبێت.',
    scanBody: 'بە ئەپی FastPay ـی مۆبایلەکەت ئەم QR ـە سکان بکە و پارەکە بدە؛ پلانەکەت یەکسەر چالاک دەبێت.',
    openApp: 'کردنەوەی ئەپی FastPay',
    showQr: 'پیشاندانی QR ـی FastPay',
    preparing: 'ئامادە دەکرێت…',
    web: 'پارەدان لە ماڵپەڕی FastPay',
    waiting: 'چاوەڕێی پارەدانەکەتین…',
    qrAlt: 'QR ـی پارەدان بە FastPay',
  },
  cancelOrder: {
    button: 'هەڵوەشاندنەوەی داواکاری',
    title: 'داواکارییەکە هەڵدەوەشێنیتەوە؟',
    body: (pkg, price) => `داواکاریی ${pkg} (${price}) هەڵدەوەشێتەوە و هیچ پارەیەکت لێ وەرناگیرێت. هەر کاتێک بتەوێت دەتوانیت داواکارییەکی نوێ بکەیت.`,
    special: 'ئۆفەرە تایبەتەکەش دەگەڕێتەوە بۆ پەیجەکەت تا کاتەکەی تەواو دەبێت.',
    confirm: 'بەڵێ، هەڵیبوەشێنەوە',
    keep: 'نا، با بمێنێت',
    done: 'داواکارییەکە هەڵوەشایەوە.',
    paid: 'ئەم داواکارییە پێشتر پارەی دراوە؛ پلانەکەت چالاک کرا.',
  },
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
      page_not_connected: 'هذه الصفحة غير مربوطة؛ اربطها مرة أخرى.',
      app_closed: 'Welambot مغلق الآن. حاول بعد قليل.',
      too_many_requests: 'طلبات كثيرة في وقت قصير. انتظر بضع ثوانٍ.',
      facebook_error: 'لم يستجب فيسبوك. حاول بعد قليل.',
      plan_running: 'لهذه الصفحة خطة نشطة.',
      package_off: 'هذه الباقة غير متاحة للشراء الآن.',
      too_many_pending: 'لديك عدة طلبات ما زالت بانتظار الدفع.',
      payments_off: 'الدفع الإلكتروني غير متاح الآن؛ تواصل معنا للدفع.',
      payment_unavailable: 'لا يستجيب FastPay الآن؛ حاول بعد قليل.',
      too_many_attempts: 'جرت محاولات دفع كثيرة لهذا الطلب؛ تواصل معنا.',
      order_not_waiting: 'هذا الطلب ليس بانتظار الدفع.',
      too_many_templates: 'بلغ عدد القوالب الحد الأقصى.',
      not_found: 'لم يُعثر على هذا؛ حدّث الصفحة.',
      like_unavailable: 'لم يسمح إنستغرام بالإعجاب لهذا الحساب.',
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
  postsFailedBody: 'غالبًا ما يكون ذلك مؤقتًا؛ حاول مجددًا بعد قليل.',
  retry: 'إعادة',
  notConnected: 'هذه الصفحة غير مربوطة بـ Welambot',
  notConnectedBody: 'لكي تردّ، سجّل الدخول بفيسبوك مرة أخرى واسمح بهذه الصفحة.',
  reconnect: 'إعادة الربط',
  notConnectedInstagram: 'حساب إنستغرام هذا غير مربوط بـ Welambot',
  notConnectedInstagramBody: 'لكي تردّ، اربط إنستغرام مرة أخرى واسمح بهذا الحساب.',
  noComments: 'لم يُمنح إذن التعليقات',
  noCommentsBody: 'للرد على التعليقات، اربط إنستغرام مرة أخرى واسمح بإدارة التعليقات.',
  instagram: {
    connected: 'تم ربط إنستغرام؛ اختره الآن من قائمة الصفحات.',
    none: 'لم يُربط أي حساب إنستغرام. تأكد أن حسابك احترافي واختره في النافذة.',
    cancelled: 'لم يكتمل ربط إنستغرام.',
    failed: 'لم يُربط إنستغرام؛ حاول مرة أخرى.',
    owned: 'حساب إنستغرام هذا مربوط بحساب آخر على Welambot.',
    unavailable: 'ربط إنستغرام غير متاح بعد.',
    closed: 'Welambot مغلق الآن. حاول بعد قليل.',
    too_many_requests: 'محاولات كثيرة. انتظر بضع دقائق.',
  },
  postsFailedInstagram: 'تعذّر قراءة المنشورات من إنستغرام.',
  checkoutNote: 'بعد إرسال الطلب يتواصل معك فريق Welambot للدفع؛ وتبدأ الخطة فور وصول المبلغ.',
  order: 'إرسال الطلب',
  ordering: 'جارٍ الإرسال…',
  ordered: 'أُرسل الطلب',
  orderedBody: (page) => `سنتواصل معك للدفع؛ وتُفعَّل خطة ${page} فور وصول المبلغ.`,
  pendingTitle: 'طلبك بانتظار الدفع',
  pendingBody: 'تم تسجيل طلبك! تواصل معنا لإكمال عملية الدفع.',
  contact: 'تواصل على تيليجرام',
  pending: 'بانتظار الدفع',
  refunded: 'مُسترد',
  fastpay: {
    note: 'يتم الدفع في صفحة FastPay الآمنة؛ وتُفعَّل خطتك فور الدفع.',
    pay: 'الدفع عبر FastPay',
    opening: 'جارٍ فتح FastPay…',
    otherWay: 'إرسال الطلب والدفع بطريقة أخرى',
    pendingBody: 'ادفع عبر FastPay لتُفعَّل خطتك فورًا، أو تواصل معنا للدفع بطريقة أخرى.',
    checking: 'جارٍ التحقق من دفعتك لدى FastPay…',
    paid: 'تم استلام الدفعة',
    paidBody: (page, date) => `شكرًا لك! خطة ${page} فعّالة حتى ${date}.`,
    cancelled: 'لم يكتمل الدفع',
    cancelledBody: 'طلبك بانتظار الدفع؛ يمكنك الدفع الآن.',
    cancelledThere: 'ألغيت الدفع في FastPay، فأُلغي الطلب أيضاً. يمكنك تقديم طلب جديد متى شئت.',
    unconfirmed: 'لم يتم تأكيد الدفع بعد',
    unconfirmedBody: 'إن كنت قد دفعت، تُفعَّل خطتك فور تأكيد FastPay للدفعة.',
    checkAgain: 'التحقق مجددًا',
    appBody: 'يُفتح تطبيق FastPay؛ ادفع ثم عُد إلى هنا، وتُفعَّل خطتك فورًا.',
    scanBody: 'امسح رمز QR هذا بتطبيق FastPay على هاتفك وادفع؛ تُفعَّل خطتك فورًا.',
    openApp: 'فتح تطبيق FastPay',
    showQr: 'عرض رمز QR من FastPay',
    preparing: 'جارٍ التحضير…',
    web: 'الدفع عبر موقع FastPay',
    waiting: 'بانتظار دفعتك…',
    qrAlt: 'رمز QR للدفع عبر FastPay',
  },
  cancelOrder: {
    button: 'إلغاء الطلب',
    title: 'هل تريد إلغاء الطلب؟',
    body: (pkg, price) => `سيُلغى طلب ${pkg} (${price}) ولن يُؤخذ منك أي مبلغ. يمكنك تقديم طلب جديد متى شئت.`,
    special: 'ويعود العرض الخاص إلى صفحتك حتى انتهاء مدته.',
    confirm: 'نعم، ألغِه',
    keep: 'لا، أبقِه',
    done: 'أُلغي الطلب.',
    paid: 'هذا الطلب مدفوع بالفعل؛ فُعّلت خطتك.',
  },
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
      page_not_connected: "This page isn't connected; connect it again.",
      app_closed: 'Welambot is closed right now. Try again soon.',
      too_many_requests: 'Too many requests at once. Wait a few seconds.',
      facebook_error: "Facebook didn't answer. Try again soon.",
      plan_running: 'This page already has an active plan.',
      package_off: 'This package is not available to buy right now.',
      too_many_pending: 'You have several orders waiting for payment.',
      payments_off: "Paying online isn't available right now; contact us to pay.",
      payment_unavailable: "FastPay isn't answering right now; try again in a moment.",
      too_many_attempts: 'This order has had too many payment attempts; contact us.',
      order_not_waiting: "This order isn't waiting for payment.",
      too_many_templates: 'You have the most templates allowed.',
      not_found: "That wasn't found; reload the page.",
      like_unavailable: "Instagram hasn't allowed likes for this account.",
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
  postsFailedBody: 'This is usually brief; try again in a moment.',
  retry: 'Try again',
  notConnected: "This page isn't connected to Welambot",
  notConnectedBody: 'To reply, sign in with Facebook again and allow this page.',
  reconnect: 'Connect again',
  notConnectedInstagram: "This Instagram account isn't connected to Welambot",
  notConnectedInstagramBody: 'To reply, connect Instagram again and allow this account.',
  noComments: "The comments permission wasn't given",
  noCommentsBody: 'To reply to comments, connect Instagram again and allow managing comments.',
  instagram: {
    connected: 'Instagram connected; choose it in your pages now.',
    none: "No Instagram account was connected. Make sure it's a professional account and choose it in the window.",
    cancelled: "Connecting Instagram wasn't finished.",
    failed: "Instagram wasn't connected; please try again.",
    owned: 'This Instagram account is already connected to another Welambot account.',
    unavailable: "Connecting Instagram isn't available yet.",
    closed: 'Welambot is closed right now. Try again soon.',
    too_many_requests: 'Too many tries. Wait a few minutes.',
  },
  postsFailedInstagram: "Couldn't read the posts from Instagram.",
  checkoutNote: "After you send the order, Welambot's team contacts you to arrange the payment; the plan starts as soon as it's paid.",
  order: 'Send the order',
  ordering: 'Sending…',
  ordered: 'Order sent',
  orderedBody: (page) => `We'll contact you about the payment; ${page}'s plan starts as soon as it's paid.`,
  pendingTitle: 'Your order is waiting for payment',
  pendingBody: 'Your order is registered! Contact us to complete the payment.',
  contact: 'Message on Telegram',
  pending: 'Waiting for payment',
  refunded: 'Refunded',
  fastpay: {
    note: "You pay on FastPay's secure page; your plan starts as soon as the payment goes through.",
    pay: 'Pay with FastPay',
    opening: 'Opening FastPay…',
    otherWay: 'Send the order and pay another way',
    pendingBody: 'Pay with FastPay and your plan starts at once, or contact us to pay another way.',
    checking: 'Checking your payment with FastPay…',
    paid: 'Payment received',
    paidBody: (page, date) => `Thank you! ${page}'s plan is active until ${date}.`,
    cancelled: "The payment wasn't completed",
    cancelledBody: 'Your order is waiting for payment; you can pay it now.',
    cancelledThere: 'You cancelled the payment on FastPay, so the order was cancelled too. You can place a new order any time.',
    unconfirmed: "The payment isn't confirmed yet",
    unconfirmedBody: 'If you paid, your plan starts as soon as FastPay confirms it.',
    checkAgain: 'Check again',
    appBody: 'The FastPay app opens; pay there, then come back here. Your plan starts at once.',
    scanBody: 'Scan this QR with the FastPay app on your phone and pay; your plan starts at once.',
    openApp: 'Open the FastPay app',
    showQr: 'Show the FastPay QR',
    preparing: 'Preparing…',
    web: "Pay on FastPay's website",
    waiting: 'Waiting for your payment…',
    qrAlt: 'FastPay payment QR',
  },
  cancelOrder: {
    button: 'Cancel order',
    title: 'Cancel this order?',
    body: (pkg, price) => `The ${pkg} order (${price}) will be cancelled and nothing will be charged. You can place a new order any time.`,
    special: 'Your special offer comes back to your page while it lasts.',
    confirm: 'Yes, cancel it',
    keep: 'No, keep it',
    done: 'Order cancelled.',
    paid: 'This order was already paid; your plan is active.',
  },
}

export const liveText: Record<Lang, LiveMessages> = { ckb, ar, en }
