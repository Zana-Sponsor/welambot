import { useCallback, useState, useSyncExternalStore } from 'react'
import { parseDate } from '../i18n'
import { findPackage, freeOffer, onSale, priceOf, type Package, type PackageId } from './catalog'
import {
  isoInDays,
  seedNotices,
  seedOffers,
  seedPages,
  seedPosts,
  seedPurchases,
  seedTemplates,
  type Notice,
  type Page,
  type PagePlan,
  type Post,
  type Purchase,
  type SpecialOffer,
  type Template,
  type TemplateImage,
  type TemplateMedia,
} from './demo'
import { createLive } from './live'
import { normalizeTemplate, type RawTemplate } from './template'
import type { PreparedImage } from '../lib/images'
import type { PreparedVoice } from '../lib/wav'

export type {
  MediaType,
  Notice,
  Page,
  Platform,
  Post,
  Purchase,
  ReplyBlock,
  SpecialOffer,
  Template,
  TemplateImage,
  TemplateMedia,
  TemplateTopic,
  TemplateVoice,
  TopicBlock,
  TopicKind,
} from './demo'

/**
 * The app's data in one place. The production build works on Welambot's server (live.ts): Facebook
 * sign-in, the customer's real pages, posts and templates. Every other build (QA, previews, development)
 * keeps a demo in the browser (localStorage), so every button can be tried without an account. The rules
 * below are the same for both; live, each change is also saved on the server, which checks them again.
 * `__LIVE__` is set at build time (vite.config.ts), so each build carries only its own half.
 */

export interface Session {
  firstName: string
  fullName: string
  /** Facebook profile photo URL. */
  picture?: string
}

export interface AppState {
  session: Session | null
  selectedPageId: string | null
  pages: Page[]
  posts: Post[]
  templates: Template[]
  purchases: Purchase[]
  notices: Notice[]
  /** Special offers admins sent these pages (live: while they last, from the server). */
  offers: SpecialOffer[]
  /** Live: the first answer from the server has not come yet (nothing is decided before it). */
  status: 'loading' | 'ready'
  /** Live: each page's posts: on their way, here, or could not be read. */
  postsFor: Record<string, 'loading' | 'ready' | 'error'>
  /** Live: the last change the server refused or could not get, for a message. */
  syncError: { code: string; at: number } | null
  /** Whether this account is offered to connect Instagram accounts (live: the server says; the demo: always). */
  instagram: boolean
  /** Live: orders can be paid online with FastPay (the server says, once its keys are set); the demo pays at once. */
  fastpay: boolean
  /**
   * This account (its Facebook account) has had the free plan, so it is not offered again; live: the server
   * says, and remembers it even after the account's data was deleted.
   */
  freeUsed: boolean
}

const STORAGE_KEY = 'welambot.demo.v5'
const DAY_MS = 86_400_000

const LOCAL = { status: 'ready', postsFor: {}, syncError: null, instagram: true, fastpay: false } as const

function seed(): AppState {
  const pages = seedPages()
  return {
    session: null,
    selectedPageId: null,
    pages,
    posts: seedPosts(),
    templates: seedTemplates(),
    purchases: seedPurchases(),
    notices: seedNotices(),
    offers: seedOffers(),
    // The demo account has had the free plan (a page of it runs on it).
    freeUsed: pages.some((page) => page.freeUsed),
    ...LOCAL,
  }
}

/** Live, before the server has answered: nothing yet. */
const EMPTY: AppState = {
  session: null,
  selectedPageId: null,
  pages: [],
  posts: [],
  templates: [],
  purchases: [],
  notices: [],
  offers: [],
  status: 'loading',
  postsFor: {},
  syncError: null,
  instagram: false,
  fastpay: false,
  // Not offered before the server says.
  freeUsed: true,
}

/** As the server does when a plan ends: a page without a running plan has its posts off (each keeps its template). */
function stopEnded(pages: readonly Page[], posts: Post[]): Post[] {
  const ended = new Set(pages.filter((page) => !page.plan || planOver(page.plan)).map((page) => page.id))
  return posts.some((post) => post.active && ended.has(post.pageId)) ? posts.map((post) => (post.active && ended.has(post.pageId) ? { ...post, active: false } : post)) : posts
}

