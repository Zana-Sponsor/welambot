import { createHmac } from 'node:crypto'

/*
 * Meta's Graph API, as the API uses it: signing in (code → long-lived user token → the person and their
 * pages), keeping the app subscribed to each page's comments, reading a page's posts, and answering a
 * comment (a reply, a like, a private message). Instagram goes through the same host (graph.facebook.com)
 * with the token a business gives through Unified Login: its accounts, their posts and reels, replies,
 * likes and private messages. Tokens travel in the Authorization header with an appsecret_proof, never in a
 * logged address. Everything goes through `fetch`, so the tests swap in a fake Meta.
 */

export interface GraphSettings {
  appId: string
  appSecret: string
  /** Like 'v27.0'. */
  version: string
}

/** A refusal from Facebook, with its codes (190: the token no longer works; 4, 17, 32, 613: too many calls). */
export class GraphError extends Error {
  readonly status: number
  readonly code: number
  readonly subcode: number | null
  constructor(status: number, code: number, subcode: number | null, message: string) {
    super(message)
    this.name = 'GraphError'
    this.status = status
    this.code = code
    this.subcode = subcode
  }
  /** The token was revoked, expired or the password changed: the page must be connected again. */
  get tokenGone(): boolean {
    return this.code === 190 || this.code === 102
  }
  /** Worth trying again a little later (Facebook busy, or too many calls just now). */
  get transient(): boolean {
    return this.status >= 500 || [1, 2, 4, 17, 32, 341, 613].includes(this.code)
  }
}

export interface GraphPerson {
  id: string
  name: string
}

export interface GraphPage {
  id: string
  name: string
  /** The page's @name, when it has one. */
  username: string | null
  link: string | null
  accessToken: string
  /** What the person may do on the page (MODERATE to reply, MESSAGING for private messages, ...). */
  tasks: string[]
}

export interface GraphPost {
  /** `{page id}_{post id}`, the id comments' notifications carry too. */
  id: string
  message: string
  createdAt: string
  image: string | null
  link: string | null
  reel: boolean
}

/** A comment as Facebook has it now (pages_read_user_content). */
export interface GraphComment {
  /** Who wrote it (page-scoped id), when Facebook says. */
  fromId: string | null
  /** Whether the one private reply can still go (false: the person's settings block it, or one went already). */
  canReplyPrivately: boolean | null
}

/** An Instagram professional account a business shared with the app. */
export interface GraphInstagramAccount {
  id: string
  username: string
  /** The account's display name, when it has one. */
  name: string | null
}

/** What Meta says about a token (debug_token): whose app it is for, whether it works, what it may do. */
export interface GraphTokenInfo {
  appId: string | null
  valid: boolean
  scopes: string[]
}

/** A quick reply: a button under a message that sends `payload` back to the app when tapped (titles up to 20 characters). */
export interface QuickReply {
  title: string
  payload: string
}

/** A file Meta fetches from an address of ours (its Content-Type must say what it is: `audio/wav`). */
export interface Attachment {
  type: 'image' | 'audio'
  url: string
}

/** A button on a card: a postback, which comes back to the app as a `messaging_postbacks` event. */
export interface CardButton {
  title: string
  payload: string
}

/** One element of a generic template: a picture, a title and a line under it (80 characters each), up to 3 buttons. */
export interface Card {
  title: string
  subtitle: string
  imageUrl: string
  buttons: CardButton[]
}

/**
 * What one message carries: text, one attachment or a generic template (cards), each with optional quick replies.
 * The one private message Meta allows for a comment is one of these.
 */
export type PrivateMessage =
  | { text: string; quickReplies?: readonly QuickReply[] }
  | { attachment: Attachment; quickReplies?: readonly QuickReply[] }
  | { cards: readonly Card[]; quickReplies?: readonly QuickReply[] }

/**
 * A message in a conversation the person opened (Messenger lets the page answer for 24 hours after their last
 * message): its text, and buttons that bring back their payload when tapped.
 */
export interface ChatMessage {
  text: string
  buttons?: { title: string; payload: string }[]
}

/**
 * Messenger's and Instagram's limits for what a message carries, as the platform documents them: a message's
 * text (Messenger counts characters, Instagram bytes: meta.ts), up to 13 quick replies with titles of up to 20
 * characters, and a generic template of up to 10 cards with a title and a subtitle of up to 80 characters, up to
 * 3 buttons each (titles up to 20 characters). A message holds text or an attachment; quick replies ride on
 * either. Not read from Meta's pages at implementation time (they could not be opened from the build machine):
 * the real-page test (the owner's checklist) is where a refusal would show.
 */
