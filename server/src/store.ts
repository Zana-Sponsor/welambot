import type {
  AppSettings,
  AuditEntry,
  EventKind,
  ReplyOffer,
  LogEvent,
  Media,
  Notice,
  NoticeKind,
  Order,
  OrderOffer,
  OrderPayment,
  OrderStatus,
  Package,
  PackageChanges,
  PackageId,
  Page,
  PageLink,
  PagePlan,
  PageStatus,
  PaymentMethod,
  Platform,
  PostSetting,
  PushKeys,
  PushSubscription,
  ReplyJob,
  ReplyStatRow,
  Role,
  Session,
  ShopOrder,
  ShopOrderStatus,
  ShopReceipt,
  SpecialOffer,
  SpecialOfferStatus,
  Template,
  User,
  UserStatus,
} from './types.ts'
import { withParts } from './answers.ts'
import { erbilDay } from './time.ts'

/*
 * Where the API keeps its data. The server uses MongoDB (mongo.ts); the tests use the in-memory store below,
 * which behaves the same way, so every rule is tested without a database.
 */

export interface UserPatch {
  name?: string
  role?: Role
  status?: UserStatus
  passwordHash?: string | null
  lastLoginAt?: Date
  phone?: string | null
}

export interface UserQuery {
  limit: number
  /** Only accounts made before then (the next page of a list). */
  before?: Date
  /** Part of the e-mail, name or phone, any case. */
  q?: string
  role?: Role
  status?: UserStatus
}

export type PlanState = 'active' | 'expired' | 'none'

export interface PagePatch {
  ownerId?: string
  name?: string
  url?: string | null
  status?: PageStatus
  plan?: PagePlan | null
  freeTrialAt?: Date | null
}

export interface PageQuery {
  limit: number
  before?: Date
  q?: string
  ownerId?: string
  status?: PageStatus
  plan?: PlanState
  platform?: Platform
  /** What "active" and "expired" are measured against. */
  now: Date
}

export type ReplyJobPatch = Partial<Pick<ReplyJob, 'status' | 'attempts' | 'replied' | 'liked' | 'messaged' | 'error' | 'fromId' | 'fromName'>>

export type ReplyOfferPatch = Partial<Pick<ReplyOffer, 'status' | 'attempts' | 'error' | 'sentAt' | 'progress' | 'recipientId'>>

export type ShopOrderPatch = Partial<
  Pick<
    ShopOrder,
    | 'phone'
    | 'city'
    | 'address'
    | 'model'
    | 'size'
    | 'age'
    | 'color'
    | 'flavor'
    | 'weight'
    | 'quantity'
    | 'date'
    | 'message'
    | 'notes'
    | 'status'
    | 'pending'
    | 'step'
    | 'lastMessageId'
    | 'lastBuyerAt'
    | 'placedAt'
  >
>

export interface ShopOrderQuery {
  limit: number
  /** Started before (the list's next page). */
  before?: Date
  ownerId?: string
  pageId?: string
  /** One status; 'placed': every order the buyer sent (all but those still being filled). */
  status?: ShopOrderStatus | 'placed'
}

export interface OrderPatch {
  status?: OrderStatus
  paidAt?: Date | null
  note?: string
  method?: PaymentMethod
  fastpay?: OrderPayment
  cancelledBy?: 'customer' | 'admin' | null
}

export type SpecialOfferPatch = Partial<Pick<SpecialOffer, 'status' | 'orderId'>>

export interface OrderQuery {
  limit: number
  before?: Date
  status?: OrderStatus
  userId?: string
  pageId?: string
}

export interface Store {
  /** Whether the database answers. */
  ping(): Promise<boolean>
  close(): Promise<void>

  findUserById(id: string): Promise<User | null>
  findUserByEmail(email: string): Promise<User | null>
  /** The accounts with these ids (in no particular order; unknown ids are left out). */
  findUsersByIds(ids: readonly string[]): Promise<User[]>
  /** Throws ConflictError when the e-mail is taken. */
  createUser(user: User): Promise<void>
  updateUser(id: string, patch: UserPatch, now: Date): Promise<User | null>
  /** Newest first. */
  listUsers(query: UserQuery): Promise<User[]>
  countUsers(filter: { role?: Role; status?: UserStatus }): Promise<number>
  countActiveSuperAdmins(): Promise<number>

  createSession(session: Session): Promise<void>
  findSession(id: string): Promise<Session | null>
  touchSession(id: string, at: Date): Promise<void>
  deleteSession(id: string): Promise<void>
  /** Signs the user out everywhere (except the session `exceptId`). Returns how many sessions ended. */
  deleteUserSessions(userId: string, exceptId?: string): Promise<number>
  /** An account's signed-in devices, most recently seen first. */
  listUserSessions(userId: string): Promise<Session[]>

  /** Ordered by `sort`. */
  listPackages(): Promise<Package[]>
  findPackage(id: PackageId): Promise<Package | null>
  updatePackage(id: PackageId, changes: PackageChanges, by: string, now: Date): Promise<Package | null>
  /** Takes "recommended" off every package except `exceptId`. */
  clearRecommended(exceptId: PackageId, by: string, now: Date): Promise<void>

  createPage(page: Page): Promise<void>
  findPage(id: string): Promise<Page | null>
  findPagesByIds(ids: readonly string[]): Promise<Page[]>
  updatePage(id: string, patch: PagePatch, now: Date): Promise<Page | null>
  /** Newest first. */
  listPages(query: PageQuery): Promise<Page[]>
  countPages(filter: { status?: PageStatus; plan?: PlanState; now: Date }): Promise<number>
  /** Pages whose plan has ended and was not finished yet (see PagePlan.closedAt), oldest end first. */
  listEndedPlans(now: Date, limit: number): Promise<Page[]>
  /**
   * Pages whose running plan ends after `after` and by `until`, whose owner was not yet told of that end (see
   * PagePlan.endingNoticeFor), soonest end first.
   */
  listEndingPlans(after: Date, until: Date, limit: number): Promise<Page[]>

