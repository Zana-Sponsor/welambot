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

export const PACKAGE_IDS = ['free', 'basic', 'pro', 'pro3'] as const
export type PackageId = (typeof PACKAGE_IDS)[number]

export interface Package {
  id: PackageId
  /** Iraqi dinars for the whole package (all its months). */
  price: number
  months: number
  /** How many posts can reply at the same time. */
  postLimit: number
  recommended: boolean
  /** The offer price, below `price`; null when there is no offer. */
  salePrice: number | null
  /** When the offer ends; null: until it is turned off. */
  saleEndsAt: Date | null
  sort: number
  updatedAt: Date
  /** Who changed it last (a user id), or null for the starting values. */
  updatedBy: string | null
}

export type PackageChanges = Partial<Pick<Package, 'price' | 'months' | 'postLimit' | 'recommended' | 'salePrice' | 'saleEndsAt'>>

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
