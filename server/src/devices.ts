import { createHash } from 'node:crypto'

/*
 * The devices signed in to an account, as their owner sees them in Profile: a name from the browser's user
 * agent (browser · system, and whether it is a phone, tablet or computer), a public id (never the session's own
 * id, which is a hash of the cookie's token), and the network address with its end hidden.
 */

export type DeviceKind = 'phone' | 'tablet' | 'desktop'

export interface DeviceInfo {
  browser: string
  os: string
  kind: DeviceKind
}

/** The browser, system and kind of device from a user agent; "Other" for what is not recognised. */
export function deviceOf(userAgent: string): DeviceInfo {
  const ua = userAgent || ''
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows NT/.test(ua)
        ? 'Windows'
        : /CrOS/.test(ua)
          ? 'ChromeOS'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'macOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Other'
  // In-app browsers first (they also say Safari or Chrome), then the browsers that name another one too.
  const browser = /FBAN|FBAV|FB_IAB/.test(ua)
    ? 'Facebook'
    : /Instagram/.test(ua)
      ? 'Instagram'
      : /Edg\//.test(ua)
        ? 'Edge'
        : /OPR\/|Opera/.test(ua)
          ? 'Opera'
          : /SamsungBrowser/.test(ua)
            ? 'Samsung Internet'
            : /Firefox\/|FxiOS/.test(ua)
              ? 'Firefox'
              : /Chrome\/|CriOS/.test(ua)
                ? 'Chrome'
                : /Safari\//.test(ua)
                  ? 'Safari'
                  : 'Other'
  const kind: DeviceKind = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /Mobi|iPhone|iPod/.test(ua) ? 'phone' : 'desktop'
  return { browser, os, kind }
}

/** A device's public id: stable for the session, and nothing that leads back to its cookie. */
export function publicDeviceId(sessionId: string): string {
  return createHash('sha256').update(`device:${sessionId}`).digest('hex').slice(0, 16)
}

/** An address with its end hidden: 185.12.•.• or 2a02:4780:•. */
export function maskIp(ip: string | null): string {
  if (!ip) return ''
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip)
  if (v4) return `${v4[1]}.${v4[2]}.•.•`
  const parts = ip.split(':').filter(Boolean)
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}:•` : '•'
}
