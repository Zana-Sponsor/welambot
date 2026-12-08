import { adminPath, Link, useRouterActions } from '../../app/router'
import { useSettings } from '../../app/settings'
import { formatNumber } from '../../i18n'
import { useState } from 'react'
import { BrandMark } from '../../components/BrandMark'
import { ChevronDown } from '../../components/icons'
import { buttonClass, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin, type FacebookStatus } from './api'
import { DayColumns } from './Chart'
import { ListState, Panel, SectionHeader, StatTile, StatusPill, useLoad, useMoney } from './kit'
import { useAdminText } from './text'

/*
 * The first thing a super admin sees: this month's sales as the one big number, then today, waiting
 * orders, running plans, customers and the last day's errors and security events (each opens its
 * section), whether the app is open, the server's health, and the last seven days of sales.
 */

function uptime(seconds: number, a: ReturnType<typeof useAdminText>): string {
  const days = Math.floor(seconds / 86400)
  if (days >= 1) return a.time.days(days)
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return a.time.hours(hours)
  return a.time.minutes(Math.max(1, Math.floor(seconds / 60)))
}

export function OverviewSection() {
  const { t } = useSettings()
  const a = useAdminText()
  const money = useMoney()
  const { navigate } = useRouterActions()
  const overview = useLoad(() => admin.overview(), 'overview')
  const data = overview.data

  return (
    <>
      <SectionHeader
        title={a.sections.overview}
        action={
          <button type="button" onClick={overview.reload} data-qa="admin-refresh" className={buttonClass('secondary')}>
            {a.common.refresh}
          </button>
        }
      />
      <ListState loading={overview.loading && !data} error={data ? null : overview.error} empty={false} emptyText="" onRetry={overview.reload}>
        {data && (
          <div data-qa="admin-overview" className={cx('flex flex-col gap-4 transition-opacity duration-150', overview.loading && 'opacity-60')}>
            <div className="grid gap-4 lg:grid-cols-3">
              <section aria-labelledby="hero-label" className="rounded-card border border-line bg-surface p-5 shadow-card lg:col-span-1">
                <h2 id="hero-label" className="text-label text-fg-2">
                  {a.overview.hero}
                </h2>
                <p data-qa="admin-hero" className="mt-2 text-display-lg text-fg">
                  <bdi>{formatNumber(data.sales.thisMonth.amount)}</bdi>
                  <span className="ms-2 text-title-sm text-fg-2">{t.common.currency}</span>
                </p>
                <p className="mt-1 text-label text-fg-3">{a.overview.heroSub(data.sales.thisMonth.count)}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-caption text-fg-3">{a.sales.today}</p>
                    <p className="mt-0.5 text-body text-fg">
                      <bdi>{money(data.sales.today.amount)}</bdi>
                    </p>
                  </div>
                  <div>
                    <p className="text-caption text-fg-3">{a.sales.all}</p>
                    <p className="mt-0.5 text-body text-fg">
                      <bdi>{money(data.sales.all.amount)}</bdi>
                    </p>
                  </div>
                </div>
              </section>
              <Panel title={a.overview.week} className="lg:col-span-2" action={<Link to={adminPath('sales')} className="inline-flex h-control items-center text-label text-accent-text hover:underline">{a.overview.seeSales}</Link>}>
                <div className="px-5 pb-5">
                  <DayColumns data={data.sales.byDay} title={a.overview.week} qa="admin-week-chart" />
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile
                label={a.overview.waiting}
                value={formatNumber(data.sales.pending.count)}
                sub={a.overview.waitingSub(money(data.sales.pending.amount))}
                tone={data.sales.pending.count > 0 ? 'warn' : undefined}
                onClick={() => navigate(`${adminPath('orders')}?status=pending`)}
                qa="admin-tile-waiting"
              />
              <StatTile
                label={a.overview.activePlans}
                value={formatNumber(data.pages.active)}
                sub={a.overview.activePlansSub(data.pages.expired)}
                onClick={() => navigate(`${adminPath('pages')}?plan=active`)}
                qa="admin-tile-plans"
              />
              <StatTile
                label={a.overview.customers}
                value={formatNumber(data.users.customers)}
                sub={a.overview.customersSub(data.users.suspended)}
                onClick={() => navigate(adminPath('accounts'))}
                qa="admin-tile-customers"
              />
              <StatTile
                label={a.overview.errors}
                value={formatNumber(data.logs.errors24h)}
                sub={`${a.overview.last24h} · ${a.overview.security}: ${formatNumber(data.logs.security24h)}`}
                tone={data.logs.errors24h > 0 ? 'bad' : undefined}
                onClick={() => navigate(`${adminPath('logs')}?tab=${data.logs.errors24h > 0 ? 'error' : 'security'}`)}
                qa="admin-tile-errors"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {/* As the server's card beside it: the name and its state on one line, the details under a line. */}
              <Panel qa="admin-app-card">
                <div className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <h2 className="text-body text-fg">{a.sections.app}</h2>
                    <StatusPill tone={data.app.open ? 'good' : 'bad'}>{data.app.open ? a.overview.appOpen : a.overview.appClosed}</StatusPill>
                  </div>
                  <div className="mt-4 flex flex-col items-start gap-3 border-t border-line pt-4 sm:flex-row sm:gap-4">
                    <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                      <p className="text-label text-fg-2">{data.app.open ? a.overview.appOpenText : a.overview.appClosedText}</p>
                      {!data.app.open && data.app.message && (
                        <p className="mt-2 border-s-2 border-line-strong ps-3 text-label text-fg">
                          <bdi>{data.app.message}</bdi>
                        </p>
                      )}
                      {(data.app.paused?.length ?? 0) > 0 && (
                        <div data-qa="admin-paused-count" className="mt-2">
                          <StatusPill tone="warn">{a.app.pausedCount(data.app.paused.length)}</StatusPill>
                        </div>
                      )}
                    </div>
                    <Link to={adminPath('app')} className={buttonClass('secondary', 'shrink-0')}>
                      {a.overview.manage}
                    </Link>
                  </div>
                </div>
              </Panel>
              <Panel qa="admin-server-card">
                <div className="p-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <h2 className="text-body text-fg">{a.overview.server}</h2>
                      <StatusPill tone={data.server.db === 'up' ? 'good' : 'bad'} qa="admin-db-status">
                        {a.overview.database}: {data.server.db === 'up' ? a.overview.dbUp : a.overview.dbDown}
                      </StatusPill>
                    </div>
                    <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4">
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.release}</dt>
                        {/* Latin figures kept in their own order, under their label (not pushed to the other edge). */}
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg">
                          <bdi dir="ltr">{data.server.release.slice(0, 7)}</bdi>
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.uptime}</dt>
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg">{uptime(data.server.uptimeSeconds, a)}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.memory}</dt>
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg">
                          <bdi dir="ltr">{formatNumber(data.server.memoryMb)} MB</bdi>
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </Panel>
            </div>
            <FacebookCard />
          </div>
        )}
      </ListState>
    </>
  )
}

