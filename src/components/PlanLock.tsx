import { useId } from 'react'
import { Link } from '../app/router'
import { cx } from '../lib/cx'
import { Check, type IconComponent } from './icons'
import { buttonClass } from './ui'

/**
 * In place of what only the plans open (the free plan has no orders, no answers by question, no Arabic
 * replies): what is not there, what a plan adds, and the way to the plans. The mark sits beside the title and
 * its line, the points come under a rule, the button last. `inset`: inside a form, a quieter box whose button
 * leaves the form's own (save) the only primary one; else a card of its own, on a screen.
 */
export function PlanLock({
  qa,
  icon: Icon,
  title,
  body,
  points,
  action,
  inset = false,
  className,
}: {
  qa: string
  icon: IconComponent
  title: string
  body: string
  points: readonly string[]
  action: string
  inset?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <section data-qa={qa} aria-labelledby={id} className={cx('rounded-card border border-line p-5 sm:p-6', inset ? 'bg-subtle' : 'bg-surface shadow-card', className)}>
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cx('inline-flex size-12 shrink-0 items-center justify-center rounded-control', inset ? 'bg-surface shadow-card' : 'bg-tint')}>
          <Icon size={24} className="text-icon" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-balance text-title-sm text-fg">
            {title}
          </h2>
          <p className="mt-2 text-pretty text-label text-fg-2">{body}</p>
        </div>
      </div>
      <ul data-qa={`${qa}-points`} className="mt-5 flex flex-col gap-3 border-t border-line pt-5">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-3 text-label text-fg">
            <span aria-hidden="true" className={cx('inline-flex size-[22px] shrink-0 items-center justify-center rounded-pill', inset ? 'bg-surface' : 'bg-tint')}>
              <Check size={14} className="text-accent-text" />
            </span>
            <span className="min-w-0">{point}</span>
          </li>
        ))}
      </ul>
      <Link to="/plans" data-qa={`${qa}-plans`} className={buttonClass(inset ? 'secondary' : 'primary', 'mt-6 w-full sm:w-auto sm:min-w-40')}>
        {action}
      </Link>
    </section>
  )
}
