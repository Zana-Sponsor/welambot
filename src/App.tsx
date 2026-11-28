import { RouterProvider } from './app/router'
import { SettingsProvider, useSettings } from './app/settings'
import { ErrorBoundary } from './components/ErrorBoundary'
import { buttonClass } from './components/ui'
import { AppShell } from './shell/AppShell'

/** Last line of defence: something failed outside any screen. */
function AppCrash() {
  const { t } = useSettings()
  return (
    <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <div>
        <p className="text-title-sm text-fg">{t.errors.title}</p>
        <p className="mt-1 text-label text-fg-2">{t.errors.body}</p>
      </div>
      <button type="button" onClick={() => window.location.reload()} className={buttonClass('primary')}>
        {t.errors.retry}
      </button>
    </div>
  )
}

export function App() {
  return (
    <SettingsProvider>
      <ErrorBoundary fallback={() => <AppCrash />}>
        <RouterProvider>
          <AppShell />
        </RouterProvider>
      </ErrorBoundary>
    </SettingsProvider>
  )
}
