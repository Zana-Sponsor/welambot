import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { formatNumber } from '../i18n'

/*
 * One value per day as columns, drawn by hand in SVG (no chart library), shared by the customer's
 * statistics and the admin console's sales: one series in the brand blue, thin columns with a 4px rounded
 * top on a square base, 2px of surface between neighbours, a hairline grid, the best day labelled, and every
 * value one hover, tap or arrow key away (and in the table view). Days run the way the text reads.
 */

const PLOT_HEIGHT = 168
const AXIS_BAND = 28
const TOP_ROOM = 22
const BAR_MAX = 24
const GAP = 2

export interface DayValue {
  /** yyyy-mm-dd */
  day: string
  value: number
}

export interface DayChartLabels {
  day: string
  value: string
  showTable: string
  showChart: string
  empty: string
}

/** Clean steps for the value axis: 0 and up to four round numbers above the largest value. */
function ticks(max: number): number[] {
  if (max <= 0) return [0]
  const rough = max / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? power * 10)
  const result: number[] = []
  for (let value = 0; value <= max + step * 0.001; value += step) result.push(value)
  if ((result.at(-1) ?? 0) < max) result.push((result.at(-1) ?? 0) + step)
  return result
}

/** 1,500 / 15K / 1.2M: one style for a whole axis, picked by its largest tick. */
function compact(value: number, largest: number): string {
  if (largest < 10000) return formatNumber(value)
  if (largest < 1_000_000) return `${formatNumber(Math.round((value / 1000) * 10) / 10)}K`
  return `${formatNumber(Math.round((value / 1_000_000) * 10) / 10)}M`
}

/** "28/11" for the axis: short enough for every day of a month, the same in every language. */
const shortDay = (day: string) => `${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}`
/** Noon on that day, so the date shown never slips to the day before in any time zone. */
const dateOf = (day: string) => new Date(`${day}T12:00:00`)

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)))
    observer.observe(element)
    setWidth(Math.floor(element.getBoundingClientRect().width))
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

interface DayChartProps {
  data: readonly DayValue[]
  /** Names the series (the chart's accessible name starts with it). */
  title: string
  /** A value as people read it (tooltip, table, the best day's label). */
  format: (value: number) => string
  labels: DayChartLabels
  /** A second figure for each day: a column in the table and a line in the tooltip. */
  extra?: { label: string; cell: (index: number) => string; tip: (index: number) => string }
  /** Shown at the start of the row that holds the table switch (the chart's visible title). */
  heading?: ReactNode
  qa?: string
}

