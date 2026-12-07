import { useMemo, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronDown, Clapperboard, Clock, Crown, FileText, Hourglass, Sparkles } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { buttonClass, CheckBadge, EmptyState, PlanBadge, PRESS, ScreenHeader, SectionTitle, Tabs, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { freeOffer, isUnlimited, usePackages } from '../data/catalog'
import { activateFreePlan, canActivateFree, freeEligible, planInfo, planKind, planShareLeft, postsState, selectedPage, useApp, wallTime, type FreeResult, type MediaType, type Page, type PlanInfo } from '../data/store'
import { formatNumber, parseDate, type Messages } from '../i18n'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { PostsWaiting, Reconnect } from './LiveBits'
import { PackageIcon } from './packages'
import { PostCard } from './PostCard'

/** The plan's state in a few words: blue with a ✓ while it runs, amber when it is about to end, red once it has. */
export function StatusBadge({ info }: { info: PlanInfo }) {
  const { t } = useSettings()
  if (info.status === 'active') {
    return (
      <span data-qa="plan-status" data-tone="good" className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-mark bg-tint pe-2 ps-1.5 text-caption text-accent-text">
        <CheckBadge size={14} />
        {t.plan.active}
      </span>
    )
  }
  const ending = info.status === 'ending'
  return (
    <span
      data-qa="plan-status"
      data-tone={ending ? 'warn' : 'bad'}
      className={cx('inline-flex h-6 shrink-0 items-center gap-1.5 rounded-mark px-2 text-caption', ending ? 'bg-warn-tint text-warn' : 'bg-danger-tint text-danger')}
    >
      {ending && <Clock size={14} className="shrink-0 text-warn" />}
      {ending ? t.plan.endingSoon : info.status === 'expired' ? t.plan.expired : t.plan.none}
    </span>
  )
}

/** A slim bar that fills from the start edge. `value` runs from 0 to 1; amber when time is nearly up. */
function Meter({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'warn' }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10
  return (
    <span aria-hidden="true" data-tone={tone === 'warn' ? 'warn' : undefined} className="block h-1.5 overflow-hidden rounded-pill bg-line">
      <span className={cx('block h-full origin-left animate-grow rtl:origin-right', tone === 'warn' ? 'bg-warn' : 'bg-accent')} style={{ width: `${percent}%` }} />
    </span>
  )
}

/**
 * One of the plan's two figures: a label, the number, its bar, and a line under it. No bar (`meter` null, posts
 * without a limit): its room stays, so the two figures stay level.
 */
function PlanFigure({ label, value, meter, foot, qa, tone, className }: { label: string; value: string; meter: number | null; foot: string; qa: string; tone?: 'accent' | 'warn'; className?: string }) {
  return (
    <div className={cx('min-w-0 p-4', className)}>
      <dt className="text-caption text-fg-2">{label}</dt>
      <dd data-qa={qa} className="mt-1 text-title-sm text-fg tabular-nums">
        {value}
      </dd>
      <dd aria-hidden={meter === null || undefined} className="mt-3 h-1.5">
        {meter !== null && <Meter value={meter} tone={tone} />}
      </dd>
      <dd className="mt-2 text-caption text-fg-3">{foot}</dd>
    </div>
  )
}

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
    toast(freeMessage(t, result, pages))
    // The offer's button is gone with it: the focus goes on to the plan card (Home's is a link).
    if (result === 'ok') requestAnimationFrame(() => document.querySelector<HTMLElement>('a[data-qa=plan-card]')?.focus())
  }
  return { busy, activate }
}

/** The free plan's button, on its own (Plans' card of a page without a plan). */
function StartFree() {
  const { t } = useSettings()
  const { busy, activate } = useActivateFree()
  return (
    <button type="button" data-qa="start-free" aria-busy={busy} onClick={() => void activate()} className={buttonClass('primary', 'w-full sm:w-auto sm:min-w-56')}>
      {busy && <LoaderMark size={16} inverse />}
      {busy ? t.plan.startingFree : t.plan.startFree}
    </button>
  )
}

/**
 * The page's plan at a glance, the same card in light and dark: the package's badge and name with its state,
 * then the two figures that matter side by side (days left, posts in use), each with a bar. Nothing to press
 * while it runs, as nothing can be bought until it ends. No plan, or an ended one: the same card says so and
 * offers the one action (`showAction`).
 */
