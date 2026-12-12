import { lazy, memo, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactElement, type RefObject } from 'react'
import { APP_ROUTES, useOverlay, usePanel, useRoute, useRouterActions, type Route } from '../app/router'
import { useSettings } from '../app/settings'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Bell, Menu } from '../components/icons'
import { Drawer, Modal, Popover } from '../components/Overlay'
import { IconButton, toast, Toaster } from '../components/ui'
import { pausedScreen, refreshCatalog, usePackages } from '../data/catalog'
import { onPushOpen, syncPush } from '../data/push'
import { clearSyncError, selectedPage, selectPage, useApp } from '../data/store'
import type { Messages } from '../i18n'
import { liveText } from '../i18n/live'
import { useIsDesktop, useScrolled } from '../lib/hooks'
import { cx } from '../lib/cx'
import { qaParam } from '../lib/qa'
import { HomeScreen } from '../screens/Home'
import { LandingScreen } from '../screens/Landing'
import { MediaScreen } from '../screens/MediaScreen'
import { LoginScreen, NotFoundScreen, SelectPageScreen } from '../screens/Public'
import { ScreenLoader } from '../components/Loader'
import { ScreenFrame } from '../components/ScreenFrame'
import { ScrollTop } from './ScrollTop'
import { bootActive, bootDone, holdBoot } from '../lib/boot'
import { PublicHeader } from './PublicHeader'
import { pausableOf } from './nav'
import { ReplyPanel } from '../screens/ReplyPanel'
import { ReelPlayer } from '../screens/ReelPlayer'
import { TemplatesScreen } from '../screens/Templates'
import { editorReady, loadEditor } from '../screens/templateParts'
import { ConfirmPanel } from './ConfirmPanel'
import { NOTIFICATIONS_TITLE_ID, NotificationsList, PAGES_TITLE_ID, PagesList } from './Panels'
import { SidebarContent } from './Sidebar'

// The legal texts and the price panel are separate downloads, loaded when opened.
const LegalScreen = lazy(() => import('../screens/Legal').then((module) => ({ default: module.LegalScreen })))
const AdminScreen = lazy(() => import('../screens/Admin').then((module) => ({ default: module.AdminScreen })))
/**
 * A screen that is a download of its own, kept out of the first one: fetched ahead (see useScreensAhead), and
 * once its code has arrived it renders straight away, with no loading step.
 */
function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null
  let download: Promise<{ default: ComponentType<P> }> | null = null
  const fetch = () =>
    (download ??= load().then((component) => {
      loaded = component
      return { default: component }
    }))
  const Lazy = lazy(fetch)
  function Screen(props: P): ReactElement {
    const Ready = loaded
    return Ready ? <Ready {...props} /> : <Lazy {...props} />
  }
  return { Screen, fetch, ready: () => loaded !== null }
}

// Plans (with its checkout), Statistics (with its chart) and Profile (with moving a plan).
const plans = lazyScreen(() => import('../screens/Plans').then((module) => module.PlansScreen))
const stats = lazyScreen(() => import('../screens/Stats').then((module) => module.StatsScreen))
const profile = lazyScreen(() => import('../screens/Profile').then((module) => module.ProfileScreen))
/** The template editor (its screen is in the first download; the form, with its message builder, is not). */
const editor = { fetch: loadEditor, ready: editorReady }
// The maintenance notice, fetched only when an admin has paused a screen or closed the app.
const pausedNotice = lazyScreen(() => import('../screens/Paused').then((module) => module.PausedNotice))
const closedScreen = lazyScreen(() => import('../screens/Paused').then((module) => module.ClosedScreen))
const LAZY: readonly { prefix: string; name: Route['name']; screen: { fetch: () => Promise<unknown>; ready: () => boolean } }[] = [
  { prefix: '/plans', name: 'plans', screen: plans },
  { prefix: '/stats', name: 'stats', screen: stats },
  { prefix: '/profile', name: 'profile', screen: profile },
  { prefix: '/templates', name: 'templateNew', screen: editor },
  { prefix: '/templates', name: 'templateEdit', screen: editor },
]

/** Whether a screen's code is here, so it can show at once. */
const screenReady = (route: Route) => LAZY.find((entry) => entry.name === route.name)?.screen.ready() ?? true

/**
 * Fetches the screens that are downloads of their own before they are needed: as soon as a link to one is
 * pointed at, touched or focused, or a few seconds after the app has opened, once the browser is idle (well
 * after the first load, so that stays small). Live, a link to Statistics fetches the page's figures too (once a
 * minute at most), so the screen opens with them.
 */
