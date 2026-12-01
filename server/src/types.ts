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
 * An offer an admin sends one page: a package at a special price until a date, used once, by an order of that
 * package for that page. It can be used while the page's plan still runs: its months then go on the end of
 * that plan. Sending another to the page replaces it.
 */
export const SPECIAL_OFFER_STATUSES = ['open', 'used', 'cancelled'] as const
export type SpecialOfferStatus = (typeof SPECIAL_OFFER_STATUSES)[number]

export interface SpecialOffer {
  id: string
  pageId: string
  /** The page's owner when it was sent: the customer who was told. */
  userId: string
  packageId: PackageId
  /** Iraqi dinars for the whole package, below its price. */
  price: number
  /** An admin's words to the customer (may be empty). */
  note: string
  /** It can be used until then (the end of the day the admin chose). */
  endsAt: Date
  status: SpecialOfferStatus
  /** The order that used it (status `used`). */
  orderId: string | null
  /** The notice that told the customer (taken back if the offer is withdrawn). */
  noticeId: string | null
  createdAt: Date
  /** The admin who sent it. */
  createdBy: string
  updatedAt: Date
}

/**
 * What a notice is about. `message`: written by an admin (its title and body). The others are written by the
 * app about one page (its plan, or a buyer's new order: `shop_order`), and the customer's app words them in the
 * customer's language from `data`.
 */
export const NOTICE_KINDS = ['message', 'plan_active', 'order_cancelled', 'plan_ended', 'special_offer', 'shop_order'] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

/** The facts a notice from the app is worded from. */
export interface NoticeData {
  packageId?: PackageId
  /** When the plan ends (plan_active); until when the offer lasts (special_offer). */
  endsAt?: string
  /** The special price (special_offer), and the admin's words with it (may be empty). */
  price?: number
  note?: string
  /** How many posts stopped answering (plan_ended). */
  posts?: number
  /** The page's name when the notice was made (shown if the page is no longer in the customer's list). */
  pageName?: string
  /** A buyer's new order (shop_order): which, its code, what, and the buyer's first name. */
  orderId?: string
  code?: string
  product?: string
  buyer?: string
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
  /** Comments that asked to order (the order form went in a private message). */
  orders: number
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
  /** The notifications it sends: 'feed' or 'comments', and 'messages' (a tap on a private message's button). */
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

/** What a private message carries: its text, its pictures (after a tap on its button), or both. */
export const REPLY_SENDS = ['text', 'images', 'both'] as const
export type ReplySend = (typeof REPLY_SENDS)[number]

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
  send: ReplySend
  message: string
  messageAr: string
  /** Media ids (at most TEMPLATE_IMAGES_MAX), sent when the person taps the message's button. */
  images: string[]
}

/** What a shop sells, for the questions its order form asks (each kind has its own, the owner can change them). */
export const ORDER_CATEGORIES = [
  'clothing',
  'shoes',
  'kids',
  'bags',
  'accessories',
  'jewelry',
  'perfume',
  'beauty',
  'cleaning',
  'food',
  'sweets',
  'meals',
  'electronics',
  'phones',
  'home',
  'furniture',
  'books',
  'health',
  'sports',
  'car',
  'flowers',
  'pets',
  'other',
] as const
export type OrderCategory = (typeof ORDER_CATEGORIES)[number]
/**
 * Questions an order form may ask after the phone number, the city and the address (always asked), in the
 * order Messenger asks them: what is ordered first (model, size, age, colour, flavour, weight, how many), then
 * when it is wanted, words to write on it (a cake, a card), and a note.
 */
export const ORDER_FIELDS = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'quantity', 'date', 'message', 'notes'] as const
export type OrderField = (typeof ORDER_FIELDS)[number]
/** The questions answered by a choice (the form's buttons, or words the buyer types), and their lists' names. */
export const CHOICE_FIELDS = ['model', 'size', 'age', 'color', 'flavor', 'weight', 'date'] as const
export type ChoiceField = (typeof CHOICE_FIELDS)[number]
export const CHOICE_LISTS = {
  model: 'models',
  size: 'sizes',
  age: 'ages',
  color: 'colors',
  flavor: 'flavors',
  weight: 'weights',
  date: 'dates',
} as const satisfies Record<ChoiceField, string>
export type ChoiceList = (typeof CHOICE_LISTS)[ChoiceField]

/**
 * The order form a template sends (Facebook pages on a paid plan): when a comment has one of its words, the
 * private message offers it, and Messenger asks the buyer's details one by one; confirmed, it is the page's order.
 */
export interface TemplateOrderForm {
  on: boolean
  category: OrderCategory
  words: string[]
  /** What is ordered and its price, as the buyer and the owner see them. */
  product: string
  price: string
  fields: OrderField[]
  /** The answers offered as buttons (a buyer may still type another); cities: where the shop delivers. */
  models: string[]
  sizes: string[]
  ages: string[]
  colors: string[]
  flavors: string[]
  weights: string[]
  dates: string[]
  cities: string[]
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
  dmText: string
  dmTextAr: string
  /** What the private message carries (pictures need a button, so they go after a tap). */
  dmSend: ReplySend
  /**
   * Pictures (Media ids, at most TEMPLATE_IMAGES_MAX) offered in the private message: Meta allows one message
   * per comment, so the message carries a button, and the pictures go when the person taps it.
   */
  images: string[]
  /** The button's words (at most 20 characters); empty when there are no pictures. */
  imageButton: string
  /** Questions answered by their words (paid plans); a comment without any gets the replies above. */
  topics: TemplateTopic[]
  /** The order form (paid plans, Facebook); null: none. */
  order: TemplateOrderForm | null
  createdAt: Date
  updatedAt: Date
}