export function PlanCard({ page, info, showAction = true }: { page: Page; info: PlanInfo; showAction?: boolean }) {
  const { t } = useSettings()
  const running = (info.status === 'active' || info.status === 'ending') && info.pkg && info.endsAt

  if (running && info.pkg && info.endsAt) {
    const period = Math.max(1, info.pkg.months * 30)
    const ending = info.status === 'ending'
    const unlimited = isUnlimited(info.limit)
    return (
      <section data-qa="plan-card" data-status={info.status} className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
        {/* The sign, the name and the state on one line, all three on its middle. */}
        <div className="flex items-center gap-3">
          <PackageIcon pkg={info.pkg} size={40} />
          <div className="min-w-0 flex-1">
            <p className="break-words text-caption text-fg-3">
              {t.plan.title} · <bdi>{page.name}</bdi>
            </p>
            <p className="text-title-sm text-fg">{t.packages[info.pkg.id]}</p>
          </div>
          <StatusBadge info={info} />
        </div>
        <dl className="mt-4 grid grid-cols-2 rounded-control border border-line">
          <PlanFigure
            label={t.plan.timeLeft}
            value={info.daysLeft === 0 ? t.plan.today : t.plan.days(info.daysLeft)}
            meter={info.daysLeft / period}
            // The day alone while it is near enough to be unmistakable; with its year when it is most of a year away.
            foot={t.plan.until(info.daysLeft <= 300 ? t.formatDay(parseDate(info.endsAt)) : t.formatDate(parseDate(info.endsAt)))}
            qa="plan-days"
            tone={ending ? 'warn' : 'accent'}
          />
          {/* Posts without a limit: how many reply now, and "Unlimited" under it. */}
          <PlanFigure
            label={t.plan.activePosts}
            value={unlimited ? formatNumber(info.used) : t.common.usage(formatNumber(info.used), formatNumber(info.limit))}
            meter={unlimited ? null : info.limit > 0 ? info.used / info.limit : 0}
            foot={unlimited ? t.packages.unlimitedShort : t.plan.postsLeft(Math.max(0, info.limit - info.used))}
            qa="plan-usage"
            className="border-s border-line"
          />
        </dl>
        {/* The last days: when it ends and what then stops, with the hourglass; calm, not an alarm. */}
        {ending && (
          <div data-qa="plan-note" data-tone="warn" className="mt-3 flex items-center gap-3 rounded-control border border-line bg-subtle p-3">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-control bg-warn-tint">
              <Hourglass size={20} className="text-warn" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-label text-fg">{t.plan.endsOn(info.daysLeft === 0 ? null : t.formatDay(parseDate(info.endsAt)))}</p>
              <p className="text-caption text-fg-2">{t.plan.endingText}</p>
            </div>
          </div>
        )}
      </section>
    )
  }

  return <NoPlanCard page={page} info={info} showAction={showAction} />
}

/**
 * No plan, or an ended one: the page and its state beside the sign; under them, across the card, what to do
 * (in lines of even length); then the actions: the free plan first while this page can start it, then buying.
 */
function NoPlanCard({ page, info, showAction }: { page: Page; info: PlanInfo; showAction: boolean }) {
  const { t } = useSettings()
  const app = useApp()
  const { packages } = usePackages()
  const expired = info.status === 'expired'
  const free = showAction && Boolean(freeOffer(packages)) && canActivateFree(app) && freeEligible(page)
  return (
    <section data-qa="plan-card" data-status={info.status} className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" data-tone={expired ? 'bad' : 'neutral'} className={cx('inline-flex size-control shrink-0 items-center justify-center rounded-control', expired ? 'bg-danger-tint' : 'bg-tint')}>
          <Crown size={20} className={expired ? 'text-danger' : 'text-icon'} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-caption text-fg-3">
            {t.plan.title} · <bdi>{page.name}</bdi>
          </p>
          <p data-qa="plan-status" className="text-title-sm text-fg">
            {expired && info.pkg ? `${t.packages[info.pkg.id]} · ${t.plan.expired}` : t.plan.none}
          </p>
        </div>
      </div>
      {/* What to do: on Plans, with no plan yet, the packages right under it say it already. */}
      {(expired || showAction) && (
        <p data-qa="plan-note" className="mt-3 text-balance text-label text-fg-2">
          {expired ? t.plan.expiredText : t.plan.noneText}
        </p>
      )}
      {showAction && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          {free && <StartFree />}
          <Link to="/plans" data-qa="plan-action" className={buttonClass(free ? 'secondary' : 'primary', 'w-full sm:w-auto sm:min-w-56')}>
            {t.plan.buy}
          </Link>
        </div>
      )}
    </section>
  )
}

/** A day as year/month/day (2026/12/23; Latin digits, as every number in the app). */
const yearMonthDay = (date: Date) => `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`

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
      className={cx('flex items-center gap-3.5 rounded-card border border-line bg-surface p-4 shadow-card hover:border-line-strong', PRESS)}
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
  const templateNames = useMemo(() => new Map(app.templates.map((tpl) => [tpl.id, tpl.name])), [app.templates])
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
            className={cx('mt-1.5 inline-flex min-h-control max-w-full items-center gap-2 rounded-control border border-line bg-surface py-1 pe-2.5 ps-1.5 text-label text-fg shadow-button hover:border-line-strong', PRESS)}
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
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className="-me-2 inline-flex min-h-control items-center rounded-control px-2 text-label text-accent-text hover:bg-tint">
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
              <PostsWaiting state={postsState(app, page.id) as 'loading' | 'error'} pageId={page.id} instagram={page.platform === 'instagram'} />
            </div>
          ) : latest.length === 0 ? (
            <EmptyState
              icon={tab === 'post' ? FileText : Clapperboard}
              title={tab === 'post' ? t.media.emptyPosts : t.media.emptyReels}
              body={tab === 'post' ? t.media.emptyPostsBody : t.media.emptyReelsBody}
              compact
              className="mt-4"
            />
          ) : (
            <div className="mt-4 grid items-start gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {latest.map((post) => (
                <PostCard key={post.id} post={post} page={page} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} canLike={page?.canLike !== false} />
              ))}
            </div>
          )}
        </Tabs>
      </section>
    </div>
  )
}
