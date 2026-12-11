import { ApiError, apiCall, apiUpload, API_URL } from './api'
import { isPackageId, type PackageId } from './catalog'
import type { Notice, Page, Post, PostOffReason, Purchase, SpecialOffer, Template, TemplateMedia } from './demo'
import { createPostSync, type ServerPostSwitches, type ServerSwitches } from './post-sync'
import { turnPushOff } from './push'
import { normalizeTemplate, type RawTemplate } from './template'
import type { AppState } from './store'

/*
 * The app on Welambot's server (the production build; QA builds keep the demo in the browser). Sign-in is
 * Facebook's, through the API; then one request brings the account, pages, templates, purchases and
 * notices, and each page's posts come when the page is opened. Changes show at once and are saved in the
 * background; if the server refuses one, it is undone and the reason shows (store.ts: syncError). A post's
 * settings are saved in turn and taken from the server by version (post-sync.ts).
 */

export interface LiveHost {
  get(): AppState
  set(next: Partial<AppState>): void
}

interface ApiPage {
  id: string
  name: string
  /** Older servers send none: a Facebook page. */
  platform?: 'facebook' | 'instagram'
  handle: string
  url: string | null
  picture: string | null
  status: 'active' | 'blocked'
  plan: { packageId: string; postLimit: number; startsAt?: string; endsAt: string; running: boolean } | null
  /** The page has had its free plan (started once per page). */
  freeUsed?: boolean
  connected: boolean
  problem?: string | null
  canLike?: boolean
}
/** A template as the server sends it (older servers send fewer fields: see data/template.ts). */
type ApiTemplate = RawTemplate
interface ApiOrder {
  id: string
  pageId: string
  packageId: string
  amount: number
  status: 'pending' | 'paid' | 'cancelled' | 'refunded'
  months?: number
  method?: string
  createdAt: string
  paidAt: string | null
  /** Ordered with a special offer (older servers send nothing). */
  special?: boolean
}
interface ApiOffer {
  id: string
  pageId: string
  /** An admin's offer: its package and price. The weekly offer: null for both, and `percent` (older servers: none). */
  packageId: string | null
  price: number | null
  percent?: number | null
  note: string
  endsAt: string
}
interface ApiNotice {
  id: string
  /** 'message': an admin's words; the others are about a page's plan and are worded here. */
  kind?: string
  pageId?: string | null
  data?: { packageId?: string; endsAt?: string; posts?: number; days?: number; pageName?: string; price?: number; note?: string; percent?: number }
  title: string
  body: string
  createdAt: string
}
interface ApiPost extends ServerSwitches {
  id: string
  type: 'post' | 'reel'
  caption: string
  date: string | null
  image: string | null
  link: string | null
}
interface ApiState {
  /** `picture`: the address on the API that leads to the person's Facebook profile picture. */
  /** `freeUsed`: this Facebook account has had the free plan (older servers: no word). */
  user: { id: string; name: string; picture?: string | null; freeUsed?: boolean } | null
  /** `instagram`: whether this account is offered to connect Instagram accounts. */
  facebook?: { ready?: boolean; instagram?: boolean }
  pages: ApiPage[]
  templates: ApiTemplate[]
  orders: ApiOrder[]
  notices: ApiNotice[]
  /** Special offers admins sent these pages, while they last (older servers send none). */
  offers?: ApiOffer[]
  /** How orders can be paid in the app: online with FastPay once its keys are set (older servers: no word). */
  payments?: { fastpay?: boolean }
}

const PAGE_KEY = 'welambot.live.page'
const READ_KEY = 'welambot.live.read'
const ERBIL_MS = 3 * 60 * 60 * 1000

/** The calendar day in Erbil (where Welambot's customers count their plan's days), YYYY-MM-DD. */
const erbilDay = (iso: string | null) => (iso ? new Date(Date.parse(iso) + ERBIL_MS).toISOString().slice(0, 10) : '')

const stored = (key: string) => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Private mode: it is only a convenience.
  }
}

/** A steady picture for each post without a Facebook image. */

