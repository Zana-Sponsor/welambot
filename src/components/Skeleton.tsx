import { cx } from '../lib/cx'

/*
 * Skeletons: the shape of what is coming, drawn where it will be while it loads, so a screen opens at once with
 * its layout in place instead of an empty space with a loading sign, and what arrives takes the same room. Soft
 * grey blocks on the usual cards, breathing gently (opacity only, index.css .wb-bone; still with reduced motion). Screen readers hear one "Loading…" for the whole group (role="status"); the blocks are hidden
 * from them. Each mirrors its real layout: post cards and the landing page's package cards here; the statistics'
 * figures and chart (screens/Stats.tsx) and a list of rows (RowsSkeleton.tsx) where they are used, so a first
 * download carries only the ones it shows.
 */

/** One block of a skeleton: a line of words, a picture, a control (in the hairlines' grey, clear on a card). */
export function Bone({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx('wb-bone block rounded-mark bg-line', className)} />
}

/** The usual card, as the skeletons draw it. */
export const SKELETON_CARD = 'rounded-card border border-line bg-surface shadow-card'

/** Post cards on their way (as PostCard draws one): the page's picture and name, the switch, a picture, the actions. */
export function PostsSkeleton({ label, count = 3, className }: { label: string; count?: number; className?: string }) {
  return (
    <div role="status" aria-label={label} data-qa="posts-loading" className={cx('grid items-start gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3', className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden="true" className={cx('flex flex-col overflow-hidden', SKELETON_CARD)}>
          <div className="flex items-center gap-3 p-3">
            <Bone className="size-10 shrink-0 rounded-pill" />
            <span className="flex min-w-0 flex-1 flex-col gap-2">
              <Bone className="h-3.5 w-2/5" />
              <Bone className="h-3 w-1/4" />
            </span>
            <Bone className="h-6 w-10 shrink-0 rounded-pill" />
          </div>
          <Bone className="aspect-video w-full rounded-none" />
          <div className="flex h-control items-center gap-6 px-4">
            <Bone className="h-3 w-16" />
            <Bone className="h-3 w-16" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** The landing page's package cards on their way: each card's mark, name, price and button, centred. */
export function PackageCardsSkeleton({ label, count = 4, className }: { label: string; count?: number; className?: string }) {
  return (
    <div role="status" aria-label={label} data-qa="packages-loading" className={cx('grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:gap-x-5 lg:grid-cols-4', className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden="true" className={cx('flex flex-col items-center px-5 pb-5 pt-5 lg:px-6 lg:pb-6 lg:pt-6', SKELETON_CARD)}>
          <Bone className="size-12 rounded-control" />
          <Bone className="mt-4 h-4 w-1/3" />
          <Bone className="mt-4 h-8 w-1/2" />
          <Bone className="mt-3 h-3 w-2/5" />
          <span className="mt-6 flex w-full flex-col gap-3">
            <Bone className="h-3 w-4/5" />
            <Bone className="h-3 w-3/5" />
            <Bone className="h-3 w-2/3" />
          </span>
          <Bone className="mt-6 h-control w-full rounded-button" />
        </div>
      ))}
    </div>
  )
}
