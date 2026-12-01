import { apiCall, type PausableScreen } from '../../data/api'

/*
 * The admin console's calls to Welambot's server. Every one of them needs a super admin's sign-in; the
 * server checks it (and every rule) itself, whatever this page does. Shapes match server/src/views.ts.
 */

export type Role = 'user' | 'super_admin'
export type UserStatus = 'active' | 'suspended'
export type Platform = 'facebook' | 'instagram'
export type PageStatus = 'active' | 'blocked'
export type PlanState = 'active' | 'expired' | 'none'
export type PlanSource = 'order' | 'admin' | 'free' | 'transfer'
export type PackageId = 'free' | 'basic' | 'pro' | 'pro2' | 'pro3'
export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded'
export type PaymentMethod = 'cash' | 'transfer' | 'fib' | 'fastpay' | 'zaincash' | 'card' | 'gift'
export type EventKind = 'error' | 'activity' | 'security'

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['fib', 'fastpay', 'zaincash', 'cash', 'transfer', 'card', 'gift']
/** Every package, in the order the site lists them (the old Pro, no longer sold, last). */
export const PACKAGE_IDS: readonly PackageId[] = ['free', 'basic', 'pro2', 'pro3', 'pro']

export interface AdminUser {
  id: string
  email: string | null
  name: string
  role: Role
  phone: string | null
  status: UserStatus
  createdAt: string
  updatedAt: string
  lastLoginAt: string | null
  signsInWith: { password: boolean; facebook: boolean }
}

export interface Plan {
  packageId: PackageId
  postLimit: number
  startsAt: string
  endsAt: string
  orderId: string | null
  source: PlanSource
  state: 'active' | 'expired'
  daysLeft: number
}

export interface AdminPage {
  id: string
  ownerId: string
  platform: Platform
  externalId: string | null
  name: string
  url: string | null
  status: PageStatus
  plan: Plan | null
  createdAt: string
  updatedAt: string
}

export interface Order {
  id: string
  userId: string
  pageId: string
  packageId: PackageId
  months: number
  amount: number
  status: OrderStatus
  method: PaymentMethod
  note: string
  createdAt: string
  updatedAt: string
  paidAt: string | null
  createdBy: string | null
  /** Ordered with a special offer an admin sent the page (older orders: none). */
  specialOfferId?: string | null
  /**
   * Paid (or tried) online with FastPay: its ids for the order there, one per try (the newest last), the one
   * paid, and FastPay's transaction id; orders paid otherwise have none.
   */
  fastpay?: { attempts: string[]; paidId: string | null; transactionId: string | null; payer?: string | null; refundId?: string | null } | null
}

/** A special offer an admin sent one page: a package at its own price until a moment, used once. */
export interface SpecialOffer {
  id: string
  pageId: string
  packageId: PackageId
  price: number
  note: string
  endsAt: string
  status: 'open' | 'used' | 'cancelled'
  orderId: string | null
  createdAt: string
  createdBy: string
}

export interface Notice {
  id: string
  audience: 'all' | 'user'
  userId: string | null
  title: string
  body: string
  createdAt: string
  createdBy: string
}

