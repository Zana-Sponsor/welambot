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
  sale_price: number | null
  sale_ends_at: string | null
  sort: number
}

export type PackagePatch = Partial<Pick<PackageRow, 'price' | 'months' | 'post_limit' | 'recommended' | 'sale_price' | 'sale_ends_at'>>

export interface SignedInUser {
  email: string
  role: 'user' | 'super_admin'
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

/** A package as the API sends it. */
interface ApiPackage {
  id: string
  price: number
  months: number
  postLimit: number
  recommended: boolean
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
  let code = 'error'
  try {
    code = ((await response.json()) as { error?: string }).error ?? code
  } catch {
    // Not JSON (a proxy's error page): the status says enough.
  }
  return new ApiError(response.status, code)
}

/** Every package, in the order they are shown. */
export async function fetchPackageRows(timeout?: number): Promise<PackageRow[]> {
  const response = await request('/v1/packages', { timeout })
  if (!response.ok) throw await failure(response)
  return ((await response.json()) as { packages: ApiPackage[] }).packages.map(rowOf)
}

/** Signs in with e-mail and password. Wrong ones: ApiError 401; too many tries: 429. */
export async function signIn(email: string, password: string): Promise<SignedInUser> {
  const response = await request('/v1/auth/login', { method: 'POST', body: { email, password } })
  if (!response.ok) throw await failure(response)
  return ((await response.json()) as { user: SignedInUser }).user
}

/** Who is signed in on this browser, or null. */
export async function currentUser(): Promise<SignedInUser | null> {
  const response = await request('/v1/auth/me')
  if (response.status === 401) return null
  if (!response.ok) throw await failure(response)
  return ((await response.json()) as { user: SignedInUser }).user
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
  if (patch.sale_price !== undefined) body.salePrice = patch.sale_price
  if (patch.sale_ends_at !== undefined) body.saleEndsAt = patch.sale_ends_at
  const response = await request(`/v1/admin/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body })
  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw await failure(response)
  return rowOf(((await response.json()) as { package: ApiPackage }).package)
}
