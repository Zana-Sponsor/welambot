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

/**
 * A WhatsApp number as E.164 (+ and 8 to 15 digits), or null when it is not one. Spaces, dashes and brackets
 * are dropped; 00 becomes +; an Iraqi mobile written the local way (07XX XXX XXXX) gets +964. Iraqi mobiles
 * must have their full 10 digits after +964 (7 and 9 more).
 */
export function whatsappNumber(value: string): string | null {
  let n = value.trim().replace(/[\s().-]/g, '')
  if (n.startsWith('00')) n = `+${n.slice(2)}`
  if (/^07\d{9}$/.test(n)) n = `+964${n.slice(1)}`
  if (!/^\+[1-9]\d{7,14}$/.test(n)) return null
  if (n.startsWith('+964') && !/^\+9647\d{9}$/.test(n)) return null
  return n
}