  createOrder(order: Order): Promise<void>
  findOrder(id: string): Promise<Order | null>
  /** With `whenStatus`: only while the order still has that status (null otherwise), so a change applies once. */
  updateOrder(id: string, patch: OrderPatch, now: Date, whenStatus?: OrderStatus): Promise<Order | null>
  /** The order one of whose FastPay ids this is (see OrderPayment), or null. */
  findOrderByFastpayId(fastpayId: string): Promise<Order | null>
  /**
   * Orders tried with FastPay and not paid (still waiting, or cancelled by their customer: a payment may still
   * come, from the app left open or an old QR) that changed since `since` (newest first), to check on.
   */
  listWaitingFastpayOrders(since: Date, limit: number): Promise<Order[]>
  /** Newest first. */
  listOrders(query: OrderQuery): Promise<Order[]>
  countOrders(filter: { status?: OrderStatus }): Promise<number>
  /** Paid orders paid at or after `from`, oldest first. */
  paidOrdersSince(from: Date): Promise<Order[]>
  /** All paid orders ever: how many, how much. */
  salesTotal(): Promise<{ count: number; amount: number }>

  // Special offers to one page (see types.ts)
  createSpecialOffer(offer: SpecialOffer): Promise<void>
  findSpecialOffer(id: string): Promise<SpecialOffer | null>
  /** The open offers of these pages, the newest of each (whether or not their time has passed). */
  openSpecialOffers(pageIds: readonly string[]): Promise<SpecialOffer[]>
  /** With `whenStatus`: only while the offer still has that status (null otherwise), so a use or a withdrawal applies once. */
  updateSpecialOffer(id: string, patch: SpecialOfferPatch, now: Date, whenStatus?: SpecialOfferStatus): Promise<SpecialOffer | null>

  createNotice(notice: Notice): Promise<void>
  /** Newest first. With `userId`: the notices that customer sees (to everyone, and to them). */
  /** Newest first; `notKind`: all but that kind (a customer's list keeps new orders apart from the rest). */
  listNotices(query: { limit: number; before?: Date; userId?: string; kind?: NoticeKind; notKind?: NoticeKind }): Promise<Notice[]>
  /** A customer's own notices: those about one of their buyers' orders, or all of one kind. */
  deleteNotices(query: { userId: string; orderId?: string; kind?: NoticeKind }): Promise<number>
  /** Whether there was such a notice. */
  deleteNotice(id: string): Promise<boolean>

  getAppSettings(): Promise<AppSettings>
  saveAppSettings(settings: AppSettings): Promise<void>

  // Notifications on customers' devices (see types.ts)
  /** Adds the browser's subscription, or replaces the one with its endpoint (signed in again, or by someone else). */
  savePushSubscription(subscription: PushSubscription): Promise<void>
  listPushSubscriptions(userId: string): Promise<PushSubscription[]>
  /** Whether there was one. */
  deletePushSubscription(endpoint: string): Promise<boolean>
  deletePushSubscriptionsOf(userId: string): Promise<number>
  getPushKeys(): Promise<PushKeys | null>
  /** Keeps the keys unless some are kept already; returns the ones kept (the first made, whoever made them). */
  savePushKeys(keys: PushKeys): Promise<PushKeys>

  addEvent(event: LogEvent): Promise<void>
  /** Newest first. */
  listEvents(query: { limit: number; before?: Date; kind?: EventKind; userId?: string }): Promise<LogEvent[]>
  countEvents(kind: EventKind, since: Date): Promise<number>

  addAudit(entry: AuditEntry): Promise<void>
  /** Newest first. */
  listAudit(limit: number, before?: Date): Promise<AuditEntry[]>

  // Facebook (see types.ts)
  findUserByFacebookId(facebookId: string): Promise<User | null>
  findPageByExternalId(platform: Platform, externalId: string): Promise<Page | null>

  savePageLink(link: PageLink): Promise<void>
  findPageLink(pageId: string): Promise<PageLink | null>
  listPageLinks(pageIds: readonly string[]): Promise<PageLink[]>
  deletePageLink(pageId: string): Promise<void>

  /** Newest first. */
  listTemplates(ownerId: string): Promise<Template[]>
  findTemplate(id: string): Promise<Template | null>
  /** Adds the template, or replaces the one with its id. */
  saveTemplate(template: Template): Promise<void>
  deleteTemplate(id: string): Promise<boolean>
  deleteTemplatesOf(ownerId: string): Promise<number>

  listPostSettings(pageId: string): Promise<PostSetting[]>
  findPostSetting(pageId: string, postId: string): Promise<PostSetting | null>
  /** Adds the setting, or replaces the one with its id. */
  savePostSetting(setting: PostSetting): Promise<void>
  countActivePosts(pageId: string): Promise<number>
  /** How many of the page's posts were turned on before `activatedAt` (and still are). */
  countActivatedBefore(pageId: string, activatedAt: Date): Promise<number>
  /** Turns off the posts that use the template, and takes it off them. Returns how many changed. */
  releaseTemplate(templateId: string, now: Date): Promise<number>
  /** Turns off every post of the page. Returns how many were on. */
  deactivatePosts(pageId: string, now: Date): Promise<number>

  /** False when there is already a job for that comment. */
  addReplyJob(job: ReplyJob): Promise<boolean>
  findReplyJob(id: string): Promise<ReplyJob | null>
  updateReplyJob(id: string, patch: ReplyJobPatch, now: Date): Promise<void>
  /** Jobs still pending that were made at or after `since`, oldest first. */
  pendingReplyJobs(since: Date, limit: number): Promise<ReplyJob[]>
  /** A page's comments since that day, counted per day (Erbil time) and post, for its statistics. */
  replyStats(pageId: string, since: Date): Promise<ReplyStatRow[]>
  /** Comments answered on the page since then. */
  countReplies(pageId: string, since: Date): Promise<number>

