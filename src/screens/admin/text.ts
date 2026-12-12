import { useSettings } from '../../app/settings'
import type { Lang } from '../../i18n'
import type { EventKind, ImageKind, OrderStatus, PaymentMethod, PlanSource, Platform, Role } from './api'

/*
 * The admin console's words, in Kurdish (Sorani), Arabic and English. They live with the console (loaded
 * only on /admin), not in the site's main messages. Numbers use Western digits in all three, as agreed.
 */

export type Section = 'overview' | 'accounts' | 'pages' | 'orders' | 'sales' | 'packages' | 'notices' | 'app' | 'backups' | 'logs' | 'me'
export type LogTab = EventKind | 'admin'

type N = (n: number) => string

export interface AdminText {
  console: string
  sections: Record<Section, string>
  groups: { customers: string; money: string; messages: string; system: string }
  common: {
    menu: string
    loading: string
    failed: string
    retry: string
    loadMore: string
    refresh: string
    save: string
    saving: string
    saved: string
    cancel: string
    close: string
    create: string
    search: string
    all: string
    optional: string
    noResults: string
    /** Under it, and under a list that did not load. */
    noResultsBody: string
    failedBody: string
    by: (name: string) => string
    system: string
    unknown: string
    never: string
    signOut: string
    signedInAs: (email: string) => string
    details: string
    change: string
    yes: string
    no: string
  }
  time: { justNow: string; minutesAgo: N; hoursAgo: N; daysAgo: N; minutes: N; hours: N; days: N; months: N }
  status: {
    active: string
    blocked: string
    planActive: string
    expired: string
    noPlan: string
    open: string
    closed: string
    order: Record<OrderStatus, string>
  }
  roles: Record<Role, string>
  platforms: Record<Platform, string>
  methods: Record<PaymentMethod, string>
  sources: Record<PlanSource, string>
  overview: {
    hero: string
    heroSub: (count: number) => string
    today: string
    waiting: string
    waitingSub: (amount: string) => string
    activePlans: string
    activePlansSub: (expired: number) => string
    customers: string
    customersSub: (blocked: number) => string
    errors: string
    security: string
    last24h: string
    appOpen: string
    appClosed: string
    appOpenText: string
    appClosedText: string
    manage: string
    server: string
    database: string
    dbUp: string
    dbDown: string
    release: string
    uptime: string
    memory: string
    week: string
    seeSales: string
  }
  /** The Facebook card on the overview: sign-in and replies, and what Meta's dashboard needs. */
  facebook: {
    title: string
    on: string
    off: string
    webhookMissing: string
    offText: string
    onText: string
    pages: (connected: number, total: number) => string
    problems: (count: number) => string
    config: string
    noConfig: string
    resubscribe: string
    resubscribed: string
    resubscribeFailed: string
    addresses: string
    redirect: string
    deauthorize: string
    deletion: string
    webhook: string
    verifyToken: string
    /** The Instagram lines: Unified Login, the accounts connected, its notifications. */
    instagram: string
    instagramAccounts: (connected: number, total: number) => string
    instagramProblems: (count: number) => string
    instagramConfig: string
    instagramOff: string
    instagramWebhookMissing: string
    /** The pages do not send the taps on private messages' buttons: the pictures cannot follow. */
    messagesMissing: string
  }
  accounts: {
    add: string
    searchLabel: string
    filters: { all: string; customers: string; admins: string; blocked: string }
    name: string
    email: string
    phone: string
    role: string
    status: string
    lastLogin: string
    joined: string
    password: string
    passwordHint: string
    adminNeeds: string
    created: string
    block: string
    unblock: string
    blockTitle: (name: string) => string
    blockBody: string
    unblockTitle: (name: string) => string
    unblockBody: string
    blocked: string
    unblocked: string
    makeAdmin: string
    makeCustomer: string
    roleTitle: (name: string) => string
    toAdminBody: string
    toCustomerBody: string
    roleChanged: string
    setPassword: string
    setPasswordHint: string
    passwordSet: string
    signOutAll: string
    signOutAllBody: string
    signedOut: N
    yourself: string
    pages: string
    orders: string
    noPages: string
    noOrders: string
    signsIn: string
    withPassword: string
    withFacebook: string
    noSignIn: string
  }
  pages: {
    add: string
    searchLabel: string
    filters: { all: string; active: string; expired: string; none: string; blocked: string }
    page: string
    owner: string
    plan: string
    status: string
    platform: string
    name: string
    url: string
    urlHint: string
    created: string
    daysLeft: N
    until: (date: string) => string
    endedOn: (date: string) => string
    posts: N
    open: string
    activate: string
    activateHint: string
    package: string
    months: string
    endsAt: string
    endsAtHint: string
    activated: string
    removePlan: string
    removeTitle: string
    removeBody: string
    removed: string
    transfer: string
    transferTo: string
    transferHint: string
    transferred: string
    block: string
    unblock: string
    blockTitle: (name: string) => string
    blockBody: string
    changeOwner: string
    ownerChanged: string
    saved: string
    orders: string
    source: string
    pickPage: string
    /** A special offer to this page: a package at its own price until a day, used once. */
    offer: string
    offerHint: string
    offerPrice: string
    offerEnds: string
    offerNote: string
    offerNoteHint: string
    /** The page's plan runs until then: the offer's months go on the end of it. */
    offerRunning: (date: string) => string
    /** The page has an open offer: sending another replaces it. */
    offerReplaces: string
    offerSend: string
    offerSent: string
    /** The open offer, in the page's facts: the package and price, until when. */
    offerNow: string
    offerLine: (pkg: string, price: string, date: string) => string
    /** The weekly offer on a page: how much off every package, until its day and time. */
    weeklyLine: (percent: number, until: string) => string
    withdraw: string
    withdrawTitle: string
    withdrawBody: string
    withdrawn: string
  }
  orders: {
    add: string
    filters: { pending: string; paid: string; cancelled: string; refunded: string; all: string }
    page: string
    customer: string
    package: string
    amount: string
    method: string
    status: string
    date: string
    note: string
    quantity: string
    amountHint: (price: string) => string
    paidNow: string
    paidNowHint: string
    created: string
    markPaid: string
    paidTitle: string
    paidBody: (pkg: string, page: string) => string
    paid: string
    cancel: string
    cancelTitle: string
    cancelBody: string
    cancelled: string
    refund: string
    refundTitle: string
    refundBody: string
    refunded: string
    months: N
    discount: (amount: string) => string
    paidAt: (date: string) => string
    byAdmin: string
    byCustomer: string
    recordedBy: string
    /** Paid (or tried) online: FastPay's transaction id, and the order's id there (or how many tries). */
    fastpay: string
    fastpayPaid: (id: string) => string
    fastpayTried: N
    /** Who paid online (their FastPay account's number), and a refund sent back there. */
    fastpayPayer: (phone: string) => string
    fastpayRefunded: (id: string) => string
    /** In the refund's confirmation: send the money back to that account (on by default), or only mark it. */
    toFastpay: string
    toFastpayHint: (phone: string) => string
    refundFastpayBody: string
  }
  sales: {
    range: string
    days: N
    today: string
    last7: string
    last30: string
    thisMonth: string
    all: string
    waiting: string
    byDay: string
    byDayHint: string
    byPackage: string
    byMethod: string
    orders: N
    showTable: string
    showChart: string
    day: string
    empty: string
    total: string
  }
  notices: {
    compose: string
    audience: string
    everyone: string
    oneCustomer: string
    customer: string
    title: string
    body: string
    send: string
    sent: string
    history: string
    toAll: string
    toOne: (name: string) => string
    delete: string
    deleteTitle: string
    deleteBody: string
    deleted: string
    empty: string
    emptyBody: string
    pickCustomer: string
  }
  app: {
    openTitle: string
    closedTitle: string
    openText: string
    closedText: string
    close: string
    open: string
    message: string
    messageHint: string
    closeTitle: string
    closeBody: string
    openTitleConfirm: string
    openBody: string
    closedNow: string
    openedNow: string
    lastChange: (who: string, when: string) => string
    saveMessage: string
    messageSaved: string
    /** Pausing one screen of the customer app at a time. */
    screensTitle: string
    screensIntro: string
    /** The switch: on while the screen works. */
    screenOn: (name: string) => string
    paused: string
    screenMessage: string
    screenMessageHint: string
    screenUntil: string
    screenUntilHint: string
    saveScreens: string
    screensSaved: string
    pausedCount: (count: number) => string
    /** Offering Instagram to every customer. */
    instagramTitle: string
    instagramText: string
    instagramSwitch: string
    instagramOnNow: string
    instagramOffNow: string
    /** The weekly offer («ئۆفەری تایبەت بۆتۆ!»): its switch and what it does. */
    weeklyTitle: string
    weeklyText: string
    weeklySwitch: string
    weeklyOnNow: string
    weeklyOffNow: string
  }
  logs: {
    tabs: Record<LogTab, string>
    hints: Record<LogTab, string>
    time: string
    what: string
    who: string
    where: string
    empty: Record<LogTab, string>
    emptyBody: string
    request: string
    path: string
    code: string
  }
  me: {
    title: string
    intro: string
    current: string
    next: string
    repeat: string
    hint: string
    mismatch: string
    change: string
    changed: string
  }
  /** Backups and full images of the server, and putting either back. */
  backups: {
    intro: string
    imageTitle: string
    imageText: (at: string, kept: number) => string
    dataTitle: string
    dataText: (at: string, kept: number) => string
    takeImage: string
    takeBackup: string
    restore: string
    imageKinds: Record<ImageKind, string>
    backupKinds: Record<string, string>
    noImages: string
    noBackups: string
    imagesOff: string
    imagesProblem: string
    expires: (date: string) => string
    showAll: (count: number) => string
    free: (free: string, total: string) => string
    serverUp: (date: string) => string
    updated: (when: string) => string
    unavailable: string
    preparing: string
    imageAsked: string
    backupAsked: string
    restoreAsked: string
    takeImageTitle: string
    takeImageBody: string
    takeImageReplaces: (name: string, date: string) => string
    restoreImageTitle: string
    restoreImageBody: (date: string) => string
    restoreDataTitle: string
    restoreDataBody: (date: string) => string
    typeYes: string
    typeYesHint: string
    restoreNow: string
    /** What the server's helper is doing now. */
    running: Record<'backup' | 'image' | 'restore-backup' | 'restore-image' | 'refresh', string>
    waiting: string
    done: Record<'backup' | 'image' | 'restore-backup' | 'restore-image', string>
    failed: Record<'backup' | 'image' | 'restore-backup' | 'restore-image', string>
    /** Why the helper could not do it (its codes). */
    problems: Record<string, string>
    removedOld: (name: string) => string
    reconnecting: string
    /** The whole server going back to an image: the page waits for it and opens again by itself. */
    returnTitle: string
    returnText: string
    returnAsked: string
    returnDown: string
    returnUp: string
    returnSlow: string
    reload: string
  }
  actions: Record<string, string>
  /** By the server's error code; `error` when there is no better word. */
  errors: Record<string, string> & { error: string; offline: string; signed_out: string }
  fieldInvalid: (field: string) => string
  fields: Record<string, string>
}

