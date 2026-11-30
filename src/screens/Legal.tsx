import { useEffect } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { parseDate } from '../i18n'
import { LEGAL, LEGAL_UPDATED } from '../i18n/legal'
import { PublicHeader } from '../shell/PublicHeader'

/*
 * The privacy policy and the terms of use. Their texts in three languages are long and rarely read,
 * so this screen is a separate download, loaded when one of them is opened (the loading sign shows
 * meanwhile on a slow line).
 */
export function LegalScreen({ doc }: { doc: 'privacy' | 'terms' }) {
  const { t, lang } = useSettings()
  const { back } = useRouterActions()
  const { intro, sections } = LEGAL[lang][doc]
  // A link to a section (e.g. /privacy#delete-data) opens at that section.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' })
  }, [])
  const title = doc === 'privacy' ? t.legal.privacy : t.legal.terms
  const other = doc === 'privacy' ? { to: '/terms', label: t.legal.terms } : { to: '/privacy', label: t.legal.privacy }

  return (
    <div data-qa="legal" className="flex min-h-dvh flex-col bg-bg">
      {/* Back to where the policy was opened from (sign-in, the landing page); the landing page if nowhere. */}
      <PublicHeader back={{ label: t.common.back, onClick: () => back('/') }} />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[760px] flex-1 px-4 py-8 outline-none lg:py-14">
        <h1 id="screen-title" tabIndex={-1} className="text-center text-display-sm text-fg outline-none lg:text-display">
          {title}
        </h1>
        <p className="mt-2 text-center text-label text-fg-3">{t.legal.updated(t.formatDate(parseDate(LEGAL_UPDATED)))}</p>
        <p className="mt-6 border-s-2 border-accent ps-4 text-title-sm text-fg-2">{intro}</p>
        <div className="mt-10 flex flex-col">
          {sections.map((section, index) => (
            <section key={section.id} id={section.id} data-qa="legal-section" className="scroll-mt-20 border-t border-line py-7">
              <h2 className="flex gap-3 text-title text-fg">
                <span className="shrink-0 text-accent-text tabular-nums">{index + 1}.</span>
                {section.title}
              </h2>
              {section.body && <p className="mt-3 text-body text-fg-2">{section.body}</p>}
              {section.points && (
                <ul className="mt-3 flex list-disc flex-col gap-2 ps-6 text-body text-fg-2 marker:text-accent">
                  {section.points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <p className="mt-12 border-t border-line pt-6">
          <Link to={other.to} className="inline-flex min-h-11 items-center text-label text-accent-text hover:underline">
            {other.label}
          </Link>
        </p>
      </main>
    </div>
  )
}