  // Pictures for private messages, and the offers waiting for a tap (see types.ts)
  addMedia(media: Media): Promise<void>
  findMedia(id: string): Promise<Media | null>
  /** The pictures with these ids that belong to `ownerId` (unknown ids and other people's are left out; no bytes). */
  findOwnMedia(ownerId: string, ids: readonly string[]): Promise<Omit<Media, 'data'>[]>
  /** How many pictures (the default) or voice recordings the account keeps. */
  countMediaOf(ownerId: string, kind?: 'image' | 'voice'): Promise<number>
  /**
   * Pictures and recordings uploaded before `before` that no template uses (its message, its products, its
   * questions) and no offer that can still send needs, at most `limit`: safe to delete.
   */
  unusedMedia(before: Date, limit: number): Promise<string[]>
  deleteMedia(ids: readonly string[]): Promise<number>
  deleteMediaOf(ownerId: string): Promise<number>

  addReplyOffer(offer: ReplyOffer): Promise<void>
  findReplyOffer(id: string): Promise<ReplyOffer | null>
  /**
   * Takes a waiting offer for sending (pending → sending), once: null if it is not waiting. The first claim notes
   * when the other blocks were taken (`restSentAt`).
   */
  claimReplyOffer(id: string, now: Date): Promise<ReplyOffer | null>
  /**
   * The newest offer of a page's still waiting for its first tap, made for this person (the one the private reply
   * reached), that has other blocks to send and has not expired: what the person's first written reply brings.
   */
  findWaitingReplyOffer(pageId: string, recipientId: string, now: Date): Promise<ReplyOffer | null>
  updateReplyOffer(id: string, patch: ReplyOfferPatch, now: Date): Promise<void>
  /**
   * Offers a restart interrupted, changed at or after `since`: being sent, or waiting to be tried again (tapped,
   * with a try behind them). Oldest first.
   */
  retryableReplyOffers(since: Date, limit: number): Promise<ReplyOffer[]>

  // Order forms and the orders buyers place through them (see shop.ts)
  addOrderOffer(offer: OrderOffer): Promise<void>
  findOrderOffer(id: string): Promise<OrderOffer | null>
  /** Takes a waiting offer for its order (pending → started), once: null if it is not waiting. */
  startOrderOffer(id: string): Promise<OrderOffer | null>
  /** Throws ConflictError when its code is another order's. */
  addShopOrder(order: ShopOrder): Promise<void>
  findShopOrder(id: string): Promise<ShopOrder | null>
  /** The buyer's newest order still being filled on the page, if they last wrote at or after `since`. */
  openShopOrder(pageId: string, buyerId: string, since: Date): Promise<ShopOrder | null>
  updateShopOrder(id: string, patch: ShopOrderPatch, now: Date): Promise<void>
  /** Newest first (by when the buyer started it), at most `limit`. */
  listShopOrders(query: ShopOrderQuery): Promise<ShopOrder[]>
  /** How many orders are in each status, with the same owner and page. */
  countShopOrders(query: { ownerId?: string; pageId?: string }): Promise<Partial<Record<ShopOrderStatus, number>>>
  /** New orders (received, not looked at yet) per page, for an owner's pages. */
  newShopOrders(ownerId: string): Promise<Record<string, number>>
  /** With its receipts' pictures. */
  deleteShopOrder(id: string): Promise<boolean>
  /** With their receipts' pictures. */
  deleteShopOrdersOf(ownerId: string): Promise<number>
  /**
   * The buyer wrote to the page: their sent orders there (of the last 90 days) note when (Messenger's 24 hours
   * open again). Returns those with messages waiting for them, oldest first.
   */
  touchShopBuyer(pageId: string, buyerId: string, at: Date): Promise<ShopOrder[]>
  addShopReceipt(receipt: ShopReceipt): Promise<void>
  /** A receipt's picture still kept (null once it went). */
  findShopReceipt(id: string): Promise<ShopReceipt | null>
  /** Shortens how long a receipt's picture is kept (Messenger has it). */
  expireShopReceipt(id: string, at: Date): Promise<void>
  deleteShopReceipt(id: string): Promise<void>
}

export class ConflictError extends Error {}

/** The app as it starts: open. */
export const OPEN_APP: AppSettings = { open: true, message: '', paused: [], instagram: false, updatedAt: new Date(0), updatedBy: null }

/** Settings saved before screens could be paused have no list: none is paused. */
export const withDefaults = (settings: Partial<AppSettings>): AppSettings => ({
  ...OPEN_APP,
  ...settings,
  // Pauses saved before a return time could be set have none.
  paused: Array.isArray(settings.paused) ? settings.paused.map((entry) => ({ ...entry, until: entry.until instanceof Date ? entry.until : null })) : [],
  // Settings saved before Instagram: not offered to every customer yet.
  instagram: settings.instagram === true,
})

/** The reply notes that mean a private message was wanted and did not go. */
export const MESSAGE_NOT_SENT = ['dm_blocked', 'dm_page', 'dm_failed'] as const

const copy = <T>(value: T): T => structuredClone(value)

/** The same object without the keys whose value is undefined (so a patch never blanks a field by accident). */
export function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>
}

/** Whether a page's plan is running at `now`, has ended, or there is none. */
export function planState(page: Pick<Page, 'plan'>, now: Date): PlanState {
  if (!page.plan) return 'none'
  return page.plan.endsAt > now ? 'active' : 'expired'
}

const includes = (value: string | null | undefined, q: string) => Boolean(value && value.toLowerCase().includes(q.toLowerCase()))

/** Newest first by a date (same date: the later one first), only those before `before`, at most `limit`. */
function newest<T>(items: Iterable<T>, date: (item: T) => Date, limit: number, before?: Date): T[] {
  return [...items]
    .filter((item) => !before || date(item) < before)
    .reverse()
    .sort((a, b) => date(b).getTime() - date(a).getTime())
    .slice(0, limit)
    .map(copy)
}