export function DayChart({ data, title, format, labels, extra, heading, qa }: DayChartProps) {
  const { t } = useSettings()
  const { ref, width } = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const tableId = useId()
  const rtl = t.dir === 'rtl'

  const max = Math.max(0, ...data.map((d) => d.value))
  const steps = ticks(max)
  const top = steps.at(-1) ?? 0
  const axisWidth = Math.max(28, ...steps.map((v) => compact(v, top).length * 7 + 8))
  const plotWidth = Math.max(0, width - axisWidth)
  const slot = data.length ? plotWidth / data.length : 0
  const bar = Math.max(2, Math.min(BAR_MAX, slot - GAP))
  const y = (value: number) => TOP_ROOM + PLOT_HEIGHT - (top ? (value / top) * PLOT_HEIGHT : 0)
  const x = (index: number) => {
    const fromStart = axisWidth + index * slot + (slot - bar) / 2
    return rtl ? width - fromStart - bar : fromStart
  }
  const best = data.reduce((found, d, index) => (d.value > (data[found]?.value ?? 0) ? index : found), 0)
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotWidth / 44))))
  const total = data.reduce((sum, d) => sum + d.value, 0)
  const summary = `${title}: ${format(total)}. ${data[best] && data[best].value > 0 ? `${labels.day} ${shortDay(data[best].day)}: ${format(data[best].value)}` : labels.empty}`

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const along = rtl ? box.right - event.clientX : event.clientX - box.left
    const index = Math.floor((along - axisWidth) / slot)
    setActive(index >= 0 && index < data.length ? index : null)
  }

  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft'
    if (event.key !== forward && event.key !== backward && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    setActive((current) => {
      if (event.key === 'Home') return 0
      if (event.key === 'End') return data.length - 1
      const from = current ?? (event.key === forward ? -1 : data.length)
      return Math.min(data.length - 1, Math.max(0, from + (event.key === forward ? 1 : -1)))
    })
  }

  // A label centred on its column, except at the chart's two ends, where it lines up with the column's outer
  // edge instead, so it is never cut off.
  const labelAt = (index: number): { x: number; textAnchor: 'start' | 'middle' | 'end' } => {
    const middle = x(index) + bar / 2
    if (middle < 20) return { x: x(index), textAnchor: 'start' }
    if (middle > width - 20) return { x: x(index) + bar, textAnchor: 'end' }
    return { x: middle, textAnchor: 'middle' }
  }

  const shown = active === null ? null : data[active]
  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active) + bar / 2, 70), Math.max(70, width - 70))

  return (
    <div data-qa={qa}>
      {/* The chart's title in the middle; the table/chart switch under it, also in the middle. */}
      <div className="mb-3 flex flex-col items-center gap-0.5 text-center">
        {heading ?? null}
        <button
          type="button"
          onClick={() => setTable((v) => !v)}
          aria-expanded={table}
          aria-controls={tableId}
          data-qa="chart-table-toggle"
          className="h-11 shrink-0 rounded-control px-3 text-label text-accent-text underline-offset-4 transition-[background-color,transform] duration-150 ease-soft hover:underline active:scale-[0.97] active:bg-tint active:duration-75 motion-reduce:active:scale-100"
        >
          {table ? labels.showChart : labels.showTable}
        </button>
      </div>
      {table ? (
        <div id={tableId} className="max-h-80 overflow-y-auto">
          <table className="w-full border-collapse text-label">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="h-10 text-start text-caption text-fg-2">
                  {labels.day}
                </th>
                {extra && (
                  <th scope="col" className="h-10 text-end text-caption text-fg-2">
                    {extra.label}
                  </th>
                )}
                <th scope="col" className="h-10 text-end text-caption text-fg-2">
                  {labels.value}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((d, index) => (
                <tr key={d.day} className="border-b border-line last:border-b-0">
                  <td className="h-10 tabular-nums text-fg">{t.formatDate(dateOf(d.day))}</td>
                  {extra && <td className="h-10 text-end tabular-nums text-fg-2">{extra.cell(index)}</td>}
                  <td className="h-10 text-end tabular-nums text-fg">{format(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative" style={{ height: TOP_ROOM + PLOT_HEIGHT + AXIS_BAND }}>
          {width > 0 && (
            <svg
              width={width}
              height={TOP_ROOM + PLOT_HEIGHT + AXIS_BAND}
              role="img"
              aria-label={summary}
              tabIndex={0}
              onPointerMove={pick}
              onPointerDown={pick}
              // A finger leaves the chart as it lifts: the day it tapped stays shown until a tap elsewhere.
              onPointerLeave={(event: PointerEvent<SVGSVGElement>) => {
                if (event.pointerType !== 'touch') setActive(null)
              }}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              data-qa="chart-plot"
              className="block touch-pan-y outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            >
              {steps.map((value) => (
                <g key={value}>
                  <line x1={rtl ? 0 : axisWidth} x2={rtl ? width - axisWidth : width} y1={y(value)} y2={y(value)} stroke="var(--c-line)" strokeWidth={1} shapeRendering="crispEdges" />
                  <text x={rtl ? width - axisWidth + 8 : axisWidth - 8} y={y(value)} dy="0.32em" textAnchor={rtl ? 'start' : 'end'} direction="ltr" className="fill-fg-3 text-caption tabular-nums">
                    {compact(value, top)}
                  </text>
                </g>
              ))}
              {data.map((d, index) => {
                if (d.value <= 0) return null
                const h = Math.max(2, (d.value / (top || 1)) * PLOT_HEIGHT)
                const r = Math.min(4, bar / 2, h)
                const left = x(index)
                const base = TOP_ROOM + PLOT_HEIGHT
                const path = `M${left},${base} V${base - h + r} Q${left},${base - h} ${left + r},${base - h} H${left + bar - r} Q${left + bar},${base - h} ${left + bar},${base - h + r} V${base} Z`
                return <path key={d.day} d={path} fill={index === active ? 'var(--c-accent-hover)' : 'var(--c-accent)'} data-qa="chart-bar" />
              })}
              {data[best] && data[best].value > 0 && (
                <text {...labelAt(best)} y={y(data[best].value) - 8} direction="ltr" className="fill-fg-2 text-caption tabular-nums">
                  {compact(data[best].value, top)}
                </text>
              )}
              {data.map((d, index) =>
                index === data.length - 1 || (index % labelEvery === 0 && data.length - 1 - index >= labelEvery) ? (
                  <text key={d.day} {...labelAt(index)} y={TOP_ROOM + PLOT_HEIGHT + 18} direction="ltr" className="fill-fg-3 text-caption tabular-nums">
                    {shortDay(d.day)}
                  </text>
                ) : null,
              )}
              {active !== null && <line x1={x(active) + bar / 2} x2={x(active) + bar / 2} y1={TOP_ROOM} y2={TOP_ROOM + PLOT_HEIGHT} stroke="var(--c-line-strong)" strokeWidth={1} pointerEvents="none" />}
            </svg>
          )}
          {shown && active !== null && (
            <div
              role="status"
              data-qa="chart-tooltip"
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-control border border-line bg-surface px-3 py-2 shadow-overlay"
              style={{ left: tipLeft }}
            >
              <span className="block text-label text-fg">
                <bdi>{format(shown.value)}</bdi>
              </span>
              <span className="block text-caption text-fg-2">
                {t.formatDate(dateOf(shown.day))}
                {extra && ` · ${extra.tip(active)}`}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
