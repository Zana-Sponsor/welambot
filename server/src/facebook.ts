import { randomBytes } from 'node:crypto'
import { facebookReady, instagramReady } from './config.ts'
import { freeMarkKey, freeState, marksToKeep } from './free.ts'
import {
  callbackUrl,
  dialogUrl,
  instagramDialogUrl,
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
import { GraphError, type Graph, type GraphInstagramAccount, type GraphPage, type GraphPerson } from './graph.ts'
import { HttpError, parseCookies, RateLimiter, readForm, readRaw, redirect, stateCookie, type Reply } from './http.ts'
import { type Context, header, iso, KeyedLock, type Kit, MINUTE } from './kit.ts'
import { canReply, INSTAGRAM_FIELDS, instagramOffered, instagramUrl, PAGE_FIELDS } from './meta.ts'
import { newId } from './security.ts'
import { commentsIn, tapsIn } from './replies.ts'
import type { Page, PageLink, User } from './types.ts'

/*
 * Meta's side of Welambot:
 *
 *   - Sign-in: /v1/auth/facebook/start sends the visitor to Facebook's dialog (Login for Business) with a
 *     random state kept in a short cookie; Facebook sends them back to /callback with a code, which becomes
 *     a long-lived token, the person (their account here, made the first time) and their pages. Each page
 *     is kept with its page token sealed and is asked to send its comments (and the taps on its private
 *     messages' buttons) to the app (a page new to Welambot starts with no plan: its owner starts the free
 *     plan with a button, when an admin offers it). Then the session cookie, and back to the site.
 *   - Instagram: a signed-in customer connects Instagram accounts through /v1/auth/instagram/start: Meta's
 *     Unified Login, where they log in with Instagram or Facebook and choose the accounts to share (an account
 *     linked to a Facebook page is chosen the same way). It comes back to the same callback (the state cookie
 *     says which trip it was); the code becomes the business's token, checked with Meta (this app's, working,
 *     its permissions), and each shared account is kept like a page, with that token sealed, and asked to send
 *     its comments and the taps to the app.
 *   - The webhook: Meta checks the address once (GET), then posts each change signed with the app secret
 *     (POST); new comments become reply jobs and taps on a private message's buttons bring the other
 *     blocks (replies.ts).
 *   - Facebook's two callbacks: someone removed the app (deauthorize), or asked for their data to be
 *     deleted (data deletion).
 *
 * Nothing here works until the app secret and the token key are set; until then sign-in returns to the
 * site with "facebook_unavailable" and the webhook answers 503.
 */

/** The result of asking an account for its notifications: the fields it sends, none if Meta refused. */
interface Subscription {
  fields: string[]
  code: number | null
}

/** `next` with `instagram={result}` added (a path on the site, with or without a query already). */
export function withInstagramResult(next: string, result: string): string {
  const url = new URL(next, 'https://site.invalid')
  url.searchParams.set('instagram', result)
  return `${url.pathname}${url.search}`
}

const STATE_COOKIE = 'wb_fb_state'
const STATE_MAX_AGE_S = 10 * 60
const WEBHOOK_LIMIT = 1024 * 1024
const FORM_LIMIT = 8 * 1024

/** What the app's subscription to Meta's notifications came to (done at start, and from the admin console). */
export interface AppSubscription {
  /** The pages' notifications (comments; and the taps on private messages' buttons, see `pageMessages`). */
  ok: boolean
  pageMessages: boolean
  /** Instagram's notifications; null while Instagram is not set up. */
  instagram: boolean | null
  at: Date
  error: string | null
}

export interface FacebookApi {
  /** Points the app's page (and Instagram) notifications at the webhook (done at start, and from the admin console). */
  subscribeApp(): Promise<AppSubscription>
  /**
   * Deletes the account's data (Facebook's deletion request, or its owner's “Delete account” in the app): see
   * `deleteAccount` below. Answers how many pages went, and whether a free plan's mark was kept.
   */
  deleteAccount(context: Context, user: User): Promise<{ pages: number; marks: boolean }>
  /**
   * Asks the connected Facebook pages and Instagram accounts that do not send the taps on cards' buttons
   * (`messaging_postbacks`) to send them too (connected before cards came). Returns how many now send them.
   */
  resubscribePages(): Promise<number>
}

/**
 * Asks for notifications in steps: every field first, then fewer if Meta refuses (the messages without the cards'
 * buttons, then the comments alone). Returns the fields that were taken, and the code of the first refusal.
 */
async function subscribeLadder(ask: (fields: readonly string[]) => Promise<void>, ladder: readonly (readonly string[])[]): Promise<Subscription> {
  let first: number | null = null
  for (const [index, fields] of ladder.entries()) {
    try {
      await ask(fields)
      return { fields: [...fields], code: first }
    } catch (error) {
      const code = error instanceof GraphError ? error.code : null
      if (error instanceof GraphError && error.tokenGone) return { fields: [], code }
      if (index === 0) first = code
      if (index === ladder.length - 1) return { fields: [], code }
    }
  }
  return { fields: [], code: first }
}

/** The steps for a Facebook page: comments, messages (quick replies) and postbacks (a card's buttons); then without the postbacks; then the comments alone. */
const PAGE_LADDER: readonly (readonly string[])[] = [PAGE_FIELDS, ['feed', 'messages'], ['feed']]
/** The same for an Instagram account. */
const INSTAGRAM_LADDER: readonly (readonly string[])[] = [INSTAGRAM_FIELDS, ['comments', 'messages'], ['comments']]

/** Asks a Facebook page for its comments and the taps on its messages' buttons (quick replies and cards). */
const subscribeFacebookPage = (graph: Graph, pageId: string, token: string): Promise<Subscription> => subscribeLadder((fields) => graph.subscribePage(pageId, token, fields), PAGE_LADDER)

/** The same for an Instagram account. */
const subscribeInstagramAccount = (graph: Graph, accountId: string, token: string): Promise<Subscription> => subscribeLadder((fields) => graph.subscribeInstagram(accountId, token, fields), INSTAGRAM_LADDER)

const describeError = (error: unknown) => (error instanceof GraphError ? `graph_${error.code}: ${error.message}` : String(error))

export function facebookRoutes(kit: Kit): FacebookApi {
  const { store, config, route, event, audit } = kit
  const facebook = config.facebook
  /** The key the free plan's marks are made with (free.ts). */
  const freeKey = freeMarkKey(facebook.tokenKey)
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

  // ------------------------------------------------------------------ connecting Instagram
  // A signed-in customer goes to Meta's Unified Login; it comes back to the callback below.
  route('GET', '/v1/auth/instagram/start', 'optional', async (context) => {
    const next = safeNext(context.url.searchParams.get('next'))
    const user = context.user
    if (!user) return redirect(toSite(`/login?next=${encodeURIComponent(next)}`))
    const back = (result: string) => redirect(toSite(withInstagramResult(next, result)))
    const settings = await kit.appSettings()
    if (user.role !== 'super_admin' && !settings.open) return back('closed')
    const own = await store.listPages({ limit: 1, ownerId: user.id, platform: 'instagram', now: context.now })
    if (!kit.graph || !instagramOffered(user, settings, own, facebook)) return back('unavailable')
    if (!starts.hit(context.ip).ok) return back('too_many_requests')
    const state = randomBytes(24).toString('base64url')
    const cookie = stateCookie(STATE_COOKIE, stateCookieValue(state, next, { kind: 'instagram', userId: user.id }), STATE_MAX_AGE_S, config.cookieSecure)
    return redirect(instagramDialogUrl(facebook, state), [cookie])
  })

  route('GET', '/v1/auth/facebook/callback', 'optional', async (context) => {
    const params = context.url.searchParams
    const saved = readStateCookie(parseCookies(header(context.request, 'cookie')).get(STATE_COOKIE))
    const state = params.get('state') ?? ''
    // The state proves this answer belongs to a trip started on this browser (no one else's code).
    if (!saved || !state || !sameText(saved.state, state)) {
      event(context, 'security', 'facebook.bad_state', { status: 400 })
      return failed('facebook_state', [clearState])
    }
    if (saved.kind === 'instagram') return connectInstagram(context, saved.next, saved.userId)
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

  /**
   * Keeps each page: made the first time (with no plan: the customer starts the free plan, when an admin offers
   * it, or buys one), its name and token brought up to date.
   */
  async function connectPages(context: Context, user: User, facebookUserId: string, pages: GraphPage[]): Promise<Page[]> {
    const graph = kit.graph
    const key = facebook.tokenKey
    if (!graph || !key) return []
    const connected: Page[] = []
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
            plan: null,
            freeTrialAt: null,
            createdAt: context.now,
            updatedAt: context.now,
          }
          await store.createPage(found)
          event(context, 'activity', 'page.connected', { userId: user.id, details: { pageId: found.id } })
        } else if (found.name !== fbPage.name || found.url !== url) {
          found = (await store.updatePage(found.id, { name: fbPage.name.slice(0, 200), url }, context.now)) ?? found
        }
        return found
      })
      if (!page) continue
      const subscription = await subscribeFacebookPage(graph, fbPage.id, fbPage.accessToken)
      if (subscription.fields.length < PAGE_FIELDS.length) context.log.warn('facebook.subscribe_failed', { page: page.id, code: subscription.code, fields: subscription.fields })
      const subscribed = subscription.fields.length > 0
      const tasks = fbPage.tasks.slice(0, 20)
      const link: PageLink = {
        pageId: page.id,
        token: sealToken(key, fbPage.accessToken),
        connectedBy: facebookUserId,
        tasks,
        subscribed,
        fields: subscription.fields,
        problem: !subscribed ? 'not_subscribed' : canReply(page, { tasks }) ? null : 'no_moderate',
        updatedAt: context.now,
      }
      await store.savePageLink(link)
      connected.push(page)
    }
    return connected
  }

  /**
   * Back from Unified Login: the code becomes the business's token, which must be this app's and working;
   * then each Instagram account it shares is kept (made the first time, with no plan, like a new page; an
   * account another Welambot account connected first stays theirs). Back to the app with
   * `instagram=connected` or why not.
   */
  async function connectInstagram(context: Context, next: string, userId: string): Promise<Reply> {
    const params = context.url.searchParams
    const back = (result: string) => redirect(toSite(withInstagramResult(next, result)), [clearState])
    const user = context.user
    // The account that started the trip, still signed in on this browser.
    if (!user || user.id !== userId) return redirect(toSite(`/login?next=${encodeURIComponent(next)}`), [clearState])
    if (user.role !== 'super_admin' && !(await kit.appSettings()).open) return back('closed')
    if (params.get('error')) return back('cancelled')
    const code = params.get('code')
    const graph = kit.graph
    const key = facebook.tokenKey
    if (!code || !graph || !key || !instagramReady(facebook)) return back('unavailable')

    let token: string
    let scopes: string[]
    let integrationId: string
    let accounts: GraphInstagramAccount[]
    try {
      token = await graph.exchangeCode(code, callbackUrl(facebook))
      const info = await graph.tokenInfo(token)
      // A token for another app, or one that does not work: never kept.
      if (!info.valid || info.appId !== facebook.appId) {
        event(context, 'security', 'instagram.bad_token', { status: 400, details: { valid: info.valid, sameApp: info.appId === facebook.appId } })
        return back('failed')
      }
      scopes = info.scopes
      integrationId = await graph.integrationUser(token).then(
        (person) => person.id,
        () => 'unified',
      )
      accounts = await graph.instagramAccounts(token)
    } catch (error) {
      const graphError = error instanceof GraphError ? error : null
      context.log.warn('instagram.connect_failed', { code: graphError?.code, subcode: graphError?.subcode, message: graphError?.message })
      event(context, 'error', 'instagram.connect_failed', { status: 502, message: graphError?.message ?? String(error), details: { code: graphError?.code ?? null } })
      return back('failed')
    }
    if (!accounts.length) {
      event(context, 'activity', 'instagram.none_shared', { details: { scopes: scopes.filter((scope) => scope.startsWith('instagram_')) } })
      return back('none')
    }
    const connected = await connectInstagramAccounts(context, user, graph, key, token, scopes, integrationId, accounts)
    event(context, 'activity', 'instagram.connected', { details: { accounts: connected.length, shared: accounts.length } })
    return back(connected.length ? 'connected' : 'owned')
  }

  async function connectInstagramAccounts(
    context: Context,
    user: User,
    graph: Graph,
    key: Buffer,
    token: string,
    scopes: readonly string[],
    integrationId: string,
    accounts: readonly GraphInstagramAccount[],
  ): Promise<Page[]> {
    const connected: Page[] = []
    // What the business allowed: only the Instagram permissions matter for an Instagram account.
    const tasks = scopes.filter((scope) => scope.startsWith('instagram_')).slice(0, 20)
    for (const account of accounts) {
      const page = await pageLock.run(`instagram:${account.id}`, async () => {
        const name = (account.name || account.username || account.id).slice(0, 200)
        const url = account.username ? instagramUrl(account.username) : null
        let found = await store.findPageByExternalId('instagram', account.id)
        if (found && found.ownerId !== user.id) {
          event(context, 'activity', 'page.owned_elsewhere', { userId: user.id, details: { pageId: found.id, platform: 'instagram' } })
          return null
        }
        if (!found) {
          found = {
            id: newId('pg'),
            ownerId: user.id,
            platform: 'instagram',
            externalId: account.id,
            name,
            url,
            status: 'active',
            plan: null,
            freeTrialAt: null,
            createdAt: context.now,
            updatedAt: context.now,
          }
          await store.createPage(found)
          event(context, 'activity', 'page.connected', { userId: user.id, details: { pageId: found.id, platform: 'instagram' } })
        } else if (found.name !== name || found.url !== url) {
          found = (await store.updatePage(found.id, { name, url }, context.now)) ?? found
        }
        return found
      })
      if (!page) continue
      const subscription = await subscribeInstagramAccount(graph, account.id, token)
      if (subscription.fields.length < INSTAGRAM_FIELDS.length) context.log.warn('instagram.subscribe_failed', { page: page.id, code: subscription.code, fields: subscription.fields })
      const subscribed = subscription.fields.length > 0
      const link: PageLink = {
        pageId: page.id,
        token: sealToken(key, token),
        connectedBy: integrationId,
        tasks,
        subscribed,
        fields: subscription.fields,
        problem: !subscribed ? 'not_subscribed' : canReply(page, { tasks }) ? null : 'no_comments',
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
    const taps = tapsIn(body)
    const result = comments.length ? await kit.replier.receive(comments) : { jobs: 0, skipped: {} }
    const tapped = taps.length ? await kit.replier.receiveTaps(taps) : { offers: 0, ignored: 0 }
    // One line per delivery (what kinds of change came, what became of the comments and taps), for the log:
    // never a message's text or who wrote it.
    const object = (body as { object?: unknown } | null)?.object
    context.log.info('facebook.webhook', {
      object: typeof object === 'string' ? object.slice(0, 20) : null,
      changes: changeKinds(body),
      comments: comments.length,
      jobs: result.jobs,
      skipped: result.skipped,
      taps: taps.filter((tap) => tap.action !== 'written').length,
      written: taps.filter((tap) => tap.action === 'written').length,
      offers: tapped.offers,
    })
    // Meta only needs to hear it arrived; the replies and pictures go out in the background.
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

  /**
   * Deletes the account's data: the account itself and everything it kept (its pages with their tokens, posts'
   * settings and replies; its templates, pictures and recordings, notifications, devices and log). Two things stay: orders paid for plans (a record of payments must be kept), under no name; and,
   * when the account or a page of it has had the free plan, its mark (free.ts), a one-way hash and nothing
   * else, so signing up again with the same Facebook account does not bring the free plan back. Every device is
   * signed out.
   */
  async function deleteAccount(context: Context, user: User): Promise<{ pages: number; marks: boolean }> {
    const pages = await store.listPages({ limit: 500, ownerId: user.id, now: context.now })
    // The marks first: if anything below fails, the free plan is still remembered.
    const free = await freeState(store, freeKey, user, pages)
    await store.saveFreeMarks(marksToKeep(freeKey, user, pages, free, context.now))
    await store.deleteTemplatesOf(user.id)
    await store.deleteMediaOf(user.id)
    await store.deleteNotices({ userId: user.id })
    // Notifications on their devices stop, and every device is signed out.
    await store.deletePushSubscriptionsOf(user.id)
    await store.deleteUserSessions(user.id)
    await store.deletePagesOf(user.id)
    await store.deleteEventsOf(user.id)
    await store.deleteUser(user.id)
    return { pages: pages.length, marks: free.account || free.pages.size > 0 }
  }

  /** Facebook's deletion request (the person removed the app and asked for their data to go). */
  route('POST', '/v1/facebook/data-deletion', 'public', async (context) => {
    const { user } = await signedPerson(context)
    const code = randomBytes(9).toString('base64url')
    if (user) {
      const gone = await deleteAccount(context, user)
      await audit(context, null, 'facebook.data_deleted', user.id, { code, ...gone })
    }
    return { status: 200, body: { url: `${facebook.siteUrl}/privacy?deletion=${code}`, confirmation_code: code } }
  })

  // ------------------------------------------------------------------ for the admin console
  let appSubscription: AppSubscription | null = null

  async function subscribeApp(): Promise<AppSubscription> {
    const graph = kit.graph
    const at = new Date()
    if (!graph || !facebookReady(facebook)) return { ok: false, pageMessages: false, instagram: null, at, error: 'facebook_unavailable' }
    const url = webhookUrl(facebook)
    const verify = verifyToken(facebook)
    const errors: string[] = []
    let ok = false
    let pageMessages = false
    // Every field first; if Meta refuses, fewer (the messages without postbacks, then the comments alone).
    for (const [index, fields] of PAGE_LADDER.entries()) {
      try {
        await graph.subscribeApp(url, verify, 'page', fields)
        ok = true
        pageMessages = fields.includes('messages')
        break
      } catch (error) {
        errors.push(`page ${fields.join('+')}: ${describeError(error)}`)
        if (index === PAGE_LADDER.length - 1) break
      }
    }
    let instagram: boolean | null = null
    if (instagramReady(facebook)) {
      instagram = false
      for (const [index, fields] of INSTAGRAM_LADDER.entries()) {
        try {
          await graph.subscribeApp(url, verify, 'instagram', fields)
          instagram = true
          break
        } catch (error) {
          errors.push(`instagram ${fields.join('+')}: ${describeError(error)}`)
          if (index === INSTAGRAM_LADDER.length - 1) break
        }
      }
    }
    appSubscription = { ok, pageMessages, instagram, at, error: errors.length ? errors.join('; ').slice(0, 600) : null }
    return appSubscription
  }

  async function resubscribePages(): Promise<number> {
    const graph = kit.graph
    const key = facebook.tokenKey
    if (!graph || !key || !facebookReady(facebook)) return 0
    let done = 0
    for (const platform of ['facebook', 'instagram'] as const) {
      const pages = await store.listPages({ limit: 1000, platform, now: new Date() })
      const links = await store.listPageLinks(pages.map((page) => page.id))
      const byId = new Map(pages.map((page) => [page.id, page]))
      for (const link of links) {
        const page = byId.get(link.pageId)
        // Pages and accounts connected before cards' buttons (`messaging_postbacks`) came: asked again.
        if (!page?.externalId || !link.token || link.fields.includes('messaging_postbacks')) continue
        const token = openToken(key, link.token)
        if (!token) continue
        const subscription = platform === 'facebook' ? await subscribeFacebookPage(graph, page.externalId, token) : await subscribeInstagramAccount(graph, page.externalId, token)
        if (!subscription.fields.length) continue
        // Read again: a sign-in may have saved the link meanwhile.
        const now = new Date()
        await pageLock.run(`facebook:${page.externalId}`, async () => {
          const current = await store.findPageLink(link.pageId)
          if (!current?.token) return
          await store.savePageLink({ ...current, subscribed: true, fields: subscription.fields, problem: current.problem === 'not_subscribed' ? null : current.problem, updatedAt: now })
        })
        if (subscription.fields.includes('messaging_postbacks')) done += 1
      }
    }
    return done
  }

  /** How the accounts of one platform are connected: with a working token, out of all, and what is wrong with the rest. */
  async function linkSummary(platform: 'facebook' | 'instagram', now: Date) {
    const pages = await store.listPages({ limit: 1000, platform, now })
    const links = await store.listPageLinks(pages.map((page) => page.id))
    const problems: Record<string, number> = {}
    for (const link of links) if (link.problem) problems[link.problem] = (problems[link.problem] ?? 0) + 1
    return { connected: links.filter((link) => link.token).length, total: pages.length, problems, messages: links.filter((link) => link.token && link.fields.includes('messages')).length }
  }

  route('GET', '/v1/admin/facebook', 'super_admin', async (context) => {
    const [pages, accounts] = await Promise.all([linkSummary('facebook', context.now), linkSummary('instagram', context.now)])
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
        // Meta confirm the address; notifications are still checked against the app secret.
        verifyToken: facebookReady(facebook) ? verifyToken(facebook) : null,
        webhook: appSubscription
          ? { ok: appSubscription.ok, pageMessages: appSubscription.pageMessages, instagram: appSubscription.instagram, at: iso(appSubscription.at), error: appSubscription.error }
          : null,
        pages,
        instagram: { ready: instagramReady(facebook), configId: facebook.igConfigId || null, accounts },
      },
    }
  })

  route('POST', '/v1/admin/facebook/subscribe', 'super_admin', async (context) => {
    const result = await subscribeApp()
    await audit(context, context.user?.id ?? null, 'facebook.webhook_subscribed', null, { ok: result.ok, pageMessages: result.pageMessages, instagram: result.instagram, error: result.error })
    return { status: result.ok ? 200 : 502, body: { ok: result.ok, pageMessages: result.pageMessages, instagram: result.instagram, error: result.error } }
  })

  return { subscribeApp, resubscribePages, deleteAccount }
}

