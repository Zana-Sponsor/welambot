import { createHmac } from 'node:crypto'

/*
 * Facebook's Graph API, as the API uses it: signing in (code → long-lived user token → the person and their
 * pages), keeping the app subscribed to each page's comments, reading a page's posts, and answering a
 * comment (a reply, a like, a private message). Tokens travel in the Authorization header with an
 * appsecret_proof, never in a logged address. Everything goes through `fetch`, so the tests swap in a fake
 * Facebook.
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
  /** Has the page send its comments to the app (the page side of the webhook). */
  subscribePage(pageId: string, pageToken: string): Promise<void>
  /** Points the app's page notifications at `callbackUrl` (the app side of the webhook). */
  subscribeApp(callbackUrl: string, verifyToken: string): Promise<void>
  posts(pageId: string, pageToken: string, limit: number): Promise<GraphPost[]>
  /** Answers a comment in public; returns the new comment's id. */
  reply(commentId: string, pageToken: string, message: string): Promise<string>
  like(commentId: string, pageToken: string): Promise<void>
  /** The one private message Facebook allows for a comment (within 7 days of it). */
  privateReply(pageId: string, pageToken: string, commentId: string, text: string): Promise<void>
}

export type Fetch = typeof fetch

const TIMEOUT_MS = 10_000

/** Proves the call comes from the app's server: HMAC-SHA256 of the token with the app secret. */
export const appSecretProof = (token: string, appSecret: string) => createHmac('sha256', appSecret).update(token).digest('hex')

interface RawError {
  error?: { message?: string; code?: number; error_subcode?: number }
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

    async subscribePage(pageId, pageToken) {
      await call('POST', `/${encodeURIComponent(pageId)}/subscribed_apps`, { token: pageToken, form: { subscribed_fields: 'feed' } })
    },

    async subscribeApp(callbackUrl, verifyToken) {
      // The app's own token: "{app id}|{app secret}" (sent in the body, as the app secret is in it).
      await call('POST', `/${encodeURIComponent(settings.appId)}/subscriptions`, {
        form: {
          object: 'page',
          callback_url: callbackUrl,
          fields: 'feed',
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

    async reply(commentId, pageToken, message) {
      const data = await call<{ id?: string }>('POST', `/${encodeURIComponent(commentId)}/comments`, { token: pageToken, form: { message } })
      return typeof data.id === 'string' ? data.id : ''
    },

    async like(commentId, pageToken) {
      await call('POST', `/${encodeURIComponent(commentId)}/likes`, { token: pageToken })
    },

    async privateReply(pageId, pageToken, commentId, text) {
      await call('POST', `/${encodeURIComponent(pageId)}/messages`, { token: pageToken, json: { recipient: { comment_id: commentId }, message: { text } } })
    },
  }
}