function load(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return seed()
    const data = JSON.parse(raw) as Partial<AppState>
    const lists = [data.pages, data.posts, data.templates, data.purchases, data.notices]
    if (!lists.every(Array.isArray)) return seed()
    return {
      session: data.session && typeof data.session.firstName === 'string' ? data.session : null,
      selectedPageId: typeof data.selectedPageId === 'string' ? data.selectedPageId : null,
      pages: data.pages as Page[],
      // A plan that ended while the demo was closed: its posts are off when it opens.
      posts: stopEnded(data.pages as Page[], data.posts as Post[]),
      // Templates saved by an older demo: pictures as plain addresses, no blocks (text, pictures or both); or with
      // products and an order form (taken out since).
      templates: (data.templates as RawTemplate[]).map(normalizeTemplate),
      purchases: data.purchases as Purchase[],
      // Without the notices of buyers' orders a demo kept before orders were taken out.
      notices: (data.notices as Notice[]).filter((notice) => (notice.kind as string) !== 'newOrder'),
      // A demo saved before special offers: the seeded one.
      offers: Array.isArray(data.offers) ? (data.offers as SpecialOffer[]) : seedOffers(),
      // A demo saved before the free plan was the account's: had, if a page of it had it.
      freeUsed: typeof data.freeUsed === 'boolean' ? data.freeUsed : (data.pages as Page[]).some((page) => page.freeUsed),
      ...LOCAL,
    }
  } catch {
    return seed()
  }
}

let state: AppState = __LIVE__ ? EMPTY : load()
const listeners = new Set<() => void>()
let saveTimer = 0

function write() {
  saveTimer = 0
  try {
    const { session, selectedPageId, pages, posts, templates, purchases, notices, offers, freeUsed } = state
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ session, selectedPageId, pages, posts, templates, purchases, notices, offers, freeUsed }))
  } catch {
    // Storage full (large images) or unavailable: keep everything but the images.
    try {
      const light = { ...state, templates: state.templates.map(withoutFiles) }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(light))
    } catch {
      // Private mode: the demo still works for this visit.
    }
  }
}

/** A template without its pictures and recordings (the demo keeps them as data: addresses, which are large). */
const withoutFiles = (template: Template): Template => ({
  ...template,
  images: [],
  voice: null,
  topics: template.topics?.map((topic) => ({ ...topic, images: [], voice: null })),
})

/** Saves shortly after a change, so a burst of taps is written once. */
function persist() {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(write, 150)
}

// A change made just before the page is closed or reloaded is still saved.
function flush() {
  if (!saveTimer) return
  window.clearTimeout(saveTimer)
  write()
}
window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush()
})

function update(next: Partial<AppState>) {
  state = { ...state, ...next }
  // Live, the server keeps everything (only the chosen page is remembered here, by live.ts).
  if (!__LIVE__) persist()
  listeners.forEach((listener) => listener())
}

/** Out of view this long, the live account is read again on coming back. */
const AWAY_MS = 60_000

const live = __LIVE__ ? createLive({ get: () => state, set: update }) : null
if (live) {
  void live.boot()
  // While the app is open and in view: the notices, once a minute and on coming back. Back after a minute or more
  // out of view (the real-time line has closed by then, and a phone may keep the app asleep far longer): all the
  // account shows (its pages and plans, purchases, offers and notices, the posts already open) again, as opening
  // the app afresh would.
  const beat = () => {
    if (document.visibilityState === 'visible') void live.pulse()
  }
  window.setInterval(beat, 60_000)
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    const away = hiddenAt > 0 && Date.now() - hiddenAt >= AWAY_MS
    hiddenAt = 0
    if (away) {
      void live.refreshAccount()
      live.refreshPosts()
    } else beat()
  })

  // Real time (data/realtime.ts, a download of its own): while someone is signed in, the server says at once what
  // changed, and the app asks for it then instead of waiting for the minute.
  let stopLine: (() => void) | null = null
  const followLine = () => {
    const signedIn = state.status === 'ready' && state.session !== null
    if (signedIn && !stopLine) {
      let cancelled = false
      stopLine = () => {
        cancelled = true
      }
      import('./realtime')
        .then(({ connectLive }) => {
          if (cancelled) return
          stopLine = connectLive({
            notices: () => void live.pulse(true),
            account: () => void live.refreshAccount(),
            posts: (pageId) => live.refreshPosts(pageId),
          })
        })
        .catch(() => {
          // Its code did not come (offline): the minute's check goes on; the next change of sign-in tries again.
          stopLine = null
        })
    } else if (!signedIn && stopLine) {
      stopLine()
      stopLine = null
    }
  }
  listeners.add(followLine)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => state

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Live data, plus a way to hold it still: a panel calls freeze() just before it acts and closes,
 * so its text does not change while it slides away.
 */
