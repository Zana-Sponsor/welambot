import { useCallback, useState, useSyncExternalStore } from 'react'
import { parseDate } from '../i18n'
import { findPackage, priceOf, type Package, type PackageId } from './catalog'
import {
  isoInDays,
  seedNotices,
  seedPages,
  seedPosts,
  seedPurchases,
  seedTemplates,
  type Notice,
  type Page,
  type Post,
  type Purchase,
  type Template,
} from './demo'

export type { MediaType, Notice, Page, Post, Purchase, Template } from './demo'

/**
 * The app's data in one place. In this demo it lives in the browser (localStorage) so every
 * button can be tried; the API calls replace these functions later, with the same results.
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
}

const STORAGE_KEY = 'welambot.demo.v3'
const DAY_MS = 86_400_000

function seed(): AppState {
  return {
    session: null,
    selectedPageId: null,
    pages: seedPages(),
    posts: seedPosts(),
    templates: seedTemplates(),
    purchases: seedPurchases(),
    notices: seedNotices(),
  }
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
      posts: data.posts as Post[],
      templates: data.templates as Template[],
      purchases: data.purchases as Purchase[],
      notices: data.notices as Notice[],
    }
  } catch {
    return seed()
  }
}

let state: AppState = load()
const listeners = new Set<() => void>()
let saveTimer = 0

function write() {
  saveTimer = 0
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage full (large images) or unavailable: keep everything but the images.
    try {
      const light = { ...state, templates: state.templates.map((t) => ({ ...t, images: [] })) }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(light))
    } catch {
      // Private mode: the demo still works for this visit.
    }
  }
}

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
  persist()
  listeners.forEach((listener) => listener())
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
  limit: number
  used: number
}

export function daysUntil(iso: string): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((parseDate(iso).getTime() - today.getTime()) / DAY_MS)
}

export function activeCount(s: AppState, pageId: string): number {
  return s.posts.filter((p) => p.pageId === pageId && p.active).length
}

export function planInfo(s: AppState, page: Page | undefined): PlanInfo {
  const used = page ? activeCount(s, page.id) : 0
  if (!page?.plan) return { status: 'none', pkg: null, daysLeft: 0, endsAt: null, limit: 0, used }
  const pkg = findPackage(page.plan.packageId) ?? null
  const daysLeft = daysUntil(page.plan.endsAt)
  const status: PlanStatus = daysLeft < 0 ? 'expired' : daysLeft <= 3 ? 'ending' : 'active'
  return { status, pkg, daysLeft, endsAt: page.plan.endsAt, limit: status === 'expired' ? 0 : (pkg?.postLimit ?? 0), used }
}

export function selectedPage(s: AppState): Page | undefined {
  return s.pages.find((p) => p.id === s.selectedPageId)
}

/**
 * Whether a package can be bought for the page: only when no plan is running (none, or it has ended).
 * Nothing is renewed or replaced early.
 */
export function canBuyFor(page: Page): boolean {
  return !page.plan || daysUntil(page.plan.endsAt) < 0
}

/** A paid plan that has not ended: the only kind that can move to another page. */
export function hasActivePaidPlan(page: Page): boolean {
  if (!page.plan) return false
  const pkg = findPackage(page.plan.packageId)
  return Boolean(pkg && !pkg.free && daysUntil(page.plan.endsAt) >= 0)
}

/* ------------------------------------------------------------------ actions */

export function login() {
  update({ session: { firstName: 'ئاراس', fullName: 'ئاراس ئەحمەد' } })
}

export function logout() {
  update({ session: null })
}

export function selectPage(pageId: string) {
  if (!state.pages.some((p) => p.id === pageId)) return
  update({ selectedPageId: pageId })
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

function patchPost(id: string, patch: Partial<Post>) {
  update({ posts: state.posts.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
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

export function assignTemplate(postId: string, templateId: string, activate: boolean): ToggleResult {
  const post = state.posts.find((p) => p.id === postId)
  if (!post || !state.templates.some((t) => t.id === templateId)) return 'missing'
  patchPost(postId, { templateId })
  if (!activate || post.active) return post.active ? 'on' : 'off'
  return togglePost(postId)
}

export function saveTemplate(input: Omit<Template, 'id'> & { id?: string }): Template {
  const template: Template = { ...input, id: input.id ?? `t${Date.now().toString(36)}` }
  const exists = state.templates.some((t) => t.id === template.id)
  update({ templates: exists ? state.templates.map((t) => (t.id === template.id ? template : t)) : [template, ...state.templates] })
  return template
}

/** Posts that used the template stop replying, since they no longer have replies to send. */
export function deleteTemplate(id: string): number {
  const affected = state.posts.filter((p) => p.templateId === id).length
  update({
    templates: state.templates.filter((t) => t.id !== id),
    posts: state.posts.map((p) => (p.templateId === id ? { ...p, templateId: null, active: false } : p)),
  })
  return affected
}

/** Turns off every post and reel of a page. Returns their ids, so the change can be undone. */
export function deactivateAll(pageId: string): string[] {
  const ids = state.posts.filter((p) => p.pageId === pageId && p.active).map((p) => p.id)
  if (ids.length) update({ posts: state.posts.map((p) => (p.pageId === pageId ? { ...p, active: false } : p)) })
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
  if (restored) update({ posts })
  return restored
}

/**
 * Stands in for the payment provider's answer, which takes a moment on a real payment (the pay button
 * shows the loading sign meanwhile). Replace it with the provider's call; nothing else changes.
 */
export function paymentProvider(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 900))
}

export function buyPackage(packageId: PackageId, pageId: string): Purchase | null {
  const pkg = findPackage(packageId)
  const page = state.pages.find((p) => p.id === pageId)
  if (!pkg || pkg.free || !page || !canBuyFor(page)) return null
  // Only a page without a running plan buys, so the new plan starts today.
  const endsAt = isoInDays(pkg.months * 30)
  // The price paid: the offer price while an offer runs.
  const purchase: Purchase = { id: `o${Date.now().toString(36)}`, date: isoInDays(0), packageId, pageId, amount: priceOf(pkg) }
  update({
    pages: state.pages.map((p) => (p.id === pageId ? { ...p, plan: { packageId, endsAt } } : p)),
    purchases: [purchase, ...state.purchases],
  })
  return purchase
}

export type TransferResult = 'ok' | 'notTransferable' | 'targetHasPlan' | 'missing'

/** Moves a paid plan to another page of the same account. The free month never moves. */
export function transferPlan(fromId: string, toId: string): TransferResult {
  const from = state.pages.find((p) => p.id === fromId)
  const to = state.pages.find((p) => p.id === toId)
  if (!from || !to || from.id === to.id) return 'missing'
  if (!hasActivePaidPlan(from)) return 'notTransferable'
  if (hasActivePaidPlan(to)) return 'targetHasPlan'
  update({
    pages: state.pages.map((p) => (p.id === to.id ? { ...p, plan: from.plan } : p.id === from.id ? { ...p, plan: null } : p)),
    posts: state.posts.map((p) => (p.pageId === from.id ? { ...p, active: false } : p)),
  })
  return 'ok'
}

export function markNoticeRead(id: string) {
  update({ notices: state.notices.map((n) => (n.id === id ? { ...n, read: true } : n)) })
}

export function markAllNoticesRead() {
  update({ notices: state.notices.map((n) => (n.read ? n : { ...n, read: true })) })
}
