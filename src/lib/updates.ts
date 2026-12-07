import { BASE } from './base'

/*
 * A new version of the site reaches the people who keep Welambot open (on the home screen, or in a tab they leave
 * open) without them having to reload. A phone keeps the page and its code while it is out of view, so coming back
 * shows the version that was running. So whenever the app comes back into view (at most once every 30 seconds),
 * and once an hour while it stays in view, index.html is read again, past every cache, and the app's script it
 * names is compared with the one running: another one means a new version. The app then reloads, at once if
 * nothing would be lost (no text being written, no window open, no payment under way), otherwise the next time it
 * comes back into view. A check found while in view waits for that too, so nothing changes under someone's hands.
 */

const CHECK_GAP_MS = 30_000
const IN_VIEW_EVERY_MS = 60 * 60_000
/** index.html's module script (Vite writes `<script type="module" crossorigin src="/assets/index-….js">`). */
const SCRIPT = /<script\b(?=[^>]*\btype="module")[^>]*\bsrc="([^"]+)"/

let checkedAt = 0
let newVersion = false

/** The running app's script, as a path (/assets/index-….js); null when there is none (the dev server). */
function runningScript(): string | null {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  return script ? new URL(script.src, location.href).pathname : null
}

/** The script named by the index.html the site serves now; null when it could not be read. */
async function servedScript(): Promise<string | null> {
  const response = await fetch(new URL(BASE, location.href), { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'text/html' } })
  if (!response.ok) return null
  const match = SCRIPT.exec(await response.text())
  return match?.[1] ? new URL(match[1], response.url).pathname : null
}

async function check(): Promise<void> {
  if (newVersion || Date.now() - checkedAt < CHECK_GAP_MS) return
  checkedAt = Date.now()
  const running = runningScript()
  if (!running) return
  try {
    const served = await servedScript()
    if (served && served !== running) newVersion = true
  } catch {
    // Offline, or the site did not answer: the next time.
  }
}

/** What a reload would lose: text being written, an open window (the template editor, a panel), a payment. */
function busy(): boolean {
  const active = document.activeElement
  if (active instanceof HTMLElement && (active.isContentEditable || active.matches('input, textarea, select'))) return true
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true
  return /\/checkout(\/|$)/.test(location.pathname)
}

function reloadIfFree(): void {
  if (newVersion && document.visibilityState === 'visible' && !busy()) location.reload()
}

const comeBack = () => void check().then(reloadIfFree)

/** Starts watching for a new version (production builds only). */
export function watchForUpdates(): void {
  if (!import.meta.env.PROD) return
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') comeBack()
  })
  // Back from another site to this page as it was left (the browser's back/forward cache).
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) comeBack()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void check()
  }, IN_VIEW_EVERY_MS)
}