export function useFreezableApp(): [AppState, () => void] {
  const live = useApp()
  const [frozen, setFrozen] = useState<AppState | null>(null)
  const freeze = useCallback(() => setFrozen(state), [])
  return [frozen ?? live, freeze]
}

/* ------------------------------------------------------------------ derived values */

export type PlanStatus = 'active' | 'ending' | 'expired' | 'none'

export interface PlanInfo {
  status: PlanStatus
  pkg: Package | null
  daysLeft: number
  endsAt: string | null
  /** The moments the plan started and ends (ISO); null without a plan. */
  startsAtIso: string | null
  endsAtIso: string | null
  limit: number
  used: number
}

/** Erbil is UTC+3 all year (no daylight saving). */
const ERBIL_OFFSET_MS = 3 * 60 * 60 * 1000

/**
 * Today's calendar day, YYYY-MM-DD. Live, Erbil's: the server counts a plan's days there and the dates it sends
 * are Erbil days, so a customer whose device is set to another time zone (or a check running in UTC late in the
 * evening) sees the same "days left". The demo counts in the device's own days, as its dates are.
 */
function todayIso(): string {
  if (__LIVE__) return new Date(Date.now() + ERBIL_OFFSET_MS).toISOString().slice(0, 10)
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}
/**
 * A moment as the date and time a customer reads: Erbil's (live: the server counts plans there, whatever the
 * device's time zone), this device's in the demo; for the formatters, which read a date's own fields.
 */
export function wallTime(iso: string): Date {
  const at = new Date(iso)
  if (!__LIVE__) return at
  const erbil = new Date(at.getTime() + ERBIL_OFFSET_MS)
  return new Date(erbil.getUTCFullYear(), erbil.getUTCMonth(), erbil.getUTCDate(), erbil.getUTCHours(), erbil.getUTCMinutes())
}

export function daysUntil(iso: string): number {
  return Math.round((parseDate(iso).getTime() - parseDate(todayIso()).getTime()) / DAY_MS)
}

/**
 * The moment a plan ends: the server's own (live, and the demo's plans), or for a plan known only by its last
 * day, that day's last minute.
 */
export function planEndMoment(plan: PagePlan): number {
  return plan.endsAtIso ? Date.parse(plan.endsAtIso) : parseDate(plan.endsAt).getTime() + DAY_MS - 60_000
}

/** The moment a plan started: as kept, or its package's length before its end. */
function planStartMoment(plan: PagePlan, pkg: Package | null): number {
  if (plan.startsAtIso) return Date.parse(plan.startsAtIso)
  const days = pkg?.free ? (pkg.days ?? 30) : (pkg?.months ?? 1) * 30
  return planEndMoment(plan) - days * DAY_MS
}

/** Whether a plan has ended: at its very moment, as the server ends it (replies stop then), not at midnight. */
export function planOver(plan: PagePlan, now = Date.now()): boolean {
  return planEndMoment(plan) <= now
}

/** How much of a running plan's time is left, from 1 (just begun) to 0 (over). */
export function planShareLeft(info: PlanInfo, now = Date.now()): number {
  if (!info.startsAtIso || !info.endsAtIso || info.status === 'expired' || info.status === 'none') return 0
  const start = Date.parse(info.startsAtIso)
  const end = Date.parse(info.endsAtIso)
  return end > start ? Math.min(1, Math.max(0, (end - now) / (end - start))) : 0
}

