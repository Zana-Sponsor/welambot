import type { ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronDown } from '../components/icons'
import { Logo } from '../components/Logo'
import { BackButton, PRESS } from '../components/ui'
import { useScrolled } from '../lib/hooks'
import { cx } from '../lib/cx'
import { LANG_NAMES, LANGS, type Lang } from '../i18n'

export function LanguageSelect({ className }: { className?: string }) {
  const { t, lang, setLang } = useSettings()
  return (
    <label className={cx('relative inline-flex h-11 shrink-0 items-center', className)}>
      <span className="sr-only">{t.profile.language}</span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        data-qa="language-select"
        className="h-11 cursor-pointer appearance-none rounded-control border border-line-strong bg-surface pe-9 ps-3.5 text-label text-fg transition-[background-color,transform] duration-150 ease-soft hover:bg-subtle focus:border-accent focus:outline-none active:scale-[0.97] active:bg-tint"
      >
        {LANGS.map((code) => (
          <option key={code} value={code} lang={code}>
            {LANG_NAMES[code]}
          </option>
        ))}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute end-3 text-icon" />
    </label>
  )
}

/**
 * Logo, optional links, language and one action. Used before sign-in. `back`: a page opened from another one
 * (sign-in, the policies, choosing a page again) starts with the way back.
 */
export function PublicHeader({
  nav,
  action,
  back,
  canvas = false,
}: {
  nav?: ReactNode
  action?: ReactNode
  back?: { label: string; onClick: () => void }
  /** On a page with the app's pale background (sign-in, choosing a page), so the header matches it. */
  canvas?: boolean
}) {
  const { t } = useSettings()
  const scrolled = useScrolled()
  return (
    <header className={cx('sticky top-0 z-30 transition-[border-color] duration-150', canvas ? 'bg-canvas' : 'bg-bg', scrolled ? 'border-b border-line' : 'border-b border-transparent')}>
      <div className={cx('mx-auto flex h-16 max-w-[1200px] items-center gap-3 lg:px-8', back ? 'pe-4 ps-1.5' : 'px-4')}>
        {back && <BackButton label={back.label} onClick={back.onClick} className="-me-2" />}
        <Link to="/" aria-label={`Welambot, ${t.legal.backHome}`} className={cx('flex h-11 min-w-11 shrink-0 items-center justify-center rounded-control', PRESS)}>
          {/* The mark alone on narrow phones, so language and sign-in still fit beside it. */}
          <Logo variant="mark" height={30} decorative className="min-[420px]:hidden" />
          <Logo height={26} decorative className="max-[419px]:hidden" />
        </Link>
        <div className="min-w-0 flex-1">{nav}</div>
        <LanguageSelect />
        {action}
      </div>
    </header>
  )
}
