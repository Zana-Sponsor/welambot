import { useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { ChevronRight, LogIn } from '../components/icons'
import { Logo } from '../components/Logo'
import { buttonClass, CARD_PRESS, CheckBadge, PRESS, ROW_GRID } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { cx } from '../lib/cx'
import { connectInstagram, planInfo, selectPage, startSignIn, useApp } from '../data/store'
import { liveText } from '../i18n/live'
import { planLine } from '../lib/plan'
import { PublicHeader } from '../shell/PublicHeader'

/** Only paths inside the app may follow sign-in. */
function safeNext(): string | null {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null
}

/** Live: why the last sign-in came back without signing in (the API's ?error=). */
function LoginError() {
  const { lang } = useSettings()
  const code = new URLSearchParams(window.location.search).get('error')
  if (!code) return null
  const { loginErrors, sync } = liveText[lang]
  return (
    <p role="alert" data-qa="login-error" className="mt-5 rounded-control bg-danger-tint px-4 py-3 text-center text-label text-danger">
      {loginErrors[code] ?? sync.failed}
    </p>
  )
}

export function LoginScreen() {
  const { t, lang } = useSettings()
  const app = useApp()
  const { navigate, back } = useRouterActions()
  const hasPage = app.pages.some((p) => p.id === app.selectedPageId)
  // Live, the button opens Facebook: it says so until the page changes.
  const [leaving, setLeaving] = useState(false)

  const onLogin = () => {
    const next = safeNext()
    if (!startSignIn(next ?? '/home')) {
      setLeaving(true)
      return
    }
    if (hasPage) navigate(next ?? '/home', { replace: true })
    else navigate(next ? `/select-page?next=${encodeURIComponent(next)}` : '/select-page', { replace: true })
  }

  return (
    <div data-qa="login" className="flex min-h-dvh flex-col bg-canvas">
      <PublicHeader canvas back={{ label: t.common.back, onClick: () => back('/') }} />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 pb-16 pt-6 outline-none sm:py-12">
        <div className="w-full max-w-[440px] rounded-panel border border-line bg-surface p-6 shadow-card sm:p-8">
          <div className="flex flex-col items-center text-center">
            <Logo variant="mark" height={48} decorative />
            <h1 id="screen-title" tabIndex={-1} className="mt-5 text-display-sm text-fg outline-none">
              {t.login.title}
            </h1>
            <p className="mt-2 text-body text-fg-2">{t.login.body}</p>
          </div>
          {__LIVE__ && <LoginError />}
          <button
            type="button"
            onClick={onLogin}
            data-qa="facebook-login"
            aria-busy={leaving || undefined}
            disabled={leaving}
            // Facebook's own mark on a white button, as Meta's brand rules show it.
            className={cx('mt-6 flex h-13 w-full items-center justify-center gap-3 rounded-control border border-line-strong bg-surface px-4 text-body text-fg shadow-card hover:bg-subtle disabled:opacity-70', PRESS)}
          >
            <BrandMark brand="facebook" size={24} fallback={<LogIn size={20} className="shrink-0 text-icon rtl:-scale-x-100" />} />
            {__LIVE__ && leaving ? liveText[lang].opening : t.login.facebook}
          </button>
          <p className="mt-3 text-center text-caption text-fg-3">{t.login.adminNote}</p>
          {/* The points as one block in the middle of the card, their ✓ marks in a line. */}
          <div className="mt-6 border-t border-line pt-6">
            <ul data-qa="login-points" className="mx-auto flex w-fit max-w-full flex-col gap-3">
              {t.login.points.map((point) => (
                <li key={point} className="flex items-start gap-3 text-label text-fg-2">
                  <CheckBadge size={18} className="mt-0.5" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-6 text-center text-caption text-fg-3">
            {t.login.agreePrefix}{' '}
            <Link to="/terms" className="text-accent-text underline underline-offset-2">
              {t.legal.terms}
            </Link>{' '}
            {t.login.and}{' '}
            <Link to="/privacy" className="text-accent-text underline underline-offset-2">
              {t.legal.privacy}
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}

/** After the first sign-in: the page to manage. It can be changed later from the menu in one click. */
export function SelectPageScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, back } = useRouterActions()
  // Choosing again from inside the app: the way back to it.
  const switching = app.pages.some((p) => p.id === app.selectedPageId)

  return (
    <div data-qa="select-page" className="flex min-h-dvh flex-col bg-canvas">
      <PublicHeader canvas back={switching ? { label: t.common.back, onClick: () => back('/home') } : undefined} />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 pb-16 pt-6 outline-none sm:py-12">
        <div className="w-full max-w-[480px]">
          <div className="flex flex-col items-center text-center">
            <Logo variant="mark" height={48} decorative />
            <h1 id="screen-title" tabIndex={-1} className="mt-5 text-display-sm text-fg outline-none">
              {t.selectPage.title}
            </h1>
            <p className="mt-2 text-body text-fg-2">{t.selectPage.body}</p>
          </div>
          {__LIVE__ && app.pages.length === 0 && <NoPages />}
          <ul className="mt-7 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card empty:hidden">
            {app.pages.map((page) => {
              const current = page.id === app.selectedPageId
              return (
                <li key={page.id}>
                  <button
                    type="button"
                    data-qa="select-page-option"
                    data-page={page.id}
                    aria-current={current || undefined}
                    onClick={() => {
                      selectPage(page.id)
                      navigate(safeNext() ?? '/home', { replace: true })
                    }}
                    // The page's picture at the start, its name and plan in the middle, ✓ or the arrow at the end.
                    className={cx('min-h-[72px] w-full px-4 py-3 hover:bg-subtle active:bg-tint', ROW_GRID, CARD_PRESS)}
                  >
                    <PageAvatar page={page} size={44} className="justify-self-center" />
                    <span className="min-w-0">
                      <span className="block break-words text-body text-fg">
                        <bdi>{page.name}</bdi>
                      </span>
                      <span className="block text-caption text-fg-2">{planLine(planInfo(app, page), t)}</span>
                    </span>
                    {current ? <CheckBadge qa="selected" size={22} className="justify-self-center" /> : <ChevronRight size={20} className="justify-self-center text-icon rtl:rotate-180" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </main>
    </div>
  )
}

/**
 * Live: Facebook's sign-in brought no page (none chosen in its window): sign in again to choose them, or
 * connect an Instagram account instead (when this account is offered it).
 */
function NoPages() {
  const { t, lang } = useSettings()
  const app = useApp()
  const l = liveText[lang]
  return (
    <div data-qa="no-pages" className="mt-6 rounded-card border border-line bg-surface p-5 text-center shadow-card">
      <p className="text-body text-fg">{l.noPages}</p>
      <p className="mx-auto mt-1 max-w-prose text-label text-fg-2">{l.noPagesBody}</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:justify-center">
        <button type="button" onClick={() => startSignIn('/home')} className={buttonClass('primary')}>
          {l.connectPages}
        </button>
        {app.instagram && (
          <button type="button" data-qa="connect-instagram" onClick={() => connectInstagram('/home')} className={buttonClass('secondary', 'gap-2')}>
            <BrandMark brand="instagram" size={20} />
            {t.pages.addInstagram}
          </button>
        )}
      </div>
    </div>
  )
}

export function NotFoundScreen() {
  const { t } = useSettings()
  const app = useApp()
  return (
    <div data-qa="not-found" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center outline-none">
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
          {t.notFound.title}
        </h1>
        <p className="max-w-[420px] text-body text-fg-2">{t.notFound.body}</p>
        <Link to={app.session ? '/home' : '/'} className={buttonClass('primary', 'mt-3')}>
          {t.notFound.backHome}
        </Link>
      </main>
    </div>
  )
}