/** Whether a page's posts are here yet (always, in the demo). */
export function postsState(s: AppState, pageId: string | undefined): 'loading' | 'ready' | 'error' {
  if (!__LIVE__ || !pageId) return 'ready'
  return s.postsFor[pageId] ?? 'loading'
}

/** Reads the page's posts from Facebook again (live), e.g. after a new post. */
export function reloadPosts(pageId: string) {
  if (live) void live.loadPosts(pageId, true)
}

/** An order for the page still waiting for its payment (live). */
export function pendingOrder(s: AppState, pageId: string): Purchase | undefined {
  return s.purchases.find((p) => p.pageId === pageId && p.status === 'pending')
}

export function activeCount(s: AppState, pageId: string): number {
  return s.posts.filter((p) => p.pageId === pageId && p.active).length
}

export function planInfo(s: AppState, page: Page | undefined): PlanInfo {
  const used = page ? activeCount(s, page.id) : 0
  if (!page?.plan) return { status: 'none', pkg: null, daysLeft: 0, endsAt: null, startsAtIso: null, endsAtIso: null, limit: 0, used }
  const pkg = findPackage(page.plan.packageId) ?? null
  const daysLeft = daysUntil(page.plan.endsAt)
  const status: PlanStatus = planOver(page.plan) ? 'expired' : daysLeft <= 3 ? 'ending' : 'active'
  return {
    status,
    pkg,
    daysLeft,
    endsAt: page.plan.endsAt,
    startsAtIso: new Date(planStartMoment(page.plan, pkg)).toISOString(),
    endsAtIso: new Date(planEndMoment(page.plan)).toISOString(),
    limit: status === 'expired' ? 0 : (page.plan.postLimit ?? pkg?.postLimit ?? 0),
    used,
  }
}

export function selectedPage(s: AppState): Page | undefined {
  return s.pages.find((p) => p.id === s.selectedPageId)
}

/**
 * Whether a package can be bought for the page: only when no plan is running (none, or it has ended).
 * Nothing is renewed or replaced early.
 */
export function canBuyFor(page: Page): boolean {
  return !page.plan || planOver(page.plan)
}

/** The page's special offer while it lasts (an admin's, or the weekly one; it is used once). */
export function offerFor(s: AppState, pageId: string | undefined): SpecialOffer | null {
  return s.offers.find((offer) => offer.pageId === pageId && Date.parse(offer.endsAt) > Date.now()) ?? null
}

/** Whether the offer is the weekly one (a percent off every paid package), not an admin's. */
export const isWeeklyOffer = (offer: SpecialOffer | null): offer is SpecialOffer & { percent: number } => Boolean(offer && offer.percent !== null && offer.percent > 0)

/** A price with `percent` off, in whole dinars, as the server works it out. */
export const percentOff = (price: number, percent: number) => Math.round((price * (100 - percent)) / 100)

/**
 * What the page pays for the package with its special offer, or null: an admin's for another package, the free
 * plan, or no lower than today's price. The weekly offer: its percent off today's price of any paid package.
 */
export function specialPriceOf(offer: SpecialOffer | null, pkg: Package | undefined): number | null {
  if (!offer || !pkg || !onSale(pkg) || pkg.free) return null
  const today = priceOf(pkg)
  const price = isWeeklyOffer(offer) ? percentOff(today, offer.percent) : offer.packageId === pkg.id ? offer.price : null
  return price !== null && price < today ? price : null
}

/** A date some months later, on the same day or the month's last (as the server counts a plan's months). */
export function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  next.setDate(Math.min(date.getDate(), last))
  return next
}

/** Whether the page can buy the package now: no running plan, or the package is its special offer. */
export function canBuyWith(s: AppState, page: Page, pkg: Package | undefined): boolean {
  return canBuyFor(page) || specialPriceOf(offerFor(s, page.id), pkg) !== null
}

