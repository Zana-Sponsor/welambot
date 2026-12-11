import { ApiError, apiCall } from './api'
import type { Post, PostOffReason } from './demo'

/*
 * A post's settings on Welambot's server (live): its replies, its like, its template. A tap shows at once and is
 * saved in turn: one request per post at a time, so the server gets a post's taps in the order they were made;
 * taps made while one is on its way go together after it (the last of each setting; one undone meanwhile, not at
 * all), and a tap on a setting a change to many posts at once is changing (all off) waits for that change's answer.
 * The server keeps a version of each setting, and every answer about a post (its save, the page's posts read
 * again, a change to many posts at once) brings them: a setting is taken from an answer only when its version there
 * is not older than the one already known, so an older answer never puts back an older value. A setting being
 * changed here shows the change until its own answer comes. A save the server refuses (or that fails) goes back to
 * the server's own value, and its message shows; one refused because that setting was changed elsewhere meanwhile
 * shows the server's latest state, with a message of its own (live.ts: syncError).
 */

export type PostField = 'active' | 'autoLike' | 'templateId'
type Switches = Pick<Post, PostField>
type Versions = Record<PostField, number>

const FIELDS: readonly PostField[] = ['active', 'autoLike', 'templateId']
const REASONS: readonly PostOffReason[] = ['plan_ended', 'template_deleted', 'no_plan']

/** A post's settings as the server sends them (older servers: no versions, no reason). */
export interface ServerSwitches {
  active: boolean
  autoLike: boolean
  templateId: string | null
  versions?: Partial<Versions>
  offReason?: string | null
}

/** The settings of a post a change to many posts at once answers with (all off, a template deleted, a plan moved). */
export type ServerPostSwitches = ServerSwitches & { id: string; pageId?: string }

interface Known extends Switches {
  versions: Versions
  offReason: PostOffReason | null
}

interface Entry {
  pageId: string
  /** As the server last said (the newest version of each setting). */
  known: Known
  /** Taps not sent yet: the last of each setting. */
  waiting: Partial<Switches>
  /** The request on its way, if any. */
  sending: Partial<Switches> | null
  /** Settings a change to many posts at once is changing: shown as it made them until it answers. */
  held: Set<PostField>
}

export interface PostSyncHost {
  posts(): readonly Post[]
  setPosts(posts: Post[]): void
  /** A template's real id once the server has given it (a new one has a stand-in until then). */
  resolveId(id: string | null): Promise<string | null>
  /** A save refused or failed: its message. */
  fail(error: unknown): void
}

const isSwitches = (value: unknown): value is ServerSwitches =>
  typeof value === 'object' && value !== null && typeof (value as ServerSwitches).active === 'boolean' && typeof (value as ServerSwitches).autoLike === 'boolean'

function knownOf(data: ServerSwitches): Known {
  const versions = data.versions ?? {}
  return {
    active: data.active,
    autoLike: data.autoLike,
    templateId: data.templateId,
    versions: { active: versions.active ?? 0, autoLike: versions.autoLike ?? 0, templateId: versions.templateId ?? 0 },
    offReason: REASONS.find((reason) => reason === data.offReason) ?? null,
  }
}