export interface LogEvent {
  id: string
  at: string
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

export interface AuditEntry {
  id: string
  at: string
  actorId: string | null
  action: string
  target: string | null
  ip: string | null
  details: Record<string, unknown>
}

export interface AppState {
  open: boolean
  message: string
  /** Screens of the customer app paused while they are worked on, each with an optional message. */
  paused: { screen: PausableScreen; message: string; until: string | null }[]
  /** Every customer is offered to connect Instagram (older servers send none: off). */
  instagram?: boolean
  updatedAt: string | null
  updatedBy: string | null
}

export type Person = { name: string; email: string | null; role: Role; status: UserStatus }
export type People = Record<string, Person>
export type PageNames = Record<string, { name: string; platform: Platform; ownerId: string }>

export interface Sum {
  count: number
  amount: number
}

export interface Overview {
  app: AppState
  server: { release: string; db: 'up' | 'down'; uptimeSeconds: number; memoryMb: number; node: string; time: string }
  users: { total: number; customers: number; admins: number; suspended: number }
  pages: { total: number; active: number; expired: number; none: number; blocked: number }
  sales: { today: Sum; last7: Sum; last30: Sum; thisMonth: Sum; all: Sum; byDay: DaySum[]; pending: Sum }
  logs: { errors24h: number; security24h: number; activity24h: number }
}

export interface DaySum extends Sum {
  /** yyyy-mm-dd, in Erbil time. */
  day: string
}

export interface SalesReport {
  days: number
  totals: { today: Sum; last7: Sum; last30: Sum; thisMonth: Sum; all: Sum }
  byDay: DaySum[]
  byPackage: (Sum & { id: PackageId })[]
  byMethod: (Sum & { id: PaymentMethod })[]
  pending: Sum
}

export interface Paged {
  next: string | null
}

export type ShopStatus = 'incomplete' | 'received' | 'approved' | 'rejected' | 'shipped' | 'delivered' | 'cancelled'

/** A buyer's order from a page's order form in Messenger (read only here). */
export interface ShopOrder {
  id: string
  /** The order's short code, as the buyer and the owner know it. */
  code: string
  pageId: string
  buyerName: string
  lang: 'ckb' | 'ar'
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
  date: string | null
  message: string | null
  notes: string | null
  status: ShopStatus
  step: string | null
  placedAt: string | null
  createdAt: string
}

/** Facebook sign-in and replies, as the overview shows them. */
export interface FacebookStatus {
  ready: boolean
  appId: string | null
  configId: string | null
  graphVersion: string
  secrets: { appSecret: boolean; tokenKey: boolean }
  addresses: { redirect: string; webhook: string; deauthorize: string; dataDeletion: string }
  verifyToken: string | null
  /** `pageMessages`: the pages' taps on private messages' buttons; `instagram`: Instagram's notifications (null: not set up). */
  webhook: { ok: boolean; pageMessages?: boolean; instagram?: boolean | null; at: string; error: string | null } | null
  pages: { connected: number; total: number; problems: Record<string, number>; messages?: number }
  /** Older servers send none. */
  instagram?: { ready: boolean; configId: string | null; accounts: { connected: number; total: number; problems: Record<string, number>; messages: number } }
}

/** Backups and full images (server/src/backups.ts): what the server's helper reports. */
export type BackupKind = 'daily' | 'pre-deploy' | 'pre-restore' | 'manual'
export type ImageKind = 'auto' | 'admin' | 'manual'
export type OpsAction = 'backup' | 'image' | 'restore-backup' | 'restore-image' | 'refresh'
export interface BackupItem {
  name: string
  kind: BackupKind | string
  at: string
  bytes: number
}
export interface ImageItem {
  id: string
  name: string
  kind: ImageKind
  at: string | null
  expiresAt: string | null
}
export interface OpsTask {
  id: string
  action: OpsAction | string
  target: string | null
  by: string | null
  startedAt: string | null
}
export interface OpsDone extends OpsTask {
  finishedAt: string | null
  ok: boolean
  result: string | null
  removed: string[]
  error: string | null
  detail: string | null
}
export interface OpsState {
  updatedAt: string | null
  bootedAt: string | null
  backups: BackupItem[]
  images: { ready: boolean; problem: string | null; slots: number; server: string | null; items: ImageItem[] }
  disk: { free: number; total: number } | null
  running: OpsTask | null
  last: OpsDone | null
}
export interface Backups {
  /** False where the API has no helper (a local run). */
  available: boolean
  /** Null until the helper has reported once (a minute after the server starts). */
  state: OpsState | null
  /** Requests the helper has not taken yet. */
  waiting: { action: OpsAction | string; target: string | null; at: string }[]
  schedule: { backupAt: string; backupsKept: number; imageAt: string }
  people: People
}

const query = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  const text = search.toString()
  return text ? `?${text}` : ''
}

const id = (value: string) => encodeURIComponent(value)

