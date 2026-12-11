import { createHash } from 'node:crypto'
import { MongoClient, MongoServerError, type Collection, type Db, type Filter, type UpdateFilter } from 'mongodb'
import type { Logger } from './log.ts'
import { type StoredTemplate, withParts } from './answers.ts'
import { DEFAULT_PACKAGES, freeDaysOf, UNLIMITED_PLANS_UPDATE, UNLIMITED_POSTS } from './packages.ts'
import {
  ConflictError,
  defined,
  type ReplyOfferPatch,
  MESSAGE_NOT_SENT,
  type OrderPatch,
  type OrderQuery,
  type PagePatch,
  type PageQuery,
  type PlanState,
  type PostChange,
  type PostSettingChange,
  type ReplyJobPatch,
  type SpecialOfferPatch,
  type Store,
  switchedOff,
  templateReleased,
  type UserPatch,
  type UserQuery,
  withDefaults,
} from './store.ts'
import type {
  AppSettings,
  AuditEntry,
  EventKind,
  FreeMark,
  ReplyOffer,
  LogEvent,
  Media,
  Notice,
  NoticeKind,
  Order,
  OrderStatus,
  Package,
  PackageChanges,
  PackageId,
  Page,
  PageLink,
  PageStatus,
  Platform,
  PostOffReason,
  PostSetting,
  PostSwitch,
  PostVersions,
  PushKeys,
  PushSubscription,
  ReplyJob,
  ReplyStatRow,
  Role,
  Session,
  SpecialOffer,
  SpecialOfferStatus,
  Template,
  User,
  UserStatus,
} from './types.ts'
import { POST_SWITCHES } from './types.ts'

/*
 * The MongoDB store. The database runs in its own container on a network with no way out, with its own
 * account for the API (read and write on the welambot database only).
 */

type Doc<T extends { id: string }> = Omit<T, 'id'> & { _id: T['id'] }

type UserDoc = Doc<User>
type SessionDoc = Doc<Session>
type PackageDoc = Doc<Package>
type PageDoc = Doc<Page>
type OrderDoc = Doc<Order>
type NoticeDoc = Doc<Notice>
type EventDoc = Doc<LogEvent>
type AuditDoc = Doc<AuditEntry>
type LinkDoc = Omit<PageLink, 'pageId'> & { _id: string }
type TemplateDoc = Doc<Template>
type PostSettingDoc = Doc<PostSetting>
type ReplyJobDoc = Doc<ReplyJob>
type MediaDoc = Doc<Media>
type OfferDoc = Doc<ReplyOffer>
type SpecialOfferDoc = Doc<SpecialOffer>
type FreeMarkDoc = Doc<FreeMark>

interface SettingsDoc extends AppSettings {
  _id: 'app'
}

/** The push keys sit beside the app's settings, in a record of their own. */
interface PushKeysDoc extends PushKeys {
  _id: 'push'
}

/** A push subscription is kept under a hash of its endpoint (a long address), the endpoint itself beside it. */
type PushSubscriptionDoc = PushSubscription & { _id: string }
const pushId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex')
const toPushSubscription = (doc: PushSubscriptionDoc): PushSubscription => {
  const { _id, ...subscription } = doc
  void _id
  return subscription
}

function fromDoc<T extends { id: string }>(doc: Doc<T>): T {
  const { _id, ...rest } = doc
  return { id: _id, ...rest } as unknown as T
}

function toDoc<T extends { id: string }>(item: T): Doc<T> {
  const { id, ...rest } = item
  return { _id: id, ...rest } as unknown as Doc<T>
}

/** Accounts made before phones were kept have no phone field. */
const toUser = (doc: UserDoc): User => ({ ...fromDoc<User>(doc), phone: doc.phone ?? null })

/** Offers sent before the weekly offer have no percent: an admin's, for one package at its price. */
const offerOf = (doc: SpecialOfferDoc): SpecialOffer => ({ ...fromDoc<SpecialOffer>(doc), percent: typeof doc.percent === 'number' ? doc.percent : null })

/** Packages saved before the free plan could be turned off and counted in days: on, a month's days. */
const toPackage = (doc: PackageDoc): Package => {
  const pkg = fromDoc<Package>(doc)
  return { ...pkg, enabled: pkg.enabled ?? true, days: pkg.days !== undefined ? pkg.days : pkg.id === 'free' ? freeDaysOf(pkg.months) : null }
}

/**
 * Pages saved before the free plan was started by hand: a page made by Facebook sign-in (id `pg_…`) had its
 * free month then; a page an admin made (`pag_…`) never had one. Plans saved before the sweep have no closedAt.
 */
const toPage = (doc: PageDoc): Page => {
  const page = fromDoc<Page>(doc)
  const freeTrialAt = page.freeTrialAt !== undefined ? page.freeTrialAt : page.id.startsWith('pg_') ? page.createdAt : null
  return { ...page, freeTrialAt, plan: page.plan ? { ...page.plan, closedAt: page.plan.closedAt ?? null } : null }
}

/** Notices saved before the app wrote its own: an admin's message. */
const toNotice = (doc: NoticeDoc): Notice => {
  const notice = fromDoc<Notice>(doc)
  return { ...notice, kind: notice.kind ?? 'message', pageId: notice.pageId ?? null, data: notice.data ?? {} }
}

/**
 * Templates saved before pictures, questions, Arabic, blocks and voice read with defaults, and the fields of
 * before blocks (`dmSend`, `imageButton`) become blocks (answers.ts: no one-off change of the database).
 */
const toTemplate = (doc: TemplateDoc): Template => withParts(fromDoc<StoredTemplate>(doc))

/** Jobs saved before Instagram: no commenter's name. */
const toReplyJob = (doc: ReplyJobDoc): ReplyJob => {
  const job = fromDoc<ReplyJob>(doc)
  return { ...job, fromName: job.fromName ?? null }
}

/** The bytes as a Buffer, however the driver hands them over (a Buffer with promoteBuffers, or BSON Binary). */
function bytesOf(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  const binary = value as { read?: (position: number, length: number) => Uint8Array; length?: () => number } | null
  if (binary && typeof binary.read === 'function' && typeof binary.length === 'function') return Buffer.from(binary.read(0, binary.length()))
  return Buffer.alloc(0)
}

/** Pictures kept before recordings have no length. */
const toMedia = (doc: MediaDoc): Media => {
  const media = fromDoc<Media>(doc)
  return { ...media, seconds: media.seconds ?? 0, data: bytesOf((doc as { data?: unknown }).data) }
}

/** Offers kept before blocks (pictures only, taps on `WB_IMG:`): their pictures, no snapshot of blocks, no expiry. */
const toReplyOffer = (doc: OfferDoc): ReplyOffer => {
  const offer = fromDoc<ReplyOffer>(doc)
  return {
    ...offer,
    platform: offer.platform ?? 'facebook',
    postId: offer.postId ?? '',
    lang: offer.lang ?? 'ckb',
    templateId: offer.templateId ?? '',
    rest: offer.rest ?? null,
    images: Array.isArray(offer.images) ? offer.images : [],
    progress: offer.progress ?? 0,
    restSentAt: offer.restSentAt ?? null,
    expiresAt: offer.expiresAt ?? null,
  }
}

