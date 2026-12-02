import { useEffect } from 'react'
import { RouterProvider } from './app/router'
import { SettingsProvider, useSettings } from './app/settings'
import { ErrorBoundary } from './components/ErrorBoundary'
import { buttonClass, EmptyState } from './components/ui'
import { bootDone } from './lib/boot'
import { AppShell } from './shell/AppShell'

/** Last line of defence: something failed outside any screen. */
function AppCrash() {
  const { t } = useSettings()
  // The start-up sign must not hide what went wrong.
  useEffect(() => bootDone(), [])
  return (
    <div role="alert" className="flex min-h-dvh flex-col items-center justify-center p-6">
      <EmptyState
        qa="app-crash"
        art="error"
        frame="none"
        title={t.errors.title}
        body={t.errors.body}
        actions={
          <button type="button" onClick={() => window.location.reload()} className={buttonClass('primary', 'min-w-40')}>
            {t.errors.retry}
          </button>
        }
      />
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