/** Whether a page gets the free plan when the account starts it: it never had it, and no plan runs on it. */
export function freeEligible(page: Page): boolean {
  return !page.freeUsed && canBuyFor(page)
}

/**
 * Whether the free plan is offered: an admin offers it, this Facebook account has never had it, and a page of
 * it can have it. It is started for all those pages at once.
 */
export function canActivateFree(s: AppState): boolean {
  return Boolean(freeOffer()) && !s.freeUsed && s.pages.some(freeEligible)
}

/** Whether this page is offered the free plan now (with the account's other pages that can have it). */
export function canStartFree(page: Page): boolean {
  return canActivateFree(state) && freeEligible(page)
}

export type FreeResult = 'ok' | 'used' | 'off' | 'hasPlan' | 'failed'

/**
 * Starts the free plan, for the days an admin set, on every page of the account that can have it, all at once
 * (live: on the server, which checks again and answers with the pages after); the screens show the running
 * plans at once, without a reload.
 */
export async function activateFreePlan(): Promise<FreeResult> {
  const offer = freeOffer()
  if (!offer) return 'off'
  if (state.freeUsed) return 'used'
  if (!state.pages.some(freeEligible)) return 'hasPlan'
  if (live) {
    const code = await live.startFreeAll()
    return code === null ? 'ok' : code === 'free_used' ? 'used' : code === 'free_off' ? 'off' : code === 'has_plan' || code === 'no_pages' ? 'hasPlan' : 'failed'
  }
  const now = Date.now()
  const moments = { startsAtIso: new Date(now).toISOString(), endsAtIso: new Date(now + offer.days * DAY_MS).toISOString() }
  const plan = { packageId: offer.id, endsAt: isoInDays(offer.days), ...moments, postLimit: offer.postLimit }
  update({ freeUsed: true, pages: state.pages.map((p) => (freeEligible(p) ? { ...p, plan, freeUsed: true } : p)) })
  return 'ok'
}

/**
 * A page's running plan as its badge says it: “free” on the free plan (the package `free`, as the catalog has
 * it), “paid” on any other (bought, or given by an admin); null without a running plan.
 */
export function planKind(page: Page): 'paid' | 'free' | null {
  if (!page.plan || planOver(page.plan)) return null
  return page.plan.packageId === 'free' ? 'free' : 'paid'
}

/** A paid plan that has not ended: the only kind that can move to another page. */
export function hasActivePaidPlan(page: Page): boolean {
  if (!page.plan) return false
  const pkg = findPackage(page.plan.packageId)
  return Boolean(pkg && !pkg.free && !planOver(page.plan))
}

/* ------------------------------------------------------------------ actions */

export function login() {
  // The demo's Facebook picture: the QA server sends a plain figure for it (tests/assets).
  update({ session: { firstName: 'ئاراس', fullName: 'ئاراس ئەحمەد', picture: '/qa-pictures/profile.jpg' } })
}

/**
 * Signing in. Live: off to Facebook (through the API), back to `next` afterwards; returns false, as the
 * page is being left. The demo signs in at once and returns true.
 */
export function startSignIn(next: string): boolean {
  if (live) {
    live.signIn(next)
    return false
  }
  login()
  return true
}

export function logout() {
  if (live) {
    void live.signOut()
    update({ ...EMPTY, status: 'ready' })
    return
  }
  update({ session: null })
}

/**
 * Deletes the account and everything it kept (Profile's “Delete account”, after asking). Live: the server deletes
 * it and signs every device out, then this one forgets it. The demo starts over, signed out. Answers whether it
 * was deleted (nothing changes when not).
 */
export async function deleteAccount(): Promise<boolean> {
  if (live) {
    if (!(await live.deleteAccount())) return false
    update({ ...EMPTY, status: 'ready' })
    return true
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode: nothing was kept.
  }
  update({ ...seed(), session: null })
  return true
}

export function selectPage(pageId: string) {
  if (!state.pages.some((p) => p.id === pageId)) return
  update({ selectedPageId: pageId })
  if (live) {
    live.rememberPage(pageId)
    void live.loadPosts(pageId)
  }
}