const ckb: AdminText = {
  console: 'پانێڵی بەڕێوەبردن',
  sections: {
    overview: 'سەرەتا',
    accounts: 'هەژمارەکان',
    pages: 'پەیجەکان',
    orders: 'ئۆردەرەکان',
    sales: 'فرۆشەکان',
    packages: 'پاکێج و نرخەکان',
    notices: 'ئاگادارییەکان',
    app: 'دۆخی ئەپ',
    backups: 'باکئەپ و گەڕاندنەوە',
    logs: 'لۆگەکان',
    me: 'هەژماری من',
  },
  groups: { customers: 'کڕیاران', money: 'پارە و فرۆش', messages: 'پەیوەندی', system: 'سیستەم' },
  common: {
    menu: 'بەشەکانی پانێڵ',
    loading: 'بار دەکرێت…',
    failed: 'بار نەکرا. دووبارە هەوڵبدەوە.',
    retry: 'دووبارە هەوڵبدەوە',
    loadMore: 'زیاتر پیشان بدە',
    refresh: 'نوێکردنەوە',
    save: 'پاشەکەوتکردن',
    saving: 'پاشەکەوت دەکرێت…',
    saved: 'پاشەکەوت کرا.',
    cancel: 'پاشگەزبوونەوە',
    close: 'داخستن',
    create: 'دروستکردن',
    search: 'گەڕان',
    all: 'هەموو',
    optional: 'ئارەزوومەندانە',
    noResults: 'هیچ شتێک نەدۆزرایەوە.',
    noResultsBody: 'گەڕانێکی تر یان پاڵاوتنێکی تر تاقی بکەرەوە.',
    failedBody: 'ئەگەر دووبارە بووەوە، پەیوەندی ئینتەرنێتەکەت بپشکنە.',
    by: (name) => `لەلایەن ${name}`,
    system: 'سیستەم',
    unknown: 'نەناسراو',
    never: 'هەرگیز',
    signOut: 'چوونەدەرەوە',
    signedInAs: (email) => `چوویتە ژوورەوە بە ${email}`,
    details: 'وردەکاری',
    change: 'گۆڕین',
    yes: 'بەڵێ',
    no: 'نەخێر',
  },
  time: {
    justNow: 'ئێستا',
    minutesAgo: (n) => `${n} خولەک لەمەوبەر`,
    hoursAgo: (n) => `${n} کاتژمێر لەمەوبەر`,
    daysAgo: (n) => `${n} ڕۆژ لەمەوبەر`,
    minutes: (n) => `${n} خولەک`,
    hours: (n) => `${n} کاتژمێر`,
    days: (n) => `${n} ڕۆژ`,
    months: (n) => `${n} مانگ`,
  },
  status: {
    active: 'چالاک',
    blocked: 'بلۆککراو',
    planActive: 'پلانی چالاک',
    expired: 'بەسەرچووە',
    noPlan: 'بێ پلان',
    open: 'کراوەیە',
    closed: 'داخراوە',
    order: { pending: 'چاوەڕوان', paid: 'پارەدراو', cancelled: 'هەڵوەشاوە', refunded: 'گەڕێنراوە' },
  },
  roles: { user: 'کڕیار', super_admin: 'سوپەر ئادمین' },
  platforms: { facebook: 'فەیسبووک', instagram: 'ئینستاگرام' },
  methods: { fib: 'FIB', fastpay: 'FastPay', zaincash: 'زەین کاش', cash: 'نەختینە', transfer: 'حەواڵەی بانکی', card: 'کارتی بانکی', gift: 'دیاری' },
  sources: { order: 'ئۆردەر', admin: 'لەلایەن ئادمینەوە', free: 'مانگی بەخۆڕایی', transfer: 'گوازراوەتەوە' },
  overview: {
    hero: 'فرۆشی ئەم مانگە',
    heroSub: (count) => `${count} ئۆردەری پارەدراو`,
    today: 'فرۆشی ئەمڕۆ',
    waiting: 'ئۆردەری چاوەڕوان',
    waitingSub: (amount) => `کۆی ${amount}`,
    activePlans: 'پەیجی پلان‌چالاک',
    activePlansSub: (expired) => `${expired} بەسەرچووە`,
    customers: 'کڕیاران',
    customersSub: (blocked) => `${blocked} بلۆککراو`,
    errors: 'هەڵەکانی سێرڤەر',
    security: 'ڕووداوی ئاسایش',
    last24h: '24 کاتژمێری ڕابردوو',
    appOpen: 'ئەپەکە کراوەیە',
    appClosed: 'ئەپەکە داخراوە',
    appOpenText: 'کڕیاران دەتوانن ئەپەکە بەکاربهێنن.',
    appClosedText: 'کڕیاران ناتوانن بچنە ژوورەوە؛ پەیامەکەت دەبینن.',
    manage: 'بەڕێوەبردن',
    server: 'سێرڤەر',
    database: 'داتابەیس',
    dbUp: 'کاردەکات',
    dbDown: 'کارناکات',
    release: 'وەشان',
    uptime: 'ماوەی کارکردن',
    memory: 'بیرگە',
    week: 'فرۆشی 7 ڕۆژی ڕابردوو',
    seeSales: 'هەموو فرۆشەکان',
  },
  facebook: {
    title: 'فەیسبووک',
    on: 'کار دەکات',
    off: 'ناچالاک',
    webhookMissing: 'Webhook دانەنراوە',
    offText: 'سیکرێتی ئەپی فەیسبووک (FB_APP_SECRET) لە GitHub دانەنراوە؛ چوونەژوورەوە و وەڵامدانەوە ڕاگیراون.',
    onText: 'چوونەژوورەوە بە فەیسبووک و وەڵامدانەوەی خۆکار ئامادەن.',
    pages: (connected, total) => `${connected} لە ${total} پەیج بەستراوەتەوە`,
    problems: (count) => `${count} پەیج پێویستی بە چوونەژوورەوەی نوێ هەیە`,
    config: 'ڕێکخستنی Login for Business',
    noConfig: 'دانەنراوە',
    resubscribe: 'دووبارە بەستنەوەی Webhook',
    resubscribed: 'Webhook بەسترایەوە',
    resubscribeFailed: 'Webhook نەبەسترایەوە',
    addresses: 'ناونیشانەکان بۆ داشبۆردی Meta',
    redirect: 'Valid OAuth Redirect URI',
    deauthorize: 'Deauthorize callback URL',
    deletion: 'Data Deletion Request URL',
    webhook: 'Webhook: Callback URL',
    verifyToken: 'Webhook: Verify token',
    instagram: 'ئینستاگرام',
    instagramAccounts: (connected, total) => `${connected} لە ${total} هەژماری ئینستاگرام بەستراوەتەوە`,
    instagramProblems: (count) => `${count} هەژمار پێویستی بە بەستنەوەی نوێ هەیە`,
    instagramConfig: 'ڕێکخستنی Unified Login',
    instagramOff: 'ڕێکخستنی Unified Login (FB_IG_CONFIG_ID) دانەنراوە؛ ئینستاگرام نابەسترێتەوە.',
    instagramWebhookMissing: 'Webhook ی ئینستاگرام دانەنراوە',
    messagesMissing: 'پەیجەکان داگرتنی دوگمەی نامەکان نانێرن (messages)؛ وێنەکان ناچن.',
  },
  accounts: {
    add: 'هەژماری نوێ',
    searchLabel: 'گەڕان بە ناو، ئیمەیڵ یان مۆبایل',
    filters: { all: 'هەموو', customers: 'کڕیاران', admins: 'ئادمینەکان', blocked: 'بلۆککراو' },
    name: 'ناو',
    email: 'ئیمەیڵ',
    phone: 'ژمارەی مۆبایل',
    role: 'ڕۆڵ',
    status: 'دۆخ',
    lastLogin: 'دوایین چوونەژوورەوە',
    joined: 'دروستکراوە',
    password: 'وشەی نهێنی',
    passwordHint: 'لانیکەم 12 پیت. بێ وشەی نهێنی، کڕیار بە فەیسبووک دەچێتە ژوورەوە.',
    adminNeeds: 'سوپەر ئادمین پێویستی بە ئیمەیڵ و وشەی نهێنییەکی بەهێز هەیە.',
    created: 'هەژمارەکە دروستکرا.',
    block: 'بلۆککردن',
    unblock: 'لابردنی بلۆک',
    blockTitle: (name) => `${name} بلۆک بکرێت؟`,
    blockBody: 'یەکسەر لە هەموو ئامێرەکان دەچێتە دەرەوە و ناتوانێت بچێتەوە ژوورەوە تا بلۆکەکە لادەبەیت.',
    unblockTitle: (name) => `بلۆکی ${name} لاببرێت؟`,
    unblockBody: 'دەتوانێت دووبارە بچێتە ژوورەوە و ئەپەکە بەکاربهێنێت.',
    blocked: 'هەژمارەکە بلۆک کرا.',
    unblocked: 'بلۆکەکە لابرا.',
    makeAdmin: 'کردن بە سوپەر ئادمین',
    makeCustomer: 'کردن بە کڕیار',
    roleTitle: (name) => `ڕۆڵی ${name} بگۆڕدرێت؟`,
    toAdminBody: 'دەسەڵاتی تەواوی پانێڵەکەی دەبێت: نرخ، هەژمار، پلان و داخستنی ئەپ.',
    toCustomerBody: 'دەسەڵاتی پانێڵەکەی نامێنێت و لە هەموو ئامێرەکان دەچێتە دەرەوە.',
    roleChanged: 'ڕۆڵەکە گۆڕدرا.',
    setPassword: 'دانانی وشەی نهێنی',
    setPasswordHint: 'لانیکەم 12 پیت. هەموو چوونەژوورەوەکانی ئێستای کۆتایی دێن.',
    passwordSet: 'وشەی نهێنی دانرا.',
    signOutAll: 'دەرکردن لە هەموو ئامێرەکان',
    signOutAllBody: 'لە هەموو ئامێرێک دەچێتە دەرەوە و دەبێت دووبارە بچێتەوە ژوورەوە.',
    signedOut: (n) => `لە ${n} ئامێر دەرکرا.`,
    yourself: 'ئەمە هەژماری خۆتە.',
    pages: 'پەیجەکانی',
    orders: 'ئۆردەرەکانی',
    noPages: 'هیچ پەیجێکی نییە.',
    noOrders: 'هیچ ئۆردەرێکی نییە.',
    signsIn: 'چوونەژوورەوە بە',
    withPassword: 'ئیمەیڵ و وشەی نهێنی',
    withFacebook: 'فەیسبووک',
    noSignIn: 'هێشتا ناتوانێت بچێتە ژوورەوە',
  },
  pages: {
    add: 'پەیجی نوێ',
    searchLabel: 'گەڕان بە ناوی پەیج یان بەستەر',
    filters: { all: 'هەموو', active: 'پلانی چالاک', expired: 'بەسەرچوو', none: 'بێ پلان', blocked: 'بلۆککراو' },
    page: 'پەیج',
    owner: 'خاوەن',
    plan: 'پلان',
    status: 'دۆخ',
    platform: 'پلاتفۆرم',
    name: 'ناوی پەیج',
    url: 'بەستەری پەیج',
    urlHint: 'بۆ نموونە https://www.facebook.com/…',
    created: 'پەیجەکە زیادکرا.',
    daysLeft: (n) => `${n} ڕۆژ ماوە`,
    until: (date) => `تا ${date}`,
    endedOn: (date) => `لە ${date} تەواو بوو`,
    posts: (n) => `${n} پۆست`,
    open: 'کردنەوەی پەیج',
    activate: 'چالاککردنی پلان',
    activateHint: 'ئەگەر هەمان پاکێج چالاک بێت، مانگەکان دەخرێنە سەر کۆتاییەکەی؛ ئەگەرنا پلانی نوێ لە ئێستاوە دەست پێدەکات.',
    package: 'پاکێج',
    months: 'ژمارەی مانگ',
    endsAt: 'یان بەرواری کۆتایی',
    endsAtHint: 'ئەگەر بەروار هەڵبژێریت، ژمارەی مانگ بەکارناهێنرێت.',
    activated: 'پلانەکە چالاک کرا.',
    removePlan: 'لابردنی پلان',
    removeTitle: 'پلانەکە لاببرێت؟',
    removeBody: 'پەیجەکە یەکسەر بێ پلان دەمێنێتەوە و وەڵامدانەوەکان دەوەستن.',
    removed: 'پلانەکە لابرا.',
    transfer: 'گواستنەوەی پلان',
    transferTo: 'بۆ ئەم پەیجە',
    transferHint: 'پلانەکە بە هەمان کۆتایی دەچێتە سەر پەیجەکەی تر. مانگی بەخۆڕایی ناگوازرێتەوە، و پەیجەکەی تر نابێت پلانی چالاکی هەبێت.',
    transferred: 'پلانەکە گوازرایەوە.',
    block: 'بلۆککردنی پەیج',
    unblock: 'لابردنی بلۆکی پەیج',
    blockTitle: (name) => `${name} بلۆک بکرێت؟`,
    blockBody: 'پەیجەکە ناتوانێت ئۆردەری نوێ بکات تا بلۆکەکە لادەبەیت.',
    changeOwner: 'گۆڕینی خاوەن',
    ownerChanged: 'خاوەنی پەیجەکە گۆڕدرا.',
    saved: 'پەیجەکە پاشەکەوت کرا.',
    orders: 'ئۆردەرەکانی ئەم پەیجە',
    source: 'سەرچاوە',
    pickPage: 'پەیجێک هەڵبژێرە',
    offer: 'ناردنی ئۆفەری تایبەت',
    offerHint: 'نرخێکی تایبەت بۆ پاکێجێک، تەنها بۆ ئەم پەیجە و بۆ یەکجار. خاوەنەکەی ئاگادار دەکرێتەوە و لە پلانەکان دەیبینێت.',
    offerPrice: 'نرخی ئۆفەر (د.ع)',
    offerEnds: 'کۆتایی ئۆفەر',
    offerNote: 'پەیام بۆ کڕیار',
    offerNoteHint: 'لەگەڵ ئۆفەرەکە نیشان دەدرێت.',
    offerRunning: (date) => `پلانی ئەم پەیجە تا ${date} چالاکە؛ ئەگەر ئۆفەرەکە وەربگرێت، مانگەکان دەخرێنە سەر کۆتاییەکەی.`,
    offerReplaces: 'ئەم پەیجە ئۆفەرێکی هەیە؛ ئۆفەری نوێ جێگەی دەگرێتەوە.',
    offerSend: 'ناردنی ئۆفەر',
    offerSent: 'ئۆفەرەکە نێردرا',
    offerNow: 'ئۆفەری تایبەت',
    offerLine: (pkg, price, date) => `${pkg} بە ${price}، تا ${date}`,
    weeklyLine: (percent, until) => `ئۆفەری هەفتانە: داشکاندنی ${percent}% لە هەموو پاکێجەکان، تا ${until}`,
    withdraw: 'کشاندنەوەی ئۆفەر',
    withdrawTitle: 'ئۆفەرەکە بکشێنرێتەوە؟',
    withdrawBody: 'خاوەنی پەیجەکە چیتر نایبینێت و ئاگادارییەکەشی لادەبرێت.',
    withdrawn: 'ئۆفەرەکە کشێنرایەوە',
  },
  orders: {
    add: 'ئۆردەری نوێ',
    filters: { pending: 'چاوەڕوان', paid: 'پارەدراو', cancelled: 'هەڵوەشاوە', refunded: 'گەڕێنراوە', all: 'هەموو' },
    page: 'پەیج',
    customer: 'کڕیار',
    package: 'پاکێج',
    amount: 'بڕی پارە',
    method: 'شێوازی پارەدان',
    status: 'دۆخ',
    date: 'بەروار',
    note: 'تێبینی',
    quantity: 'چەند جار (ماوە)',
    amountHint: (price) => `بەتاڵی بهێڵە بۆ نرخی ئێستا (${price}). کەمتر بنووسە بۆ داشکاندن.`,
    paidNow: 'پارەکە وەرگیراوە',
    paidNowHint: 'پلانەکە یەکسەر چالاک دەبێت.',
    created: 'ئۆردەرەکە تۆمار کرا.',
    markPaid: 'پارەدرا — چالاککردن',
    paidTitle: 'پارەدانەکە پشتڕاست دەکەیتەوە؟',
    paidBody: (pkg, page) => `پلانی ${pkg} بۆ ${page} چالاک دەبێت (ئەگەر پێشتر چالاک بێت، مانگەکان دەخرێنە سەری).`,
    paid: 'پارەدانەکە تۆمار کرا و پلانەکە چالاک بوو.',
    cancel: 'هەڵوەشاندنەوە',
    cancelTitle: 'ئۆردەرەکە هەڵبوەشێتەوە؟',
    cancelBody: 'ئۆردەرەکە دادەخرێت و هیچ پلانێک چالاک نابێت.',
    cancelled: 'ئۆردەرەکە هەڵوەشایەوە.',
    refund: 'گەڕاندنەوەی پارە',
    refundTitle: 'پارەکە بگەڕێنرێتەوە؟',
    refundBody: 'مانگەکانی ئەم ئۆردەرە لە پلانی پەیجەکە کەم دەکرێنەوە؛ ئەگەر هیچ نەمێنێت، پلانەکە لادەبرێت. لە فرۆشەکان دەردەچێت.',
    refunded: 'پارەکە گەڕێنرایەوە.',
    months: (n) => `${n} مانگ`,
    discount: (amount) => `داشکاندن ${amount}`,
    paidAt: (date) => `پارەدراوە ${date}`,
    byAdmin: 'لەلایەن ئادمینەوە',
    byCustomer: 'لەلایەن کڕیارەوە',
    recordedBy: 'تۆمارکراوە لەلایەن',
    fastpay: 'FastPay',
    fastpayPaid: (id) => `پارەدراوە · ئۆردەر لە FastPay: ${id}`,
    fastpayTried: (n) => `${n} هەوڵ، هێشتا پارە نەدراوە`,
    fastpayPayer: (phone) => `هەژماری FastPay ـی پارەدەر: \u2066${phone}\u2069`,
    fastpayRefunded: (id) => `پارەکە گەڕێنرایەوە بۆ FastPay · ${id}`,
    toFastpay: 'گەڕاندنەوەی پارە بۆ هەژماری FastPay ـی کڕیار',
    toFastpayHint: (phone) => `پارەکە لە باڵانسی کۆگاکەتەوە دەچێتەوە بۆ \u2066${phone}\u2069.`,
    refundFastpayBody: 'مانگەکانی ئەم ئۆردەرە لە پلانی پەیجەکە کەم دەکرێنەوە و لە فرۆشەکان دەردەچێت.',
  },
  sales: {
    range: 'ماوە',
    days: (n) => `${n} ڕۆژ`,
    today: 'ئەمڕۆ',
    last7: '7 ڕۆژی ڕابردوو',
    last30: '30 ڕۆژی ڕابردوو',
    thisMonth: 'ئەم مانگە',
    all: 'هەموو کات',
    waiting: 'چاوەڕێی پارەدان',
    byDay: 'فرۆش بە ڕۆژ',
    byDayHint: 'بەپێی کاتی هەولێر. تەنها ئۆردەرە پارەدراوەکان؛ پارەی گەڕێنراوە ناژمێردرێت.',
    byPackage: 'بەپێی پاکێج',
    byMethod: 'بەپێی شێوازی پارەدان',
    orders: (n) => `${n} ئۆردەر`,
    showTable: 'وەک خشتە',
    showChart: 'وەک چارت',
    day: 'ڕۆژ',
    empty: 'لەم ماوەیەدا هیچ فرۆشێک نییە.',
    total: 'کۆ',
  },
  notices: {
    compose: 'ئاگادارییەکی نوێ',
    audience: 'بۆ کێ',
    everyone: 'هەموو کڕیاران',
    oneCustomer: 'یەک کڕیار',
    customer: 'کڕیار',
    title: 'سەردێڕ',
    body: 'دەق',
    send: 'ناردن',
    sent: 'ئاگادارییەکە نێردرا.',
    history: 'نێردراوەکان',
    toAll: 'بۆ هەموو کڕیاران',
    toOne: (name) => `بۆ ${name}`,
    delete: 'سڕینەوە',
    deleteTitle: 'ئاگادارییەکە بسڕدرێتەوە؟',
    deleteBody: 'لای کڕیاران نامێنێت.',
    deleted: 'ئاگادارییەکە سڕایەوە.',
    empty: 'هێشتا هیچ ئاگادارییەک نەنێردراوە.',
    emptyBody: 'ئەو ئاگادارییانەی دەینێریت لێرە ڕیز دەکرێن.',
    pickCustomer: 'کڕیارێک هەڵبژێرە',
  },
  app: {
    openTitle: 'ئەپەکە کراوەیە',
    closedTitle: 'ئەپەکە داخراوە',
    openText: 'کڕیاران دەتوانن بچنە ژوورەوە و ئەپەکە بەکاربهێنن.',
    closedText: 'تەنها سوپەر ئادمینەکان دەتوانن بچنە ژوورەوە. کڕیاران ئەم پەیامە دەبینن:',
    close: 'داخستنی ئەپ',
    open: 'کردنەوەی ئەپ',
    message: 'پەیام بۆ کڕیاران',
    messageHint: 'بۆ نموونە: ئەپەکە نوێ دەکرێتەوە، کاتژمێر 22:00 دەگەڕێینەوە.',
    closeTitle: 'ئەپەکە دابخرێت؟',
    closeBody: 'کڕیاران یەکسەر ناتوانن ئەپەکە بەکاربهێنن و پەیامەکەت دەبینن. تۆ و سوپەر ئادمینەکانی تر بەردەوام دەبن.',
    openTitleConfirm: 'ئەپەکە بکرێتەوە؟',
    openBody: 'کڕیاران یەکسەر دەتوانن دووبارە بچنە ژوورەوە.',
    closedNow: 'ئەپەکە داخرا.',
    openedNow: 'ئەپەکە کرایەوە.',
    lastChange: (who, when) => `دوایین گۆڕانکاری: ${who}، ${when}`,
    saveMessage: 'پاشەکەوتکردنی پەیام',
    messageSaved: 'پەیامەکە پاشەکەوت کرا.',
    screensTitle: 'بەشەکانی ئەپ',
    screensIntro: 'کاتێک کار لەسەر بەشێک دەکرێت، بیوەستێنە: کڕیاران لە جیاتی ئەو بەشە پەیامێکی ئارام دەبینن و بەشەکانی تر وەک هەمیشە کار دەکەن.',
    screenOn: (name) => `${name} کار دەکات`,
    paused: 'وەستێنراوە',
    screenMessage: 'پەیام بۆ کڕیاران (ئارەزوومەندانە)',
    screenMessageHint: 'ئەگەر بەتاڵ بێت، دەقێکی ئامادەکراو پیشان دەدرێت.',
    screenUntil: 'کاتی گەڕانەوە',
    screenUntilHint: 'ئارەزوومەندانە؛ تا 30 ڕۆژ. بۆ کڕیار پیشان دەدرێت.',
    saveScreens: 'پاشەکەوتکردنی بەشەکان',
    screensSaved: 'بەشەکان نوێ کرانەوە.',
    pausedCount: (count) => `${count} بەش وەستێنراوە`,
    instagramTitle: 'ئینستاگرام بۆ کڕیاران',
    instagramText: 'کاتێک چالاکە، هەموو کڕیارێک دوگمەی بەستنەوەی ئینستاگرام دەبینێت. تا Meta مۆڵەتەکانی ئینستاگرام پەسەند نەکات، تەنها ئەوانەی ڕۆڵیان لە ئەپی Meta هەیە دەتوانن ببەستنەوە؛ بۆیە دوای پەسەندکردن چالاکی بکە.',
    instagramSwitch: 'پێشکەشکردنی ئینستاگرام بە هەموو کڕیاران',
    instagramOnNow: 'ئینستاگرام بۆ هەموو کڕیاران کرایەوە.',
    instagramOffNow: 'ئینستاگرام بۆ کڕیاران داخرا.',
    weeklyTitle: 'ئۆفەری هەفتانە',
    weeklyText: 'هەموو یەکشەممەیەک لە کاتژمێر 11، داشکاندنی 10% لە هەموو پاکێجەکان بۆ 48 کاتژمێر دەنێردرێت بۆ ئەو پەیجانەی پلانی چالاکیان نییە. هەر هەژمارێک هەر 4 هەفتە جارێک.',
    weeklySwitch: 'ناردنی ئۆفەری هەفتانە',
    weeklyOnNow: 'ئۆفەری هەفتانە چالاک کرا.',
    weeklyOffNow: 'ئۆفەری هەفتانە ڕاگیرا؛ ئەوانەی نێردراون تا کۆتایی کاتەکەیان دەمێننەوە.',
  },
  logs: {
    tabs: { error: 'هەڵەکان', security: 'ئاسایش', activity: 'جووڵەی کڕیاران', admin: 'کارەکانی ئادمین' },
    hints: {
      error: 'هەڵەکانی سێرڤەر، بە ژمارەی داواکاری بۆ دۆزینەوە. 90 ڕۆژ دەمێننەوە.',
      security: 'هەوڵی چوونەژوورەوەی هەڵە، داواکاری زۆر و ڕەتکراوەکان. 90 ڕۆژ دەمێننەوە.',
      activity: 'چوونەژوورەوە، ئۆردەر و گۆڕانکارییەکانی کڕیاران. 90 ڕۆژ دەمێننەوە.',
      admin: 'هەموو گۆڕانکارییەکی ئادمینەکان بە وردەکارییەوە. 400 ڕۆژ دەمێننەوە.',
    },
    time: 'کات',
    what: 'چی',
    who: 'کێ',
    where: 'ناونیشانی IP',
    empty: {
      error: 'هیچ هەڵەیەک نییە.',
      security: 'هیچ ڕووداوێکی ئاسایش نییە.',
      activity: 'هێشتا هیچ جووڵەیەک نییە.',
      admin: 'هێشتا هیچ کارێک نییە.',
    },
    emptyBody: 'تۆمارە نوێیەکان هەر کە ڕوویاندا لێرە دەردەکەون.',
    request: 'ژمارەی داواکاری',
    path: 'ڕێڕەو',
    code: 'کۆد',
  },
  me: {
    title: 'گۆڕینی وشەی نهێنی',
    intro: 'دوای گۆڕین، لە هەموو ئامێرەکانی تر دەچیتە دەرەوە.',
    current: 'وشەی نهێنی ئێستا',
    next: 'وشەی نهێنی نوێ',
    repeat: 'دووبارەکردنەوەی وشەی نوێ',
    hint: 'لانیکەم 12 پیت.',
    mismatch: 'دوو وشە نوێیەکە وەک یەک نین.',
    change: 'گۆڕینی وشەی نهێنی',
    changed: 'وشەی نهێنی گۆڕدرا. ئامێرەکانی تر دەرکران.',
  },
  backups: {
    intro: 'هەموو شتێک پارێزراو دەبێت: وێنەی تەواوی سێرڤەر و باکئەپی داتا. هەر یەکێکیان بە یەک کلیک دەگیرێت و بە یەک کلیک دەگەڕێتەوە.',
    imageTitle: 'وێنەی تەواوی سێرڤەر',
    imageText: (at, kept) => `هەموو شتێک پێکەوە: سیستەم، داتا و وێنەکان. هەموو شەوێک کاتژمێر ${at} خۆکارانە دەگیرێت؛ ${kept} نوێترینیان هەڵدەگیرێن.`,
    dataTitle: 'باکئەپی داتا',
    dataText: (at, kept) => `داتای هەموو کڕیاران و وێنەکانیان. هەموو ڕۆژێک کاتژمێر ${at}، پێش هەموو نوێکردنەوەیەک و پێش هەموو گەڕاندنەوەیەک؛ باکئەپی ڕۆژانە ${kept} ڕۆژ دەمێنێتەوە.`,
    takeImage: 'ئێستا وێنەی تەواو بگرە',
    takeBackup: 'ئێستا باکئەپی داتا بگرە',
    restore: 'گەڕاندنەوە',
    imageKinds: { auto: 'شەوانە', admin: 'لە پانێڵەوە', manual: 'لە Contabo' },
    backupKinds: { daily: 'ڕۆژانە', 'pre-deploy': 'پێش نوێکردنەوە', 'pre-restore': 'پێش گەڕاندنەوە', manual: 'لە پانێڵەوە' },
    noImages: 'هێشتا هیچ وێنەیەکی تەواو نییە.',
    noBackups: 'هێشتا هیچ باکئەپێک نییە.',
    imagesOff: 'گرتنی وێنەی تەواو لێرەوە ئامادە نییە: کلیلەکانی Contabo لەسەر سێرڤەر دانەنراون.',
    imagesProblem: 'ئێستا لیستی وێنەکان لە Contabo نەخوێندرایەوە؛ دوایین لیست پیشان دراوە.',
    expires: (date) => `Contabo لە ${date} دەیسڕێتەوە`,
    showAll: (count) => `هەموویان پیشان بدە (${count})`,
    free: (free, total) => `شوێنی بەتاڵی سێرڤەر: ${free} لە ${total}`,
    serverUp: (date) => `دەستپێکردنی سێرڤەر: ${date}`,
    updated: (when) => `دوایین نوێکردنەوە: ${when}`,
    unavailable: 'باکئەپ و گەڕاندنەوە لەم سێرڤەرەدا ئامادە نییە.',
    preparing: 'لیستەکان ئامادە دەکرێن؛ چەند چرکەیەکی تر نوێی بکەرەوە.',
    imageAsked: 'وێنەی تەواو دەگیرێت. Contabo چەند خولەکێک دەیخایەنێت.',
    backupAsked: 'باکئەپی داتا دەگیرێت…',
    restoreAsked: 'گەڕاندنەوە دەستی پێکرد…',
    takeImageTitle: 'وێنەیەکی تەواوی نوێ بگیرێت؟',
    takeImageBody: 'وێنەیەکی تەواوی سێرڤەر دەگیرێت؛ سێرڤەر لەو کاتەدا وەک خۆی کار دەکات.',
    takeImageReplaces: (name, date) => `جێگای وێنەکان پڕە، بۆیە کۆنترین وێنە دەسڕێتەوە: ${name}، ${date}.`,
    restoreImageTitle: 'هەموو سێرڤەرەکە بگەڕێتەوە؟',
    restoreImageBody: (date) =>
      `هەموو سێرڤەرەکە، واتە سیستەم و داتا و وێنەکان، دەگەڕێتەوە بۆ دۆخی ${date}. هەر شتێک دوای ئەو کاتە زیادکراوە یان گۆڕدراوە نامێنێت. سێرڤەر چەند خولەکێک دەوەستێت و پاشان خۆی دەست پێدەکاتەوە؛ دوای ئەوە دووبارە دەچیتە ژوورەوە.`,
    restoreDataTitle: 'داتاکان بگەڕێنرێنەوە؟',
    restoreDataBody: (date) =>
      `داتای هەموو کڕیاران و وێنەکانیان دەگەڕێنەوە بۆ دۆخی ${date}. پێشتر باکئەپێک لە داتای ئێستا دەگیرێت، بۆیە ئەم گەڕاندنەوەیەش دەگەڕێنرێتەوە. ئەپەکە نزیکەی خولەکێک دەوەستێت؛ لەوانەیە دووبارە بچیتە ژوورەوە.`,
    typeYes: 'بۆ دڵنیابوون، YES بنووسە',
    typeYesHint: 'بە پیتی گەورە، وەک خۆی: YES',
    restoreNow: 'بیگەڕێنەوە',
    running: {
      backup: 'باکئەپی داتا دەگیرێت…',
      image: 'وێنەی تەواو دەگیرێت…',
      'restore-backup': 'داتاکان دەگەڕێنرێنەوە…',
      'restore-image': 'سێرڤەر بۆ وێنەکە دەگەڕێتەوە…',
      refresh: 'لیستەکان نوێ دەکرێنەوە…',
    },
    waiting: 'چاوەڕێی دەستپێکردن…',
    done: {
      backup: 'باکئەپی داتا گیرا',
      image: 'وێنەی تەواو داواکرا؛ Contabo چەند خولەکێک دەیخایەنێت',
      'restore-backup': 'داتاکان گەڕێنرانەوە',
      'restore-image': 'سێرڤەر بۆ وێنەکە گەڕێنرایەوە',
    },
    failed: {
      backup: 'باکئەپی داتا نەگیرا',
      image: 'وێنەی تەواو نەگیرا',
      'restore-backup': 'داتاکان نەگەڕێنرانەوە',
      'restore-image': 'سێرڤەر نەگەڕێنرایەوە',
    },
    problems: {
      failed: 'کارەکە لەسەر سێرڤەر سەرکەوتوو نەبوو.',
      not_found: 'ئەو باکئەپ یان وێنەیە نەماوە.',
      images_off: 'کلیلەکانی Contabo لەسەر سێرڤەر نین.',
      slots_full: 'هەردوو جێگای وێنە بە وێنەی دەستی گیراون؛ یەکێکیان لە پانێڵی Contabo بسڕەوە.',
      not_ready: 'وێنەکە هێشتا تەواو نەبووە؛ چەند خولەکێکی تر هەوڵبدەوە.',
      contabo: 'Contabo وەڵامی نەدایەوە؛ دواتر هەوڵبدەوە.',
      timeout: 'کارەکە زۆری خایاند و ڕاگیرا.',
      interrupted: 'سێرڤەر لە ناوەڕاستی کارەکەدا دەستی پێکردەوە.',
      stale: 'داواکارییەکە کۆن بوو؛ دووبارە هەوڵبدەوە.',
      invalid: 'داواکارییەکە وەرنەگیرا؛ دووبارە هەوڵبدەوە.',
    },
    removedOld: (name) => `وێنەی کۆن سڕایەوە: ${name}`,
    reconnecting: 'پەیوەندی بە سێرڤەرەوە دەکرێتەوە…',
    returnTitle: 'سێرڤەر دەگەڕێتەوە بۆ وێنەکە',
    returnText: 'چەند خولەکێک دەخایەنێت. ئەم پەڕەیە خۆی نوێ دەبێتەوە کاتێک سێرڤەر گەڕایەوە؛ پاشان دووبارە بچۆ ژوورەوە.',
    returnAsked: 'Contabo داواکارییەکەی وەرگرت؛ چاوەڕێی وەستانی سێرڤەر…',
    returnDown: 'سێرڤەر وەستا و دەگەڕێتەوە…',
    returnUp: 'سێرڤەر گەڕایەوە. پەڕەکە نوێ دەبێتەوە…',
    returnSlow: 'زیاتر لە چاوەڕوانکراو دەخایەنێت. دەتوانیت لە پانێڵی Contabo دۆخی سێرڤەر ببینیت.',
    reload: 'نوێکردنەوەی پەڕە',
  },
  actions: {
    'auth.login': 'چوونەژوورەوە',
    'auth.logout': 'چوونەدەرەوە',
    'auth.login_failed': 'هەوڵی چوونەژوورەوەی هەڵە',
    'auth.locked': 'هەژمار بۆ ماوەیەک داخرا (هەوڵی هەڵەی زۆر)',
    'auth.password_changed': 'وشەی نهێنی گۆڕدرا',
    'auth.password_wrong': 'وشەی نهێنی ئێستا هەڵە بوو',
    'refused.too_many_requests': 'داواکاری زۆر — ڕاگیرا',
    'refused.cross_site': 'داواکاری لە ماڵپەڕێکی ترەوە — ڕەتکرایەوە',
    'refused.bad_origin': 'سەرچاوەی نەناسراو — ڕەتکرایەوە',
    'refused.forbidden': 'هەوڵی چوونە ناو بەشی ئادمین — ڕەتکرایەوە',
    'refused.suspended': 'هەژماری بلۆککراو هەوڵی چوونەژوورەوەی دا',
    'request.failed': 'هەڵەی سێرڤەر',
    'post.changed': 'ڕێکخستنی پۆستێک گۆڕدرا',
    'posts.no_plan_unsure': 'پشکنینی پەیجی بێ پلان: دڵنیا نەبوو، هیچ نەگۆڕدرا',
    'posts.no_plan_failed': 'پشکنینی پەیجی بێ پلان: گۆڕینەکە سەرکەوتوو نەبوو',
    'order.created': 'ئۆردەری نوێ',
    'order.paid': 'ئۆردەر پارەدرا',
    'order.cancelled': 'ئۆردەر هەڵوەشایەوە',
    'order.refunded': 'پارەی ئۆردەر گەڕێنرایەوە',
    'fastpay.started': 'کڕیار دەستی بە پارەدان بە FastPay کرد',
    'fastpay.notice': 'ئاگاداری پارەدان لە FastPayـەوە گەیشت',
    'fastpay.start_failed': 'FastPay پارەدانەکەی دەست پێنەکرد',
    'fastpay.check_failed': 'پشکنینی پارەدان لە FastPay سەرکەوتوو نەبوو',
    'fastpay.amount_mismatch': 'بڕی پارەدانی FastPay لەگەڵ ئۆردەرەکە یەک ناگرێتەوە',
    'fastpay.paid_not_waiting': 'لە FastPay پارە درا بۆ ئۆردەرێک کە چاوەڕێی پارە نەبوو',
    'fastpay.unknown_order': 'ئاگاداری FastPay بۆ ئۆردەرێکی نەناسراو',
    'user.created': 'هەژماری نوێ',
    'user.updated': 'هەژمار گۆڕدرا',
    'user.blocked': 'هەژمار بلۆک کرا',
    'user.unblocked': 'بلۆکی هەژمار لابرا',
    'user.role_changed': 'ڕۆڵی هەژمار گۆڕدرا',
    'user.password_set': 'وشەی نهێنی هەژمار دانرا',
    'user.signed_out': 'لە هەموو ئامێرەکان دەرکرا',
    'page.created': 'پەیجی نوێ',
    'page.updated': 'پەیج گۆڕدرا',
    'page.blocked': 'پەیج بلۆک کرا',
    'page.unblocked': 'بلۆکی پەیج لابرا',
    'page.owner_changed': 'خاوەنی پەیج گۆڕدرا',
    'page.plan_activated': 'پلان چالاک کرا',
    'page.plan_removed': 'پلان لابرا',
    'page.plan_transferred': 'پلان گوازرایەوە',
    'page.offer_sent': 'ئۆفەری تایبەت نێردرا',
    'page.offer_withdrawn': 'ئۆفەری تایبەت کشێنرایەوە',
    'package.updated': 'نرخ یان ئۆفەری پاکێج گۆڕدرا',
    'notice.sent': 'ئاگاداری نێردرا',
    'notice.deleted': 'ئاگاداری سڕایەوە',
    'app.opened': 'ئەپ کرایەوە',
    'app.closed': 'ئەپ داخرا',
    'app.message_changed': 'پەیامی ئەپ گۆڕدرا',
    'backup.requested': 'داوای باکئەپی داتا کرا',
    'backup.restore_requested': 'داوای گەڕاندنەوەی داتا کرا',
    'image.requested': 'داوای وێنەی تەواوی سێرڤەر کرا',
    'image.restore_requested': 'داوای گەڕاندنەوەی هەموو سێرڤەر کرا',
    'admin.created': 'سوپەر ئادمین دروستکرا (لە دیپلۆیەوە)',
    'admin.restored': 'ڕۆڵی سوپەر ئادمین گەڕێنرایەوە',
    'admin.password_reset': 'وشەی نهێنی سوپەر ئادمین نوێکرایەوە',
  },
  errors: {
    offline: 'پەیوەندی بە سێرڤەرەوە نەکرا. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵبدەوە.',
    signed_out: 'ماوەی چوونەژوورەوەکەت تەواو بوو. دووبارە بچۆ ژوورەوە.',
    forbidden: 'ئەم هەژمارە مۆڵەتی ئەم کارەی نییە.',
    not_found: 'نەدۆزرایەوە؛ لەوانەیە گۆڕدرابێت. لیستەکە نوێ بکەرەوە.',
    too_many_requests: 'داواکاری زۆر. کەمێک چاوەڕێ بکە.',
    email_taken: 'ئەم ئیمەیڵە پێشتر بەکارهاتووە.',
    email_required: 'ئیمەیڵ پێویستە.',
    password_required: 'وشەی نهێنی پێویستە.',
    password_too_short: 'وشەی نهێنی دەبێت لانیکەم 12 پیت بێت.',
    password_too_long: 'وشەی نهێنی زۆر درێژە.',
    password_too_simple: 'وشەی نهێنی زۆر سادەیە؛ پیتی جیاوازتر بەکاربهێنە.',
    password_is_email: 'وشەی نهێنی نابێت ئیمەیڵەکە بێت.',
    password_unchanged: 'وشەی نوێ دەبێت جیاواز بێت لە ئێستا.',
    wrong_password: 'وشەی نهێنی ئێستا هەڵەیە.',
    not_yourself: 'ناتوانیت ڕۆڵ یان دۆخی هەژماری خۆت بگۆڕیت؛ سوپەر ئادمینێکی تر دەتوانێت.',
    last_super_admin: 'دوایین سوپەر ئادمین ناتوانرێت بکرێت بە کڕیار یان بلۆک بکرێت.',
    admin_needs_password: 'بۆ سوپەر ئادمین، هەژمارەکە پێویستی بە ئیمەیڵ و وشەی نهێنی هەیە.',
    not_for_admins: 'وشەی نهێنی سوپەر ئادمینێکی تر لێرەوە ناگۆڕدرێت.',
    no_active_plan: 'ئەم پەیجە پلانی چالاکی نییە.',
    free_not_transferable: 'مانگی بەخۆڕایی ناگوازرێتەوە.',
    target_has_plan: 'پەیجەکەی تر پلانێکی چالاکی هەیە.',
    same_page: 'هەمان پەیجە؛ پەیجێکی تر هەڵبژێرە.',
    free_not_for_sale: 'مانگی بەخۆڕایی نافرۆشرێت؛ لە پەیجەکەوە چالاکی بکە.',
    bad_transition: 'ئەم ئۆردەرە ئەم گۆڕانکارییە وەرناگرێت.',
    order_changed: 'ئۆردەرەکە لە هەمان کاتدا گۆڕدرا. لیستەکە نوێ بکەرەوە.',
    refund_key_missing: 'بۆ گەڕاندنەوەی پارە بۆ FastPay، نهێنیی FASTPAY_REFUND_SECRET_KEY لە GitHub زیاد بکە (پانێڵی FastPay ← Store Details)، پاشان دیپلۆی بکە.',
    refund_failed: 'FastPay پارەکەی نەگەڕاندەوە. ئۆردەرەکە وەک خۆی ماوە.',
    not_paid_online: 'ئەم ئۆردەرە بە FastPay ـی ئۆنلاین نەدراوە؛ تەنها وەک گەڕێنراوە دیاری بکە.',
    payer_unknown: 'FastPay نەیوت کام هەژمار پارەی داوە؛ لە پانێڵی FastPay پارەکە بگەڕێنەرەوە، پاشان تەنها وەک گەڕێنراوە دیاری بکە.',
    payments_off: 'FastPay لەسەر سێرڤەر کوژاوەتەوە.',
    months_or_end_date: 'یان ژمارەی مانگ یان بەرواری کۆتایی، نەک هەردووکیان.',
    app_closed: 'ئەپەکە داخراوە.',
    backups_busy: 'کارێکی تری باکئەپ یان گەڕاندنەوە هێشتا تەواو نەبووە؛ کەمێک چاوەڕێ بکە.',
    images_off: 'گرتنی وێنەی تەواو لێرەوە ئامادە نییە: کلیلەکانی Contabo لەسەر سێرڤەر دانەنراون.',
    confirm_required: 'بۆ گەڕاندنەوە YES بنووسە.',
    backups_unavailable: 'باکئەپ و گەڕاندنەوە لەم سێرڤەرەدا ئامادە نییە.',
    offer_too_high: 'نرخی ئۆفەر دەبێت کەمتر بێت لە نرخی پاکێجەکە.',
    package_off: 'ئەم پاکێجە بۆ کڕین بەردەست نییە؛ لە پاکێج و نرخەکان چالاکی بکە.',
    page_blocked: 'ئەم پەیجە بلۆک کراوە.',
    error: 'کارەکە سەرنەکەوت. دووبارە هەوڵبدەوە.',
  },
  fieldInvalid: (field) => `${field} دروست نییە.`,
  fields: {
    name: 'ناو',
    email: 'ئیمەیڵ',
    phone: 'ژمارەی مۆبایل',
    password: 'وشەی نهێنی',
    role: 'ڕۆڵ',
    url: 'بەستەر',
    ownerId: 'خاوەن',
    platform: 'پلاتفۆرم',
    packageId: 'پاکێج',
    months: 'ژمارەی مانگ',
    endsAt: 'بەرواری کۆتایی',
    amount: 'بڕی پارە',
    quantity: 'ژمارە',
    method: 'شێوازی پارەدان',
    note: 'تێبینی',
    title: 'سەردێڕ',
    body: 'دەق',
    userId: 'کڕیار',
    pageId: 'پەیج',
    toPageId: 'پەیج',
    message: 'پەیام',
    price: 'نرخ',
  },
}

