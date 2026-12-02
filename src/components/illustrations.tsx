import type { ReactElement, ReactNode } from 'react'

/*
 * Welambot's own illustrations for empty, waiting, locked and failed places (components/ui.tsx, EmptyState).
 * One drawing language for all of them, on a 96 × 96 grid:
 *  - a soft halo in the tint, with two small sparks;
 *  - the place's object as white paper on a crisp 2 px ledge (no blur), outlined in the strong line colour,
 *    its details in the line colour and one touch of the water blue;
 *  - a round badge in the action blue that says what the place is waiting for (a clock: nothing yet; a plus:
 *    make the first; a lock: a plan opens it; a loupe: no match; a turning arrow: try again; ...).
 * Colours come from the theme (so they follow light and dark), strokes are 2 px with round ends, and the
 * drawing turns to face the way the text reads (index.css, .wb-art) while the badge's sign stays as it is.
 * A separate download (EmptyState loads it), so the first download stays small.
 */

export type ArtName =
  | 'posts'
  | 'postsFailed'
  | 'postsFilter'
  | 'reels'
  | 'reelsFilter'
  | 'search'
  | 'templates'
  | 'templateMissing'
  | 'templateLocked'
  | 'orders'
  | 'ordersFilter'
  | 'ordersFailed'
  | 'ordersInstagram'
  | 'ordersLocked'
  | 'voiceLocked'
  | 'productsLocked'
  | 'stats'
  | 'statsFailed'
  | 'history'
  | 'receiptMissing'
  | 'notifications'
  | 'activity'
  | 'pages'
  | 'notFound'
  | 'error'
  | 'people'
  | 'logs'
  | 'notices'

// ---------------------------------------------------------------- shared parts

const PAPER = 'fill-surface stroke-line-strong'
const LINE = 'fill-line'

/** The halo and its two sparks. */
function Halo() {
  return (
    <>
      <circle cx="48" cy="50" r="40" className="fill-tint" />
      <g className="fill-icon" opacity="0.55">
        <path d="M16 22.5 17.3 26l3.5 1.3-3.5 1.3L16 32.1l-1.3-3.5-3.5-1.3 3.5-1.3z" />
        <circle cx="81" cy="18" r="2" />
      </g>
    </>
  )
}