/** Instagram under Facebook: whether accounts can be connected (Unified Login), how many are, its notifications. */
function InstagramLines({ instagram, webhook }: { instagram: NonNullable<FacebookStatus['instagram']>; webhook: boolean | null }) {
  const a = useAdminText()
  const problems = Object.values(instagram.accounts.problems).reduce((n, count) => n + count, 0)
  return (
    <div data-qa="admin-instagram-lines" className="mt-4 border-t border-line pt-4">
      <h3 className="flex items-center gap-2 text-label text-fg">
        <BrandMark brand="instagram" size={18} />
        {a.facebook.instagram}
      </h3>
      {instagram.ready ? (
        <>
          <p className="mt-1 text-label text-fg">
            {a.facebook.instagramAccounts(instagram.accounts.connected, instagram.accounts.total)}
            {problems > 0 && <span className="text-warn"> · {a.facebook.instagramProblems(problems)}</span>}
          </p>
          <p className="mt-1 text-caption text-fg-3">
            {a.facebook.instagramConfig}: <bdi dir="ltr">{instagram.configId}</bdi>
          </p>
          {webhook === false && <p className="mt-1 text-caption text-warn">{a.facebook.instagramWebhookMissing}</p>}
        </>
      ) : (
        <p className="mt-1 text-label text-fg-2">{a.facebook.instagramOff}</p>
      )}
    </div>
  )
}

