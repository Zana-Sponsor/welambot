import { Check } from './icons'
import type { ArtName } from './illustrations'
import { EmptyState } from './ui'

/**
 * In place of what only the plans open (the free plan has no orders, no answers by question, no Arabic
 * replies, no voice or products in private messages): the same shape as every empty place, with its own lock
 * drawing, what is not there, what a plan adds as ticked lines, and the way to the plans. `inset`: inside a
 * form, the quieter frame (the form's own save stays its one primary button); else a card on a screen.
 */
export function PlanLock({
  qa,
  art,
  title,
  body,
  points,
  action,
  inset = false,
  className,
}: {
  qa: string
  art: ArtName
  title: string
  body: string
  points: readonly string[]
  action: string
  inset?: boolean
  className?: string
}) {
  return (
    <EmptyState
      qa={qa}
      art={art}
      title={title}
      body={body}
      action={{ label: action, to: '/plans', qa: `${qa}-plans` }}
      frame={inset ? 'inset' : 'card'}
      className={className}
    >
      <ul data-qa={`${qa}-points`} className="mt-5 flex w-full max-w-[36ch] flex-col gap-2.5 text-start">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-3 text-label text-fg">
            <span aria-hidden="true" data-round="" className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-pill bg-tint">
              <Check size={14} className="text-accent-text" />
            </span>
            <span className="min-w-0">{point}</span>
          </li>
        ))}
      </ul>
    </EmptyState>
  )
}
