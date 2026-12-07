import { useSyncExternalStore } from 'react'
import type { Lang } from '../i18n'
import { apiCall } from './api'

/*
 * Notifications on this device for the page's plan: when it becomes active, 5 days before it ends, and when it
 * ends (Web Push). The bell's switch turns them on (the browser asks first) or off. Live, the browser's
 * subscription goes to the API, which ties it to this device's sign-in and words each notification in the app's
 * language; the service worker (public/sw.js) shows what comes, and a tap opens its page's screen. On an iPhone
 * the browser offers them only to Welambot added to the Home Screen. Signing out turns them off here.
 *
 * The demo (QA builds) has no server to send them: its switch only keeps its place on this device.
 */

/** Unsupported: no switch. Install: an iPhone's Safari (add to Home Screen first). Blocked: refused in the browser. */
export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on'
export type PushResult = 'on' | 'blocked' | 'dismissed' | 'failed'

const DEMO_KEY = 'welambot.demo.push'

const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window

/** An iPhone or iPad in its browser (not added to the Home Screen), where notifications are not offered. */
function iosBrowser(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  return ios && !installed
}

function demoOn(): boolean {
  try {
    return window.localStorage.getItem(DEMO_KEY) === 'on'
  } catch {
    return false
  }
}

function startState(): PushState {
  if (typeof window === 'undefined') return 'unsupported'
  if (!__LIVE__) return demoOn() ? 'on' : 'off'
  if (!supported()) return iosBrowser() ? 'install' : 'unsupported'
  // Known once this browser's subscription is checked (syncPush).
  return Notification.permission === 'denied' ? 'blocked' : 'off'
}

let state: PushState = startState()
const listeners = new Set<() => void>()
function set(next: PushState) {
  if (next === state) return
  state = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The switch's state, kept in step with the browser. */
export function usePushState(): PushState {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

/** The service worker, registered once and active (a subscription needs an active one). */
let registration: Promise<ServiceWorkerRegistration> | null = null
const worker = async (): Promise<ServiceWorkerRegistration> => {
  if (!registration) {
    const registering = navigator.serviceWorker.register('/sw.js')
    registering.catch(() => {
      if (registration === registering) registration = null
    })
    registration = registering
  }
  await registration
  return navigator.serviceWorker.ready
}

/** The server's public key, asked once (before a tap needs it: an iPhone allows a subscription only right after it). */
let serverKey: Promise<string> | null = null
const publicKey = () => {
  if (!serverKey) {
    const asking = apiCall<{ publicKey: string }>('/v1/push/key').then((answer) => answer.publicKey)
    asking.catch(() => {
      if (serverKey === asking) serverKey = null
    })
    serverKey = asking
  }
  return serverKey
}

const bytes = (base64url: string) => {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='))
  return Uint8Array.from(text, (char) => char.charCodeAt(0))
}
const sameKey = (key: ArrayBuffer | null, base64url: string) => {
  if (!key) return false
  const a = new Uint8Array(key)
  const b = bytes(base64url)
  return a.length === b.length && a.every((value, index) => value === b[index])
}

async function tell(subscription: PushSubscription, lang: Lang) {
  const { endpoint, keys } = subscription.toJSON()
  await apiCall('/v1/my/push', { method: 'PUT', body: { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth }, lang } })
}

/**
 * Live, signed in: the service worker in place, and a subscription this browser already has told to the server
 * again (this sign-in, the app's language now); one made with a key the server no longer has is made again.
 */
export async function syncPush(lang: Lang): Promise<void> {
  if (!__LIVE__ || !supported()) return
  try {
    const ready = await worker()
    void publicKey().catch(() => undefined)
    if (Notification.permission !== 'granted') {
      set(Notification.permission === 'denied' ? 'blocked' : 'off')
      return
    }
    let subscription = await ready.pushManager.getSubscription()
    if (!subscription) {
      set('off')
      return
    }
    const key = await publicKey()
    if (!sameKey(subscription.options.applicationServerKey, key)) {
      await subscription.unsubscribe()
      subscription = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
    }
    await tell(subscription, lang)
    set('on')
  } catch {
    // Nothing to say: the switch shows what is known, and the next start tries again.
  }
}

/** The switch turned on: the browser asks (first, still within the tap), then this browser subscribes. */
export async function turnPushOn(lang: Lang): Promise<PushResult> {
  if (!__LIVE__) {
    try {
      window.localStorage.setItem(DEMO_KEY, 'on')
    } catch {
      // Private mode: the switch still turns.
    }
    set('on')
    return 'on'
  }
  if (!supported()) return 'failed'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    set(permission === 'denied' ? 'blocked' : 'off')
    return permission === 'denied' ? 'blocked' : 'dismissed'
  }
  try {
    const ready = await worker()
    const key = await publicKey()
    const existing = await ready.pushManager.getSubscription()
    if (existing && !sameKey(existing.options.applicationServerKey, key)) await existing.unsubscribe()
    const subscription = existing && sameKey(existing.options.applicationServerKey, key) ? existing : await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
    await tell(subscription, lang)
    set('on')
    return 'on'
  } catch {
    set('off')
    return 'failed'
  }
}

/** Off on this device: the server forgets it and the browser unsubscribes (also on signing out). */
export async function turnPushOff(): Promise<void> {
  if (!__LIVE__) {
    try {
      window.localStorage.removeItem(DEMO_KEY)
    } catch {
      // Private mode.
    }
    set('off')
    return
  }
  if (!supported()) return
  try {
    const ready = await worker()
    const subscription = await ready.pushManager.getSubscription()
    if (subscription) {
      await apiCall('/v1/my/push', { method: 'DELETE', body: { endpoint: subscription.endpoint }, timeout: 5000 }).catch(() => undefined)
      await subscription.unsubscribe()
    }
  } catch {
    // The browser keeps it; the server sends nothing once this device has signed out.
  } finally {
    set(Notification.permission === 'denied' ? 'blocked' : 'off')
  }
}

/** A notification tapped while the app is open: where to (its screen) and which page. Returns the way to stop listening. */
export function onPushOpen(open: (target: { url: string; page: string | null }) => void): () => void {
  if (!__LIVE__ || !supported()) return () => undefined
  const listen = (event: MessageEvent) => {
    const data = event.data as { type?: string; url?: unknown; page?: unknown } | null
    if (data?.type !== 'welambot:open' || typeof data.url !== 'string' || !data.url.startsWith('/')) return
    open({ url: data.url, page: typeof data.page === 'string' ? data.page : null })
  }
  navigator.serviceWorker.addEventListener('message', listen)
  return () => navigator.serviceWorker.removeEventListener('message', listen)
}

// Live: Chrome's own "install this app" bar stays away (the app does not offer installing; a person still can, from
// the browser's menu, as an iPhone needs for notifications).
if (__LIVE__ && typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (event) => event.preventDefault())
