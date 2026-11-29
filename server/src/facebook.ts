import { randomBytes } from 'node:crypto'
import { facebookReady } from './config.ts'
import {
  callbackUrl,
  dialogUrl,
  openToken,
  parseSignedRequest,
  readStateCookie,
  safeNext,
  sameText,
  sealToken,
  stateCookieValue,
  validSignature,
  verifyToken,
  webhookUrl,
} from './fbkit.ts'
import { GraphError, type GraphPage, type GraphPerson } from './graph.ts'
import { HttpError, parseCookies, RateLimiter, readForm, readRaw, redirect, stateCookie } from './http.ts'
import { type Context, header, iso, KeyedLock, type Kit, MINUTE } from './kit.ts'
import { grantPlan } from './plans.ts'
import { newId } from './security.ts'
import { commentsIn } from './replies.ts'
import type { Page, PageLink, User } from './types.ts'

/*
 * Facebook's side of Welambot:
 *
 *   - Sign-in: /v1/auth/facebook/start sends the visitor to Facebook's dialog (Login for Business) with a
 *     random state kept in a short cookie; Facebook sends them back to /callback with a code, which becomes
 *     a long-lived token, the person (their account here, made the first time) and their pages. Each page
 *     is kept with its page token sealed, is asked to send its comments to the app, and a page new to
 *     Welambot gets the free month. Then the session cookie, and back to the site.
 *   - The webhook: Facebook checks the address once (GET), then posts each change signed with the app
 *     secret (POST); new comments become reply jobs (replies.ts).
 *   - Facebook's two callbacks: someone removed the app (deauthorize), or asked for their data to be
 *     deleted (data deletion).
 *
 * Nothing here works until the app secret and the token key are set; until then sign-in returns to the
 * site with "facebook_unavailable" and the webhook answers 503.
 */

const STATE_COOKIE = 'wb_fb_state'
const STATE_MAX_AGE_S = 10 * 60
const WEBHOOK_LIMIT = 1024 * 1024
const FORM_LIMIT = 8 * 1024

export interface FacebookApi {
  /** Points the app's page notifications at the webhook (done at start, and from the admin console). */
  subscribeApp(): Promise<{ ok: boolean; at: Date; error: string | null }>
}

