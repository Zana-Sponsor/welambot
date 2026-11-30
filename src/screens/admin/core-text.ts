import { useSettings } from '../../app/settings'
import type { Lang } from '../../i18n/types'

/*
 * The words the console's sign-in and price editor use, kept out of the main texts so that visitors and
 * customers never download them: they come with the console.
 */

export interface AdminCore {
  intro: string
  signInTitle: string
  email: string
  password: string
  signIn: string
  signingIn: string
  wrong: string
  tooMany: string
  offline: string
  /** The account is blocked. */
  blocked: string
  notAdmin: (email: string) => string
  signOut: string
  signedInAs: (email: string) => string
  price: string
  postLimit: string
  months: string
  /** The free plan: its length in days, and the switch that offers it to customers. */
  days: string
  freeOn: string
  freeOnHint: string
  recommended: string
  /** A paid package: customers can buy it (off: hidden, the plans made with it go on). */
  available: string
  availableHint: string
  unavailableHint: string
  /** Turning the last one off is refused: something stays on sale. */
  lastAvailable: string
  /** No limit on posts. */
  unlimited: string
  unlimitedHint: string
  offer: string
  offerHint: string
  /** One tap sets the offer price: "10%", or "For the price of 2 months" (from the one-month package's price). */
  quick: string
  priceOfMonths: (months: number) => string
  /** What the offer comes to, under it: how much less, and how long (no date: until it is turned off). */
  less: (amount: string) => string
  noEnd: string
  salePrice: string
  saleEnds: string
  saleTooHigh: string
  /** A field that does not hold a usable number. */
  invalid: (field: string) => string
  saving: string
  saved: string
  failed: string
  preview: string
  noChanges: string
}

const ckb: AdminCore = {
  intro: 'ئەوەی لێرە دەیگۆڕیت یەکسەر لە ماڵپەڕ و ئەپەکەدا دەردەکەوێت.',
  signInTitle: 'چوونەژوورەوەی بەڕێوەبەر',
  email: 'ئیمەیڵ',
  password: 'وشەی نهێنی',
  signIn: 'چوونەژوورەوە',
  signingIn: 'چوونەژوورەوە…',
  wrong: 'ئیمەیڵ یان وشەی نهێنی هەڵەیە.',
  tooMany: 'هەوڵی زۆرت دا. چەند خولەکێک چاوەڕێ بکە، پاشان دووبارە هەوڵبدەوە.',
  offline: 'پەیوەندی بە سێرڤەرەوە نەکرا. دووبارە هەوڵبدەوە.',
  blocked: 'ئەم هەژمارە بلۆک کراوە.',
  notAdmin: (email) => `${email} مۆڵەتی گۆڕینی نرخەکانی نییە.`,
  signOut: 'چوونەدەرەوە',
  signedInAs: (email) => `چوویتە ژوورەوە بە ${email}`,
  price: 'نرخ (د.ع)',
  postLimit: 'پۆستی چالاک لە یەک کاتدا',
  months: 'ماوە (مانگ)',
  days: 'ماوە (ڕۆژ)',
  freeOn: 'پێشکەشکردنی پلانی بێبەرامبەر',
  freeOnHint: 'کڕیار بە دووگمەیەک بۆ هەر پەیجێک یەکجار چالاکی دەکات.',
  recommended: 'باشترین پاکێج',
  available: 'بۆ کڕین بەردەستە',
  availableHint: 'کڕیاران لە ماڵپەڕ و ئەپەکەدا دەیبینن و دەیکڕن.',
  unavailableHint: 'شاراوەیە و ناکڕدرێت؛ پلانە چالاکەکانی تا کۆتایی بەردەوام دەبن.',
  lastAvailable: 'دەبێت لانیکەم پاکێجێک بۆ کڕین بەردەست بێت.',
  unlimited: 'پۆست و ڕیڵی بێ سنوور',
  unlimitedHint: 'هەر ژمارەیەک پۆست و ڕیڵ لە یەک کاتدا وەڵام دەدەنەوە.',
  offer: 'ئۆفەر و داشکاندن',
  offerHint: 'نرخێکی کەمتر بۆ ماوەیەک؛ نرخی پێشوو لەسەر کارتەکان هێڵی بەسەردا دێت.',
  quick: 'داشکاندنی خێرا',
  priceOfMonths: (months) => `بە نرخی ${months} مانگ`,
  less: (amount) => `${amount} کەمتر`,
  noEnd: 'تا دەیکوژێنیتەوە',
  salePrice: 'نرخی ئۆفەر (د.ع)',
  saleEnds: 'کۆتایی ئۆفەر (ئارەزوومەندانە)',
  saleTooHigh: 'نرخی ئۆفەر دەبێت کەمتر بێت لە نرخەکە.',
  invalid: (field) => `${field}: ژمارەیەکی دروست بنووسە.`,
  saving: 'پاشەکەوت دەکرێت…',
  saved: 'نرخەکان پاشەکەوت کران.',
  failed: 'پاشەکەوت نەکرا. دووبارە هەوڵبدەوە.',
  preview: 'وەک لە ماڵپەڕ دەردەکەوێت',
  noChanges: 'هیچ گۆڕانکارییەک نییە.',
}

