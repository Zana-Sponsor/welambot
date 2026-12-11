import { cx } from '../lib/cx'
import { Bone, SKELETON_CARD } from './Skeleton'

/**
 * Rows on their way, in one card (a list of packages; an admin's list): a mark, two lines, and a figure at the end.
 * `bare`: inside a card already (a panel's list), so no card of its own.
 */
export function RowsSkeleton({
  label,
  count = 4,
  mark = 'round',
  bare = false,
  qa,
  className,
}: {
  label: string
  count?: number
  mark?: 'round' | 'square' | 'none'
  bare?: boolean
  qa?: string
  className?: string
}) {
  return (
    <div role="status" aria-label={label} data-qa={qa} className={cx('divide-y divide-line overflow-hidden', !bare && SKELETON_CARD, className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex min-h-16 items-center gap-3 px-4 py-2.5">
          {mark !== 'none' && <Bone className={cx('shrink-0', mark === 'round' ? 'size-5 rounded-pill' : 'size-10 rounded-control')} />}
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className="h-3.5 w-1/3" />
            <Bone className="h-3 w-1/2" />
          </span>
          <Bone className="h-4 w-14 shrink-0" />
        </div>
      ))}
    </div>
  )
}

