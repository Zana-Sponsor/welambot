import type { Lang } from './types'

/*
 * The Statistics screen's words, in their own module: they load with that screen (a download of its own), so
 * the first download stays small. Its name in the menu is in the main texts (nav.stats).
 */

export interface StatsMessages {
  title: string
  period30: string
  period7: string
  comments: string
  commentsFoot: string
  replied: string
  /** Under the replies: the share of comments answered. */
  replyRate: (percent: string) => string
  liked: string
  messaged: string
  /** Under the private messages: how many Facebook did not deliver. */
  notSent: (count: string) => string
  chartTitle: string
  day: string
  showTable: string
  showChart: string
  topPosts: string
  replies: (count: string) => string
  post: string
  emptyTitle: string
  emptyBody: string
  emptyAction: string
  messageNote: string
  failed: string
  failedBody: string
  retry: string
  /** What the comments asked (the templates' questions), and how many asked to order. */
  askedTitle: string
  askedHint: string
  topics: Record<'price' | 'address' | 'delivery' | 'phone' | 'hours' | 'size' | 'custom', string>
  /** A question taken out of its template since. */
  removedTopic: string
  orders: string
  share: (percent: string) => string
}

const ckb: StatsMessages = {
  title: 'ئامارەکان',
  period30: '30 ڕۆژی ڕابردوو',
  period7: '7 ڕۆژی ڕابردوو',
  comments: 'کۆمێنتەکان',
  commentsFoot: 'لە پۆستە چالاکەکاندا',
  replied: 'وەڵامدراوە',
  replyRate: (percent) => `${percent}% ی کۆمێنتەکان`,
  liked: 'لایککراوە',
  messaged: 'نامەی تایبەت',
  notSent: (count) => `${count} نەنێردرا`,
  chartTitle: 'وەڵامەکان بە پێی ڕۆژ',
  day: 'ڕۆژ',
  showTable: 'پیشاندان وەک خشتە',
  showChart: 'پیشاندان وەک چارت',
  topPosts: 'پۆستەکانی زۆرترین وەڵام',
  replies: (count) => `${count} وەڵام`,
  post: 'پۆست',
  emptyTitle: 'هێشتا هیچ ئامارێک نییە',
  emptyBody: 'ئامارەکان دوای چالاککردنی وەڵامدانەوەی ئۆتۆماتیکی پیشان دەدرێن.',
  emptyAction: 'بینینی پۆستەکان',
  messageNote: 'فەیسبووک نامەی تایبەت تەنها بۆ پرۆفایلی کەسی دەنێرێت، یەک جار بۆ هەر کۆمێنتێک و لە ماوەی 7 ڕۆژدا.',
  failed: 'ئامارەکان بار نەبوون؛ تکایە دووبارە هەوڵ بدەرەوە.',
  failedBody: 'ئەگەر دووبارە بووەوە، پەیوەندی ئینتەرنێتەکەت بپشکنە.',
  retry: 'دووبارە هەوڵبدەوە',
  askedTitle: 'کۆمێنتەکان لەسەر چی بوون',
  askedHint: 'بەپێی پرسیارەکانی قاڵبەکانت',
  topics: { price: 'نرخ', address: 'ناونیشان', delivery: 'گەیاندن', phone: 'ژمارەی پەیوەندی', hours: 'کاتی کار', size: 'قەبارە و ڕەنگ', custom: 'پرسیاری تایبەت' },
  removedTopic: 'پرسیارێکی سڕاوە',
  orders: 'داواکردن',
  share: (percent) => `${percent}%`,
}

const ar: StatsMessages = {
  title: 'الإحصاءات',
  period30: 'آخر 30 يومًا',
  period7: 'آخر 7 أيام',
  comments: 'التعليقات',
  commentsFoot: 'على المنشورات المفعّلة',
  replied: 'تم الرد عليها',
  replyRate: (percent) => `${percent}% من التعليقات`,
  liked: 'تم الإعجاب بها',
  messaged: 'الرسائل الخاصة',
  notSent: (count) => `لم تُرسل: ${count}`,
  chartTitle: 'الردود حسب اليوم',
  day: 'اليوم',
  showTable: 'عرض كجدول',
  showChart: 'عرض كمخطط',
  topPosts: 'المنشورات الأكثر ردًا',
  replies: (count) => `الردود: ${count}`,
  post: 'منشور',
  emptyTitle: 'لا توجد إحصاءات بعد',
  emptyBody: 'تظهر الإحصاءات بعد تفعيل الرد التلقائي.',
  emptyAction: 'عرض المنشورات',
  messageNote: 'يرسل فيسبوك الرسالة الخاصة إلى الحسابات الشخصية فقط، مرة واحدة لكل تعليق وخلال 7 أيام.',
  failed: 'تعذّر تحميل الإحصاءات؛ يرجى المحاولة مرة أخرى.',
  failedBody: 'إذا تكرّر ذلك، فتحقّق من اتصالك بالإنترنت.',
  retry: 'إعادة المحاولة',
  askedTitle: 'عمّ سألت التعليقات',
  askedHint: 'حسب أسئلة قوالبك',
  topics: { price: 'السعر', address: 'العنوان', delivery: 'التوصيل', phone: 'رقم التواصل', hours: 'أوقات الدوام', size: 'القياس واللون', custom: 'سؤال خاص' },
  removedTopic: 'سؤال محذوف',
  orders: 'طلب الشراء',
  share: (percent) => `${percent}%`,
}

const en: StatsMessages = {
  title: 'Statistics',
  period30: 'Last 30 days',
  period7: 'Last 7 days',
  comments: 'Comments',
  commentsFoot: 'on active posts',
  replied: 'Replied',
  replyRate: (percent) => `${percent}% of comments`,
  liked: 'Liked',
  messaged: 'Private messages',
  notSent: (count) => `${count} not sent`,
  chartTitle: 'Replies per day',
  day: 'Day',
  showTable: 'Show as a table',
  showChart: 'Show as a chart',
  topPosts: 'Most replied posts',
  replies: (count) => `${count} replies`,
  post: 'Post',
  emptyTitle: 'No statistics yet',
  emptyBody: 'Statistics appear once automatic replies are turned on.',
  emptyAction: 'View posts',
  messageNote: 'Facebook sends private messages only to personal profiles, once per comment and within 7 days.',
  failed: 'The statistics could not be loaded; please try again.',
  failedBody: 'If this keeps happening, check your internet connection.',
  retry: 'Try again',
  askedTitle: 'What comments asked about',
  askedHint: 'By your templates’ questions',
  topics: { price: 'Price', address: 'Address', delivery: 'Delivery', phone: 'Contact number', hours: 'Opening hours', size: 'Size and colour', custom: 'Your own question' },
  removedTopic: 'A removed question',
  orders: 'Ordering',
  share: (percent) => `${percent}%`,
}

export const statsText: Record<Lang, StatsMessages> = { ckb, ar, en }