export const MEDIA_TYPES = ['image/jpeg', 'image/png'] as const
export type MediaType = (typeof MEDIA_TYPES)[number]

/**
 * A picture a customer uploaded for a template's private message. Served at a public address that cannot be
 * guessed (its id), so Facebook and Instagram can fetch it when they deliver it.
 */
export interface Media {
  /** Random, with the file's extension: `Q2x…9k.jpg`. */
  id: string
  ownerId: string
  type: MediaType
  size: number
  width: number
  height: number
  data: Buffer
  createdAt: Date
}

export const IMAGE_OFFER_STATUSES = ['pending', 'sending', 'sent', 'failed'] as const
export type ImageOfferStatus = (typeof IMAGE_OFFER_STATUSES)[number]

/** The pictures a private message offered, waiting for the person to tap its button. */
export interface ImageOffer {
  /** Random; the button carries it back (`WB_IMG:` + id). */
  id: string
  pageId: string
  /** The commenter as the private reply's answer named them (page- or Instagram-scoped id). */
  recipientId: string
  /** The comment it answered (the reply job's id). */
  commentId: string
  /** The template's pictures when the message went (Media ids). */
  images: string[]
  status: ImageOfferStatus
  attempts: number
  error: string | null
  createdAt: Date
  updatedAt: Date
  sentAt: Date | null
}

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
   * template's questions (their keys: the kind, or `c:` + a custom question's id) and whether it asked to order;
   * both counted in the statistics. Jobs kept before questions came have neither.
   */
  topics?: string[]
  order?: boolean
  /** The language to answer in (the comment's): Kurdish, or Arabic when it was written in Arabic. */
  lang?: 'ckb' | 'ar'
  error: string | null
  createdAt: Date
  updatedAt: Date
}

/**
 * An order form's button, waiting for the buyer to tap it (it carries `WB_ORD:` + the offer's id, in the private
 * reply to their comment: only they see it). A month later it is gone.
 */
export interface OrderOffer {
  /** `oo_` + 24 hex. */
  id: string
  pageId: string
  postId: string
  templateId: string
  /** The commenter's name on Facebook, as the comment's notification gave it ('' when it did not). */
  buyerName: string
  commentId: string
  lang: 'ckb' | 'ar'
  /** pending: not tapped yet; started: its order is under way (a second tap starts nothing). */
  status: 'pending' | 'started'
  createdAt: Date
}

/** An order's life: being filled in Messenger, then the owner's steps with it. */
export const SHOP_ORDER_STATUSES = ['incomplete', 'received', 'approved', 'rejected', 'shipped', 'delivered', 'cancelled'] as const
export type ShopOrderStatus = (typeof SHOP_ORDER_STATUSES)[number]
/** The questions of an order's conversation, in the order they are asked; confirm: the summary. */
export const ORDER_STEPS = ['phone', 'city', 'address', ...ORDER_FIELDS, 'confirm'] as const
export type OrderStep = (typeof ORDER_STEPS)[number]

/** A message for the buyer that waits until Messenger lets the page write again (the buyer writes to it). */
export interface PendingNotice {
  status: ShopOrderStatus
  /** The receipt's picture to send with it (shop_receipts), or null. */
  receiptId: string | null
  at: Date
}

/** A receipt's picture made in the owner's app, kept until Messenger has it (or, waiting, a week). */
export interface ShopReceipt {
  /** Random (unguessable: its address is public, for Meta to fetch it) + `.png`. */
  id: string
  orderId: string
  ownerId: string
  data: Buffer
  size: number
  createdAt: Date
  /** When it goes by itself: a week while it waits; an hour once Messenger has it. */
  expiresAt: Date
}

/**
 * An order a buyer placed through a page's order form in Messenger. The buyer's details are for the page's
 * owner (and Welambot's admins) only, and leave with the order when the owner deletes it.
 */
export interface ShopOrder {
  /** `so_` + 24 hex. */
  id: string
  /** The order's short code for people (6 letters and digits, random, unique): the buyer's and the owner's. */
  code: string
  ownerId: string
  pageId: string
  postId: string
  templateId: string
  /** The buyer: Messenger's page-scoped id (to answer in the conversation) and their name on Facebook. */
  buyerId: string
  buyerName: string
  lang: 'ckb' | 'ar'
  category: OrderCategory
  product: string
  price: string
  phone: string | null
  city: string | null
  address: string | null
  model: string | null
  size: string | null
  age: string | null
  color: string | null
  flavor: string | null
  weight: string | null
  quantity: number | null
  /** When the buyer wants it (their words: a day, a time). */
  date: string | null
  /** Words to write on it (a cake, a card). */
  message: string | null
  notes: string | null
  status: ShopOrderStatus
  /** Messages about it waiting for Messenger's 24 hours to open again (oldest first). */
  pending: PendingNotice[]
  /** The questions asked, fixed when the form started; the one waiting for an answer (null once it ended). */
  steps: OrderStep[]
  step: OrderStep | null
  /** The last message of the buyer's this order took (Meta may send one twice). */
  lastMessageId: string | null
  /** When the buyer last wrote: the page may answer for 24 hours after it. */
  lastBuyerAt: Date
  /** When the buyer confirmed it. */
  placedAt: Date | null
  createdAt: Date
  updatedAt: Date
}