/** Facebook: whether sign-in and replies work, the pages connected, and the addresses Meta's dashboard needs. */
function FacebookCard() {
  const a = useAdminText()
  const status = useLoad(() => admin.facebook(), 'facebook')
  const [busy, setBusy] = useState(false)
  const data = status.data
  if (!data) return null
  const problems = Object.entries(data.pages.problems)
    .filter(([code]) => code !== 'not_subscribed')
    .reduce((n, [, count]) => n + count, 0)
  const tone = !data.ready ? 'bad' : data.webhook && !data.webhook.ok ? 'warn' : 'good'
  const label = !data.ready ? a.facebook.off : data.webhook && !data.webhook.ok ? a.facebook.webhookMissing : a.facebook.on

  const resubscribe = async () => {
    setBusy(true)
    try {
      const result = await admin.subscribeFacebook()
      toast(result.ok ? a.facebook.resubscribed : a.facebook.resubscribeFailed)
    } catch {
      toast(a.facebook.resubscribeFailed)
    }
    setBusy(false)
    status.reload()
  }

  const addresses: [string, string][] = [
    [a.facebook.redirect, data.addresses.redirect],
    [a.facebook.deauthorize, data.addresses.deauthorize],
    [a.facebook.deletion, data.addresses.dataDeletion],
    [a.facebook.webhook, data.addresses.webhook],
    ...(data.verifyToken ? ([[a.facebook.verifyToken, data.verifyToken]] as [string, string][]) : []),
  ]
  return (
    <Panel qa="admin-facebook-card">
      {/* The details at the card's full width; the button under Facebook's own lines, never a column beside them. */}
      <div className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-body text-fg">{a.facebook.title}</h2>
          <StatusPill tone={tone} qa="admin-facebook-status">
            {label}
          </StatusPill>
        </div>
        <p className="mt-0.5 text-label text-fg-2">{data.ready ? a.facebook.onText : a.facebook.offText}</p>
        <p className="mt-2 text-label text-fg">
          {a.facebook.pages(data.pages.connected, data.pages.total)}
          {problems > 0 && <span className="text-warn"> · {a.facebook.problems(problems)}</span>}
        </p>
        <p className="mt-1 text-caption text-fg-3">
          {a.facebook.config}: <bdi dir="ltr">{data.configId ?? a.facebook.noConfig}</bdi> · Graph <bdi dir="ltr">{data.graphVersion}</bdi>
        </p>
        {data.ready && data.webhook?.ok && data.webhook.pageMessages === false && <p className="mt-1 text-caption text-warn">{a.facebook.messagesMissing}</p>}
        {data.ready && (
          <button type="button" onClick={() => void resubscribe()} disabled={busy} aria-busy={busy || undefined} data-qa="admin-facebook-subscribe" className={buttonClass('secondary', 'mt-4')}>
            {a.facebook.resubscribe}
          </button>
        )}
        {data.instagram && <InstagramLines instagram={data.instagram} webhook={data.webhook?.instagram ?? null} />}
      </div>
      <details data-qa="admin-facebook-addresses" className="group border-t border-line">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 text-label text-fg-2 transition-colors duration-150 ease-soft hover:bg-subtle [&::-webkit-details-marker]:hidden">
          {a.facebook.addresses}
          <ChevronDown size={18} className="shrink-0 text-icon transition-transform duration-200 ease-soft group-open:rotate-180" />
        </summary>
        <dl className="grid gap-3 px-5 pb-5 pt-1">
          {addresses.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-caption text-fg-3">{name}</dt>
              <dd className="mt-0.5 break-all text-label text-fg">
                <bdi dir="ltr" className="select-all">
                  {value}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </Panel>
  )
}
