import { type FacebookConfig, instagramReady } from './config.ts'
import type { AppSettings, Page, PageLink, User } from './types.ts'

/*
 * Small, pure pieces shared by the Facebook and Instagram sides: an account's handle and address, what a
 * connection may do, the pictures' public addresses, the button's payload and Meta's text limits.
 */

/** What an Instagram account's Unified Login permissions allow. */
export const INSTAGRAM_SCOPES = {
  basic: 'instagram_basic',
  comments: 'instagram_manage_comments',
  messages: 'instagram_manage_messages',
  engagement: 'instagram_manage_engagement',
} as const

/** The webhook fields each kind of account is asked for: comments, and taps on a private message's button. */
export const PAGE_FIELDS = ['feed', 'messages'] as const
export const INSTAGRAM_FIELDS = ['comments', 'messages'] as const

/** The private message's button brings this back, then the offer's id (types.ts: ImageOffer). */
export const IMAGE_PAYLOAD_PREFIX = 'WB_IMG:'
/** An order form's button (+ the offer's id), and the answers its questions offer as buttons (+ the answer). */
export const ORDER_PAYLOAD_PREFIX = 'WB_ORD:'
export const ANSWER_PAYLOAD_PREFIX = 'WB_ANS:'

/** Meta's limit for a quick reply's words (longer ones are cut by Meta). */
export const BUTTON_MAX = 20

/** Instagram's limit for a message's text, in UTF-8 bytes (Kurdish and Arabic letters take two each). */
export const INSTAGRAM_TEXT_BYTES = 1000

export const instagramUrl = (username: string) => `https://www.instagram.com/${username}/`

/** An Instagram account's username, from its address (`https://www.instagram.com/{username}/`). */
export function instagramUsername(page: Pick<Page, 'url'>): string {
  return page.url?.match(/^https:\/\/www\.instagram\.com\/([A-Za-z0-9._]{1,30})\/?$/)?.[1] ?? ''
}

/** The handle the app shows and links with: a Facebook page's @name, an Instagram account's username. */
export function handleOf(page: Pick<Page, 'platform' | 'url'>): string {
  if (page.platform === 'instagram') return instagramUsername(page)
  return page.url?.match(/facebook\.com\/([A-Za-z0-9.]+)\/?$/)?.[1] ?? ''
}

/** Whether replies can go: Facebook needs MODERATE (or MANAGE) on the page, Instagram the comments permission. */
export function canReply(page: Pick<Page, 'platform'>, link: Pick<PageLink, 'tasks'> | null): boolean {
  if (!link) return false
  if (page.platform === 'instagram') return link.tasks.includes(INSTAGRAM_SCOPES.comments)
  return link.tasks.includes('MODERATE') || link.tasks.includes('MANAGE')
}

/** Whether comments can be liked: on Facebook with replies; on Instagram only with the engagement permission. */
export function canLike(page: Pick<Page, 'platform'>, link: Pick<PageLink, 'tasks'> | null): boolean {
  if (!link) return false
  if (page.platform === 'instagram') return link.tasks.includes(INSTAGRAM_SCOPES.engagement)
  return canReply(page, link)
}

/** Whether private messages can go (Facebook: the MESSAGING task; Instagram: the messages permission). */
export function canMessage(page: Pick<Page, 'platform'>, link: Pick<PageLink, 'tasks'> | null): boolean {
  if (!link) return false
  if (page.platform === 'instagram') return link.tasks.includes(INSTAGRAM_SCOPES.messages)
  return link.tasks.includes('MESSAGING') || link.tasks.includes('MANAGE')
}

/**
 * Whether an account is offered to connect Instagram: Instagram is set up, and an admin opened it to every
 * customer; a super admin, and an account with an Instagram account connected already (to connect it again),
 * always are.
 */
export function instagramOffered(user: Pick<User, 'role'>, settings: Pick<AppSettings, 'instagram'>, pages: readonly Pick<Page, 'platform'>[], facebook: FacebookConfig): boolean {
  if (!instagramReady(facebook)) return false
  return user.role === 'super_admin' || settings.instagram || pages.some((page) => page.platform === 'instagram')
}

/** A picture's public address (Meta fetches it from there when it delivers the message). */
export const mediaUrl = (apiUrl: string, id: string) => `${apiUrl}/v1/media/${id}`

/** A picture's id: 22 random base64url characters and its extension. */
export const MEDIA_ID = /^[A-Za-z0-9_-]{22}\.(jpg|png)$/

/** The text cut to at most `max` UTF-8 bytes, at a whole character, with "…" when cut. */
export function truncateBytes(text: string, max: number): string {
  if (Buffer.byteLength(text, 'utf8') <= max) return text
  const ellipsis = '…'
  let used = Buffer.byteLength(ellipsis, 'utf8')
  let out = ''
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (used + size > max) break
    out += char
    used += size
  }
  return out.trimEnd() + ellipsis
}

/** A picture's size and kind from its first bytes (JPEG or PNG), or null for anything else. */
export function imageInfo(bytes: Buffer): { type: 'image/jpeg' | 'image/png'; width: number; height: number } | null {
  // PNG: the signature, then the IHDR chunk with the width and height.
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a && bytes.toString('latin1', 12, 16) === 'IHDR') {
    return { type: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  // JPEG: SOI, then segments until a start-of-frame marker (SOF0–SOF15, not DHT, JPG or DAC), which holds the size.
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null
    const marker = bytes[offset + 1] as number
    // Fill bytes before a marker.
    if (marker === 0xff) {
      offset += 1
      continue
    }
    // Markers without a length.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const length = bytes.readUInt16BE(offset + 2)
    if (length < 2) return null
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      if (offset + 9 > bytes.length) return null
      return { type: 'image/jpeg', height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) }
    }
    // The image data starts (SOS) before any frame: not a picture we can read.
    if (marker === 0xda) return null
    offset += 2 + length
  }
  return null
}
