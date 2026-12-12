import { randomBytes } from 'node:crypto'
import { legacyFields, readArabic, readBlocks, readDmSend, readImages, readTopics, readVoice, topicImages, topicVoices } from './answers.ts'
import { appClosed } from './app.ts'
import { facebookReady, instagramReady } from './config.ts'
import { pagePicture } from './fbkit.ts'
import { pageToken } from './facebook.ts'
import { freeMarkKey, freeState, pageMark, personMark } from './free.ts'
import { GraphError, type GraphPost } from './graph.ts'
import { HttpError, RateLimiter, readJson, readRaw } from './http.ts'
import { asObject, type Context, header, HOUR, iso, type Kit, MINUTE, onlyFields, signedIn } from './kit.ts'
import { BUTTON_MAX, canLike, canMessage, handleOf, imageInfo, INSTAGRAM_TEXT_BYTES, instagramOffered, MEDIA_ID, mediaUrl, VOICE_BYTES_MAX, VOICE_SECONDS_MAX, VOICE_SECONDS_MIN, wavInfo } from './meta.ts'
import { customerNotices } from './notices.ts'
import { freePlan, freeProblem, transferProblem } from './plans.ts'
import { newId } from './security.ts'
import { customerOfferJson } from './special-offers.ts'
import { defined, type PostChange, postChangeDetails, type PostSettingChange, versionsOf } from './store.ts'
import { erbilDay, startOfErbilDay } from './time.ts'
import {
  HEADLINE_MAX,
  MEDIA_TYPES,
  POST_SWITCHES,
  REPLY_BLOCKS,
  type MediaType,
  type Page,
  type PageLink,
  type PagePlan,
  type PostChangeSource,
  type PostSetting,
  type PostSwitch,
  type PostVersions,
  type ReplyBlock,
  type ReplyStatRow,
  type Template,
  type TemplateTopic,
  type TemplateVoice,
  type User,
} from './types.ts'
import { customerNoticeJson, customerOrderJson } from './views.ts'

/*
 * What the customer app works with: everything for the first screen in one request (account, pages and
 * Instagram accounts with their plans, templates, purchases, notices); each page's posts and reels, read
 * from Facebook or Instagram and joined with how each one answers; switching a post on or off, its like and
 * its template; the templates; and the pictures a template's private message offers (uploaded here, and
 * served from here so Meta can fetch them).
 *
 * The rules are the server's, whatever the app shows: a post answers only on the customer's own page,
 * with a running plan, a free place in it and a template of their own.
 */

const BODY_LIMIT = 32 * 1024
/** A template with its questions in two languages is bigger than other requests. */
const TEMPLATE_BODY_LIMIT = 256 * 1024
const POSTS_FRESH_MS = 60_000
const POSTS_READ = 50
/** A reel's video address is asked again after this long (Meta's addresses work for some hours). */
const VIDEO_FRESH_MS = 30 * 60_000
const TEMPLATES_MAX = 50
const REPLIES_MAX = 20
const TEXT_MAX = 1000
const NAME_MAX = 60
const DAY_MS = 24 * 60 * 60 * 1000
/**
 * A picture's largest size. Caddy, in front, takes bodies up to 1 MB (server/deploy/Caddyfile, 8 MB on this
 * route for recordings); the app makes each picture a JPEG well under that before it sends it.
 */
export const MEDIA_BYTES_MAX = 1_000_000
/** A picture's sides, in pixels. */
const MEDIA_SIDE_MIN = 16
const MEDIA_SIDE_MAX = 6000
/** Pictures one account keeps at most: its templates' own and their questions' (the ones no template uses go within a day). */
export const MEDIA_PER_USER = 600
/** Voice recordings one account keeps at most (a template holds two, its questions two each). */
export const VOICE_PER_USER = 60
/** The posts listed under a page's statistics: the ones that answered most. */
const STATS_POSTS = 5

type Counts = Omit<ReplyStatRow, 'day' | 'postId'>
const noCounts = (): Counts => ({ comments: 0, replied: 0, liked: 0, messaged: 0, notMessaged: 0, topics: {} })
function addCounts(into: Counts, from: Counts): void {
  into.comments += from.comments
  into.replied += from.replied
  into.liked += from.liked
  into.messaged += from.messaged
  into.notMessaged += from.notMessaged
  for (const [key, count] of Object.entries(from.topics ?? {})) into.topics[key] = (into.topics[key] ?? 0) + count
}
/** A day's counts in the list of days: what Welambot did (the questions are counted per post and in all). */
const dayCounts = ({ comments, replied, liked, messaged, notMessaged }: Counts) => ({ comments, replied, liked, messaged, notMessaged })

/**
 * A page's statistics: the totals, every day of the period (days without comments as zeros), the top posts.
 * The totals and each post also say what the comments asked (the template's questions, by key).
 */
export function statsJson(rows: readonly ReplyStatRow[], since: Date, days: number) {
  const daily = new Map<string, Counts>()
  for (let index = 0; index < days; index++) daily.set(erbilDay(new Date(since.getTime() + index * DAY_MS)), noCounts())
  const totals = noCounts()
  const posts = new Map<string, Counts>()
  for (const row of rows) {
    const day = daily.get(row.day)
    if (!day) continue
    addCounts(day, row)
    addCounts(totals, row)
    const post = posts.get(row.postId) ?? noCounts()
    addCounts(post, row)
    posts.set(row.postId, post)
  }
  const top = [...posts.entries()]
    .sort(([a, x], [b, y]) => y.replied - x.replied || y.comments - x.comments || a.localeCompare(b))
    .slice(0, STATS_POSTS)
    .map(([postId, counts]) => ({ postId, ...counts }))
  return { days, since: since.toISOString(), totals, daily: [...daily.entries()].map(([day, counts]) => ({ day, ...dayCounts(counts) })), posts: top }
}

