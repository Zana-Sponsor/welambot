import { apiCall } from './api'
import { patchSession } from './store'

/*
 * Profile's account tools: the one WhatsApp number, the signed-in devices and the history of what was done on
 * each, and clearing cached data. Live they talk to the API (/v1/my/...); the demo keeps a few devices of its own.
 */

export interface Device {
  id: string
  current: boolean
  browser: string
  os: string
  kind: 'phone' | 'tablet' | 'desktop'
  /** The address with its end hidden (185.12.•.•). */
  ip: string
  createdAt: string
  lastSeenAt: string
}

export interface Activity {
  id: string
  at: string
  action: string
  /** The device it came from (its public id), when known. */
  device: string | null
}

/**
 * A WhatsApp number as E.164, or null (the server's rule, checked here first): spaces and dashes dropped, 00
 * becomes +, an Iraqi mobile written the local way (07XX XXX XXXX) gets +964, and Iraqi mobiles need all 10 digits.
 */
export function whatsappNumber(value: string): string | null {
  let n = value.trim().replace(/[\s().-]/g, '')
  if (n.startsWith('00')) n = `+${n.slice(2)}`
  if (/^07\d{9}$/.test(n)) n = `+964${n.slice(1)}`
  if (!/^\+[1-9]\d{7,14}$/.test(n)) return null
  if (n.startsWith('+964') && !/^\+9647\d{9}$/.test(n)) return null
  return n
}

/** +964 750 123 4567 for Iraqi mobiles; other numbers as saved. */
export function formatPhone(phone: string): string {
  const iraq = /^\+964(\d{3})(\d{3})(\d{4})$/.exec(phone)
  return iraq ? `+964 ${iraq[1]} ${iraq[2]} ${iraq[3]}` : phone
}

// ---------------------------------------------------------------- the demo's own devices and history
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
let demoDevices: Device[] = [
  { id: 'd1', current: true, browser: 'Chrome', os: 'Android', kind: 'phone', ip: '185.12.•.•', createdAt: minutesAgo(3 * 1440), lastSeenAt: minutesAgo(0) },
  { id: 'd2', current: false, browser: 'Safari', os: 'iOS', kind: 'phone', ip: '37.236.•.•', createdAt: minutesAgo(9 * 1440), lastSeenAt: minutesAgo(125) },
  { id: 'd3', current: false, browser: 'Edge', os: 'Windows', kind: 'desktop', ip: '5.62.•.•', createdAt: minutesAgo(20 * 1440), lastSeenAt: minutesAgo(1530) },
]
let demoActivity: Activity[] = [
  { id: 'e1', at: minutesAgo(12), action: 'post.changed', device: 'd1' },
  { id: 'e2', at: minutesAgo(130), action: 'auth.login', device: 'd2' },
  { id: 'e3', at: minutesAgo(1540), action: 'template.created', device: 'd3' },
  { id: 'e4', at: minutesAgo(3 * 1440), action: 'auth.login', device: 'd1' },
  { id: 'e5', at: minutesAgo(7 * 1440 + 30), action: 'order.created', device: 'd3' },
]
const record = (action: string) => {
  demoActivity = [{ id: `e${Date.now().toString(36)}`, at: new Date().toISOString(), action, device: 'd1' }, ...demoActivity]
}

export async function loadDevices(): Promise<Device[]> {
  if (__LIVE__) return (await apiCall<{ devices: Device[] }>('/v1/my/devices')).devices
  return demoDevices.map((device) => (device.current ? { ...device, lastSeenAt: new Date().toISOString() } : device))
}

export async function loadActivity(): Promise<Activity[]> {
  if (__LIVE__) return (await apiCall<{ activity: Activity[] }>('/v1/my/activity')).activity
  return demoActivity
}

/** Signs one other device out (this one signs out from the account card). */
export async function signOutDevice(id: string): Promise<void> {
  if (__LIVE__) {
    await apiCall(`/v1/my/devices/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return
  }
  demoDevices = demoDevices.filter((device) => device.id !== id || device.current)
  record('device.signed_out')
}

/** Signs every other device out; how many were. */
export async function signOutOthers(): Promise<number> {
  if (__LIVE__) return (await apiCall<{ ended: number }>('/v1/my/devices/sign-out-others', { method: 'POST' })).ended
  const ended = demoDevices.filter((device) => !device.current).length
  demoDevices = demoDevices.filter((device) => device.current)
  record('devices.signed_out_others')
  return ended
}

/** Saves the account's one WhatsApp number (a new one replaces it); the number as kept. */
export async function savePhone(value: string): Promise<string> {
  const phone = whatsappNumber(value)
  if (!phone) throw new Error('invalid')
  const saved = __LIVE__ ? (await apiCall<{ phone: string }>('/v1/my/phone', { method: 'PUT', body: { phone } })).phone : phone
  if (!__LIVE__) record('account.phone_set')
  patchSession({ phone: saved })
  return saved
}

export async function removePhone(): Promise<void> {
  if (__LIVE__) await apiCall('/v1/my/phone', { method: 'DELETE' })
  else record('account.phone_removed')
  patchSession({ phone: null })
}

/** What clearing the cache removes: copies the app keeps to start faster. Settings, the sign-in and data stay. */
const CACHED_KEYS = ['welambot.packages.v1']

/**
 * Clears the app's cached data safely, then reloads: the stored package prices, any Cache Storage, and the
 * browser's HTTP cache for this site and the API (Clear-Site-Data: "cache"). The language and theme, the
 * sign-in (a cookie), the chosen page and what was read stay as they are.
 */
export async function clearCache(): Promise<void> {
  for (const key of CACHED_KEYS) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Private mode: nothing was kept.
    }
  }
  try {
    if ('caches' in window) for (const name of await caches.keys()) await caches.delete(name)
  } catch {
    // Not available here.
  }
  await fetch('/cache-reset.txt', { cache: 'no-store' }).catch(() => undefined)
  if (__LIVE__) await apiCall('/v1/my/cache-reset', { method: 'POST' }).catch(() => undefined)
  window.location.reload()
}
