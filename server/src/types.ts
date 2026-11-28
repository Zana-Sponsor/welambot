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
}

/** A message to every customer, or to one. */
export interface Notice {
  id: string
  audience: 'all' | 'user'
  userId: string | null
  title: string
  body: string
  createdAt: Date
  createdBy: string
}

/** Whether customers can use Welambot now; when closed, the message they see. */
export interface AppSettings {
  open: boolean
  message: string
  updatedAt: Date
  updatedBy: string | null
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

