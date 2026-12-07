import type { ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { CONTACT } from '../data/catalog'
import { cx } from '../lib/cx'
import { LanguageSelect } from './PublicHeader'

const ABOUT_LINK = 'inline-flex min-h-control min-w-control items-center text-label text-fg-2 transition-colors duration-100 hover:text-fg'

function AboutGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-label text-fg">{title}</h3>
      <ul className="mt-1.5">{children}</ul>
    </div>
  )
}

/*
 * The footer that closes the landing page (the app itself has none): the policies, where to follow Welambot, and
 * the address, in three even columns (two on phones, the address under them); below them the rights and the
 * language. Its columns follow its own width (a container query). Its name, About Welambot, is for screen readers
 * (and the landing page's "About" link leads here). No logo or name shown (the bar above carries them) and no extra
 * icons; Telegram and the phone are in the landing page's Contact, so they are not repeated.
 */
export function SiteFooter({ id, className }: { id?: string; className?: string }) {
  const { t } = useSettings()
  const [facebook] = t.landing.platforms
  const width = 'mx-auto max-w-[1200px] px-4 lg:px-8'
  return (
    <footer id={id} aria-labelledby="about-title" data-qa="site-footer" className={cx('@container border-t border-line bg-subtle', className)}>
      <h2 id="about-title" className="sr-only">
        {t.landing.aboutTitle}
      </h2>
      <div className={cx(width, 'grid grid-cols-2 gap-x-6 gap-y-8 py-10 @min-[40rem]:grid-cols-3 lg:gap-x-8 lg:py-14')}>
        <AboutGroup title={t.landing.policiesTitle}>
          <li>
            <Link to="/privacy" className={ABOUT_LINK}>
              {t.legal.privacy}
            </Link>
          </li>
          <li>
            <Link to="/terms" className={ABOUT_LINK}>
              {t.legal.terms}
            </Link>
          </li>
          <li>
            <Link to="/terms#refunds" className={ABOUT_LINK}>
              {t.legal.refunds}
            </Link>
          </li>
        </AboutGroup>
        <AboutGroup title={t.landing.socialTitle}>
          <li>
            <a href={CONTACT.facebook} target="_blank" rel="noopener noreferrer" data-qa="about-social" className={ABOUT_LINK}>
              {facebook}
            </a>
          </li>
        </AboutGroup>
        <div className="col-span-2 @min-[40rem]:col-span-1">
          <h3 className="text-label text-fg">{t.landing.addressTitle}</h3>
          <address data-qa="about-address" className="mt-1.5 py-field-y text-label not-italic text-fg-2">
            {t.landing.address}
          </address>
        </div>
      </div>
      <div className="border-t border-line">
        <div className={cx(width, 'flex flex-col-reverse gap-4 py-6 @min-[40rem]:flex-row @min-[40rem]:items-center @min-[40rem]:justify-between')}>
          <p className="text-caption text-fg-3">{t.landing.rights}</p>
          <LanguageSelect className="self-start @min-[40rem]:self-auto" />
        </div>
      </div>
    </footer>
  )
}
