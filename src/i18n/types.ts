export type Lang = 'ckb' | 'ar' | 'en'

type N = (n: number) => string

export interface Messages {
  dir: 'rtl' | 'ltr'
  skipToContent: string
  common: {
    save: string
    /** Beside the loading sign. */
    loading: string
    cancel: string
    close: string
    back: string
    /** The floating button of a long screen that goes back to its top. */
    toTop: string
    continue: string
    delete: string
    edit: string
    seeAll: string
    loadMore: string
    done: string
    undo: string
    usage: (used: string, limit: string) => string
    price: (amount: string) => string
    /** The currency on its own, for prices shown as a large number with a small currency. */
    currency: string
    free: string
    months: N
    sample: string
  }
  nav: { home: string; posts: string; reels: string; templates: string; stats: string; plans: string; profile: string }
  menu: {
    open: string
    close: string
    title: string
    switchPage: string
    openPage: string
    /** An Instagram account's "open" link. */
    openInstagram: string
    facebookAccount: string
    /** Opens Telegram straight away. */
    support: string
    supportHint: string
  }
  pages: {
    title: string
    add: string
    /** Connects Instagram accounts (Meta's Unified Login: with Instagram or Facebook). */
    addInstagram: string
    switched: (name: string) => string
    current: string
    /** Where a page lives, for screen readers next to its picture's small logo. */
    platform: { facebook: string; instagram: string }
  }
  notifications: {
    title: string
    open: N
    markAllRead: string
    empty: string
    /** Under it: what will appear there. */
    emptyBody: string
    planEnding: (page: string, days: number) => string
    /** Under it (the server's notice, 5 days before): until when the plan runs, its date and time (`at`). */
    planEndingBody: (when: string) => string
    /** A date and its time, as notices say them ("23ی کانوونی یەکەمی 2026، کاتژمێر 14:30"). */
    at: (date: string, time: string) => string
    /** The bell's switch: the plan's news as notifications on this device; why it cannot be on; what changed. */
    pushTitle: string
    pushBody: string
    pushBlocked: string
    pushInstall: string
    pushOnToast: string
    pushOffToast: string
    pushFailed: string
    newReplies: (count: number, page: string) => string
    newDevice: string
    /** The server's notices about a page's plan: a title, then a sentence with the facts. */
    planActive: string
    planActiveBody: (pkg: string, page: string, date: string) => string
    orderCancelled: string
    orderCancelledBody: (pkg: string, page: string) => string
    planEnded: string
    planEndedBody: (page: string, posts: number) => string
    /** A special offer an admin sent a page: the package, the page, the price (with its currency), until when. */
    specialOffer: string
    specialOfferBody: (pkg: string, page: string, price: string, date: string) => string
    /** The weekly offer («ئۆفەری تایبەت بۆتۆ!»): how much off every package, the page, until when (its day and time). */
    weeklyOffer: string
    weeklyOfferBody: (percent: number, page: string, until: string) => string
    minutesAgo: N
    hoursAgo: N
    /** From a day on: "3 days ago". */
    daysAgo: N
    unread: string
  }
  plan: {
    title: string
    active: string
    /** The Home card's state without a running plan (none, or it has ended). */
    inactive: string
    /** Under the plan's name on Home: until when it runs, or when it ended (the day only, year/month/day). */
    validUntil: (date: string) => string
    endedOn: (date: string) => string
    /** "23 days left", for page lists. */
    ending: N
    /** The status when 3 days or fewer are left. */
    endingSoon: string
    expired: string
    none: string
    timeLeft: string
    days: N
    today: string
    until: (date: string) => string
    activePosts: string
    /** Under the posts in use on the plan card: how many more can be turned on. */
    postsLeft: N
    viewPlans: string
    buy: string
    noneText: string
    endingText: string
    /** A plan's last days: the day auto-reply stops (null: today). */
    endsOn: (date: string | null) => string
    expiredText: string
    /** Starts the free plan on all the account's pages (once per Facebook account, while an admin offers it), and while it starts. */
    startFree: string
    startingFree: string
    /** The free plan offered on Home: its name, its line (the days it lasts, for every page) and its short button. */
    freeTitle: string
    freeLine: (days: number) => string
    activate: string
  }
  /** Names: the free plan; basic, pro2, pro3: the unlimited plan for 1, 2, 3 months; pro: the old Pro, no longer sold. */
  packages: Record<'free' | 'basic' | 'pro' | 'pro2' | 'pro3', string> & {
    postLimit: N
    /** A package with no limit on posts: "Unlimited posts and reels"; short, as a value: "Unlimited". */
    unlimited: string
    unlimitedShort: string
    /** Under a longer package's price: what it comes to a month (amount includes the currency). */
    perMonth: (amount: string) => string
    features: string[]
    /** Heading for the features every package has. */
    includes: string
    /** Under the packages while an admin offers the free plan (its length, e.g. "30 days"). */
    freeNote: (days: string) => string
    /** The badges the world's apps use: the package to choose, and the lowest price for what it gives. */
    best: string
    lowest: string
    /** How much a longer package saves against paying month by month (amount includes the currency). */
    save: (amount: string) => string
    /** On each package: it replies on Facebook. */
    worksOn: string
    /** On paid packages: the plan can move to another page. */
    transfer: string
    /** An offer's badge: "20% off". */
    sale: (percent: number) => string
    /** Until when an offer runs (the date is formatted). */
    saleUntil: (date: string) => string
    /** Read before a crossed-out price. */
    was: string
    /** The badge of a package a special offer is for (an admin sent the page). */
    special: string
  }
  home: { welcome: (name: string) => string; page: (name: string) => string; latest: string }
  card: {
    active: string
    inactive: string
    /** Shown with the template of a scheduled post that is on. */
    startsOnPublish: string
    toggle: string
    autoLike: string
    reply: string
    /** The way to the post itself on Facebook (Instagram's is menu.openInstagram). */
    openFacebook: string
    /** The word before the template's chip on a post ("Template"). */
    templateLabel: string
    noTemplate: string
    reel: string
  }
  toast: {
    activated: string
    deactivated: string
    limit: string
    noPlan: string
    saved: string
    templateDeleted: string
    allDeactivated: N
    restored: N
    transferred: (page: string) => string
    reconnected: string
    instagramConnected: string
    autoLikeOn: string
    autoLikeOff: string
    /** Starting the free plan: done (on how many pages), and why it could not start. */
    freeStarted: (pages: number) => string
    freeUsed: string
    freeOff: string
    hasPlan: string
    freeFailed: string
  }
  media: {
    usage: (used: string, limit: string) => string
    /** The same with no limit on posts. */
    usageUnlimited: (used: string) => string
    all: string
    active: string
    scheduled: string
    inactive: string
    searchPosts: string
    searchReels: string
    /** Posts' one button that turns every post and reel of the page off. */
    turnOffAll: string
    emptyPosts: string
    emptyReels: string
    /** Under them: what will appear there. */
    emptyPostsBody: string
    emptyReelsBody: string
    noResults: string
    noResultsBody: string
    clearSearch: string
    /** A status filter with nothing in it (no word searched). */
    noneInFilter: string
  }
  reply: {
    title: string
    choose: string
    newTemplate: string
    needTemplate: string
    saveAndActivate: string
    noTemplates: string
    manage: string
  }
  /** A template in the list: its replies, its extras, its questions (paid plans), where it is used. */
  summary: { replies: N; tag: string; dm: string; voice: string; images: N; topics: N; usedBy: N }
  templates: { title: string; new: string; empty: string; emptyHint: string }
  editor: {
    newTitle: string
    editTitle: string
    name: string
    namePlaceholder: string
    replies: string
    replyPlaceholder: N
    addReply: string
    removeReply: N
    count: (n: number, max: number) => string
    tag: string
    tagHint: string
    dm: string
    dmHint: string
    dmPlaceholder: string
    addImages: string
    removeImage: N
    uploading: string
    /** The private message is close to Instagram's limit (1000 bytes). */
    dmNearLimit: string
    errors: {
      name: string
      reply: string
      dm: string
      /** Longer than Instagram takes (1000 bytes: about 500 Kurdish or Arabic letters). */
      dmLong: string
      images: string
      imageSize: string
      imageType: string
      tooMany: N
      /** Still being made ready or sent when Save was pressed. */
      uploading: string
      upload: string
      /** The account keeps the most pictures it may. */
      tooManyStored: string
    }
    notFound: string
    notFoundBody: string
    preview: string
    previewHint: string
    /** A sample commenter for the preview, with a name common in this language. */
    sampleName: string
    sampleComment: string
    previewEmpty: string
    previewDm: (name: string) => string
    /** The editor's form in plain, short words: the name, the reply and the rows to tick. */
    simple: {
      replyTitle: string
      replyPlaceholder: string
      /** The row that adds more wordings of the reply, and why a template has several. */
      several: string
      repliesWhy: string
      /** The private message as the builder shows it (the plain row is `editor.dm`), and the plain row's example. */
      messageTitle: string
      messagePlaceholder: string
      /** The row that sends pictures with the private message. */
      picture: string
      nameHint: string
    }
  }
  /** Only what the landing page's prices need; the rest of the Plans screen's words load with it (i18n/plans.ts). */
  plans: {
    /** The period after a price, as in "15,000 IQD/month": the word for one month. */
    month: string
  }
  /** The admin console at /admin (its own words are in screens/admin/text.ts); the sign-in and the price editor. */
  /** The admin console's name (the page title); its other words load with the console (screens/admin/core-text.ts). */
  admin: {
    title: string
  }
  /** What the first download needs (the language picker, signing out); the rest loads with Profile (i18n/profile.ts). */
  profile: {
    language: string
    logout: string
  }
  confirm: {
    deleteTemplateTitle: string
    deleteTemplateBody: (name: string, posts: number) => string
    logoutTitle: string
    logoutBody: string
  }
  selectPage: { title: string; body: string }
  login: {
    title: string
    body: string
    facebook: string
    adminNote: string
    agreePrefix: string
    and: string
    /** Three short, true reassurances under the button. */
    points: [string, string, string]
  }
  /** A screen an admin paused while it is worked on. */
  paused: {
    title: string
    body: (section: string) => string
    home: string
    support: string
    /** Before the admin's return time: "Back by" 30 November, 14:00. */
    until: string
  }
  landing: {
    nav: { how: string; packages: string; about: string; contact: string }
    login: string
    openApp: string
    heroTitle: string
    heroBody: string
    heroSecondary: string
    howTitle: string
    /** One formal sentence under the steps' title. */
    howBody: string
    steps: { title: string; body: string }[]
    /** Read before a step's number, for screen readers ("Step 2"). */
    stepLabel: (n: number) => string
    packagesTitle: string
    packagesBody: string
    start: string
    startFree: string
    /** The About block's name, for screen readers and the header link. */
    aboutTitle: string
    policiesTitle: string
    socialTitle: string
    addressTitle: string
    /** The business address, written for this language. */
    address: string
    contactTitle: string
    contactBody: string
    phone: string
    email: string
    telegram: string
    rights: string
    /** Under the opening: the companies Welambot works with as partners (their names stay as they are). */
    partnersTitle: string
    demoVideo: string
    /** Facebook, written as people write it in this language. */
    platforms: [string]
  }
  legal: { privacy: string; terms: string; refunds: string; updated: (date: string) => string; backHome: string }
  errors: { title: string; body: string; retry: string }
  notFound: { title: string; body: string; backHome: string }
  /** Shown across the site while an admin has closed the app; the admin's message follows it. */
  appClosed: { title: string; body: string }
  formatDate: (date: Date) => string
  /** Day and month, for dates in the current year. */
  formatDay: (date: Date) => string
  /** Day, month and time (24h), for scheduled posts. */
  formatDayTime: (date: Date) => string
}