const arRules = new Intl.PluralRules('ar')
const arCount = (n: number, forms: { one: string; two: string; few: string; many: string; other: string }) => {
  const category = arRules.select(n)
  const form = category === 'one' ? forms.one : category === 'two' ? forms.two : category === 'few' ? forms.few : category === 'many' ? forms.many : forms.other
  return form.replace('{n}', String(n))
}
const arDays = (n: number) => arCount(n, { one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' })
const arMonths = (n: number) => arCount(n, { one: 'شهر واحد', two: 'شهران', few: '{n} أشهر', many: '{n} شهرًا', other: '{n} شهر' })
const arTries = (n: number) => arCount(n, { one: 'محاولة واحدة', two: 'محاولتان', few: '{n} محاولات', many: '{n} محاولة', other: '{n} محاولة' })
const arOrders = (n: number) => arCount(n, { one: 'طلب واحد', two: 'طلبان', few: '{n} طلبات', many: '{n} طلبًا', other: '{n} طلب' })

const ar: AdminText = {
  console: 'لوحة الإدارة',
  sections: {
    overview: 'نظرة عامة',
    accounts: 'الحسابات',
    pages: 'الصفحات',
    orders: 'الطلبات',
    sales: 'المبيعات',
    packages: 'الباقات والأسعار',
    notices: 'الإشعارات',
    app: 'حالة التطبيق',
    backups: 'النسخ الاحتياطي والاستعادة',
    logs: 'السجلات',
    me: 'حسابي',
  },
  groups: { customers: 'العملاء', money: 'المال والمبيعات', messages: 'التواصل', system: 'النظام' },
  common: {
    menu: 'أقسام اللوحة',
    loading: 'جارٍ التحميل…',
    failed: 'تعذّر التحميل. حاول مرة أخرى.',
    retry: 'حاول مرة أخرى',
    loadMore: 'عرض المزيد',
    refresh: 'تحديث',
    save: 'حفظ',
    saving: 'جارٍ الحفظ…',
    saved: 'تم الحفظ.',
    cancel: 'إلغاء',
    close: 'إغلاق',
    create: 'إنشاء',
    search: 'بحث',
    all: 'الكل',
    optional: 'اختياري',
    noResults: 'لا توجد نتائج.',
    noResultsBody: 'جرّب بحثًا أو تصفية أخرى.',
    failedBody: 'إذا تكرّر ذلك، فتحقّق من اتصالك بالإنترنت.',
    by: (name) => `بواسطة ${name}`,
    system: 'النظام',
    unknown: 'غير معروف',
    never: 'أبدًا',
    signOut: 'تسجيل الخروج',
    signedInAs: (email) => `مسجّل الدخول باسم ${email}`,
    details: 'التفاصيل',
    change: 'تغيير',
    yes: 'نعم',
    no: 'لا',
  },
  time: {
    justNow: 'الآن',
    minutesAgo: (n) => `قبل ${arCount(n, { one: 'دقيقة', two: 'دقيقتين', few: '{n} دقائق', many: '{n} دقيقة', other: '{n} دقيقة' })}`,
    hoursAgo: (n) => `قبل ${arCount(n, { one: 'ساعة', two: 'ساعتين', few: '{n} ساعات', many: '{n} ساعة', other: '{n} ساعة' })}`,
    daysAgo: (n) => `قبل ${arCount(n, { one: 'يوم', two: 'يومين', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' })}`,
    minutes: (n) => arCount(n, { one: 'دقيقة واحدة', two: 'دقيقتان', few: '{n} دقائق', many: '{n} دقيقة', other: '{n} دقيقة' }),
    hours: (n) => arCount(n, { one: 'ساعة واحدة', two: 'ساعتان', few: '{n} ساعات', many: '{n} ساعة', other: '{n} ساعة' }),
    days: arDays,
    months: arMonths,
  },
  status: {
    active: 'نشط',
    blocked: 'محظور',
    planActive: 'باقة نشطة',
    expired: 'منتهية',
    noPlan: 'بلا باقة',
    open: 'مفتوح',
    closed: 'مغلق',
    order: { pending: 'بانتظار الدفع', paid: 'مدفوع', cancelled: 'ملغى', refunded: 'مسترد' },
  },
  roles: { user: 'عميل', super_admin: 'مدير عام' },
  platforms: { facebook: 'فيسبوك', instagram: 'إنستغرام' },
  methods: { fib: 'FIB', fastpay: 'FastPay', zaincash: 'زين كاش', cash: 'نقدًا', transfer: 'تحويل بنكي', card: 'بطاقة مصرفية', gift: 'هدية' },
  sources: { order: 'طلب', admin: 'من الإدارة', free: 'الشهر المجاني', transfer: 'منقولة' },
  overview: {
    hero: 'مبيعات هذا الشهر',
    heroSub: (count) => `${arOrders(count)} مدفوعة`,
    today: 'مبيعات اليوم',
    waiting: 'طلبات بانتظار الدفع',
    waitingSub: (amount) => `المجموع ${amount}`,
    activePlans: 'صفحات بباقة نشطة',
    activePlansSub: (expired) => `${expired} منتهية`,
    customers: 'العملاء',
    customersSub: (blocked) => `${blocked} محظور`,
    errors: 'أخطاء الخادم',
    security: 'أحداث الأمان',
    last24h: 'آخر 24 ساعة',
    appOpen: 'التطبيق مفتوح',
    appClosed: 'التطبيق مغلق',
    appOpenText: 'يمكن للعملاء استخدام التطبيق.',
    appClosedText: 'لا يمكن للعملاء الدخول؛ يرون رسالتك.',
    manage: 'إدارة',
    server: 'الخادم',
    database: 'قاعدة البيانات',
    dbUp: 'تعمل',
    dbDown: 'متوقفة',
    release: 'الإصدار',
    uptime: 'مدة التشغيل',
    memory: 'الذاكرة',
    week: 'مبيعات آخر 7 أيام',
    seeSales: 'كل المبيعات',
  },
  facebook: {
    title: 'فيسبوك',
    on: 'يعمل',
    off: 'متوقف',
    webhookMissing: 'لم يُضبط الـ Webhook',
    offText: 'سرّ تطبيق فيسبوك (FB_APP_SECRET) غير مضبوط في GitHub؛ تسجيل الدخول والردود متوقفة.',
    onText: 'تسجيل الدخول بفيسبوك والردود التلقائية جاهزة.',
    pages: (connected, total) => `${connected} من ${total} صفحة مربوطة`,
    problems: (count) => `${count} صفحة تحتاج إلى تسجيل دخول جديد`,
    config: 'إعداد Login for Business',
    noConfig: 'غير مضبوط',
    resubscribe: 'إعادة ربط الـ Webhook',
    resubscribed: 'رُبط الـ Webhook',
    resubscribeFailed: 'لم يُربط الـ Webhook',
    addresses: 'العناوين للوحة Meta',
    redirect: 'Valid OAuth Redirect URI',
    deauthorize: 'Deauthorize callback URL',
    deletion: 'Data Deletion Request URL',
    webhook: 'Webhook: Callback URL',
    verifyToken: 'Webhook: Verify token',
    instagram: 'إنستغرام',
    instagramAccounts: (connected, total) => `${connected} من ${total} حساب إنستغرام مربوطة`,
    instagramProblems: (count) => `${count} حساب يحتاج إلى ربط جديد`,
    instagramConfig: 'إعداد Unified Login',
    instagramOff: 'لم يُضبط إعداد Unified Login (FB_IG_CONFIG_ID)؛ لا يمكن ربط إنستغرام.',
    instagramWebhookMissing: 'Webhook إنستغرام غير مضبوط',
    messagesMissing: 'لا ترسل الصفحات ضغطات أزرار الرسائل (messages)؛ لن تُرسل الصور.',
  },
  accounts: {
    add: 'حساب جديد',
    searchLabel: 'ابحث بالاسم أو البريد أو الهاتف',
    filters: { all: 'الكل', customers: 'العملاء', admins: 'المديرون', blocked: 'المحظورون' },
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    phone: 'رقم الهاتف',
    role: 'الدور',
    status: 'الحالة',
    lastLogin: 'آخر دخول',
    joined: 'تاريخ الإنشاء',
    password: 'كلمة المرور',
    passwordHint: '12 حرفًا على الأقل. بدون كلمة مرور يدخل العميل عبر فيسبوك.',
    adminNeeds: 'المدير العام يحتاج بريدًا إلكترونيًا وكلمة مرور قوية.',
    created: 'تم إنشاء الحساب.',
    block: 'حظر',
    unblock: 'رفع الحظر',
    blockTitle: (name) => `حظر ${name}؟`,
    blockBody: 'سيُسجَّل خروجه فورًا من كل الأجهزة ولن يتمكن من الدخول حتى ترفع الحظر.',
    unblockTitle: (name) => `رفع الحظر عن ${name}؟`,
    unblockBody: 'سيتمكن من الدخول واستخدام التطبيق مجددًا.',
    blocked: 'تم حظر الحساب.',
    unblocked: 'تم رفع الحظر.',
    makeAdmin: 'جعله مديرًا عامًا',
    makeCustomer: 'جعله عميلًا',
    roleTitle: (name) => `تغيير دور ${name}؟`,
    toAdminBody: 'سيحصل على صلاحيات اللوحة كاملة: الأسعار والحسابات والباقات وإغلاق التطبيق.',
    toCustomerBody: 'ستُسحب صلاحيات اللوحة وسيُسجَّل خروجه من كل الأجهزة.',
    roleChanged: 'تم تغيير الدور.',
    setPassword: 'تعيين كلمة مرور',
    setPasswordHint: '12 حرفًا على الأقل. تنتهي كل جلسات الدخول الحالية.',
    passwordSet: 'تم تعيين كلمة المرور.',
    signOutAll: 'تسجيل الخروج من كل الأجهزة',
    signOutAllBody: 'سيُسجَّل خروجه من كل جهاز وعليه الدخول مجددًا.',
    signedOut: (n) => `تم تسجيل الخروج من ${n} جهاز.`,
    yourself: 'هذا حسابك.',
    pages: 'صفحاته',
    orders: 'طلباته',
    noPages: 'لا صفحات.',
    noOrders: 'لا طلبات.',
    signsIn: 'يدخل عبر',
    withPassword: 'البريد وكلمة المرور',
    withFacebook: 'فيسبوك',
    noSignIn: 'لا يمكنه الدخول بعد',
  },
  pages: {
    add: 'صفحة جديدة',
    searchLabel: 'ابحث باسم الصفحة أو الرابط',
    filters: { all: 'الكل', active: 'باقة نشطة', expired: 'منتهية', none: 'بلا باقة', blocked: 'محظورة' },
    page: 'الصفحة',
    owner: 'المالك',
    plan: 'الباقة',
    status: 'الحالة',
    platform: 'المنصة',
    name: 'اسم الصفحة',
    url: 'رابط الصفحة',
    urlHint: 'مثال: https://www.facebook.com/…',
    created: 'تمت إضافة الصفحة.',
    daysLeft: (n) => `متبقٍ ${arDays(n)}`,
    until: (date) => `حتى ${date}`,
    endedOn: (date) => `انتهت في ${date}`,
    posts: (n) => arCount(n, { one: 'منشور واحد', two: 'منشوران', few: '{n} منشورات', many: '{n} منشورًا', other: '{n} منشور' }),
    open: 'فتح الصفحة',
    activate: 'تفعيل باقة',
    activateHint: 'إن كانت الباقة نفسها نشطة تُضاف الأشهر إلى نهايتها؛ وإلا تبدأ باقة جديدة من الآن.',
    package: 'الباقة',
    months: 'عدد الأشهر',
    endsAt: 'أو تاريخ الانتهاء',
    endsAtHint: 'إن اخترت تاريخًا فلن يُستخدم عدد الأشهر.',
    activated: 'تم تفعيل الباقة.',
    removePlan: 'إزالة الباقة',
    removeTitle: 'إزالة الباقة؟',
    removeBody: 'ستبقى الصفحة بلا باقة فورًا وتتوقف الردود.',
    removed: 'تمت إزالة الباقة.',
    transfer: 'نقل الباقة',
    transferTo: 'إلى هذه الصفحة',
    transferHint: 'تنتقل الباقة بتاريخ الانتهاء نفسه. الشهر المجاني لا يُنقل، ويجب ألا تكون للصفحة الأخرى باقة نشطة.',
    transferred: 'تم نقل الباقة.',
    block: 'حظر الصفحة',
    unblock: 'رفع الحظر عن الصفحة',
    blockTitle: (name) => `حظر ${name}؟`,
    blockBody: 'لن تتمكن الصفحة من طلب باقة جديدة حتى ترفع الحظر.',
    changeOwner: 'تغيير المالك',
    ownerChanged: 'تم تغيير مالك الصفحة.',
    saved: 'تم حفظ الصفحة.',
    orders: 'طلبات هذه الصفحة',
    source: 'المصدر',
    pickPage: 'اختر صفحة',
    offer: 'إرسال عرض خاص',
    offerHint: 'سعر خاص لباقة، لهذه الصفحة وحدها ولمرة واحدة. يُبلَّغ صاحبها ويراه في الخطط.',
    offerPrice: 'سعر العرض (د.ع)',
    offerEnds: 'نهاية العرض',
    offerNote: 'رسالة إلى العميل',
    offerNoteHint: 'تظهر مع العرض.',
    offerRunning: (date) => `خطة هذه الصفحة فعّالة حتى ${date}؛ إن أخذ العرض تُضاف الأشهر إلى نهايتها.`,
    offerReplaces: 'لهذه الصفحة عرض قائم؛ يحلّ العرض الجديد محله.',
    offerSend: 'إرسال العرض',
    offerSent: 'أُرسل العرض',
    offerNow: 'عرض خاص',
    offerLine: (pkg, price, date) => `${pkg} بسعر ${price}، حتى ${date}`,
    weeklyLine: (percent, until) => `العرض الأسبوعي: خصم ${percent}% على كل الباقات، حتى ${until}`,
    withdraw: 'سحب العرض',
    withdrawTitle: 'هل تسحب العرض؟',
    withdrawBody: 'لن يراه صاحب الصفحة بعد الآن، ويُزال إشعاره أيضًا.',
    withdrawn: 'سُحب العرض',
  },
  orders: {
    add: 'طلب جديد',
    filters: { pending: 'بانتظار الدفع', paid: 'مدفوعة', cancelled: 'ملغاة', refunded: 'مستردة', all: 'الكل' },
    page: 'الصفحة',
    customer: 'العميل',
    package: 'الباقة',
    amount: 'المبلغ',
    method: 'طريقة الدفع',
    status: 'الحالة',
    date: 'التاريخ',
    note: 'ملاحظة',
    quantity: 'عدد المدد',
    amountHint: (price) => `اتركه فارغًا للسعر الحالي (${price}). اكتب أقل للخصم.`,
    paidNow: 'تم استلام المبلغ',
    paidNowHint: 'تُفعَّل الباقة فورًا.',
    created: 'تم تسجيل الطلب.',
    markPaid: 'مدفوع — تفعيل',
    paidTitle: 'تأكيد الدفع؟',
    paidBody: (pkg, page) => `ستُفعَّل باقة ${pkg} لـ ${page} (وإن كانت نشطة تُضاف الأشهر إليها).`,
    paid: 'تم تسجيل الدفع وتفعيل الباقة.',
    cancel: 'إلغاء الطلب',
    cancelTitle: 'إلغاء الطلب؟',
    cancelBody: 'يُغلق الطلب ولن تُفعَّل أي باقة.',
    cancelled: 'تم إلغاء الطلب.',
    refund: 'استرداد المبلغ',
    refundTitle: 'استرداد المبلغ؟',
    refundBody: 'تُخصم أشهر هذا الطلب من باقة الصفحة؛ وإن لم يبقَ شيء تُزال الباقة. ويخرج من المبيعات.',
    refunded: 'تم استرداد المبلغ.',
    months: arMonths,
    discount: (amount) => `خصم ${amount}`,
    paidAt: (date) => `دُفع ${date}`,
    byAdmin: 'من الإدارة',
    byCustomer: 'من العميل',
    recordedBy: 'سُجّل بواسطة',
    fastpay: 'FastPay',
    fastpayPaid: (id) => `مدفوع · رقم الطلب في FastPay: ${id}`,
    fastpayTried: (n) => `${arTries(n)}، لم يُدفع بعد`,
    fastpayPayer: (phone) => `حساب FastPay الدافع: \u2066${phone}\u2069`,
    fastpayRefunded: (id) => `أُعيد المبلغ إلى FastPay · ${id}`,
    toFastpay: 'إعادة المبلغ إلى حساب FastPay للعميل',
    toFastpayHint: (phone) => `يُعاد المبلغ من رصيد متجرك إلى \u2066${phone}\u2069.`,
    refundFastpayBody: 'تُخصم أشهر هذا الطلب من باقة الصفحة، ويخرج من المبيعات.',
  },
  sales: {
    range: 'المدة',
    days: arDays,
    today: 'اليوم',
    last7: 'آخر 7 أيام',
    last30: 'آخر 30 يومًا',
    thisMonth: 'هذا الشهر',
    all: 'كل الأوقات',
    waiting: 'بانتظار الدفع',
    byDay: 'المبيعات يوميًا',
    byDayHint: 'بتوقيت أربيل. الطلبات المدفوعة فقط؛ لا تُحسب المبالغ المستردة.',
    byPackage: 'حسب الباقة',
    byMethod: 'حسب طريقة الدفع',
    orders: arOrders,
    showTable: 'كجدول',
    showChart: 'كرسم بياني',
    day: 'اليوم',
    empty: 'لا مبيعات في هذه المدة.',
    total: 'المجموع',
  },
  notices: {
    compose: 'إشعار جديد',
    audience: 'إلى من',
    everyone: 'كل العملاء',
    oneCustomer: 'عميل واحد',
    customer: 'العميل',
    title: 'العنوان',
    body: 'النص',
    send: 'إرسال',
    sent: 'تم إرسال الإشعار.',
    history: 'المرسلة',
    toAll: 'إلى كل العملاء',
    toOne: (name) => `إلى ${name}`,
    delete: 'حذف',
    deleteTitle: 'حذف الإشعار؟',
    deleteBody: 'لن يبقى لدى العملاء.',
    deleted: 'تم حذف الإشعار.',
    empty: 'لم يُرسل أي إشعار بعد.',
    emptyBody: 'ستُدرج هنا الإشعارات التي ترسلها.',
    pickCustomer: 'اختر عميلًا',
  },
  app: {
    openTitle: 'التطبيق مفتوح',
    closedTitle: 'التطبيق مغلق',
    openText: 'يمكن للعملاء الدخول واستخدام التطبيق.',
    closedText: 'يدخل المديرون العامون فقط. يرى العملاء هذه الرسالة:',
    close: 'إغلاق التطبيق',
    open: 'فتح التطبيق',
    message: 'رسالة للعملاء',
    messageHint: 'مثال: نُحدّث التطبيق، نعود الساعة 22:00.',
    closeTitle: 'إغلاق التطبيق؟',
    closeBody: 'لن يتمكن العملاء من استخدام التطبيق فورًا وسيرون رسالتك. أنت والمديرون الآخرون تتابعون.',
    openTitleConfirm: 'فتح التطبيق؟',
    openBody: 'يمكن للعملاء الدخول مجددًا فورًا.',
    closedNow: 'تم إغلاق التطبيق.',
    openedNow: 'تم فتح التطبيق.',
    lastChange: (who, when) => `آخر تغيير: ${who}، ${when}`,
    saveMessage: 'حفظ الرسالة',
    messageSaved: 'تم حفظ الرسالة.',
    screensTitle: 'أقسام التطبيق',
    screensIntro: 'أوقِف أي قسم أثناء العمل عليه: يرى العملاء بدلًا منه رسالة هادئة، وتعمل بقية الأقسام كالمعتاد.',
    screenOn: (name) => `${name} يعمل`,
    paused: 'متوقف',
    screenMessage: 'رسالة للعملاء (اختيارية)',
    screenMessageHint: 'إذا تُركت فارغة تظهر رسالة جاهزة.',
    screenUntil: 'وقت العودة',
    screenUntilHint: 'اختياري؛ حتى 30 يومًا. يظهر للعملاء.',
    saveScreens: 'حفظ الأقسام',
    screensSaved: 'تم تحديث الأقسام.',
    pausedCount: (count) => (count === 1 ? 'قسم واحد متوقف' : `أقسام متوقفة: ${count}`),
    instagramTitle: 'إنستغرام للعملاء',
    instagramText: 'عند تفعيله يرى كل عميل زر ربط إنستغرام. حتى توافق Meta على أذونات إنستغرام لا يستطيع الربط إلا من لهم دور في تطبيق Meta؛ لذا فعّله بعد الموافقة.',
    instagramSwitch: 'عرض إنستغرام على كل العملاء',
    instagramOnNow: 'أصبح إنستغرام متاحًا لكل العملاء.',
    instagramOffNow: 'أُغلق إنستغرام أمام العملاء.',
    weeklyTitle: 'العرض الأسبوعي',
    weeklyText: 'كل يوم أحد عند الساعة 11 يُرسل خصم 10% على كل الباقات لمدة 48 ساعة إلى الصفحات التي لا خطة فعالة لها. مرة كل 4 أسابيع لكل حساب.',
    weeklySwitch: 'إرسال العرض الأسبوعي',
    weeklyOnNow: 'فُعّل العرض الأسبوعي.',
    weeklyOffNow: 'أُوقف العرض الأسبوعي؛ ما أُرسل يبقى حتى نهاية وقته.',
  },
  logs: {
    tabs: { error: 'الأخطاء', security: 'الأمان', activity: 'نشاط العملاء', admin: 'أعمال الإدارة' },
    hints: {
      error: 'أخطاء الخادم مع رقم الطلب لتتبعها. تُحفظ 90 يومًا.',
      security: 'محاولات الدخول الخاطئة والطلبات الكثيرة والمرفوضة. تُحفظ 90 يومًا.',
      activity: 'دخول العملاء وطلباتهم وتغييراتهم. تُحفظ 90 يومًا.',
      admin: 'كل تغيير قام به المديرون بالتفاصيل. يُحفظ 400 يوم.',
    },
    time: 'الوقت',
    what: 'ماذا',
    who: 'من',
    where: 'عنوان IP',
    empty: { error: 'لا أخطاء.', security: 'لا أحداث أمان.', activity: 'لا نشاط بعد.', admin: 'لا أعمال بعد.' },
    emptyBody: 'تظهر السجلات الجديدة هنا فور حدوثها.',
    request: 'رقم الطلب',
    path: 'المسار',
    code: 'الرمز',
  },
  me: {
    title: 'تغيير كلمة المرور',
    intro: 'بعد التغيير يُسجَّل خروجك من كل الأجهزة الأخرى.',
    current: 'كلمة المرور الحالية',
    next: 'كلمة المرور الجديدة',
    repeat: 'أعد كتابة الجديدة',
    hint: '12 حرفًا على الأقل.',
    mismatch: 'كلمتا المرور الجديدتان غير متطابقتين.',
    change: 'تغيير كلمة المرور',
    changed: 'تم تغيير كلمة المرور وتسجيل خروج الأجهزة الأخرى.',
  },
  backups: {
    intro: 'كل شيء محفوظ: صور كاملة للخادم ونسخ احتياطية للبيانات. تُؤخذ كلٌّ منها بنقرة واحدة وتُستعاد بنقرة واحدة.',
    imageTitle: 'صورة كاملة للخادم',
    imageText: (at, kept) => `كل شيء معًا: النظام والبيانات والصور. تُؤخذ تلقائيًا كل ليلة في الساعة ${at}، ويُحتفظ بأحدث ${kept}.`,
    dataTitle: 'نسخ احتياطية للبيانات',
    dataText: (at, kept) => `بيانات جميع العملاء وصورهم. كل يوم في الساعة ${at}، وقبل كل تحديث وقبل كل استعادة؛ وتبقى النسخ اليومية ${kept} يومًا.`,
    takeImage: 'خذ صورة كاملة الآن',
    takeBackup: 'خذ نسخة احتياطية الآن',
    restore: 'استعادة',
    imageKinds: { auto: 'ليلية', admin: 'من اللوحة', manual: 'من Contabo' },
    backupKinds: { daily: 'يومية', 'pre-deploy': 'قبل التحديث', 'pre-restore': 'قبل الاستعادة', manual: 'من اللوحة' },
    noImages: 'لا توجد صورة كاملة بعد.',
    noBackups: 'لا توجد نسخة احتياطية بعد.',
    imagesOff: 'أخذ الصور الكاملة من هنا غير متاح: مفاتيح Contabo غير موضوعة على الخادم.',
    imagesProblem: 'تعذّرت قراءة قائمة الصور من Contabo الآن؛ تظهر آخر قائمة.',
    expires: (date) => `يحذفها Contabo في ${date}`,
    showAll: (count) => `عرض الكل (${count})`,
    free: (free, total) => `المساحة الفارغة على الخادم: ${free} من ${total}`,
    serverUp: (date) => `بدأ الخادم العمل: ${date}`,
    updated: (when) => `آخر تحديث: ${when}`,
    unavailable: 'النسخ الاحتياطي والاستعادة غير متاحين على هذا الخادم.',
    preparing: 'تُجهَّز القوائم؛ حدِّث بعد بضع ثوانٍ.',
    imageAsked: 'تُؤخذ صورة كاملة. يستغرق Contabo بضع دقائق.',
    backupAsked: 'تُؤخذ نسخة احتياطية…',
    restoreAsked: 'بدأت الاستعادة…',
    takeImageTitle: 'أتُؤخذ صورة كاملة جديدة؟',
    takeImageBody: 'تُؤخذ صورة كاملة للخادم، ويواصل الخادم عمله خلال ذلك.',
    takeImageReplaces: (name, date) => `أماكن الصور ممتلئة، لذا تُحذف أقدم صورة: ${name}، ${date}.`,
    restoreImageTitle: 'أيعود الخادم كله؟',
    restoreImageBody: (date) =>
      `يعود الخادم كله، أي النظام والبيانات والصور، إلى حالته في ${date}. لا يبقى شيء أُضيف أو تغيّر بعد ذلك الوقت. يتوقف الخادم بضع دقائق ثم يعمل من تلقاء نفسه؛ وبعدها تسجّل الدخول من جديد.`,
    restoreDataTitle: 'أتُستعاد البيانات؟',
    restoreDataBody: (date) =>
      `تعود بيانات جميع العملاء وصورهم إلى حالتها في ${date}. تُؤخذ قبل ذلك نسخة من البيانات الحالية، فيمكن التراجع عن هذه الاستعادة أيضًا. يتوقف التطبيق نحو دقيقة؛ وقد تحتاج إلى تسجيل الدخول من جديد.`,
    typeYes: 'للتأكيد، اكتب YES',
    typeYesHint: 'بأحرف كبيرة كما هي: YES',
    restoreNow: 'استعِد',
    running: {
      backup: 'تُؤخذ نسخة احتياطية…',
      image: 'تُؤخذ صورة كاملة…',
      'restore-backup': 'تُستعاد البيانات…',
      'restore-image': 'يعود الخادم إلى الصورة…',
      refresh: 'تُحدَّث القوائم…',
    },
    waiting: 'بانتظار البدء…',
    done: {
      backup: 'أُخذت النسخة الاحتياطية',
      image: 'طُلبت الصورة الكاملة؛ يستغرق Contabo بضع دقائق',
      'restore-backup': 'استُعيدت البيانات',
      'restore-image': 'أُعيد الخادم إلى الصورة',
    },
    failed: {
      backup: 'لم تُؤخذ النسخة الاحتياطية',
      image: 'لم تُؤخذ الصورة الكاملة',
      'restore-backup': 'لم تُستعد البيانات',
      'restore-image': 'لم يُعَد الخادم',
    },
    problems: {
      failed: 'لم ينجح العمل على الخادم.',
      not_found: 'لم تعد تلك النسخة أو الصورة موجودة.',
      images_off: 'مفاتيح Contabo غير موجودة على الخادم.',
      slots_full: 'مكانا الصور مشغولان بصورتين يدويتين؛ احذف إحداهما من لوحة Contabo.',
      not_ready: 'لم تكتمل الصورة بعد؛ حاول بعد بضع دقائق.',
      contabo: 'لم يستجب Contabo؛ حاول لاحقًا.',
      timeout: 'استغرق العمل وقتًا طويلًا فأُوقف.',
      interrupted: 'أُعيد تشغيل الخادم في أثناء العمل.',
      stale: 'كان الطلب قديمًا؛ حاول مرة أخرى.',
      invalid: 'لم يُقبل الطلب؛ حاول مرة أخرى.',
    },
    removedOld: (name) => `حُذفت صورة قديمة: ${name}`,
    reconnecting: 'يُعاد الاتصال بالخادم…',
    returnTitle: 'الخادم يعود إلى الصورة',
    returnText: 'يستغرق ذلك بضع دقائق. تتحدّث هذه الصفحة من تلقاء نفسها عند عودة الخادم؛ ثم سجّل الدخول من جديد.',
    returnAsked: 'استلم Contabo الطلب؛ بانتظار توقف الخادم…',
    returnDown: 'توقف الخادم وهو يعود…',
    returnUp: 'عاد الخادم. تُحدَّث الصفحة…',
    returnSlow: 'يستغرق الأمر أطول من المتوقع. يمكنك رؤية حالة الخادم في لوحة Contabo.',
    reload: 'تحديث الصفحة',
  },
  actions: {
    'auth.login': 'تسجيل دخول',
    'auth.logout': 'تسجيل خروج',
    'auth.login_failed': 'محاولة دخول خاطئة',
    'auth.locked': 'أُوقف الحساب مؤقتًا (محاولات خاطئة كثيرة)',
    'auth.password_changed': 'تغيير كلمة المرور',
    'auth.password_wrong': 'كلمة المرور الحالية خاطئة',
    'refused.too_many_requests': 'طلبات كثيرة — أُوقفت',
    'refused.cross_site': 'طلب من موقع آخر — رُفض',
    'refused.bad_origin': 'مصدر غير معروف — رُفض',
    'refused.forbidden': 'محاولة دخول قسم الإدارة — رُفضت',
    'refused.suspended': 'حساب محظور حاول الدخول',
    'request.failed': 'خطأ في الخادم',
    'post.changed': 'تغيّر إعداد منشور',
    'posts.no_plan_unsure': 'فحص الصفحات بلا خطة: لم يتأكد، ولم يتغيّر شيء',
    'posts.no_plan_failed': 'فحص الصفحات بلا خطة: فشل التغيير',
    'order.created': 'طلب جديد',
    'order.paid': 'دُفع الطلب',
    'order.cancelled': 'أُلغي الطلب',
    'order.refunded': 'استُرد مبلغ الطلب',
    'fastpay.started': 'بدأ العميل الدفع عبر FastPay',
    'fastpay.notice': 'وصل إشعار دفع من FastPay',
    'fastpay.start_failed': 'لم يبدأ FastPay عملية الدفع',
    'fastpay.check_failed': 'تعذّر التحقق من الدفع لدى FastPay',
    'fastpay.amount_mismatch': 'مبلغ دفعة FastPay لا يطابق الطلب',
    'fastpay.paid_not_waiting': 'دُفع عبر FastPay لطلب لم يكن بانتظار الدفع',
    'fastpay.unknown_order': 'إشعار FastPay لطلب غير معروف',
    'user.created': 'حساب جديد',
    'user.updated': 'تعديل حساب',
    'user.blocked': 'حظر حساب',
    'user.unblocked': 'رفع حظر حساب',
    'user.role_changed': 'تغيير دور حساب',
    'user.password_set': 'تعيين كلمة مرور حساب',
    'user.signed_out': 'تسجيل خروج من كل الأجهزة',
    'page.created': 'صفحة جديدة',
    'page.updated': 'تعديل صفحة',
    'page.blocked': 'حظر صفحة',
    'page.unblocked': 'رفع حظر صفحة',
    'page.owner_changed': 'تغيير مالك صفحة',
    'page.plan_activated': 'تفعيل باقة',
    'page.plan_removed': 'إزالة باقة',
    'page.plan_transferred': 'نقل باقة',
    'page.offer_sent': 'إرسال عرض خاص',
    'page.offer_withdrawn': 'سحب عرض خاص',
    'package.updated': 'تغيير سعر أو عرض باقة',
    'notice.sent': 'إرسال إشعار',
    'notice.deleted': 'حذف إشعار',
    'app.opened': 'فتح التطبيق',
    'app.closed': 'إغلاق التطبيق',
    'app.message_changed': 'تغيير رسالة التطبيق',
    'backup.requested': 'طُلبت نسخة احتياطية للبيانات',
    'backup.restore_requested': 'طُلبت استعادة البيانات',
    'image.requested': 'طُلبت صورة كاملة للخادم',
    'image.restore_requested': 'طُلبت إعادة الخادم كله',
    'admin.created': 'إنشاء مدير عام (من النشر)',
    'admin.restored': 'استعادة دور المدير العام',
    'admin.password_reset': 'إعادة تعيين كلمة مرور المدير العام',
  },
  errors: {
    offline: 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.',
    signed_out: 'انتهت جلسة الدخول. سجّل الدخول مجددًا.',
    forbidden: 'هذا الحساب لا يملك صلاحية هذا الإجراء.',
    not_found: 'غير موجود؛ ربما تغيّر. حدّث القائمة.',
    too_many_requests: 'طلبات كثيرة. انتظر قليلًا.',
    email_taken: 'هذا البريد مستخدم من قبل.',
    email_required: 'البريد الإلكتروني مطلوب.',
    password_required: 'كلمة المرور مطلوبة.',
    password_too_short: 'كلمة المرور 12 حرفًا على الأقل.',
    password_too_long: 'كلمة المرور طويلة جدًا.',
    password_too_simple: 'كلمة المرور بسيطة جدًا؛ استخدم أحرفًا أكثر تنوعًا.',
    password_is_email: 'لا يجوز أن تكون كلمة المرور هي البريد.',
    password_unchanged: 'يجب أن تختلف الجديدة عن الحالية.',
    wrong_password: 'كلمة المرور الحالية خاطئة.',
    not_yourself: 'لا يمكنك تغيير دور حسابك أو حالته؛ يستطيع ذلك مدير عام آخر.',
    last_super_admin: 'لا يمكن تحويل آخر مدير عام إلى عميل أو حظره.',
    admin_needs_password: 'المدير العام يحتاج حسابًا ببريد وكلمة مرور.',
    not_for_admins: 'لا تُغيَّر كلمة مرور مدير عام آخر من هنا.',
    no_active_plan: 'لا توجد باقة نشطة لهذه الصفحة.',
    free_not_transferable: 'الشهر المجاني لا يُنقل.',
    target_has_plan: 'للصفحة الأخرى باقة نشطة.',
    same_page: 'الصفحة نفسها؛ اختر صفحة أخرى.',
    free_not_for_sale: 'الشهر المجاني لا يُباع؛ فعّله من الصفحة.',
    bad_transition: 'هذا الطلب لا يقبل هذا التغيير.',
    order_changed: 'تغيّر الطلب في الوقت نفسه. حدّث القائمة.',
    refund_key_missing: 'لإعادة المبالغ إلى FastPay أضف السر FASTPAY_REFUND_SECRET_KEY في GitHub (لوحة FastPay ← Store Details)، ثم انشر.',
    refund_failed: 'لم يُعِد FastPay المبلغ. بقي الطلب كما هو.',
    not_paid_online: 'لم يُدفع هذا الطلب عبر FastPay إلكترونيًا؛ علّمه مستردًا فقط.',
    payer_unknown: 'لم يذكر FastPay الحساب الذي دفع؛ أعد المبلغ من لوحة FastPay، ثم علّم الطلب مستردًا فقط.',
    payments_off: 'FastPay متوقف على الخادم.',
    months_or_end_date: 'إما عدد الأشهر أو تاريخ الانتهاء، لا كلاهما.',
    app_closed: 'التطبيق مغلق.',
    backups_busy: 'لم ينتهِ عمل آخر للنسخ أو الاستعادة بعد؛ انتظر قليلًا.',
    images_off: 'أخذ الصور الكاملة من هنا غير متاح: مفاتيح Contabo غير موضوعة على الخادم.',
    confirm_required: 'للاستعادة اكتب YES.',
    backups_unavailable: 'النسخ الاحتياطي والاستعادة غير متاحين على هذا الخادم.',
    offer_too_high: 'يجب أن يكون سعر العرض أقل من سعر الباقة.',
    package_off: 'هذه الباقة غير متاحة للشراء؛ فعّلها من الباقات والأسعار.',
    page_blocked: 'هذه الصفحة محظورة.',
    error: 'لم ينجح الإجراء. حاول مرة أخرى.',
  },
  fieldInvalid: (field) => `${field} غير صحيح.`,
  fields: {
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    phone: 'رقم الهاتف',
    password: 'كلمة المرور',
    role: 'الدور',
    url: 'الرابط',
    ownerId: 'المالك',
    platform: 'المنصة',
    packageId: 'الباقة',
    months: 'عدد الأشهر',
    endsAt: 'تاريخ الانتهاء',
    amount: 'المبلغ',
    quantity: 'العدد',
    method: 'طريقة الدفع',
    note: 'الملاحظة',
    title: 'العنوان',
    body: 'النص',
    userId: 'العميل',
    pageId: 'الصفحة',
    toPageId: 'الصفحة',
    message: 'الرسالة',
    price: 'السعر',
  },
}

const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const en: AdminText = {
  console: 'Admin console',
  sections: {
    overview: 'Overview',
    accounts: 'Accounts',
    pages: 'Pages',
    orders: 'Orders',
    sales: 'Sales',
    packages: 'Packages & prices',
    notices: 'Notices',
    app: 'App status',
    backups: 'Backups and restore',
    logs: 'Logs',
    me: 'My account',
  },
  groups: { customers: 'Customers', money: 'Money', messages: 'Messages', system: 'System' },
  common: {
    menu: 'Console sections',
    loading: 'Loading…',
    failed: 'Could not load. Try again.',
    retry: 'Try again',
    loadMore: 'Show more',
    refresh: 'Refresh',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved.',
    cancel: 'Cancel',
    close: 'Close',
    create: 'Create',
    search: 'Search',
    all: 'All',
    optional: 'optional',
    noResults: 'Nothing found.',
    noResultsBody: 'Try another search or filter.',
    failedBody: 'If this keeps happening, check your internet connection.',
    by: (name) => `by ${name}`,
    system: 'System',
    unknown: 'Unknown',
    never: 'Never',
    signOut: 'Sign out',
    signedInAs: (email) => `Signed in as ${email}`,
    details: 'Details',
    change: 'Change',
    yes: 'Yes',
    no: 'No',
  },
  time: {
    justNow: 'just now',
    minutesAgo: (n) => `${s(n, 'minute', 'minutes')} ago`,
    hoursAgo: (n) => `${s(n, 'hour', 'hours')} ago`,
    daysAgo: (n) => `${s(n, 'day', 'days')} ago`,
    minutes: (n) => s(n, 'minute', 'minutes'),
    hours: (n) => s(n, 'hour', 'hours'),
    days: (n) => s(n, 'day', 'days'),
    months: (n) => s(n, 'month', 'months'),
  },
  status: {
    active: 'Active',
    blocked: 'Blocked',
    planActive: 'Plan active',
    expired: 'Expired',
    noPlan: 'No plan',
    open: 'Open',
    closed: 'Closed',
    order: { pending: 'Waiting', paid: 'Paid', cancelled: 'Cancelled', refunded: 'Refunded' },
  },
  roles: { user: 'Customer', super_admin: 'Super admin' },
  platforms: { facebook: 'Facebook', instagram: 'Instagram' },
  methods: { fib: 'FIB', fastpay: 'FastPay', zaincash: 'ZainCash', cash: 'Cash', transfer: 'Bank transfer', card: 'Card', gift: 'Gift' },
  sources: { order: 'Order', admin: 'By an admin', free: 'Free month', transfer: 'Moved here' },
  overview: {
    hero: 'Sales this month',
    heroSub: (count) => `${s(count, 'paid order', 'paid orders')}`,
    today: 'Sales today',
    waiting: 'Waiting orders',
    waitingSub: (amount) => `${amount} in total`,
    activePlans: 'Pages with a plan',
    activePlansSub: (expired) => `${expired} expired`,
    customers: 'Customers',
    customersSub: (blocked) => `${blocked} blocked`,
    errors: 'Server errors',
    security: 'Security events',
    last24h: 'Last 24 hours',
    appOpen: 'The app is open',
    appClosed: 'The app is closed',
    appOpenText: 'Customers can use the app.',
    appClosedText: 'Customers cannot sign in; they see your message.',
    manage: 'Manage',
    server: 'Server',
    database: 'Database',
    dbUp: 'Up',
    dbDown: 'Down',
    release: 'Release',
    uptime: 'Uptime',
    memory: 'Memory',
    week: 'Sales, last 7 days',
    seeSales: 'All sales',
  },
  facebook: {
    title: 'Facebook',
    on: 'Working',
    off: 'Off',
    webhookMissing: 'Webhook not set',
    offText: "The Facebook app secret (FB_APP_SECRET) isn't set in GitHub; sign-in and replies are off.",
    onText: 'Facebook sign-in and automatic replies are ready.',
    pages: (connected, total) => `${connected} of ${total} pages connected`,
    problems: (count) => `${count} ${count === 1 ? 'page needs' : 'pages need'} a new sign-in`,
    config: 'Login for Business configuration',
    noConfig: 'Not set',
    resubscribe: 'Connect the webhook again',
    resubscribed: 'Webhook connected',
    resubscribeFailed: "The webhook wasn't connected",
    addresses: "Addresses for Meta's dashboard",
    redirect: 'Valid OAuth Redirect URI',
    deauthorize: 'Deauthorize callback URL',
    deletion: 'Data Deletion Request URL',
    webhook: 'Webhook: Callback URL',
    verifyToken: 'Webhook: Verify token',
    instagram: 'Instagram',
    instagramAccounts: (connected, total) => `${connected} of ${total} Instagram accounts connected`,
    instagramProblems: (count) => `${count} need connecting again`,
    instagramConfig: 'Unified Login configuration',
    instagramOff: "The Unified Login configuration (FB_IG_CONFIG_ID) isn't set; Instagram can't be connected.",
    instagramWebhookMissing: "Instagram's webhook isn't set",
    messagesMissing: "The pages don't send the taps on their messages' buttons (messages); pictures can't follow.",
  },
  accounts: {
    add: 'New account',
    searchLabel: 'Search by name, e-mail or phone',
    filters: { all: 'All', customers: 'Customers', admins: 'Admins', blocked: 'Blocked' },
    name: 'Name',
    email: 'E-mail',
    phone: 'Phone',
    role: 'Role',
    status: 'Status',
    lastLogin: 'Last sign-in',
    joined: 'Created',
    password: 'Password',
    passwordHint: 'At least 12 characters. Without one, the customer signs in with Facebook.',
    adminNeeds: 'A super admin needs an e-mail and a strong password.',
    created: 'Account created.',
    block: 'Block',
    unblock: 'Unblock',
    blockTitle: (name) => `Block ${name}?`,
    blockBody: 'They are signed out on every device at once and cannot sign in until you unblock them.',
    unblockTitle: (name) => `Unblock ${name}?`,
    unblockBody: 'They can sign in and use the app again.',
    blocked: 'Account blocked.',
    unblocked: 'Account unblocked.',
    makeAdmin: 'Make super admin',
    makeCustomer: 'Make customer',
    roleTitle: (name) => `Change ${name}’s role?`,
    toAdminBody: 'They get full control of this console: prices, accounts, plans and closing the app.',
    toCustomerBody: 'They lose the console and are signed out on every device.',
    roleChanged: 'Role changed.',
    setPassword: 'Set a password',
    setPasswordHint: 'At least 12 characters. Every current sign-in ends.',
    passwordSet: 'Password set.',
    signOutAll: 'Sign out everywhere',
    signOutAllBody: 'They are signed out on every device and must sign in again.',
    signedOut: (n) => `Signed out on ${s(n, 'device', 'devices')}.`,
    yourself: 'This is your account.',
    pages: 'Their pages',
    orders: 'Their orders',
    noPages: 'No pages.',
    noOrders: 'No orders.',
    signsIn: 'Signs in with',
    withPassword: 'E-mail and password',
    withFacebook: 'Facebook',
    noSignIn: 'Cannot sign in yet',
  },
  pages: {
    add: 'New page',
    searchLabel: 'Search by page name or link',
    filters: { all: 'All', active: 'Plan active', expired: 'Expired', none: 'No plan', blocked: 'Blocked' },
    page: 'Page',
    owner: 'Owner',
    plan: 'Plan',
    status: 'Status',
    platform: 'Platform',
    name: 'Page name',
    url: 'Page link',
    urlHint: 'For example https://www.facebook.com/…',
    created: 'Page added.',
    daysLeft: (n) => `${s(n, 'day', 'days')} left`,
    until: (date) => `until ${date}`,
    endedOn: (date) => `ended ${date}`,
    posts: (n) => s(n, 'post', 'posts'),
    open: 'Open page',
    activate: 'Activate a plan',
    activateHint: 'If the same package is running, the months are added to its end; otherwise a new plan starts now.',
    package: 'Package',
    months: 'Months',
    endsAt: 'Or an end date',
    endsAtHint: 'With a date, the months are not used.',
    activated: 'Plan activated.',
    removePlan: 'Remove plan',
    removeTitle: 'Remove the plan?',
    removeBody: 'The page has no plan from now on and its replies stop.',
    removed: 'Plan removed.',
    transfer: 'Move plan',
    transferTo: 'To this page',
    transferHint: 'The plan moves with the same end date. The free month does not move, and the other page must not have a running plan.',
    transferred: 'Plan moved.',
    block: 'Block page',
    unblock: 'Unblock page',
    blockTitle: (name) => `Block ${name}?`,
    blockBody: 'The page cannot order a new plan until you unblock it.',
    changeOwner: 'Change owner',
    ownerChanged: 'Owner changed.',
    saved: 'Page saved.',
    orders: 'Orders for this page',
    source: 'Source',
    pickPage: 'Choose a page',
    offer: 'Send a special offer',
    offerHint: 'A special price on a package, for this page only and once. Its owner is told and sees it in Plans.',
    offerPrice: 'Offer price (IQD)',
    offerEnds: 'Offer ends',
    offerNote: 'Message to the customer',
    offerNoteHint: 'Shown with the offer.',
    offerRunning: (date) => `This page’s plan runs until ${date}; if the offer is taken, its months go on the end of it.`,
    offerReplaces: 'This page has an offer; a new one takes its place.',
    offerSend: 'Send the offer',
    offerSent: 'Offer sent',
    offerNow: 'Special offer',
    offerLine: (pkg, price, date) => `${pkg} at ${price}, until ${date}`,
    weeklyLine: (percent, until) => `Weekly offer: ${percent}% off every package, until ${until}`,
    withdraw: 'Withdraw the offer',
    withdrawTitle: 'Withdraw the offer?',
    withdrawBody: 'The page’s owner no longer sees it, and its notice goes too.',
    withdrawn: 'Offer withdrawn',
  },
  orders: {
    add: 'New order',
    filters: { pending: 'Waiting', paid: 'Paid', cancelled: 'Cancelled', refunded: 'Refunded', all: 'All' },
    page: 'Page',
    customer: 'Customer',
    package: 'Package',
    amount: 'Amount',
    method: 'Payment method',
    status: 'Status',
    date: 'Date',
    note: 'Note',
    quantity: 'How many periods',
    amountHint: (price) => `Leave empty for today’s price (${price}). Write less for a discount.`,
    paidNow: 'Payment received',
    paidNowHint: 'The plan starts at once.',
    created: 'Order recorded.',
    markPaid: 'Paid — activate',
    paidTitle: 'Confirm the payment?',
    paidBody: (pkg, page) => `${pkg} starts on ${page} (if it is already running, the months are added).`,
    paid: 'Payment recorded; the plan is active.',
    cancel: 'Cancel order',
    cancelTitle: 'Cancel the order?',
    cancelBody: 'The order closes and no plan starts.',
    cancelled: 'Order cancelled.',
    refund: 'Refund',
    refundTitle: 'Refund the order?',
    refundBody: 'Its months come off the page’s plan; if nothing is left, the plan is removed. It leaves the sales.',
    refunded: 'Order refunded.',
    months: (n) => s(n, 'month', 'months'),
    discount: (amount) => `${amount} off`,
    paidAt: (date) => `paid ${date}`,
    byAdmin: 'by an admin',
    byCustomer: 'by the customer',
    recordedBy: 'Recorded by',
    fastpay: 'FastPay',
    fastpayPaid: (id) => `Paid · order at FastPay: ${id}`,
    fastpayTried: (n) => `${s(n, 'try', 'tries')}, not paid yet`,
    fastpayPayer: (phone) => `Paid from FastPay account ${phone}`,
    fastpayRefunded: (id) => `Refunded to FastPay · ${id}`,
    toFastpay: "Send the money back to the customer's FastPay account",
    toFastpayHint: (phone) => `It goes from your store's balance to ${phone}.`,
    refundFastpayBody: 'Its months come off the page’s plan, and it leaves the sales.',
  },
  sales: {
    range: 'Period',
    days: (n) => s(n, 'day', 'days'),
    today: 'Today',
    last7: 'Last 7 days',
    last30: 'Last 30 days',
    thisMonth: 'This month',
    all: 'All time',
    waiting: 'Waiting for payment',
    byDay: 'Sales by day',
    byDayHint: 'Erbil time. Paid orders only; refunds are not counted.',
    byPackage: 'By package',
    byMethod: 'By payment method',
    orders: (n) => s(n, 'order', 'orders'),
    showTable: 'As a table',
    showChart: 'As a chart',
    day: 'Day',
    empty: 'No sales in this period.',
    total: 'Total',
  },
  notices: {
    compose: 'New notice',
    audience: 'To',
    everyone: 'Every customer',
    oneCustomer: 'One customer',
    customer: 'Customer',
    title: 'Title',
    body: 'Message',
    send: 'Send',
    sent: 'Notice sent.',
    history: 'Sent',
    toAll: 'To every customer',
    toOne: (name) => `To ${name}`,
    delete: 'Delete',
    deleteTitle: 'Delete the notice?',
    deleteBody: 'Customers will not see it any more.',
    deleted: 'Notice deleted.',
    empty: 'No notices sent yet.',
    emptyBody: 'Notices you send will be listed here.',
    pickCustomer: 'Choose a customer',
  },
  app: {
    openTitle: 'The app is open',
    closedTitle: 'The app is closed',
    openText: 'Customers can sign in and use the app.',
    closedText: 'Only super admins can sign in. Customers see this message:',
    close: 'Close the app',
    open: 'Open the app',
    message: 'Message for customers',
    messageHint: 'For example: We are updating Welambot; back at 22:00.',
    closeTitle: 'Close the app?',
    closeBody: 'Customers cannot use the app from now on and see your message. You and the other super admins carry on.',
    openTitleConfirm: 'Open the app?',
    openBody: 'Customers can sign in again at once.',
    closedNow: 'The app is closed.',
    openedNow: 'The app is open.',
    lastChange: (who, when) => `Last change: ${who}, ${when}`,
    saveMessage: 'Save message',
    messageSaved: 'Message saved.',
    screensTitle: 'Screens of the app',
    screensIntro: 'Pause a screen while it is being worked on: customers see a calm notice in its place, and the rest of the app works as usual.',
    screenOn: (name) => `${name} works`,
    paused: 'Paused',
    screenMessage: 'Message for customers (optional)',
    screenMessageHint: 'Left empty, a standard message shows.',
    screenUntil: 'Return time',
    screenUntilHint: 'Optional; up to 30 days. Shown to customers.',
    saveScreens: 'Save screens',
    screensSaved: 'Screens updated.',
    pausedCount: (count) => (count === 1 ? '1 screen paused' : `${count} screens paused`),
    instagramTitle: 'Instagram for customers',
    instagramText: "When on, every customer sees the button to connect Instagram. Until Meta approves the Instagram permissions, only people with a role on the Meta app can connect, so turn it on after the approval.",
    instagramSwitch: 'Offer Instagram to every customer',
    instagramOnNow: 'Instagram is now offered to every customer.',
    instagramOffNow: 'Instagram is no longer offered to customers.',
    weeklyTitle: 'Weekly offer',
    weeklyText: 'Every Sunday at 11:00, 10% off every package for 48 hours goes to the pages with no plan running. Each account at most once every 4 weeks.',
    weeklySwitch: 'Send the weekly offer',
    weeklyOnNow: 'The weekly offer is on.',
    weeklyOffNow: 'The weekly offer is off; the ones sent last until their end.',
  },
  logs: {
    tabs: { error: 'Errors', security: 'Security', activity: 'Customer activity', admin: 'Admin actions' },
    hints: {
      error: 'Server errors, with a request id to trace them. Kept 90 days.',
      security: 'Wrong passwords, floods and refused requests. Kept 90 days.',
      activity: 'Customers’ sign-ins, orders and changes. Kept 90 days.',
      admin: 'Every change an admin made, with its details. Kept 400 days.',
    },
    time: 'Time',
    what: 'What',
    who: 'Who',
    where: 'IP address',
    empty: { error: 'No errors.', security: 'No security events.', activity: 'No activity yet.', admin: 'No actions yet.' },
    emptyBody: 'New entries appear here as soon as they happen.',
    request: 'Request id',
    path: 'Path',
    code: 'Code',
  },
  me: {
    title: 'Change your password',
    intro: 'Your other devices are signed out after the change.',
    current: 'Current password',
    next: 'New password',
    repeat: 'New password again',
    hint: 'At least 12 characters.',
    mismatch: 'The two new passwords are not the same.',
    change: 'Change password',
    changed: 'Password changed; your other devices are signed out.',
  },
  backups: {
    intro: 'Everything kept safe: full images of the server and backups of the data. Each is taken with one click and put back with one click.',
    imageTitle: 'Full server image',
    imageText: (at, kept) => `Everything together: the system, the data and the pictures. Taken by itself every night at ${at}; the ${kept} newest are kept.`,
    dataTitle: 'Data backups',
    dataText: (at, kept) => `Every customer’s data and pictures. Every day at ${at}, before every update and before every restore; daily backups are kept ${kept} days.`,
    takeImage: 'Take a full image now',
    takeBackup: 'Back up the data now',
    restore: 'Restore',
    imageKinds: { auto: 'Nightly', admin: 'From the console', manual: 'In Contabo' },
    backupKinds: { daily: 'Daily', 'pre-deploy': 'Before an update', 'pre-restore': 'Before a restore', manual: 'From the console' },
    noImages: 'No full image yet.',
    noBackups: 'No backup yet.',
    imagesOff: 'Full images cannot be taken from here: Contabo’s keys are not on the server.',
    imagesProblem: 'Contabo’s list of images could not be read just now; the last list is shown.',
    expires: (date) => `Contabo deletes it on ${date}`,
    showAll: (count) => `Show all (${count})`,
    free: (free, total) => `Free space on the server: ${free} of ${total}`,
    serverUp: (date) => `Server started: ${date}`,
    updated: (when) => `Updated ${when}`,
    unavailable: 'Backups and restore are not available on this server.',
    preparing: 'The lists are being prepared; refresh in a few seconds.',
    imageAsked: 'A full image is being taken. Contabo needs a few minutes.',
    backupAsked: 'Backing up the data…',
    restoreAsked: 'The restore has started…',
    takeImageTitle: 'Take a new full image?',
    takeImageBody: 'A full image of the server is taken; the server keeps working meanwhile.',
    takeImageReplaces: (name, date) => `The image slots are full, so the oldest image is deleted: ${name}, ${date}.`,
    restoreImageTitle: 'Put the whole server back?',
    restoreImageBody: (date) =>
      `The whole server, meaning the system, the data and the pictures, goes back to how it was on ${date}. Anything added or changed after that is gone. The server stops for a few minutes and starts again by itself; then sign in again.`,
    restoreDataTitle: 'Put the data back?',
    restoreDataBody: (date) =>
      `Every customer’s data and pictures go back to how they were on ${date}. The current data is backed up first, so this restore can be undone too. The app stops for about a minute; you may need to sign in again.`,
    typeYes: 'To confirm, type YES',
    typeYesHint: 'In capitals, exactly: YES',
    restoreNow: 'Restore',
    running: {
      backup: 'Backing up the data…',
      image: 'Taking a full image…',
      'restore-backup': 'Putting the data back…',
      'restore-image': 'The server is going back to the image…',
      refresh: 'Updating the lists…',
    },
    waiting: 'Waiting to start…',
    done: {
      backup: 'Data backed up',
      image: 'Full image asked for; Contabo needs a few minutes',
      'restore-backup': 'Data put back',
      'restore-image': 'Server put back to the image',
    },
    failed: {
      backup: 'The data was not backed up',
      image: 'The full image was not taken',
      'restore-backup': 'The data was not put back',
      'restore-image': 'The server was not put back',
    },
    problems: {
      failed: 'The work did not succeed on the server.',
      not_found: 'That backup or image is no longer there.',
      images_off: 'Contabo’s keys are not on the server.',
      slots_full: 'Both image slots hold images made by hand; delete one in Contabo’s panel.',
      not_ready: 'The image is not complete yet; try again in a few minutes.',
      contabo: 'Contabo did not answer; try again later.',
      timeout: 'The work took too long and was stopped.',
      interrupted: 'The server restarted in the middle of the work.',
      stale: 'The request was too old; try again.',
      invalid: 'The request was not accepted; try again.',
    },
    removedOld: (name) => `Old image deleted: ${name}`,
    reconnecting: 'Reconnecting to the server…',
    returnTitle: 'The server is going back to the image',
    returnText: 'This takes a few minutes. This page opens again by itself when the server is back; then sign in again.',
    returnAsked: 'Contabo has the request; waiting for the server to stop…',
    returnDown: 'The server has stopped and is going back…',
    returnUp: 'The server is back. Opening the page again…',
    returnSlow: 'This is taking longer than expected. Contabo’s panel shows the server’s state.',
    reload: 'Reload the page',
  },
  actions: {
    'auth.login': 'Signed in',
    'auth.logout': 'Signed out',
    'auth.login_failed': 'Wrong password',
    'auth.locked': 'Account paused (too many wrong passwords)',
    'auth.password_changed': 'Changed their password',
    'auth.password_wrong': 'Wrong current password',
    'refused.too_many_requests': 'Too many requests — held back',
    'refused.cross_site': 'Request from another site — refused',
    'refused.bad_origin': 'Unknown origin — refused',
    'refused.forbidden': 'Tried the admin console — refused',
    'refused.suspended': 'A blocked account tried to sign in',
    'request.failed': 'Server error',
    'post.changed': 'A post’s setting changed',
    'posts.no_plan_unsure': 'Check for pages with no plan: not sure, nothing changed',
    'posts.no_plan_failed': 'Check for pages with no plan: the change failed',
    'order.created': 'New order',
    'order.paid': 'Order paid',
    'order.cancelled': 'Order cancelled',
    'order.refunded': 'Order refunded',
    'fastpay.started': 'Customer started paying with FastPay',
    'fastpay.notice': 'Payment notice received from FastPay',
    'fastpay.start_failed': 'FastPay did not start the payment',
    'fastpay.check_failed': 'Checking the payment with FastPay failed',
    'fastpay.amount_mismatch': 'FastPay payment does not match the order’s amount',
    'fastpay.paid_not_waiting': 'Paid on FastPay for an order that was not waiting',
    'fastpay.unknown_order': 'FastPay notice for an unknown order',
    'user.created': 'New account',
    'user.updated': 'Account changed',
    'user.blocked': 'Account blocked',
    'user.unblocked': 'Account unblocked',
    'user.role_changed': 'Role changed',
    'user.password_set': 'Password set for an account',
    'user.signed_out': 'Signed out everywhere',
    'page.created': 'New page',
    'page.updated': 'Page changed',
    'page.blocked': 'Page blocked',
    'page.unblocked': 'Page unblocked',
    'page.owner_changed': 'Page owner changed',
    'page.plan_activated': 'Plan activated',
    'page.plan_removed': 'Plan removed',
    'page.plan_transferred': 'Plan moved',
    'page.offer_sent': 'Special offer sent',
    'page.offer_withdrawn': 'Special offer withdrawn',
    'package.updated': 'Package price or offer changed',
    'notice.sent': 'Notice sent',
    'notice.deleted': 'Notice deleted',
    'app.opened': 'App opened',
    'app.closed': 'App closed',
    'app.message_changed': 'App message changed',
    'backup.requested': 'Data backup asked for',
    'backup.restore_requested': 'Data restore asked for',
    'image.requested': 'Full server image asked for',
    'image.restore_requested': 'Whole server restore asked for',
    'admin.created': 'Super admin created (by a deploy)',
    'admin.restored': 'Super admin role restored',
    'admin.password_reset': 'Super admin password reset',
  },
  errors: {
    offline: 'Could not reach the server. Check the connection and try again.',
    signed_out: 'Your sign-in has ended. Sign in again.',
    forbidden: 'This account may not do that.',
    not_found: 'Not found; it may have changed. Refresh the list.',
    too_many_requests: 'Too many requests. Wait a moment.',
    email_taken: 'This e-mail is already used.',
    email_required: 'An e-mail is needed.',
    password_required: 'A password is needed.',
    password_too_short: 'The password needs at least 12 characters.',
    password_too_long: 'The password is too long.',
    password_too_simple: 'The password is too simple; use more different characters.',
    password_is_email: 'The password cannot be the e-mail.',
    password_unchanged: 'The new password must differ from the current one.',
    wrong_password: 'The current password is wrong.',
    not_yourself: 'You cannot change your own role or status; another super admin can.',
    last_super_admin: 'The last super admin cannot become a customer or be blocked.',
    admin_needs_password: 'A super admin needs an account with an e-mail and a password.',
    not_for_admins: 'Another super admin’s password is not changed here.',
    no_active_plan: 'This page has no running plan.',
    free_not_transferable: 'The free month does not move.',
    target_has_plan: 'The other page has a running plan.',
    same_page: 'That is the same page; choose another.',
    free_not_for_sale: 'The free month is not sold; activate it from the page.',
    bad_transition: 'This order does not take that change.',
    order_changed: 'The order changed at the same moment. Refresh the list.',
    refund_key_missing: 'To send refunds back to FastPay, add the FASTPAY_REFUND_SECRET_KEY secret in GitHub (FastPay panel → Store Details), then deploy.',
    refund_failed: 'FastPay did not send the money back. The order is as it was.',
    not_paid_online: 'This order was not paid online with FastPay; mark it refunded only.',
    payer_unknown: "FastPay did not say which account paid; refund it in FastPay's panel, then mark it refunded only.",
    payments_off: 'FastPay is off on the server.',
    months_or_end_date: 'Months or an end date, not both.',
    app_closed: 'The app is closed.',
    backups_busy: 'Another backup or restore has not finished yet; wait a little.',
    images_off: 'Full images cannot be taken from here: Contabo’s keys are not on the server.',
    confirm_required: 'Type YES to restore.',
    backups_unavailable: 'Backups and restore are not available on this server.',
    offer_too_high: 'The offer price has to be below the package’s price.',
    package_off: 'This package is not available to buy; turn it on under Packages and prices.',
    page_blocked: 'This page is blocked.',
    error: 'That did not work. Try again.',
  },
  fieldInvalid: (field) => `${field} is not valid.`,
  fields: {
    name: 'Name',
    email: 'E-mail',
    phone: 'Phone',
    password: 'Password',
    role: 'Role',
    url: 'Link',
    ownerId: 'Owner',
    platform: 'Platform',
    packageId: 'Package',
    months: 'Months',
    endsAt: 'End date',
    amount: 'Amount',
    quantity: 'Quantity',
    method: 'Payment method',
    note: 'Note',
    title: 'Title',
    body: 'Message',
    userId: 'Customer',
    pageId: 'Page',
    toPageId: 'Page',
    message: 'Message',
    price: 'Price',
  },
}

export const ADMIN_TEXT: Record<Lang, AdminText> = { ckb, ar, en }

export function useAdminText(): AdminText {
  const { lang } = useSettings()
  return ADMIN_TEXT[lang]
}