export const admin = {
  overview: () => apiCall<Overview>('/v1/admin/overview'),
  facebook: () => apiCall<FacebookStatus>('/v1/admin/facebook'),
  subscribeFacebook: () => apiCall<{ ok: boolean; error: string | null }>('/v1/admin/facebook/subscribe', { method: 'POST' }),
  sales: (days: number) => apiCall<SalesReport>(`/v1/admin/sales${query({ days })}`),

  users: (params: { q?: string; role?: Role; status?: UserStatus; before?: string | null; limit?: number }) =>
    apiCall<{ users: AdminUser[] } & Paged>(`/v1/admin/users${query(params)}`),
  user: (userId: string) => apiCall<{ user: AdminUser; pages: AdminPage[]; orders: Order[]; pageNames: PageNames }>(`/v1/admin/users/${id(userId)}`),
  createUser: (body: { name: string; email?: string; phone?: string; role: Role; password?: string }) => apiCall<{ user: AdminUser }>('/v1/admin/users', { method: 'POST', body }),
  updateUser: (userId: string, body: Partial<{ name: string; phone: string | null; role: Role; status: UserStatus }>) =>
    apiCall<{ user: AdminUser }>(`/v1/admin/users/${id(userId)}`, { method: 'PATCH', body }),
  setPassword: (userId: string, password: string) => apiCall<null>(`/v1/admin/users/${id(userId)}/password`, { method: 'POST', body: { password } }),
  signOutEverywhere: (userId: string) => apiCall<{ ended: number }>(`/v1/admin/users/${id(userId)}/sessions`, { method: 'DELETE' }),

  pages: (params: { q?: string; plan?: PlanState; status?: PageStatus; platform?: Platform; ownerId?: string; before?: string | null; limit?: number }) =>
    apiCall<{ pages: AdminPage[]; people: People } & Paged>(`/v1/admin/pages${query(params)}`),
  page: (pageId: string) => apiCall<{ page: AdminPage; owner: AdminUser | null; orders: Order[]; offer?: SpecialOffer | null }>(`/v1/admin/pages/${id(pageId)}`),
  sendOffer: (pageId: string, body: { packageId: PackageId; price: number; endsAt: string; note?: string }) =>
    apiCall<{ page: AdminPage; offer: SpecialOffer }>(`/v1/admin/pages/${id(pageId)}/offer`, { method: 'POST', body }),
  withdrawOffer: (pageId: string) => apiCall<{ page: AdminPage; offer: null }>(`/v1/admin/pages/${id(pageId)}/offer`, { method: 'DELETE' }),
  createPage: (body: { ownerId: string; platform: Platform; name: string; url?: string }) => apiCall<{ page: AdminPage }>('/v1/admin/pages', { method: 'POST', body }),
  updatePage: (pageId: string, body: Partial<{ name: string; url: string | null; status: PageStatus; ownerId: string }>) =>
    apiCall<{ page: AdminPage }>(`/v1/admin/pages/${id(pageId)}`, { method: 'PATCH', body }),
  activatePlan: (pageId: string, body: { packageId: PackageId; months?: number; endsAt?: string }) =>
    apiCall<{ page: AdminPage }>(`/v1/admin/pages/${id(pageId)}/plan`, { method: 'POST', body }),
  removePlan: (pageId: string) => apiCall<{ page: AdminPage }>(`/v1/admin/pages/${id(pageId)}/plan`, { method: 'DELETE' }),
  transferPlan: (pageId: string, toPageId: string) =>
    apiCall<{ from: AdminPage; to: AdminPage }>(`/v1/admin/pages/${id(pageId)}/transfer`, { method: 'POST', body: { toPageId } }),

  orders: (params: { status?: OrderStatus; userId?: string; pageId?: string; before?: string | null; limit?: number }) =>
    apiCall<{ orders: Order[]; people: People; pages: PageNames } & Paged>(`/v1/admin/orders${query(params)}`),
  createOrder: (body: { pageId: string; packageId: PackageId; quantity?: number; amount?: number; method: PaymentMethod; note?: string; paid?: boolean }) =>
    apiCall<{ order: Order; page: AdminPage | null }>('/v1/admin/orders', { method: 'POST', body }),
  /** `toFastpay`: a refund sent back to the FastPay account that paid (orders paid online). */
  setOrderStatus: (orderId: string, status: OrderStatus, note?: string, toFastpay?: boolean) =>
    apiCall<{ order: Order; page: AdminPage | null }>(`/v1/admin/orders/${id(orderId)}/status`, { method: 'POST', body: { status, ...(note ? { note } : {}), ...(toFastpay ? { toFastpay } : {}) } }),

  shopOrders: (params: { status?: ShopStatus | 'placed'; pageId?: string; ownerId?: string; before?: string | null; limit?: number }) =>
    apiCall<{ orders: ShopOrder[]; counts: Partial<Record<ShopStatus, number>>; people: People; pages: PageNames } & Paged>(`/v1/admin/shop-orders${query(params)}`),

  notices: (before?: string | null) => apiCall<{ notices: Notice[]; people: People } & Paged>(`/v1/admin/notifications${query({ before })}`),
  sendNotice: (body: { audience: 'all' | 'user'; userId?: string; title: string; body: string }) => apiCall<{ notice: Notice }>('/v1/admin/notifications', { method: 'POST', body }),
  deleteNotice: (noticeId: string) => apiCall<null>(`/v1/admin/notifications/${id(noticeId)}`, { method: 'DELETE' }),

  app: () => apiCall<{ app: AppState; people: People }>('/v1/admin/app'),
  setApp: (open: boolean, message: string, paused?: AppState['paused']) =>
    apiCall<{ app: AppState; people: People }>('/v1/admin/app', { method: 'PUT', body: paused === undefined ? { open, message } : { open, message, paused } }),
  /** Offers Instagram to every customer, or stops offering it (the app's state otherwise as it is). */
  setInstagram: (app: Pick<AppState, 'open' | 'message'>, instagram: boolean) =>
    apiCall<{ app: AppState; people: People }>('/v1/admin/app', { method: 'PUT', body: { open: app.open, message: app.message, instagram } }),

  logs: (kind: EventKind, before?: string | null) => apiCall<{ events: LogEvent[]; people: People } & Paged>(`/v1/admin/logs${query({ kind, before })}`),
  audit: (before?: string | null) => apiCall<{ entries: AuditEntry[]; people: People } & Paged>(`/v1/admin/audit${query({ before })}`),

  backups: () => apiCall<Backups>('/v1/admin/backups'),
  /** A data backup or a full image now, or the lists again; the server's helper does it within seconds. */
  takeBackup: (action: 'backup' | 'image' | 'refresh') => apiCall<{ ok: boolean; id?: string }>('/v1/admin/backups', { method: 'POST', body: { action } }),
  /** The data back to a backup, or the whole server back to a full image: the server wants the word YES. */
  restoreBackup: (kind: 'backup' | 'image', backupId: string, confirm: string) =>
    apiCall<{ ok: boolean }>('/v1/admin/backups/restore', { method: 'POST', body: { kind, id: backupId, confirm } }),

  changeMyPassword: (current: string, next: string) => apiCall<null>('/v1/auth/password', { method: 'POST', body: { current, next } }),
}