function toPage(page: ApiPage): Page {
  const packageId = page.plan && isPackageId(page.plan.packageId) ? page.plan.packageId : null
  return {
    id: page.id,
    name: page.name,
    handle: page.handle,
    picture: page.picture ?? undefined,
    // Its last day in Erbil, and the moments it started and ends (it ends at the time of day it began).
    plan:
      page.plan && packageId
        ? { packageId, endsAt: erbilDay(page.plan.endsAt), endsAtIso: page.plan.endsAt, ...(page.plan.startsAt ? { startsAtIso: page.plan.startsAt } : {}), postLimit: page.plan.postLimit }
        : null,
    // A server that does not say: as if it had been used (no button that would be refused).
    freeUsed: page.freeUsed ?? true,
    connected: page.connected && page.status === 'active',
    platform: page.platform === 'instagram' ? 'instagram' : 'facebook',
    problem: page.problem ?? null,
    canLike: page.canLike ?? true,
  }
}

const toTemplate = (template: ApiTemplate): Template => normalizeTemplate(template)

function toPurchases(orders: ApiOrder[]): Purchase[] {
  return orders.flatMap((order) => {
    if (order.status === 'cancelled' || !isPackageId(order.packageId)) return []
    return [
      {
        id: order.id,
        date: erbilDay(order.paidAt ?? order.createdAt),
        packageId: order.packageId,
        pageId: order.pageId,
        amount: order.amount,
        status: order.status,
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        months: order.months,
        method: order.method,
        ...(order.special ? { special: true } : {}),
      },
    ]
  })
}

function toOffers(offers: ApiOffer[] | undefined): SpecialOffer[] {
  return (offers ?? []).flatMap((offer): SpecialOffer[] => {
    // The weekly offer: a percent off every paid package.
    if (typeof offer.percent === 'number' && offer.percent > 0 && offer.percent < 100) {
      return [{ id: offer.id, pageId: offer.pageId, packageId: null, price: null, percent: offer.percent, note: offer.note ?? '', endsAt: offer.endsAt }]
    }
    // An admin's: one package at its price.
    return isPackageId(offer.packageId) && typeof offer.price === 'number'
      ? [{ id: offer.id, pageId: offer.pageId, packageId: offer.packageId, price: offer.price, percent: null, note: offer.note ?? '', endsAt: offer.endsAt }]
      : []
  })
}

const OFF_REASONS: readonly PostOffReason[] = ['plan_ended', 'template_deleted', 'no_plan']

function toPost(pageId: string, post: ApiPost): Post {
  return {
    id: post.id,
    pageId,
    type: post.type,
    caption: post.caption,
    date: erbilDay(post.date),
    active: post.active,
    autoLike: post.autoLike,
    templateId: post.templateId,
    image: post.image,
    link: post.link,
    // Why Welambot turned its replies off (older servers: no word).
    offReason: OFF_REASONS.find((reason) => reason === post.offReason) ?? null,
  }
}