export type ToggleResult = 'on' | 'off' | 'needsTemplate' | 'limit' | 'noPlan' | 'missing'

function canActivate(post: Post): ToggleResult {
  const page = state.pages.find((p) => p.id === post.pageId)
  const plan = planInfo(state, page)
  if (plan.status === 'none' || plan.status === 'expired') return 'noPlan'
  if (plan.used >= plan.limit) return 'limit'
  if (!post.templateId || !state.templates.some((t) => t.id === post.templateId)) return 'needsTemplate'
  return 'on'
}

/** Changes a post here at once; live, also on the server, in turn (undone if it refuses: post-sync.ts). */
function patchPost(id: string, patch: Partial<Pick<Post, 'active' | 'autoLike' | 'templateId'>>) {
  const before = state.posts.find((p) => p.id === id)
  update({ posts: state.posts.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
  if (live && before) live.changePost(before, patch)
}

/** One click: on or off. Turning on needs an active plan, a free slot and a template. */
export function togglePost(id: string): ToggleResult {
  const post = state.posts.find((p) => p.id === id)
  if (!post) return 'missing'
  if (post.active) {
    patchPost(id, { active: false })
    return 'off'
  }
  const result = canActivate(post)
  if (result === 'on') patchPost(id, { active: true })
  return result
}

export function setAutoLike(id: string, on: boolean) {
  patchPost(id, { autoLike: on })
}

export function assignTemplate(postId: string, chosen: string, activate: boolean): ToggleResult {
  const templateId = live ? live.alias(chosen) : chosen
  const post = state.posts.find((p) => p.id === postId)
  if (!post || !state.templates.some((t) => t.id === templateId)) return 'missing'
  if (!activate || post.active) {
    patchPost(postId, { templateId })
    return post.active ? 'on' : 'off'
  }
  // The template and the switch in one change (one save, live).
  const result = canActivate({ ...post, templateId })
  patchPost(postId, result === 'on' ? { templateId, active: true } : { templateId })
  return result
}

export function saveTemplate(input: Omit<Template, 'id'> & { id?: string }): Template {
  const id = input.id && live ? live.alias(input.id) : input.id
  const template: Template = { ...input, id: id ?? `t${Date.now().toString(36)}` }
  const exists = state.templates.some((t) => t.id === template.id)
  update({ templates: exists ? state.templates.map((t) => (t.id === template.id ? template : t)) : [template, ...state.templates] })
  live?.saveTemplate(template, !exists)
  return template
}

/**
 * A picture for a template's private message, made ready in the browser (lib/images.ts: a JPEG of at most 1600
 * pixels) and then kept: live, on Welambot's server, which gives it its id and address; the demo keeps it here.
 * Throws an Error whose message is 'size' or the server's code.
 */
export async function keepTemplateImage(prepared: PreparedImage): Promise<TemplateImage> {
  if (live) return live.uploadImage(prepared.blob)
  return { id: `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, url: prepared.dataUrl }
}

/**
 * A voice recording for a template, made ready in the browser (lib/wav.ts: mono 16-bit WAV at 22.05 kHz) and then
 * kept like a picture: live, on Welambot's server (which reads its length from the file); the demo keeps it here.
 * Throws an Error whose message is the server's code.
 */
export async function keepTemplateVoice(prepared: PreparedVoice): Promise<TemplateMedia & { seconds: number }> {
  if (live) return live.uploadVoice(prepared.blob)
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('read'))
    reader.readAsDataURL(prepared.blob)
  })
  return { id: `voice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, url, seconds: Math.max(1, Math.ceil(prepared.seconds)) }
}

/**
 * Connecting Instagram accounts. Live: off to Meta (Unified Login), back to `next` afterwards; returns false,
 * as the page is being left. The demo connects a sample account at once and returns true.
 */
export function connectInstagram(next: string): boolean {
  if (live) {
    live.connectInstagram(next)
    return false
  }
  if (!state.pages.some((page) => page.id === 'p5')) {
    update({ pages: [...state.pages, { id: 'p5', name: 'نیان بیوتی', handle: 'nyan.beauty', platform: 'instagram', plan: null, freeUsed: false }] })
  }
  return true
}

/** The address of a page on Facebook or Instagram. */
export function pageAddress(page: Pick<Page, 'handle' | 'platform'>): string {
  return page.platform === 'instagram' ? `https://www.instagram.com/${page.handle}/` : `https://www.facebook.com/${page.handle}`
}

/** Posts that used the template stop replying, since they no longer have replies to send. */
export function deleteTemplate(chosen: string): number {
  const id = live ? live.alias(chosen) : chosen
  const affected = state.posts.filter((p) => p.templateId === id).map((p) => p.id)
  update({
    templates: state.templates.filter((t) => t.id !== id),
    posts: state.posts.map((p) => (p.templateId === id ? { ...p, templateId: null, active: false } : p)),
  })
  live?.deleteTemplate(id, affected)
  return affected.length
}

/** Turns off every post and reel of a page. Returns their ids, so the change can be undone. */
export function deactivateAll(pageId: string): string[] {
  const ids = state.posts.filter((p) => p.pageId === pageId && p.active).map((p) => p.id)
  if (ids.length) {
    update({ posts: state.posts.map((p) => (p.pageId === pageId ? { ...p, active: false } : p)) })
    live?.pageOff(pageId, ids)
  }
  return ids
}

/** Undo for deactivateAll: turns the same posts back on, as far as the page's plan still allows. */
export function restoreActive(ids: readonly string[]): number {
  const wanted = new Set(ids)
  let restored = 0
  const posts = state.posts.map((p) => {
    if (!wanted.has(p.id) || p.active) return p
    const plan = planInfo(state, state.pages.find((page) => page.id === p.pageId))
    const usable = (plan.status === 'active' || plan.status === 'ending') && p.templateId !== null
    if (!usable || activeCount(state, p.pageId) + restored >= plan.limit) return p
    restored += 1
    return { ...p, active: true }
  })
  if (restored) {
    const turnedOn = posts.filter((p, index) => p.active && !state.posts[index]?.active)
    update({ posts })
    if (live) for (const post of turnedOn) live.changePost({ ...post, active: false }, { active: true })
  }
  return restored
}

/**
 * Stands in for the payment provider's answer, which takes a moment on a real payment (the pay button
 * shows the loading sign meanwhile). Replace it with the provider's call; nothing else changes.
 */
export function paymentProvider(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 900))
}

