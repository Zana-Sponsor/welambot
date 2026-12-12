import { useMemo, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronDown, Crown, Sparkles } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { buttonClass, EmptyNote, PlanBadge, PRESS, ScreenHeader, SectionTitle, Tabs, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { freeOffer, usePackages } from '../data/catalog'
import { activateFreePlan, canActivateFree, freeEligible, planInfo, planKind, planShareLeft, postsState, selectedPage, useApp, wallTime, type FreeResult, type MediaType, type PlanInfo } from '../data/store'
import type { Messages } from '../i18n'
import { EMPTY } from '../i18n/empty'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { buzz } from '../lib/motion'
import { PostsWaiting, Reconnect } from './LiveBits'
import { PostCard } from './PostCard'

/** What starting the free plan came to, in a sentence (`pages`: how many it was started on). */
export function freeMessage(t: Messages, result: FreeResult, pages: number): string {
  const words: Record<FreeResult, string> = { ok: t.toast.freeStarted(pages), used: t.toast.freeUsed, off: t.toast.freeOff, hasPlan: t.toast.hasPlan, failed: t.toast.freeFailed }
  return words[result]
}

/**
 * Starts the free plan on every page that can have it, with one tap (the loading sign meanwhile), and says how it
 * went. Started: the plan card takes the offer's place, and the focus goes to it.
 */
export function useActivateFree() {
  const { t } = useSettings()
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const activate = async () => {
    if (busy) return
    setBusy(true)
    const pages = app.pages.filter(freeEligible).length
    const result = await activateFreePlan()
    setBusy(false)
    if (result === 'ok') buzz('enable')
    toast(freeMessage(t, result, pages))
    // The offer's button is gone with it: the focus goes on to the plan card (Home's is a link).
    if (result === 'ok') requestAnimationFrame(() => document.querySelector<HTMLElement>('a[data-qa=plan-card]')?.focus())
  }
  return { busy, activate }
}

/** A day as year/month/day (2026/12/23; Latin digits, as every number in the app). */
export const yearMonthDay = (date: Date) => `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`

/** The ring of the time left: its size and line, in px. */
const RING = 52
const RING_LINE = 5

/**
 * The page's plan on Home, kept to what a glance needs: a ring of the time left (full when the plan begins, empty
 * once it is over) with the plans' crown in it, the package's name, the day it ends or ended (year/month/day, no
 * time), and whether it is active. Nothing else to read: the plan's news (active, 5 days left, ended) comes as a
 * notification. The whole card opens Plans, where a plan is bought or started.
 */
export function HomePlan({ info }: { info: PlanInfo }) {
  const { t } = useSettings()
  const active = info.status === 'active' || info.status === 'ending'
  const end = info.endsAtIso ? wallTime(info.endsAtIso) : null
  const left = active ? planShareLeft(info) : 0
  const radius = (RING - RING_LINE) / 2
  const length = 2 * Math.PI * radius
  return (
    <Link
      to="/plans"
      data-qa="plan-card"
      data-status={info.status}
      className={cx('flex items-center gap-3.5 rounded-card border border-line bg-surface p-4 shadow-card hover:border-line-strong active:bg-subtle', PRESS)}
    >
      {/* From the top, the way the page reads (anticlockwise in Kurdish and Arabic); empty without a running plan. */}
      <span
        role="progressbar"
        data-qa="plan-progress"
        data-tone={active ? 'good' : 'neutral'}
        aria-label={t.plan.timeLeft}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(left * 100)}
        aria-valuetext={active ? t.plan.ending(Math.max(0, info.daysLeft)) : t.plan.inactive}
        className="relative inline-flex size-13 shrink-0 items-center justify-center"
      >
        <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} aria-hidden="true" className="absolute inset-0 -rotate-90 rtl:-scale-y-100">
          <circle cx={RING / 2} cy={RING / 2} r={radius} fill="none" strokeWidth={RING_LINE} className="stroke-line" />
          {left > 0 && (
            <circle
              cx={RING / 2}
              cy={RING / 2}
              r={radius}
              fill="none"
              strokeWidth={RING_LINE}
              strokeLinecap="round"
              strokeDasharray={`${left * length} ${length}`}
              className="stroke-accent"
            />
          )}
        </svg>
        <Crown size={18} className={active ? 'text-accent-text' : 'text-fg-3'} />
      </span>
      <div className="min-w-0 flex-1">
        <p data-qa="plan-name" className="break-words text-title-sm text-fg">
          {info.pkg ? t.packages[info.pkg.id] : t.plan.none}
        </p>
        {end ? (
          <p data-qa="plan-ends" className="mt-0.5 text-caption text-fg-2">
            {active ? t.plan.validUntil(yearMonthDay(end)) : t.plan.endedOn(yearMonthDay(end))}
          </p>
        ) : (
          <p className="mt-0.5 text-caption text-fg-2">{t.plan.title}</p>
        )}
      </div>
      <span data-qa="plan-status" data-tone={active ? 'good' : 'neutral'} className={cx('inline-flex shrink-0 items-center gap-1.5 text-label', active ? 'text-accent-text' : 'text-fg-3')}>
        <span aria-hidden="true" className={cx('size-2 shrink-0 rounded-pill', active ? 'bg-accent' : 'bg-fg-3')} />
        {active ? t.plan.active : t.plan.inactive}
      </span>
    </Link>
  )
}