export function createPostSync(host: PostSyncHost) {
  const entries = new Map<string, Entry>()
  /** An older server, which does not take versions: saves go without them. */
  let plain = false

  /** The post's entry; one the server has said nothing of yet starts from it as shown before the change, at version 0. */
  function entryOf(post: Post): Entry {
    let entry = entries.get(post.id)
    if (!entry) {
      entry = { pageId: post.pageId, known: knownOf({ active: post.active, autoLike: post.autoLike, templateId: post.templateId, offReason: post.offReason ?? null }), waiting: {}, sending: null, held: new Set() }
      entries.set(post.id, entry)
    }
    return entry
  }

  const changing = (entry: Entry, field: PostField) => field in entry.waiting || (entry.sending !== null && field in entry.sending) || entry.held.has(field)

  /**
   * What the server says of a post: each setting taken when its version is not older than the one known (a server
   * from before versions: always). A post not known yet is taken as it is, when its page is known.
   */
  function learn(id: string, data: ServerSwitches, pageId?: string): void {
    const incoming = knownOf(data)
    const entry = entries.get(id)
    if (!entry) {
      if (pageId) entries.set(id, { pageId, known: incoming, waiting: {}, sending: null, held: new Set() })
      return
    }
    const { known } = entry
    const newer = (field: PostField) => plain || incoming.versions[field] >= known.versions[field]
    // Why its replies are off goes with their version.
    if (newer('active')) {
      known.active = incoming.active
      known.offReason = incoming.offReason
      known.versions.active = incoming.versions.active
    }
    if (newer('autoLike')) {
      known.autoLike = incoming.autoLike
      known.versions.autoLike = incoming.versions.autoLike
    }
    if (newer('templateId')) {
      known.templateId = incoming.templateId
      known.versions.templateId = incoming.versions.templateId
    }
  }

  /** A post as shown: each setting as the server has it, except one being changed here, which shows the change. */
  function shown(post: Post): Post {
    const entry = entries.get(post.id)
    if (!entry) return post
    const { known } = entry
    return {
      ...post,
      active: changing(entry, 'active') ? post.active : known.active,
      autoLike: changing(entry, 'autoLike') ? post.autoLike : known.autoLike,
      templateId: changing(entry, 'templateId') ? post.templateId : known.templateId,
      offReason: known.offReason,
    }
  }

  function show(ids: ReadonlySet<string>): void {
    host.setPosts(host.posts().map((post) => (ids.has(post.id) ? shown(post) : post)))
  }

  /**
   * Sends the post's taps waiting, if none is on its way and none is of a setting a change to many posts is still
   * changing (it goes once that change answers, from the version it gives); then the ones made meanwhile, and so on.
   */
  async function send(id: string): Promise<void> {
    const entry = entries.get(id)
    if (!entry || entry.sending || [...entry.held].some((field) => field in entry.waiting)) return
    // A tap undone before it went (on, then off again) has nothing to save (it shows the server's value already).
    for (const field of FIELDS) if (field in entry.waiting && entry.waiting[field] === entry.known[field]) delete entry.waiting[field]
    if (!Object.keys(entry.waiting).length) return
    const sending = entry.waiting
    entry.waiting = {}
    entry.sending = sending
    try {
      const versions = Object.fromEntries(FIELDS.filter((field) => field in sending).map((field) => [field, entry.known.versions[field]]))
      const body = { ...sending, ...(sending.templateId !== undefined ? { templateId: await host.resolveId(sending.templateId) } : {}), ...(plain ? {} : { versions }) }
      const { post } = await apiCall<{ post: ServerSwitches }>(`/v1/my/pages/${encodeURIComponent(entry.pageId)}/posts/${encodeURIComponent(id)}`, { method: 'PUT', body })
      learn(id, post)
    } catch (error) {
      if (!plain && error instanceof ApiError && error.status === 400 && error.code === 'unknown_field' && error.field === 'versions') {
        // A server from before versions: the same taps again, without them.
        plain = true
        entry.waiting = { ...sending, ...entry.waiting }
      } else {
        // Changed elsewhere meanwhile: the server's latest state comes with the refusal.
        if (error instanceof ApiError && error.code === 'stale' && isSwitches(error.details.post)) learn(id, error.details.post)
        host.fail(error)
      }
    } finally {
      entry.sending = null
      // Each setting as the server has it now (back to it, if refused), except a newer tap, which goes next.
      show(new Set([id]))
      if (Object.keys(entry.waiting).length) void send(id)
    }
  }

  return {
    /** A tap on a post (`before`: the post as shown before it; the tap shows already): saved in turn. */
    change(before: Post, patch: Partial<Switches>): void {
      Object.assign(entryOf(before).waiting, patch)
      void send(before.id)
    },
    /**
     * A page's posts as read from the server: what each says of its settings taken as an answer is; shown with the
     * taps under way (a setting being changed keeps the value shown for it).
     */
    loaded(posts: readonly { post: Post; data: ServerSwitches }[]): Post[] {
      const before = new Map(host.posts().map((post) => [post.id, post]))
      return posts.map(({ post, data }) => {
        learn(post.id, data, post.pageId)
        const was = before.get(post.id)
        return shown(was ? { ...post, active: was.active, autoLike: was.autoLike, templateId: was.templateId } : post)
      })
    },
    /** A change to many posts at once (shown already): those settings stay as it made them until it answers. */
    hold(ids: readonly string[], fields: readonly PostField[]): void {
      for (const post of host.posts()) {
        if (!ids.includes(post.id)) continue
        const entry = entryOf(post)
        for (const field of fields) entry.held.add(field)
      }
    },
    /**
     * That change answered (with the posts it changed, when it worked): each post as the server has it now; a tap
     * made meanwhile goes now.
     */
    release(ids: readonly string[], fields: readonly PostField[], answer: readonly ServerPostSwitches[] = []): void {
      for (const item of answer) learn(item.id, item, item.pageId)
      for (const id of ids) {
        const entry = entries.get(id)
        if (entry) for (const field of fields) entry.held.delete(field)
      }
      show(new Set([...ids, ...answer.map((item) => item.id)]))
      for (const id of ids) if (Object.keys(entries.get(id)?.waiting ?? {}).length) void send(id)
    },
  }
}
