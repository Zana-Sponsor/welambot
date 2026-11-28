import { MongoClient, MongoServerError, type Collection, type Db } from 'mongodb'
import type { Logger } from './log.ts'
import { DEFAULT_PACKAGES } from './packages.ts'
import { ConflictError, defined, type Store, type UserPatch } from './store.ts'
import type { AuditEntry, Package, PackageChanges, PackageId, Role, Session, User, UserStatus } from './types.ts'

/*
 * The MongoDB store. The database runs in its own container on a network with no way out, with its own
 * account for the API (read and write on the welambot database only).
 */

interface UserDoc {
  _id: string
  email: string | null
  name: string
  role: Role
  status: UserStatus
  passwordHash: string | null
  facebookId: string | null
  createdAt: Date
  updatedAt: Date
  lastLoginAt: Date | null
}

interface SessionDoc {
  _id: string
  userId: string
  createdAt: Date
  expiresAt: Date
  lastSeenAt: Date
  ip: string
  userAgent: string
}

interface PackageDoc {
  _id: PackageId
  price: number
  months: number
  postLimit: number
  recommended: boolean
  salePrice: number | null
  saleEndsAt: Date | null
  sort: number
  updatedAt: Date
  updatedBy: string | null
}

interface AuditDoc {
  _id: string
  at: Date
  actorId: string | null
  action: string
  target: string | null
  ip: string | null
  details: Record<string, unknown>
}

const toUser = ({ _id, ...rest }: UserDoc): User => ({ id: _id, ...rest })
const toSession = ({ _id, ...rest }: SessionDoc): Session => ({ id: _id, ...rest })
const toPackage = ({ _id, ...rest }: PackageDoc): Package => ({ id: _id, ...rest })
const toAudit = ({ _id, ...rest }: AuditDoc): AuditEntry => ({ id: _id, ...rest })

const AUDIT_KEEP_SECONDS = 400 * 24 * 60 * 60

export class MongoStore implements Store {
  private readonly client: MongoClient
  private readonly users: Collection<UserDoc>
  private readonly sessions: Collection<SessionDoc>
  private readonly packages: Collection<PackageDoc>
  private readonly audit: Collection<AuditDoc>
  private readonly db: Db

  constructor(client: MongoClient) {
    this.client = client
    this.db = client.db()
    this.users = this.db.collection<UserDoc>('users')
    this.sessions = this.db.collection<SessionDoc>('sessions')
    this.packages = this.db.collection<PackageDoc>('packages')
    this.audit = this.db.collection<AuditDoc>('audit')
  }

  /** Indexes (unique e-mails, sessions and old audit entries that remove themselves) and the starting packages. */
  async prepare(now: Date): Promise<void> {
    await this.users.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } })
    await this.users.createIndex({ facebookId: 1 }, { unique: true, partialFilterExpression: { facebookId: { $type: 'string' } } })
    await this.users.createIndex({ createdAt: -1 })
    await this.users.createIndex({ role: 1, status: 1 })
    await this.sessions.createIndex({ userId: 1 })
    await this.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    await this.audit.createIndex({ at: 1 }, { expireAfterSeconds: AUDIT_KEEP_SECONDS })
    for (const { id, ...pkg } of DEFAULT_PACKAGES) {
      await this.packages.updateOne({ _id: id }, { $setOnInsert: { ...pkg, updatedAt: now, updatedBy: null } }, { upsert: true })
    }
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

  async findUserById(id: string): Promise<User | null> {
    const doc = await this.users.findOne({ _id: id })
    return doc ? toUser(doc) : null
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const doc = await this.users.findOne({ email })
    return doc ? toUser(doc) : null
  }

  async createUser(user: User): Promise<void> {
    const { id, ...rest } = user
    try {
      await this.users.insertOne({ _id: id, ...rest })
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ConflictError('duplicate')
      throw error
    }
  }

  async updateUser(id: string, patch: UserPatch, now: Date): Promise<User | null> {
    const doc = await this.users.findOneAndUpdate({ _id: id }, { $set: { ...defined(patch), updatedAt: now } }, { returnDocument: 'after' })
    return doc ? toUser(doc) : null
  }

  async listUsers({ limit, before }: { limit: number; before?: Date }): Promise<User[]> {
    const docs = await this.users
      .find(before ? { createdAt: { $lt: before } } : {})
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray()
    return docs.map(toUser)
  }

  async countActiveSuperAdmins(): Promise<number> {
    return this.users.countDocuments({ role: 'super_admin', status: 'active' })
  }

  async createSession(session: Session): Promise<void> {
    const { id, ...rest } = session
    await this.sessions.insertOne({ _id: id, ...rest })
  }

  async findSession(id: string): Promise<Session | null> {
    const doc = await this.sessions.findOne({ _id: id })
    return doc ? toSession(doc) : null
  }

  async touchSession(id: string, at: Date): Promise<void> {
    await this.sessions.updateOne({ _id: id }, { $set: { lastSeenAt: at } })
  }

  async deleteSession(id: string): Promise<void> {
    await this.sessions.deleteOne({ _id: id })
  }

  async deleteUserSessions(userId: string, exceptId?: string): Promise<number> {
    const result = await this.sessions.deleteMany(exceptId ? { userId, _id: { $ne: exceptId } } : { userId })
    return result.deletedCount
  }

  async listPackages(): Promise<Package[]> {
    const docs = await this.packages.find({}).sort({ sort: 1 }).toArray()
    return docs.map(toPackage)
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

  async addAudit(entry: AuditEntry): Promise<void> {
    const { id, ...rest } = entry
    await this.audit.insertOne({ _id: id, ...rest })
  }

  async listAudit(limit: number): Promise<AuditEntry[]> {
    const docs = await this.audit.find({}).sort({ at: -1 }).limit(limit).toArray()
    return docs.map(toAudit)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Connects (waiting up to a minute for the database to start), then prepares indexes and packages. */
export async function connectMongo(url: string, log: Logger, appName: string): Promise<MongoStore> {
  const client = new MongoClient(url, { appName, serverSelectionTimeoutMS: 5000, maxPoolSize: 20 })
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