export const CHAT_TEXT_MAX = 2000
export const QUICK_REPLIES_MAX = 13
export const CARDS_MAX = 10
export const CARD_BUTTONS_MAX = 3

export type MetaPlatform = 'facebook' | 'instagram'

export interface Graph {
  /** The authorization code from the sign-in dialog, for a short-lived user token. */
  exchangeCode(code: string, redirectUri: string): Promise<string>
  /** A short-lived user token for a long-lived one (about 60 days); the page tokens it gives do not expire. */
  longLived(userToken: string): Promise<string>
  me(userToken: string): Promise<GraphPerson>
  /** A person's profile picture (a Facebook CDN address valid for a while), asked with the app's own token; null for the default silhouette. */
  picture(personId: string): Promise<string | null>
  pages(userToken: string): Promise<GraphPage[]>
  /** The business portfolios the person manages (business_management), for Pages a business owns. */
  businesses(userToken: string): Promise<{ id: string; name: string }[]>
  /** Reads a comment before it is answered: its writer, and whether a private reply is possible. */
  comment(commentId: string, pageToken: string): Promise<GraphComment>
  /** Has the page send its comments (and `messages`: taps on a private message's button) to the app. */
  subscribePage(pageId: string, pageToken: string, fields: readonly string[]): Promise<void>
  /** Points the app's notifications for an object ('page', 'instagram') at `callbackUrl` (the app side of the webhook). */
  subscribeApp(callbackUrl: string, verifyToken: string, object: 'page' | 'instagram', fields: readonly string[]): Promise<void>
  posts(pageId: string, pageToken: string, limit: number): Promise<GraphPost[]>
  /**
   * A post's or reel's video file, to watch it in the app: Facebook's (or Instagram's) address for it, which works
   * for a while; null when it has no video.
   */
  video(postId: string, token: string, platform: MetaPlatform): Promise<string | null>
  /** Answers a comment in public; returns the new comment's id. */
  reply(commentId: string, pageToken: string, message: string): Promise<string>
  like(commentId: string, pageToken: string): Promise<void>
  /**
   * The one private message Meta allows for a comment (within 7 days of it), sent by the page (`senderId`: the
   * Facebook page's id, or the Instagram account's): text, an attachment or cards (Facebook; Instagram's is text),
   * each with quick replies. Returns the commenter's id in messages (page- or Instagram-scoped), when Meta says it.
   */
  privateReply(senderId: string, token: string, commentId: string, message: PrivateMessage): Promise<{ recipientId: string | null }>
  /** Pictures in one message (Facebook: up to 30, Instagram: up to 10), to someone who has just written (24 hours). */
  sendImages(platform: MetaPlatform, senderId: string, token: string, recipientId: string, urls: readonly string[]): Promise<void>
  /** One file (a picture, a voice note) by its address, with quick replies if any, to someone who wrote in the last 24 hours. */
  sendAttachment(platform: MetaPlatform, senderId: string, token: string, recipientId: string, attachment: Attachment, quickReplies?: readonly QuickReply[]): Promise<void>
  /** A text (with buttons) in Messenger (or Instagram), to someone who wrote to the page in the last 24 hours. */
  sendMessage(senderId: string, token: string, recipientId: string, message: ChatMessage, platform?: MetaPlatform): Promise<void>

  // Instagram, with the business's token (Unified Login)
  /** Whose app the token is for, whether it works and the permissions it carries. */
  tokenInfo(token: string): Promise<GraphTokenInfo>
  /** The business's integration user (the token's /me): its id and the client business's id. */
  integrationUser(token: string): Promise<{ id: string; businessId: string | null }>
  /** The Instagram accounts the business shared with the app. */
  instagramAccounts(token: string): Promise<GraphInstagramAccount[]>
  /** The account's profile picture (an Instagram CDN address valid for a while), or null. */
  instagramPicture(accountId: string, token: string): Promise<string | null>
  /** Has the account send its comments and messages to the app. */
  subscribeInstagram(accountId: string, token: string, fields: readonly string[]): Promise<void>
  instagramMedia(accountId: string, token: string, limit: number): Promise<GraphPost[]>
  /** Reads a comment before it is answered (still there; who wrote it). */
  instagramComment(commentId: string, token: string): Promise<GraphComment>
  /** Answers a comment in public; returns the new comment's id. */
  instagramReply(commentId: string, token: string, message: string): Promise<string>
  /** Likes a comment as the account (instagram_manage_engagement). */
  instagramLike(accountId: string, token: string, commentId: string): Promise<void>
}