export function contentRoutes(kit: Kit): void {
  const { store, config, route, event } = kit
  const facebook = config.facebook
  const writes = new RateLimiter(300, MINUTE)
  /** Pictures uploaded per account: enough for several templates at once, not a flood. */
  const uploads = new RateLimiter(60, 10 * MINUTE)
  /** Each page's latest posts from Facebook or Instagram, for a minute (opening the app twice reads Meta once). */
  const postsCache = new Map<string, { at: number; posts: GraphPost[] }>()
  const videoCache = new Map<string, { at: number; url: string | null }>()

  /** The key the free plan's marks are made with (free.ts). */
  const freeKey = freeMarkKey(facebook.tokenKey)

  const limitWrites = (user: User) => {
    const hit = writes.hit(user.id)
    if (!hit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, hit.retryAfter)) } })
  }

  /** The customer's own page, or 404 (someone else's page answers the same as none). */
  async function ownPage(context: Context): Promise<Page> {
    const { user } = signedIn(context)
    const page = await store.findPage(context.params.id ?? '')
    if (!page || page.ownerId !== user.id) throw new HttpError(404, 'not_found')
    return page
  }

  /** A page's picture: Facebook's own address for a page; for an Instagram account, this API's (it leads to Instagram's copy). */
  function pictureOf(page: Page): string | null {
    if (!page.externalId) return null
    if (page.platform === 'instagram') return `${facebook.apiUrl}/v1/my/pages/${encodeURIComponent(page.id)}/picture`
    return pagePicture(facebook, page.externalId)
  }

  /** `freeUsed`: the page has had the free plan (its own record, or its mark: free.ts). */
  function myPageJson(page: Page, link: PageLink | null, now: Date, freeUsed = Boolean(page.freeTrialAt)) {
    return {
      id: page.id,
      name: page.name,
      platform: page.platform,
      handle: handleOf(page),
      url: page.url,
      picture: pictureOf(page),
      status: page.status,
      plan: page.plan
        ? { packageId: page.plan.packageId, postLimit: page.plan.postLimit, startsAt: iso(page.plan.startsAt), endsAt: iso(page.plan.endsAt), running: page.plan.endsAt > now }
        : null,
      // The free plan is had once per page (and once per account: the state's `user.freeUsed`).
      freeUsed,
      // Replies need the page's token and its comments coming in.
      connected: Boolean(link?.token && link.subscribed),
      problem: link ? link.problem : 'not_connected',
      // What its connection allows: liking comments (Instagram: only with that permission), private messages.
      canLike: canLike(page, link),
      canMessage: canMessage(page, link),
    }
  }

  const imageJson = (id: string) => ({ id, url: mediaUrl(facebook.apiUrl, id) })
  const voiceJson = (voice: TemplateVoice | null) =>
    voice ? { media: imageJson(voice.media), mediaAr: voice.mediaAr ? imageJson(voice.mediaAr) : null, seconds: voice.seconds } : null
  const topicJson = (topic: TemplateTopic) => ({ ...topic, voice: voiceJson(topic.voice), images: topic.images.map(imageJson) })
  const templateJson = (template: Template) => ({
    id: template.id,
    name: template.name,
    replies: template.replies,
    repliesAr: template.repliesAr,
    tag: template.tag,
    dm: template.dm,
    dmText: template.dmText,
    dmTextAr: template.dmTextAr,
    blocks: template.blocks,
    headline: template.headline,
    moreButton: template.moreButton,
    voice: voiceJson(template.voice),
    images: template.images.map(imageJson),
    topics: template.topics.map((topic) => ({ ...topicJson(topic), send: legacyFields({ blocks: topic.blocks, moreButton: '', images: topic.images }).dmSend })),
    // For one release: the fields an app tab opened before blocks reads (the pictures' button, what is sent).
    ...legacyFields(template),
    updatedAt: iso(template.updatedAt),
  })

  /**
   * A post's settings as the app keeps them: replying, liking, the template, each one's version (sent back with
   * the next change of it), and why Welambot turned its replies off (null: no reason to show).
   */
  const switchesJson = (setting: PostSetting | null) => ({
    active: setting?.active ?? false,
    autoLike: setting?.autoLike ?? false,
    templateId: setting?.templateId ?? null,
    versions: versionsOf(setting),
    offReason: setting?.offReason ?? null,
  })

  function postJson(post: GraphPost | null, setting: PostSetting | null) {
    const base = post
      ? { id: post.id, caption: post.message, date: post.createdAt, image: post.image, link: post.link, reel: post.reel }
      : { id: setting?.postId ?? '', caption: setting?.caption ?? '', date: iso(setting?.postedAt ?? null), image: setting?.image ?? null, link: setting?.link ?? null, reel: setting?.reel ?? false }
    return { ...base, type: base.reel ? 'reel' : 'post', ...switchesJson(setting) }
  }

  /** Posts a change turned off or took a template from, as the app takes them in (each with its page). */
  const changedJson = (changes: readonly PostSettingChange[]) => changes.map(({ after }) => ({ id: after.postId, pageId: after.pageId, ...switchesJson(after) }))

  /** Each setting a change turned, in the log: by whom (the signed-in person), what made the change, when. */
  const logChanges = (context: Context, changes: readonly PostSettingChange[], source: PostChangeSource) => {
    for (const details of postChangeDetails(changes, source)) event(context, 'activity', 'post.changed', { details })
  }

  // ------------------------------------------------------------------ everything for the first screen
  // Signed out, the answer is { user: null } (not a refusal, so a visitor's console stays clean).
  // The signed-in person's Facebook profile picture: a redirect to Facebook's copy, looked up at most every
  // six hours per person (the address Facebook gives works for a while).
  const pictures = new Map<string, { url: string | null; at: number }>()
  route('GET', '/v1/my/picture', 'customer', async (context) => {
    const { user } = signedIn(context)
    const graph = kit.graph
    if (!user.facebookId || !graph) throw new HttpError(404, 'not_found')
    let known = pictures.get(user.id)
    if (!known || Date.now() - known.at > 6 * HOUR) {
      let url: string | null = null
      try {
        url = await graph.picture(user.facebookId)
      } catch (error) {
        context.log.warn('facebook.picture_failed', { error })
      }
      known = { url, at: Date.now() }
      if (pictures.size > 5000) pictures.clear()
      pictures.set(user.id, known)
    }
    if (!known.url) throw new HttpError(404, 'not_found')
    return { status: 302, headers: { Location: known.url, 'Cache-Control': 'private, max-age=3600' } }
  })

  // An Instagram account's picture: a redirect to Instagram's copy, looked up with its token at most every six
  // hours (the address Instagram gives works for a while). A Facebook page's goes to Facebook's own address.
  const accountPictures = new Map<string, { url: string | null; at: number }>()
  route('GET', '/v1/my/pages/:id/picture', 'customer', async (context) => {
    const page = await ownPage(context)
    if (!page.externalId) throw new HttpError(404, 'not_found')
    if (page.platform === 'facebook') return { status: 302, headers: { Location: pagePicture(facebook, page.externalId), 'Cache-Control': 'private, max-age=3600' } }
    let known = accountPictures.get(page.id)
    if (!known || Date.now() - known.at > 6 * HOUR) {
      let url: string | null = null
      const token = pageToken(facebook.tokenKey, await store.findPageLink(page.id))
      if (kit.graph && token) {
        try {
          url = await kit.graph.instagramPicture(page.externalId, token)
        } catch (error) {
          context.log.warn('instagram.picture_failed', { code: error instanceof GraphError ? error.code : null })
        }
      }
      known = { url, at: Date.now() }
      if (accountPictures.size > 5000) accountPictures.clear()
      accountPictures.set(page.id, known)
    }
    if (!known.url) throw new HttpError(404, 'not_found')
    return { status: 302, headers: { Location: known.url, 'Cache-Control': 'private, max-age=3600' } }
  })

  route('GET', '/v1/my/state', 'optional', async (context) => {
    const user = context.user
    if (!user) return { status: 200, body: { user: null, facebook: { ready: facebookReady(facebook), instagram: instagramReady(facebook) } } }
    const settings = await kit.appSettings()
    if (user.role !== 'super_admin' && !settings.open) throw appClosed(settings)
    const [pages, templates, orders, notices] = await Promise.all([
      store.listPages({ limit: 100, ownerId: user.id, now: context.now }),
      store.listTemplates(user.id),
      store.listOrders({ limit: 100, userId: user.id }),
      customerNotices(store, user.id),
    ])
    const pageIds = pages.map((page) => page.id)
    const [linked, offers, free] = await Promise.all([store.listPageLinks(pageIds), store.openSpecialOffers(pageIds), freeState(store, freeKey, user, pages)])
    const links = new Map(linked.map((link) => [link.pageId, link]))
    return {
      status: 200,
      body: {
        // The picture's address on this API (it redirects to Facebook's copy), when the person came through Facebook.
        // `freeUsed`: this Facebook account has had the free plan (also before its data was deleted), so it is not offered.
        user: { id: user.id, name: user.name, picture: user.facebookId ? '/v1/my/picture' : null, freeUsed: free.account },
        // `instagram`: whether this account is offered to connect Instagram accounts (the app shows its button only then).
        facebook: { ready: facebookReady(facebook), instagram: instagramOffered(user, settings, pages, facebook) },
        pages: pages.map((page) => myPageJson(page, links.get(page.id) ?? null, context.now, free.pages.has(page.id))),
        templates: templates.map(templateJson),
        orders: orders.map(customerOrderJson),
        notices: notices.map(customerNoticeJson),
        // Special offers an admin sent these pages, while they last.
        offers: offers.filter((offer) => offer.endsAt > context.now).map(customerOfferJson),
        // How orders can be paid in the app: online with FastPay once its keys are set.
        payments: { fastpay: Boolean(kit.fastpay) },
      },
    }
  })

  // What changes while the app is open, asked about once a minute: the notices.
  route('GET', '/v1/my/pulse', 'customer', async (context) => {
    const { user } = signedIn(context)
    const settings = await kit.appSettings()
    if (user.role !== 'super_admin' && !settings.open) throw appClosed(settings)
    const notices = await customerNotices(store, user.id)
    return { status: 200, body: { notices: notices.map(customerNoticeJson) } }
  })

  // ------------------------------------------------------------------ posts and reels
  async function latestPosts(page: Page, fresh: boolean): Promise<GraphPost[]> {
    const cached = postsCache.get(page.id)
    if (!fresh && cached && Date.now() - cached.at < POSTS_FRESH_MS) return cached.posts
    const graph = kit.graph
    const link = await store.findPageLink(page.id)
    const token = pageToken(facebook.tokenKey, link)
    if (!graph || !token || !page.externalId) throw new HttpError(409, 'page_not_connected')
    try {
      const posts = page.platform === 'instagram' ? await graph.instagramMedia(page.externalId, token, POSTS_READ) : await graph.posts(page.externalId, token, POSTS_READ)
      if (postsCache.size > 500) postsCache.clear()
      postsCache.set(page.id, { at: Date.now(), posts })
      return posts
    } catch (error) {
      if (error instanceof GraphError && error.tokenGone && link) {
        await store.savePageLink({ ...link, token: null, problem: 'token_gone', updatedAt: new Date() })
        throw new HttpError(409, 'page_not_connected')
      }
      if (error instanceof GraphError) throw new HttpError(502, 'facebook_error', { extra: { code: error.code } })
      throw error
    }
  }

  // ------------------------------------------------------------------ statistics
  // What Welambot did for the page: the last 7 or 30 days (Erbil days, today included), counted in the database.
  route('GET', '/v1/my/pages/:id/stats', 'customer', async (context) => {
    const page = await ownPage(context)
    const days = context.url.searchParams.get('days') === '7' ? 7 : 30
    const since = new Date(startOfErbilDay(context.now).getTime() - (days - 1) * DAY_MS)
    const rows = await store.replyStats(page.id, since)
    return { status: 200, body: statsJson(rows, since, days) }
  })

  route('GET', '/v1/my/pages/:id/posts', 'customer', async (context) => {
    const page = await ownPage(context)
    const [posts, settings] = await Promise.all([latestPosts(page, context.url.searchParams.get('fresh') === '1'), store.listPostSettings(page.id)])
    const byId = new Map(settings.map((setting) => [setting.postId, setting]))
    const list = posts.map((post) => postJson(post, byId.get(post.id) ?? null))
    // Posts that answer but are no longer among the latest still show, so they can be switched off.
    const seen = new Set(posts.map((post) => post.id))
    for (const setting of settings) if (setting.active && !seen.has(setting.postId)) list.push(postJson(null, setting))
    return { status: 200, body: { posts: list } }
  })

  // A reel's (or a video post's) file, to watch it in the app: Meta's address for it, asked when the reel is opened
  // (it works for a while, so it is not kept with the post) and remembered half an hour. Only this page's own posts.
  route('GET', '/v1/my/pages/:id/posts/:postId/video', 'customer', async (context) => {
    const page = await ownPage(context)
    const postId = context.params.postId ?? ''
    const wellFormed = page.platform === 'instagram' ? /^\d{3,40}$/.test(postId) : Boolean(page.externalId) && postId.startsWith(`${page.externalId}_`) && /^\d+_\d+$/.test(postId)
    if (!page.externalId || !wellFormed) throw new HttpError(404, 'not_found', { field: 'postId' })
    const key = `${page.id}:${postId}`
    let known = videoCache.get(key)
    if (!known || Date.now() - known.at > VIDEO_FRESH_MS) {
      // Instagram's ids do not name their account: the post must be among this account's own.
      if (page.platform === 'instagram') {
        const posts = await latestPosts(page, false).catch(() => [] as GraphPost[])
        if (!posts.some((post) => post.id === postId) && !(await store.findPostSetting(page.id, postId))) throw new HttpError(404, 'not_found', { field: 'postId' })
      }
      const graph = kit.graph
      const link = await store.findPageLink(page.id)
      const token = pageToken(facebook.tokenKey, link)
      if (!graph || !token) throw new HttpError(409, 'page_not_connected')
      try {
        known = { at: Date.now(), url: await graph.video(postId, token, page.platform) }
      } catch (error) {
        if (error instanceof GraphError && error.tokenGone && link) {
          await store.savePageLink({ ...link, token: null, problem: 'token_gone', updatedAt: new Date() })
          throw new HttpError(409, 'page_not_connected')
        }
        if (error instanceof GraphError) throw new HttpError(502, 'facebook_error', { extra: { code: error.code } })
        throw error
      }
      if (videoCache.size > 500) videoCache.clear()
      videoCache.set(key, known)
    }
    if (!known.url) throw new HttpError(404, 'no_video')
    return { status: 200, body: { url: known.url } }
  })

  /** The versions of a post's settings the app saw (whole numbers, 0 or more), for the settings it names. */
  function readVersions(value: unknown): Partial<PostVersions> {
    if (value === undefined) return {}
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'invalid', { field: 'versions' })
    const versions: Partial<PostVersions> = {}
    for (const [key, version] of Object.entries(value)) {
      if (!(POST_SWITCHES as readonly string[]).includes(key) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
        throw new HttpError(400, 'invalid', { field: 'versions' })
      }
      versions[key as PostSwitch] = version
    }
    return versions
  }

  /**
   * Changes a post's settings: its replies (turned on only with the page active, a running plan with a place
   * free in it and a template), its like, its template. Only the settings sent are written, each on its own, and
   * a page's changes go one at a time in the order they came, so a tap on one setting never undoes another. The
   * app sends the version of each setting it saw (`versions`): one changed since (on another device, by a plan
   * that ended, its template deleted) is not saved but refused, with the post as it is now (409 `stale`, naming
   * the settings refused; the others sent with it are saved), so an older view never overwrites a newer one. A
   * setting already as asked is not refused. A request without versions (an app opened before them) is saved as
   * it comes.
   */
  route('PUT', '/v1/my/pages/:id/posts/:postId', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const page = await ownPage(context)
    const postId = context.params.postId ?? ''
    // Facebook's post ids start with the page's own id: a post of another page cannot be set from here.
    // Instagram's are digits that do not name their account: checked against the account's own posts below.
    const wellFormed = page.platform === 'instagram' ? /^\d{3,40}$/.test(postId) : Boolean(page.externalId) && postId.startsWith(`${page.externalId}_`) && /^\d+_\d+$/.test(postId)
    if (!page.externalId || !wellFormed) throw new HttpError(404, 'not_found', { field: 'postId' })
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['active', 'autoLike', 'templateId', 'versions'])
    if (body.active !== undefined && typeof body.active !== 'boolean') throw new HttpError(400, 'invalid', { field: 'active' })
    if (body.autoLike !== undefined && typeof body.autoLike !== 'boolean') throw new HttpError(400, 'invalid', { field: 'autoLike' })
    if (body.templateId !== undefined && body.templateId !== null && typeof body.templateId !== 'string') throw new HttpError(400, 'invalid', { field: 'templateId' })
    const seenVersions = readVersions(body.versions)

    // The post as Facebook or Instagram show it, for its picture and words (kept, so it still shows once it is no
    // longer among the latest): from the page's copy of its latest posts, however old, so a change waits for Meta
    // only when the copy does not have it.
    const post =
      postsCache.get(page.id)?.posts.find((candidate) => candidate.id === postId) ??
      (await latestPosts(page, false).catch(() => [] as GraphPost[])).find((candidate) => candidate.id === postId) ??
      null
    return kit.pageLock.run(page.id, async () => {
      // Read again in turn: the page's plan may have changed meanwhile.
      const pageNow = await store.findPage(page.id)
      if (!pageNow || pageNow.ownerId !== user.id) throw new HttpError(404, 'not_found')
      const current = await store.findPostSetting(page.id, postId)
      if (page.platform === 'instagram' && !post && !current) throw new HttpError(404, 'not_found', { field: 'postId' })
      // Liking on Instagram needs a permission the business may not have given (Facebook pages like with replies).
      if (page.platform === 'instagram' && body.autoLike === true && !canLike(pageNow, await store.findPageLink(page.id))) throw new HttpError(409, 'like_unavailable')
      let templateId: string | null | undefined
      if (typeof body.templateId === 'string') {
        const template = await store.findTemplate(body.templateId)
        if (!template || template.ownerId !== user.id) throw new HttpError(404, 'not_found', { field: 'templateId' })
        templateId = template.id
      } else if (body.templateId === null) templateId = null
      const wanted = { active: body.active as boolean | undefined, autoLike: body.autoLike as boolean | undefined, templateId }
      const seen = post ? { caption: post.message.slice(0, 2000), image: post.image, link: post.link, reel: post.reel, postedAt: new Date(post.createdAt) } : undefined
      const fresh: PostSetting = {
        id: `${page.id}:${postId}`,
        pageId: page.id,
        postId,
        active: false,
        autoLike: false,
        templateId: null,
        activatedAt: null,
        caption: '',
        image: null,
        link: null,
        reel: false,
        postedAt: null,
        updatedAt: context.now,
        ...seen,
      }

      // Read, decided and saved in one step; a setting changed by something outside this order (a template deleted
      // on another device) between the reading and the saving makes it start again from what is there then.
      for (let attempt = 0; attempt < 3; attempt++) {
        const record = attempt === 0 ? current : await store.findPostSetting(page.id, postId)
        const was = record ?? fresh
        const known = versionsOf(record)
        // The settings asked to change (one already as asked is left as it is).
        const asked = POST_SWITCHES.filter((key) => wanted[key] !== undefined && wanted[key] !== was[key])
        const stale = asked.filter((key) => seenVersions[key] !== undefined && seenVersions[key] !== known[key])
        const go = asked.filter((key) => !stale.includes(key))
        const change: PostChange = { set: defined({ active: go.includes('active') ? wanted.active : undefined, autoLike: go.includes('autoLike') ? wanted.autoLike : undefined, templateId: go.includes('templateId') ? wanted.templateId : undefined }) }
        const templateAfter = change.set.templateId !== undefined ? change.set.templateId : was.templateId
        if (change.set.active === true) {
          if (pageNow.status !== 'active') throw new HttpError(409, 'page_blocked')
          if (!pageNow.plan || pageNow.plan.endsAt <= context.now) throw new HttpError(409, 'no_plan')
          if (!templateAfter) throw new HttpError(409, 'needs_template')
          if ((await store.countActivePosts(page.id)) >= pageNow.plan.postLimit) throw new HttpError(409, 'limit', { extra: { limit: pageNow.plan.postLimit } })
          change.activatedAt = context.now
        }
        // A post without a template cannot answer.
        if (!templateAfter && (change.set.active ?? was.active)) change.set.active = false
        // Turned on or off by its owner: no reason of Welambot's to show any more.
        if (change.set.active !== undefined) change.offReason = null
        const answer = (setting: PostSetting | null) => {
          if (stale.length) throw new HttpError(409, 'stale', { extra: { fields: stale, post: postJson(post, setting) } })
          return { status: 200, body: { post: postJson(post, setting) } }
        }
        // Nothing to save: every setting sent is already as asked, or was refused.
        if (!Object.keys(change.set).length) return answer(record)
        if (seen) change.seen = seen
        const saved = await store.changePostSetting(fresh, change, known, context.now)
        if (!saved) continue
        logChanges(context, [{ before: was, after: saved }], 'customer')
        return answer(saved)
      }
      // Changed again and again meanwhile: refused, with the post as it is now.
      const latest = await store.findPostSetting(page.id, postId)
      throw new HttpError(409, 'stale', { extra: { fields: POST_SWITCHES.filter((key) => wanted[key] !== undefined), post: postJson(post, latest) } })
    })
  })

  /**
   * Turns off the replies of every post of the page (in turn with the page's other changes); returns their ids, so
   * the app can offer to undo, and each one's settings as they are now.
   */
  route('POST', '/v1/my/pages/:id/posts/off', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const page = await ownPage(context)
    const changes = await kit.pageLock.run(page.id, () => store.deactivatePosts(page.id, null, context.now))
    logChanges(context, changes, 'all_off')
    return { status: 200, body: { ids: changes.map(({ after }) => after.postId), posts: changedJson(changes) } }
  })

  /**
   * Starts the free plan, for the days an admin set, on every page of the account that can have it (active, no
   * plan running, never had it), all at once, with one tap: once per Facebook account, while an admin offers
   * it (nothing is given at sign-in). The account and those pages are marked (free.ts), for good. Returns the
   * account's pages after.
   */
  async function startFree(context: Context, user: User): Promise<Page[]> {
    return kit.pageLock.run(`free:${user.id}`, async () => {
      const pkg = await store.findPackage('free')
      if (!pkg || !pkg.enabled || !pkg.days) throw new HttpError(409, 'free_off')
      const pages = await store.listPages({ limit: 100, ownerId: user.id, now: context.now })
      const state = await freeState(store, freeKey, user, pages)
      if (state.account) throw new HttpError(409, 'free_used')
      const plan = freePlan(pkg, context.now)
      const started: Page[] = []
      for (const listed of pages) {
        if (state.pages.has(listed.id)) continue
        const saved = await kit.pageLock.run(listed.id, async () => {
          // Checked again under the page's lock: a plan bought a moment ago is not replaced.
          const page = await store.findPage(listed.id)
          if (!page || page.ownerId !== user.id || freeProblem(page, pkg, context.now)) return null
          return store.updatePage(page.id, { plan, freeTrialAt: context.now }, context.now)
        })
        if (saved) started.push(saved)
      }
      if (!started.length) throw new HttpError(409, pages.length ? 'has_plan' : 'no_pages')
      await store.saveFreeMarks([{ id: personMark(freeKey, user), at: context.now }, ...started.map((page) => ({ id: pageMark(freeKey, page), at: context.now }))])
      event(context, 'activity', 'plan.free_started', { details: { pages: started.map((page) => page.id), days: pkg.days } })
      return store.listPages({ limit: 100, ownerId: user.id, now: context.now })
    })
  }

  /** The account's pages as the app reads them (each with its connection and whether it has had the free plan). */
  async function myPagesJson(user: User, pages: readonly Page[], now: Date) {
    const [linked, free] = await Promise.all([store.listPageLinks(pages.map((page) => page.id)), freeState(store, freeKey, user, pages)])
    const links = new Map(linked.map((link) => [link.pageId, link]))
    return { pages: pages.map((page) => myPageJson(page, links.get(page.id) ?? null, now, free.pages.has(page.id))), freeUsed: free.account }
  }

  route('POST', '/v1/my/free', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const pages = await startFree(context, user)
    return { status: 200, body: await myPagesJson(user, pages, context.now) }
  })

  /**
   * The free plan started from one page (the app before it was started for all pages at once): the same, for
   * all of them; this page's plan running already is said first. Answers with this page.
   */
  route('POST', '/v1/my/pages/:id/free', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const own = await ownPage(context)
    if (own.plan && own.plan.endsAt > context.now) throw new HttpError(409, 'has_plan')
    const pages = await startFree(context, user)
    const { pages: json } = await myPagesJson(user, pages, context.now)
    const page = json.find((entry) => entry.id === own.id)
    if (!page) throw new HttpError(404, 'not_found')
    return { status: 200, body: { page } }
  })

  /**
   * Moves the page's paid plan to another of the customer's pages (the free plan stays where it is). The
   * posts of the page it leaves stop answering (each shows why); the answer has their settings as they are now.
   */
  route('POST', '/v1/my/pages/:id/transfer', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const own = await ownPage(context)
    const body = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(body, ['toPageId'])
    const toId = typeof body.toPageId === 'string' ? body.toPageId : ''
    if (!toId) throw new HttpError(404, 'not_found', { field: 'toPageId' })
    return kit.pageLock.runBoth(own.id, toId, async () => {
      // Read again under the lock (a plan may have changed meanwhile).
      const from = (await store.findPage(own.id)) ?? own
      const to = await store.findPage(toId)
      if (!to || to.ownerId !== user.id) throw new HttpError(404, 'not_found', { field: 'toPageId' })
      if (from.status !== 'active' || to.status !== 'active') throw new HttpError(409, 'page_blocked')
      const problem = transferProblem(from, to, context.now)
      if (problem) throw new HttpError(409, problem)
      const plan: PagePlan = { ...(from.plan as PagePlan), source: 'transfer' }
      await store.updatePage(to.id, { plan }, context.now)
      await store.updatePage(from.id, { plan: null }, context.now)
      const stopped = await store.deactivatePosts(from.id, 'no_plan', context.now)
      logChanges(context, stopped, 'plan_transferred')
      event(context, 'activity', 'page.plan_transferred', { details: { fromPageId: from.id, toPageId: to.id, stopped: stopped.length } })
      // The posts it stopped, as the app takes them in.
      return { status: 200, body: { ok: true, posts: changedJson(stopped) } }
    })
  })

  // ------------------------------------------------------------------ templates
  /**
   * A template's fields from the app. The private message is blocks in the owner's order (text, voice, pictures;
   * each kind once; at least one while the message is on), each with what it carries: the text fits Instagram's
   * limit (1000 bytes: about 500 Kurdish letters), so one template works on both; the recording is a WAV file,
   * the pictures are the customer's own uploads. Content without its block is refused, so nothing is kept that
   * nothing uses. The questions and the Arabic texts (answers.ts) come as before: an app that does not send them
   * leaves the template's as they are. An app tab opened before blocks sends `dmSend` and `imageButton` instead;
   * they are read as the blocks they meant, and the voice the template already has is kept. One opened before
   * products and order forms were taken out of Welambot may still send them (`products`, `order`, a products
   * block): they are left out.
   */
  async function readTemplate(body: Record<string, unknown>, user: User, existing: Template | null) {
    onlyFields(body, ['name', 'replies', 'tag', 'dm', 'dmText', 'images', 'repliesAr', 'dmTextAr', 'topics', 'order', 'blocks', 'headline', 'moreButton', 'voice', 'products', 'dmSend', 'imageButton'])
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > NAME_MAX) throw new HttpError(400, 'invalid', { field: 'name' })
    if (!Array.isArray(body.replies)) throw new HttpError(400, 'invalid', { field: 'replies' })
    const replies = body.replies.map((reply) => (typeof reply === 'string' ? reply.trim() : '')).filter(Boolean)
    if (!replies.length || replies.length > REPLIES_MAX || replies.some((reply) => reply.length > TEXT_MAX)) throw new HttpError(400, 'invalid', { field: 'replies' })
    const tag = body.tag === true
    const dm = body.dm === true
    const dmText = typeof body.dmText === 'string' ? body.dmText.trim() : ''
    if (dmText.length > TEXT_MAX || Buffer.byteLength(dmText, 'utf8') > INSTAGRAM_TEXT_BYTES) throw new HttpError(400, 'invalid', { field: 'dmText' })

    const images = readImages(body.images, 'images')
    // The blocks: as the app composed them, or (a tab opened before blocks) from what it sends.
    let blocks: ReplyBlock[]
    if (body.blocks !== undefined) blocks = readBlocks(Array.isArray(body.blocks) ? body.blocks.filter((block) => block !== 'products') : body.blocks, 'blocks', REPLY_BLOCKS)
    else {
      const send = body.dmSend === undefined ? (images.length ? (existing && legacyFields(existing).dmSend === 'images' ? 'images' : 'both') : 'text') : readDmSend(body.dmSend)
      const kept = (existing?.blocks ?? []).filter((block) => block === 'voice')
      blocks = [...(send === 'images' ? [] : (['text'] as const)), ...(send === 'text' ? [] : (['images'] as const)), ...kept]
    }
    const voice = body.voice === undefined ? (existing?.voice ?? null) : readVoice(body.voice, 'voice')
    // Content only with its block, and only with the private message; the message, while it is on, needs a block and what each one carries.
    if (!dm && images.length) throw new HttpError(400, 'invalid', { field: 'images' })
    if (!dm && voice) throw new HttpError(400, 'invalid', { field: 'voice' })
    if (images.length && !blocks.includes('images')) throw new HttpError(400, 'invalid', { field: 'images' })
    if (voice && !blocks.includes('voice')) throw new HttpError(400, 'invalid', { field: 'voice' })
    if (dm) {
      if (!blocks.length) throw new HttpError(400, 'invalid', { field: 'blocks' })
      if (blocks.includes('text') && !dmText) throw new HttpError(400, 'invalid', { field: 'dmText' })
      if (blocks.includes('images') && !images.length) throw new HttpError(400, 'invalid', { field: 'images' })
      if (blocks.includes('voice') && !voice) throw new HttpError(400, 'invalid', { field: 'voice' })
    }
    const headline = body.headline === undefined ? (existing?.headline ?? '') : typeof body.headline === 'string' ? body.headline.trim() : null
    if (headline === null || [...headline].length > HEADLINE_MAX) throw new HttpError(400, 'invalid', { field: 'headline' })
    // The button's words (an app tab opened before blocks calls it `imageButton`, and only has one with pictures).
    const buttonField = body.moreButton !== undefined || body.imageButton === undefined ? 'moreButton' : 'imageButton'
    const rawButton = body.moreButton !== undefined ? body.moreButton : body.imageButton !== undefined ? body.imageButton : (existing?.moreButton ?? '')
    if (typeof rawButton !== 'string') throw new HttpError(400, 'invalid', { field: buttonField })
    if ([...rawButton.trim()].length > BUTTON_MAX) throw new HttpError(400, 'invalid', { field: buttonField })
    // An older tab has a button only with pictures (no pictures, no button), as before.
    const moreButton = body.blocks === undefined && body.moreButton === undefined && !images.length ? '' : rawButton.trim()
    const arabic = readArabic(body)
    const topics = body.topics === undefined ? (existing?.topics ?? []) : readTopics(body.topics)
    // Every picture and recording, the message's and the questions', is one of the customer's own uploads.
    const recordings = [...(voice ? [voice.media, ...(voice.mediaAr ? [voice.mediaAr] : [])] : []), ...topicVoices(topics)]
    const pictures = [...new Set([...images, ...topicImages(topics), ...recordings])]
    const owned = pictures.length ? await store.findOwnMedia(user.id, pictures) : []
    if (owned.length !== pictures.length) throw new HttpError(404, 'not_found', { field: 'images' })
    // A recording's length is the file's, not the app's word for it.
    const secondsOf = new Map(owned.map((media) => [media.id, media.seconds]))
    const timed = (found: TemplateVoice | null): TemplateVoice | null =>
      found ? { ...found, seconds: Math.max(secondsOf.get(found.media) ?? 1, found.mediaAr ? (secondsOf.get(found.mediaAr) ?? 1) : 1) } : null
    return {
      name,
      replies,
      repliesAr: body.repliesAr === undefined ? (existing?.repliesAr ?? []) : arabic.repliesAr,
      tag,
      dm,
      dmText,
      dmTextAr: body.dmTextAr === undefined ? (existing?.dmTextAr ?? '') : arabic.dmTextAr,
      blocks,
      headline,
      moreButton,
      voice: timed(voice),
      images,
      topics: topics.map((topic) => ({ ...topic, voice: timed(topic.voice) })),
    }
  }

  route('POST', '/v1/my/templates', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const fields = await readTemplate(asObject(await readJson(context.request, TEMPLATE_BODY_LIMIT)), user, null)
    if ((await store.listTemplates(user.id)).length >= TEMPLATES_MAX) throw new HttpError(409, 'too_many_templates')
    const template: Template = { id: newId('tpl'), ownerId: user.id, ...fields, createdAt: context.now, updatedAt: context.now }
    await store.saveTemplate(template)
    event(context, 'activity', 'template.created', { details: { templateId: template.id } })
    return { status: 201, body: { template: templateJson(template) } }
  })

  async function ownTemplate(context: Context): Promise<Template> {
    const { user } = signedIn(context)
    const template = await store.findTemplate(context.params.id ?? '')
    if (!template || template.ownerId !== user.id) throw new HttpError(404, 'not_found')
    return template
  }

  route('PUT', '/v1/my/templates/:id', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const template = await ownTemplate(context)
    const fields = await readTemplate(asObject(await readJson(context.request, TEMPLATE_BODY_LIMIT)), user, template)
    const saved: Template = { ...template, ...fields, updatedAt: context.now }
    await store.saveTemplate(saved)
    return { status: 200, body: { template: templateJson(saved) } }
  })

  route('DELETE', '/v1/my/templates/:id', 'customer', async (context) => {
    const { user } = signedIn(context)
    limitWrites(user)
    const template = await ownTemplate(context)
    // Posts that used it stop answering: they have no texts left to send (each shows why). The app takes in
    // each one's settings as they are now.
    const released = await store.releaseTemplate(template.id, context.now)
    await store.deleteTemplate(template.id)
    logChanges(context, released, 'template_deleted')
    event(context, 'activity', 'template.deleted', { details: { templateId: template.id, released: released.length } })
    return { status: 200, body: { released: released.length, posts: changedJson(released) } }
  })

  // ------------------------------------------------------------------ pictures and recordings for private messages
  /**
   * A picture or a voice recording for a template: the bytes as they are, checked to be what they say. A picture
   * is a JPEG or PNG (the app makes it a JPEG of at most 1600 pixels first); a recording is a WAV file of plain
   * 16-bit PCM, one channel, at most 22,050 Hz, 2 minutes and 6 MB, as the app's encoder writes it (its length
   * comes from the file). It is kept under a random id that is also its public address, so Meta can fetch it.
   * Files no template uses are deleted after a day (sweep.ts).
   */
  route('POST', '/v1/my/media', 'customer', async (context) => {
    const { user } = signedIn(context)
    const hit = uploads.hit(user.id)
    if (!hit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, hit.retryAfter)) } })
    const type = (header(context.request, 'content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
    if (!(MEDIA_TYPES as readonly string[]).includes(type)) throw new HttpError(415, 'image_required')
    if (type === 'audio/wav') {
      const bytes = await readRaw(context.request, VOICE_BYTES_MAX)
      const wav = wavInfo(bytes)
      if (!wav || wav.seconds > VOICE_SECONDS_MAX || wav.seconds < VOICE_SECONDS_MIN) throw new HttpError(400, 'invalid_audio')
      if ((await store.countMediaOf(user.id, 'voice')) >= VOICE_PER_USER) throw new HttpError(409, 'too_many_recordings')
      const id = `${randomBytes(16).toString('base64url')}.wav`
      const seconds = Math.ceil(wav.seconds)
      await store.addMedia({ id, ownerId: user.id, type: 'audio/wav', size: bytes.length, width: 0, height: 0, seconds, data: bytes, createdAt: context.now })
      event(context, 'activity', 'media.uploaded', { details: { size: bytes.length, seconds, kind: 'voice' } })
      return { status: 201, body: { voice: { id, url: mediaUrl(facebook.apiUrl, id), seconds } } }
    }
    const bytes = await readRaw(context.request, MEDIA_BYTES_MAX)
    const info = imageInfo(bytes)
    if (!info || info.type !== type) throw new HttpError(400, 'invalid_image')
    if (info.width < MEDIA_SIDE_MIN || info.height < MEDIA_SIDE_MIN || info.width > MEDIA_SIDE_MAX || info.height > MEDIA_SIDE_MAX) throw new HttpError(400, 'invalid_image')
    if ((await store.countMediaOf(user.id, 'image')) >= MEDIA_PER_USER) throw new HttpError(409, 'too_many_images')
    const id = `${randomBytes(16).toString('base64url')}.${type === 'image/png' ? 'png' : 'jpg'}`
    await store.addMedia({ id, ownerId: user.id, type: type as MediaType, size: bytes.length, width: info.width, height: info.height, seconds: 0, data: bytes, createdAt: context.now })
    event(context, 'activity', 'media.uploaded', { details: { size: bytes.length, width: info.width, height: info.height } })
    return { status: 201, body: { image: { id, url: mediaUrl(facebook.apiUrl, id), width: info.width, height: info.height } } }
  })

  // The picture or recording itself, for anyone with its address (Meta, when it delivers a message; the app's preview).
  route('GET', '/v1/media/:file', 'public', async (context) => {
    const file = context.params.file ?? ''
    if (!MEDIA_ID.test(file)) throw new HttpError(404, 'not_found')
    const media = await store.findMedia(file)
    if (!media) throw new HttpError(404, 'not_found')
    return {
      status: 200,
      bytes: media.data,
      headers: { 'Content-Type': media.type, 'Cache-Control': 'public, max-age=31536000, immutable', ETag: `"${file}"` },
    }
  })
}
