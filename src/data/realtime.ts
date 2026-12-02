import { API_URL } from './api'

/*
 * The app's real-time line to the API (server/src/live.ts): while the app is signed in and in view, a stream of
 * changes says, the moment it happens, that a notice came (a buyer's new order among them), that an order
 * changed on another device, or that a page's plan changed; the app then asks for it as it did once a minute
 * before (store.ts keeps that minute's check too, in case the line is down). The browser opens the server's next
 * stream itself every 25 seconds, and the server repeats what came in between. Out of view for a minute, the
 * line closes; back in view, it opens again and the app asks once for what it may have missed. A download of
 * its own, fetched once the app is up.
 */

export interface LiveHandlers {
  /** A notice came (or the line came back after a gap): the notices and the new orders' counts. */
  notices(): void
  /** An order of this page changed on another device. */
  orders(pageId: string | null): void
  /** A page's plan changed: the account again. */
  account(): void
}

const HIDDEN_CLOSE_MS = 60_000
/** After a stream the server refused (signed out, the app closed, the API restarting): when to try again. */
const BACKOFF_MS = [5_000, 15_000, 60_000]

export function connectLive(handlers: LiveHandlers): () => void {
  let source: EventSource | null = null
  let lines = 0
  let failures = 0
  let closeTimer = 0
  let retryTimer = 0
  let stopped = false

  const pageOf = (event: Event): string | null => {
    try {
      const data = JSON.parse((event as MessageEvent<string>).data) as { pageId?: unknown }
      return typeof data.pageId === 'string' ? data.pageId : null
    } catch {
      return null
    }
  }

  function close() {
    source?.close()
    source = null
  }

  function open() {
    if (stopped || source || document.visibilityState !== 'visible') return
    window.clearTimeout(retryTimer)
    const line = new EventSource(`${API_URL}/v1/my/live`, { withCredentials: true })
    const mine = (lines += 1)
    let greeted = false
    source = line
    line.addEventListener('hello', () => {
      failures = 0
      // The first stream of a new line: anything missed while there was none is asked for once (the very first
      // line comes with the app's own fresh start).
      if (!greeted && mine > 1) handlers.notices()
      greeted = true
    })
    line.addEventListener('notices', () => handlers.notices())
    line.addEventListener('orders', (event) => handlers.orders(pageOf(event)))
    line.addEventListener('account', () => handlers.account())
    line.onerror = () => {
      // Still connecting: the browser tries again by itself. Closed: the server said no; try later.
      if (line.readyState !== EventSource.CLOSED || source !== line) return
      source = null
      const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)] as number
      failures += 1
      retryTimer = window.setTimeout(open, wait)
    }
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') {
      window.clearTimeout(closeTimer)
      open()
    } else {
      window.clearTimeout(closeTimer)
      closeTimer = window.setTimeout(close, HIDDEN_CLOSE_MS)
    }
  }

  document.addEventListener('visibilitychange', onVisibility)
  open()
  return () => {
    stopped = true
    window.clearTimeout(closeTimer)
    window.clearTimeout(retryTimer)
    document.removeEventListener('visibilitychange', onVisibility)
    close()
  }
}
