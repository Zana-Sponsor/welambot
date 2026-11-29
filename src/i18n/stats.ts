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
  retry: string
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
  emptyTitle: 'لەم ماوەیەدا هێشتا هیچ کۆمێنتێک وەڵام نەدراوەتەوە',
  emptyBody: 'وەڵامدانەوە بۆ پۆستێک چالاک بکە؛ هەموو کۆمێنتێکی نوێ لێرە دەژمێردرێت.',
  emptyAction: 'چالاککردنی پۆستێک',
  messageNote: 'فەیسبووک نامەی تایبەت تەنها بۆ پرۆفایلی کەسی دەنێرێت، هەرگیز بۆ پەیج، یەک جار بۆ هەر کۆمێنتێک و لە ماوەی 7 ڕۆژدا. ئەو نامانەی نەنێردران بەم یاسایانە ڕاگیران.',
  failed: 'ئامارەکان نەخوێندرانەوە.',
  retry: 'دووبارە هەوڵبدەوە',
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
  emptyTitle: 'لم يُرد على أي تعليق في هذه المدة بعد',
  emptyBody: 'فعّل الرد التلقائي لمنشور؛ يُحتسب هنا كل تعليق جديد.',
  emptyAction: 'تفعيل منشور',
  messageNote: 'يرسل فيسبوك الرسالة الخاصة إلى الحسابات الشخصية فقط، ولا يرسلها إلى الصفحات أبدًا، ومرة واحدة لكل تعليق خلال 7 أيام. الرسائل التي لم تُرسل أوقفتها هذه القواعد.',
  failed: 'تعذّرت قراءة الإحصاءات.',
  retry: 'إعادة المحاولة',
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
  emptyTitle: 'No comments answered in this period yet',
  emptyBody: 'Turn on replies for a post; every new comment is counted here.',
  emptyAction: 'Turn on a post',
  messageNote: 'Facebook sends private messages only to personal profiles, never to Pages, once per comment and within 7 days. The messages that were not sent were stopped by these rules.',
  failed: 'The statistics could not be read.',
  retry: 'Try again',
}

export const statsText: Record<Lang, StatsMessages> = { ckb, ar, en }
