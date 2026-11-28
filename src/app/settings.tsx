import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { dirOf, LANGS, messages, type Lang, type Messages } from '../i18n'
import { useMediaQuery } from '../lib/hooks'

export type ThemePref = 'light' | 'dark' | 'system'

interface StoredSettings {
  lang: Lang
  theme: ThemePref
  sidebarCollapsed: boolean
}

interface SettingsValue extends StoredSettings {
  t: Messages
  dir: 'rtl' | 'ltr'
  resolvedTheme: 'light' | 'dark'
  setLang: (lang: Lang) => void
  setTheme: (theme: ThemePref) => void
  setSidebarCollapsed: (collapsed: boolean) => void
}

/** Shared with the inline script in index.html, which applies the saved choice before first paint. */
const STORAGE_KEY = 'welambot.settings'
const THEMES: readonly ThemePref[] = ['light', 'dark', 'system']
const DEFAULTS: StoredSettings = { lang: 'ckb', theme: 'system', sidebarCollapsed: false }

function load(): StoredSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULTS
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object') return DEFAULTS
    const record = data as Record<string, unknown>
    return {
      lang: LANGS.includes(record.lang as Lang) ? (record.lang as Lang) : DEFAULTS.lang,
      theme: THEMES.includes(record.theme as ThemePref) ? (record.theme as ThemePref) : DEFAULTS.theme,
      sidebarCollapsed: record.sidebarCollapsed === true,
    }
  } catch {
    return DEFAULTS
  }
}

function save(settings: StoredSettings) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private mode or full storage: the choice still applies for this visit.
  }
}

const SettingsContext = createContext<SettingsValue | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<StoredSettings>(load)
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const resolvedTheme: 'light' | 'dark' = stored.theme === 'system' ? (systemDark ? 'dark' : 'light') : stored.theme
  const dir = dirOf(stored.lang)

  useEffect(() => save(stored), [stored])

  useEffect(() => {
    const root = document.documentElement
    root.lang = stored.lang
    root.dir = dir
  }, [stored.lang, dir])

  useLayoutEffect(() => {
    const root = document.documentElement
    // Switch every colour in the same frame: no element fades while its neighbour jumps.
    root.classList.add('no-transitions')
    root.classList.toggle('dark', resolvedTheme === 'dark')
    root.style.colorScheme = resolvedTheme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolvedTheme === 'dark' ? '#0b111b' : '#ffffff')
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => root.classList.remove('no-transitions'))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
      root.classList.remove('no-transitions')
    }
  }, [resolvedTheme])

  const setLang = useCallback((lang: Lang) => {
    // Flip the page direction before React re-renders, so panels measured during the update
    // (such as an open popover) see the mirrored layout.
    document.documentElement.lang = lang
    document.documentElement.dir = dirOf(lang)
    setStored((s) => (s.lang === lang ? s : { ...s, lang }))
  }, [])
  const setTheme = useCallback((theme: ThemePref) => setStored((s) => (s.theme === theme ? s : { ...s, theme })), [])
  const setSidebarCollapsed = useCallback(
    (sidebarCollapsed: boolean) => setStored((s) => (s.sidebarCollapsed === sidebarCollapsed ? s : { ...s, sidebarCollapsed })),
    [],
  )

  const value = useMemo<SettingsValue>(
    () => ({ ...stored, t: messages[stored.lang], dir, resolvedTheme, setLang, setTheme, setSidebarCollapsed }),
    [stored, dir, resolvedTheme, setLang, setTheme, setSidebarCollapsed],
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext)
  if (!value) throw new Error('useSettings must be used inside SettingsProvider')
  return value
}
