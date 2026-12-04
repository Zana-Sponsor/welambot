import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react'

/**
 * A small history-based router. Panels (menu, sheets, dialogs) are history entries too, so the
 * phone's back button closes an open panel before it leaves the screen, as in native apps.
 */

export type OverlayName = 'menu' | 'notifications' | 'pages' | 'reply' | 'confirm' | 'transfer' | 'order'

export interface Overlay {
  name: OverlayName
  /** Extra context, such as the post a reply panel is for. */
  param?: string
  /** New for every opening, so a panel's content starts fresh each time. */
  id: string
}

/** The status filters of Posts and Reels; each has its own address, e.g. /posts/filter/active. */
export type MediaFilter = 'all' | 'active' | 'inactive' | 'scheduled'
export const MEDIA_FILTERS: readonly MediaFilter[] = ['all', 'active', 'inactive', 'scheduled']

/** The Orders screen's lists: the orders sent (all), each status, and those the buyer has not finished. */
export const ORDER_FILTERS = ['all', 'received', 'approved', 'shipped', 'delivered', 'rejected', 'cancelled', 'incomplete'] as const
export type OrderFilter = (typeof ORDER_FILTERS)[number]

/** The address of an Orders list: /orders for all, /orders/<status> for the others. */
export const ordersPath = (filter: OrderFilter) => (filter === 'all' ? '/orders' : `/orders/${filter}`)

/** The address of a Posts/Reels filter: /posts for all, /posts/filter/<status> for the others. */
export function mediaPath(type: 'post' | 'reel', filter: MediaFilter): string {
  const base = type === 'post' ? '/posts' : '/reels'
  return filter === 'all' ? base : `${base}/filter/${filter}`
}

export type Route =
  | { name: 'landing' }
  | { name: 'legal'; doc: 'privacy' | 'terms' }
  | { name: 'login' }
  | { name: 'selectPage' }
  | { name: 'home'; tab: 'post' | 'reel' }
  | { name: 'posts'; filter: MediaFilter }
  | { name: 'reels'; filter: MediaFilter }
  | { name: 'templates' }
  | { name: 'templateNew' }
  | { name: 'templateEdit'; id: string }
  /** Buyers' orders from the page's order form in Messenger: /orders, /orders/<status>. */
  | { name: 'orders'; filter: OrderFilter }
  /**
   * Plans: the packages (/plans), the order summary for one (/plans/checkout/<package>), the page's purchase
   * history (/plans/history) and one purchase's summary (/plans/history/<order>).
   */
  | { name: 'plans'; tab: 'packages' | 'history'; checkout?: string; receipt?: string }
  /** What Welambot did for the page: the last 30 days, or the last 7 (/stats/week). */
  | { name: 'stats'; period: 30 | 7 }
  | { name: 'profile' }
  /** The admin console (super admins only): /admin and /admin/<section>. */
  | { name: 'admin'; section: AdminSection }
  | { name: 'notFound' }

/** The admin console's sections; the overview is /admin itself. */
export const ADMIN_SECTIONS = ['overview', 'accounts', 'pages', 'shop', 'orders', 'sales', 'packages', 'notices', 'app', 'backups', 'logs', 'me'] as const
export type AdminSection = (typeof ADMIN_SECTIONS)[number]

export const adminPath = (section: AdminSection) => (section === 'overview' ? '/admin' : `/admin/${section}`)

/** Screens that belong to a signed-in customer. */
export const APP_ROUTES: ReadonlySet<Route['name']> = new Set([
  'home',
  'posts',
  'reels',
  'templates',
  'templateNew',
  'templateEdit',
  'orders',
  'plans',
  'stats',
  'profile',
])

