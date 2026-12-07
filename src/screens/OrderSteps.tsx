import { useSettings } from '../app/settings'
import { Check } from '../components/icons'
import { cx } from '../lib/cx'
import { plansText } from '../i18n/plans'

type Step = 'done' | 'now' | 'next'

/** A step's mark and the colour of its name: done (a blue tick), now (a blue ring round a dot), next (a grey ring). */
const STEP: Record<Step, { mark: string; name: string }> = {
  done: { mark: 'bg-accent text-on-accent', name: 'text-fg-2' },
  now: { mark: 'border-2 border-accent bg-surface', name: 'text-fg' },
  next: { mark: 'border-2 border-line-strong bg-surface', name: 'text-fg-3' },
}

/**
 * Where an order is, as three steps: sent, its payment, the plan on. Waiting for its payment: sent done, the
 * payment now, the plan next; paid: all three done. Shown by the waiting order in Plans and by every purchase's
 * summary (not one refunded), so both say it the same way.
 *
 * Three 20px round marks, the first at the frame's start edge, the second in its middle, the third at its end edge,
 * each over its name (lined up with it); joined by 2px lines 4px clear of the marks, blue as far as the order has
 * come. The lines are drawn in the list's frame (50% is its middle): the first from 24px in to 14px before the
 * middle, the second from 14px past it to 24px before the end.
 */
export function OrderSteps({ paid = false, qa, className }: { paid?: boolean; qa: string; className?: string }) {
  const { lang } = useSettings()
  const s = plansText[lang].receipt.steps
  const states: [Step, Step, Step] = paid ? ['done', 'done', 'done'] : ['done', 'now', 'next']
  // Each step, where it sits, and where its line on to the next one starts (and that step's state, for its colour).
  const steps = [
    { name: s.order, state: states[0], align: 'items-start', line: 'start-6', next: states[1] },
    { name: s.payment, state: states[1], align: 'items-center', line: 'start-[calc(50%_+_14px)]', next: states[2] },
    { name: s.active, state: states[2], align: 'items-end', line: null, next: null },
  ]
  return (
    <ol data-qa={qa} data-status={paid ? 'paid' : 'pending'} aria-label={s.label} className={cx('relative grid grid-cols-3', className)}>
      {steps.map((step) => {
        const state = step.state
        return (
          <li key={step.name} data-state={state} aria-current={state === 'now' ? 'step' : undefined} className={cx('flex flex-col', step.align)}>
            {/* The line on to the next step: blue once the order has reached it. */}
            {step.line && (
              <span
                aria-hidden="true"
                data-qa="step-line"
                className={cx('absolute top-[9px] h-0.5 w-[calc(50%_-_38px)] rounded-full', step.line, step.next === 'next' ? 'bg-line-strong' : 'bg-accent')}
              />
            )}
            <span aria-hidden="true" data-qa="step-mark" data-round data-tone={state} className={cx('flex size-5 items-center justify-center rounded-full', STEP[state].mark)}>
              {state === 'done' && <Check size={12} />}
              {state === 'now' && <span data-round className="size-2 rounded-full bg-accent" />}
            </span>
            <span className={cx('mt-2 text-caption', STEP[state].name)}>
              {step.name}
              {state === 'done' && <span className="sr-only"> ({s.done})</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
