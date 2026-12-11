// First: reads where the files are served from before the router tidies the address.
import './lib/base'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { loadPackages } from './data/catalog'
import { logError } from './lib/log'
import { applyMotion } from './lib/motion'
import { watchPresses } from './lib/press'
import { watchForUpdates } from './lib/updates'
import './styles/index.css'

// The app's motion (lib/motion.ts) as CSS variables, before anything is drawn: every transition reads them. Then
// the press: whatever is pressed answers the moment a finger lands (lib/press.ts).
applyMotion()
watchPresses()

// Marks the QA build so the test run can tell it apart from a production build.
if (import.meta.env.VITE_QA_HOOKS === 'true') window.__qaErrors ??= []

// Prices and offers come from the database; fetched once, while the app starts.
void loadPackages()

const container = document.getElementById('root')
if (!container) throw new Error('Missing #root element')

createRoot(container, {
  onUncaughtError: (error) => logError('uncaught', error),
  onCaughtError: (error) => logError('caught', error),
  onRecoverableError: (error) => logError('recoverable', error),
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// A new version of the site, deployed while the app was kept open: loaded when the app comes back into view.
watchForUpdates()