function useScreensAhead(pageId: string | null) {
  const page = useRef(pageId)
  useLayoutEffect(() => {
    page.current = pageId
  })
  useEffect(() => {
    const intent = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      const href = link?.getAttribute('href') ?? ''
      for (const entry of LAZY) if (href.startsWith(entry.prefix)) void entry.screen.fetch()
      // A block the demo's bundler drops whole.
      if (__LIVE__ && href.startsWith('/stats') && page.current) {
        const pageId = page.current
        void import('../data/stats').then((stats) => stats.prefetchStats(pageId, href.startsWith('/stats/week') ? 7 : 30))
      }
    }
    // Safari has no requestIdleCallback: there it simply goes after the wait.
    const idle = typeof window.requestIdleCallback === 'function' ? (work: () => void) => window.requestIdleCallback(work, { timeout: 2000 }) : (work: () => void) => work()
    const timer = window.setTimeout(
      () => idle(() => LAZY.forEach((entry) => void entry.screen.fetch())),
      8000,
    )
    const options = { passive: true, capture: true }
    for (const type of ['pointerover', 'touchstart', 'focusin']) document.addEventListener(type, intent, options)
    return () => {
      window.clearTimeout(timer)
      for (const type of ['pointerover', 'touchstart', 'focusin']) document.removeEventListener(type, intent, options)
    }
  }, [])
}

/**
 * While a screen's code is still downloading: the page frame and the loading sign. The app's first wait keeps
 * index.html's start-up sign over the window instead (so there is never a second sign), until it is over.
 */
function PublicScreenLoader() {
  const { t } = useSettings()
  const [first] = useState(bootActive)
  useLayoutEffect(() => (first ? holdBoot() : undefined), [first])
  if (first) return <div className="min-h-dvh bg-bg" />
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main className="flex flex-1 items-center justify-center px-4">
        <ScreenLoader label={t.common.loading} />
      </main>
    </div>
  )
}

/**
 * Inside the app, while a screen's code is still downloading: the loading sign where the screen goes (on the
 * very first load, index.html's start-up sign stays over the window until the screen is there).
 */
function AppScreenLoader() {
  const { t } = useSettings()
  const [first] = useState(bootActive)
  useLayoutEffect(() => (first ? holdBoot() : undefined), [first])
  if (first) return null
  return <ScreenLoader label={t.common.loading} />
}

function screenTitle(route: Route, t: Messages): string {
  switch (route.name) {
    case 'landing':
      return ''
    case 'legal':
      return route.doc === 'privacy' ? t.legal.privacy : t.legal.terms
    case 'login':
      return t.login.title
    case 'selectPage':
      return t.selectPage.title
    case 'home':
      return t.nav.home
    case 'posts':
      return t.nav.posts
    case 'reels':
      return t.nav.reels
    case 'templates':
      return t.templates.title
    case 'templateNew':
      return t.editor.newTitle
    case 'templateEdit':
      return t.editor.editTitle
    case 'plans':
      return t.nav.plans
    case 'stats':
      return t.nav.stats
    case 'profile':
      return t.nav.profile
    case 'admin':
      return t.admin.title
    case 'notFound':
      return t.notFound.title
  }
}

