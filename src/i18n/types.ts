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
    facebookAccount: string
    /** Opens Telegram straight away. */
    support: string
    supportHint: string
  }
  pages: { title: string; add: string; switched: (name: string) => string; current: string }
  notifications: {
    title: string
    open: N
    markAllRead: string
    empty: string
    planEnding: (page: string, days: number) => string
    newReplies: (count: number, page: string) => string
    newDevice: string
    minutesAgo: N
    hoursAgo: N
    unread: string
  }
  plan: {
    title: string
    active: string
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
    expiredText: string
  }
  packages: Record<'free' | 'basic' | 'pro' | 'pro3', string> & {
    postLimit: N
    features: string[]
    /** Heading for the features every package has. */
    includes: string
    freeNote: string
    recommended: string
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
    template: (name: string) => string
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
    autoLikeOn: string
    autoLikeOff: string
  }
  media: {
    usage: (used: string, limit: string) => string
    all: string
    active: string
    scheduled: string
    inactive: string
    searchPosts: string
    searchReels: string
    emptyPosts: string
    emptyReels: string
    noResults: string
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
  summary: { replies: N; tag: string; dm: string; images: N; usedBy: N }
  templates: { title: string; new: string; empty: string; emptyHint: string }
  editor: {
    newTitle: string
    editTitle: string
    name: string
    namePlaceholder: string
    replies: string
    repliesHint: string
    replyPlaceholder: N
    addReply: string
    removeReply: N
    count: (n: number, max: number) => string
    optionsTitle: string
    tag: string
    tagHint: string
    dm: string
    dmHint: string
    dmPlaceholder: string
    images: string
    imagesHint: N
    addImages: string
    removeImage: N
    errors: {
      name: string
      reply: string
      dm: string
      images: string
      imageSize: string
      imageType: string
      tooMany: N
    }
    notFound: string
    preview: string
    previewHint: string
    /** A sample commenter for the preview, with a name common in this language. */
    sampleName: string
    sampleComment: string
    previewEmpty: string
    previewDm: (name: string) => string
  }
  plans: {
    title: string
    packagesTab: string
    historyTab: string
    current: (page: string) => string
    choose: string
    /** The button under the package list that opens the order summary. */
    next: string
    /** While a plan runs nothing can be bought: the note in place of the packages. */
    runningTitle: string
    runningBody: (date: string) => string
    /** The period after a price, as in "15,000 IQD/month": the word for one month. */
    month: string
    historyEmpty: string
    paid: string
  }
  checkout: {
    title: string
    package: string
    page: string
    duration: string
    limit: string
    /** The last row of the summary: what is paid. */
    price: string
    note: string
    pay: string
    /** On the pay button while the payment goes through. */
    paying: string
    success: string
    successBody: (page: string, date: string) => string
  }
  /** The admin console at /admin (its own words are in screens/admin/text.ts); the sign-in and the price editor. */
  admin: {
    title: string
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
    recommended: string
    offer: string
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
  profile: {
    title: string
    reconnect: string
    settings: string
    language: string
    theme: string
    themes: { light: string; dark: string; system: string }
    transferTitle: string
    transferBody: string
    transferButton: string
    freeNotTransferable: string
    noPaidPlan: string
    deactivateTitle: string
    deactivateBody: (count: number, page: string) => string
    deactivateButton: string
    logout: string
  }
  transfer: {
    title: string
    from: string
    choose: string
    hasPlan: string
    summary: (days: number, page: string) => string
    warning: (page: string) => string
    confirm: string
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
  /** What Welambot did for the page (the Statistics screen). */
  stats: {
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
  /** A screen an admin paused while it is worked on. */
  paused: {
    title: string
    body: (section: string) => string
    home: string
    support: string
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
