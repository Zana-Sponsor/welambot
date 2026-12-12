/*
 * What the API keeps: accounts with a role, their sign-in sessions, the packages and their offers, and a
 * record of who changed what.
 */

/** `user`: a customer. `super_admin`: runs Welambot (prices, offers, accounts). */
export const ROLES = ['user', 'super_admin'] as const
export type Role = (typeof ROLES)[number]

export const USER_STATUSES = ['active', 'suspended'] as const
export type UserStatus = (typeof USER_STATUSES)[number]

export interface User {
  id: string
  /** Lower case. Super admins sign in with it; customers may have none (they sign in with Facebook). */
  email: string | null
  name: string
  role: Role
  status: UserStatus
  /** scrypt hash (see security.ts), or null when the account signs in another way. */
  passwordHash: string | null
  facebookId: string | null
  /** A phone number to reach the customer (set by an admin), or null. */
  phone: string | null
  createdAt: Date
  updatedAt: Date
  lastLoginAt: Date | null
}

export interface Session {
  /** SHA-256 of the token in the cookie: the token itself is never stored. */
  id: string
  userId: string
  createdAt: Date
  /** Hard end, whatever the activity. */
  expiresAt: Date
  lastSeenAt: Date
  ip: string
  userAgent: string
}

/**
 * The packages: the free plan, then one plan with unlimited posts in three lengths (basic: 1 month, pro2: 2
 * months, pro3: 3 months). `pro` (1 month, 150 posts) is no longer sold; it stays for the plans and orders
 * made with it.
 */
export const PACKAGE_IDS = ['free', 'basic', 'pro', 'pro2', 'pro3'] as const
export type PackageId = (typeof PACKAGE_IDS)[number]

export interface Package {
  id: PackageId
  /** Iraqi dinars for the whole package (all its months). */
  price: number
  months: number
  /** How many posts can reply at the same time. */
  postLimit: number
  recommended: boolean
  /**
   * Whether customers can have it: start the free plan, or buy a paid package (an admin turns each on and off;
   * one that is off stays for the plans and orders made with it).
   */
  enabled: boolean
  /** The free plan only: how many days it lasts (set by an admin); null for the paid packages (they use `months`). */
  days: number | null
  /** The offer price, below `price`; null when there is no offer. */
  salePrice: number | null
  /** When the offer ends; null: until it is turned off. */
  saleEndsAt: Date | null
  sort: number
  updatedAt: Date
  /** Who changed it last (a user id), or null for the starting values. */
  updatedBy: string | null
}

export type PackageChanges = Partial<Pick<Package, 'price' | 'months' | 'postLimit' | 'recommended' | 'enabled' | 'days' | 'salePrice' | 'saleEndsAt'>>

export interface AuditEntry {
  id: string
  at: Date
  /** The user who did it, or null for the system (deploy, command line). */
  actorId: string | null
  action: string
  target: string | null
  ip: string | null
  details: Record<string, unknown>
}

export const PLATFORMS = ['facebook', 'instagram'] as const
export type Platform = (typeof PLATFORMS)[number]

export const PAGE_STATUSES = ['active', 'blocked'] as const
export type PageStatus = (typeof PAGE_STATUSES)[number]

/** Where a page's plan came from. */
export type PlanSource = 'order' | 'admin' | 'free' | 'transfer'

/** The plan a page runs on: which package, how many posts, from when until when. */
export interface PagePlan {
  packageId: PackageId
  postLimit: number
  startsAt: Date
  endsAt: Date
  /** The order that paid for it, if any. */
  orderId: string | null
  source: PlanSource
  /**
   * When the app finished the plan after it ended: the page's posts switched off and its owner told. Null while
   * it runs (and for plans saved before this was kept: the next sweep finishes them).
   */
  closedAt: Date | null
  /**
   * The end its owner was told was 5 days away (plan_ending), so it is told once; a plan that ends at another
   * time (renewed, refunded, a new plan) is told again for that end. Absent until then.
   */
  endingNoticeFor?: Date | null
}

