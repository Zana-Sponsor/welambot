import { DayChart } from '../../components/DayChart'
import { formatNumber } from '../../i18n'
import { cx } from '../../lib/cx'
import type { DaySum } from './api'
import { useMoney } from './kit'
import { useAdminText } from './text'

/*
 * Sales charts: paid sales per day as columns (the shared DayChart, the same one the customer's statistics
 * use), and ranked lists as thin bars.
 */

/** Paid sales per day, as columns; the table and the tooltip also give the number of orders. */
export function DayColumns({ data, title, qa }: { data: readonly DaySum[]; title: string; qa?: string }) {
  const a = useAdminText()
  const money = useMoney()
  return (
    <DayChart
      data={data.map((d) => ({ day: d.day, value: d.amount }))}
      title={title}
      format={money}
      labels={{ day: a.sales.day, value: a.orders.amount, showTable: a.sales.showTable, showChart: a.sales.showChart, empty: a.sales.empty }}
      extra={{ label: a.orders.filters.paid, cell: (index) => formatNumber(data[index]?.count ?? 0), tip: (index) => a.sales.orders(data[index]?.count ?? 0) }}
      qa={qa}
    />
  )
}

/** A ranked list as thin bars from the start edge, each with its value at the tip. */
export function RankBars({ rows, label, qa }: { rows: readonly { id: string; name: string; amount: number; count: number }[]; label: string; qa?: string }) {
  const a = useAdminText()
  const money = useMoney()
  const max = Math.max(1, ...rows.map((row) => row.amount))
  if (rows.length === 0) return <p className="py-6 text-center text-label text-fg-3">{a.sales.empty}</p>
  return (
    <ul aria-label={label} data-qa={qa} className="flex flex-col gap-4">
      {rows.map((row) => (
        <li key={row.id} data-qa="rank-row" className="min-w-0">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words text-label text-fg">{row.name}</span>
            <span className="shrink-0 text-label tabular-nums text-fg">
              <bdi>{money(row.amount)}</bdi>
              <span className="ms-2 text-caption text-fg-3">{a.sales.orders(row.count)}</span>
            </span>
          </div>
          <div className="relative mt-1.5 h-3">
            <span
              aria-hidden="true"
              data-round=""
              className={cx('absolute inset-y-0 start-0 rounded-e-[4px] bg-accent', row.amount === 0 && 'hidden')}
              style={{ width: `${Math.max(1, (row.amount / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
