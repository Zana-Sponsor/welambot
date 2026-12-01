/*
 * Welambot's own server (api.welambot.com). Reading the packages needs no account; the price panel signs in
 * as a super admin. The sign-in is a cookie the server sets with HttpOnly, so no script on the page can read
 * it; the browser sends it with each call (credentials: 'include'). The server checks every change itself
 * (role, rules, where the request comes from), whatever this page does.
 */
export const API_URL = 'https://api.welambot.com'

/** A package as the panel and the catalog read it (the shape the price panel was built on). */
export interface PackageRow {
  id: string
  price: number
  months: number
  post_limit: number
  recommended: boolean
  /** Whether customers can have it: the free plan offered, a paid package available to buy (set by an admin). */
  enabled: boolean
  /** The free plan's days (set by an admin). */
  days: number | null
  sale_price: number | null
  sale_ends_at: string | null
  sort: number
}

export type PackagePatch = Partial<Pick<PackageRow, 'price' | 'months' | 'post_limit' | 'recommended' | 'enabled' | 'days' | 'sale_price' | 'sale_ends_at'>>

export interface SignedInUser {
  id?: string
  email: string
  name?: string
  role: 'user' | 'super_admin'
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** The field the server refused, when it names one. */
  readonly field: string | undefined
  /** The rest of the error answer (e.g. the message shown while the app is closed). */
  readonly details: Record<string, unknown>
  constructor(status: number, code: string, field?: string, details: Record<string, unknown> = {}) {
    super(code)
    this.status = status
    this.code = code
    this.field = field
    this.details = details
  }
}

/** A package as the API sends it. */
interface ApiPackage {
  id: string
  price: number
  months: number
  postLimit: number
  recommended: boolean
  /** Older servers send neither: the free plan is then on, for a month's days. */
  enabled?: boolean
  days?: number | null
  salePrice: number | null
  saleEndsAt: string | null
  sort: number
}

const rowOf = (pkg: ApiPackage): PackageRow => ({
  id: pkg.id,
  price: pkg.price,
  months: pkg.months,
  post_limit: pkg.postLimit,
  recommended: pkg.recommended,
  enabled: pkg.enabled ?? true,
  days: pkg.days ?? (pkg.id === 'free' ? Math.max(1, pkg.months * 30) : null),
  sale_price: pkg.salePrice,
  sale_ends_at: pkg.saleEndsAt,
  sort: pkg.sort,
})

async function request(path: string, options: { method?: string; body?: unknown; timeout?: number } = {}): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), options.timeout ?? 10000)
  try {
    return await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    })
  } finally {
    window.clearTimeout(timer)
  }
}

async function failure(response: Response): Promise<ApiError> {
  try {
    const { error, field, ...details } = (await response.json()) as { error?: string; field?: string } & Record<string, unknown>
    return new ApiError(response.status, error ?? 'error', field, details)
  } catch {
    // Not JSON (a proxy's error page): the status says enough.
    return new ApiError(response.status, 'error')
  }
}

/**
 * Calls the API and returns its JSON answer (null for an empty one). Any refusal is an ApiError with the
 * server's code; a network failure or time-out is an ApiError with status 0.
 */
export async function apiCall<T>(path: string, options: { method?: string; body?: unknown; timeout?: number } = {}): Promise<T> {
  let response: Response
  try {
    response = await request(path, options)
  } catch {
    throw new ApiError(0, 'offline')
  }
  if (!response.ok) throw await failure(response)
  if (response.status === 204) return null as T
  return (await response.json()) as T
}

/**
 * Sends a file's bytes as they are (a picture: its own Content-Type) and returns the JSON answer. Errors as
 * apiCall's.
 */
export async function apiUpload<T>(path: string, blob: Blob, timeout = 30000, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob,
      signal: controller.signal,
    })
  } catch {
    throw new ApiError(0, 'offline')
  } finally {
    window.clearTimeout(timer)
  }
  if (!response.ok) throw await failure(response)
  return (await response.json()) as T
}

/** The customer app's screens an admin can pause on their own (the server's list). */
export const PAUSABLE_SCREENS = ['home', 'posts', 'reels', 'templates', 'plans', 'stats', 'profile'] as const
export type PausableScreen = (typeof PAUSABLE_SCREENS)[number]

/** Whether customers can use Welambot now; when closed, the message an admin wrote for them. */
export interface AppStatus {
  open: boolean
  message: string
  /** Screens paused while they are worked on, each with the admin's message (may be empty) and return time. */
  paused: { screen: PausableScreen; message: string; until: string | null }[]
}

/** The paused screens as the server sends them, keeping only screens this version knows. */
export function readPaused(value: unknown): AppStatus['paused'] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown) => {
    const item = entry && typeof entry === 'object' ? (entry as { screen?: unknown; message?: unknown; until?: unknown }) : {}
    const screen = PAUSABLE_SCREENS.find((name) => name === item.screen)
    const until = typeof item.until === 'string' && !Number.isNaN(Date.parse(item.until)) ? item.until : null
    return screen ? [{ screen, message: typeof item.message === 'string' ? item.message : '', until }] : []
  })
}

/** Every package, in the order they are shown, and whether the app is open (one request). */
export async function fetchCatalog(timeout?: number): Promise<{ rows: PackageRow[]; app: AppStatus }> {
  const response = await request('/v1/packages', { timeout })
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { packages: ApiPackage[]; app?: Partial<Record<keyof AppStatus, unknown>> }
  return {
    rows: body.packages.map(rowOf),
    app: { open: body.app?.open !== false, message: typeof body.app?.message === 'string' ? body.app.message : '', paused: readPaused(body.app?.paused) },
  }
}

/** Every package, in the order they are shown. */
export async function fetchPackageRows(timeout?: number): Promise<PackageRow[]> {
  return (await fetchCatalog(timeout)).rows
}

/** Signs in with e-mail and password. Wrong ones: ApiError 401; too many tries: 429. */
export async function signIn(email: string, password: string): Promise<SignedInUser> {
  const response = await request('/v1/auth/login', { method: 'POST', body: { email, password } })
  if (!response.ok) throw await failure(response)
  return ((await response.json()) as { user: SignedInUser }).user
}

/** Who is signed in on this browser, or null. */
export async function currentUser(): Promise<SignedInUser | null> {
  const response = await request('/v1/auth/session')
  if (response.status === 401) return null
  if (!response.ok) throw await failure(response)
  return ((await response.json()) as { user: SignedInUser | null }).user
}

export async function signOut(): Promise<void> {
  await request('/v1/auth/logout', { method: 'POST' })
}

/** Changes one package. Returns the saved package, or null when the server says this account may not. */
export async function savePackage(id: string, patch: PackagePatch): Promise<PackageRow | null> {
  const body: Record<string, unknown> = {}
  if (patch.price !== undefined) body.price = patch.price
  if (patch.months !== undefined) body.months = patch.months
  if (patch.post_limit !== undefined) body.postLimit = patch.post_limit
  if (patch.recommended !== undefined) body.recommended = patch.recommended
  if (patch.enabled !== undefined) body.enabled = patch.enabled
  if (patch.days !== undefined) body.days = patch.days
  if (patch.sale_price !== undefined) body.salePrice = patch.sale_price
  if (patch.sale_ends_at !== undefined) body.saleEndsAt = patch.sale_ends_at
  const response = await request(`/v1/admin/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body })
  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw await failure(response)
  return rowOf(((await response.json()) as { package: ApiPackage }).package)
}