function SkipLink() {
  const { t } = useSettings()
  return (
    <a
      href="#main"
      onClick={(event) => {
        event.preventDefault()
        document.getElementById('main')?.focus()
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-[80] focus:bg-accent focus:px-4 focus:py-3 focus:text-label focus:text-on-accent"
    >
      {t.skipToContent}
    </a>
  )
}

// QA builds only: ?qa=crash makes the screen fail until "try again" is pressed, to test recovery.
// (It keeps failing until then because React retries a failed render once before giving up.)
let qaCrashArmed = qaParam('qa') === 'crash'
const qaDisarmCrash = () => {
  qaCrashArmed = false
}

function QaCrash(): null {
  if (qaCrashArmed) throw new Error('QA: screen crash on request')
  return null
}

/** The screen itself. Memoised, so opening a panel does not re-render the screen behind it. */
/**
 * Screens whose filters or tabs have their own address stay mounted when only that part changes (so switching tabs
 * fades their content instead of sliding a new page in); so does the templates list under the sheet a new template
 * or an edit opens in. Plans and its history are two tabs of one screen; an order summary or a purchase's summary is
 * a page of its own.
 */
function screenKey(route: Route, path: string): string {
  if (route.name === 'templates' || route.name === 'templateNew' || route.name === 'templateEdit') return 'templates'
  if (route.name === 'plans') return route.checkout || route.receipt ? path : 'plans'
  return route.name === 'posts' || route.name === 'reels' || route.name === 'home' || route.name === 'stats' ? route.name : path
}

const ScreenHost = memo(function ScreenHost({ route }: { route: Route }) {
  let screen
  switch (route.name) {
    case 'home':
      screen = <HomeScreen tab={route.tab} />
      break
    case 'posts':
      screen = <MediaScreen type="post" filter={route.filter} />
      break
    case 'reels':
      screen = <MediaScreen type="reel" filter={route.filter} />
      break
    case 'templates':
      screen = <TemplatesScreen />
      break
    case 'templateNew':
      screen = <TemplatesScreen editing="new" />
      break
    case 'templateEdit':
      screen = <TemplatesScreen editing={route.id} />
      break
    case 'plans':
      screen = <plans.Screen key={route.checkout ? 'checkout' : route.receipt ? 'receipt' : 'plans'} tab={route.tab} checkout={route.checkout} receipt={route.receipt} />
      break
    case 'stats':
      screen = <stats.Screen period={route.period} />
      break
    case 'profile':
      screen = <profile.Screen />
      break
    default:
      screen = null
  }
  return (
    <ScreenFrame>
      <QaCrash />
      {screen}
    </ScreenFrame>
  )
})

/** Phones: the menu button and the bell, nothing else. Desktop: the bell; the menu is always open. */
function AppBar({ isDesktop, bellRef }: { isDesktop: boolean; bellRef: RefObject<HTMLButtonElement | null> }) {
  const { t } = useSettings()
  const app = useApp()
  const overlay = useOverlay()
  const { openOverlay } = useRouterActions()
  const scrolled = useScrolled()
  const unread = app.notices.filter((n) => !n.read).length

  return (
    <header
      data-qa="app-bar"
      className={cx('sticky top-0 z-20 bg-canvas pt-[env(safe-area-inset-top)]', scrolled ? 'border-b border-line' : 'border-b border-transparent')}
    >
      {/* The buttons' icons line up with the content's edges: the bar's padding is the content's, less the
          room around an icon inside its button. */}
      <div className="mx-auto flex h-13 w-full max-w-[1040px] items-center justify-between px-1.5 lg:px-6">
      {isDesktop ? (
        <span />
      ) : (
        <IconButton
          label={t.menu.open}
          icon={Menu}
          onClick={() => openOverlay('menu')}
          aria-haspopup="dialog"
          aria-expanded={overlay?.name === 'menu'}
          data-qa="menu-button"
        />
      )}
      <IconButton
        ref={bellRef}
        label={t.notifications.open(unread)}
        icon={Bell}
        badge={unread}
        onClick={() => openOverlay('notifications')}
        aria-haspopup="dialog"
        aria-expanded={overlay?.name === 'notifications'}
        data-qa="bell"
      />
      </div>
    </header>
  )
}

function AppPanels({
  isDesktop,
  switcherRef,
  bellRef,
}: {
  isDesktop: boolean
  switcherRef: RefObject<HTMLButtonElement | null>
  bellRef: RefObject<HTMLButtonElement | null>
}) {
  const { t } = useSettings()
  const { closeOverlay } = useRouterActions()
  const menu = usePanel('menu')
  const pages = usePanel('pages')
  const notifications = usePanel('notifications')

  // The phone menu has no place once the window is wide enough for the sidebar.
  useEffect(() => {
    if (isDesktop && menu.open) closeOverlay()
  }, [isDesktop, menu.open, closeOverlay])

  return (
    <>
      <Drawer open={menu.open && !isDesktop} onClose={closeOverlay} labelledBy="menu-title" qa="menu">
        <h2 id="menu-title" className="sr-only">
          {t.menu.title}
        </h2>
        <SidebarContent onClose={closeOverlay} />
      </Drawer>

      {isDesktop && pages.param === 'sidebar' ? (
        <Popover open={pages.open} onClose={closeOverlay} labelledBy={PAGES_TITLE_ID} qa="pages" anchorRef={switcherRef} width={300} align="start">
          <PagesList />
        </Popover>
      ) : (
        <Modal open={pages.open} onClose={closeOverlay} labelledBy={PAGES_TITLE_ID} qa="pages">
          <PagesList onClose={closeOverlay} />
        </Modal>
      )}

      {isDesktop ? (
        <Popover open={notifications.open} onClose={closeOverlay} labelledBy={NOTIFICATIONS_TITLE_ID} qa="notifications" anchorRef={bellRef} width={360}>
          <NotificationsList />
        </Popover>
      ) : (
        <Modal open={notifications.open} onClose={closeOverlay} labelledBy={NOTIFICATIONS_TITLE_ID} qa="notifications">
          <NotificationsList onClose={closeOverlay} />
        </Modal>
      )}

      <ReplyPanel />
      <ReelPlayer />
      <ConfirmPanel />
    </>
  )
}

function AppLayout({ route, path }: { route: Route; path: string }) {
  const { t } = useSettings()
  const isDesktop = useIsDesktop()
  const app = useApp()
  const { app: status } = usePackages()
  const pageId = app.selectedPageId
  const switcherRef = useRef<HTMLButtonElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)
  useScreensAhead(pageId)
  // Moving to another screen asks the server again (at most once a minute) whether a screen is paused.
  useEffect(() => refreshCatalog(), [path])
  // The screen shown is the route's, at once. Only when its code has not arrived yet (Plans, opened before
  // it was fetched ahead) does the screen before it stay in view until it has: a deferred render, so there
  // is no loading frame in between.
  const later = { route: useDeferredValue(route), path: useDeferredValue(path), pageId: useDeferredValue(pageId) }
  const shown = screenReady(route) ? { route, path, pageId } : later
  // A screen an admin paused (being worked on): a calm notice in its place; the rest of the app works.
  const pausedName = pausableOf(route)
  const paused = pausedName ? pausedScreen(status, pausedName) : null

  return (
    // A column the height of the screen at least. Clipped sideways: a screen sliding in from the side (ScreenFrame)
    // never widens the page.
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-canvas lg:ps-[248px]">
      <SkipLink />
      {isDesktop && (
        <aside data-qa="sidebar" className="fixed inset-y-0 start-0 z-30 flex w-[248px] flex-col overflow-y-auto overscroll-contain border-e border-line bg-surface">
          <SidebarContent switcherRef={switcherRef} />
        </aside>
      )}
      <AppBar isDesktop={isDesktop} bellRef={bellRef} />
      {/* Clipped sideways: a screen sliding into place never widens the page. */}
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1040px] flex-1 overflow-x-clip px-4 pb-16 pt-1 outline-none lg:px-8">
        <ErrorBoundary resetKey={`${path}|${pageId}`} onReset={qaDisarmCrash}>
          {/* A new page or screen starts fresh: scroll and the soft fade through (ScreenFrame). Changing a filter or tab
              (its own address) keeps the screen, so a search typed there stays. The loading boundary sits
              outside the screen, so a screen still downloading can wait behind the one before it. */}
          <Suspense fallback={<AppScreenLoader />}>
            {paused && pausedName ? (
              <ScreenFrame key={`paused-${pausedName}`}>
                <pausedNotice.Screen title={t.paused.title} body={paused.message || t.paused.body(t.nav[pausedName])} home={pausedName !== 'home'} until={paused.until} />
              </ScreenFrame>
            ) : (
              <ScreenHost key={`${screenKey(shown.route, shown.path)}|${shown.pageId}`} route={shown.route} />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>
      {/* The way back to the top of a long screen; each screen starts without it. */}
      <ScrollTop key={`${screenKey(shown.route, shown.path)}|${shown.pageId}`} />
      <AppPanels isDesktop={isDesktop} switcherRef={switcherRef} bellRef={bellRef} />
    </div>
  )
}

/** Picks the layout, guards the signed-in screens, and keeps the title and focus in step with the route. */
/** While an admin has closed the app: a line across the top of every page, with the admin's message. */
function ClosedNotice() {
  const { t } = useSettings()
  const { app } = usePackages()
  if (app.open) return null
  return (
    <div role="status" data-qa="app-closed" className="border-b border-line bg-warn-tint px-4 py-2 text-center text-label text-warn">
      <span>{t.appClosed.title}</span>
      <span className="text-fg-2">
        {' · '}
        <bdi>{app.message || t.appClosed.body}</bdi>
      </span>
    </div>
  )
}

export function AppShell() {
  const { t } = useSettings()
  const { route, path } = useRoute()
  const { navigate } = useRouterActions()
  const app = useApp()
  const catalog = usePackages()
  const hasPage = Boolean(selectedPage(app))
  const isApp = APP_ROUTES.has(route.name)

  // Live, nothing is decided before the server has said who is signed in.
  const waiting = __LIVE__ && app.status === 'loading' && (isApp || route.name === 'selectPage' || route.name === 'login')
  let redirect: string | null = null
  if (waiting) redirect = null
  else if ((isApp || route.name === 'selectPage') && !app.session) redirect = isApp ? `/login?next=${encodeURIComponent(path)}` : '/login'
  else if (isApp && !hasPage) redirect = '/select-page'
  else if (route.name === 'login' && app.session) redirect = hasPage ? '/home' : '/select-page'

  useLayoutEffect(() => {
    if (redirect) navigate(redirect, { replace: true })
  }, [redirect, navigate])

  // The app is up: index.html's start-up sign fades away over it (or over the app's own first wait).
  useEffect(() => bootDone(), [])

  const title = screenTitle(route, t)
  useEffect(() => {
    document.title = title ? `${title} · Welambot` : 'Welambot'
  }, [title])

  // After moving to another screen, focus its title so screen readers announce where the person is. Opening or
  // closing a template's sheet keeps the list where it is: the sheet takes the focus and gives it back.
  const lastPath = useRef(path)
  useEffect(() => {
    if (lastPath.current === path) return
    const sheet = lastPath.current.startsWith('/templates') && path.startsWith('/templates')
    lastPath.current = path
    if (sheet) return
    const frame = requestAnimationFrame(() => {
      // A panel that is closing still animates; only a panel open in the history state keeps focus.
      if ((window.history.state as { overlay?: string } | null)?.overlay) return
      document.getElementById('screen-title')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [path])

  if (redirect) return <Toaster />
  // Closed by an admin: the app, its sign-in and the page choice show the closed page (the admin's message);
  // the landing page and the policies stay, with a line across the top.
  if (!catalog.app.open && (isApp || route.name === 'selectPage' || route.name === 'login')) {
    return (
      <>
        <Suspense fallback={<PublicScreenLoader />}>
          <closedScreen.Screen message={catalog.app.message} />
        </Suspense>
        <Toaster />
      </>
    )
  }
  if (waiting) return <PublicScreenLoader />

  let content
  switch (route.name) {
    case 'landing':
      content = <LandingScreen />
      break
    case 'legal':
      content = (
        <Suspense fallback={<PublicScreenLoader />}>
          <LegalScreen doc={route.doc} />
        </Suspense>
      )
      break
    case 'login':
      content = <LoginScreen />
      break
    case 'admin':
      content = (
        <Suspense fallback={<PublicScreenLoader />}>
          <AdminScreen section={route.section} />
        </Suspense>
      )
      break
    case 'selectPage':
      content = <SelectPageScreen />
      break
    case 'notFound':
      content = <NotFoundScreen />
      break
    default:
      content = <AppLayout route={route} path={path} />
  }

  return (
    <>
      {route.name !== 'admin' && <ClosedNotice />}
      {content}
      <Toaster />
      {__LIVE__ && <SyncMessages />}
      {__LIVE__ && app.session && <PushBridge />}
    </>
  )
}

/**
 * Live, signed in: notifications on this device kept in step with the server (this sign-in, the app's language),
 * and a notification's tap: to its page and its screen (the app was open: the service worker says so; it was
 * not: it opens with `page=…` in the address, which goes once read).
 */
function PushBridge() {
  const { lang } = useSettings()
  const { status } = useApp()
  const { navigate } = useRouterActions()
  useEffect(() => {
    if (status === 'ready') void syncPush(lang)
  }, [status, lang])
  useEffect(() => {
    if (status !== 'ready') return
    const url = new URL(window.location.href)
    const page = url.searchParams.get('page')
    if (!page) return
    url.searchParams.delete('page')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    selectPage(page)
  }, [status])
  useEffect(
    () =>
      onPushOpen(({ url, page }) => {
        if (page) selectPage(page)
        navigate(url)
      }),
    [navigate],
  )
  return null
}

/**
 * Live: a change the server refused (or could not get) was undone; this says why, once. And back from
 * connecting Instagram (the API adds `instagram=…` to the address): what became of it, once, and the address
 * loses the note.
 */
function SyncMessages() {
  const { lang } = useSettings()
  const { syncError, status } = useApp()
  useEffect(() => {
    if (!syncError) return
    const { sync } = liveText[lang]
    toast(sync.codes[syncError.code] ?? sync.failed)
    clearSyncError()
  }, [syncError, lang])
  useEffect(() => {
    if (status !== 'ready') return
    const url = new URL(window.location.href)
    const result = url.searchParams.get('instagram')
    if (!result) return
    url.searchParams.delete('instagram')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    const words = liveText[lang].instagram
    toast(words[result] ?? words.failed ?? '')
  }, [status, lang])
  return null
}
