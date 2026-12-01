import { useEffect, useMemo, useState } from 'react'
import { apiCall } from './api'
import type { Post, Template } from './demo'

/*
 * A page's statistics: what Welambot did for it over the last 7 or 30 days. Live, the server counts them
 * (GET /v1/my/pages/:id/stats) and they are kept for a minute; QA builds make steady demo figures from the
 * page's own demo posts, so every check sees the same numbers.
 */

export interface StatCounts {
  /** Comments Welambot took on. */
  comments: number
  replied: number
  liked: number
  messaged: number
  /** A private message was wanted and Facebook did not deliver it. */
  notMessaged: number
  /** In the totals and per post: comments that asked to order, and each question's comments (by key). */
  orders?: number
  topics?: Record<string, number>
}
export interface DayStat extends StatCounts {
  /** yyyy-mm-dd */
  day: string
}
export interface PostStat extends StatCounts {
  postId: string
}
export interface PageStats {
  days: number
  totals: StatCounts
  daily: DayStat[]
  posts: PostStat[]
}

export type StatsPeriod = 7 | 30

const FRESH_MS = 60_000
const cache = new Map<string, { at: number; stats: PageStats }>()
const DAY_MS = 24 * 60 * 60 * 1000

const zero = (): StatCounts => ({ comments: 0, replied: 0, liked: 0, messaged: 0, notMessaged: 0 })

/** A steady number in [0, 1) for a text (the same page and day always give the same figures). */
function noise(text: string): number {
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
  return ((hash >>> 0) % 10000) / 10000
}

const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** A question's key, as the server counts it: its kind, or `c:` + its id for the owner's own. */
export const topicKey = (topic: { kind: string; id: string }) => (topic.kind === 'custom' ? `c:${topic.id}` : topic.kind)

/** Demo: what the comments asked, from the questions and order forms of the templates the posts use. */
function demoAsked(comments: number, seed: string, used: readonly Template[]): Pick<StatCounts, 'orders' | 'topics'> {
  const topics: Record<string, number> = {}
  for (const template of used) {
    for (const [index, topic] of (template.topics ?? []).entries()) {
      const key = topicKey(topic)
      topics[key] = (topics[key] ?? 0) + Math.round(comments * (0.42 / (index + 1)) * (0.8 + noise(`${seed}|${key}`) * 0.4))
    }
  }
  const orders = used.some((template) => template.order?.on) ? Math.round(comments * (0.08 + noise(`${seed}|o`) * 0.06)) : 0
  return { orders, topics }
}

/** Demo figures: busier with more posts on, a little more on Fridays, none for a page with no post on. */
export function demoStats(pageId: string, days: StatsPeriod, posts: readonly Post[], templates: readonly Template[] = []): PageStats {
  const on = posts.filter((post) => post.pageId === pageId && post.active && !post.scheduledAt)
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  const daily: DayStat[] = []
  const totals = zero()
  for (let back = days - 1; back >= 0; back--) {
    const date = new Date(today.getTime() - back * DAY_MS)
    const day = localDay(date)
    const busy = on.length === 0 ? 0 : (4 + on.length * 2.5) * (0.55 + noise(`${pageId}|${day}`) * 0.9) * (date.getDay() === 5 ? 1.4 : 1)
    const comments = Math.round(busy)
    const replied = comments - (comments > 6 && noise(`${day}|r`) > 0.7 ? 1 : 0)
    const liked = Math.round(replied * (0.82 + noise(`${day}|l`) * 0.15))
    const messaged = Math.round(replied * (0.5 + noise(`${day}|m`) * 0.2))
    const notMessaged = replied > 4 && noise(`${day}|n`) > 0.6 ? 1 : 0
    const row = { day, comments, replied, liked, messaged, notMessaged }
    daily.push(row)
    totals.comments += comments
    totals.replied += replied
    totals.liked += liked
    totals.messaged += messaged
    totals.notMessaged += notMessaged
  }
  // The totals shared among the posts that are on, the first ones a little more.
  const weights = on.map((post, index) => 1 / (index + 1.5) + noise(post.id) * 0.2)
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const share = (value: number, weight: number) => Math.round((value * weight) / sum)
  const postStats = on
    .map((post, index) => {
      const weight = weights[index] ?? 0
      return {
        postId: post.id,
        comments: share(totals.comments, weight),
        replied: share(totals.replied, weight),
        liked: share(totals.liked, weight),
        messaged: share(totals.messaged, weight),
        notMessaged: share(totals.notMessaged, weight),
        ...demoAsked(share(totals.comments, weight), post.id, templates.filter((template) => template.id === post.templateId)),
      }
    })
    .sort((a, b) => b.replied - a.replied || a.postId.localeCompare(b.postId))
    .slice(0, 5)
  const asked = { orders: 0, topics: {} as Record<string, number> }
  for (const row of postStats) {
    asked.orders += row.orders ?? 0
    for (const [key, count] of Object.entries(row.topics ?? {})) asked.topics[key] = (asked.topics[key] ?? 0) + count
  }
  return { days, totals: { ...totals, ...asked }, daily, posts: postStats }
}

export interface StatsResult {
  status: 'loading' | 'ready' | 'error'
  stats: PageStats | null
  retry: () => void
}

/** The page's statistics for the period: from the server (kept a minute), or the demo figures in QA builds. */
export function useStats(pageId: string, days: StatsPeriod, posts: readonly Post[], templates: readonly Template[] = []): StatsResult {
  const key = `${pageId}|${days}`
  const demo = useMemo(() => (__LIVE__ ? null : demoStats(pageId, days, posts, templates)), [pageId, days, posts, templates])
  const [attempt, setAttempt] = useState(0)
  const [live, setLive] = useState<{ key: string; status: 'loading' | 'ready' | 'error'; stats: PageStats | null }>(() => {
    const hit = cache.get(key)
    return { key, status: hit ? 'ready' : 'loading', stats: hit?.stats ?? null }
  })

  useEffect(() => {
    if (!__LIVE__ || !pageId) return
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < FRESH_MS) {
      setLive({ key, status: 'ready', stats: hit.stats })
      return
    }
    let cancelled = false
    // The figures already shown for this period stay while fresher ones come.
    setLive((current) => (current.key === key && current.stats ? current : { key, status: 'loading', stats: hit?.stats ?? null }))
    apiCall<PageStats>(`/v1/my/pages/${encodeURIComponent(pageId)}/stats?days=${days}`, { timeout: 12000 })
      .then((stats) => {
        cache.set(key, { at: Date.now(), stats })
        if (!cancelled) setLive({ key, status: 'ready', stats })
      })
      .catch(() => {
        if (!cancelled) setLive((current) => ({ key, status: current.key === key && current.stats ? 'ready' : 'error', stats: current.key === key ? current.stats : null }))
      })
    return () => {
      cancelled = true
    }
  }, [key, pageId, days, attempt])

  const retry = () => {
    cache.delete(key)
    setAttempt((n) => n + 1)
  }
  if (!__LIVE__) return { status: 'ready', stats: demo, retry }
  if (live.key !== key) return { status: 'loading', stats: null, retry }
  return { ...live, retry }
}
