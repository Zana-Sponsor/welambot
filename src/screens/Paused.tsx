import type { CSSProperties } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, Send } from '../components/icons'
import { buttonClass } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { PublicHeader } from '../shell/PublicHeader'

/*
 * What customers see while an admin has paused a screen (it is being worked on) or closed the whole app: a
 * calm page with a slowly turning pair of gears (the only animation of its kind in the app; still for people
 * who ask for less motion), a short formal title and line, the return time when the admin set one, and where to
 * go meanwhile. This file is its own download: it is fetched only when something is paused or closed.
 */

/**
 * One gear's outline around (cx, cy): N trapezoid teeth of module m, tip and root as arcs, and an axle hole.
 * A tooth sits at 0°, so the outline is symmetric and turns about its own centre (transform-box: fill-box).
 */
function gearPath(teeth: number, m: number, cx: number, cy: number, hole: number): string {
  const pitch = (m * teeth) / 2
  const tip = (pitch + 0.85 * m).toFixed(2)
  const root = (pitch - m).toFixed(2)
  const step = (2 * Math.PI) / teeth
  const at = (radius: string, angle: number) => `${(cx + Number(radius) * Math.cos(angle)).toFixed(2)} ${(cy + Number(radius) * Math.sin(angle)).toFixed(2)}`
  let d = ''
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    d += `${i === 0 ? 'M' : `A${root} ${root} 0 0 1 `}${at(root, a - 0.3 * step)}L${at(tip, a - 0.19 * step)}A${tip} ${tip} 0 0 1 ${at(tip, a + 0.19 * step)}L${at(root, a + 0.3 * step)}`
  }
  return `${d}A${root} ${root} 0 0 1 ${at(root, -0.3 * step)}ZM${cx + hole} ${cy}a${hole} ${hole} 0 1 0 ${-2 * hole} 0a${hole} ${hole} 0 1 0 ${2 * hole} 0Z`
}

// Two gears that mesh (module 2.7; 12 and 8 teeth, centres 27 apart at -38°), centred in an 80px circle. The
// small one turns 1.5 times as fast the other way; the start angles put a tooth of one in a gap of the other.
const BIG = gearPath(12, 2.7, 32.06, 45.61, 5.5)
const SMALL = gearPath(8, 2.7, 53.34, 28.99, 3.6)

function MaintenanceMark() {
  return (
    <span aria-hidden="true" data-round="" className="flex size-28 items-center justify-center rounded-pill border border-line bg-surface shadow-card">
      <span data-round="" className="flex size-20 items-center justify-center rounded-pill bg-tint text-icon">
        <svg viewBox="0 0 80 80" width="80" height="80" fill="currentColor" data-qa="paused-gears">
          <path data-gear="" d={BIG} fillRule="evenodd" style={{ '--gear-from': '-38deg', '--gear-to': '322deg', '--gear-time': '9s' } as CSSProperties} />
          <path data-gear="" d={SMALL} fillRule="evenodd" opacity={0.6} style={{ '--gear-from': '29.5deg', '--gear-to': '-330.5deg', '--gear-time': '6s' } as CSSProperties} />
        </svg>
      </span>
    </span>
  )
}

/** The notice itself: the mark, the title, the words, the return time, and the way out (home, support). */
export function PausedNotice({ title, body, home = true, until = null }: { title: string; body: string; home?: boolean; until?: string | null }) {
  const { t } = useSettings()
  // A return time shows while it is ahead; once it has passed the notice simply stays without one.
  const back = until && Date.parse(until) > Date.now() ? new Date(until) : null
  return (
    <div data-qa="paused-screen" className="mx-auto flex max-w-[480px] flex-col items-center px-2 py-12 text-center sm:py-16">
      <MaintenanceMark />
      <h1 id="screen-title" tabIndex={-1} className="mt-6 text-balance text-display-sm text-fg outline-none">
        {title}
      </h1>
      <p role="status" className="mt-2 text-balance text-body text-fg-2">
        <bdi>{body}</bdi>
      </p>
      {back && until && (
        <p data-qa="paused-until" className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-pill border border-line bg-surface px-4 text-label shadow-button">
          <Clock size={16} className="shrink-0 text-icon" />
          <span className="text-fg-2">{t.paused.until}</span>
          <time dateTime={until} className="text-fg tabular-nums">
            {t.formatDayTime(back)}
          </time>
        </p>
      )}
      <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
        {home && (
          <Link to="/home" data-qa="paused-home" className={buttonClass('primary', 'sm:min-w-40')}>
            {t.paused.home}
          </Link>
        )}
        <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="paused-support" className={buttonClass('secondary', 'sm:min-w-40')}>
          <Send size={18} className="text-icon" />
          {t.paused.support}
        </a>
      </div>
    </div>
  )
}

/** The whole app while it is closed: the page frame (logo, language) and the notice, with the admin's message. */
export function ClosedScreen({ message }: { message: string }) {
  const { t } = useSettings()
  return (
    <div data-qa="app-closed-screen" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 outline-none">
        <PausedNotice title={t.appClosed.title} body={message || t.appClosed.body} home={false} />
      </main>
    </div>
  )
}
