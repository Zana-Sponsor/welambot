import { useMemo, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronDown, Clock, Crown, Hourglass } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { buttonClass, CheckBadge, PRESS, ScreenHeader, SectionTitle, Tabs, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { freeOffer, usePackages } from '../data/catalog'
import { canBuyFor, planInfo, postsState, selectedPage, startFreePlan, useApp, type FreeResult, type MediaType, type Page, type PlanInfo } from '../data/store'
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
      <span data-qa="plan-status" data-tone="good" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill bg-tint pe-3 ps-1.5 text-label text-accent-text">
        <CheckBadge size={18} />
        {t.plan.active}
      </span>
    )
  }
  const ending = info.status === 'ending'
  return (
    <span
      data-qa="plan-status"
      data-tone={ending ? 'warn' : 'bad'}
      className={cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill px-3 text-label', ending ? 'bg-warn-tint text-warn' : 'bg-danger-tint text-danger')}
    >
      {ending && <Clock size={16} className="shrink-0 text-warn" />}
      {ending ? t.plan.endingSoon : info.status === 'expired' ? t.plan.expired : t.plan.none}
    </span>
  )
}

/** A slim bar that fills from the start edge. `value` runs from 0 to 1; amber when time is nearly up. */
function Meter({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'warn' }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10
  return (
    <span aria-hidden="true" data-tone={tone === 'warn' ? 'warn' : undefined} className="block h-1.5 overflow-hidden rounded-pill bg-line">
      <span className={cx('block h-full origin-left animate-grow rounded-pill rtl:origin-right', tone === 'warn' ? 'bg-warn' : 'bg-accent')} style={{ width: `${percent}%` }} />
    </span>
  )
}

/** One of the plan's two figures: a label, the number, its bar, and a line under it. */
function PlanFigure({ label, value, meter, foot, qa, tone, className }: { label: string; value: string; meter: number; foot: string; qa: string; tone?: 'accent' | 'warn'; className?: string }) {
  return (
    <div className={cx('min-w-0 p-4 text-center lg:p-5', className)}>
      <dt className="text-caption text-fg-2">{label}</dt>
      <dd data-qa={qa} className="mt-1 text-title text-fg tabular-nums">
        {value}
      </dd>
      <dd className="mt-3">
        <Meter value={meter} tone={tone} />
      </dd>
      <dd className="mt-2 text-caption text-fg-3">{foot}</dd>
    </div>
  )
}

/** What starting the free plan came to, in a sentence. */
export function freeMessage(t: Messages, result: FreeResult, page: string): string {
  const words: Record<FreeResult, string> = { ok: t.toast.freeStarted(page), used: t.toast.freeUsed, off: t.toast.freeOff, hasPlan: t.toast.hasPlan, failed: t.toast.freeFailed }
  return words[result]
}