export type Fetch = typeof fetch

const TIMEOUT_MS = 10_000

/** Proves the call comes from the app's server: HMAC-SHA256 of the token with the app secret. */
export const appSecretProof = (token: string, appSecret: string) => createHmac('sha256', appSecret).update(token).digest('hex')

interface RawError {
  error?: { message?: string; code?: number; error_subcode?: number }
}

/** The quick replies of a message as Meta takes them (at most 13). */
const quickBody = (list: readonly QuickReply[] | undefined) => {
  const quick = (list ?? []).slice(0, QUICK_REPLIES_MAX).map((reply) => ({ content_type: 'text', title: reply.title, payload: reply.payload }))
  return quick.length ? { quick_replies: quick } : {}
}

/**
 * A message as Meta's Send API takes it. Cards are a generic template: each has a title, a line, a picture and
 * up to 3 postback buttons; on Facebook the pictures are asked to be square (`image_aspect_ratio`), as photos of
 * goods are mostly square or upright and a 1.91:1 crop would cut them (an assumption to confirm on a real page).
 */
export function messageBody(message: PrivateMessage, platform: MetaPlatform): Record<string, unknown> {
  const quick = quickBody(message.quickReplies)
  if ('text' in message) return { text: message.text, ...quick }
  if ('attachment' in message) return { attachment: { type: message.attachment.type, payload: { url: message.attachment.url } }, ...quick }
  const elements = message.cards.slice(0, CARDS_MAX).map((card) => ({
    title: card.title,
    ...(card.subtitle ? { subtitle: card.subtitle } : {}),
    ...(card.imageUrl ? { image_url: card.imageUrl } : {}),
    ...(card.buttons.length ? { buttons: card.buttons.slice(0, CARD_BUTTONS_MAX).map((button) => ({ type: 'postback', title: button.title, payload: button.payload })) } : {}),
  }))
  return {
    attachment: { type: 'template', payload: { template_type: 'generic', ...(platform === 'facebook' ? { image_aspect_ratio: 'square' } : {}), elements } },
    ...quick,
  }
}