/** "feed:comment:add", "comments", "messaging:quick_reply" and the like, counted, for the log (no ids, no text). */
function changeKinds(body: unknown): Record<string, number> {
  const kinds: Record<string, number> = {}
  const add = (key: string) => {
    kinds[key] = (kinds[key] ?? 0) + 1
  }
  const entries = (body as { entry?: unknown })?.entry
  if (!Array.isArray(entries)) return kinds
  for (const entry of entries.slice(0, 100)) {
    const { changes, messaging } = (entry ?? {}) as { changes?: unknown; messaging?: unknown }
    if (Array.isArray(changes)) {
      for (const change of changes.slice(0, 100)) {
        const { field, value } = (change ?? {}) as { field?: unknown; value?: { item?: unknown; verb?: unknown } }
        add([field, value?.item, value?.verb].filter((part) => typeof part === 'string').join(':').slice(0, 60) || 'other')
      }
    }
    if (Array.isArray(messaging)) {
      for (const item of messaging.slice(0, 100)) {
        const { message, postback, read, delivery, reaction } = (item ?? {}) as Record<string, unknown>
        const quick = message && typeof message === 'object' && 'quick_reply' in message
        const echo = message && typeof message === 'object' && (message as { is_echo?: unknown }).is_echo === true
        add(`messaging:${message ? (echo ? 'echo' : quick ? 'quick_reply' : 'message') : postback ? 'postback' : read ? 'read' : delivery ? 'delivery' : reaction ? 'reaction' : 'other'}`)
      }
    }
  }
  return kinds
}

/** The page token, opened, or null (no link, no key, or Facebook said it stopped working). */
export function pageToken(key: Buffer | null, link: PageLink | null): string | null {
  return key && link?.token ? openToken(key, link.token) : null
}