const ar: AdminCore = {
  intro: 'ما تغيّره هنا يظهر فورًا في الموقع والتطبيق.',
  signInTitle: 'دخول المسؤول',
  email: 'البريد الإلكتروني',
  password: 'كلمة المرور',
  signIn: 'دخول',
  signingIn: 'جارٍ الدخول…',
  wrong: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  tooMany: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول مرة أخرى.',
  offline: 'تعذّر الاتصال بالخادم. حاول مرة أخرى.',
  blocked: 'هذا الحساب محظور.',
  notAdmin: (email) => `لا يملك ${email} صلاحية تغيير الأسعار.`,
  signOut: 'خروج',
  signedInAs: (email) => `دخلت باسم ${email}`,
  price: 'السعر (د.ع)',
  postLimit: 'منشورات فعّالة في وقت واحد',
  months: 'المدة (بالأشهر)',
  days: 'المدة (بالأيام)',
  freeOn: 'تقديم الخطة المجانية',
  freeOnHint: 'يفعّلها العميل بزر، مرة واحدة لكل صفحة.',
  recommended: 'أفضل باقة',
  available: 'متاحة للشراء',
  availableHint: 'يراها العملاء في الموقع والتطبيق ويشترونها.',
  unavailableHint: 'مخفية ولا تُشترى؛ الخطط الجارية بها تستمر حتى نهايتها.',
  lastAvailable: 'يجب أن تبقى باقة واحدة على الأقل متاحة للشراء.',
  unlimited: 'منشورات وريلز بلا حدود',
  unlimitedHint: 'أي عدد من المنشورات والريلز يردّ في الوقت نفسه.',
  offer: 'عرض وخصم',
  offerHint: 'سعر أقل لفترة؛ يظهر السعر السابق مشطوبًا على البطاقات.',
  quick: 'خصم سريع',
  priceOfMonths: (months) => (months === 1 ? 'بسعر شهر واحد' : months === 2 ? 'بسعر شهرين' : months <= 10 ? `بسعر ${months} أشهر` : `بسعر ${months} شهرًا`),
  less: (amount) => `أقل بـ ${amount}`,
  noEnd: 'حتى تُوقفه',
  salePrice: 'سعر العرض (د.ع)',
  saleEnds: 'نهاية العرض (اختياري)',
  saleTooHigh: 'يجب أن يكون سعر العرض أقل من السعر.',
  invalid: (field) => `${field}: أدخل رقمًا صحيحًا.`,
  saving: 'جارٍ الحفظ…',
  saved: 'تم حفظ الأسعار.',
  failed: 'لم يتم الحفظ. حاول مرة أخرى.',
  preview: 'كما يظهر في الموقع',
  noChanges: 'لا توجد تغييرات.',
}

const en: AdminCore = {
  intro: 'What you change here shows at once on the site and in the app.',
  signInTitle: 'Admin sign-in',
  email: 'Email',
  password: 'Password',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  wrong: 'Wrong email or password.',
  tooMany: 'Too many tries. Wait a few minutes, then try again.',
  offline: 'Could not reach the server. Try again.',
  blocked: 'This account is blocked.',
  notAdmin: (email) => `${email} can't change prices.`,
  signOut: 'Sign out',
  signedInAs: (email) => `Signed in as ${email}`,
  price: 'Price (IQD)',
  postLimit: 'Active posts at a time',
  months: 'Length (months)',
  days: 'Length (days)',
  freeOn: 'Offer the free plan',
  freeOnHint: 'Customers start it with a button, once per page.',
  recommended: 'Best package',
  available: 'Available to buy',
  availableHint: 'Customers see it on the site and in the app, and can buy it.',
  unavailableHint: 'Hidden and not sold; plans already running with it go on until they end.',
  lastAvailable: 'At least one package has to stay available to buy.',
  unlimited: 'Unlimited posts and reels',
  unlimitedHint: 'Any number of posts and reels reply at the same time.',
  offer: 'Offer and discount',
  offerHint: 'A lower price for a while; the cards show the old price crossed out.',
  quick: 'Quick discount',
  priceOfMonths: (months) => `Price of ${months === 1 ? '1 month' : `${months} months`}`,
  less: (amount) => `${amount} less`,
  noEnd: 'Until you turn it off',
  salePrice: 'Offer price (IQD)',
  saleEnds: 'Offer ends (optional)',
  saleTooHigh: 'The offer price must be below the price.',
  invalid: (field) => `${field}: enter a valid number.`,
  saving: 'Saving…',
  saved: 'Prices saved.',
  failed: 'Not saved. Try again.',
  preview: 'As it shows on the site',
  noChanges: 'No changes.',
}

export const ADMIN_CORE: Record<Lang, AdminCore> = { ckb, ar, en }

export function useAdminCore(): AdminCore {
  const { lang } = useSettings()
  return ADMIN_CORE[lang]
}
