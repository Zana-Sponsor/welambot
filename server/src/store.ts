import type { AuditEntry, Package, PackageChanges, PackageId, Role, Session, User, UserStatus } from './types.ts'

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
}

export interface Store {
  /** Whether the database answers. */
  ping(): Promise<boolean>
  close(): Promise<void>

  findUserById(id: string): Promise<User | null>
  findUserByEmail(email: string): Promise<User | null>
  /** Throws ConflictError when the e-mail is taken. */
  createUser(user: User): Promise<void>
  updateUser(id: string, patch: UserPatch, now: Date): Promise<User | null>
  /** Newest first; `before`: only accounts made before then (for the next page). */
  listUsers(options: { limit: number; before?: Date }): Promise<User[]>
  countActiveSuperAdmins(): Promise<number>

  createSession(session: Session): Promise<void>
  findSession(id: string): Promise<Session | null>
  touchSession(id: string, at: Date): Promise<void>
  deleteSession(id: string): Promise<void>
  /** Signs the user out everywhere (except the session `exceptId`). Returns how many sessions ended. */
  deleteUserSessions(userId: string, exceptId?: string): Promise<number>

  /** Ordered by `sort`. */
  listPackages(): Promise<Package[]>
  findPackage(id: PackageId): Promise<Package | null>
  updatePackage(id: PackageId, changes: PackageChanges, by: string, now: Date): Promise<Package | null>
  /** Takes "recommended" off every package except `exceptId`. */
  clearRecommended(exceptId: PackageId, by: string, now: Date): Promise<void>

  addAudit(entry: AuditEntry): Promise<void>
  /** Newest first. */
  listAudit(limit: number): Promise<AuditEntry[]>
}

export class ConflictError extends Error {}

const copy = <T>(value: T): T => structuredClone(value)

/** The same object without the keys whose value is undefined (so a patch never blanks a field by accident). */
export function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>
}

/** The store for tests and local runs: everything in memory, gone when the process ends. */
export class MemoryStore implements Store {
  private readonly users = new Map<string, User>()
  private readonly sessions = new Map<string, Session>()
  private readonly packages = new Map<PackageId, Package>()
  private readonly audit: AuditEntry[] = []
  /** Makes `ping` fail, to test what happens when the database is down. */
  down = false

  constructor(packages: readonly Package[] = []) {
    for (const pkg of packages) this.packages.set(pkg.id, copy(pkg))
  }

  async ping(): Promise<boolean> {
    return !this.down
  }

  async close(): Promise<void> {}

  async findUserById(id: string): Promise<User | null> {
    const user = this.users.get(id)
    return user ? copy(user) : null
  }

  async findUserByEmail(email: string): Promise<User | null> {
    for (const user of this.users.values()) if (user.email === email) return copy(user)
    return null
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

  async listUsers({ limit, before }: { limit: number; before?: Date }): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => !before || user.createdAt < before)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map(copy)
  }

  async countActiveSuperAdmins(): Promise<number> {
    return [...this.users.values()].filter((user) => user.role === 'super_admin' && user.status === 'active').length
  }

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

  async addAudit(entry: AuditEntry): Promise<void> {
    this.audit.push(copy(entry))
  }

  async listAudit(limit: number): Promise<AuditEntry[]> {
    // Newest first; entries made in the same millisecond keep the order they were made in.
    return this.audit
      .slice()
      .reverse()
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, limit)
      .map(copy)
  }

  /** For tests: how many sessions are stored. */
  sessionCount(): number {
    return this.sessions.size
  }
}