/**
 * Buying a package for a page. Live: an order Welambot activates once paid (it waits as "pending"), to be paid
 * online with FastPay (`online`) or another way through support; the demo pays at once (after the stand-in
 * payment's moment) and starts the plan.
 */
export async function placeOrder(packageId: PackageId, pageId: string, online = false): Promise<Purchase | null> {
  if (live) {
    const page = state.pages.find((p) => p.id === pageId)
    if (!page || !canBuyWith(state, page, findPackage(packageId)) || pendingOrder(state, pageId)) return null
    return live.order(packageId, pageId, online ? 'fastpay' : 'transfer')
  }
  await paymentProvider()
  return buyPackage(packageId, pageId)
}

/** Live: opens FastPay's page to pay the order (the browser goes there); false if it could not be opened. */
export function payOnline(orderId: string): Promise<boolean> {
  return live ? live.payOnline(orderId) : Promise.resolve(false)
}

/** Live: paying in the FastPay app: the link that opens it and the QR to scan; null if FastPay could not make one. */
export function payInApp(orderId: string): Promise<{ link: string; qr: string | null } | null> {
  return live ? live.payInApp(orderId) : Promise.resolve(null)
}

/**
 * Live, back from FastPay: whether the order is paid now (the server asks FastPay); null if it could not ask
 * (`quiet`: without a message, for the checks made again and again while the app may be paying).
 */
export function checkPayment(orderId: string, quiet = false): Promise<'paid' | 'pending' | 'cancelled' | null> {
  return live ? live.checkPayment(orderId, quiet) : Promise.resolve(null)
}

