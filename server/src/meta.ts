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

/**
 * The webhook fields each kind of account is asked for: comments, taps on a quick reply (`messages`) and taps on
 * a card's button (`messaging_postbacks`: a generic template's buttons send those, not messages).
 */
export const PAGE_FIELDS = ['feed', 'messages', 'messaging_postbacks'] as const
export const INSTAGRAM_FIELDS = ['comments', 'messages', 'messaging_postbacks'] as const
/** The field every connection has had since taps came (a page or account that lacks `messaging_postbacks` is subscribed again). */
export const POSTBACK_FIELD = 'messaging_postbacks'
/** Messenger and Instagram let a page write to a person for this long after the person's last message. */
export const CONVERSATION_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * Buttons of a private reply bring these back, then the offer's id (types.ts: ReplyOffer):
 * - `WB_MORE:<offer>`: the buyer's first tap; the other blocks go (once per offer).
 * - `WB_PICS:<offer>:<product>`: that product's other pictures.
 * - `WB_BUY:<offer>:<product>`: the order form for that product (Facebook).
 * - `WB_IMG:<offer>`: made before blocks (its offer holds pictures only); still answered.
 */
export const MORE_PAYLOAD_PREFIX = 'WB_MORE:'
export const PICTURES_PAYLOAD_PREFIX = 'WB_PICS:'
export const BUY_PAYLOAD_PREFIX = 'WB_BUY:'
export const IMAGE_PAYLOAD_PREFIX = 'WB_IMG:'
/** An order form's button (+ the offer's id), and the answers its questions offer as buttons (+ the answer). */
export const ORDER_PAYLOAD_PREFIX = 'WB_ORD:'
export const ANSWER_PAYLOAD_PREFIX = 'WB_ANS:'
/** An offer's id, and a product's. */
export const OFFER_ID = /^io_[0-9a-f]{24}$/
export const PRODUCT_ID = /^pr_[0-9a-f]{8}$/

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

/** A picture's id: 22 random base64url characters and its extension; a voice recording's ends in `.wav`. */
export const IMAGE_ID = /^[A-Za-z0-9_-]{22}\.(jpg|png)$/
export const VOICE_ID = /^[A-Za-z0-9_-]{22}\.wav$/
export const MEDIA_ID = /^[A-Za-z0-9_-]{22}\.(jpg|png|wav)$/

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

/** The longest voice recording (seconds) and the largest file (bytes) a template may carry. */
export const VOICE_SECONDS_MAX = 120
export const VOICE_BYTES_MAX = 6 * 1024 * 1024
/** The shortest a recording may be (seconds): a tap on the microphone that caught nothing is not a message. */
export const VOICE_SECONDS_MIN = 0.5
/** The highest sample rate the app's encoder writes (22.05 kHz, mono, 16 bits: about 2.6 MB a minute). */
export const VOICE_RATE_MAX = 22_050

/**
 * A voice recording's length and kind from its header: a WAV file of plain 16-bit PCM, one channel, at most
 * 22,050 Hz, whose data chunk lies whole inside the file. Returns null for anything else (another format, a
 * stereo file, a cut-off one, a chunk that claims more bytes than there are). The length comes from the data
 * chunk's size, never from anything the sender says.
 */
export function wavInfo(bytes: Buffer): { rate: number; seconds: number } | null {
  if (bytes.length < 44 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WAVE') return null
  let rate = 0
  let byteRate = 0
  let format = false
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('latin1', offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const body = offset + 8
    if (id === 'fmt ') {
      if (size < 16 || body + size > bytes.length) return null
      const tag = bytes.readUInt16LE(body)
      const channels = bytes.readUInt16LE(body + 2)
      rate = bytes.readUInt32LE(body + 4)
      byteRate = bytes.readUInt32LE(body + 8)
      const align = bytes.readUInt16LE(body + 12)
      const bits = bytes.readUInt16LE(body + 14)
      // Plain PCM, mono, 16 bits, and a header that agrees with itself.
      if (tag !== 1 || channels !== 1 || bits !== 16 || rate < 8000 || rate > VOICE_RATE_MAX || align !== 2 || byteRate !== rate * 2) return null
      format = true
    } else if (id === 'data') {
      // The format chunk comes first, and the data lies whole inside the file.
      if (!format || size === 0 || size % 2 !== 0 || body + size > bytes.length) return null
      return { rate, seconds: size / byteRate }
    }
    // Chunks are padded to an even size.
    offset = body + size + (size % 2)
  }
  return null
}