/** Starts the page's free plan with one tap (the loading sign meanwhile). */
function StartFree({ page }: { page: Page }) {
  const { t } = useSettings()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      data-qa="start-free"
      aria-busy={busy}
      onClick={async () => {
        if (busy) return
        setBusy(true)
        const result = await startFreePlan(page.id)
        setBusy(false)
        toast(freeMessage(t, result, page.name))
      }}
      className={buttonClass('primary', 'h-12 w-full text-body sm:w-auto sm:min-w-56')}
    >
      {busy && <LoaderMark size={22} inverse />}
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
    return (
      <section
        data-qa="plan-card"
        data-status={info.status}
        // Phones: one under the other. Wide screens: the plan and its two figures side by side, three equal parts.
        className="rounded-card border border-line bg-surface p-4 text-center shadow-card sm:p-5 lg:grid lg:grid-cols-3 lg:items-center lg:gap-6 lg:p-6"
      >
        {/* The sign, the name and the state, one under the other in the middle of their part. */}
        <div className="flex flex-col items-center gap-2">
          <PackageIcon pkg={info.pkg} size={48} />
          <div className="min-w-0">
            <p className="break-words text-caption text-fg-3">
              {t.plan.title} · <bdi>{page.name}</bdi>
            </p>
            <p className="text-title text-fg">{t.packages[info.pkg.id]}</p>
          </div>
          <StatusBadge info={info} />
        </div>
        <dl className="mt-5 grid grid-cols-2 rounded-control border border-line lg:col-span-2 lg:mt-0">
          <PlanFigure
            label={t.plan.timeLeft}
            value={info.daysLeft === 0 ? t.plan.today : t.plan.days(info.daysLeft)}
            meter={info.daysLeft / period}
            foot={t.plan.until(t.formatDate(parseDate(info.endsAt)))}
            qa="plan-days"
            tone={ending ? 'warn' : 'accent'}
          />
          <PlanFigure
            label={t.plan.activePosts}
            value={t.common.usage(formatNumber(info.used), formatNumber(info.limit))}
            meter={info.limit > 0 ? info.used / info.limit : 0}
            foot={t.plan.postsLeft(Math.max(0, info.limit - info.used))}
            qa="plan-usage"
            className="border-s border-line"
          />
        </dl>
        {/* The last days: when it ends and what then stops, with the hourglass; calm, not an alarm. */}
        {ending && (
          <div data-qa="plan-note" data-tone="warn" className="mt-3 flex flex-col items-center gap-2 rounded-control border border-line bg-subtle p-4 text-center lg:col-span-3 lg:mt-0">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-control bg-warn-tint">
              <Hourglass size={20} className="text-warn" />
            </span>
            <div className="min-w-0">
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
  const { packages } = usePackages()
  const expired = info.status === 'expired'
  const free = showAction && Boolean(freeOffer(packages)) && !page.freeUsed && canBuyFor(page)
  return (
    <section data-qa="plan-card" data-status={info.status} className="rounded-card border border-line bg-surface p-4 text-center shadow-card sm:p-5 lg:p-6">
      <div className="flex flex-col items-center gap-2">
        <span aria-hidden="true" data-tone={expired ? 'bad' : 'neutral'} className={cx('inline-flex size-12 shrink-0 items-center justify-center rounded-control', expired ? 'bg-danger-tint' : 'bg-tint')}>
          <Crown size={24} className={expired ? 'text-danger' : 'text-icon'} />
        </span>
        <div className="min-w-0">
          <p className="break-words text-caption text-fg-3">
            {t.plan.title} · <bdi>{page.name}</bdi>
          </p>
          <p data-qa="plan-status" className="text-title text-fg">
            {expired && info.pkg ? `${t.packages[info.pkg.id]} · ${t.plan.expired}` : t.plan.none}
          </p>
        </div>
      </div>
      <p data-qa="plan-note" className="mx-auto mt-3 max-w-prose text-balance text-label text-fg-2">
        {expired ? t.plan.expiredText : t.plan.noneText}
      </p>
      {showAction && (
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-center">
          {free && <StartFree page={page} />}
          <Link to="/plans" data-qa="plan-action" className={buttonClass(free ? 'secondary' : 'primary', 'h-12 w-full text-body sm:w-auto sm:min-w-56')}>
            {t.plan.buy}
          </Link>
        </div>
      )}
    </section>
  )
}

export function sortNewest<T extends { date: string; id: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : b.date.localeCompare(a.date)))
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
            // The page's picture at one end and the arrow in a place as wide at the other, so the name is centred.
            className={cx('mt-1.5 inline-flex min-h-12 max-w-full items-center gap-2 rounded-pill border border-line bg-surface p-1 text-body text-fg shadow-card hover:border-line-strong active:bg-subtle', PRESS)}
          >
            <PageAvatar page={page} size={38} />
            <bdi className="min-w-0 break-words px-1 text-center">{page.name}</bdi>
            <span className="sr-only">{t.menu.switchPage}</span>
            <span aria-hidden="true" className="flex size-[38px] shrink-0 items-center justify-center">
              <ChevronDown size={18} className="text-icon" />
            </span>
          </button>
        }
      />
      {__LIVE__ && <Reconnect page={page} />}
      <PlanCard page={page} info={info} />
      <section aria-labelledby="latest-title" className="mt-6">
        <SectionTitle
          id="latest-title"
          action={
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className={cx('-me-2 inline-flex min-h-11 items-center rounded-control px-2.5 text-label text-accent-text hover:bg-tint active:bg-tint', PRESS)}>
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
        />
        {__LIVE__ && postsState(app, page.id) !== 'ready' ? (
          <div className="mt-4">
            <PostsWaiting state={postsState(app, page.id) as 'loading' | 'error'} pageId={page.id} instagram={page.platform === 'instagram'} />
          </div>
        ) : latest.length === 0 ? (
          <p className="mt-4 rounded-card border border-dashed border-line-strong bg-surface px-4 py-10 text-center text-label text-fg-2">
            {tab === 'post' ? t.media.emptyPosts : t.media.emptyReels}
          </p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {latest.map((post) => (
              <PostCard key={post.id} post={post} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} canLike={page?.canLike !== false} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
