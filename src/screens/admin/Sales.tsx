import { useState } from 'react'
import { useSettings } from '../../app/settings'
import { cx } from '../../lib/cx'
import { admin } from './api'
import { DayColumns, RankBars } from './Chart'
import { FilterChips, ListState, Panel, SectionHeader, StatTile, useLoad, useMoney } from './kit'
import { useAdminText } from './text'

/*
 * Sales: paid orders only (a refund takes an order out), counted by day in Erbil time. One period filter
 * scopes the chart and the two breakdowns below it; the totals above always show today, the last 7 and
 * 30 days, this month and all time.
 */

const RANGES = [7, 30, 90] as const
type Range = (typeof RANGES)[number]

export function SalesSection() {
  const { t } = useSettings()
  const a = useAdminText()
  const money = useMoney()
  const [days, setDays] = useState<Range>(30)
  const report = useLoad(() => admin.sales(days), String(days))
  const data = report.data

  return (
    <>
      <SectionHeader title={a.sections.sales} intro={a.sales.byDayHint} />
      <div className="mb-5">
        <FilterChips
          label={a.sales.range}
          value={String(days) as `${Range}`}
          onChange={(value) => setDays(Number(value) as Range)}
          qa="admin-filter"
          options={RANGES.map((value) => ({ value: String(value) as `${Range}`, label: a.sales.days(value) }))}
        />
      </div>
      <ListState loading={report.loading && !data} error={data ? null : report.error} empty={false} emptyText="" onRetry={report.reload}>
        {data && (
          <div data-qa="admin-sales" className={cx('flex flex-col gap-4 transition-opacity duration-150', report.loading && 'opacity-60')}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 2xl:grid-cols-6">
              <StatTile label={a.sales.today} value={money(data.totals.today.amount)} sub={a.sales.orders(data.totals.today.count)} qa="sales-today" />
              <StatTile label={a.sales.last7} value={money(data.totals.last7.amount)} sub={a.sales.orders(data.totals.last7.count)} />
              <StatTile label={a.sales.last30} value={money(data.totals.last30.amount)} sub={a.sales.orders(data.totals.last30.count)} />
              <StatTile label={a.sales.thisMonth} value={money(data.totals.thisMonth.amount)} sub={a.sales.orders(data.totals.thisMonth.count)} qa="sales-month" />
              <StatTile label={a.sales.all} value={money(data.totals.all.amount)} sub={a.sales.orders(data.totals.all.count)} qa="sales-all" />
              <StatTile label={a.sales.waiting} value={money(data.pending.amount)} sub={a.sales.orders(data.pending.count)} tone={data.pending.count > 0 ? 'warn' : undefined} qa="sales-waiting" />
            </div>
            <Panel title={`${a.sales.byDay} · ${a.sales.days(days)}`}>
              <div className="px-4 pb-4 sm:px-5">
                <DayColumns data={data.byDay} title={a.sales.byDay} qa="admin-sales-chart" />
              </div>
            </Panel>
            <div className="grid gap-4 md:grid-cols-2">
              <Panel title={a.sales.byPackage}>
                <div className="p-4 sm:p-5">
                  <RankBars label={a.sales.byPackage} qa="sales-by-package" rows={data.byPackage.map((row) => ({ ...row, name: t.packages[row.id] }))} />
                </div>
              </Panel>
              <Panel title={a.sales.byMethod}>
                <div className="p-4 sm:p-5">
                  <RankBars label={a.sales.byMethod} qa="sales-by-method" rows={data.byMethod.map((row) => ({ ...row, name: a.methods[row.id] }))} />
                </div>
              </Panel>
            </div>
          </div>
        )}
      </ListState>
    </>
  )
}