export function createGraph(settings: GraphSettings, doFetch: Fetch = fetch): Graph {
  const base = `https://graph.facebook.com/${settings.version}`

  async function call<T>(method: 'GET' | 'POST', path: string, options: { token?: string; query?: Record<string, string>; json?: unknown; form?: Record<string, string> } = {}): Promise<T> {
    const url = new URL(base + path)
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`
      url.searchParams.set('appsecret_proof', appSecretProof(options.token, settings.appSecret))
    }
    let body: string | undefined
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.json)
    } else if (options.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(options.form).toString()
    }
    let response: Response
    try {
      response = await doFetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (error) {
      // No answer at all (network, time-out): worth another try later.
      throw new GraphError(503, 2, null, `graph unreachable: ${error instanceof Error ? error.name : 'error'}`)
    }
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (!response.ok) {
      const raw = (data as RawError | null)?.error
      throw new GraphError(response.status, raw?.code ?? 0, raw?.error_subcode ?? null, (raw?.message ?? `graph ${response.status}`).slice(0, 300))
    }
    return data as T
  }

  const tokenOf = (data: { access_token?: unknown }) => {
    if (typeof data.access_token !== 'string' || !data.access_token) throw new GraphError(502, 0, null, 'no token in the answer')
    return data.access_token
  }

  return {
    // Both exchanges as Facebook documents them (GET, the secret in the query, straight to Facebook over
    // HTTPS); the address is never logged.
    async exchangeCode(code, redirectUri) {
      const data = await call<{ access_token?: string }>('GET', '/oauth/access_token', {
        query: { client_id: settings.appId, client_secret: settings.appSecret, redirect_uri: redirectUri, code },
      })
      return tokenOf(data)
    },

    async longLived(userToken) {
      const data = await call<{ access_token?: string }>('GET', '/oauth/access_token', {
        query: { grant_type: 'fb_exchange_token', client_id: settings.appId, client_secret: settings.appSecret, fb_exchange_token: userToken },
      })
      return tokenOf(data)
    },

    async picture(personId) {
      const data = await call<{ data?: { url?: string; is_silhouette?: boolean } }>('GET', `/${encodeURIComponent(personId)}/picture`, {
        token: `${settings.appId}|${settings.appSecret}`,
        query: { type: 'large', redirect: '0' },
      })
      const url = data.data?.url
      return url && /^https:\/\//.test(url) && !data.data?.is_silhouette ? url : null
    },
    async me(userToken) {
      const data = await call<{ id?: string; name?: string }>('GET', '/me', { token: userToken, query: { fields: 'id,name' } })
      if (typeof data.id !== 'string') throw new GraphError(502, 0, null, 'no id for the person')
      return { id: data.id, name: typeof data.name === 'string' ? data.name : '' }
    },

    async pages(userToken) {
      const pages: GraphPage[] = []
      let after: string | null = null
      // A person rarely runs more than a few pages; 4 pages of 100 is more than enough and stops a loop.
      for (let round = 0; round < 4; round++) {
        const query: Record<string, string> = { fields: 'id,name,username,link,access_token,tasks', limit: '100' }
        if (after) query.after = after
        const data = await call<{
          data?: { id?: string; name?: string; username?: string; link?: string; access_token?: string; tasks?: string[] }[]
          paging?: { cursors?: { after?: string }; next?: string }
        }>('GET', '/me/accounts', { token: userToken, query })
        for (const page of data.data ?? []) {
          if (typeof page.id !== 'string' || typeof page.access_token !== 'string') continue
          pages.push({
            id: page.id,
            name: typeof page.name === 'string' ? page.name : page.id,
            username: typeof page.username === 'string' ? page.username : null,
            link: typeof page.link === 'string' ? page.link : null,
            accessToken: page.access_token,
            tasks: Array.isArray(page.tasks) ? page.tasks.filter((task): task is string => typeof task === 'string') : [],
          })
        }
        after = data.paging?.next ? (data.paging.cursors?.after ?? null) : null
        if (!after) break
      }
      return pages
    },

    async businesses(userToken) {
      const data = await call<{ data?: { id?: string; name?: string }[] }>('GET', '/me/businesses', { token: userToken, query: { fields: 'id,name', limit: '25' } })
      return (data.data ?? []).flatMap((business) => (typeof business.id === 'string' ? [{ id: business.id, name: typeof business.name === 'string' ? business.name : '' }] : []))
    },

    async comment(commentId, pageToken) {
      const data = await call<{ from?: { id?: string }; can_reply_privately?: boolean }>('GET', `/${encodeURIComponent(commentId)}`, {
        token: pageToken,
        query: { fields: 'id,from,can_reply_privately' },
      })
      return {
        fromId: typeof data.from?.id === 'string' ? data.from.id : null,
        canReplyPrivately: typeof data.can_reply_privately === 'boolean' ? data.can_reply_privately : null,
      }
    },

    async subscribePage(pageId, pageToken, fields) {
      await call('POST', `/${encodeURIComponent(pageId)}/subscribed_apps`, { token: pageToken, form: { subscribed_fields: fields.join(',') } })
    },

    async subscribeApp(callbackUrl, verifyToken, object, fields) {
      // The app's own token: "{app id}|{app secret}" (sent in the body, as the app secret is in it).
      await call('POST', `/${encodeURIComponent(settings.appId)}/subscriptions`, {
        form: {
          object,
          callback_url: callbackUrl,
          fields: fields.join(','),
          include_values: 'true',
          verify_token: verifyToken,
          access_token: `${settings.appId}|${settings.appSecret}`,
        },
      })
    },

    async posts(pageId, pageToken, limit) {
      const data = await call<{
        data?: { id?: string; message?: string; created_time?: string; full_picture?: string; permalink_url?: string; status_type?: string }[]
      }>('GET', `/${encodeURIComponent(pageId)}/published_posts`, {
        token: pageToken,
        query: { fields: 'id,message,created_time,full_picture,permalink_url,status_type', limit: String(limit) },
      })
      const posts: GraphPost[] = []
      for (const post of data.data ?? []) {
        if (typeof post.id !== 'string') continue
        const link = typeof post.permalink_url === 'string' ? post.permalink_url : null
        posts.push({
          id: post.id,
          message: typeof post.message === 'string' ? post.message : '',
          createdAt: typeof post.created_time === 'string' ? post.created_time : new Date(0).toISOString(),
          image: typeof post.full_picture === 'string' ? post.full_picture : null,
          link,
          // Reels are posts whose link goes to /reel/.
          reel: Boolean(link && /\/reel\//.test(link)),
        })
      }
      return posts
    },

    async video(postId, token, platform) {
      const https = (value: unknown): string | null => (typeof value === 'string' && /^https:\/\//.test(value) ? value : null)
      if (platform === 'instagram') {
        // A video's (or a reel's) media_url is the file itself.
        const media = await call<{ media_type?: unknown; media_url?: unknown }>('GET', `/${encodeURIComponent(postId)}`, { token, query: { fields: 'media_type,media_url' } })
        return media.media_type === 'VIDEO' ? https(media.media_url) : null
      }
      // A Facebook post's attachment: a video's file is its media's source; failing that, the video it points at.
      const post = await call<{ attachments?: { data?: { media?: { source?: unknown }; target?: { id?: unknown } }[] } }>('GET', `/${encodeURIComponent(postId)}`, {
        token,
        query: { fields: 'attachments{media,type,target}' },
      })
      const first = post.attachments?.data?.[0]
      const source = https(first?.media?.source)
      if (source) return source
      const target = first?.target?.id
      if (typeof target !== 'string' || !/^\d{1,40}$/.test(target)) return null
      const video = await call<{ source?: unknown }>('GET', `/${encodeURIComponent(target)}`, { token, query: { fields: 'source' } })
      return https(video.source)
    },

    async reply(commentId, pageToken, message) {
      const data = await call<{ id?: string }>('POST', `/${encodeURIComponent(commentId)}/comments`, { token: pageToken, form: { message } })
      return typeof data.id === 'string' ? data.id : ''
    },

    async like(commentId, pageToken) {
      await call('POST', `/${encodeURIComponent(commentId)}/likes`, { token: pageToken })
    },

    async privateReply(senderId, token, commentId, message) {
      const body = { recipient: { comment_id: commentId }, message: messageBody(message, 'facebook') }
      const data = await call<{ recipient_id?: unknown }>('POST', `/${encodeURIComponent(senderId)}/messages`, { token, json: body })
      return { recipientId: typeof data?.recipient_id === 'string' && data.recipient_id ? data.recipient_id : null }
    },

    async sendImages(platform, senderId, token, recipientId, urls) {
      const image = (url: string) => ({ type: 'image', payload: { url } })
      // One picture is a message's `attachment`; several go together as `attachments` (one message either way).
      const message = urls.length === 1 ? { attachment: image(urls[0] as string) } : { attachments: urls.map(image) }
      await call('POST', `/${encodeURIComponent(senderId)}/messages`, {
        token,
        // Messenger asks what kind of message it is: an answer to the person's own message (they tapped the button).
        json: { recipient: { id: recipientId }, ...(platform === 'facebook' ? { messaging_type: 'RESPONSE' } : {}), message },
      })
    },

    async sendAttachment(platform, senderId, token, recipientId, attachment, quickReplies) {
      await call('POST', `/${encodeURIComponent(senderId)}/messages`, {
        token,
        json: { recipient: { id: recipientId }, ...(platform === 'facebook' ? { messaging_type: 'RESPONSE' } : {}), message: messageBody({ attachment, ...(quickReplies ? { quickReplies } : {}) }, platform) },
      })
    },

    async sendMessage(senderId, token, recipientId, message, platform = 'facebook') {
      const quick = (message.buttons ?? []).map((button) => ({ content_type: 'text', title: button.title, payload: button.payload })).slice(0, QUICK_REPLIES_MAX)
      await call('POST', `/${encodeURIComponent(senderId)}/messages`, {
        token,
        json: {
          recipient: { id: recipientId },
          ...(platform === 'facebook' ? { messaging_type: 'RESPONSE' } : {}),
          message: { text: [...message.text].slice(0, CHAT_TEXT_MAX).join(''), ...(quick.length ? { quick_replies: quick } : {}) },
        },
      })
    },

    // ---------------------------------------------------------------- Instagram
    async tokenInfo(token) {
      const data = await call<{ data?: { app_id?: unknown; is_valid?: unknown; scopes?: unknown } }>('GET', '/debug_token', {
        query: { input_token: token, access_token: `${settings.appId}|${settings.appSecret}` },
      })
      const info = data?.data ?? {}
      return {
        appId: typeof info.app_id === 'string' ? info.app_id : typeof info.app_id === 'number' ? String(info.app_id) : null,
        valid: info.is_valid === true,
        scopes: Array.isArray(info.scopes) ? info.scopes.filter((scope): scope is string => typeof scope === 'string') : [],
      }
    },

    async integrationUser(token) {
      const data = await call<{ id?: unknown; client_business_id?: unknown }>('GET', '/me', { token, query: { fields: 'id,client_business_id' } })
      if (typeof data.id !== 'string') throw new GraphError(502, 0, null, 'no id for the integration user')
      return { id: data.id, businessId: typeof data.client_business_id === 'string' ? data.client_business_id : null }
    },

    async instagramAccounts(token) {
      const accounts: GraphInstagramAccount[] = []
      let after: string | null = null
      // A business rarely shares more than a few accounts; 4 pages of 50 is plenty and stops a loop.
      for (let round = 0; round < 4; round++) {
        const query: Record<string, string> = { fields: 'id,username', limit: '50' }
        if (after) query.after = after
        const data = await call<{ data?: { id?: unknown; username?: unknown }[]; paging?: { cursors?: { after?: string }; next?: string } }>('GET', '/me/assigned_instagram_accounts', {
          token,
          query,
        })
        for (const account of data.data ?? []) {
          if (typeof account.id !== 'string' || !/^\d{3,40}$/.test(account.id)) continue
          accounts.push({ id: account.id, username: typeof account.username === 'string' ? account.username : '', name: null })
        }
        after = data.paging?.next ? (data.paging.cursors?.after ?? null) : null
        if (!after) break
      }
      // The display name comes from each account (not every edge gives it); an account that will not say keeps its username.
      for (const account of accounts) {
        try {
          const data = await call<{ name?: unknown; username?: unknown }>('GET', `/${encodeURIComponent(account.id)}`, { token, query: { fields: 'id,username,name' } })
          if (typeof data.name === 'string' && data.name.trim()) account.name = data.name.trim()
          if (!account.username && typeof data.username === 'string') account.username = data.username
        } catch (error) {
          if (error instanceof GraphError && (error.tokenGone || error.transient)) throw error
        }
      }
      return accounts
    },

    async instagramPicture(accountId, token) {
      const data = await call<{ profile_picture_url?: unknown }>('GET', `/${encodeURIComponent(accountId)}`, { token, query: { fields: 'profile_picture_url' } })
      const url = data.profile_picture_url
      return typeof url === 'string' && /^https:\/\//.test(url) ? url : null
    },

    async subscribeInstagram(accountId, token, fields) {
      await call('POST', `/${encodeURIComponent(accountId)}/subscribed_apps`, { token, form: { subscribed_fields: fields.join(',') } })
    },

    async instagramMedia(accountId, token, limit) {
      const data = await call<{
        data?: { id?: unknown; caption?: unknown; media_type?: unknown; media_product_type?: unknown; media_url?: unknown; thumbnail_url?: unknown; permalink?: unknown; timestamp?: unknown }[]
      }>('GET', `/${encodeURIComponent(accountId)}/media`, {
        token,
        query: { fields: 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp', limit: String(limit) },
      })
      const posts: GraphPost[] = []
      for (const media of data.data ?? []) {
        if (typeof media.id !== 'string' || !/^\d{3,40}$/.test(media.id)) continue
        const video = media.media_type === 'VIDEO'
        // A video's picture is its thumbnail; a photo or an album's is the media itself.
        const picture = video ? media.thumbnail_url : (media.media_url ?? media.thumbnail_url)
        posts.push({
          id: media.id,
          message: typeof media.caption === 'string' ? media.caption : '',
          createdAt: typeof media.timestamp === 'string' ? media.timestamp : new Date(0).toISOString(),
          image: typeof picture === 'string' && /^https:\/\//.test(picture) ? picture : null,
          link: typeof media.permalink === 'string' ? media.permalink : null,
          reel: media.media_product_type === 'REELS',
        })
      }
      return posts
    },

    async instagramComment(commentId, token) {
      const data = await call<{ from?: { id?: unknown } }>('GET', `/${encodeURIComponent(commentId)}`, { token, query: { fields: 'id,from' } })
      return { fromId: typeof data.from?.id === 'string' ? data.from.id : null, canReplyPrivately: null }
    },

    async instagramReply(commentId, token, message) {
      const data = await call<{ id?: string }>('POST', `/${encodeURIComponent(commentId)}/replies`, { token, form: { message } })
      return typeof data.id === 'string' ? data.id : ''
    },

    async instagramLike(accountId, token, commentId) {
      await call('POST', `/${encodeURIComponent(accountId)}/likes`, { token, json: { comment_id: commentId } })
    },
  }
}