function readIds(): Set<string> {
  try {
    const list = JSON.parse(stored(READ_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

/** The server's notice kinds about a page (its plan, an offer), as the app names them. */
const PAGE_NOTICES: Record<string, Notice['kind']> = {
  plan_active: 'planActive',
  plan_ending: 'planEnding',
  order_cancelled: 'orderCancelled',
  plan_ended: 'planEnded',
  special_offer: 'specialOffer',
  weekly_offer: 'weeklyOffer',
}

function toNotices(notices: ApiNotice[], read: Set<string>): Notice[] {
  return notices.map((notice) => {
    const base = { id: notice.id, minutesAgo: Math.max(0, Math.round((Date.now() - Date.parse(notice.createdAt)) / 60_000)), read: read.has(notice.id) }
    const kind = notice.kind ? PAGE_NOTICES[notice.kind] : undefined
    if (!kind) return { ...base, kind: 'message', title: notice.title, body: notice.body }
    const data = notice.data ?? {}
    return {
      ...base,
      kind,
      ...(notice.pageId ? { pageId: notice.pageId } : {}),
      ...(isPackageId(data.packageId) ? { packageId: data.packageId } : {}),
      ...(data.endsAt ? { endsAt: erbilDay(data.endsAt), endsAtIso: data.endsAt } : {}),
      ...(typeof data.days === 'number' ? { days: data.days } : {}),
      ...(typeof data.posts === 'number' ? { count: data.posts } : {}),
      ...(data.pageName ? { pageName: data.pageName } : {}),
      ...(typeof data.price === 'number' ? { price: data.price } : {}),
      ...(data.note ? { note: data.note } : {}),
      ...(typeof data.percent === 'number' ? { percent: data.percent } : {}),
    }
  })
}

/** The server's refusal as the code the app shows a message for. */
function codeOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'offline'
    if (error.status === 401) return 'signed_out'
    return error.code
  }
  return 'failed'
}

export function createLive(host: LiveHost) {
  /** New templates get a stand-in id until the server answers with theirs. */
  const realIds = new Map<string, Promise<string>>()
  /** Stand-in ids whose real id has come back (a panel may still hold the stand-in). */
  const aliases = new Map<string, string>()
  const resolveId = async (id: string | null) => (id && realIds.has(id) ? await realIds.get(id)! : id)

  function fail(error: unknown) {
    const code = codeOf(error)
    if (code === 'signed_out') host.set({ session: null })
    host.set({ syncError: { code, at: Date.now() } })
  }

  const sync = createPostSync({ posts: () => host.get().posts, setPosts: (posts) => host.set({ posts }), resolveId, fail })

  function apply(data: ApiState) {
    if (!data.user) {
      host.set({ status: 'ready', session: null })
      return
    }
    const pages = data.pages.map(toPage)
    const saved = stored(PAGE_KEY)
    const selectedPageId = pages.some((page) => page.id === saved) ? saved : pages.length === 1 ? (pages[0]?.id ?? null) : null
    // The only page, chosen by itself, is remembered too: when another arrives (an Instagram account just
    // connected), the app stays on the page it was on.
    if (selectedPageId && selectedPageId !== saved) keep(PAGE_KEY, selectedPageId)
    const name = data.user.name.trim()
    host.set({
      status: 'ready',
      session: { firstName: name.split(/\s+/)[0] || name, fullName: name, ...(data.user.picture ? { picture: `${API_URL}${data.user.picture}` } : {}) },
      pages,
      selectedPageId,
      templates: data.templates.map(toTemplate),
      purchases: toPurchases(data.orders),
      notices: toNotices(data.notices, readIds()),
      offers: toOffers(data.offers),
      instagram: data.facebook?.instagram === true,
      fastpay: data.payments?.fastpay === true,
      // An older server does not say, and cannot start it for every page: not offered then.
      freeUsed: data.user.freeUsed ?? true,
    })
    if (selectedPageId) void loadPosts(selectedPageId)
  }

  /** The first load: who is signed in and everything for the first screen. Retries a dropped connection. */
  async function boot(attempt = 0): Promise<void> {
    try {
      apply(await apiCall<ApiState>('/v1/my/state', { timeout: 15000 }))
    } catch (error) {
      const code = codeOf(error)
      if (code === 'offline' && attempt < 3) {
        window.setTimeout(() => void boot(attempt + 1), [1000, 3000, 6000][attempt])
        return
      }
      host.set({ status: 'ready', session: null, syncError: code === 'signed_out' ? null : { code, at: Date.now() } })
    }
  }

  /**
   * A page's posts from the server (`fresh`: Meta read again too). Each post's settings are taken by version, with
   * the taps under way kept (post-sync.ts). `quiet`: read again in the background (a plan changed), with no
   * loading state and no message if it fails.
   */
  async function loadPosts(pageId: string, fresh = false, quiet = false): Promise<void> {
    const state = host.get()
    if (!fresh && !quiet && state.postsFor[pageId] === 'ready') return
    if (!quiet) host.set({ postsFor: { ...state.postsFor, [pageId]: 'loading' } })
    try {
      const { posts } = await apiCall<{ posts: ApiPost[] }>(`/v1/my/pages/${encodeURIComponent(pageId)}/posts${fresh ? '?fresh=1' : ''}`, { timeout: 20000 })
      const now = host.get()
      host.set({
        posts: [...now.posts.filter((post) => post.pageId !== pageId), ...sync.loaded(posts.map((post) => ({ post: toPost(pageId, post), data: post })))],
        postsFor: { ...now.postsFor, [pageId]: 'ready' },
      })
    } catch (error) {
      if (quiet) return
      host.set({ postsFor: { ...host.get().postsFor, [pageId]: 'error' } })
      const code = codeOf(error)
      if (code === 'page_not_connected') host.set({ pages: host.get().pages.map((page) => (page.id === pageId ? { ...page, connected: false } : page)) })
      else fail(error)
    }
  }

  /** A new template keeps its stand-in id until the server's comes back; then every use of it follows. */
  function saveTemplate(template: Template, isNew: boolean): void {
    // Only what the message's blocks carry goes (the server refuses a picture or a recording without its block).
    const has = (block: Template['blocks'][number]) => template.dm && template.blocks.includes(block)
    const voice = has('voice') ? template.voice : null
    const body = {
      name: template.name,
      replies: template.replies,
      repliesAr: template.repliesAr ?? [],
      tag: template.tag,
      dm: template.dm,
      blocks: template.dm ? template.blocks : [],
      dmText: has('text') ? template.dmText : '',
      dmTextAr: has('text') ? (template.dmTextAr ?? '') : '',
      headline: template.dm ? template.headline : '',
      moreButton: template.dm ? template.moreButton : '',
      voice: voice ? { media: voice.media.id, mediaAr: voice.mediaAr?.id ?? null, seconds: voice.seconds } : null,
      images: has('images') ? template.images.map((image) => image.id) : [],
      topics: (template.topics ?? []).map((topic) => ({
        id: topic.id,
        kind: topic.kind,
        name: topic.name,
        words: topic.words,
        replies: topic.replies,
        repliesAr: topic.repliesAr,
        blocks: topic.blocks,
        message: topic.message,
        messageAr: topic.messageAr,
        voice: topic.voice && topic.blocks.includes('voice') ? { media: topic.voice.media.id, mediaAr: topic.voice.mediaAr?.id ?? null, seconds: topic.voice.seconds } : null,
        images: topic.blocks.includes('images') ? topic.images.map((image) => image.id) : [],
      })),
    }
    if (!isNew) {
      void resolveId(template.id)
        .then((id) => apiCall(`/v1/my/templates/${encodeURIComponent(id ?? '')}`, { method: 'PUT', body }))
        .catch(fail)
      return
    }
    const created = apiCall<{ template: ApiTemplate }>('/v1/my/templates', { method: 'POST', body }).then(({ template: saved }) => {
      aliases.set(template.id, saved.id)
      const state = host.get()
      host.set({
        templates: state.templates.map((t) => (t.id === template.id ? { ...t, id: saved.id } : t)),
        posts: state.posts.map((p) => (p.templateId === template.id ? { ...p, templateId: saved.id } : p)),
      })
      return saved.id
    })
    realIds.set(template.id, created)
    created.catch((error: unknown) => {
      realIds.delete(template.id)
      host.set({ templates: host.get().templates.filter((t) => t.id !== template.id) })
      fail(error)
    })
  }

  /**
   * Deletes a template; the posts that used it (`postIds`, shown off and without it already) take their settings
   * from the server's answer. If it fails, they go back and everything is read again.
   */
  function deleteTemplate(id: string, postIds: readonly string[]): void {
    sync.hold(postIds, ['active', 'templateId'])
    void resolveId(id)
      .then((realId) => apiCall<{ posts?: ServerPostSwitches[] }>(`/v1/my/templates/${encodeURIComponent(realId ?? '')}`, { method: 'DELETE' }))
      .then((answer) => sync.release(postIds, ['active', 'templateId'], answer?.posts))
      .catch((error: unknown) => {
        sync.release(postIds, ['active', 'templateId'])
        fail(error)
        void boot()
      })
  }

  /** Turns off every post of the page (`ids`: those on, shown off already); if it fails, they go back. */
  function pageOff(pageId: string, ids: readonly string[]): void {
    sync.hold(ids, ['active'])
    apiCall<{ posts?: ServerPostSwitches[] }>(`/v1/my/pages/${encodeURIComponent(pageId)}/posts/off`, { method: 'POST' })
      .then((answer) => sync.release(ids, ['active'], answer?.posts))
      .catch((error: unknown) => {
        sync.release(ids, ['active'])
        fail(error)
      })
  }

  /**
   * An order for the page: it waits until its payment is confirmed (FastPay's, or Welambot's for another way),
   * then the plan starts.
   */
  async function order(packageId: PackageId, pageId: string, method: 'fastpay' | 'transfer'): Promise<Purchase | null> {
    try {
      const { order: made } = await apiCall<{ order: ApiOrder }>('/v1/my/orders', { method: 'POST', body: { pageId, packageId, method } })
      const [purchase] = toPurchases([made])
      // Ordered with the page's special offer: it is used.
      if (purchase) host.set({ purchases: [purchase, ...host.get().purchases], ...(made.special ? { offers: host.get().offers.filter((offer) => offer.pageId !== pageId) } : {}) })
      return purchase ?? null
    } catch (error) {
      fail(error)
      return null
    }
  }

  /**
   * Pays the order online: the server asks FastPay for a payment page, and the browser goes there. FastPay
   * brings the customer back to the order's summary (fastpay=done or cancel), which asks the server whether it
   * was paid. False (and the reason, in a message) if the page could not be opened; the order still waits.
   */
  async function payOnline(orderId: string): Promise<boolean> {
    try {
      const { url } = await apiCall<{ url: string }>(`/v1/my/orders/${encodeURIComponent(orderId)}/pay`, { method: 'POST', timeout: 30000 })
      // Only FastPay's own pages, on its domains (the server checks this too).
      const page = new URL(url)
      const fastpays = ['fast-pay.iq', 'fast-pay.cash']
      if (page.protocol !== 'https:' || !fastpays.some((domain) => page.hostname === domain || page.hostname.endsWith(`.${domain}`))) throw new ApiError(502, 'payment_unavailable')
      window.location.assign(page.href)
      return true
    } catch (error) {
      fail(error)
      return false
    }
  }

  /**
   * Paying in the FastPay app: the link that opens the app at the payment, and FastPay's QR to scan from a
   * computer (the same for a while). Null if FastPay could not make one: paying on its page still works, so
   * nothing is said.
   */
  async function payInApp(orderId: string): Promise<{ link: string; qr: string | null } | null> {
    try {
      const answer = await apiCall<{ link: string; qr: string | null }>(`/v1/my/orders/${encodeURIComponent(orderId)}/pay?via=app`, { method: 'POST', timeout: 30000 })
      // Only FastPay's own app link (the server makes it), and its QR only from an https address.
      if (!/^appFpp:\/\/fast-pay\.cash\/qrpay\?/i.test(answer.link)) return null
      return { link: answer.link, qr: answer.qr && /^https:\/\//i.test(answer.qr) ? answer.qr : null }
    } catch {
      return null
    }
  }

  /**
   * Back from FastPay: the server asks FastPay whether the order was paid. Paid, everything is read again (the
   * page's plan, the bell's notice); otherwise the order as it is. Null if the server could not be asked
   * (said in a message, unless `quiet`: asked again and again while the app may be paying).
   */
  async function checkPayment(orderId: string, quiet = false): Promise<'paid' | 'pending' | 'cancelled' | null> {
    try {
      const { order: now } = await apiCall<{ order: ApiOrder }>(`/v1/my/orders/${encodeURIComponent(orderId)}/check`, { method: 'POST', timeout: 30000 })
      if (now.status === 'paid') {
        await boot()
        return 'paid'
      }
      const [purchase] = toPurchases([now])
      host.set({ purchases: host.get().purchases.flatMap((p) => (p.id !== orderId ? [p] : purchase ? [purchase] : [])) })
      // Cancelled (its QR declined in the FastPay app, say): it leaves the list.
      return now.status === 'pending' ? 'pending' : now.status === 'cancelled' ? 'cancelled' : null
    } catch (error) {
      if (!quiet || codeOf(error) === 'signed_out') fail(error)
      return null
    }
  }

  /**
   * Cancels an order that waits for its payment (the customer does not want to pay it). The server asks FastPay
   * first: one paid there already is not cancelled but paid ('paid'; everything is read again). Null if it could
   * not be cancelled (said in a message). `from`: cancelled on FastPay's own page (its Cancel button).
   */
  async function cancelOrder(orderId: string, from?: 'fastpay'): Promise<'cancelled' | 'paid' | null> {
    const special = host.get().purchases.find((p) => p.id === orderId)?.special
    try {
      await apiCall(`/v1/my/orders/${encodeURIComponent(orderId)}/cancel${from ? `?from=${from}` : ''}`, { method: 'POST', timeout: 30000 })
      host.set({ purchases: host.get().purchases.filter((p) => p.id !== orderId) })
      // Its special offer is the page's again.
      if (special) await boot()
      return 'cancelled'
    } catch (error) {
      const code = codeOf(error)
      if (code === 'order_paid') {
        await boot()
        return 'paid'
      }
      fail(error)
      // Changed meanwhile (an admin cancelled it, say): read again.
      if (code === 'order_not_waiting') void boot()
      return null
    }
  }

  /**
   * Starts the free plan on every page that can have it, at once; all the pages come back as they are after.
   * Returns null, or the reason it was refused.
   */
  async function startFreeAll(): Promise<string | null> {
    try {
      const { pages, freeUsed } = await apiCall<{ pages: ApiPage[]; freeUsed: boolean }>('/v1/my/free', { method: 'POST' })
      const next = new Map(pages.map((page) => [page.id, toPage(page)]))
      host.set({ freeUsed, pages: host.get().pages.map((p) => ({ ...p, ...next.get(p.id) })) })
      return null
    } catch (error) {
      const code = codeOf(error)
      // A refusal the screen explains itself is not a failed save; the account's state is read again.
      if (['free_used', 'free_off', 'has_plan', 'no_pages'].includes(code)) void boot()
      else fail(error)
      return code
    }
  }

  /**
   * Moves a paid plan; the posts of the page it leaves (`ids`, shown off already) take their settings from the
   * server's answer. If the server refuses, everything is read again from it.
   */
  function transfer(fromId: string, toId: string, ids: readonly string[]): void {
    sync.hold(ids, ['active'])
    apiCall<{ posts?: ServerPostSwitches[] }>(`/v1/my/pages/${encodeURIComponent(fromId)}/transfer`, { method: 'POST', body: { toPageId: toId } })
      .then((answer) => sync.release(ids, ['active'], answer?.posts))
      .catch((error: unknown) => {
        sync.release(ids, ['active'])
        fail(error)
        void boot()
      })
  }

  /** A picture for a template, kept on the server: its id and its address there. */
  async function uploadImage(blob: Blob): Promise<TemplateMedia> {
    try {
      const { image } = await apiUpload<{ image: TemplateMedia }>('/v1/my/media', blob)
      return { id: image.id, url: image.url }
    } catch (error) {
      const code = codeOf(error)
      if (code === 'signed_out') host.set({ session: null })
      // 413: larger than the server (or Caddy in front of it) takes.
      throw new Error(error instanceof ApiError && error.status === 413 ? 'size' : code)
    }
  }

  /** A voice recording for a template, kept on the server: its id, its address and its length (the server reads it from the file). */
  async function uploadVoice(blob: Blob): Promise<TemplateMedia & { seconds: number }> {
    try {
      // Up to about 5 MB: on a slow line it takes longer than a picture.
      const { voice } = await apiUpload<{ voice: TemplateMedia & { seconds: number } }>('/v1/my/media', blob, 120_000)
      return { id: voice.id, url: voice.url, seconds: voice.seconds }
    } catch (error) {
      const code = codeOf(error)
      if (code === 'signed_out') host.set({ session: null })
      throw new Error(error instanceof ApiError && error.status === 413 ? 'size' : code)
    }
  }

  /**
   * What changed while the app is open (at once when the real-time line says so; otherwise once a minute, and on
   * coming back to it): the notices. The app changes only if they did. `now`: the line said something changed (no
   * wait since the last time; one that comes while a check is under way is asked again after it).
   */
  let pulsing = false
  let pulsedAt = 0
  let again = false
  async function pulse(now = false): Promise<void> {
    const state = host.get()
    if (state.status !== 'ready' || !state.session) return
    if (pulsing) {
      again ||= now
      return
    }
    if (!now && Date.now() - pulsedAt < 10_000) return
    pulsing = true
    pulsedAt = Date.now()
    try {
      const data = await apiCall<{ notices: ApiNotice[] }>('/v1/my/pulse', { timeout: 15000 })
      const notices = toNotices(data.notices, readIds())
      const now = host.get()
      const same = (a: readonly Notice[], b: readonly Notice[]) => a.length === b.length && a.every((notice, index) => notice.id === b[index]?.id && notice.read === b[index]?.read)
      if (!same(notices, now.notices)) host.set({ notices })
    } catch (error) {
      // Signed out meanwhile: the app says so; anything else waits for the next time.
      if (codeOf(error) === 'signed_out') host.set({ session: null })
    } finally {
      pulsing = false
      if (again) {
        again = false
        void pulse(true)
      }
    }
  }

  /**
   * A page's plan changed (the real-time line says so): the pages, purchases and offers again, quietly (the
   * templates and the posts, which may be open for a change, stay as they are).
   */
  async function refreshAccount(): Promise<void> {
    const state = host.get()
    if (state.status !== 'ready' || !state.session) return
    try {
      const data = await apiCall<ApiState>('/v1/my/state', { timeout: 15000 })
      if (!data.user) return
      host.set({
        pages: data.pages.map(toPage),
        purchases: toPurchases(data.orders),
        notices: toNotices(data.notices, readIds()),
        offers: toOffers(data.offers),
      })
    } catch (error) {
      if (codeOf(error) === 'signed_out') host.set({ session: null })
    }
  }

  /**
   * Welambot turned a page's posts off (the real-time line says so), or the app is back after a while (`pageId`
   * null: every page's already open): their posts again, quietly; the taps under way stay as they are.
   */
  function refreshPosts(pageId: string | null = null): void {
    for (const [id, status] of Object.entries(host.get().postsFor)) if (status === 'ready' && (pageId === null || id === pageId)) void loadPosts(id, false, true)
  }

  function markRead(ids: readonly string[]): void {
    const read = readIds()
    for (const id of ids) read.add(id)
    keep(READ_KEY, JSON.stringify([...read].slice(-200)))
  }

  return {
    boot,
    pulse,
    refreshAccount,
    refreshPosts,
    loadPosts,
    /** A tap on a post (`before`: as it was shown before it): saved in turn (post-sync.ts). */
    changePost: sync.change,
    saveTemplate,
    deleteTemplate,
    pageOff,
    order,
    payOnline,
    payInApp,
    checkPayment,
    cancelOrder,
    startFreeAll,
    transfer,
    markRead,
    uploadImage,
    uploadVoice,
    rememberPage: (pageId: string) => keep(PAGE_KEY, pageId),
    /** The template's id now: its real one once the server has given it. */
    alias: (id: string) => aliases.get(id) ?? id,
    /** To Facebook's sign-in, through the API; back to `next` afterwards. */
    signIn(next: string) {
      window.location.assign(`${API_URL}/v1/auth/facebook/start?next=${encodeURIComponent(next)}`)
    },
    /** To Meta's Unified Login, to connect Instagram accounts; back to `next` with `instagram=…` afterwards. */
    connectInstagram(next: string) {
      window.location.assign(`${API_URL}/v1/auth/instagram/start?next=${encodeURIComponent(next)}`)
    },
    async signOut() {
      // Notifications stop on this device first (the next account here turns them on for itself).
      await turnPushOff()
      await apiCall('/v1/auth/logout', { method: 'POST' }).catch(() => undefined)
    },
    /**
     * Deletes the account and all it kept (the server signs every device out). Answers whether it went; then
     * this device's notifications stop (the server dropped them already).
     */
    async deleteAccount(): Promise<boolean> {
      try {
        await apiCall('/v1/my/account/delete', { method: 'POST', timeout: 30000 })
      } catch {
        return false
      }
      await turnPushOff().catch(() => undefined)
      return true
    },
  }
}

export type Live = ReturnType<typeof createLive>
