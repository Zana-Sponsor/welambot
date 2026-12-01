import { useEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { Link, useRoute, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronsUpDown, ExternalLink, Send, X } from '../components/icons'
import { Logo } from '../components/Logo'
import { PageAvatar } from '../components/PageAvatar'
import { Avatar } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { pageAddress, selectedPage, useApp } from '../data/store'
import { cx } from '../lib/cx'
import { activeNavKey, NAV_ITEMS } from './nav'

interface SidebarContentProps {
  /** In the phone drawer the header carries a close button. */
  onClose?: () => void
  switcherRef?: Ref<HTMLButtonElement>
}

/** Whether a scrolling area has more above and below what shows (a line marks each edge then). */
function useEdges(ref: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ above: false, below: false })
  useEffect(() => {
    const area = ref.current
    if (!area) return
    const measure = () => {
      const above = area.scrollTop > 0
      const below = area.scrollTop + area.clientHeight < area.scrollHeight - 1
      setEdges((was) => (was.above === above && was.below === below ? was : { above, below }))
    }
    measure()
    area.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    if (area.firstElementChild) observer.observe(area.firstElementChild)
    return () => {
      area.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [ref])
  return edges
}

/**
 * Logo, the page being managed (switch in one click, or open it on Facebook), the sections,
 * and the Facebook account at the bottom. Shared by the desktop sidebar and the phone drawer.
 * The logo and the account stay; on a short screen what is between them scrolls.
 */
export function SidebarContent({ onClose, switcherRef }: SidebarContentProps) {
  const { t } = useSettings()
  const app = useApp()
  const page = selectedPage(app)
  const { route } = useRoute()
  const { openOverlay } = useRouterActions()
  const active = activeNavKey(route)
  const scroller = useRef<HTMLDivElement>(null)
  const edges = useEdges(scroller)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cx('flex h-16 shrink-0 items-center justify-between border-b pe-1.5 ps-5 transition-[border-color] duration-150', edges.above ? 'border-line' : 'border-transparent')}>
        <Link to="/home" aria-label={`Welambot, ${t.nav.home}`} className="flex h-11 items-center">
          <Logo height={26} decorative />
        </Link>
        {onClose && (
          <button type="button" aria-label={t.menu.close} onClick={onClose} data-qa="menu-close" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle">
            <X size={22} className="text-icon" />
          </button>
        )}
      </div>

      <div ref={scroller} data-qa="sidebar-scroll" className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col pb-3">
      {page && (
        <div className="mx-3 overflow-hidden rounded-card border border-line bg-surface shadow-card">
          <button
            ref={switcherRef}
            type="button"
            onClick={() => openOverlay('pages', onClose ? undefined : 'sidebar')}
            aria-haspopup="dialog"
            data-qa="page-switcher"
            className="flex w-full items-center gap-3 p-3 text-start transition-colors duration-100 hover:bg-subtle"
          >
            <PageAvatar page={page} size={40} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body text-fg">
                <bdi>{page.name}</bdi>
              </span>
              <span className="block text-caption text-accent-text">{t.menu.switchPage}</span>
            </span>
            <ChevronsUpDown size={18} className="shrink-0 text-icon" />
          </button>
          <a
            href={pageAddress(page)}
            target="_blank"
            rel="noopener noreferrer"
            data-qa="open-page"
            className="flex h-11 items-center gap-2 border-t border-line px-3 text-label text-accent-text transition-colors duration-100 hover:bg-subtle"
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
            // Orders: how many new ones the page has.
            const count = item.key === 'orders' && page ? (app.newOrders[page.id] ?? 0) : 0
            return (
              <li key={item.key}>
                <Link
                  to={item.to}
                  aria-current={isActive ? 'page' : undefined}
                  data-qa="nav-item"
                  className={cx(
                    'flex h-12 items-center gap-3 rounded-control px-3 text-body transition-colors duration-100',
                    isActive ? 'bg-tint text-accent-text' : 'text-fg hover:bg-subtle',
                  )}
                >
                  <Icon size={20} className={cx('shrink-0', isActive ? 'text-accent dark:text-accent-text' : 'text-icon')} />
                  <span className="min-w-0 flex-1 truncate">{t.nav[item.key]}</span>
                  {count > 0 && (
                    <span data-qa="nav-count" className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-pill bg-accent px-1.5 text-caption text-on-accent tabular-nums">
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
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
          className="flex h-12 items-center gap-3 rounded-control px-3 text-body text-fg transition-colors duration-100 hover:bg-subtle"
        >
          <Send size={20} className="shrink-0 text-icon" />
          <span className="min-w-0 flex-1">{t.menu.support}</span>
          <span className="text-caption text-fg-3">{t.menu.supportHint}</span>
        </a>
      </div>
      </div>
      </div>

      {app.session && (
        <div className={cx('shrink-0 border-t pt-3 transition-[border-color] duration-150', edges.below ? 'border-line' : 'border-transparent')}>
        <Link to="/profile" data-qa="account" className="mx-3 mb-3 flex items-center gap-3 rounded-control border border-line px-3 py-2.5 transition-colors duration-100 hover:bg-subtle">
          <Avatar name={app.session.fullName} src={app.session.picture} size={36} tone={1} />
          <span className="min-w-0">
            <span className="block truncate text-label text-fg">
              <bdi>{app.session.fullName}</bdi>
            </span>
            <span className="block text-caption text-fg-3">{t.menu.facebookAccount}</span>
          </span>
        </Link>
        </div>
      )}
    </div>
  )
}