/**
 * Live: cancels an order that waits for its payment; 'paid' if FastPay had it paid already (it is paid, not
 * cancelled); null if it could not be cancelled (said in a message).
 */
export function cancelOrder(orderId: string, from?: 'fastpay'): Promise<'cancelled' | 'paid' | null> {
  return live ? live.cancelOrder(orderId, from) : Promise.resolve(null)
}

export function buyPackage(packageId: PackageId, pageId: string): Purchase | null {
  const pkg = findPackage(packageId)
  const page = state.pages.find((p) => p.id === pageId)
  // Only a package on sale is bought; while a plan runs, only with the page's special offer.
  if (!pkg || !onSale(pkg) || !page || !canBuyWith(state, page, pkg)) return null
  const offer = offerFor(state, pageId)
  const special = specialPriceOf(offer, pkg)
  // A new plan starts now; one bought with the special offer while a plan runs goes on the end of it (at the
  // time of day it ends, as the server adds months).
  const running = !canBuyFor(page) && page.plan ? page.plan : null
  const endsAt = running ? isoOf(addMonths(parseDate(running.endsAt), pkg.months)) : isoInDays(pkg.months * 30)
  const end = new Date(running ? planEndMoment(running) : Date.now() + pkg.months * 30 * DAY_MS)
  if (running) {
    const time = [end.getHours(), end.getMinutes(), end.getSeconds(), end.getMilliseconds()] as const
    end.setTime(addMonths(end, pkg.months).getTime())
    end.setHours(...time)
  }
  const moments = { startsAtIso: running?.startsAtIso ?? new Date(running ? planStartMoment(running, findPackage(running.packageId) ?? null) : Date.now()).toISOString(), endsAtIso: end.toISOString() }
  // The price paid: the special offer's, or the offer price while an offer runs.
  const now = new Date().toISOString()
  const purchase: Purchase = {
    id: `o${Date.now().toString(36)}`,
    date: isoInDays(0),
    packageId,
    pageId,
    amount: special ?? priceOf(pkg),
    months: pkg.months,
    method: 'card',
    createdAt: now,
    paidAt: now,
    ...(special !== null ? { special: true } : {}),
  }
  update({
    pages: state.pages.map((p) => (p.id === pageId ? { ...p, plan: { packageId, endsAt, ...moments } } : p)),
    purchases: [purchase, ...state.purchases],
    // Used: no longer offered.
    offers: special !== null ? state.offers.filter((item) => item.id !== offer?.id) : state.offers,
  })
  return purchase
}

/** YYYY-MM-DD of a date, in this device's time. */
function isoOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export type TransferResult = 'ok' | 'notTransferable' | 'targetHasPlan' | 'missing'

/** Moves a paid plan to another page of the same account. The free plan never moves. */
export function transferPlan(fromId: string, toId: string): TransferResult {
  const from = state.pages.find((p) => p.id === fromId)
  const to = state.pages.find((p) => p.id === toId)
  if (!from || !to || from.id === to.id) return 'missing'
  if (!hasActivePaidPlan(from)) return 'notTransferable'
  if (hasActivePaidPlan(to)) return 'targetHasPlan'
  const stopped = state.posts.filter((p) => p.pageId === from.id && p.active).map((p) => p.id)
  update({
    pages: state.pages.map((p) => (p.id === to.id ? { ...p, plan: from.plan } : p.id === from.id ? { ...p, plan: null } : p)),
    posts: state.posts.map((p) => (p.pageId === from.id ? { ...p, active: false } : p)),
  })
  live?.transfer(from.id, to.id, stopped)
  return 'ok'
}

export function markNoticeRead(id: string) {
  update({ notices: state.notices.map((n) => (n.id === id ? { ...n, read: true } : n)) })
  live?.markRead([id])
}

export function markAllNoticesRead() {
  live?.markRead(state.notices.filter((n) => !n.read).map((n) => n.id))
  update({ notices: state.notices.map((n) => (n.read ? n : { ...n, read: true })) })
}

/** The message for a refused change has been shown. */
export function clearSyncError() {
  if (state.syncError) update({ syncError: null })
}