export function matchRoute(path: string): Route {
  const clean = path.replace(/\/+$/, '') || '/'
  switch (clean) {
    case '/':
      return { name: 'landing' }
    case '/privacy':
      return { name: 'legal', doc: 'privacy' }
    case '/terms':
      return { name: 'legal', doc: 'terms' }
    case '/login':
      return { name: 'login' }
    case '/select-page':
      return { name: 'selectPage' }
    case '/home':
    case '/home/posts':
    case '/dashboard':
      return { name: 'home', tab: 'post' }
    case '/home/reels':
      return { name: 'home', tab: 'reel' }
    case '/posts':
      return { name: 'posts', filter: 'all' }
    case '/reels':
      return { name: 'reels', filter: 'all' }
    case '/templates':
      return { name: 'templates' }
    case '/templates/new':
      return { name: 'templateNew' }
    case '/orders':
      return { name: 'orders', filter: 'all' }
    case '/plans':
      return { name: 'plans', tab: 'packages' }
    case '/plans/history':
      return { name: 'plans', tab: 'history' }
    case '/stats':
      return { name: 'stats', period: 30 }
    case '/stats/week':
      return { name: 'stats', period: 7 }
    case '/profile':
      return { name: 'profile' }
    case '/admin':
      return { name: 'admin', section: 'overview' }
  }
  const adminSection = /^\/admin\/([a-z]+)$/.exec(clean)?.[1]
  const section = ADMIN_SECTIONS.find((name) => name !== 'overview' && name === adminSection)
  if (section) return { name: 'admin', section }
  const orders = ORDER_FILTERS.find((name) => name !== 'all' && clean === `/orders/${name}`)
  if (orders) return { name: 'orders', filter: orders }
  const media = /^\/(posts|reels)\/filter\/([a-z]+)$/.exec(clean)
  const filter = MEDIA_FILTERS.find((f) => f === media?.[2])
  if (media && filter) return { name: media[1] === 'posts' ? 'posts' : 'reels', filter }
  const checkout = /^\/plans\/checkout\/([a-z0-9]{1,32})$/.exec(clean)
  if (checkout?.[1]) return { name: 'plans', tab: 'packages', checkout: checkout[1] }
  const receipt = /^\/plans\/history\/([A-Za-z0-9_-]{1,64})$/.exec(clean)
  if (receipt?.[1]) return { name: 'plans', tab: 'history', receipt: receipt[1] }
  const template = /^\/templates\/([A-Za-z0-9_-]{1,64})$/.exec(clean)
  if (template?.[1]) return { name: 'templateEdit', id: template[1] }
  return { name: 'notFound' }
}

interface HistoryState {
  key: string
  /** Position in this tab's app history; 0 means there is nothing in the app to go back to. */
  index: number
  overlay?: OverlayName
  param?: string
  oid?: string
}

interface Location {
  path: string
  state: HistoryState
}

const newKey = () => Math.random().toString(36).slice(2, 10)

function readState(): HistoryState {
  const raw = window.history.state as Partial<HistoryState> | null
  if (raw && typeof raw.key === 'string' && typeof raw.index === 'number') {
    return { key: raw.key, index: raw.index, overlay: raw.overlay, param: raw.param, oid: raw.oid }
  }
  return { key: 'outside', index: 0 }
}

// Normalise the first entry once, before React renders. A static host's '/index.html' is the
// landing page, and a panel left open before a reload starts closed.
const initialLocation: Location = (() => {
  const raw = window.location.pathname
  const path = raw.endsWith('/index.html') ? '/' : raw
  const previous = readState()
  const state: HistoryState = { key: previous.key === 'outside' ? newKey() : previous.key, index: previous.index }
  window.history.replaceState(state, '', path + window.location.search + window.location.hash)
  return { path, state }
})()

const scrollPositions = new Map<string, number>()

/**
 * Which way the last move went, marked on <html> for the screens' opening slide (styles/index.css,
 * components/ScreenFrame.tsx): forward to a new screen, or back to the one before.
 */
function markMove(way: 'forward' | 'back') {
  document.documentElement.dataset.nav = way
}

interface RouteValue {
  route: Route
  path: string
}

interface RouterActions {
  navigate: (to: string, options?: { replace?: boolean }) => void
  /** Goes back in the app, or to the fallback when the screen was opened directly. */
  back: (fallback: string) => void
  openOverlay: (name: OverlayName, param?: string) => void
  closeOverlay: () => void
}