export function facebookRoutes(kit: Kit): FacebookApi {
  const { store, config, route, event, audit } = kit
  const facebook = config.facebook
  const starts = new RateLimiter(30, 15 * MINUTE)
  const webhookHits = new RateLimiter(6000, MINUTE)
  const pageLock = new KeyedLock()

  const toSite = (path: string) => `${facebook.siteUrl}${path}`
  const failed = (code: string, cookies?: string[]) => redirect(toSite(`/login?error=${encodeURIComponent(code)}`), cookies)
  const clearState = stateCookie(STATE_COOKIE, '', 0, config.cookieSecure)

  // ------------------------------------------------------------------ sign-in
  route('GET', '/v1/auth/facebook/start', 'optional', async (context) => {
    const next = safeNext(context.url.searchParams.get('next'))
    if (!facebookReady(facebook) || !kit.graph) return failed('facebook_unavailable')
    if (!starts.hit(context.ip).ok) return failed('too_many_requests')
    const state = randomBytes(24).toString('base64url')
    const cookie = stateCookie(STATE_COOKIE, stateCookieValue(state, next), STATE_MAX_AGE_S, config.cookieSecure)
    return redirect(dialogUrl(facebook, state), [cookie])
  })

  route('GET', '/v1/auth/facebook/callback', 'optional', async (context) => {
    const params = context.url.searchParams
    const saved = readStateCookie(parseCookies(header(context.request, 'cookie')).get(STATE_COOKIE))
    const state = params.get('state') ?? ''
    // The state proves this answer belongs to a sign-in started on this browser (no one else's code).
    if (!saved || !state || !sameText(saved.state, state)) {
      event(context, 'security', 'facebook.bad_state', { status: 400 })
      return failed('facebook_state', [clearState])
    }
    if (params.get('error')) return failed('facebook_cancelled', [clearState])
    const code = params.get('code')
    const graph = kit.graph
    if (!code || !graph || !facebookReady(facebook)) return failed('facebook_unavailable', [clearState])

    let person: GraphPerson
    let pages: GraphPage[]
    let businesses: { id: string; name: string }[]
    try {
      const shortToken = await graph.exchangeCode(code, callbackUrl(facebook))
      const userToken = await graph.longLived(shortToken).catch(() => shortToken)
      ;[person, pages, businesses] = await Promise.all([
        graph.me(userToken),
        graph.pages(userToken),
        // The person's business portfolios, for Pages a business owns (business_management); not needed to go on.
        graph.businesses(userToken).catch(() => []),
      ])
    } catch (error) {
      const graphError = error instanceof GraphError ? error : null
      context.log.warn('facebook.signin_failed', { code: graphError?.code, subcode: graphError?.subcode, message: graphError?.message })
      event(context, 'error', 'facebook.signin_failed', { status: 502, message: graphError?.message ?? String(error), details: { code: graphError?.code ?? null } })
      return failed('facebook_failed', [clearState])
    }

    // The account: found by the Facebook id, made the first time.
    let user = await store.findUserByFacebookId(person.id)
    if (user && user.status !== 'active') return failed('suspended', [clearState])
    if (!user || user.role !== 'super_admin') {
      const settings = await kit.appSettings()
      if (!settings.open) return failed('app_closed', [clearState])
    }
    if (!user) {
      user = {
        id: newId('usr'),
        email: null,
        name: person.name.slice(0, 120) || 'Facebook',
        role: 'user',
        status: 'active',
        passwordHash: null,
        facebookId: person.id,
        phone: null,
        createdAt: context.now,
        updatedAt: context.now,
        lastLoginAt: context.now,
      }
      await store.createUser(user)
      event(context, 'activity', 'account.created', { userId: user.id, details: { via: 'facebook' } })
    } else {
      user = (await store.updateUser(user.id, { lastLoginAt: context.now, ...(person.name && person.name !== user.name ? { name: person.name.slice(0, 120) } : {}) }, context.now)) ?? user
    }

    const connected = await connectPages(context, user, person.id, pages)
    // The session first, so the sign-in is recorded against the device it made.
    const cookie = await kit.startSession(context, user)
    event(context, 'activity', 'auth.login', { userId: user.id, details: { via: 'facebook', pages: connected.length, businesses: businesses.length } })
    return redirect(toSite(saved.next), [cookie, clearState])
  })

  /** Keeps each page: made the first time (with the free month), its name and token brought up to date. */
  async function connectPages(context: Context, user: User, facebookUserId: string, pages: GraphPage[]): Promise<Page[]> {
    const graph = kit.graph
    const key = facebook.tokenKey
    if (!graph || !key) return []
    const connected: Page[] = []
    const freePackage = await store.findPackage('free')
    for (const fbPage of pages) {
      const page = await pageLock.run(`facebook:${fbPage.id}`, async () => {
        const url = fbPage.link ?? (fbPage.username ? `https://www.facebook.com/${fbPage.username}` : `https://www.facebook.com/${fbPage.id}`)
        let found = await store.findPageByExternalId('facebook', fbPage.id)
        if (found && found.ownerId !== user.id) {
          // Another Welambot account connected it first (both people run the page): it stays theirs.
          event(context, 'activity', 'page.owned_elsewhere', { userId: user.id, details: { pageId: found.id } })
          return null
        }
        if (!found) {
          found = {
            id: newId('pg'),
            ownerId: user.id,
            platform: 'facebook',
            externalId: fbPage.id,
            name: fbPage.name.slice(0, 200),
            url,
            status: 'active',
            plan:
              freePackage && freePackage.months > 0
                ? grantPlan(null, { pkg: freePackage, months: freePackage.months, source: 'free', orderId: null, now: context.now })
                : null,
            createdAt: context.now,
            updatedAt: context.now,
          }
          await store.createPage(found)
          event(context, 'activity', 'page.connected', { userId: user.id, details: { pageId: found.id, free: Boolean(found.plan) } })
        } else if (found.name !== fbPage.name || found.url !== url) {
          found = (await store.updatePage(found.id, { name: fbPage.name.slice(0, 200), url }, context.now)) ?? found
        }
        return found
      })
      if (!page) continue
      let subscribed = false
      try {
        await graph.subscribePage(fbPage.id, fbPage.accessToken)
        subscribed = true
      } catch (error) {
        context.log.warn('facebook.subscribe_failed', { page: page.id, code: error instanceof GraphError ? error.code : null })
      }
      const canReply = fbPage.tasks.includes('MODERATE') || fbPage.tasks.includes('MANAGE')
      const link: PageLink = {
        pageId: page.id,
        token: sealToken(key, fbPage.accessToken),
        connectedBy: facebookUserId,
        tasks: fbPage.tasks.slice(0, 20),
        subscribed,
        problem: !subscribed ? 'not_subscribed' : canReply ? null : 'no_moderate',
        updatedAt: context.now,
      }
      await store.savePageLink(link)
      connected.push(page)
    }
    return connected
  }

  // ------------------------------------------------------------------ the webhook
  route('GET', '/v1/facebook/webhook', 'public', async (context) => {
    const params = context.url.searchParams
    if (!facebookReady(facebook)) throw new HttpError(503, 'facebook_unavailable')
    const given = params.get('hub.verify_token') ?? ''
    if (params.get('hub.mode') !== 'subscribe' || !sameText(given, verifyToken(facebook))) {
      event(context, 'security', 'facebook.bad_verify', { status: 403 })
      throw new HttpError(403, 'forbidden')
    }
    return { status: 200, text: (params.get('hub.challenge') ?? '').slice(0, 200) }
  })

  route('POST', '/v1/facebook/webhook', 'public', async (context) => {
    if (!webhookHits.hit(context.ip).ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': '10' } })
    if (!facebookReady(facebook)) throw new HttpError(503, 'facebook_unavailable')
    const raw = await readRaw(context.request, WEBHOOK_LIMIT)
    if (!validSignature(facebook.appSecret, raw, header(context.request, 'x-hub-signature-256'))) {
      event(context, 'security', 'facebook.bad_signature', { status: 401 })
      throw new HttpError(401, 'bad_signature')
    }
    let body: unknown
    try {
      body = JSON.parse(raw.toString('utf8'))
    } catch {
      throw new HttpError(400, 'bad_json')
    }
    const comments = commentsIn(body)
    const result = comments.length ? await kit.replier.receive(comments) : { jobs: 0, skipped: {} }
    // One line per delivery (what kinds of change came, what became of the comments), for the log.
    context.log.info('facebook.webhook', { changes: changeKinds(body), comments: comments.length, jobs: result.jobs, skipped: result.skipped })
    // Facebook only needs to hear it arrived; the replies go out in the background.
    return { status: 200, body: { ok: true } }
  })

  // ------------------------------------------------------------------ Facebook's callbacks
  /** The person behind a signed_request, or a refusal. */
  async function signedPerson(context: Context): Promise<{ user: User | null; facebookId: string }> {
    if (!facebookReady(facebook)) throw new HttpError(503, 'facebook_unavailable')
    const form = await readForm(context.request, FORM_LIMIT)
    const payload = parseSignedRequest(facebook.appSecret, form.get('signed_request') ?? '')
    const facebookId = payload && typeof payload.user_id === 'string' ? payload.user_id : null
    if (!facebookId) {
      event(context, 'security', 'facebook.bad_signed_request', { status: 400 })
      throw new HttpError(400, 'bad_signed_request')
    }
    return { user: await store.findUserByFacebookId(facebookId), facebookId }
  }

  /** Forgets the tokens of the person's pages (their settings stay, for when they come back). */
  async function dropTokens(context: Context, user: User, problem: string): Promise<Page[]> {
    const pages = await store.listPages({ limit: 500, ownerId: user.id, now: context.now })
    const links = await store.listPageLinks(pages.map((page) => page.id))
    for (const link of links) await store.savePageLink({ ...link, token: null, subscribed: false, problem, updatedAt: context.now })
    return pages
  }

  route('POST', '/v1/facebook/deauthorize', 'public', async (context) => {
    const { user } = await signedPerson(context)
    if (user) {
      const pages = await dropTokens(context, user, 'removed')
      await store.deleteUserSessions(user.id)
      event(context, 'activity', 'facebook.app_removed', { userId: user.id, details: { pages: pages.length } })
    }
    return { status: 200, body: { ok: true } }
  })

  route('POST', '/v1/facebook/data-deletion', 'public', async (context) => {
    const { user } = await signedPerson(context)
    const code = randomBytes(9).toString('base64url')
    if (user) {
      // What came from Facebook goes: the tokens, the reply settings and templates, the person's name.
      // Orders stay (a record of payments must be kept), under no name.
      const pages = await dropTokens(context, user, 'deleted')
      for (const page of pages) {
        await store.deactivatePosts(page.id, context.now)
        await store.deletePageLink(page.id)
      }
      await store.deleteTemplatesOf(user.id)
      await store.updateUser(user.id, { name: '' }, context.now)
      await store.deleteUserSessions(user.id)
      await audit(context, null, 'facebook.data_deleted', user.id, { code, pages: pages.length })
    }
    return { status: 200, body: { url: `${facebook.siteUrl}/privacy?deletion=${code}`, confirmation_code: code } }
  })

  // ------------------------------------------------------------------ for the admin console
  let appSubscription: { ok: boolean; at: Date; error: string | null } | null = null

  async function subscribeApp(): Promise<{ ok: boolean; at: Date; error: string | null }> {
    const graph = kit.graph
    if (!graph || !facebookReady(facebook)) return { ok: false, at: new Date(), error: 'facebook_unavailable' }
    try {
      await graph.subscribeApp(webhookUrl(facebook), verifyToken(facebook))
      appSubscription = { ok: true, at: new Date(), error: null }
    } catch (error) {
      appSubscription = { ok: false, at: new Date(), error: error instanceof GraphError ? `graph_${error.code}: ${error.message}` : String(error) }
    }
    return appSubscription
  }

  route('GET', '/v1/admin/facebook', 'super_admin', async (context) => {
    const pages = await store.listPages({ limit: 1000, platform: 'facebook', now: context.now })
    const links = await store.listPageLinks(pages.map((page) => page.id))
    const problems: Record<string, number> = {}
    for (const link of links) if (link.problem) problems[link.problem] = (problems[link.problem] ?? 0) + 1
    return {
      status: 200,
      body: {
        ready: facebookReady(facebook),
        appId: facebook.appId || null,
        configId: facebook.configId || null,
        graphVersion: facebook.graphVersion,
        secrets: { appSecret: Boolean(facebook.appSecret), tokenKey: Boolean(facebook.tokenKey) },
        addresses: {
          redirect: callbackUrl(facebook),
          webhook: webhookUrl(facebook),
          deauthorize: `${facebook.apiUrl}/v1/facebook/deauthorize`,
          dataDeletion: `${facebook.apiUrl}/v1/facebook/data-deletion`,
        },
        // For setting the webhook up by hand in Meta's dashboard, should the automatic one fail. It only lets
        // Facebook confirm the address; notifications are still checked against the app secret.
        verifyToken: facebookReady(facebook) ? verifyToken(facebook) : null,
        webhook: appSubscription ? { ok: appSubscription.ok, at: iso(appSubscription.at), error: appSubscription.error } : null,
        pages: { connected: links.filter((link) => link.token).length, total: pages.length, problems },
      },
    }
  })

  route('POST', '/v1/admin/facebook/subscribe', 'super_admin', async (context) => {
    const result = await subscribeApp()
    await audit(context, context.user?.id ?? null, 'facebook.webhook_subscribed', null, { ok: result.ok, error: result.error })
    return { status: result.ok ? 200 : 502, body: { ok: result.ok, error: result.error } }
  })

  return { subscribeApp }
}

/** "feed:comment:add" and the like, counted, for the log (no ids, no text). */
function changeKinds(body: unknown): Record<string, number> {
  const kinds: Record<string, number> = {}
  const entries = (body as { entry?: unknown })?.entry
  if (!Array.isArray(entries)) return kinds
  for (const entry of entries.slice(0, 100)) {
    const changes = (entry as { changes?: unknown })?.changes
    if (!Array.isArray(changes)) continue
    for (const change of changes.slice(0, 100)) {
      const { field, value } = (change ?? {}) as { field?: unknown; value?: { item?: unknown; verb?: unknown } }
      const key = [field, value?.item, value?.verb].filter((part) => typeof part === 'string').join(':').slice(0, 60) || 'other'
      kinds[key] = (kinds[key] ?? 0) + 1
    }
  }
  return kinds
}

/** The page token, opened, or null (no link, no key, or Facebook said it stopped working). */
export function pageToken(key: Buffer | null, link: PageLink | null): string | null {
  return key && link?.token ? openToken(key, link.token) : null
}