/** A filter built field by field (the driver's own type cannot follow dotted paths like 'plan.endsAt'). */
const where = <T>(filter: Record<string, unknown>) => filter as unknown as Filter<T>

/** Text typed into a search box, made safe to use inside a regular expression. */
const searchable = (q: string) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')

const AUDIT_KEEP_SECONDS = 400 * 24 * 60 * 60
const EVENTS_KEEP_SECONDS = 90 * 24 * 60 * 60
/** Comments answered are counted for a month, then forgotten. */
const REPLY_JOBS_KEEP_SECONDS = 31 * 24 * 60 * 60

/** Links saved before private messages' buttons: a subscribed page sent its feed only. */
const toLink = ({ _id, ...rest }: LinkDoc): PageLink => ({ pageId: _id, ...rest, fields: Array.isArray(rest.fields) ? rest.fields : rest.subscribed ? ['feed'] : [] })

/** Offers are kept a month, like the comments they came from. */
const OFFERS_KEEP_SECONDS = 31 * 24 * 60 * 60

function planFilter(plan: PlanState | undefined, now: Date): Record<string, unknown> {
  if (plan === 'none') return { plan: null }
  if (plan === 'active') return { 'plan.endsAt': { $gt: now } }
  if (plan === 'expired') return { 'plan.endsAt': { $lte: now } }
  return {}
}

export class MongoStore implements Store {
  private readonly client: MongoClient
  private readonly db: Db
  private readonly users: Collection<UserDoc>
  private readonly sessions: Collection<SessionDoc>
  private readonly packages: Collection<PackageDoc>
  private readonly pages: Collection<PageDoc>
  private readonly orders: Collection<OrderDoc>
  private readonly notices: Collection<NoticeDoc>
  private readonly settings: Collection<SettingsDoc>
  private readonly events: Collection<EventDoc>
  private readonly audit: Collection<AuditDoc>
  private readonly links: Collection<LinkDoc>
  private readonly templates: Collection<TemplateDoc>
  private readonly postSettings: Collection<PostSettingDoc>
  private readonly replyJobs: Collection<ReplyJobDoc>
  private readonly media: Collection<MediaDoc>
  private readonly offers: Collection<OfferDoc>
  private readonly specialOffers: Collection<SpecialOfferDoc>
  private readonly pushSubscriptions: Collection<PushSubscriptionDoc>
  private readonly pushKeys: Collection<PushKeysDoc>
  private readonly freeMarks: Collection<FreeMarkDoc>

  constructor(client: MongoClient) {
    this.client = client
    this.db = client.db()
    this.users = this.db.collection<UserDoc>('users')
    this.sessions = this.db.collection<SessionDoc>('sessions')
    this.packages = this.db.collection<PackageDoc>('packages')
    this.pages = this.db.collection<PageDoc>('pages')
    this.orders = this.db.collection<OrderDoc>('orders')
    this.notices = this.db.collection<NoticeDoc>('notices')
    this.settings = this.db.collection<SettingsDoc>('settings')
    this.events = this.db.collection<EventDoc>('events')
    this.audit = this.db.collection<AuditDoc>('audit')
    this.links = this.db.collection<LinkDoc>('page_links')
    this.templates = this.db.collection<TemplateDoc>('templates')
    this.postSettings = this.db.collection<PostSettingDoc>('post_settings')
    this.replyJobs = this.db.collection<ReplyJobDoc>('reply_jobs')
    this.media = this.db.collection<MediaDoc>('media')
    this.offers = this.db.collection<OfferDoc>('image_offers')
    this.specialOffers = this.db.collection<SpecialOfferDoc>('special_offers')
    this.pushSubscriptions = this.db.collection<PushSubscriptionDoc>('push_subscriptions')
    this.pushKeys = this.db.collection<PushKeysDoc>('settings')
    this.freeMarks = this.db.collection<FreeMarkDoc>('free_marks')
  }