/** A sheet of paper on its ledge: the ledge is the same shape, 2 px lower and to the end side. */
function Sheet({ x, y, w, h, r = 8 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return (
    <>
      <rect x={x + 2} y={y + 2.5} width={w} height={h} rx={r} className={LINE} />
      <rect x={x} y={y} width={w} height={h} rx={r} className={PAPER} strokeWidth="2" />
    </>
  )
}

const Bar = ({ x, y, w, tone = LINE }: { x: number; y: number; w: number; tone?: string }) => <rect x={x} y={y} width={w} height="4" rx="2" className={tone} />

type Glyph = 'clock' | 'plus' | 'lock' | 'search' | 'retry' | 'question' | 'check' | 'message' | 'filter' | 'swap' | 'alert'

/** The badge's signs, drawn round (0, 0) inside ±5.5. */
const GLYPHS: Record<Glyph, ReactNode> = {
  clock: (
    <>
      <circle r="5.5" />
      <path d="M0-2.8V0l2.2 1.6" />
    </>
  ),
  plus: <path d="M-5 0h10M0-5v10" />,
  lock: (
    <>
      <rect x="-4.5" y="-1" width="9" height="6.5" rx="1.8" />
      <path d="M-2.6-1v-2a2.6 2.6 0 0 1 5.2 0v2" />
    </>
  ),
  search: (
    <>
      <circle cx="-1" cy="-1" r="3.8" />
      <path d="m1.9 1.9 3 3" />
    </>
  ),
  retry: (
    <>
      <path d="M4.6 0.6A4.7 4.7 0 1 1 3.3-3.4" />
      <path d="M4.3-5.6v3.1H1.2" />
    </>
  ),
  question: (
    <>
      <path d="M-2.4-2.2a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1.1.9-1.1 1.7" />
      <circle cy="4.2" r="0.4" />
    </>
  ),
  check: <path d="m-4.2 0.2 2.8 2.8 5.6-5.6" />,
  message: <path d="M-5-3.2a1.8 1.8 0 0 1 1.8-1.8h6.4A1.8 1.8 0 0 1 5-3.2v4.4A1.8 1.8 0 0 1 3.2 3H-0.8L-3.8 5.4V3h0.6A1.8 1.8 0 0 1-5 1.2z" />,
  filter: <path d="M-5-4.5h10L1.3 0v4.6L-1.3 5.8V0z" />,
  swap: (
    <>
      <path d="M-4.8-2h9.6M2.2-4.6 4.8-2 2.2 0.6" />
      <path d="M4.8 2.6h-9.6M-2.2 0-4.8 2.6-2.2 5.2" />
    </>
  ),
  alert: (
    <>
      <path d="M0-4.8v5" />
      <circle cy="4" r="0.4" />
    </>
  ),
}

/** The badge in the action blue, cut out of what is under it by a ring of the surface colour. */
function Badge({ glyph, x = 70, y = 70 }: { glyph: Glyph; x?: number; y?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="wb-art-keep">
        <circle r="12.5" className="fill-accent stroke-surface" strokeWidth="3" />
        <g className="stroke-on-accent" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {GLYPHS[glyph]}
        </g>
      </g>
    </g>
  )
}

// ---------------------------------------------------------------- objects

/** A post: a picture with hills and a sun, two lines of text. */
function Post() {
  return (
    <>
      <Sheet x={24} y={18} w={48} h={60} />
      <rect x="31" y="25" width="34" height="24" rx="4" className="fill-tint" />
      <path d="M31 45.5 40 38l6.5 5.3 5-4 13.5 9.2V45a4 4 0 0 1-4 4H35a4 4 0 0 1-4-3.5z" className="fill-icon" opacity="0.38" />
      <circle cx="57.5" cy="32" r="3" className="fill-icon" opacity="0.7" />
      <Bar x={31} y={56} w={30} />
      <Bar x={31} y={64} w={20} />
    </>
  )
}

/** A reel: a tall screen with the play button. */
function Reel() {
  return (
    <>
      <Sheet x={31} y={14} w={34} h={64} r={9} />
      <rect x="43.5" y="19.5" width="9" height="3" rx="1.5" className={LINE} />
      {/* A play sign points right in every language. */}
      <g className="wb-art-keep">
        <circle cx="48" cy="42" r="9.5" className="fill-accent" />
        <path d="M45.2 37.6 53 42l-7.8 4.4z" className="fill-on-accent" />
      </g>
      <Bar x={38} y={59} w={20} />
      <Bar x={38} y={67} w={13} />
    </>
  )
}

/** A page of lines (what a search went through). */
function Lines() {
  return (
    <>
      <Sheet x={24} y={18} w={48} h={60} />
      <Bar x={31} y={27} w={34} tone="fill-tint" />
      <Bar x={31} y={36} w={28} />
      <Bar x={31} y={45} w={32} />
      <Bar x={31} y={54} w={22} />
      <Bar x={31} y={63} w={26} />
    </>
  )
}

/** A template: a header and blocks, with another one behind it. */
function Template() {
  return (
    <>
      <rect x="31" y="14" width="40" height="50" rx="8" className="fill-subtle stroke-line-strong" strokeWidth="2" />
      <Sheet x={23} y={22} w={48} h={56} />
      <rect x="30" y="29" width="34" height="9" rx="3" className="fill-tint" />
      <rect x="30" y="43" width="14" height="15" rx="3" className="fill-tint" />
      <Bar x={48} y={44} w={16} />
      <Bar x={48} y={52} w={11} />
      <Bar x={30} y={64} w={34} />
    </>
  )
}

/** A shopping bag with its handle in the water blue. */
function Bag() {
  return (
    <>
      <path d="M31 37.5h38l-2.4 35.6a5.5 5.5 0 0 1-5.5 5.1H40.9a5.5 5.5 0 0 1-5.5-5.1z" className={LINE} transform="translate(2 2.5)" />
      <path d="M29 35.5h38l-2.4 35.6a5.5 5.5 0 0 1-5.5 5.1H38.9a5.5 5.5 0 0 1-5.5-5.1z" className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <path d="M38 41v-8a10 10 0 0 1 20 0v8" fill="none" className="stroke-icon" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="38" cy="42" r="2" className="fill-line-strong" />
      <circle cx="58" cy="42" r="2" className="fill-line-strong" />
      <Bar x={39} y={56} w={18} />
    </>
  )
}

/** A microphone on its stand. */
function Microphone() {
  return (
    <>
      <rect x="40" y="18.5" width="20" height="36" rx="10" className={LINE} />
      <rect x="38" y="16" width="20" height="36" rx="10" className={PAPER} strokeWidth="2" />
      <Bar x={43} y={25} w={10} tone="fill-tint" />
      <Bar x={43} y={32} w={10} />
      <Bar x={43} y={39} w={10} />
      <path d="M29.5 41a18.5 18.5 0 0 0 37 0M48 60v10M40 71h16" fill="none" className="stroke-line-strong" strokeWidth="2" strokeLinecap="round" />
    </>
  )
}

/** A product's box: a cube with its tape. */
function Box() {
  return (
    <>
      <path d="M48 29 69 39.5v24L48 74 27 63.5v-24z" className={LINE} transform="translate(2 2.5)" />
      <path d="M27 39.5 48 50v24L27 63.5z" className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <path d="M48 50 69 39.5v24L48 74z" className="fill-subtle stroke-line-strong" strokeWidth="2" strokeLinejoin="round" />
      <path d="M27 39.5 48 29l21 10.5L48 50z" className="fill-tint stroke-line-strong" strokeWidth="2" strokeLinejoin="round" />
      <path d="m37.5 34.3 21 10.5" className="stroke-icon" strokeWidth="2.5" strokeLinecap="round" />
    </>
  )
}

/** A chart: three low bars on their line. */
function Chart() {
  return (
    <>
      <Sheet x={22} y={20} w={52} h={56} />
      <Bar x={30} y={28} w={22} tone="fill-tint" />
      <rect x="31" y="52" width="8" height="14" rx="2" className={LINE} />
      <rect x="44" y="45" width="8" height="21" rx="2" className="fill-icon" opacity="0.45" />
      <rect x="57" y="56" width="8" height="10" rx="2" className={LINE} />
      <path d="M29 67h38" className="stroke-line-strong" strokeWidth="2" strokeLinecap="round" />
    </>
  )
}

/** A receipt with its torn edge. */
function Receipt() {
  const edge = 'v58l-4.5-3-4.5 3-4.5-3-4.5 3-4.5-3-4.5 3-4.5-3-4.5 3z'
  return (
    <>
      <path d={`M32 18.5h36${edge}`} className={LINE} />
      <path d={`M30 16h36${edge}`} className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <Bar x={37} y={26} w={22} />
      <Bar x={37} y={35} w={16} />
      <path d="M37 46h22" className="stroke-line" strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
      <Bar x={37} y={54} w={12} tone="fill-icon" />
      <Bar x={52} y={54} w={7} />
    </>
  )
}

/** A bell. */
function Bell() {
  const body = 'M48 20a13.5 13.5 0 0 1 13.5 13.5v9.5c0 4.5 2.4 8.5 5.5 11H29c3.1-2.5 5.5-6.5 5.5-11v-9.5A13.5 13.5 0 0 1 48 20z'
  return (
    <>
      <path d={body} className={LINE} transform="translate(2 2.5)" />
      <path d={body} className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <path d="M43 59a5 5 0 0 0 10 0" fill="none" className="stroke-line-strong" strokeWidth="2" strokeLinecap="round" />
      <circle cx="48" cy="17" r="2.5" className="fill-line-strong" />
      <Bar x={41} y={34} w={14} tone="fill-tint" />
    </>
  )
}

/** A timeline: three moments, the latest in the water blue. */
function Timeline() {
  return (
    <>
      <Sheet x={24} y={18} w={48} h={60} />
      <path d="M33 33v28" className="stroke-line" strokeWidth="2" />
      <circle cx="33" cy="31" r="3.5" className="fill-icon" />
      <circle cx="33" cy="47" r="3.5" className="fill-line-strong" />
      <circle cx="33" cy="63" r="3.5" className="fill-line-strong" />
      <Bar x={41} y={29} w={22} />
      <Bar x={41} y={45} w={16} />
      <Bar x={41} y={61} w={20} />
    </>
  )
}

/** A shop: an awning in the water blue, a door, two windows. */
function Shop() {
  return (
    <>
      <Sheet x={26} y={36} w={44} h={40} r={6} />
      <path d="M26.5 24h43l4 12.5a5.4 5.4 0 0 1-10.4 0 5.4 5.4 0 0 1-10.6 0 5.4 5.4 0 0 1-10.6 0 5.4 5.4 0 0 1-10.6 0 5.4 5.4 0 0 1-10.3 0z" className="fill-icon stroke-line-strong" strokeWidth="2" strokeLinejoin="round" opacity="0.9" />
      <rect x="42" y="54" width="12" height="21" rx="2" className="fill-tint" />
      <rect x="31" y="48" width="8" height="8" rx="2" className={LINE} />
      <rect x="57" y="48" width="8" height="8" rx="2" className={LINE} />
    </>
  )
}

/** A compass, its needle half in the action blue. */
function Compass() {
  return (
    <>
      <circle cx="50" cy="51" r="25" className={LINE} />
      <circle cx="48" cy="48.5" r="25" className={PAPER} strokeWidth="2" />
      <path d="M48 28v3.5M48 65.5V69M27.5 48.5H31M65 48.5h3.5" className="stroke-line-strong" strokeWidth="2" strokeLinecap="round" />
      <path d="M48 32.5 54 48.5H42z" className="fill-accent" />
      <path d="M42 48.5h12l-6 16z" className="fill-line-strong" />
      <circle cx="48" cy="48.5" r="2.5" className={PAPER} strokeWidth="1.5" />
    </>
  )
}

/** A window that could not show its page. */
function Window() {
  return (
    <>
      <Sheet x={20} y={22} w={56} h={50} />
      <path d="M20 33h56" className="stroke-line-strong" strokeWidth="2" />
      <circle cx="27.5" cy="27.5" r="1.8" className="fill-line-strong" />
      <circle cx="33.5" cy="27.5" r="1.8" className="fill-line-strong" />
      <circle cx="39.5" cy="27.5" r="1.8" className="fill-line-strong" />
      <Bar x={28} y={42} w={28} tone="fill-tint" />
      <Bar x={28} y={51} w={20} />
      <Bar x={28} y={60} w={24} />
    </>
  )
}

/** People: two of them, one behind the other. */
function People() {
  return (
    <>
      <circle cx="58" cy="33" r="7.5" className="fill-subtle stroke-line-strong" strokeWidth="2" />
      <path d="M46 66.5a12 12 0 0 1 24 0z" className="fill-subtle stroke-line-strong" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="40" cy="36.5" r="9" className={PAPER} strokeWidth="2" />
      <path d="M25 71a15 15 0 0 1 30 0z" className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="40" cy="36.5" r="3" className="fill-tint" />
    </>
  )
}

/** A megaphone (the notices sent from the console). */
function Megaphone() {
  return (
    <>
      <path d="M30 43.5 58 30v38L30 54.5z" className={LINE} transform="translate(2 2.5)" />
      <path d="M33 54.5 36 69a3 3 0 0 0 3 2.5h3a2 2 0 0 0 2-2.4L41.4 57" fill="none" className="stroke-line-strong" strokeWidth="2" strokeLinejoin="round" />
      <path d="M30 43.5 58 30v38L30 54.5z" className={PAPER} strokeWidth="2" strokeLinejoin="round" />
      <rect x="22" y="41.5" width="9" height="15" rx="3.5" className="fill-tint stroke-line-strong" strokeWidth="2" />
      <path d="M64 42.5h5M63 34l4-2.5M63 51l4 2.5" className="stroke-icon" strokeWidth="2" strokeLinecap="round" />
    </>
  )
}

// ---------------------------------------------------------------- the set

const ART: Record<ArtName, () => ReactElement> = {
  posts: () => <Art object={<Post />} glyph="clock" />,
  postsFailed: () => <Art object={<Post />} glyph="retry" />,
  postsFilter: () => <Art object={<Post />} glyph="filter" />,
  reels: () => <Art object={<Reel />} glyph="clock" x={66} />,
  reelsFilter: () => <Art object={<Reel />} glyph="filter" x={66} />,
  search: () => <Art object={<Lines />} glyph="search" />,
  templates: () => <Art object={<Template />} glyph="plus" />,
  templateMissing: () => <Art object={<Template />} glyph="question" />,
  templateLocked: () => <Art object={<Template />} glyph="lock" />,
  orders: () => <Art object={<Bag />} glyph="message" />,
  ordersFilter: () => <Art object={<Bag />} glyph="filter" />,
  ordersFailed: () => <Art object={<Bag />} glyph="retry" />,
  ordersInstagram: () => <Art object={<Bag />} glyph="swap" />,
  ordersLocked: () => <Art object={<Bag />} glyph="lock" />,
  voiceLocked: () => <Art object={<Microphone />} glyph="lock" x={67} y={66} />,
  productsLocked: () => <Art object={<Box />} glyph="lock" x={68} y={68} />,
  stats: () => <Art object={<Chart />} glyph="message" />,
  statsFailed: () => <Art object={<Chart />} glyph="retry" />,
  history: () => <Art object={<Receipt />} glyph="clock" x={67} y={68} />,
  receiptMissing: () => <Art object={<Receipt />} glyph="question" x={67} y={68} />,
  notifications: () => <Art object={<Bell />} glyph="check" x={67} y={63} />,
  activity: () => <Art object={<Timeline />} glyph="clock" />,
  pages: () => <Art object={<Shop />} glyph="plus" x={69} y={71} />,
  notFound: () => <Art object={<Compass />} glyph="question" x={68} y={68} />,
  error: () => <Art object={<Window />} glyph="alert" x={71} y={68} />,
  people: () => <Art object={<People />} glyph="search" x={68} y={68} />,
  logs: () => <Art object={<Lines />} glyph="clock" />,
  notices: () => <Art object={<Megaphone />} glyph="clock" x={67} y={67} />,
}

function Art({ object, glyph, x, y }: { object: ReactNode; glyph: Glyph; x?: number; y?: number }) {
  return (
    <>
      <Halo />
      {object}
      <Badge glyph={glyph} x={x} y={y} />
    </>
  )
}

/** One illustration, `size` px square. Decorative: the heading beside it says what it means. */
export function Illustration({ name, size }: { name: ArtName; size: number }) {
  const Drawing = ART[name]
  return (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true" focusable="false" data-art={name} className="wb-art block shrink-0">
      <Drawing />
    </svg>
  )
}