export function sortNewest<T extends { date: string; id: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : b.date.localeCompare(a.date)))
}

/**
 * The free plan, offered on Home to an account that has never had it: the plan card's shape (the 52px mark,
 * the name and its line) with one clear button, which starts it on every page that can have it. Started, the
 * plan card takes its place at once (no reload): the ring full, the name, the day it ends, “Active”. On a phone
 * the button runs the card's width under the name; on a wider card (from 576px) it sits at the end of the row,
 * where the plan card shows its state, so the card is the plan card's height (86px) and nothing moves when one
 * takes the other's place. Measures: 16px all round and between, the mark 52px, the button as tall as the
 * device's controls.
 */
export function FreeOffer({ days }: { days: number }) {
  const { t } = useSettings()
  const { busy, activate } = useActivateFree()
  return (
    <section data-qa="free-offer" aria-labelledby="free-offer-title" className="@container rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex flex-col gap-4 @min-[36rem]:flex-row @min-[36rem]:items-center @min-[36rem]:gap-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <span aria-hidden="true" data-qa="free-offer-mark" className="inline-flex size-13 shrink-0 items-center justify-center rounded-pill bg-tint">
            <Crown size={22} className="text-accent-text" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="free-offer-title" data-qa="free-offer-title" className="break-words text-title-sm text-fg">
              {t.plan.freeTitle}
            </h2>
            <p data-qa="free-offer-line" className="mt-0.5 text-caption text-fg-2">
              {t.plan.freeLine(days)}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-qa="free-activate"
          aria-busy={busy || undefined}
          aria-describedby="free-offer-title"
          onClick={() => void activate()}
          className={buttonClass('primary', 'w-full @min-[36rem]:w-auto')}
        >
          {busy ? <LoaderMark size={16} inverse /> : <Sparkles size={16} />}
          {busy ? t.plan.startingFree : t.plan.activate}
        </button>
      </div>
    </section>
  )
}

/** Welcome, the page's plan, and its newest posts and reels. */
export function HomeScreen({ tab }: { tab: MediaType }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, openOverlay } = useRouterActions()
  const page = selectedPage(app)
  // Whole rows only: 3 cards in one column, 4 in two, 6 in three.
  const wide = useMediaQuery('(min-width: 1280px)')
  const medium = useMediaQuery('(min-width: 768px)')
  const count = wide ? 6 : medium ? 4 : 3
  const info = planInfo(app, page)
  const { packages } = usePackages()
  const offer = freeOffer(packages)
  const free = offer && page && canActivateFree(app) && freeEligible(page) ? offer : null
  const latest = useMemo(
    // Published only: scheduled posts wait in Posts and Reels until they go live.
    () => (page ? sortNewest(app.posts.filter((p) => p.pageId === page.id && p.type === tab && !p.scheduledAt)).slice(0, count) : []),
    [app.posts, page, tab, count],
  )
  if (!page || !app.session) return null

  return (
    <div data-qa="home">
      <ScreenHeader
        title={t.home.welcome(app.session.firstName)}
        sub={
          // The page as a chip; a tap opens the page switcher.
          <button
            type="button"
            onClick={() => openOverlay('pages')}
            data-qa="home-page-switch"
            className={cx('mt-1.5 inline-flex min-h-control max-w-full items-center gap-2 rounded-control border border-line bg-surface py-1 pe-2.5 ps-1.5 text-label text-fg shadow-button hover:border-line-strong active:bg-tint', PRESS)}
          >
            <PageAvatar page={page} size={28} />
            <bdi className="min-w-0 break-words text-start">{page.name}</bdi>
            <PlanBadge kind={planKind(page)} />
            <span className="sr-only">{t.menu.switchPage}</span>
            <ChevronDown size={16} className="shrink-0 text-icon" />
          </button>
        }
      />
      {__LIVE__ && <Reconnect page={page} />}
      {/* An account that never had the free plan is offered it here; started, the plan card shows at once. */}
      {free ? <FreeOffer days={free.days} /> : <HomePlan info={info} />}
      <section aria-labelledby="latest-title" className="mt-5">
        <SectionTitle
          id="latest-title"
          action={
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className="wb-press -me-2 inline-flex min-h-control items-center rounded-control px-2 text-label text-accent-text hover:bg-tint active:bg-tint">
              {t.common.seeAll}
            </Link>
          }
        >
          {t.home.latest}
        </SectionTitle>
        <Tabs
          value={tab}
          onChange={(value) => navigate(value === 'post' ? '/home' : '/home/reels', { replace: true })}
          label={t.home.latest}
          qa="home-tabs"
          options={[
            { value: 'post', label: t.nav.posts },
            { value: 'reel', label: t.nav.reels },
          ]}
        >
          {__LIVE__ && postsState(app, page.id) !== 'ready' ? (
            <div className="mt-4">
              <PostsWaiting state={postsState(app, page.id) as 'loading' | 'error'} pageId={page.id} compact />
            </div>
          ) : latest.length === 0 ? (
            <EmptyNote text={tab === 'post' ? EMPTY.posts : EMPTY.reels} compact className="mt-4" />
          ) : (
            <div className="mt-4 grid items-start gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {latest.map((post) => (
                <PostCard key={post.id} post={post} page={page} canLike={page?.canLike !== false} />
              ))}
            </div>
          )}
        </Tabs>
      </section>
    </div>
  )
}
