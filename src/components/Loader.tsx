import { cx } from '../lib/cx'

/*
 * The one loading sign, used everywhere something has to wait: the Welambot bubble from the logo with
 * three dots typing, as if a reply is on its way. Drawn in SVG and moved by CSS (index.css, .wb-loader),
 * so it is sharp at every size, follows the theme, costs no download, and keeps still (only fading)
 * when motion is reduced. index.html draws the same mark while the app itself is still loading.
 */
const BUBBLE = 'M 380.3 872.7 A 307.2 307.2 0 0 0 166.6 873.9 Q 137.3 886.7 150.1 857.4 A 307.2 307.2 0 0 0 151.3 643.7 A 384 384 0 1 1 380.3 872.7 Z'

/** The animated mark. `inverse`: white bubble and blue dots, for blue buttons. Decorative: say what is loading next to it. */
export function LoaderMark({ size, inverse = false, className }: { size: number; inverse?: boolean; className?: string }) {
  return (
    <svg
      viewBox="128 128 768 768"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-qa="loader"
      className={cx('wb-loader shrink-0', inverse && 'wb-loader-inverse', className)}
    >
      <path className="wb-loader-bubble" d={BUBBLE} />
      <circle className="wb-loader-dot" cx="352" cy="512" r="58" />
      <circle className="wb-loader-dot" cx="512" cy="512" r="58" />
      <circle className="wb-loader-dot" cx="672" cy="512" r="58" />
    </svg>
  )
}

/**
 * A screen or a part of one that is loading. It appears only after a moment, so a quick load never
 * flashes it, and it tells screen readers what is happening.
 */
export function ScreenLoader({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" data-qa="screen-loader" className={cx('wb-delayed flex flex-col items-center justify-center gap-3 py-16', className)}>
      <LoaderMark size={56} />
      <span className="text-label text-fg-3">{label}</span>
    </div>
  )
}
