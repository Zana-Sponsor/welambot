import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { FacebookConfig } from './config.ts'

/*
 * Small, pure pieces of the Facebook work, kept apart so each is tested on its own: sealing page tokens
 * before they are stored, checking that a notification or a callback really comes from Facebook, the
 * sign-in dialog's address, and where a visitor may be sent back to.
 */

/** What sign-in asks for when no Login for Business configuration is set. */
export const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_read_user_content',
  'pages_manage_metadata',
  'pages_manage_engagement',
  'pages_messaging',
  'business_management',
] as const

/** The redirect address registered with Facebook (Valid OAuth Redirect URIs). */
export const callbackUrl = (facebook: FacebookConfig) => `${facebook.apiUrl}/v1/auth/facebook/callback`
export const webhookUrl = (facebook: FacebookConfig) => `${facebook.apiUrl}/v1/facebook/webhook`

/** The sign-in dialog, with Login for Business when a configuration is set. */
export function dialogUrl(facebook: FacebookConfig, state: string): string {
  const url = new URL(`https://www.facebook.com/${facebook.graphVersion}/dialog/oauth`)
  url.searchParams.set('client_id', facebook.appId)
  url.searchParams.set('redirect_uri', callbackUrl(facebook))
  url.searchParams.set('state', state)
  url.searchParams.set('response_type', 'code')
  if (facebook.configId) {
    url.searchParams.set('config_id', facebook.configId)
    url.searchParams.set('override_default_response_type', 'true')
  } else {
    url.searchParams.set('scope', SCOPES.join(','))
  }
  return url.toString()
}

/**
 * Connecting Instagram accounts: Meta's Unified Login with its configuration (what it asks for lives there, so
 * no scope here). `prompt=login` offers both ways in, Instagram's and Facebook's (an account linked to a
 * Facebook page is chosen either way). It returns to the same callback as sign-in; the state cookie says which.
 */
export function instagramDialogUrl(facebook: FacebookConfig, state: string): string {
  const url = new URL(`https://www.facebook.com/${facebook.graphVersion}/dialog/oauth`)
  url.searchParams.set('client_id', facebook.appId)
  url.searchParams.set('config_id', facebook.igConfigId)
  url.searchParams.set('redirect_uri', callbackUrl(facebook))
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('override_default_response_type', 'true')
  url.searchParams.set('prompt', 'login')
  url.searchParams.set('state', state)
  return url.toString()
}

/** The token Facebook repeats when it checks the webhook address; derived, so it needs no secret of its own. */
export const verifyToken = (facebook: FacebookConfig) => createHmac('sha256', facebook.appSecret).update('welambot webhook verify').digest('hex').slice(0, 40)

// ------------------------------------------------------------------ page tokens at rest

const SEAL_VERSION = 'v1'

/** AES-256-GCM: `v1.` + base64url(iv | tag | ciphertext). The key never leaves the server. */
export function sealToken(key: Buffer, token: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return `${SEAL_VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url')}`
}

/** The token, or null when it was sealed with another key or changed. */
export function openToken(key: Buffer, sealed: string): string | null {
  const [version, body] = sealed.split('.')
  if (version !== SEAL_VERSION || !body) return null
  const raw = Buffer.from(body, 'base64url')
  if (raw.length < 29) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ is it really Facebook?

/** Checks X-Hub-Signature-256 ("sha256=" + HMAC-SHA256 of the raw body with the app secret). */
export function validSignature(appSecret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith('sha256=')) return false
  const given = Buffer.from(header.slice(7), 'hex')
  const expected = createHmac('sha256', appSecret).update(rawBody).digest()
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** A signed_request (deauthorize, data deletion): its payload when the signature is right, otherwise null. */
export function parseSignedRequest(appSecret: string, signedRequest: string): Record<string, unknown> | null {
  const [signature, payload] = signedRequest.split('.')
  if (!signature || !payload) return null
  const given = Buffer.from(signature, 'base64url')
  const expected = createHmac('sha256', appSecret).update(payload).digest()
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const record = data as Record<string, unknown>
    if (typeof record.algorithm !== 'string' || record.algorithm.toUpperCase() !== 'HMAC-SHA256') return null
    return record
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ where sign-in returns

/** Only a path on the site itself ("/home", "/plans?package=pro"); anything else becomes "/home". */
export function safeNext(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 200) return '/home'
  if (!/^\/(?![/\\])[A-Za-z0-9\-._~/?=&%]*$/.test(raw)) return '/home'
  return raw
}

/** What a trip to Meta's dialog was for: signing in, or connecting Instagram accounts for the account `userId`. */
export type StateKind = { kind: 'signin' } | { kind: 'instagram'; userId: string }

/**
 * The state cookie: a random value for this trip, where to return, and what it is for (all read back at the
 * callback). `{state}.{next}` signs in (as cookies made before Instagram did); `.ig.{user id}` connects Instagram.
 */
export function stateCookieValue(state: string, next: string, purpose: StateKind = { kind: 'signin' }): string {
  const base = `${state}.${Buffer.from(next, 'utf8').toString('base64url')}`
  return purpose.kind === 'instagram' ? `${base}.ig.${purpose.userId}` : base
}

export function readStateCookie(value: string | undefined): ({ state: string; next: string } & StateKind) | null {
  if (!value) return null
  const [state, next, kind, userId] = value.split('.')
  if (!state || !/^[A-Za-z0-9_-]{32,64}$/.test(state)) return null
  const where = { state, next: safeNext(next ? Buffer.from(next, 'base64url').toString('utf8') : '/home') }
  if (kind === undefined) return { ...where, kind: 'signin' }
  if (kind === 'ig' && userId && /^[A-Za-z0-9_-]{3,64}$/.test(userId)) return { ...where, kind: 'instagram', userId }
  return null
}

export const sameText = (a: string, b: string) => {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** The page's picture: Facebook's own address for it, which stays the same (it redirects to the image). */
export const pagePicture = (facebook: FacebookConfig, externalId: string) => `https://graph.facebook.com/${facebook.graphVersion}/${encodeURIComponent(externalId)}/picture?type=square&width=128&height=128`