// Three contexts, so opening a panel re-renders only what shows panels, not every screen and link.
const RouteContext = createContext<RouteValue | null>(null)
const OverlayContext = createContext<Overlay | null>(null)
const ActionsContext = createContext<RouterActions | null>(null)

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<Location>(initialLocation)
  const lastAction = useRef<'push' | 'pop'>('push')
  const closing = useRef(false)
  const current = useRef(location)
  useLayoutEffect(() => {
    current.current = location
  })

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    const onPop = () => {
      closing.current = false
      lastAction.current = 'pop'
      markMove('back')
      const raw = window.history.state as Partial<HistoryState> | null
      if (!raw || typeof raw.key !== 'string' || typeof raw.index !== 'number') {
        // An entry the app did not make (a #fragment link, a browser extension): stay on this screen.
        const keep: HistoryState = { key: current.current.state.key, index: current.current.state.index }
        window.history.replaceState(keep, '')
        setLocation({ path: window.location.pathname, state: keep })
        return
      }
      setLocation({ path: window.location.pathname, state: readState() })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // New screens start at the top; going back returns to where the person was.
  const previousKey = useRef(location.state.key)
  useLayoutEffect(() => {
    if (previousKey.current === location.state.key) return
    previousKey.current = location.state.key
    const top = lastAction.current === 'pop' ? (scrollPositions.get(location.state.key) ?? 0) : 0
    window.scrollTo({ top, left: 0, behavior: 'instant' })
  }, [location.state.key])

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const url = new URL(to, window.location.href)
    const current = readState()
    // A #section is kept in the address; the screen scrolls to it when it opens (see LegalScreen).
    const target = url.pathname + url.search + url.hash
    if (url.pathname + url.search === window.location.pathname + window.location.search && !current.overlay) {
      const anchor = url.hash ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' })
      else window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    scrollPositions.set(current.key, window.scrollY)
    // Leaving from an open panel replaces the panel entry, so back returns to the screen under it.
    const replace = options?.replace === true || current.overlay !== undefined
    const next: HistoryState = { key: newKey(), index: replace ? current.index : current.index + 1 }
    if (replace) window.history.replaceState(next, '', target)
    else window.history.pushState(next, '', target)
    closing.current = false
    lastAction.current = 'push'
    markMove('forward')
    setLocation({ path: url.pathname, state: next })
  }, [])

  const back = useCallback(
    (fallback: string) => {
      if (readState().index > 0) window.history.back()
      else {
        // Opened directly, so there is nothing to go back to: the fallback opens as a step back all the same.
        navigate(fallback, { replace: true })
        markMove('back')
      }
    },
    [navigate],
  )

  const openOverlay = useCallback((name: OverlayName, param?: string) => {
    const current = readState()
    if (current.overlay === name && current.param === param) return
    const base = current.overlay ? current.index - 1 : current.index
    const next: HistoryState = { key: current.key, index: base + 1, overlay: name, param, oid: newKey() }
    // One panel at a time: a panel opened from another panel takes its place in history.
    if (current.overlay) window.history.replaceState(next, '')
    else window.history.pushState(next, '')
    closing.current = false
    setLocation((loc) => ({ ...loc, state: next }))
  }, [])

  const closeOverlay = useCallback(() => {
    const current = readState()
    if (!current.overlay) {
      setLocation((loc) => (loc.state.overlay ? { ...loc, state: { key: loc.state.key, index: loc.state.index } } : loc))
      return
    }
    // history.back() is asynchronous; ignore repeated close requests until it lands.
    if (closing.current) return
    closing.current = true
    // Start closing in this frame instead of waiting for the history step, which can lag on slow phones.
    setLocation((loc) => ({ ...loc, state: { key: current.key, index: Math.max(0, current.index - 1) } }))
    window.history.back()
  }, [])

  const path = location.path
  const routeValue = useMemo<RouteValue>(() => ({ route: matchRoute(path), path }), [path])
  const actions = useMemo<RouterActions>(
    () => ({ navigate, back, openOverlay, closeOverlay }),
    [navigate, back, openOverlay, closeOverlay],
  )
  const overlayName = location.state.overlay
  const overlayParam = location.state.param
  const overlayId = location.state.oid ?? location.state.key
  const overlay = useMemo<Overlay | null>(
    () => (overlayName ? { name: overlayName, param: overlayParam, id: overlayId } : null),
    [overlayName, overlayParam, overlayId],
  )

  return (
    <ActionsContext.Provider value={actions}>
      <RouteContext.Provider value={routeValue}>
        <OverlayContext.Provider value={overlay}>{children}</OverlayContext.Provider>
      </RouteContext.Provider>
    </ActionsContext.Provider>
  )
}

export function useRouterActions(): RouterActions {
  const value = useContext(ActionsContext)
  if (!value) throw new Error('useRouterActions must be used inside RouterProvider')
  return value
}

export function useRoute(): RouteValue {
  const value = useContext(RouteContext)
  if (!value) throw new Error('useRoute must be used inside RouterProvider')
  return value
}

/** The open panel, if any. Only components that draw panels should read this. */
export function useOverlay(): Overlay | null {
  return useContext(OverlayContext)
}

/**
 * Whether one panel is open, and the details of its latest opening. The details stay after it
 * closes, so the panel keeps its content while it slides away.
 */
export function usePanel(name: OverlayName): { open: boolean; param: string; id: string } {
  const overlay = useOverlay()
  const open = overlay?.name === name
  const last = useRef<Overlay | null>(null)
  if (open && last.current !== overlay) last.current = overlay
  return { open, param: last.current?.param ?? '', id: last.current?.id ?? '' }
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string }

/** An ordinary link that navigates inside the app; modified clicks still open a new tab. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const { navigate } = useRouterActions()
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    navigate(to)
  }
  return <a {...rest} href={to} onClick={handleClick} />
}