/** The store for tests and local runs: everything in memory, gone when the process ends. */
export class MemoryStore implements Store {
  private readonly users = new Map<string, User>()
  private readonly sessions = new Map<string, Session>()
  private readonly packages = new Map<PackageId, Package>()
  private readonly pages = new Map<string, Page>()
  private readonly orders = new Map<string, Order>()
  private notices: Notice[] = []
  private readonly specialOffers = new Map<string, SpecialOffer>()
  private readonly events: LogEvent[] = []
  private readonly audit: AuditEntry[] = []
  private settings: AppSettings = copy(OPEN_APP)
  private readonly pushSubscriptions = new Map<string, PushSubscription>()
  private pushKeys: PushKeys | null = null
  /** Makes `ping` fail, to test what happens when the database is down. */
  down = false

  constructor(packages: readonly Package[] = []) {
    for (const pkg of packages) this.packages.set(pkg.id, copy(pkg))
  }

  async ping(): Promise<boolean> {
    return !this.down
  }

  async close(): Promise<void> {}

  // ---------------------------------------------------------------- users
  async findUserById(id: string): Promise<User | null> {
    const user = this.users.get(id)
    return user ? copy(user) : null
  }

  async findUserByEmail(email: string): Promise<User | null> {
    for (const user of this.users.values()) if (user.email === email) return copy(user)
    return null
  }

  async findUsersByIds(ids: readonly string[]): Promise<User[]> {
    return [...new Set(ids)].flatMap((id) => {
      const user = this.users.get(id)
      return user ? [copy(user)] : []
    })
  }

  async createUser(user: User): Promise<void> {
    if (this.users.has(user.id)) throw new ConflictError('id')
    if (user.email && (await this.findUserByEmail(user.email))) throw new ConflictError('email')
    this.users.set(user.id, copy(user))
  }

  async updateUser(id: string, patch: UserPatch, now: Date): Promise<User | null> {
    const user = this.users.get(id)
    if (!user) return null
    Object.assign(user, copy(defined(patch)), { updatedAt: now })
    return copy(user)
  }

  async listUsers({ limit, before, q, role, status }: UserQuery): Promise<User[]> {
    const matching = [...this.users.values()].filter(
      (user) =>
        (!role || user.role === role) &&
        (!status || user.status === status) &&
        (!q || includes(user.email, q) || includes(user.name, q) || includes(user.phone, q)),
    )
    return newest(matching, (user) => user.createdAt, limit, before)
  }

  async countUsers({ role, status }: { role?: Role; status?: UserStatus }): Promise<number> {
    return [...this.users.values()].filter((user) => (!role || user.role === role) && (!status || user.status === status)).length
  }

  async countActiveSuperAdmins(): Promise<number> {
    return this.countUsers({ role: 'super_admin', status: 'active' })
  }

  // ---------------------------------------------------------------- sessions
  async createSession(session: Session): Promise<void> {
    this.sessions.set(session.id, copy(session))
  }

  async findSession(id: string): Promise<Session | null> {
    const session = this.sessions.get(id)
    return session ? copy(session) : null
  }

  async touchSession(id: string, at: Date): Promise<void> {
    const session = this.sessions.get(id)
    if (session) session.lastSeenAt = at
  }

  async deleteSession(id: string): Promise<void> {
    this.sessions.delete(id)
  }

  async listUserSessions(userId: string): Promise<Session[]> {
    return [...this.sessions.values()]
      .filter((session) => session.userId === userId)
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .map(copy)
  }

  async deleteUserSessions(userId: string, exceptId?: string): Promise<number> {
    let count = 0
    for (const [id, session] of this.sessions) {
      if (session.userId === userId && id !== exceptId) {
        this.sessions.delete(id)
        count += 1
      }
    }
    return count
  }

  // ---------------------------------------------------------------- packages
  async listPackages(): Promise<Package[]> {
    return [...this.packages.values()].sort((a, b) => a.sort - b.sort).map(copy)
  }

  async findPackage(id: PackageId): Promise<Package | null> {
    const pkg = this.packages.get(id)
    return pkg ? copy(pkg) : null
  }

  async updatePackage(id: PackageId, changes: PackageChanges, by: string, now: Date): Promise<Package | null> {
    const pkg = this.packages.get(id)
    if (!pkg) return null
    Object.assign(pkg, copy(defined(changes)), { updatedAt: now, updatedBy: by })
    return copy(pkg)
  }

  async clearRecommended(exceptId: PackageId, by: string, now: Date): Promise<void> {
    for (const pkg of this.packages.values()) {
      if (pkg.id !== exceptId && pkg.recommended) Object.assign(pkg, { recommended: false, updatedAt: now, updatedBy: by })
    }
  }

  // ---------------------------------------------------------------- pages
  async createPage(page: Page): Promise<void> {
    if (this.pages.has(page.id)) throw new ConflictError('id')
    this.pages.set(page.id, copy(page))
  }

  async findPage(id: string): Promise<Page | null> {
    const page = this.pages.get(id)
    return page ? copy(page) : null
  }

  async findPagesByIds(ids: readonly string[]): Promise<Page[]> {
    return [...new Set(ids)].flatMap((id) => {
      const page = this.pages.get(id)
      return page ? [copy(page)] : []
    })
  }

  async updatePage(id: string, patch: PagePatch, now: Date): Promise<Page | null> {
    const page = this.pages.get(id)
    if (!page) return null
    Object.assign(page, copy(defined(patch)), { updatedAt: now })
    return copy(page)
  }

  async listPages({ limit, before, q, ownerId, status, plan, platform, now }: PageQuery): Promise<Page[]> {
    const matching = [...this.pages.values()].filter(
      (page) =>
        (!ownerId || page.ownerId === ownerId) &&
        (!platform || page.platform === platform) &&
        (!status || page.status === status) &&
        (!plan || planState(page, now) === plan) &&
        (!q || includes(page.name, q) || includes(page.url, q) || includes(page.externalId, q)),
    )
    return newest(matching, (page) => page.createdAt, limit, before)
  }

  async countPages({ status, plan, now }: { status?: PageStatus; plan?: PlanState; now: Date }): Promise<number> {
    return [...this.pages.values()].filter((page) => (!status || page.status === status) && (!plan || planState(page, now) === plan)).length
  }