/** A Facebook page or Instagram account a customer runs Welambot on. */
export interface Page {
  id: string
  ownerId: string
  platform: Platform
  /** The page's id on Facebook or Instagram, once connected through them. */
  externalId: string | null
  name: string
  url: string | null
  status: PageStatus
  plan: PagePlan | null
  /** When the page's free plan was started (once per page); null: not yet. */
  freeTrialAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/**
 * A Facebook account, or a page, that has had the free plan: kept as a keyed one-way hash (free.ts), never as
 * its id or name. It stays when the account's data is deleted, so the same account or page is not given the
 * free plan a second time, and it is all that stays of it.
 */
export interface FreeMark {
  /** HMAC-SHA256 (hex) of "person:<Facebook id>" or "page:<platform>:<id>" (free.ts). */
  id: string
  /** When it first had the free plan. */
  at: Date
}

export const ORDER_STATUSES = ['pending', 'paid', 'cancelled', 'refunded'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const PAYMENT_METHODS = ['cash', 'transfer', 'fib', 'fastpay', 'zaincash', 'card', 'gift'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** A purchase of a package for a page. Paid orders are the sales. */
export interface Order {
  id: string
  userId: string
  pageId: string
  packageId: PackageId
  months: number
  /** Iraqi dinars. */
  amount: number
  status: OrderStatus
  method: PaymentMethod
  note: string
  createdAt: Date
  updatedAt: Date
  paidAt: Date | null
  /** Who made it: a customer or an admin (user id). */
  createdBy: string | null
  /**
   * The special offer it was ordered with (see SpecialOffer): its price was paid, and its months go on the end
   * of the plan running then. Orders from before special offers have none.
   */
  specialOfferId?: string | null
  /** Paid (or being paid) online with FastPay (see fastpay.ts); orders paid otherwise have none. */
  fastpay?: OrderPayment | null
  /**
   * Who cancelled it (status `cancelled`): its customer, who may still pay it after all (it is paid then: the
   * money came), or an admin (a payment that still comes is left to an admin).
   */
  cancelledBy?: 'customer' | 'admin' | null
}

/** An order's payment with FastPay. */
export interface OrderPayment {
  /**
   * The order's ids at FastPay, one for each time its customer started paying (the newest last): "WB…" on
   * FastPay's page, "WQ…" in its app (see fastpay.ts).
   */
  attempts: string[]
  /** The one that was paid, and FastPay's id for that transaction. */
  paidId: string | null
  transactionId: string | null
  /** The FastPay account that paid (its mobile number, +964…): where a refund goes. */
  payer?: string | null
  /** The newest payment in the app: its QR (the link that opens the app is made from it), shown again for a while. */
  app?: OrderAppPayment | null
  /** Sent back to the payer's FastPay account: FastPay's id for the refund. */
  refundId?: string | null
}

export interface OrderAppPayment {
  /** Its FastPay id (one of the attempts). */
  id: string
  /** The QR's text, and FastPay's picture of it. */
  text: string
  image: string | null
  at: Date
}

/**
 * An offer to one page, used once, by one order for that page. Two kinds:
 *
 *   - An admin's: one package at a special price until a date. It can be used while the page's plan still runs:
 *     its months then go on the end of that plan.
 *   - The weekly offer ("ئۆفەری تایبەت بۆتۆ!", weekly-offers.ts): `percent` off every paid package for 48 hours,
 *     sent by the app itself (`createdBy` 'system') to pages with no plan running.
 *
 * A page has one open offer at a time: sending another replaces it.
 */
export const SPECIAL_OFFER_STATUSES = ['open', 'used', 'cancelled'] as const
export type SpecialOfferStatus = (typeof SPECIAL_OFFER_STATUSES)[number]

export interface SpecialOffer {
  id: string
  pageId: string
  /** The page's owner when it was sent: the customer who was told. */
  userId: string
  /** An admin's offer: its package. The weekly offer: null (it serves every paid package). */
  packageId: PackageId | null
  /** An admin's offer: Iraqi dinars for the whole package, below its price. The weekly offer: null (`percent`). */
  price: number | null
  /** The weekly offer: how much off today's price of every paid package (10 for 10%). An admin's offer: null. */
  percent: number | null
  /** An admin's words to the customer (may be empty). */
  note: string
  /** It can be used until then (an admin's: the end of the day the admin chose; the weekly offer: 48 hours on). */
  endsAt: Date
  status: SpecialOfferStatus
  /** The order that used it (status `used`). */
  orderId: string | null
  /** The notice that told the customer (taken back if the offer is withdrawn). */
  noticeId: string | null
  createdAt: Date
  /** The admin who sent it; 'system' for the weekly offer. */
  createdBy: string
  updatedAt: Date
}

/**
 * What a notice is about. `message`: written by an admin (its title and body). The others are written by the
 * app about one page's plan, and the customer's app words them in the customer's language from `data`.
 */
export const NOTICE_KINDS = ['message', 'plan_active', 'plan_ending', 'order_cancelled', 'plan_ended', 'special_offer', 'weekly_offer'] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

/** The facts a notice from the app is worded from. */
export interface NoticeData {
  packageId?: PackageId
  /** When the plan ends (plan_active, plan_ending); until when the offer lasts (special_offer, weekly_offer). */
  endsAt?: string
  /** The special price (special_offer), and the admin's words with it (may be empty). */
  price?: number
  note?: string
  /** How much off every paid package (weekly_offer: 10 for 10%). */
  percent?: number
  /** How many posts stopped answering (plan_ended). */
  posts?: number
  /** Whole days left when it was sent (plan_ending: 5, or fewer if the server was off when the plan got there). */
  days?: number
  /** The page's name when the notice was made (shown if the page is no longer in the customer's list). */
  pageName?: string
}

/** The languages a push notification is worded in: the app's own, as it was on the device. */
export const PUSH_LANGS = ['ckb', 'ar', 'en'] as const
export type PushLang = (typeof PUSH_LANGS)[number]

/**
 * A browser that asked for notifications on a signed-in device (Web Push): the plan's notices (active, 5 days
 * left, ended) and the weekly offer reach it as notifications. It belongs to that device's session: once the device signs out, or
 * its session ends, nothing more is sent to it (and it is forgotten).
 */
export interface PushSubscription {
  /** The push service's address for this browser (its id). */
  endpoint: string
  userId: string
  sessionId: string
  /** The browser's keys for encrypting what is sent to it (base64url). */
  p256dh: string
  auth: string
  /** The app's language on the device, for the notification's words. */
  lang: PushLang
  createdAt: Date
  updatedAt: Date
}

/** The key pair this server signs its push messages with (VAPID, P-256): made once, kept with the data. */
export interface PushKeys {
  /** The public key as browsers take it (the uncompressed point, base64url). */
  publicKey: string
  /** The private key (PKCS #8, PEM). */
  privateKey: string
  createdAt: Date
}

/** A message to every customer, or to one. */
export interface Notice {
  id: string
  audience: 'all' | 'user'
  userId: string | null
  kind: NoticeKind
  /** The page it is about (the app's own notices), or null. */
  pageId: string | null
  data: NoticeData
  /** An admin's words; for the app's own notices, a Kurdish line for an app too old to word them itself. */
  title: string
  body: string
  createdAt: Date
  /** The admin who wrote it, or 'system' for the app's own notices. */
  createdBy: string
}

/** The customer app's screens an admin can pause on their own (while one is being worked on). */
export const PAUSABLE_SCREENS = ['home', 'posts', 'reels', 'templates', 'plans', 'stats', 'profile'] as const
export type PausableScreen = (typeof PAUSABLE_SCREENS)[number]

/** A paused screen: customers see a maintenance page in its place, with the admin's message if there is one. */
export interface PausedScreen {
  screen: PausableScreen
  message: string
  /** When the admin expects the screen back (shown to customers while it is still ahead); null when not set. */
  until: Date | null
}

/** Whether customers can use Welambot now; when closed, the message they see. Screens can be paused alone. */
export interface AppSettings {
  open: boolean
  message: string
  /** Screens paused while the rest of the app works (none by default). */
  paused: PausedScreen[]
  /**
   * Whether every customer is offered to connect Instagram accounts. Off until an admin turns it on (once Meta
   * has approved the Instagram permissions, only people with a role on the Meta app can connect before); a
   * customer with an Instagram account already connected can always connect it again.
   */
  instagram: boolean
  /**
   * Whether the weekly offer goes out (weekly-offers.ts): on unless an admin turns it off; it stops new offers
   * only (the ones already sent last their 48 hours).
   */
  weeklyOffers: boolean
  updatedAt: Date
  updatedBy: string | null
}

/** A page's answered comments on one day (Erbil time) and one post, counted for its statistics. */
export interface ReplyStatRow {
  /** 2026-11-28 */
  day: string
  postId: string
  /** Comments Welambot took on (the page's own are not counted). */
  comments: number
  replied: number
  liked: number
  messaged: number
  /** The template had a private message, and Facebook did not deliver it (a Page, or the person's settings). */
  notMessaged: number
  /** Comments that asked each of the template's questions (by question key: the kind, or custom:<id>). */
  topics: Record<string, number>
}

export const EVENT_KINDS = ['error', 'activity', 'security'] as const
export type EventKind = (typeof EVENT_KINDS)[number]

/** A log entry: a server error, something a customer did, or a security event (refused, rate limited). */
export interface LogEvent {
  id: string
  at: Date
  kind: EventKind
  action: string
  userId: string | null
  ip: string | null
  path: string | null
  status: number | null
  message: string | null
  requestId: string | null
  details: Record<string, unknown>
}


/*
 * Facebook: how a page reaches Facebook, the reply templates, each post's reply settings, and the comments
 * being answered.
 */

/**
 * A page's (or an Instagram account's) connection to Meta. The token is kept sealed (AES-256-GCM, see
 * fbkit.ts): a Facebook page's token, or for Instagram the token its business gave the app (Unified Login).
 */
export interface PageLink {
  pageId: string
  /** The sealed token; null once Meta says it no longer works (the page must be connected again). */
  token: string | null
  /** Who connected it last: the Facebook account (app-scoped id), or for Instagram the business's integration user. */
  connectedBy: string
  /**
   * What the connection may do. Facebook: the person's tasks on the page (MODERATE to reply and like,
   * MESSAGING for private messages). Instagram: the permissions the business granted (instagram_manage_comments
   * to reply, instagram_manage_messages for private messages, instagram_manage_engagement to like).
   */
  tasks: string[]
  /** The page sends its comments to the app. */
  subscribed: boolean
  /** The notifications it sends: 'feed' or 'comments', 'messages' (a tap on a quick reply) and 'messaging_postbacks' (a tap on a card's button). */
  fields: string[]
  /**
   * Why it does not work fully: 'token_gone', 'not_subscribed', 'no_moderate' (Facebook), 'no_comments'
   * (Instagram without the comments permission); null when it does.
   */
  problem: string | null
  updatedAt: Date
}

/** The most pictures a private message can offer. */
export const TEMPLATE_IMAGES_MAX = 5

/**
 * What a private message carried before blocks (`dmSend`): its text, its pictures (after a tap on its button),
 * or both. Kept to read templates saved that way, and to accept an app tab opened before the update.
 */
export const REPLY_SENDS = ['text', 'images', 'both'] as const
export type ReplySend = (typeof REPLY_SENDS)[number]

/**
 * The blocks a template's private message is made of, in the order the buyer gets them (each kind once): the
 * text, one voice recording, and the pictures of the post. The first block is the one message Meta allows before
 * the buyer answers; the others follow the buyer's first tap or reply.
 */
export const REPLY_BLOCKS = ['text', 'voice', 'images'] as const
export type ReplyBlock = (typeof REPLY_BLOCKS)[number]
/** The answers to a question are made of the same blocks. */
export const TOPIC_BLOCKS = ['text', 'voice', 'images'] as const
export type TopicBlock = (typeof TOPIC_BLOCKS)[number]

/** A voice recording of the owner: Media ids (WAV), the Arabic one for Arabic buyers (optional), and its length. */
export interface TemplateVoice {
  media: string
  mediaAr: string | null
  /** Whole seconds, rounded up, as the recording's file says (the server reads it from the file). */
  seconds: number
}

/** A headline (the pictures' card title): Messenger's 80 characters. */
export const HEADLINE_MAX = 80

/** The questions a template can answer by their words (paid plans), and the most it answers. */
export const TOPIC_KINDS = ['price', 'address', 'delivery', 'phone', 'hours', 'size', 'custom'] as const
export type TopicKind = (typeof TOPIC_KINDS)[number]
export const TOPICS_MAX = 10

/**
 * A question a template answers when a comment has one of its words: a reply under the comment and a private
 * message, each in Kurdish and (optionally) Arabic, for a commenter who wrote in Arabic.
 */
export interface TemplateTopic {
  /** `t_` + 8 hex: stays the same while the question is kept (its statistics follow it). */
  id: string
  kind: TopicKind
  /** The owner's name for a custom question (the app names the others). */
  name: string
  words: string[]
  /** Replies under the comment (one at random); the Arabic ones are used for Arabic when there are any. */
  replies: string[]
  repliesAr: string[]
  /** What the private message is made of, in order: the text, a voice recording, pictures. */
  blocks: TopicBlock[]
  message: string
  messageAr: string
  voice: TemplateVoice | null
  /** Media ids (at most TEMPLATE_IMAGES_MAX), sent after the buyer's first tap. */
  images: string[]
}

/** Reply texts and what goes with them; one text is picked at random for each comment. */
export interface Template {
  id: string
  ownerId: string
  name: string
  replies: string[]
  /** The same in Arabic, for a commenter who wrote in Arabic (none: the replies above). */
  repliesAr: string[]
  /** The commenter is mentioned at the start of the reply. */
  tag: boolean
  /** A private message goes to the commenter as well. */
  dm: boolean
  /** The text block's text, in Kurdish and (for Arabic buyers) in Arabic. */
  dmText: string
  dmTextAr: string
  /**
   * What the private message is made of, in the order the buyer gets it (at least one while `dm` is on). Meta
   * allows one message per comment, so the first block is that message and the others follow the buyer's first
   * tap or reply. Templates saved before blocks are read as blocks (answers.ts: withParts).
   */
  blocks: ReplyBlock[]
  /** The title of the first message's card when the first block is pictures (empty: the text's first line). */
  headline: string
  /** The words on the button that brings the other blocks (at most 20 characters; empty: the app's own words). */
  moreButton: string
  /** The voice block's recording; null: none. */
  voice: TemplateVoice | null
  /** The pictures block's pictures (Media ids, at most TEMPLATE_IMAGES_MAX). */
  images: string[]
  /** Questions answered by their words (paid plans); a comment without any gets the replies above. */
  topics: TemplateTopic[]
  createdAt: Date
  updatedAt: Date
}

export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'audio/wav'] as const
export type MediaType = (typeof MEDIA_TYPES)[number]

/**
 * A picture or a voice recording a customer uploaded for a template's private message. Served at a public
 * address that cannot be guessed (its id), so Facebook and Instagram can fetch it when they deliver it.
 */
export interface Media {
  /** Random, with the file's extension: `Q2x…9k.jpg`, `….png` or (a voice recording) `….wav`. */
  id: string
  ownerId: string
  type: MediaType
  size: number
  /** A picture's sides in pixels; 0 for a recording. */
  width: number
  height: number
  /** A recording's length in whole seconds (rounded up); 0 for a picture. */
  seconds: number
  data: Buffer
  createdAt: Date
}

export const REPLY_OFFER_STATUSES = ['pending', 'sending', 'sent', 'failed'] as const
export type ReplyOfferStatus = (typeof REPLY_OFFER_STATUSES)[number]

/**
 * What the buyer gets after the first tap, as the message was when it went (a later edit of the template
 * changes nothing here): the blocks in order, their text for this buyer's language, the voice and pictures
 * (Media ids).
 */
export interface OfferRest {
  blocks: ReplyBlock[]
  text: string
  voice: string | null
  images: string[]
}

/**
 * The first message of a private reply, waiting for the person to tap its button (it names its offer:
 * `WB_MORE:` + id). The first tap sends the other blocks, once. Offers made before blocks hold only pictures
 * (`rest` is null, `WB_IMG:` + id): their first tap sends them, as it always did.
 */
export interface ReplyOffer {
  /** `io_` + 24 hex. */
  id: string
  pageId: string
  platform: 'facebook' | 'instagram'
  /** The commenter as the private reply's answer named them (page- or Instagram-scoped id); '' when Meta did not say. */
  recipientId: string
  /** The comment it answered (the reply job's id). */
  commentId: string
  postId: string
  /** The buyer's language: Arabic when the comment was written in it (paid plans). */
  lang: 'ckb' | 'ar'
  templateId: string
  /** The blocks that follow the first tap (null: an old offer, pictures only). */
  rest: OfferRest | null
  /** An old offer's pictures (Media ids); [] for the ones with `rest`. */
  images: string[]
  status: ReplyOfferStatus
  attempts: number
  error: string | null
  /** How many messages of the sequence have gone (a retry goes on from there). */
  progress: number
  /** When the first tap took the other blocks for sending (once: null until then). */
  restSentAt: Date | null
  createdAt: Date
  updatedAt: Date
  sentAt: Date | null
  /** 7 days after the comment, when Meta's private reply window ends; null: an old offer (it lives until it is deleted). */
  expiresAt: Date | null
}

/** A post's three settings, each saved on its own: replying, liking comments, the template. */
export const POST_SWITCHES = ['active', 'autoLike', 'templateId'] as const
export type PostSwitch = (typeof POST_SWITCHES)[number]
/** How many times each setting has changed. */
export type PostVersions = Record<PostSwitch, number>

/**
 * Why Welambot (not the post's owner) turned a post's replies off, shown on the post until they are turned on
 * again: the page's plan ended, the post's template was deleted, the page has no plan.
 */
export const POST_OFF_REASONS = ['plan_ended', 'template_deleted', 'no_plan'] as const
export type PostOffReason = (typeof POST_OFF_REASONS)[number]

/**
 * Who or what changed a post's setting, for the log: its owner in the app (one post, or all of a page's at once),
 * the owner deleting its template or moving the plan away, the plans that end, the check for pages with no plan, an
 * admin removing the plan or refunding it.
 */
export type PostChangeSource = 'customer' | 'all_off' | 'template_deleted' | 'plan_transferred' | 'plan_ended' | 'no_plan' | 'plan_removed' | 'plan_refunded'

/** How one post or reel answers its comments. */
export interface PostSetting {
  /** `${pageId}:${postId}` */
  id: string
  pageId: string
  /** Facebook's id for the post, `{page id}_{post id}` (the one comment notifications carry). */
  postId: string
  active: boolean
  autoLike: boolean
  templateId: string | null
  /** When it was last turned on: the earliest ones keep replying if a smaller plan leaves fewer places. */
  activatedAt: Date | null
  /** The post as it was last seen, so it still shows once it is no longer among the latest. */
  caption: string
  image: string | null
  link: string | null
  reel: boolean
  postedAt: Date | null
  updatedAt: Date
  /**
   * How many times each setting has changed (missing, as in records saved before: 0). The app sends the one it
   * knows with each change, so a setting changed meanwhile (on another device, by a plan that ended) is never
   * overwritten by an older view of it.
   */
  versions?: Partial<PostVersions>
  /** Why Welambot turned its replies off, until they are turned on again (missing or null: no reason to show). */
  offReason?: PostOffReason | null
}

export const REPLY_JOB_STATUSES = ['pending', 'done', 'failed'] as const
export type ReplyJobStatus = (typeof REPLY_JOB_STATUSES)[number]

/**
 * A comment being answered. One per comment, so a notification sent twice is answered once. (Facebook's
 * comment ids hold an underscore, Instagram's are digits only: the two never meet.)
 */
export interface ReplyJob {
  /** The comment's id on Facebook or Instagram. */
  id: string
  pageId: string
  postId: string
  /** The commenter's page-scoped id, for the mention; cleared once the job is over. */
  fromId: string | null
  /** Instagram: the commenter's username, for the mention (Instagram mentions by name); cleared once the job is over. */
  fromName: string | null
  status: ReplyJobStatus
  attempts: number
  replied: boolean
  liked: boolean
  messaged: boolean
  /**
   * What the comment asked, read from its words when it came in (the words themselves are not kept): the
   * template's questions (their keys: the kind, or `c:` + a custom question's id), counted in the statistics.
   * Jobs kept before questions came have none.
   */
  topics?: string[]
  /** The language to answer in (the comment's): Kurdish, or Arabic when it was written in Arabic. */
  lang?: 'ckb' | 'ar'
  error: string | null
  createdAt: Date
  updatedAt: Date
}