  /** Indexes (unique e-mails, records that remove themselves after a while) and the starting packages. */
  async prepare(now: Date): Promise<void> {
    await this.users.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } })
    await this.users.createIndex({ facebookId: 1 }, { unique: true, partialFilterExpression: { facebookId: { $type: 'string' } } })
    await this.users.createIndex({ createdAt: -1 })
    await this.users.createIndex({ role: 1, status: 1 })
    await this.sessions.createIndex({ userId: 1 })
    await this.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    await this.pages.createIndex({ createdAt: -1 })
    await this.pages.createIndex({ ownerId: 1 })
    await this.pages.createIndex({ 'plan.endsAt': 1 })
    await this.pushSubscriptions.createIndex({ userId: 1 })
    await this.orders.createIndex({ createdAt: -1 })
    await this.orders.createIndex({ status: 1, paidAt: 1 })
    await this.orders.createIndex({ userId: 1 })
    await this.orders.createIndex({ pageId: 1 })
    // An order is found from FastPay's id for it (its notice of a payment); only orders paid that way have one.
    await this.orders.createIndex({ 'fastpay.attempts': 1 }, { partialFilterExpression: { 'fastpay.attempts': { $exists: true } } })
    await this.notices.createIndex({ createdAt: -1 })
    await this.notices.createIndex({ userId: 1 })
    await this.events.createIndex({ at: 1 }, { expireAfterSeconds: EVENTS_KEEP_SECONDS })
    await this.events.createIndex({ kind: 1, at: -1 })
    await this.events.createIndex({ userId: 1, kind: 1, at: -1 })
    await this.audit.createIndex({ at: 1 }, { expireAfterSeconds: AUDIT_KEEP_SECONDS })
    // Not unique: pages made by hand before Facebook sign-in may share an id; the API looks up before adding.
    await this.pages.createIndex({ platform: 1, externalId: 1 })
    await this.templates.createIndex({ ownerId: 1, createdAt: -1 })
    await this.postSettings.createIndex({ pageId: 1, active: 1, activatedAt: 1 })
    await this.postSettings.createIndex({ templateId: 1 })
    await this.replyJobs.createIndex({ createdAt: 1 }, { expireAfterSeconds: REPLY_JOBS_KEEP_SECONDS })
    await this.replyJobs.createIndex({ status: 1, createdAt: 1 })
    await this.replyJobs.createIndex({ pageId: 1, replied: 1, createdAt: -1 })
    await this.replyJobs.createIndex({ pageId: 1, createdAt: -1 })
    await this.templates.createIndex({ images: 1 })
    await this.media.createIndex({ ownerId: 1 })
    await this.media.createIndex({ createdAt: 1 })
    await this.offers.createIndex({ createdAt: 1 }, { expireAfterSeconds: OFFERS_KEEP_SECONDS })
    await this.offers.createIndex({ status: 1, images: 1 })
    await this.offers.createIndex({ status: 1, 'rest.images': 1 })
    await this.offers.createIndex({ status: 1, 'rest.voice': 1 })
    await this.offers.createIndex({ status: 1, updatedAt: 1 })
    // The first written reply of a person finds the offer waiting for them.
    await this.offers.createIndex({ pageId: 1, recipientId: 1, status: 1, createdAt: -1 })
    await this.specialOffers.createIndex({ pageId: 1, status: 1, createdAt: -1 })
    // The weekly offer: which customers had one lately (weekly-offers.ts).
    await this.specialOffers.createIndex({ userId: 1, createdAt: -1 })
    await this.templates.createIndex({ 'topics.images': 1 })
    // What the media sweep asks: is a recording still used by a template.
    await this.templates.createIndex({ 'voice.media': 1 })
    await this.templates.createIndex({ 'voice.mediaAr': 1 })
    await this.templates.createIndex({ 'topics.voice.media': 1 })
    await this.templates.createIndex({ 'topics.voice.mediaAr': 1 })
    // The 2-month package arrives with the unlimited plans: when it is not there yet, the packages saved
    // before become those plans (once).
    const unlimitedBefore = Boolean(await this.packages.findOne({ _id: 'pro2' }))
    for (const { id, ...pkg } of DEFAULT_PACKAGES) {
      await this.packages.updateOne({ _id: id }, { $setOnInsert: { ...pkg, updatedAt: now, updatedBy: null } }, { upsert: true })
    }
    if (!unlimitedBefore) await this.unlimitedPlans(now)
    await this.migrate()
  }

  /**
   * One plan with unlimited posts in three lengths (1, 2, 3 months), the 3 months recommended, the old Pro no
   * longer sold (it stays for its plans and orders); offers cleared, as the prices are new. Plans running now
   * get unlimited posts too (the free plan keeps its limit).
   */
  private async unlimitedPlans(now: Date): Promise<void> {
    for (const { id, ...pkg } of UNLIMITED_PLANS_UPDATE) {
      await this.packages.updateOne({ _id: id }, { $set: { ...pkg, salePrice: null, saleEndsAt: null, updatedAt: now, updatedBy: null } })
    }
    await this.pages.updateMany(
      where<PageDoc>({ 'plan.packageId': { $in: ['basic', 'pro', 'pro2', 'pro3'] }, 'plan.endsAt': { $gt: now } }),
      // A dotted path again (see where): the driver's type cannot follow it.
      { $set: { 'plan.postLimit': UNLIMITED_POSTS } } as unknown as UpdateFilter<PageDoc>,
    )
  }

  /**
   * Brings records saved by earlier versions up to date (each step changes only records that lack the field,
   * so running it again does nothing): the free plan's switch and days, whether each page has had its free
   * plan, and the kind of each notice; and takes out what products and order forms kept (retireShop).
   */
  private async migrate(): Promise<void> {
    await this.packages.updateMany(where<PackageDoc>({ enabled: { $exists: false } }), { $set: { enabled: true } })
    await this.packages.updateMany(where<PackageDoc>({ _id: { $ne: 'free' }, days: { $exists: false } }), { $set: { days: null } })
    const free = await this.packages.findOne({ _id: 'free' })
    if (free && free.days === undefined) await this.packages.updateOne({ _id: 'free' }, { $set: { days: freeDaysOf(free.months) } })
    // Pages made by Facebook sign-in had their free month on the day they were made; pages an admin made did not.
    await this.pages.updateMany(where<PageDoc>({ freeTrialAt: { $exists: false }, _id: { $regex: '^pg_' } }), [{ $set: { freeTrialAt: '$createdAt' } }])
    await this.pages.updateMany(where<PageDoc>({ freeTrialAt: { $exists: false } }), { $set: { freeTrialAt: null } })
    await this.notices.updateMany(where<NoticeDoc>({ kind: { $exists: false } }), { $set: { kind: 'message', pageId: null, data: {} } })
    // (Posts left on, on a page with no plan, are turned off by the plans' regular check, sweep.ts, with the reason.)
    // Templates from before pictures could go with the private message: none.
    await this.templates.updateMany(where<TemplateDoc>({ images: { $exists: false } }), { $set: { images: [] } })
    // Links from before private messages had a button: a subscribed page sent its feed only (main.ts asks again
    // for the messages too).
    await this.links.updateMany(where<LinkDoc>({ fields: { $exists: false }, subscribed: true }), { $set: { fields: ['feed'] } })
    await this.links.updateMany(where<LinkDoc>({ fields: { $exists: false } }), { $set: { fields: [] } })
    await this.retireShop()
  }

  /**
   * Products, order forms and buyers' orders were taken out of Welambot (December 2026): what they kept goes,
   * for good, the first time this version starts (each step finds nothing the next time). The buyers' orders,
   * their receipts and the order forms' buttons (their three collections), the notices of new orders and the log's
   * lines about orders, the templates' products and order forms (a products block with them: a private message
   * left with no block is turned off), what offers and comments kept for them (product cards still to send, the
   * commenter's name, the mark of a comment that asked to order), and the products' pictures nothing else uses.
   */
  private async retireShop(): Promise<void> {
    const kept = new Set((await this.db.listCollections({}, { nameOnly: true }).toArray()).map((item: { name: string }) => item.name))
    for (const name of ['shop_orders', 'shop_receipts', 'order_offers']) if (kept.has(name)) await this.db.dropCollection(name)
    await this.notices.deleteMany(where<NoticeDoc>({ kind: 'shop_order' }))
    // What happened to orders (never a buyer's details): the log's activity lines named `shop.…`.
    await this.events.deleteMany(where<EventDoc>({ kind: 'activity', action: { $regex: '^shop\\.' } }))
    // The products' pictures, read before the products leave their templates.
    const holders = (await this.templates.find(where<TemplateDoc>({ 'products.0': { $exists: true } }), { projection: { products: 1 } }).toArray()) as { products?: { images?: unknown }[] }[]
    const found = new Set<string>()
    for (const doc of holders) {
      for (const product of doc.products ?? []) {
        for (const id of Array.isArray(product.images) ? product.images : []) if (typeof id === 'string') found.add(id)
      }
    }
    const pictures = [...found]
    // Dotted paths and $pull/$unset of fields the types no longer have: the driver's types cannot follow them (see where).
    await this.templates.updateMany(where<TemplateDoc>({ blocks: 'products' }), { $pull: { blocks: 'products' } } as unknown as UpdateFilter<TemplateDoc>)
    await this.templates.updateMany(where<TemplateDoc>({ dm: true, blocks: { $size: 0 } }), { $set: { dm: false } })
    await this.templates.updateMany(where<TemplateDoc>({ $or: [{ products: { $exists: true } }, { order: { $exists: true } }] }), { $unset: { products: '', order: '' } } as unknown as UpdateFilter<TemplateDoc>)
    await this.offers.updateMany(where<OfferDoc>({ 'rest.blocks': 'products' }), { $pull: { 'rest.blocks': 'products' } } as unknown as UpdateFilter<OfferDoc>)
    await this.offers.updateMany(
      where<OfferDoc>({ $or: [{ 'rest.products': { $exists: true } }, { 'rest.order': { $exists: true } }, { buyerName: { $exists: true } }] }),
      { $unset: { 'rest.products': '', 'rest.order': '', buyerName: '' } } as unknown as UpdateFilter<OfferDoc>,
    )
    await this.replyJobs.updateMany(where<ReplyJobDoc>({ order: { $exists: true } }), { $unset: { order: '' } } as unknown as UpdateFilter<ReplyJobDoc>)
    // A Facebook commenter's name was kept for an order they might place: no longer (Instagram's usernames stay, for the mention).
    await this.replyJobs.updateMany(where<ReplyJobDoc>({ fromName: { $type: 'string' }, _id: { $regex: '_' } }), { $set: { fromName: null } })
    if (pictures.length) {
      const used = await this.mediaUsed(pictures)
      await this.deleteMedia(pictures.filter((id) => !used.has(id)))
    }
    const indexes = await this.templates.listIndexes().toArray()
    if (indexes.some((index: { name?: string }) => index.name === 'products.images_1')) await this.templates.dropIndex('products.images_1')
  }

  /** For the database tests only: removes the throwaway database they made. */
  async dropDatabaseForTests(): Promise<void> {
    if (!this.db.databaseName.startsWith('welambot_test_')) throw new Error('only a test database can be dropped')
    await this.db.dropDatabase()
  }

  async ping(): Promise<boolean> {
    try {
      const answer = await this.db.command({ ping: 1 })
      return answer.ok === 1
    } catch {
      return false
    }
  }

  async close(): Promise<void> {
    await this.client.close()
  }

  // ---------------------------------------------------------------- users
  async findUserById(id: string): Promise<User | null> {
    const doc = await this.users.findOne({ _id: id })
    return doc ? toUser(doc) : null
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const doc = await this.users.findOne({ email })
    return doc ? toUser(doc) : null
  }

  async findUsersByIds(ids: readonly string[]): Promise<User[]> {
    if (!ids.length) return []
    const docs = await this.users.find(where<UserDoc>({ _id: { $in: [...new Set(ids)] } })).toArray()
    return docs.map(toUser)
  }

  async createUser(user: User): Promise<void> {
    try {
      await this.users.insertOne(toDoc(user))
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ConflictError('duplicate')
      throw error
    }
  }

  async updateUser(id: string, patch: UserPatch, now: Date): Promise<User | null> {
    const doc = await this.users.findOneAndUpdate({ _id: id }, { $set: { ...defined(patch), updatedAt: now } }, { returnDocument: 'after' })
    return doc ? toUser(doc) : null
  }

  async listUsers({ limit, before, q, role, status }: UserQuery): Promise<User[]> {
    const filter: Record<string, unknown> = {}
    if (before) filter.createdAt = { $lt: before }
    if (role) filter.role = role
    if (status) filter.status = status
    if (q) filter.$or = [{ email: searchable(q) }, { name: searchable(q) }, { phone: searchable(q) }]
    const docs = await this.users.find(where<UserDoc>(filter)).sort({ createdAt: -1 }).limit(limit).toArray()
    return docs.map(toUser)
  }

  async countUsers({ role, status }: { role?: Role; status?: UserStatus }): Promise<number> {
    return this.users.countDocuments(where<UserDoc>(defined({ role, status })))
  }

  async countActiveSuperAdmins(): Promise<number> {
    return this.countUsers({ role: 'super_admin', status: 'active' })
  }

  // ---------------------------------------------------------------- sessions
  async createSession(session: Session): Promise<void> {
    await this.sessions.insertOne(toDoc(session))
  }

  async findSession(id: string): Promise<Session | null> {
    const doc = await this.sessions.findOne({ _id: id })
    return doc ? fromDoc<Session>(doc) : null
  }

  async touchSession(id: string, at: Date): Promise<void> {
    await this.sessions.updateOne({ _id: id }, { $set: { lastSeenAt: at } })
  }

  async deleteSession(id: string): Promise<void> {
    await this.sessions.deleteOne({ _id: id })
  }

  async listUserSessions(userId: string): Promise<Session[]> {
    const docs = await this.sessions.find({ userId }).sort({ lastSeenAt: -1 }).limit(50).toArray()
    return docs.map((doc) => fromDoc<Session>(doc))
  }

  async deleteUserSessions(userId: string, exceptId?: string): Promise<number> {
    const result = await this.sessions.deleteMany(exceptId ? { userId, _id: { $ne: exceptId } } : { userId })
    return result.deletedCount
  }

  // ---------------------------------------------------------------- packages
  async listPackages(): Promise<Package[]> {
    const docs = await this.packages.find({}).sort({ sort: 1 }).toArray()
    return docs.map((doc) => toPackage(doc))
  }

  async findPackage(id: PackageId): Promise<Package | null> {
    const doc = await this.packages.findOne({ _id: id })
    return doc ? toPackage(doc) : null
  }

  async updatePackage(id: PackageId, changes: PackageChanges, by: string, now: Date): Promise<Package | null> {
    const doc = await this.packages.findOneAndUpdate({ _id: id }, { $set: { ...defined(changes), updatedAt: now, updatedBy: by } }, { returnDocument: 'after' })
    return doc ? toPackage(doc) : null
  }

  async clearRecommended(exceptId: PackageId, by: string, now: Date): Promise<void> {
    await this.packages.updateMany({ _id: { $ne: exceptId }, recommended: true }, { $set: { recommended: false, updatedAt: now, updatedBy: by } })
  }

  // ---------------------------------------------------------------- pages
  async createPage(page: Page): Promise<void> {
    await this.pages.insertOne(toDoc(page))
  }

  async findPage(id: string): Promise<Page | null> {
    const doc = await this.pages.findOne({ _id: id })
    return doc ? toPage(doc) : null
  }

  async findPagesByIds(ids: readonly string[]): Promise<Page[]> {
    if (!ids.length) return []
    const docs = await this.pages.find(where<PageDoc>({ _id: { $in: [...new Set(ids)] } })).toArray()
    return docs.map((doc) => toPage(doc))
  }

  async updatePage(id: string, patch: PagePatch, now: Date): Promise<Page | null> {
    const doc = await this.pages.findOneAndUpdate({ _id: id }, { $set: { ...defined(patch), updatedAt: now } }, { returnDocument: 'after' })
    return doc ? toPage(doc) : null
  }

  async listPages({ limit, before, q, ownerId, status, plan, platform, now }: PageQuery): Promise<Page[]> {
    const filter: Record<string, unknown> = { ...planFilter(plan, now) }
    if (before) filter.createdAt = { $lt: before }
    if (ownerId) filter.ownerId = ownerId
    if (platform) filter.platform = platform
    if (status) filter.status = status
    if (q) filter.$or = [{ name: searchable(q) }, { url: searchable(q) }, { externalId: searchable(q) }]
    const docs = await this.pages.find(where<PageDoc>(filter)).sort({ createdAt: -1 }).limit(limit).toArray()
    return docs.map((doc) => toPage(doc))
  }

  async countPages({ status, plan, now }: { status?: PageStatus; plan?: PlanState; now: Date }): Promise<number> {
    return this.pages.countDocuments(where<PageDoc>({ ...defined({ status }), ...planFilter(plan, now) }))
  }

  async listEndedPlans(now: Date, limit: number): Promise<Page[]> {
    // `closedAt: null` also matches plans saved before the field was kept.
    const docs = await this.pages.find(where<PageDoc>({ 'plan.endsAt': { $lte: now }, 'plan.closedAt': null })).sort({ 'plan.endsAt': 1 }).limit(limit).toArray()
    return docs.map((doc) => toPage(doc))
  }

  async listEndingPlans(after: Date, until: Date, limit: number): Promise<Page[]> {
    // Told already of this very end: left out (an absent `endingNoticeFor` is never equal to the end).
    const docs = await this.pages
      .find(where<PageDoc>({ 'plan.endsAt': { $gt: after, $lte: until }, 'plan.closedAt': null, $expr: { $ne: ['$plan.endingNoticeFor', '$plan.endsAt'] } }))
      .sort({ 'plan.endsAt': 1 })
      .limit(limit)
      .toArray()
    return docs.map((doc) => toPage(doc))
  }

  // ---------------------------------------------------------------- orders
  async createOrder(order: Order): Promise<void> {
    await this.orders.insertOne(toDoc(order))
  }

  async findOrder(id: string): Promise<Order | null> {
    const doc = await this.orders.findOne({ _id: id })
    return doc ? fromDoc<Order>(doc) : null
  }

  async updateOrder(id: string, patch: OrderPatch, now: Date, whenStatus?: OrderStatus): Promise<Order | null> {
    const filter = where<OrderDoc>(whenStatus ? { _id: id, status: whenStatus } : { _id: id })
    const doc = await this.orders.findOneAndUpdate(filter, { $set: { ...defined(patch), updatedAt: now } }, { returnDocument: 'after' })
    return doc ? fromDoc<Order>(doc) : null
  }

  async findOrderByFastpayId(fastpayId: string): Promise<Order | null> {
    const doc = await this.orders.findOne(where<OrderDoc>({ 'fastpay.attempts': fastpayId }))
    return doc ? fromDoc<Order>(doc) : null
  }

  async listWaitingFastpayOrders(since: Date, limit: number): Promise<Order[]> {
    const docs = await this.orders
      .find(where<OrderDoc>({ $or: [{ status: 'pending' }, { status: 'cancelled', cancelledBy: 'customer' }], 'fastpay.attempts.0': { $exists: true }, updatedAt: { $gte: since } }))
      .sort({ updatedAt: -1 })
      .limit(limit)
      .toArray()
    return docs.map((doc) => fromDoc<Order>(doc))
  }

  async listOrders({ limit, before, status, userId, pageId }: OrderQuery): Promise<Order[]> {
    const filter: Record<string, unknown> = defined({ status, userId, pageId })
    if (before) filter.createdAt = { $lt: before }
    const docs = await this.orders.find(where<OrderDoc>(filter)).sort({ createdAt: -1 }).limit(limit).toArray()
    return docs.map((doc) => fromDoc<Order>(doc))
  }

  async countOrders({ status }: { status?: OrderStatus }): Promise<number> {
    return this.orders.countDocuments(where<OrderDoc>(defined({ status })))
  }

  async paidOrdersSince(from: Date): Promise<Order[]> {
    const docs = await this.orders.find({ status: 'paid', paidAt: { $gte: from } }).sort({ paidAt: 1 }).limit(100_000).toArray()
    return docs.map((doc) => fromDoc<Order>(doc))
  }

  async salesTotal(): Promise<{ count: number; amount: number }> {
    const [row] = await this.orders
      .aggregate<{ count: number; amount: number }>([{ $match: { status: 'paid' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }])
      .toArray()
    return { count: row?.count ?? 0, amount: row?.amount ?? 0 }
  }

  // ---------------------------------------------------------------- special offers
  async createSpecialOffer(offer: SpecialOffer): Promise<void> {
    await this.specialOffers.insertOne(toDoc(offer))
  }

  async findSpecialOffer(id: string): Promise<SpecialOffer | null> {
    const doc = await this.specialOffers.findOne({ _id: id })
    return doc ? offerOf(doc) : null
  }

  async openSpecialOffers(pageIds: readonly string[]): Promise<SpecialOffer[]> {
    if (pageIds.length === 0) return []
    const docs = await this.specialOffers
      .find(where<SpecialOfferDoc>({ pageId: { $in: [...pageIds] }, status: 'open' }))
      .sort({ createdAt: -1 })
      .toArray()
    // The newest of each page (sending another replaces one, so there is rarely more).
    const newest = new Map<string, SpecialOffer>()
    for (const doc of docs) if (!newest.has(doc.pageId)) newest.set(doc.pageId, offerOf(doc))
    return [...newest.values()]
  }

  async weeklyOfferUsersSince(userIds: readonly string[], since: Date): Promise<string[]> {
    if (userIds.length === 0) return []
    const found = await this.specialOffers.distinct('userId', where<SpecialOfferDoc>({ userId: { $in: [...userIds] }, percent: { $gt: 0 }, createdAt: { $gte: since } }))
    return found.filter((id): id is string => typeof id === 'string')
  }

  async updateSpecialOffer(id: string, patch: SpecialOfferPatch, now: Date, whenStatus?: SpecialOfferStatus): Promise<SpecialOffer | null> {
    const filter = where<SpecialOfferDoc>(whenStatus ? { _id: id, status: whenStatus } : { _id: id })
    const doc = await this.specialOffers.findOneAndUpdate(filter, { $set: { ...defined(patch), updatedAt: now } }, { returnDocument: 'after' })
    return doc ? offerOf(doc) : null
  }

  // ---------------------------------------------------------------- notices
  async createNotice(notice: Notice): Promise<void> {
    await this.notices.insertOne(toDoc(notice))
  }

  async listNotices({ limit, before, userId, kind }: { limit: number; before?: Date; userId?: string; kind?: NoticeKind }): Promise<Notice[]> {
    const filter: Record<string, unknown> = userId ? { $or: [{ audience: 'all' }, { userId }] } : {}
    if (before) filter.createdAt = { $lt: before }
    if (kind) filter.kind = kind
    const docs = await this.notices.find(where<NoticeDoc>(filter)).sort({ createdAt: -1 }).limit(limit).toArray()
    return docs.map((doc) => toNotice(doc))
  }

  async deleteNotices({ userId, kind }: { userId: string; kind?: NoticeKind }): Promise<number> {
    const filter: Record<string, unknown> = { userId }
    if (kind) filter.kind = kind
    const result = await this.notices.deleteMany(where<NoticeDoc>(filter))
    return result.deletedCount
  }

  async deleteNotice(id: string): Promise<boolean> {
    const result = await this.notices.deleteOne({ _id: id })
    return result.deletedCount === 1
  }

  // ---------------------------------------------------------------- app settings
  async getAppSettings(): Promise<AppSettings> {
    const doc = await this.settings.findOne({ _id: 'app' })
    if (!doc) return withDefaults({})
    const { _id, ...settings } = doc
    void _id
    return withDefaults(settings)
  }

  async saveAppSettings(settings: AppSettings): Promise<void> {
    await this.settings.updateOne({ _id: 'app' }, { $set: settings }, { upsert: true })
  }

  // ---------------------------------------------------------------- notifications on devices
  async savePushSubscription(subscription: PushSubscription): Promise<void> {
    // Upserted under the filter's _id.
    await this.pushSubscriptions.replaceOne({ _id: pushId(subscription.endpoint) }, { ...subscription }, { upsert: true })
  }

  async listPushSubscriptions(userId: string): Promise<PushSubscription[]> {
    const docs = await this.pushSubscriptions.find({ userId }).limit(50).toArray()
    return docs.map(toPushSubscription)
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    return (await this.pushSubscriptions.deleteOne({ _id: pushId(endpoint) })).deletedCount === 1
  }

  async deletePushSubscriptionsOf(userId: string): Promise<number> {
    return (await this.pushSubscriptions.deleteMany({ userId })).deletedCount
  }

  async getPushKeys(): Promise<PushKeys | null> {
    const doc = await this.pushKeys.findOne({ _id: 'push' })
    if (!doc) return null
    const { _id, ...keys } = doc
    void _id
    return keys
  }

  async savePushKeys(keys: PushKeys): Promise<PushKeys> {
    // Inserted only if there are none: two starts at once keep the same keys.
    await this.pushKeys.updateOne({ _id: 'push' }, { $setOnInsert: keys }, { upsert: true })
    return (await this.getPushKeys()) ?? keys
  }

  // ---------------------------------------------------------------- logs
  async addEvent(event: LogEvent): Promise<void> {
    await this.events.insertOne(toDoc(event))
  }

  async listEvents({ limit, before, kind, userId }: { limit: number; before?: Date; kind?: EventKind; userId?: string }): Promise<LogEvent[]> {
    const filter: Record<string, unknown> = defined({ kind, userId })
    if (before) filter.at = { $lt: before }
    const docs = await this.events.find(where<EventDoc>(filter)).sort({ at: -1 }).limit(limit).toArray()
    return docs.map((doc) => fromDoc<LogEvent>(doc))
  }

  async countEvents(kind: EventKind, since: Date): Promise<number> {
    return this.events.countDocuments({ kind, at: { $gte: since } })
  }

  async deleteEventsOf(userId: string): Promise<number> {
    return (await this.events.deleteMany({ userId })).deletedCount
  }

  // ---------------------------------------------------------------- the free plan's marks
  async saveFreeMarks(marks: readonly FreeMark[]): Promise<void> {
    // Made once; a later time never replaces an earlier one.
    for (const mark of marks) {
      await this.freeMarks.updateOne({ _id: mark.id }, { $min: { at: mark.at } }, { upsert: true })
    }
  }

  async findFreeMarks(ids: readonly string[]): Promise<FreeMark[]> {
    if (!ids.length) return []
    const docs = await this.freeMarks.find({ _id: { $in: [...new Set(ids)] } }).toArray()
    return docs.map((doc) => fromDoc<FreeMark>(doc))
  }

  // ---------------------------------------------------------------- an account deleted
  async deletePagesOf(ownerId: string): Promise<number> {
    const ids = (await this.pages.find({ ownerId }, { projection: { _id: 1 } }).toArray()).map((doc) => doc._id)
    if (!ids.length) return 0
    await this.links.deleteMany({ _id: { $in: ids } })
    await this.postSettings.deleteMany({ pageId: { $in: ids } })
    await this.replyJobs.deleteMany({ pageId: { $in: ids } })
    await this.offers.deleteMany({ pageId: { $in: ids } })
    return (await this.pages.deleteMany({ _id: { $in: ids } })).deletedCount
  }

  async deleteUser(id: string): Promise<boolean> {
    return (await this.users.deleteOne({ _id: id })).deletedCount === 1
  }

  // ---------------------------------------------------------------- audit
  async addAudit(entry: AuditEntry): Promise<void> {
    await this.audit.insertOne(toDoc(entry))
  }

  async listAudit(limit: number, before?: Date): Promise<AuditEntry[]> {
    const docs = await this.audit
      .find(before ? { at: { $lt: before } } : {})
      .sort({ at: -1 })
      .limit(limit)
      .toArray()
    return docs.map((doc) => fromDoc<AuditEntry>(doc))
  }

  // ---------------------------------------------------------------- Facebook
  async findUserByFacebookId(facebookId: string): Promise<User | null> {
    const doc = await this.users.findOne({ facebookId })
    return doc ? toUser(doc) : null
  }

  async findPageByExternalId(platform: Platform, externalId: string): Promise<Page | null> {
    const doc = await this.pages.findOne({ platform, externalId }, { sort: { createdAt: 1 } })
    return doc ? toPage(doc) : null
  }

  async savePageLink(link: PageLink): Promise<void> {
    const { pageId, ...rest } = link
    await this.links.replaceOne({ _id: pageId }, rest, { upsert: true })
  }

  async findPageLink(pageId: string): Promise<PageLink | null> {
    const doc = await this.links.findOne({ _id: pageId })
    return doc ? toLink(doc) : null
  }

  async listPageLinks(pageIds: readonly string[]): Promise<PageLink[]> {
    if (!pageIds.length) return []
    const docs = await this.links.find(where<LinkDoc>({ _id: { $in: [...new Set(pageIds)] } })).toArray()
    return docs.map(toLink)
  }

  async deletePageLink(pageId: string): Promise<void> {
    await this.links.deleteOne({ _id: pageId })
  }

  async listTemplates(ownerId: string): Promise<Template[]> {
    const docs = await this.templates.find({ ownerId }).sort({ createdAt: -1 }).limit(1000).toArray()
    return docs.map((doc) => toTemplate(doc))
  }

  async findTemplate(id: string): Promise<Template | null> {
    const doc = await this.templates.findOne({ _id: id })
    return doc ? toTemplate(doc) : null
  }

  async saveTemplate(template: Template): Promise<void> {
    const { _id, ...rest } = toDoc(template)
    await this.templates.replaceOne({ _id }, rest, { upsert: true })
  }

  async deleteTemplate(id: string): Promise<boolean> {
    const result = await this.templates.deleteOne({ _id: id })
    return result.deletedCount > 0
  }

  async deleteTemplatesOf(ownerId: string): Promise<number> {
    const result = await this.templates.deleteMany({ ownerId })
    return result.deletedCount
  }

  async listPostSettings(pageId: string): Promise<PostSetting[]> {
    const docs = await this.postSettings.find({ pageId }).limit(2000).toArray()
    return docs.map((doc) => fromDoc<PostSetting>(doc))
  }

  async findPostSetting(pageId: string, postId: string): Promise<PostSetting | null> {
    const doc = await this.postSettings.findOne({ _id: `${pageId}:${postId}` })
    return doc ? fromDoc<PostSetting>(doc) : null
  }

  async savePostSetting(setting: PostSetting): Promise<void> {
    const { _id, ...rest } = toDoc(setting)
    await this.postSettings.replaceOne({ _id }, rest, { upsert: true })
  }

  async changePostSetting(fresh: PostSetting, change: PostChange, expected: PostVersions, now: Date): Promise<PostSetting | null> {
    const { _id, ...inserted } = toDoc(fresh)
    // The post's record first, when it has none (one already there is left as it is).
    try {
      await this.postSettings.updateOne({ _id }, { $setOnInsert: defined(inserted) }, { upsert: true })
    } catch (error) {
      // Made at the same moment by another change: it is there now.
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error
    }
    // Every setting as it was read (a record saved before versions has none: 0), so nothing changed since is overwritten.
    const unchanged = POST_SWITCHES.map((key) =>
      expected[key] === 0 ? { $or: [{ [`versions.${key}`]: 0 }, { [`versions.${key}`]: { $exists: false } }] } : { [`versions.${key}`]: expected[key] },
    )
    const set = defined(change.set)
    const switches = Object.keys(set) as PostSwitch[]
    const doc = await this.postSettings.findOneAndUpdate(
      where<PostSettingDoc>({ _id, $and: unchanged }),
      // Dotted paths (see where): the driver's type cannot follow them.
      {
        $set: defined({ ...set, ...change.seen, activatedAt: change.activatedAt, offReason: change.offReason, updatedAt: now }),
        ...(switches.length ? { $inc: Object.fromEntries(switches.map((key) => [`versions.${key}`, 1])) } : {}),
      } as unknown as UpdateFilter<PostSettingDoc>,
      { returnDocument: 'after' },
    )
    return doc ? fromDoc<PostSetting>(doc) : null
  }

  async countActivePosts(pageId: string): Promise<number> {
    return this.postSettings.countDocuments({ pageId, active: true })
  }

  async countActivatedBefore(pageId: string, activatedAt: Date): Promise<number> {
    return this.postSettings.countDocuments({ pageId, active: true, activatedAt: { $lt: activatedAt } })
  }

  async releaseTemplate(templateId: string, now: Date): Promise<PostSettingChange[]> {
    const changes: PostSettingChange[] = []
    const ids = (await this.postSettings.find({ templateId }, { projection: { _id: 1 } }).toArray()).map((doc) => doc._id)
    for (const _id of ids) {
      // Each post in one step, as templateReleased says: replies on go off with the reason. One turned on or off
      // meanwhile is tried again as it is then (one no longer using the template is left).
      for (let attempt = 0; attempt < 4; attempt++) {
        const on = attempt % 2 === 0
        const was = await this.postSettings.findOneAndUpdate(
          { _id, templateId, active: on },
          (on
            ? { $set: { templateId: null, active: false, offReason: 'template_deleted', updatedAt: now }, $inc: { 'versions.templateId': 1, 'versions.active': 1 } }
            : { $set: { templateId: null, updatedAt: now }, $inc: { 'versions.templateId': 1 } }) as unknown as UpdateFilter<PostSettingDoc>,
          { returnDocument: 'before' },
        )
        if (!was) continue
        const before = fromDoc<PostSetting>(was)
        changes.push({ before, after: templateReleased(before, now) })
        break
      }
    }
    return changes
  }

  async deactivatePosts(pageId: string, reason: PostOffReason | null, now: Date): Promise<PostSettingChange[]> {
    const changes: PostSettingChange[] = []
    const ids = (await this.postSettings.find({ pageId, active: true }, { projection: { _id: 1 } }).toArray()).map((doc) => doc._id)
    for (const _id of ids) {
      // Each post in one step, as switchedOff says; one turned off meanwhile (by its owner) is not this change's.
      const was = await this.postSettings.findOneAndUpdate(
        { _id, active: true },
        { $set: { active: false, offReason: reason, updatedAt: now }, $inc: { 'versions.active': 1 } } as unknown as UpdateFilter<PostSettingDoc>,
        { returnDocument: 'before' },
      )
      if (!was) continue
      const before = fromDoc<PostSetting>(was)
      changes.push({ before, after: switchedOff(before, reason, now) })
    }
    return changes
  }

  async listPlanlessWithActivePosts(limit: number): Promise<string[]> {
    const ids = (await this.postSettings.distinct('pageId', { active: true })) as string[]
    if (!ids.length) return []
    // Said outright: a record with no word on its plan at all is not taken for one without a plan.
    const docs = await this.pages.find(where<PageDoc>({ _id: { $in: ids }, plan: { $type: 'null' } }), { projection: { _id: 1 } }).limit(limit).toArray()
    return docs.map((doc) => doc._id)
  }

  async addReplyJob(job: ReplyJob): Promise<boolean> {
    try {
      await this.replyJobs.insertOne(toDoc(job))
      return true
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false
      throw error
    }
  }

  async findReplyJob(id: string): Promise<ReplyJob | null> {
    const doc = await this.replyJobs.findOne({ _id: id })
    return doc ? toReplyJob(doc) : null
  }

  async updateReplyJob(id: string, patch: ReplyJobPatch, now: Date): Promise<void> {
    await this.replyJobs.updateOne({ _id: id }, { $set: { ...defined(patch), updatedAt: now } })
  }

  async pendingReplyJobs(since: Date, limit: number): Promise<ReplyJob[]> {
    const docs = await this.replyJobs
      .find({ status: 'pending', createdAt: { $gte: since } })
      .sort({ createdAt: 1 })
      .limit(limit)
      .toArray()
    return docs.map((doc) => toReplyJob(doc))
  }

  async countReplies(pageId: string, since: Date): Promise<number> {
    return this.replyJobs.countDocuments({ pageId, replied: true, createdAt: { $gte: since } })
  }

  async replyStats(pageId: string, since: Date): Promise<ReplyStatRow[]> {
    // Counted in the database, one row per day (Erbil time, UTC+3 all year) and post: the jobs themselves never
    // leave it. At most 31 days × the page's posts; the cap is only a guard.
    const match = { $match: { pageId, createdAt: { $gte: since }, error: { $ne: 'own_comment' } } }
    const day = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+03:00' } }
    const [rows, asked] = await Promise.all([
      this.replyJobs
        .aggregate<{ _id: { day: string; postId: string }; comments: number; replied: number; liked: number; messaged: number; notMessaged: number }>([
          match,
          {
            $group: {
              _id: { day, postId: '$postId' },
              comments: { $sum: 1 },
              replied: { $sum: { $cond: ['$replied', 1, 0] } },
              liked: { $sum: { $cond: ['$liked', 1, 0] } },
              messaged: { $sum: { $cond: ['$messaged', 1, 0] } },
              notMessaged: { $sum: { $cond: [{ $in: ['$error', [...MESSAGE_NOT_SENT]] }, 1, 0] } },
            },
          },
          { $limit: 20_000 },
        ])
        .toArray(),
      // The questions the comments asked: one row per day, post and question.
      this.replyJobs
        .aggregate<{ _id: { day: string; postId: string; topic: string }; count: number }>([
          match,
          { $match: { 'topics.0': { $exists: true } } },
          { $unwind: '$topics' },
          { $group: { _id: { day, postId: '$postId', topic: '$topics' }, count: { $sum: 1 } } },
          { $limit: 50_000 },
        ])
        .toArray(),
    ])
    const found = new Map(rows.map(({ _id, ...counts }) => [`${_id.day}|${_id.postId}`, { day: _id.day, postId: _id.postId, ...counts, topics: {} as Record<string, number> }]))
    for (const { _id, count } of asked) {
      const row = found.get(`${_id.day}|${_id.postId}`)
      if (row && typeof _id.topic === 'string') row.topics[_id.topic] = count
    }
    return [...found.values()]
  }

  // ---------------------------------------------------------------- pictures and offers
  async addMedia(media: Media): Promise<void> {
    try {
      await this.media.insertOne(toDoc(media))
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ConflictError('duplicate')
      throw error
    }
  }

  async findMedia(id: string): Promise<Media | null> {
    const doc = await this.media.findOne({ _id: id }, { promoteBuffers: true })
    return doc ? toMedia(doc) : null
  }

  async findOwnMedia(ownerId: string, ids: readonly string[]): Promise<Omit<Media, 'data'>[]> {
    if (!ids.length) return []
    const docs = await this.media.find(where<MediaDoc>({ _id: { $in: [...new Set(ids)] }, ownerId }), { projection: { data: 0 } }).toArray()
    return docs.map((doc) => {
      const { data, ...rest } = fromDoc<Media>(doc)
      void data
      return rest
    })
  }

  async countMediaOf(ownerId: string, kind: 'image' | 'voice' = 'image'): Promise<number> {
    return this.media.countDocuments(where<MediaDoc>({ ownerId, type: kind === 'voice' ? 'audio/wav' : { $ne: 'audio/wav' } }))
  }

  async unusedMedia(before: Date, limit: number): Promise<string[]> {
    const old = await this.media.find(where<MediaDoc>({ createdAt: { $lt: before } }), { projection: { _id: 1 } }).sort({ createdAt: 1 }).limit(limit).toArray()
    if (!old.length) return []
    const ids = old.map((doc) => doc._id)
    const used = await this.mediaUsed(ids)
    return ids.filter((id) => !used.has(id))
  }

  /** Which of these files a template or an offer still waiting uses. */
  private async mediaUsed(ids: readonly string[]): Promise<Set<string>> {
    const some = { $in: [...ids] }
    // A template uses a file in its message (pictures, recordings) or in its questions' answers.
    const [templates, offers] = await Promise.all([
      this.templates
        .find(
          where<TemplateDoc>({
            $or: [{ images: some }, { 'topics.images': some }, { 'voice.media': some }, { 'voice.mediaAr': some }, { 'topics.voice.media': some }, { 'topics.voice.mediaAr': some }],
          }),
          { projection: { images: 1, 'topics.images': 1, voice: 1, 'topics.voice': 1 } },
        )
        .toArray(),
      // An offer still waiting for its tap (or being sent) needs the files its blocks hold.
      this.offers
        .find(where<OfferDoc>({ status: { $in: ['pending', 'sending'] }, $or: [{ images: some }, { 'rest.images': some }, { 'rest.voice': some }] }), { projection: { images: 1, rest: 1 } })
        .toArray(),
    ])
    const voiceIds = (voice: { media?: string; mediaAr?: string | null } | null | undefined) => [voice?.media, voice?.mediaAr].filter((id): id is string => typeof id === 'string')
    return new Set<string>([
      ...templates.flatMap((doc) => [...(doc.images ?? []), ...voiceIds(doc.voice), ...(doc.topics ?? []).flatMap((topic) => [...(topic.images ?? []), ...voiceIds(topic.voice)])]),
      ...offers.flatMap((doc) => [...(doc.images ?? []), ...(doc.rest?.images ?? []), ...(doc.rest?.voice ? [doc.rest.voice] : [])]),
    ])
  }

  async deleteMedia(ids: readonly string[]): Promise<number> {
    if (!ids.length) return 0
    const result = await this.media.deleteMany(where<MediaDoc>({ _id: { $in: [...new Set(ids)] } }))
    return result.deletedCount
  }

  async deleteMediaOf(ownerId: string): Promise<number> {
    const result = await this.media.deleteMany({ ownerId })
    return result.deletedCount
  }

  async addReplyOffer(offer: ReplyOffer): Promise<void> {
    await this.offers.insertOne(toDoc(offer))
  }

  async findReplyOffer(id: string): Promise<ReplyOffer | null> {
    const doc = await this.offers.findOne({ _id: id })
    return doc ? toReplyOffer(doc) : null
  }

  async claimReplyOffer(id: string, now: Date): Promise<ReplyOffer | null> {
    // The first claim notes when the other blocks were taken (a retry keeps it): a pipeline update, as $min does not order null before a date.
    const doc = await this.offers.findOneAndUpdate(
      where<OfferDoc>({ _id: id, status: 'pending' }),
      [{ $set: { status: 'sending', updatedAt: now, restSentAt: { $ifNull: ['$restSentAt', now] } } }],
      { returnDocument: 'after' },
    )
    return doc ? toReplyOffer(doc) : null
  }

  async findWaitingReplyOffer(pageId: string, recipientId: string, now: Date): Promise<ReplyOffer | null> {
    const doc = await this.offers.findOne(
      where<OfferDoc>({ pageId, recipientId, status: 'pending', 'rest.blocks.0': { $exists: true }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }),
      { sort: { createdAt: -1 } },
    )
    return doc ? toReplyOffer(doc) : null
  }

  async updateReplyOffer(id: string, patch: ReplyOfferPatch, now: Date): Promise<void> {
    await this.offers.updateOne({ _id: id }, { $set: { ...defined(patch), updatedAt: now } })
  }

  async retryableReplyOffers(since: Date, limit: number): Promise<ReplyOffer[]> {
    const docs = await this.offers
      .find(where<OfferDoc>({ updatedAt: { $gte: since }, $or: [{ status: 'sending' }, { status: 'pending', attempts: { $gt: 0 } }] }))
      .sort({ updatedAt: 1 })
      .limit(limit)
      .toArray()
    return docs.map((doc) => toReplyOffer(doc))
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Connects (waiting up to a minute for the database to start), then prepares indexes and packages. */
export async function connectMongo(url: string, log: Logger, appName: string): Promise<MongoStore> {
  const client = new MongoClient(url, { appName, serverSelectionTimeoutMS: 5000, maxPoolSize: 50 })
  for (let attempt = 1; ; attempt += 1) {
    try {
      await client.connect()
      break
    } catch (error) {
      if (attempt >= 30) throw error
      log.warn('db.waiting', { attempt, error })
      await sleep(2000)
    }
  }
  const store = new MongoStore(client)
  await store.prepare(new Date())
  return store
}