  async listEndedPlans(now: Date, limit: number): Promise<Page[]> {
    return [...this.pages.values()]
      .filter((page) => page.plan && page.plan.endsAt <= now && !page.plan.closedAt)
      .sort((a, b) => (a.plan as PagePlan).endsAt.getTime() - (b.plan as PagePlan).endsAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  async listEndingPlans(after: Date, until: Date, limit: number): Promise<Page[]> {
    return [...this.pages.values()]
      .filter((page) => page.plan && page.plan.endsAt > after && page.plan.endsAt <= until && !page.plan.closedAt && page.plan.endingNoticeFor?.getTime() !== page.plan.endsAt.getTime())
      .sort((a, b) => (a.plan as PagePlan).endsAt.getTime() - (b.plan as PagePlan).endsAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  // ---------------------------------------------------------------- orders
  async createOrder(order: Order): Promise<void> {
    if (this.orders.has(order.id)) throw new ConflictError('id')
    this.orders.set(order.id, copy(order))
  }

  async findOrder(id: string): Promise<Order | null> {
    const order = this.orders.get(id)
    return order ? copy(order) : null
  }

  async updateOrder(id: string, patch: OrderPatch, now: Date, whenStatus?: OrderStatus): Promise<Order | null> {
    const order = this.orders.get(id)
    if (!order || (whenStatus && order.status !== whenStatus)) return null
    Object.assign(order, copy(defined(patch)), { updatedAt: now })
    return copy(order)
  }

  async findOrderByFastpayId(fastpayId: string): Promise<Order | null> {
    for (const order of this.orders.values()) if (order.fastpay?.attempts.includes(fastpayId)) return copy(order)
    return null
  }

  async listWaitingFastpayOrders(since: Date, limit: number): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => (order.status === 'pending' || (order.status === 'cancelled' && order.cancelledBy === 'customer')) && (order.fastpay?.attempts.length ?? 0) > 0 && order.updatedAt >= since)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  async listOrders({ limit, before, status, userId, pageId }: OrderQuery): Promise<Order[]> {
    const matching = [...this.orders.values()].filter(
      (order) => (!status || order.status === status) && (!userId || order.userId === userId) && (!pageId || order.pageId === pageId),
    )
    return newest(matching, (order) => order.createdAt, limit, before)
  }

  async countOrders({ status }: { status?: OrderStatus }): Promise<number> {
    return [...this.orders.values()].filter((order) => !status || order.status === status).length
  }

  async paidOrdersSince(from: Date): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => order.status === 'paid' && order.paidAt && order.paidAt >= from)
      .sort((a, b) => (a.paidAt?.getTime() ?? 0) - (b.paidAt?.getTime() ?? 0))
      .map(copy)
  }

  async salesTotal(): Promise<{ count: number; amount: number }> {
    const paid = [...this.orders.values()].filter((order) => order.status === 'paid')
    return { count: paid.length, amount: paid.reduce((sum, order) => sum + order.amount, 0) }
  }

  // ---------------------------------------------------------------- special offers
  async createSpecialOffer(offer: SpecialOffer): Promise<void> {
    if (this.specialOffers.has(offer.id)) throw new ConflictError('id')
    this.specialOffers.set(offer.id, copy(offer))
  }

  async findSpecialOffer(id: string): Promise<SpecialOffer | null> {
    const offer = this.specialOffers.get(id)
    return offer ? copy(offer) : null
  }

  async openSpecialOffers(pageIds: readonly string[]): Promise<SpecialOffer[]> {
    const newest = new Map<string, SpecialOffer>()
    for (const offer of this.specialOffers.values()) {
      if (offer.status !== 'open' || !pageIds.includes(offer.pageId)) continue
      const seen = newest.get(offer.pageId)
      if (!seen || offer.createdAt > seen.createdAt) newest.set(offer.pageId, offer)
    }
    return [...newest.values()].map(copy)
  }

  async updateSpecialOffer(id: string, patch: SpecialOfferPatch, now: Date, whenStatus?: SpecialOfferStatus): Promise<SpecialOffer | null> {
    const offer = this.specialOffers.get(id)
    if (!offer || (whenStatus && offer.status !== whenStatus)) return null
    Object.assign(offer, copy(defined(patch)), { updatedAt: now })
    return copy(offer)
  }

  // ---------------------------------------------------------------- notices
  async createNotice(notice: Notice): Promise<void> {
    this.notices.push(copy(notice))
  }

  async listNotices({ limit, before, userId, kind, notKind }: { limit: number; before?: Date; userId?: string; kind?: NoticeKind; notKind?: NoticeKind }): Promise<Notice[]> {
    const matching = this.notices.filter(
      (notice) => (!userId || notice.audience === 'all' || notice.userId === userId) && (!kind || notice.kind === kind) && (!notKind || notice.kind !== notKind),
    )
    return newest(matching, (notice) => notice.createdAt, limit, before)
  }

  async deleteNotices({ userId, orderId, kind }: { userId: string; orderId?: string; kind?: NoticeKind }): Promise<number> {
    const before = this.notices.length
    this.notices = this.notices.filter((notice) => !(notice.userId === userId && (!orderId || notice.data.orderId === orderId) && (!kind || notice.kind === kind)))
    return before - this.notices.length
  }

  async deleteNotice(id: string): Promise<boolean> {
    const index = this.notices.findIndex((notice) => notice.id === id)
    if (index < 0) return false
    this.notices.splice(index, 1)
    return true
  }

  // ---------------------------------------------------------------- app settings
  async getAppSettings(): Promise<AppSettings> {
    return withDefaults(copy(this.settings))
  }

  async saveAppSettings(settings: AppSettings): Promise<void> {
    this.settings = copy(settings)
  }

  // ---------------------------------------------------------------- notifications on devices
  async savePushSubscription(subscription: PushSubscription): Promise<void> {
    this.pushSubscriptions.set(subscription.endpoint, copy(subscription))
  }

  async listPushSubscriptions(userId: string): Promise<PushSubscription[]> {
    return [...this.pushSubscriptions.values()].filter((item) => item.userId === userId).map(copy)
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    return this.pushSubscriptions.delete(endpoint)
  }

  async deletePushSubscriptionsOf(userId: string): Promise<number> {
    let deleted = 0
    for (const [endpoint, item] of this.pushSubscriptions) {
      if (item.userId === userId && this.pushSubscriptions.delete(endpoint)) deleted += 1
    }
    return deleted
  }

  async getPushKeys(): Promise<PushKeys | null> {
    return this.pushKeys ? copy(this.pushKeys) : null
  }

  async savePushKeys(keys: PushKeys): Promise<PushKeys> {
    this.pushKeys ??= copy(keys)
    return copy(this.pushKeys)
  }

  // ---------------------------------------------------------------- logs
  async addEvent(event: LogEvent): Promise<void> {
    this.events.push(copy(event))
  }

  async listEvents({ limit, before, kind, userId }: { limit: number; before?: Date; kind?: EventKind; userId?: string }): Promise<LogEvent[]> {
    return newest(
      this.events.filter((event) => (!kind || event.kind === kind) && (!userId || event.userId === userId)),
      (event) => event.at,
      limit,
      before,
    )
  }

  async countEvents(kind: EventKind, since: Date): Promise<number> {
    return this.events.filter((event) => event.kind === kind && event.at >= since).length
  }

  // ---------------------------------------------------------------- audit
  async addAudit(entry: AuditEntry): Promise<void> {
    this.audit.push(copy(entry))
  }

  async listAudit(limit: number, before?: Date): Promise<AuditEntry[]> {
    return newest(this.audit, (entry) => entry.at, limit, before)
  }

  // ---------------------------------------------------------------- Facebook
  private readonly links = new Map<string, PageLink>()
  private readonly templates = new Map<string, Template>()
  private readonly postSettings = new Map<string, PostSetting>()
  private readonly replyJobs = new Map<string, ReplyJob>()

  async findUserByFacebookId(facebookId: string): Promise<User | null> {
    for (const user of this.users.values()) if (user.facebookId === facebookId) return copy(user)
    return null
  }

  async findPageByExternalId(platform: Platform, externalId: string): Promise<Page | null> {
    for (const page of this.pages.values()) if (page.platform === platform && page.externalId === externalId) return copy(page)
    return null
  }

  async savePageLink(link: PageLink): Promise<void> {
    this.links.set(link.pageId, copy(link))
  }

  async findPageLink(pageId: string): Promise<PageLink | null> {
    const link = this.links.get(pageId)
    return link ? copy(link) : null
  }

  async listPageLinks(pageIds: readonly string[]): Promise<PageLink[]> {
    return [...new Set(pageIds)].flatMap((id) => {
      const link = this.links.get(id)
      return link ? [copy(link)] : []
    })
  }

  async deletePageLink(pageId: string): Promise<void> {
    this.links.delete(pageId)
  }

  async listTemplates(ownerId: string): Promise<Template[]> {
    return newest(
      [...this.templates.values()].filter((template) => template.ownerId === ownerId),
      (template) => template.createdAt,
      1000,
    )
  }

  async findTemplate(id: string): Promise<Template | null> {
    const template = this.templates.get(id)
    return template ? copy(template) : null
  }

  async saveTemplate(template: Template): Promise<void> {
    // As the database store reads them: a template saved without its newer parts gets their defaults.
    this.templates.set(template.id, withParts(copy(template)))
  }

  async deleteTemplate(id: string): Promise<boolean> {
    return this.templates.delete(id)
  }

  async deleteTemplatesOf(ownerId: string): Promise<number> {
    let removed = 0
    for (const [id, template] of [...this.templates]) {
      if (template.ownerId !== ownerId) continue
      this.templates.delete(id)
      removed += 1
    }
    return removed
  }

  async listPostSettings(pageId: string): Promise<PostSetting[]> {
    return [...this.postSettings.values()].filter((setting) => setting.pageId === pageId).map(copy)
  }

  async findPostSetting(pageId: string, postId: string): Promise<PostSetting | null> {
    const setting = this.postSettings.get(`${pageId}:${postId}`)
    return setting ? copy(setting) : null
  }

  async savePostSetting(setting: PostSetting): Promise<void> {
    this.postSettings.set(setting.id, copy(setting))
  }

  async countActivePosts(pageId: string): Promise<number> {
    return [...this.postSettings.values()].filter((setting) => setting.pageId === pageId && setting.active).length
  }

  async countActivatedBefore(pageId: string, activatedAt: Date): Promise<number> {
    return [...this.postSettings.values()].filter(
      (setting) => setting.pageId === pageId && setting.active && setting.activatedAt !== null && setting.activatedAt < activatedAt,
    ).length
  }

  async releaseTemplate(templateId: string, now: Date): Promise<number> {
    let changed = 0
    for (const setting of this.postSettings.values()) {
      if (setting.templateId !== templateId) continue
      Object.assign(setting, { templateId: null, active: false, updatedAt: now })
      changed += 1
    }
    return changed
  }

  async deactivatePosts(pageId: string, now: Date): Promise<number> {
    let changed = 0
    for (const setting of this.postSettings.values()) {
      if (setting.pageId !== pageId || !setting.active) continue
      Object.assign(setting, { active: false, updatedAt: now })
      changed += 1
    }
    return changed
  }

  async addReplyJob(job: ReplyJob): Promise<boolean> {
    if (this.replyJobs.has(job.id)) return false
    this.replyJobs.set(job.id, copy(job))
    return true
  }

  async findReplyJob(id: string): Promise<ReplyJob | null> {
    const job = this.replyJobs.get(id)
    return job ? copy(job) : null
  }

  async updateReplyJob(id: string, patch: ReplyJobPatch, now: Date): Promise<void> {
    const job = this.replyJobs.get(id)
    if (job) Object.assign(job, copy(defined(patch)), { updatedAt: now })
  }

  async pendingReplyJobs(since: Date, limit: number): Promise<ReplyJob[]> {
    return [...this.replyJobs.values()]
      .filter((job) => job.status === 'pending' && job.createdAt >= since)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  async countReplies(pageId: string, since: Date): Promise<number> {
    return [...this.replyJobs.values()].filter((job) => job.pageId === pageId && job.replied && job.createdAt >= since).length
  }

  async replyStats(pageId: string, since: Date): Promise<ReplyStatRow[]> {
    const rows = new Map<string, ReplyStatRow>()
    for (const job of this.replyJobs.values()) {
      if (job.pageId !== pageId || job.createdAt < since || job.error === 'own_comment') continue
      const day = erbilDay(job.createdAt)
      const key = `${day}|${job.postId}`
      const row = rows.get(key) ?? { day, postId: job.postId, comments: 0, replied: 0, liked: 0, messaged: 0, notMessaged: 0, orders: 0, topics: {} }
      row.comments += 1
      if (job.replied) row.replied += 1
      if (job.liked) row.liked += 1
      if (job.messaged) row.messaged += 1
      if ((MESSAGE_NOT_SENT as readonly (string | null)[]).includes(job.error)) row.notMessaged += 1
      if (job.order) row.orders += 1
      for (const topic of job.topics ?? []) row.topics[topic] = (row.topics[topic] ?? 0) + 1
      rows.set(key, row)
    }
    return [...rows.values()]
  }

  // ---------------------------------------------------------------- pictures and offers
  private readonly media = new Map<string, Media>()
  private readonly offers = new Map<string, ReplyOffer>()

  async addMedia(media: Media): Promise<void> {
    if (this.media.has(media.id)) throw new ConflictError('id')
    // The bytes are copied as a Buffer (structuredClone would turn them into a plain Uint8Array).
    this.media.set(media.id, { ...media, createdAt: new Date(media.createdAt), data: Buffer.from(media.data) })
  }

  async findMedia(id: string): Promise<Media | null> {
    const media = this.media.get(id)
    return media ? { ...media, createdAt: new Date(media.createdAt), data: Buffer.from(media.data) } : null
  }

  async findOwnMedia(ownerId: string, ids: readonly string[]): Promise<Omit<Media, 'data'>[]> {
    return [...new Set(ids)].flatMap((id) => {
      const media = this.media.get(id)
      if (!media || media.ownerId !== ownerId) return []
      const { data, ...rest } = media
      void data
      return [{ ...rest, createdAt: new Date(rest.createdAt) }]
    })
  }

  async countMediaOf(ownerId: string, kind: 'image' | 'voice' = 'image'): Promise<number> {
    return [...this.media.values()].filter((media) => media.ownerId === ownerId && (media.type === 'audio/wav') === (kind === 'voice')).length
  }

  async unusedMedia(before: Date, limit: number): Promise<string[]> {
    const used = new Set<string>()
    for (const template of this.templates.values()) {
      for (const id of template.images) used.add(id)
      for (const id of template.voice ? [template.voice.media, template.voice.mediaAr] : []) if (id) used.add(id)
      for (const product of template.products ?? []) for (const id of product.images) used.add(id)
      for (const topic of template.topics ?? []) {
        for (const id of topic.images) used.add(id)
        for (const id of topic.voice ? [topic.voice.media, topic.voice.mediaAr] : []) if (id) used.add(id)
      }
    }
    // An offer that has not sent its blocks yet (or is sending them) needs its files; the cards a second tap
    // sends come from the template's products, which are covered above.
    for (const offer of this.offers.values()) {
      if (offer.status !== 'pending' && offer.status !== 'sending') continue
      for (const id of offer.images) used.add(id)
      for (const id of offer.rest ? [...offer.rest.images, ...(offer.rest.voice ? [offer.rest.voice] : [])] : []) used.add(id)
    }
    return [...this.media.values()]
      .filter((media) => media.createdAt < before && !used.has(media.id))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit)
      .map((media) => media.id)
  }

  async deleteMedia(ids: readonly string[]): Promise<number> {
    let removed = 0
    for (const id of new Set(ids)) if (this.media.delete(id)) removed += 1
    return removed
  }

  async deleteMediaOf(ownerId: string): Promise<number> {
    let removed = 0
    for (const [id, media] of this.media) {
      if (media.ownerId !== ownerId) continue
      this.media.delete(id)
      removed += 1
    }
    return removed
  }

  async addReplyOffer(offer: ReplyOffer): Promise<void> {
    if (this.offers.has(offer.id)) throw new ConflictError('id')
    this.offers.set(offer.id, copy(offer))
  }

  async findReplyOffer(id: string): Promise<ReplyOffer | null> {
    const offer = this.offers.get(id)
    return offer ? copy(offer) : null
  }

  async claimReplyOffer(id: string, now: Date): Promise<ReplyOffer | null> {
    const offer = this.offers.get(id)
    if (!offer || offer.status !== 'pending') return null
    Object.assign(offer, { status: 'sending', updatedAt: now, restSentAt: offer.restSentAt ?? now })
    return copy(offer)
  }

  async findWaitingReplyOffer(pageId: string, recipientId: string, now: Date): Promise<ReplyOffer | null> {
    const waiting = [...this.offers.values()]
      .filter((offer) => offer.pageId === pageId && offer.recipientId === recipientId && offer.status === 'pending' && (offer.rest?.blocks.length ?? 0) > 0 && (!offer.expiresAt || offer.expiresAt > now))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    return waiting[0] ? copy(waiting[0]) : null
  }

  async updateReplyOffer(id: string, patch: ReplyOfferPatch, now: Date): Promise<void> {
    const offer = this.offers.get(id)
    if (offer) Object.assign(offer, copy(defined(patch)), { updatedAt: now })
  }

  async retryableReplyOffers(since: Date, limit: number): Promise<ReplyOffer[]> {
    return [...this.offers.values()]
      .filter((offer) => offer.updatedAt >= since && (offer.status === 'sending' || (offer.status === 'pending' && offer.attempts > 0)))
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  // ---------------------------------------------------------------- order forms and shop orders
  private readonly orderOffers = new Map<string, OrderOffer>()
  private readonly shopOrders = new Map<string, ShopOrder>()

  async addOrderOffer(offer: OrderOffer): Promise<void> {
    if (this.orderOffers.has(offer.id)) throw new ConflictError('id')
    this.orderOffers.set(offer.id, copy(offer))
  }

  async findOrderOffer(id: string): Promise<OrderOffer | null> {
    const offer = this.orderOffers.get(id)
    return offer ? copy(offer) : null
  }

  async startOrderOffer(id: string): Promise<OrderOffer | null> {
    const offer = this.orderOffers.get(id)
    if (!offer || offer.status !== 'pending') return null
    offer.status = 'started'
    return copy(offer)
  }

  async addShopOrder(order: ShopOrder): Promise<void> {
    if (this.shopOrders.has(order.id)) throw new ConflictError('id')
    if ([...this.shopOrders.values()].some((kept) => kept.code === order.code)) throw new ConflictError('code')
    this.shopOrders.set(order.id, copy(order))
  }

  async findShopOrder(id: string): Promise<ShopOrder | null> {
    const order = this.shopOrders.get(id)
    return order ? copy(order) : null
  }

  async openShopOrder(pageId: string, buyerId: string, since: Date): Promise<ShopOrder | null> {
    const open = [...this.shopOrders.values()].filter((order) => order.pageId === pageId && order.buyerId === buyerId && order.status === 'incomplete' && order.lastBuyerAt >= since)
    return newest(open, (order) => order.createdAt, 1)[0] ?? null
  }

  async updateShopOrder(id: string, patch: ShopOrderPatch, now: Date): Promise<void> {
    const order = this.shopOrders.get(id)
    if (order) Object.assign(order, copy(defined(patch)), { updatedAt: now })
  }

  async listShopOrders(query: ShopOrderQuery): Promise<ShopOrder[]> {
    const found = [...this.shopOrders.values()].filter(
      (order) =>
        (!query.ownerId || order.ownerId === query.ownerId) &&
        (!query.pageId || order.pageId === query.pageId) &&
        (!query.status || (query.status === 'placed' ? order.status !== 'incomplete' : order.status === query.status)),
    )
    return newest(found, (order) => order.createdAt, query.limit, query.before)
  }

  async countShopOrders(query: { ownerId?: string; pageId?: string }): Promise<Partial<Record<ShopOrderStatus, number>>> {
    const counts: Partial<Record<ShopOrderStatus, number>> = {}
    for (const order of this.shopOrders.values()) {
      if ((query.ownerId && order.ownerId !== query.ownerId) || (query.pageId && order.pageId !== query.pageId)) continue
      counts[order.status] = (counts[order.status] ?? 0) + 1
    }
    return counts
  }

  async newShopOrders(ownerId: string): Promise<Record<string, number>> {
    const counts: Record<string, number> = {}
    for (const order of this.shopOrders.values()) if (order.ownerId === ownerId && order.status === 'received') counts[order.pageId] = (counts[order.pageId] ?? 0) + 1
    return counts
  }

  async deleteShopOrder(id: string): Promise<boolean> {
    for (const [key, receipt] of this.receipts) if (receipt.orderId === id) this.receipts.delete(key)
    return this.shopOrders.delete(id)
  }

  async deleteShopOrdersOf(ownerId: string): Promise<number> {
    let removed = 0
    for (const [id, order] of this.shopOrders) {
      if (order.ownerId !== ownerId) continue
      this.shopOrders.delete(id)
      removed += 1
    }
    for (const [key, receipt] of this.receipts) if (receipt.ownerId === ownerId) this.receipts.delete(key)
    return removed
  }

  async touchShopBuyer(pageId: string, buyerId: string, at: Date): Promise<ShopOrder[]> {
    const since = at.getTime() - 90 * 24 * 60 * 60 * 1000
    // Sent ones only: one still being filled keeps its own time (a conversation left a day is not taken up again).
    const theirs = [...this.shopOrders.values()].filter((order) => order.pageId === pageId && order.buyerId === buyerId && order.status !== 'incomplete' && order.createdAt.getTime() >= since)
    for (const order of theirs) order.lastBuyerAt = new Date(at)
    return theirs
      .filter((order) => order.pending.length > 0)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(copy)
  }

  // Receipts' pictures: bytes copied as Buffers (structuredClone would make plain Uint8Arrays).
  private readonly receipts = new Map<string, ShopReceipt>()
  private readonly receiptCopy = (receipt: ShopReceipt): ShopReceipt => ({ ...receipt, data: Buffer.from(receipt.data), createdAt: new Date(receipt.createdAt), expiresAt: new Date(receipt.expiresAt) })

  async addShopReceipt(receipt: ShopReceipt): Promise<void> {
    if (this.receipts.has(receipt.id)) throw new ConflictError('id')
    this.receipts.set(receipt.id, this.receiptCopy(receipt))
  }

  async findShopReceipt(id: string): Promise<ShopReceipt | null> {
    const receipt = this.receipts.get(id)
    return receipt ? this.receiptCopy(receipt) : null
  }

  async expireShopReceipt(id: string, at: Date): Promise<void> {
    const receipt = this.receipts.get(id)
    if (receipt && at < receipt.expiresAt) receipt.expiresAt = new Date(at)
  }

  async deleteShopReceipt(id: string): Promise<void> {
    this.receipts.delete(id)
  }

  /** For tests: every receipt's picture kept. */
  receiptList(): ShopReceipt[] {
    return [...this.receipts.values()].map(this.receiptCopy)
  }

  /** For tests: every order form offer and every shop order. */
  orderOfferList(): OrderOffer[] {
    return [...this.orderOffers.values()].map(copy)
  }

  shopOrderList(): ShopOrder[] {
    return [...this.shopOrders.values()].map(copy)
  }

  /** For tests: every offer. */
  replyOfferList(): ReplyOffer[] {
    return [...this.offers.values()].map(copy)
  }

  /** For tests: every reply job. */
  replyJobList(): ReplyJob[] {
    return [...this.replyJobs.values()].map(copy)
  }

  /** For tests: how many sessions are stored. */
  sessionCount(): number {
    return this.sessions.size
  }
}
