import { useMemo } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronDown, Clock, Crown } from '../components/icons'
import { Avatar, buttonClass, CheckBadge, PRESS, ScreenHeader, SectionTitle, Tabs } from '../components/ui'
import { planInfo, postsState, selectedPage, useApp, type MediaType, type Page, type PlanInfo } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { PostsWaiting, Reconnect } from './LiveBits'
import { PostCard } from './PostCard'

/**
 * The plan's state in a few words. `onBrand`: on the blue plan card, so the chip is white (or amber when the
 * plan is about to end).
 */
export function StatusBadge({ info, onBrand = false }: { info: PlanInfo; onBrand?: boolean }) {
  const { t } = useSettings()
  if (info.status === 'active') {
    return (
      <span
        data-qa="plan-status"
        data-tone="good"
        className={cx(
          'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill pe-3 ps-1.5 text-label',
          onBrand ? 'bg-on-accent text-accent-hover dark:bg-surface dark:text-accent-text' : 'bg-tint text-accent-text',
        )}
      >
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

/** A slim bar that fills from the start edge, white on the blue card. `value` runs from 0 to 1. */
function Meter({ value }: { value: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10
  return (
    <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-pill bg-accent dark:bg-line">
      <span className="block h-full origin-left animate-grow rounded-pill bg-on-accent rtl:origin-right" style={{ width: `${percent}%` }} />
    </span>
  )
}

/** The Welambot bubble, large and faint in the plan card's top corner. */
function BubbleArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="128 128 768 768" className={className}>
      <path fill="currentColor" d="M 380.3 872.7 A 307.2 307.2 0 0 0 166.6 873.9 Q 137.3 886.7 150.1 857.4 A 307.2 307.2 0 0 0 151.3 643.7 A 384 384 0 1 1 380.3 872.7 Z" />
    </svg>
  )
}

/**
 * The page's plan at a glance. A running plan is the blue card: its name and state on top, then the two
 * figures that matter side by side, days left and posts in use, each with a bar; nothing to press, as
 * nothing can be bought until it ends. No plan, or an ended one: a plain card that says so and offers the
 * one action (`showAction`).
 */
export function PlanCard({ page, info, showAction = true }: { page: Page; info: PlanInfo; showAction?: boolean }) {
  const { t } = useSettings()
  const running = (info.status === 'active' || info.status === 'ending') && info.pkg && info.endsAt

  if (running && info.pkg && info.endsAt) {
    const period = Math.max(1, info.pkg.months * 30)
    const tile = 'min-w-0 rounded-control bg-accent-hover p-3.5 dark:bg-subtle'
    return (
      <section data-qa="plan-card" data-status={info.status} className="relative overflow-hidden rounded-card bg-accent p-5 text-on-accent shadow-raised dark:bg-tint">
        {/* Upside down, so its tail sits outside the card and only the round body shows. */}
        <BubbleArt className="pointer-events-none absolute -end-12 -top-20 size-44 -scale-y-100 text-accent-hover dark:text-subtle" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-label break-words">
              {t.plan.title} · <bdi>{page.name}</bdi>
            </p>
            <p className="mt-0.5 text-display-sm">{t.packages[info.pkg.id]}</p>
          </div>
          <StatusBadge info={info} onBrand />
        </div>
        <dl className="relative mt-5 grid grid-cols-2 gap-3">
          <div className={tile}>
            <dt className="text-caption">{t.plan.timeLeft}</dt>
            <dd data-qa="plan-days" className="mt-0.5 text-title tabular-nums">
              {info.daysLeft === 0 ? t.plan.today : t.plan.days(info.daysLeft)}
            </dd>
            <dd className="mt-2.5">
              <Meter value={info.daysLeft / period} />
            </dd>
            <dd className="mt-2 text-caption">{t.plan.until(t.formatDate(parseDate(info.endsAt)))}</dd>
          </div>
          <div className={tile}>
            <dt className="text-caption">{t.plan.activePosts}</dt>
            <dd data-qa="plan-usage" className="mt-0.5 text-title tabular-nums">
              {t.common.usage(formatNumber(info.used), formatNumber(info.limit))}
            </dd>
            <dd className="mt-2.5">
              <Meter value={info.limit > 0 ? info.used / info.limit : 0} />
            </dd>
            <dd className="mt-2 text-caption">{t.plan.postsLeft(Math.max(0, info.limit - info.used))}</dd>
          </div>
        </dl>
        {info.status === 'ending' && (
          <p data-qa="plan-note" className="relative mt-4 rounded-control bg-warn-tint px-3.5 py-2.5 text-label text-warn">
            {t.plan.endingText}
          </p>
        )}
      </section>
    )
  }

  const expired = info.status === 'expired'
  return (
    <section data-qa="plan-card" data-status={info.status} className="rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="flex items-start gap-3.5">
        <span aria-hidden="true" data-tone={expired ? 'bad' : 'neutral'} className={cx('inline-flex size-12 shrink-0 items-center justify-center rounded-control', expired ? 'bg-danger-tint' : 'bg-tint')}>
          <Crown size={22} className={expired ? 'text-danger' : 'text-icon'} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-caption text-fg-3 break-words">
            {t.plan.title} · <bdi>{page.name}</bdi>
          </p>
          <p data-qa="plan-status" className="mt-0.5 text-title text-fg">
            {expired && info.pkg ? `${t.packages[info.pkg.id]} · ${t.plan.expired}` : t.plan.none}
          </p>
          <p data-qa="plan-note" className="mt-1 text-label text-fg-2">
            {expired ? t.plan.expiredText : t.plan.noneText}
          </p>
        </div>
      </div>
      {showAction && (
        <Link to="/plans" data-qa="plan-action" className={buttonClass('primary', 'mt-4 w-full')}>
          {t.plan.buy}
        </Link>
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
            className={cx('mt-1.5 inline-flex min-h-11 max-w-full items-center gap-2 rounded-pill border border-line bg-surface py-1 pe-3 ps-1 text-label text-fg shadow-card hover:border-line-strong', PRESS)}
          >
            <Avatar name={page.name} src={page.picture} size={34} />
            <bdi className="min-w-0 break-words text-start">{page.name}</bdi>
            <span className="sr-only">{t.menu.switchPage}</span>
            <ChevronDown size={18} className="shrink-0 text-icon" />
          </button>
        }
      />
      {__LIVE__ && <Reconnect page={page} />}
      <PlanCard page={page} info={info} />
      <section aria-labelledby="latest-title" className="mt-8">
        <SectionTitle
          id="latest-title"
          action={
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className="-me-2 inline-flex min-h-11 items-center rounded-control px-2 text-label text-accent-text hover:bg-tint">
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
            <PostsWaiting state={postsState(app, page.id) as 'loading' | 'error'} pageId={page.id} />
          </div>
        ) : latest.length === 0 ? (
          <p className="mt-4 rounded-card border border-dashed border-line-strong bg-surface px-4 py-10 text-center text-label text-fg-2">
            {tab === 'post' ? t.media.emptyPosts : t.media.emptyReels}
          </p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {latest.map((post) => (
              <PostCard key={post.id} post={post} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
