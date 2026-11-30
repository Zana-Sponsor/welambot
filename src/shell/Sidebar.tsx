import type { Ref } from 'react'
import { Link, useRoute, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronsUpDown, ExternalLink, Send, X } from '../components/icons'
import { Logo } from '../components/Logo'
import { PageAvatar } from '../components/PageAvatar'
import { Avatar, PRESS, ROW_GRID, ROW_PRESS, ROW_TINT } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { pageAddress, selectedPage, useApp } from '../data/store'
import { cx } from '../lib/cx'
import { activeNavKey, NAV_ITEMS } from './nav'

interface SidebarContentProps {
  /** In the phone drawer the header carries a close button. */
  onClose?: () => void
  switcherRef?: Ref<HTMLButtonElement>
}

/**
 * Logo, the page being managed (switch in one click, or open it on Facebook), the sections,
 * and the Facebook account at the bottom. Shared by the desktop sidebar and the phone drawer.
 */
export function SidebarContent({ onClose, switcherRef }: SidebarContentProps) {
  const { t } = useSettings()
  const app = useApp()
  const page = selectedPage(app)
  const { route } = useRoute()
  const { openOverlay } = useRouterActions()
  const active = activeNavKey(route)

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between pe-1.5 ps-5">
        <Link to="/home" aria-label={`Welambot, ${t.nav.home}`} className={cx('flex h-11 items-center rounded-control', PRESS)}>
          <Logo height={26} decorative />
        </Link>
        {onClose && (
          <button type="button" aria-label={t.menu.close} onClick={onClose} data-qa="menu-close" className={cx('inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle active:bg-tint', PRESS)}>
            <X size={22} className="text-icon" />
          </button>
        )}
      </div>

      {page && (
        <div className="mx-3 overflow-hidden rounded-card border border-line bg-surface shadow-card">
          <button
            ref={switcherRef}
            type="button"
            onClick={() => openOverlay('pages', onClose ? undefined : 'sidebar')}
            aria-haspopup="dialog"
            data-qa="page-switcher"
            className={cx('w-full p-3', ROW_GRID, ROW_PRESS, ROW_TINT)}
          >
            <PageAvatar page={page} size={40} className="justify-self-center" />
            <span className="min-w-0">
              <span className="block truncate text-body text-fg">
                <bdi>{page.name}</bdi>
              </span>
              <span className="block text-caption text-accent-text">{t.menu.switchPage}</span>
            </span>
            <ChevronsUpDown size={18} className="justify-self-center text-icon" />
          </button>
          <a
            href={pageAddress(page)}
            target="_blank"
            rel="noopener noreferrer"
            data-qa="open-page"
            className={cx('flex h-11 items-center justify-center gap-2 border-t border-line px-3 text-label text-accent-text', ROW_PRESS, ROW_TINT)}
          >
            <ExternalLink size={16} className="shrink-0 text-icon" />
            {page.platform === 'instagram' ? t.menu.openInstagram : t.menu.openPage}
          </a>
        </div>
      )}

      <nav aria-label={t.menu.title} className="mt-4 flex-1 px-3">
        <ul className="flex flex-col gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = item.key === active
            return (
              <li key={item.key}>
                <Link
                  to={item.to}
                  aria-current={isActive ? 'page' : undefined}
                  data-qa="nav-item"
                  className={cx(
                    'flex h-12 items-center justify-center gap-3 rounded-control px-3 text-body',
                    ROW_PRESS,
                    isActive ? 'bg-tint text-accent-text' : cx('text-fg', ROW_TINT),
                  )}
                >
                  <Icon size={20} className={cx('shrink-0', isActive ? 'text-accent dark:text-accent-text' : 'text-icon')} />
                  {t.nav[item.key]}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {/* Help is one tap away: it opens Telegram straight away. */}
      <div className="px-3">
        <a
          href={TELEGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-qa="support"
          className={cx('flex h-12 items-center justify-center gap-3 rounded-control px-3 text-body text-fg', ROW_PRESS, ROW_TINT)}
        >
          <Send size={20} className="shrink-0 text-icon" />
          <span className="min-w-0">
            {t.menu.support} <span className="text-caption text-fg-3">{t.menu.supportHint}</span>
          </span>
        </a>
      </div>

      {app.session && (
        <Link to="/profile" data-qa="account" className={cx('m-3 mt-6 rounded-control border border-line px-3 py-2.5', ROW_GRID, ROW_PRESS, ROW_TINT)}>
          <Avatar name={app.session.fullName} src={app.session.picture} size={36} tone={1} className="justify-self-center" />
          <span className="min-w-0">
            <span className="block truncate text-label text-fg">
              <bdi>{app.session.fullName}</bdi>
            </span>
            <span className="block text-caption text-fg-3">{t.menu.facebookAccount}</span>
          </span>
        </Link>
      )}
    </div>
  )
}
