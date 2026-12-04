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

/** Whether a scrolling area has more above what shows (a line marks the header's edge then). */
function useEdges(ref: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ above: false })
  useEffect(() => {
    const area = ref.current
    if (!area) return
    const measure = () => {
      const above = area.scrollTop > 0
      setEdges((was) => (was.above === above ? was : { above }))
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
      <div className={cx('flex h-14 shrink-0 items-center justify-between border-b pe-2 ps-4 transition-[border-color] duration-150', edges.above ? 'border-line' : 'border-transparent')}>
        <Link to="/home" aria-label={`Welambot, ${t.nav.home}`} className="flex h-control items-center">
          <Logo height={22} decorative />
        </Link>
        {onClose && (
          <button type="button" aria-label={t.menu.close} onClick={onClose} data-qa="menu-close" className="inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
            <X size={20} className="text-icon" />
          </button>
        )}
      </div>

      <div ref={scroller} data-qa="sidebar-scroll" className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex min-h-full flex-col pb-2">
          {/* The page being managed: one outlined block, its two rows split by a hairline. */}
          {page && (
            <div className="mx-3 overflow-hidden rounded-card border border-line bg-surface">
              <button
                ref={switcherRef}
                type="button"
                onClick={() => openOverlay('pages', onClose ? undefined : 'sidebar')}
                aria-haspopup="dialog"
                data-qa="page-switcher"
                className="flex w-full items-center gap-2.5 p-2.5 text-start transition-colors duration-100 hover:bg-subtle"
              >
                <PageAvatar page={page} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-label text-fg">
                    <bdi>{page.name}</bdi>
                  </span>
                  <span className="block text-caption text-fg-3">{t.menu.switchPage}</span>
                </span>
                <ChevronsUpDown size={16} className="shrink-0 text-icon" />
              </button>
              <a
                href={pageAddress(page)}
                target="_blank"
                rel="noopener noreferrer"
                data-qa="open-page"
                className="flex h-row items-center gap-2 border-t border-line px-2.5 text-caption text-accent-text transition-colors duration-100 hover:bg-subtle"
              >
                <ExternalLink size={14} className="shrink-0 text-icon" />
                {page.platform === 'instagram' ? t.menu.openInstagram : t.menu.openPage}
              </a>
            </div>
          )}

          <nav aria-label={t.menu.title} className="mt-3 flex-1 px-3">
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
                        'relative flex h-row items-center gap-2.5 rounded-control px-2.5 text-label transition-colors duration-100',
                        // The current section: a tinted row, its icon and words in the brand blue.
                        isActive ? 'bg-tint text-accent-text' : 'text-fg hover:bg-subtle',
                      )}
                    >
                      <Icon size={18} className={cx('shrink-0', isActive ? 'text-accent dark:text-accent-text' : 'text-icon')} />
                      <span className="min-w-0 flex-1 truncate">{t.nav[item.key]}</span>
                      {count > 0 && (
                        <span data-qa="nav-count" className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-pill bg-accent px-1.5 text-caption text-on-accent tabular-nums">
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
              className="flex h-row items-center gap-2.5 rounded-control px-2.5 text-label text-fg transition-colors duration-100 hover:bg-subtle"
            >
              <Send size={18} className="shrink-0 text-icon" />
              <span className="min-w-0 flex-1">{t.menu.support}</span>
              <span className="text-caption text-fg-3">{t.menu.supportHint}</span>
            </a>
          </div>
        </div>
      </div>

      {/* The Facebook account, always at the foot of the menu, above a hairline. */}
      {app.session && (
        <div className="shrink-0 border-t border-line p-2">
          <Link to="/profile" data-qa="account" className="flex items-center gap-2.5 rounded-control px-2 py-1.5 transition-colors duration-100 hover:bg-subtle">
            <Avatar name={app.session.fullName} src={app.session.picture} size={32} tone={1} />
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
