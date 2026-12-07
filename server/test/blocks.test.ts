import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { APP_TEXTS } from '../src/answers.ts'
import { GraphError } from '../src/graph.ts'
import { OFFER_LIFE_MS, tapsIn } from '../src/replies.ts'
import { restSteps, SEQUENCE_MAX } from '../src/sequence.ts'
import type { OfferRest } from '../src/types.ts'
import { FakeGraph, IG_ACCOUNT, IG_MEDIA, PAGE_FB, POST } from './fake-graph.ts'
import { jpeg, wav } from './fixtures.ts'
import { call, type Running, SITE, startApp } from './helpers.ts'

/*
 * Private replies made of blocks (text, voice, pictures): the recordings (WAV) a template holds, checked; the
 * first message each first block gives on Facebook and Instagram; what the buyer's first tap brings, once, in the
 * owner's order; and what is kept in the log. With the fake Meta of fake-graph.ts.
 */

const SECRET = 'test-app-secret'
const KEY = randomBytes(32)
const IG_CONFIG = '4262234680578916'
const API = 'https://api.welambot.com'

let app: Running
let graph: FakeGraph
let counter = 0

beforeEach(async () => {
  graph = new FakeGraph()
  app = await startApp({ facebook: { appSecret: SECRET, tokenKey: KEY, configId: '998877665544', igConfigId: IG_CONFIG }, graph, random: () => 0 })
  await app.store.saveAppSettings({ ...(await app.store.getAppSettings()), instagram: true })
})

afterEach(async () => {
  await app.close()
})

// ------------------------------------------------------------------ the fake Meta's side

async function visit(path: string, ...cookies: string[]) {
  const cookie = cookies.filter(Boolean).join('; ')
  const response = await fetch(app.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
  return { status: response.status, location: response.headers.get('location') ?? '', cookies: response.headers.getSetCookie() }
}
const cookiePart = (cookies: string[], name: string) => cookies.find((line) => line.startsWith(`${name}=`))?.split(';')[0] ?? ''

async function signInWithFacebook() {
  const start = await visit('/v1/auth/facebook/start')
  const state = new URL(start.location).searchParams.get('state') ?? ''
  const back = await visit(`/v1/auth/facebook/callback?code=CODE-1&state=${state}`, cookiePart(start.cookies, 'wb_fb_state'))
  return cookiePart(back.cookies, 'wb_session')
}

async function connectInstagram(session: string) {
  const start = await visit('/v1/auth/instagram/start?next=%2Fhome', session)
  const state = new URL(start.location).searchParams.get('state') ?? ''
  await visit(`/v1/auth/facebook/callback?code=IG-CODE-1&state=${state}`, session, cookiePart(start.cookies, 'wb_fb_state'))
}

async function notify(body: unknown) {
  const raw = JSON.stringify(body)
  const response = await fetch(`${app.base}/v1/facebook/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` },
    body: raw,
  })
  assert.equal(response.status, 200)
}

const fbComment = (id: string, text = 'How much is it?', from = 'psid_77') => ({
  object: 'page',
  entry: [{ id: PAGE_FB, time: 1764320000, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: id, post_id: POST, parent_id: POST, from: { id: from, name: 'Sara Ali' }, message: text } }] }],
})

const igComment = (id: string, text = 'How much is it?') => ({
  object: 'instagram',
  entry: [{ id: IG_ACCOUNT, time: 1764320000, changes: [{ field: 'comments', value: { id, text, from: { id: 'igsid_5', username: 'sara.k' }, media: { id: IG_MEDIA, media_product_type: 'FEED' } } }] }],
})

type Who = { from?: string; mid?: string; platform?: 'facebook' | 'instagram' }
/** What Meta sends for something the buyer did in the conversation (a `messaging` event of the page or the account). */
const messaging = (who: Who, event: Record<string, unknown>) => {
  const instagram = who.platform === 'instagram'
  const account = instagram ? IG_ACCOUNT : PAGE_FB
  return {
    object: instagram ? 'instagram' : 'page',
    entry: [{ id: account, time: 1764320000, messaging: [{ sender: { id: who.from ?? (instagram ? 'igsid_5' : 'psid_77') }, recipient: { id: account }, timestamp: 1764320000, ...event }] }],
  }
}
/** A tap on a quick reply (a `messages` event); each tap has its own message id unless the test says otherwise. */
const quick = (payload: string, who: Who = {}) => messaging(who, { message: { mid: who.mid ?? `q_${++counter}`, text: 'tap', quick_reply: { payload } } })
/** A tap on a card's button (a `messaging_postbacks` event). */
const postback = (payload: string, who: Who = {}) => messaging(who, { postback: { mid: who.mid ?? `p_${++counter}`, title: 'tap', payload } })
/** The buyer's own words (a first reply). */
const chat = (text: string, who: Who = {}) => messaging(who, { message: { mid: who.mid ?? `c_${++counter}`, text } })

const as = (cookie: string) => ({
  get: (path: string) => call(app.base, 'GET', path, { cookie }),
  post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
  put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  upload: async (bytes: Buffer, type: string) => {
    const response = await fetch(`${app.base}/v1/my/media`, { method: 'POST', headers: { origin: SITE, cookie, 'content-type': type }, body: bytes })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  },
})

/** The console's activity log, once the events written in the background are in. */
async function activity() {
  await new Promise((resolve) => setTimeout(resolve, 20))
  return app.store.listEvents({ kind: 'activity', limit: 200 })
}

// ------------------------------------------------------------------ a seller with a page, pictures and recordings

interface Seller {
  me: ReturnType<typeof as>
  pageId: string
  pictures: string[]
  voice: string
  voiceAr: string
  /** Makes a template with these fields and switches the page's post on with it; returns its JSON. */
  publish(fields: Record<string, unknown>): Promise<{ id: string; [key: string]: unknown }>
  platform: 'facebook' | 'instagram'
}

/** A page (or an Instagram account) on a paid plan (or the free one), with pictures and two recordings already uploaded. */
async function seller({ platform = 'facebook', paid = true, pictures = 6 }: { platform?: 'facebook' | 'instagram'; paid?: boolean; pictures?: number } = {}): Promise<Seller> {
  const session = await signInWithFacebook()
  const me = as(session)
  if (platform === 'instagram') {
    await connectInstagram(session)
    graph.recipientId = 'igsid_5'
  }
  const page = await app.store.findPageByExternalId(platform, platform === 'instagram' ? IG_ACCOUNT : PAGE_FB)
  const pageId = page?.id ?? ''
  assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
  if (paid) {
    const free = (await app.store.findPage(pageId))?.plan
    assert.ok(free)
    await app.store.updatePage(pageId, { plan: { ...free, packageId: 'pro', source: 'admin' } }, app.clock.now())
  }
  const ids: string[] = []
  for (let n = 0; n < pictures; n++) ids.push((await me.upload(jpeg(600 + n, 400), 'image/jpeg')).body.image.id)
  const voice = (await me.upload(wav(3), 'audio/wav')).body.voice.id as string
  const voiceAr = (await me.upload(wav(2), 'audio/wav')).body.voice.id as string
  return {
    me,
    pageId,
    pictures: ids,
    voice,
    voiceAr,
    platform,
    async publish(fields) {
      const made = await me.post('/v1/my/templates', { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', dmTextAr: 'السعر 25,000 دينار.', ...fields })
      assert.equal(made.status, 201, JSON.stringify(made.body))
      const post = platform === 'instagram' ? IG_MEDIA : POST
      const on = await me.put(`/v1/my/pages/${pageId}/posts/${post}`, { active: true, autoLike: false, templateId: made.body.template.id })
      assert.equal(on.status, 200, JSON.stringify(on.body))
      return made.body.template
    },
  }
}

const mediaUrl = (id: string) => `${API}/v1/media/${id}`

type Sent = { text?: string; attachment?: { type: string; url: string }; cards?: { title: string; subtitle: string; imageUrl: string; buttons: { title: string; payload: string }[] }[]; quickReplies?: { title: string; payload: string }[] }
/** The private replies Meta was given, in order. */
const privateReplies = () => graph.named('privateReply').map((entry) => entry.args[3] as Sent)
/** The one message the first comment got. */
const firstMessage = () => privateReplies()[0] as Sent
/** The payload of a message's first quick reply (the continue button), or of a card's first button. */
const continuePayload = (message: Sent) => message.quickReplies?.[0]?.payload ?? message.cards?.[0]?.buttons.at(-1)?.payload ?? ''

/** What the page sent after the first message, in order: [kind, detail]. */
function sequence(from = 0) {
  return graph.calls.slice(from).flatMap((call): [string, unknown][] => {
    switch (call.name) {
      case 'sendMessage':
        return [['text', (call.args[3] as { text: string }).text]]
      case 'sendAttachment':
        return [[(call.args[4] as { type: string }).type, (call.args[4] as { url: string }).url]]
      case 'sendImages':
        return [['images', call.args[4]]]
      default:
        return []
    }
  })
}

// ------------------------------------------------------------------ recordings

describe('voice recordings: WAV files, checked', () => {
  test('a recording is kept under a random id ending in .wav, with its length from the file, and served as audio/wav', async () => {
    const me = as(await signInWithFacebook())
    const bytes = wav(3)
    const made = await me.upload(bytes, 'audio/wav')
    assert.equal(made.status, 201, JSON.stringify(made.body))
    assert.match(made.body.voice.id, /^[A-Za-z0-9_-]{22}\.wav$/)
    assert.equal(made.body.voice.url, `${API}/v1/media/${made.body.voice.id}`)
    assert.equal(made.body.voice.seconds, 3)
    const served = await fetch(`${app.base}/v1/media/${made.body.voice.id}`)
    assert.equal(served.status, 200)
    assert.equal(served.headers.get('content-type'), 'audio/wav')
    assert.match(served.headers.get('cache-control') ?? '', /public, max-age=31536000, immutable/)
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), bytes, 'the same bytes')
    const head = await fetch(`${app.base}/v1/media/${made.body.voice.id}`, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-length'), String(bytes.length))
    assert.equal(head.headers.get('content-type'), 'audio/wav')
    // A recording is no picture: ids end in their own extension and nothing else is served.
    assert.equal((await fetch(`${app.base}/v1/media/${'A'.repeat(22)}.wav`)).status, 404)
    assert.equal((await fetch(`${app.base}/v1/media/${'A'.repeat(22)}.mp3`)).status, 404)
    const signedOut = await fetch(`${app.base}/v1/my/media`, { method: 'POST', headers: { origin: SITE, 'content-type': 'audio/wav' }, body: bytes })
    assert.equal(signedOut.status, 401)
  })

  test('the header is checked: RIFF/WAVE, mono, 16-bit PCM, at most 22,050 Hz, 0.5 seconds to 2 minutes, 6 MB', async () => {
    const me = as(await signInWithFacebook())
    const refused = async (bytes: Buffer, status = 400, error = 'invalid_audio') => {
      const answer = await me.upload(bytes, 'audio/wav')
      assert.equal(answer.status, status, JSON.stringify(answer.body))
      assert.equal(answer.body.error, error)
    }
    assert.equal((await me.upload(wav(120), 'audio/wav')).status, 201, 'exactly 2 minutes')
    assert.equal((await me.upload(wav(0.5), 'audio/wav')).status, 201, 'half a second')
    assert.equal((await me.upload(wav(5, { rate: 16_000 }), 'audio/wav')).status, 201, 'a lower rate')
    await refused(wav(121))
    await refused(wav(0.2))
    await refused(wav(5, { rate: 44_100 }))
    await refused(wav(5, { rate: 24_000 }))
    await refused(wav(5, { channels: 2 }))
    await refused(wav(5, { bits: 8 }))
    await refused(wav(5, { bits: 24 }))
    await refused(wav(5, { format: 3 }))
    await refused(wav(5, { dataBytes: 22_051 }), 400, 'invalid_audio')
    await refused(Buffer.from('not a recording at all, not even close'.repeat(5)))
    await refused(Buffer.concat([Buffer.from('RIFX'), wav(2).subarray(4)]))
    await refused(Buffer.concat([wav(2).subarray(0, 8), Buffer.from('AVI '), wav(2).subarray(12)]))
    await refused(wav(2).subarray(0, 30), 400, 'invalid_audio')
    await refused(Buffer.alloc(6 * 1024 * 1024 + 1, 1), 413, 'too_large')
    // A header that says more sound than the file holds.
    const lying = wav(5)
    lying.writeUInt32LE(5 * 22_050 * 2 + 10_000, 40)
    await refused(lying)
    // Other kinds of sound are for the app to convert (it records and converts in the browser): the API takes only WAV.
    for (const type of ['audio/mpeg', 'audio/mp4', 'audio/webm', 'application/octet-stream']) assert.equal((await me.upload(wav(2), type)).status, 415, type)
  })

  test('a recording is counted apart from pictures; each kind has its own most', async () => {
    const session = await signInWithFacebook()
    const me = as(session)
    const user = await app.store.findUserByFacebookId('fbu_1')
    for (let n = 0; n < 60; n++) {
      await app.store.addMedia({ id: `${randomBytes(16).toString('base64url')}.wav`, ownerId: user?.id ?? '', type: 'audio/wav', size: 10, width: 0, height: 0, seconds: 2, data: Buffer.alloc(10), createdAt: app.clock.now() })
    }
    assert.equal((await me.upload(wav(2), 'audio/wav')).body.error, 'too_many_recordings')
    assert.equal((await me.upload(jpeg(400, 300), 'image/jpeg')).status, 201, 'pictures are not recordings')
  })
})

// ------------------------------------------------------------------ the template's blocks and voice, checked

describe('a template’s blocks and voice, checked', () => {
  test('blocks come in the owner’s order, each kind once, with what each carries; content without its block, or without the message, is refused', async () => {
    const owner = await seller()
    const { me, pictures, voice } = owner
    const base = { name: 'T', replies: ['Hi'], tag: false, dm: true, dmText: 'Price' }
    const refused = async (fields: Record<string, unknown>, field: string, status = 400) => {
      const answer = await me.post('/v1/my/templates', { ...base, ...fields })
      assert.equal(answer.status, status, JSON.stringify(answer.body))
      assert.equal(answer.body.field, field)
    }
    await refused({ blocks: [] }, 'blocks')
    await refused({ blocks: ['text', 'text'] }, 'blocks')
    await refused({ blocks: ['text', 'gif'] }, 'blocks')
    await refused({ blocks: 'text' }, 'blocks')
    await refused({ blocks: ['text'], dmText: '' }, 'dmText')
    await refused({ blocks: ['images'] }, 'images')
    await refused({ blocks: ['text'], images: [pictures[0]] }, 'images', 400)
    await refused({ blocks: ['voice'] }, 'voice')
    await refused({ blocks: ['text'], voice: { media: voice } }, 'voice')
    await refused({ dm: false, blocks: ['text'], voice: { media: voice } }, 'voice')
    await refused({ headline: 'x'.repeat(81) }, 'headline')
    await refused({ moreButton: 'x'.repeat(21) }, 'moreButton')
    await refused({ headline: 5 }, 'headline')
    // A recording or picture of someone else's, or none at all.
    await refused({ blocks: ['voice'], voice: { media: `${'z'.repeat(22)}.wav` } }, 'images', 404)
    await refused({ blocks: ['voice'], voice: { media: pictures[0] } }, 'voice.media')
    await refused({ blocks: ['voice'], voice: { media: voice, mediaAr: voice } }, 'voice.mediaAr')
    await refused({ blocks: ['voice'], voice: { media: voice, extra: 1 } }, 'voice.extra')

    const made = await me.post('/v1/my/templates', {
      ...base,
      blocks: ['voice', 'text', 'images'],
      headline: ' Voice first ',
      moreButton: ' Listen ',
      voice: { media: voice, mediaAr: owner.voiceAr, seconds: 99 },
      images: [pictures[0], pictures[1]],
    })
    assert.equal(made.status, 201, JSON.stringify(made.body))
    const template = made.body.template
    assert.deepEqual(template.blocks, ['voice', 'text', 'images'])
    assert.deepEqual([template.headline, template.moreButton], ['Voice first', 'Listen'])
    assert.deepEqual(template.voice, { media: { id: voice, url: mediaUrl(voice) }, mediaAr: { id: owner.voiceAr, url: mediaUrl(owner.voiceAr) }, seconds: 3 }, 'the length is the longer file’s, never the app’s word for it')
    assert.deepEqual(template.images.map((image: { id: string }) => image.id), [pictures[0], pictures[1]])
    // For an app tab opened before blocks: what it reads.
    assert.deepEqual([template.dmSend, template.imageButton], ['both', 'Listen'])

    // An update that leaves the voice and the headline out keeps them.
    const updated = await me.put(`/v1/my/templates/${template.id}`, { ...base, name: 'T2', blocks: ['voice', 'text', 'images'], images: [pictures[0]] })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.deepEqual([updated.body.template.voice.media.id, updated.body.template.headline, updated.body.template.moreButton, updated.body.template.images.length], [voice, 'Voice first', 'Listen', 1])
    // The recording taken out with its block: a template with no voice block holds none.
    const without = await me.put(`/v1/my/templates/${template.id}`, { ...base, blocks: ['text', 'images'], voice: null, images: [pictures[0]] })
    assert.equal(without.status, 200, JSON.stringify(without.body))
    assert.equal(without.body.template.voice, null)
  })

  test('an app tab opened before products and order forms were taken out: what it still sends of them is left out', async () => {
    const { me, pictures } = await seller()
    const base = { name: 'T', replies: ['Hi'], tag: false, dm: true, dmText: 'Price' }
    // A message left with no block is refused, as any other.
    const alone = await me.post('/v1/my/templates', { ...base, blocks: ['products'], products: [{ name: 'Coat', images: [pictures[0]] }] })
    assert.equal(alone.status, 400, JSON.stringify(alone.body))
    assert.equal(alone.body.field, 'blocks')
    const made = await me.post('/v1/my/templates', { ...base, blocks: ['text', 'products'], products: [{ name: 'Coat', images: [pictures[0]] }], order: { on: true, words: ['order'] } })
    assert.equal(made.status, 201, JSON.stringify(made.body))
    assert.deepEqual([made.body.template.blocks, 'products' in made.body.template, 'order' in made.body.template], [['text'], false, false])
    const kept = await app.store.findTemplate(made.body.template.id)
    assert.ok(kept && !('products' in kept) && !('order' in kept), 'nothing of them is kept')
  })

  test('the pictures and recordings a template uses are the owner’s own, however they are sent', async () => {
    const { me, pictures } = await seller()
    // Someone else uploads a picture and a recording.
    const theirs = { id: `${randomBytes(16).toString('base64url')}.jpg`, ownerId: 'usr_stranger', type: 'image/jpeg' as const, size: 10, width: 20, height: 20, seconds: 0, data: Buffer.alloc(10), createdAt: app.clock.now() }
    const theirVoice = { ...theirs, id: `${randomBytes(16).toString('base64url')}.wav`, type: 'audio/wav' as const, width: 0, height: 0, seconds: 2 }
    await app.store.addMedia(theirs)
    await app.store.addMedia(theirVoice)
    const base = { name: 'T', replies: ['Hi'], tag: false, dm: true, dmText: 'Price' }
    for (const fields of [
      { blocks: ['images'], images: [theirs.id] },
      { blocks: ['voice'], voice: { media: theirVoice.id } },
      { blocks: ['text'], topics: [{ kind: 'price', words: ['x'], replies: ['y'], blocks: ['voice'], voice: { media: theirVoice.id } }] },
    ]) {
      const answer = await me.post('/v1/my/templates', { ...base, ...fields })
      assert.equal(answer.status, 404, JSON.stringify(fields))
    }
    assert.equal((await me.post('/v1/my/templates', { ...base, blocks: ['images'], images: [pictures[0]] })).status, 201)
  })
})


// ------------------------------------------------------------------ what the pure functions do

describe('what follows a tap, as functions', () => {
  const context = { mediaUrl: (id: string) => `${API}/v1/media/${id}` }
  const rest = (parts: Partial<OfferRest>): OfferRest => ({ blocks: [], text: '', voice: null, images: [], ...parts })

  test('the blocks go in the owner’s order, one message each; a block with nothing to send is left out', () => {
    const steps = restSteps(rest({ blocks: ['voice', 'text', 'images'], text: 'Hello', voice: `${'v'.repeat(22)}.wav`, images: [`${'a'.repeat(22)}.jpg`, `${'b'.repeat(22)}.jpg`] }), context)
    assert.deepEqual(steps.map((step) => step.kind), ['voice', 'text', 'images'])
    assert.deepEqual(restSteps(rest({ blocks: ['text', 'voice', 'images'], text: ' ', voice: null, images: [] }), context), [])
    // Pictures the owner deleted are skipped; the others go.
    const partly = restSteps(rest({ blocks: ['images'], images: [`${'a'.repeat(22)}.jpg`, `${'b'.repeat(22)}.jpg`] }), { mediaUrl: (id) => (id.startsWith('a') ? `${API}/v1/media/${id}` : null) })
    assert.deepEqual(partly.map((step) => (step.kind === 'images' ? step.urls.length : 0)), [1])
    // An offer kept before products were taken out may still name their block: nothing goes for it.
    const old = rest({ blocks: ['products', 'text'] as unknown as OfferRest['blocks'], text: 'Hello', images: [`${'a'.repeat(22)}.jpg`] })
    assert.deepEqual(restSteps(old, context), [{ kind: 'text', text: 'Hello' }])
  })

  test('a sequence is at most 3 messages: the text, the voice note and the pictures', () => {
    assert.equal(SEQUENCE_MAX, 3)
    const most = restSteps(rest({ blocks: ['text', 'voice', 'images'], text: 'x', voice: `${'v'.repeat(22)}.wav`, images: [`${'a'.repeat(22)}.jpg`] }), context)
    assert.equal(most.length, SEQUENCE_MAX)
  })

  test('the app’s own button titles fit Messenger’s 20 characters in both languages', () => {
    for (const words of Object.values(APP_TEXTS)) {
      for (const title of [words.imagesButton, words.listen, words.readMore]) assert.ok([...title].length <= 20, title)
    }
  })
})



// ------------------------------------------------------------------ one comment, answered; one tap, answered

/** One comment, answered (the public reply and the private message have gone). */
async function comment(owner: Seller, id: string, text = 'How much is it?') {
  await notify(owner.platform === 'instagram' ? igComment(id, text) : fbComment(id, text))
  await app.app.replier.idle()
}

/** What the buyer does, answered: the messages Meta was given from then on, as [kind, detail] (see `sequence`). */
async function press(body: unknown) {
  const before = graph.calls.length
  await notify(body)
  await app.app.replier.idle()
  return sequence(before)
}

/** The offer a comment made (the only one, unless the test made more). */
const theOffer = () => {
  const [offer] = app.store.replyOfferList()
  assert.ok(offer, 'an offer was kept')
  return offer
}

/** The fields of a template with every kind of block: a text, a recording (and an Arabic one) and three pictures; only what the blocks use. */
function everything(owner: Seller, extra: Record<string, unknown> = {}) {
  const [p0, p1, p2] = owner.pictures as [string, string, string]
  const blocks = (extra.blocks as string[] | undefined) ?? ['text', 'voice', 'images']
  return {
    blocks,
    ...(blocks.includes('voice') ? { voice: { media: owner.voice, mediaAr: owner.voiceAr } } : {}),
    ...(blocks.includes('images') ? { images: [p0, p1, p2] } : {}),
    ...extra,
  }
}

const urlOf = mediaUrl
const text = (value: string): [string, string] => ['text', value]


describe('the first message, by the owner’s first block: Facebook', () => {
  test('text first: the text with the next block’s button; one tap brings the voice and the pictures, once', async () => {
    const owner = await seller()
    await owner.publish(everything(owner))
    await comment(owner, 'c_1')
    const first = firstMessage()
    assert.equal(first.text, 'The price is 25,000 IQD.')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.listen], 'the next block is the voice note')
    const payload = continuePayload(first)
    assert.match(payload, /^WB_MORE:io_[0-9a-f]{24}$/)
    assert.equal(graph.named('reply').length, 1, 'the public reply went')

    // What waits for the first tap: the other blocks (not the first, shown), what each carries, a week's time.
    const offer = theOffer()
    assert.deepEqual([offer.status, offer.progress, offer.restSentAt, offer.recipientId, offer.platform], ['pending', 0, null, 'psid_77', 'facebook'])
    assert.deepEqual(offer.rest?.blocks, ['voice', 'images'])
    assert.deepEqual([offer.rest?.voice, offer.rest?.images.length], [owner.voice, 3])
    assert.equal(offer.expiresAt?.getTime(), (app.store.replyJobList()[0] as { createdAt: Date }).createdAt.getTime() + OFFER_LIFE_MS, 'a week from the comment, as Meta allows')

    const sent = await press(quick(payload))
    assert.deepEqual(sent, [
      ['audio', urlOf(owner.voice)],
      ['images', owner.pictures.slice(0, 3).map(urlOf)],
    ])
    assert.deepEqual(graph.named('sendAttachment')[0]?.args.slice(0, 4), ['facebook', PAGE_FB, 'PAGE-TOKEN-1001', 'psid_77'])
    assert.deepEqual([theOffer().status, theOffer().progress], ['sent', 2])
    assert.ok(theOffer().restSentAt, 'the first tap is kept')

    // The same notification twice, and the tap again after it all went: nothing more.
    const again = quick(payload, { mid: 'dup_1' })
    assert.deepEqual(await press(again), [])
    assert.deepEqual(await press(again), [], 'the same message id is the same tap')
    assert.deepEqual(await press(quick(payload)), [])
    assert.equal(graph.named('sendAttachment').length, 1)
    assert.equal(graph.named('sendImages').length, 1)
    // The log: kinds and counts, no ids, no words of the buyer.
    const log = (await activity()).filter((entry) => entry.action === 'facebook.sequence')
    assert.deepEqual(log.map((entry) => [entry.details.status, entry.details.messages, entry.details.skipped]), [['sent', 2, 0]])
    const dump = JSON.stringify(await activity())
    for (const secret of ['psid_77', 'Sara', 'How much', 'PAGE-TOKEN']) assert.ok(!dump.includes(secret), secret)
  })

  test('voice first: the voice note itself (with the next block’s button); the Arabic one for an Arabic buyer', async () => {
    const owner = await seller()
    await owner.publish({ blocks: ['voice', 'text'], voice: { media: owner.voice, mediaAr: owner.voiceAr } })
    await comment(owner, 'c_ku')
    const first = firstMessage()
    assert.deepEqual(first.attachment, { type: 'audio', url: urlOf(owner.voice) })
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.readMore])
    assert.deepEqual(await press(quick(continuePayload(first))), [text('The price is 25,000 IQD.')])

    graph.recipientId = 'psid_88'
    await notify(fbComment('c_ar', 'هذا جميل جداً', 'psid_88'))
    await app.app.replier.idle()
    const arabic = privateReplies()[1] as Sent
    assert.deepEqual(arabic.attachment, { type: 'audio', url: urlOf(owner.voiceAr) }, 'the Arabic recording')
    assert.deepEqual(arabic.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ar.readMore])
    assert.deepEqual(await press(quick(continuePayload(arabic), { from: 'psid_88' })), [text('السعر 25,000 دينار.')])
  })
})

describe('the first message, by the owner’s first block: Facebook (continued)', () => {
  test('a voice note Meta will not take as the first message becomes a line with «Listen»; the voice note goes first after the tap', async () => {
    const owner = await seller()
    await owner.publish({ blocks: ['voice', 'text'], voice: { media: owner.voice } })
    graph.fail('privateReply', new GraphError(400, 100, null, '(#100) Invalid parameter'))
    await comment(owner, 'c_1')
    const [refused, line] = privateReplies()
    assert.ok(refused?.attachment, 'the voice note was tried first')
    assert.deepEqual(line, { text: APP_TEXTS.ckb.voiceLine, quickReplies: [{ title: APP_TEXTS.ckb.listen, payload: continuePayload(line as Sent) }] })
    assert.deepEqual(theOffer().rest?.blocks, ['voice', 'text'])
    assert.deepEqual(await press(quick(continuePayload(line as Sent))), [['audio', urlOf(owner.voice)], text('The price is 25,000 IQD.')])
    const reply = (await activity()).find((entry) => entry.action === 'facebook.reply')
    assert.deepEqual([reply?.details.shape, reply?.details.offer], ['text', 'offered'])
    // The owner's headline is the line, when there is one.
    graph.fail('privateReply', new GraphError(400, 100, null, '(#100) Invalid parameter'))
    await owner.me.put(`/v1/my/templates/${(await app.store.findPostSetting(owner.pageId, POST))?.templateId}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', blocks: ['voice', 'text'], headline: 'A voice message for you' })
    graph.recipientId = 'psid_90'
    await notify(fbComment('c_2', 'How much?', 'psid_90'))
    await app.app.replier.idle()
    assert.equal((privateReplies().at(-1) as Sent).text, 'A voice message for you')
  })

  test('a voice note alone: no button and no offer; a recording never goes without its block', async () => {
    const owner = await seller()
    await owner.publish({ blocks: ['voice'], voice: { media: owner.voice } })
    await comment(owner, 'c_1')
    assert.deepEqual(firstMessage(), { attachment: { type: 'audio', url: urlOf(owner.voice) } })
    assert.deepEqual(app.store.replyOfferList(), [])
  })

  test('pictures first: a card with the first picture and the headline; the other pictures and blocks after the tap', async () => {
    const owner = await seller()
    const [p0, p1, p2] = owner.pictures as [string, string, string]
    await owner.publish({ blocks: ['images', 'text'], headline: 'Winter pictures', images: [p0, p1, p2] })
    await comment(owner, 'c_1')
    const [card] = firstMessage().cards ?? []
    assert.deepEqual(card, { title: 'Winter pictures', subtitle: '', imageUrl: urlOf(p0), buttons: [{ title: APP_TEXTS.ckb.imagesButton, payload: card?.buttons[0]?.payload ?? '' }] })
    assert.match(card?.buttons[0]?.payload ?? '', /^WB_MORE:io_/)
    assert.deepEqual(theOffer().rest?.images, [p1, p2], 'the card showed the first')
    // The card's button is a postback (a card's button is never a quick reply).
    assert.deepEqual(await press(postback(card?.buttons[0]?.payload ?? '')), [['images', [urlOf(p1), urlOf(p2)]], text('The price is 25,000 IQD.')])
  })

  test('pictures first, one picture and no headline: the text’s first line is the title, the other block’s own button', async () => {
    const owner = await seller()
    const [p0] = owner.pictures as [string]
    await owner.publish({ blocks: ['images', 'text'], images: [p0], dmText: 'Warm winter coats\nFrom 45,000 IQD' })
    await comment(owner, 'c_1')
    const [card] = firstMessage().cards ?? []
    assert.equal(card?.title, 'Warm winter coats')
    assert.deepEqual(card?.buttons.map((button) => button.title), [APP_TEXTS.ckb.readMore], 'only the text is left')
    assert.deepEqual(await press(postback(card?.buttons[0]?.payload ?? '')), [text('Warm winter coats\nFrom 45,000 IQD')])
  })

  test('pictures first, no words at all: the app’s own title, and no button when nothing else follows', async () => {
    const owner = await seller()
    const [p0] = owner.pictures as [string]
    await owner.publish({ blocks: ['images'], images: [p0], dmText: '' })
    await comment(owner, 'c_1')
    assert.deepEqual(firstMessage().cards, [{ title: APP_TEXTS.ckb.cardTitle, subtitle: '', imageUrl: urlOf(p0), buttons: [] }])
    assert.deepEqual(app.store.replyOfferList(), [], 'nothing to wait for')
  })

  test('a card Meta will not take as the first message becomes text with the button; pictures stay for after the tap', async () => {
    const owner = await seller()
    const [p0, p1] = owner.pictures as [string, string]
    await owner.publish({ blocks: ['images', 'text'], headline: 'Winter pictures', images: [p0, p1] })
    graph.fail('privateReply', new GraphError(400, 100, null, '(#100) Invalid parameter'))
    await comment(owner, 'c_1')
    const line = privateReplies()[1] as Sent
    assert.deepEqual(line.text, 'Winter pictures')
    assert.deepEqual(line.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.imagesButton])
    assert.deepEqual(theOffer().rest?.images, [p0, p1], 'all of them, as the first message showed none')
    assert.deepEqual(await press(quick(continuePayload(line))), [['images', [urlOf(p0), urlOf(p1)]], text('The price is 25,000 IQD.')])
  })
})


describe('the first message, by the owner’s first block: Instagram', () => {
  test('text first: the text with the next block’s button; after the tap the voice note and the pictures', async () => {
    const owner = await seller({ platform: 'instagram' })
    await owner.publish(everything(owner))
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    assert.equal(first.text, 'The price is 25,000 IQD.')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.listen])
    assert.deepEqual([theOffer().platform, theOffer().recipientId], ['instagram', 'igsid_5'])
    const sent = await press(quick(continuePayload(first), { platform: 'instagram' }))
    assert.deepEqual(sent, [['audio', urlOf(owner.voice)], ['images', owner.pictures.slice(0, 3).map(urlOf)]])
    for (const call of graph.calls.filter((entry) => entry.name.startsWith('send') && entry.name !== 'sendMessage')) assert.equal(call.args[0], 'instagram', call.name)
    assert.equal(graph.named('sendMessage').length, 0)
  })

  test('voice first: a line and «Listen», never a voice note as the first message; the voice note comes first after the tap', async () => {
    const owner = await seller({ platform: 'instagram' })
    await owner.publish({ blocks: ['voice', 'text'], voice: { media: owner.voice } })
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    assert.deepEqual(first, { text: APP_TEXTS.ckb.voiceLine, quickReplies: [{ title: APP_TEXTS.ckb.listen, payload: continuePayload(first) }] })
    assert.deepEqual(await press(quick(continuePayload(first), { platform: 'instagram' })), [['audio', urlOf(owner.voice)], text('The price is 25,000 IQD.')])
    assert.equal(graph.named('privateReply').length, 1, 'only one private message, and no second try')
  })

  test('pictures first: the headline as words with the button; all the pictures after the tap (none was shown)', async () => {
    const owner = await seller({ platform: 'instagram' })
    const [p0, p1, p2] = owner.pictures as [string, string, string]
    await owner.publish({ blocks: ['images', 'text'], headline: 'Winter pictures', images: [p0, p1, p2] })
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    assert.equal(first.text, 'Winter pictures')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.imagesButton])
    assert.deepEqual(await press(quick(continuePayload(first), { platform: 'instagram' })), [['images', [p0, p1, p2].map(urlOf)], text('The price is 25,000 IQD.')])
  })
})


describe('plans and pages that cannot take every block', () => {
  test('the free plan: the voice is kept in the template but never sent; the pictures still are, in Kurdish', async () => {
    const owner = await seller({ paid: false })
    await owner.publish(everything(owner))
    await comment(owner, 'c_1')
    const first = firstMessage()
    assert.equal(first.text, 'The price is 25,000 IQD.')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.imagesButton], 'the next block that goes is the pictures')
    assert.deepEqual(theOffer().rest?.blocks, ['images'])
    assert.equal(theOffer().rest?.voice, null)
    assert.deepEqual(await press(quick(continuePayload(first))), [['images', owner.pictures.slice(0, 3).map(urlOf)]])
    // Arabic needs the paid plan: a comment in Arabic still gets the Kurdish words.
    graph.recipientId = 'psid_88'
    await notify(fbComment('c_2', 'هذا جميل جداً', 'psid_88'))
    await app.app.replier.idle()
    assert.equal((privateReplies()[1] as Sent).text, 'The price is 25,000 IQD.')
  })

  test('voice first on the free plan: nothing but the text goes, without a button', async () => {
    const owner = await seller({ paid: false })
    await owner.publish({ blocks: ['voice', 'text'], voice: { media: owner.voice } })
    await comment(owner, 'c_1')
    assert.deepEqual(firstMessage(), { text: 'The price is 25,000 IQD.' })
    assert.deepEqual(app.store.replyOfferList(), [])
  })

  test('a page that does not send its messages to the app: only what needs no tap goes (the text, or Facebook’s voice note); the rest is left out and said so in the log', async () => {
    const owner = await seller()
    await owner.publish(everything(owner))
    const link = await app.store.findPageLink(owner.pageId)
    await app.store.savePageLink({ ...(link as NonNullable<typeof link>), fields: ['feed'] })
    await comment(owner, 'c_1')
    assert.deepEqual(firstMessage(), { text: 'The price is 25,000 IQD.' }, 'no button: its tap could not come back')
    assert.deepEqual(app.store.replyOfferList(), [])
    assert.equal((await activity()).find((entry) => entry.action === 'facebook.reply')?.details.offer, 'no_taps')

    const templateId = (await app.store.findPostSetting(owner.pageId, POST))?.templateId
    const edit = async (fields: Record<string, unknown>) => {
      const saved = await owner.me.put(`/v1/my/templates/${templateId}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...fields })
      assert.equal(saved.status, 200, JSON.stringify(saved.body))
    }
    await edit({ blocks: ['voice', 'text'], voice: { media: owner.voice }, images: [] })
    await notify(fbComment('c_2'))
    await app.app.replier.idle()
    assert.deepEqual(privateReplies()[1], { attachment: { type: 'audio', url: urlOf(owner.voice) } }, 'the voice note itself needs no button')

    // Pictures first: nothing that could go without a tap, so no private message at all (the public reply still goes).
    await edit({ blocks: ['images'], images: owner.pictures.slice(0, 2), voice: null })
    await notify(fbComment('c_3'))
    await app.app.replier.idle()
    assert.equal(privateReplies().length, 2)
    assert.equal(graph.named('reply').length, 3)
  })
})


describe('a written reply instead of a tap', () => {
  test('the buyer’s first written reply brings the other blocks, once, as the first tap would; the next words bring nothing', async () => {
    const owner = await seller()
    await owner.publish(everything(owner))
    await comment(owner, 'c_1')
    assert.deepEqual(await press(chat('سڵاو')), [
      ['audio', urlOf(owner.voice)],
      ['images', owner.pictures.slice(0, 3).map(urlOf)],
    ])
    assert.equal(theOffer().status, 'sent')
    assert.deepEqual(await press(chat('سوپاس')), [], 'once')
    // The first button, tapped after the words: nothing more (the blocks went).
    assert.deepEqual(await press(quick(continuePayload(firstMessage()))), [])
  })

  test('the tap and the words together bring the blocks once between them', async () => {
    const owner = await seller()
    await owner.publish(everything(owner, { blocks: ['text', 'voice'] }))
    await comment(owner, 'c_1')
    await notify(quick(continuePayload(firstMessage())))
    await notify(chat('سڵاو'))
    await notify(chat('تکایە'))
    await app.app.replier.idle()
    assert.equal(graph.named('sendAttachment').length, 1)
  })

  test('Instagram: the buyer’s words bring the blocks too', async () => {
    const owner = await seller({ platform: 'instagram' })
    await owner.publish(everything(owner, { blocks: ['text', 'voice', 'images'] }))
    await comment(owner, '18000000000000001')
    assert.deepEqual(await press(chat('hello', { platform: 'instagram' })), [['audio', urlOf(owner.voice)], ['images', owner.pictures.slice(0, 3).map(urlOf)]])
  })

  test('someone else’s words, the account’s own message, or words after the week bring nothing', async () => {
    const owner = await seller()
    await owner.publish(everything(owner, { blocks: ['images', 'text'] }))
    await comment(owner, 'c_1')
    assert.deepEqual(await press(chat('سڵاو', { from: 'psid_99' })), [], 'another person')
    assert.deepEqual(await press(chat('سڵاو', { from: PAGE_FB })), [], 'the page’s own message')
    assert.equal(theOffer().status, 'pending')
    // The buyer's own words bring what waited.
    assert.deepEqual(await press(chat('سڵاو')), [['images', owner.pictures.slice(1, 3).map(urlOf)], text('The price is 25,000 IQD.')])

    // A week after the comment, a first reply brings nothing (Meta’s time for the private reply is over).
    await comment(owner, 'c_2')
    app.clock.advance(OFFER_LIFE_MS + 60_000)
    assert.deepEqual(await press(chat('سڵاو', { from: 'psid_77' })), [])
  })
})


/** Waits (at most 3 seconds) for something done in the background, without waiting for the retry timers `idle()` would wait for. */
async function until(check: () => boolean | Promise<boolean>, what: string) {
  for (let waited = 0; waited < 3000; waited += 10) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`${what} did not happen`)
}

describe('when Meta says no, or has a hiccup, in the middle of a sequence', () => {
  /** A comment answered and its first button at hand; no tap yet. */
  async function waiting() {
    const owner = await seller()
    await owner.publish(everything(owner))
    await comment(owner, 'c_1')
    return { owner, payload: continuePayload(firstMessage()) }
  }
  const sequenceLog = async () => (await activity()).filter((entry) => entry.action === 'facebook.sequence').map((entry) => entry.details)

  test('a voice note or pictures Meta refuses end the sequence, kept as failed with the code (only kinds and codes are logged); a second tap does not start it again', async () => {
    for (const [name, error, error_] of [
      ['sendAttachment', new GraphError(400, 100, 2018047, 'Upload attachment failure'), 'graph_100'],
      ['sendImages', new GraphError(400, 100, null, '(#100) Invalid parameter: Sara Ali'), 'graph_100'],
      ['sendImages', new GraphError(400, 200, null, 'Permissions error'), 'graph_200'],
    ] as const) {
      await app.close()
      graph = new FakeGraph()
      app = await startApp({ facebook: { appSecret: SECRET, tokenKey: KEY, configId: '998877665544', igConfigId: IG_CONFIG }, graph, random: () => 0 })
      await app.store.saveAppSettings({ ...(await app.store.getAppSettings()), instagram: true })
      const { payload } = await waiting()
      graph.fail(name, error)
      await press(quick(payload))
      const offer = theOffer()
      assert.deepEqual([offer.status, offer.error], ['failed', error_], `${name} ${error.code}/${error.subcode}`)
      const log = (await sequenceLog()).at(-1)
      assert.deepEqual([log?.status, log?.error, log?.code, log?.subcode ?? null], ['failed', error_, error.code, error.subcode])
      const calls = graph.calls.length
      assert.deepEqual(await press(quick(payload)), [], 'a failed sequence is not started again by a tap')
      assert.equal(graph.calls.length, calls)
      assert.ok(!JSON.stringify(await activity()).includes('Sara Ali'), 'Meta’s own words are not kept')
    }
  })

  test('a hiccup on Meta’s side: the sequence goes on from where it stopped, never from the start', async () => {
    const { payload } = await waiting()
    graph.fail('sendImages', new GraphError(503, 2, null, 'Service temporarily unavailable'))
    await notify(quick(payload))
    await until(() => theOffer().attempts === 1 && theOffer().status === 'pending', 'the first try')
    assert.equal(theOffer().progress, 1, 'the voice note went; the pictures did not')
    assert.equal(graph.named('sendAttachment').length, 1)
    // The retry (a timer of Messenger's own pace in production; here, as after a restart).
    assert.equal(await app.app.replier.resume(), 1)
    await until(() => theOffer().status === 'sent', 'the retry')
    assert.equal(graph.named('sendAttachment').length, 1, 'the voice note is not sent twice')
    assert.equal(graph.named('sendImages').length, 2, 'the failed try and the retry')
    assert.equal(theOffer().progress, 2)
    app.app.replier.stop()
  })

  test('a hiccup every time: after three tries it is kept as failed (never an endless loop)', async () => {
    const { payload } = await waiting()
    const hiccup = () => new GraphError(503, 2, null, 'Service temporarily unavailable')
    graph.fail('sendAttachment', hiccup(), hiccup(), hiccup())
    await notify(quick(payload))
    await until(() => theOffer().attempts === 1, 'the first try')
    for (const attempts of [2, 3]) {
      await app.app.replier.resume()
      await until(() => theOffer().attempts === attempts || theOffer().status === 'failed', `try ${attempts}`)
    }
    await until(() => theOffer().status === 'failed', 'giving up')
    assert.equal(theOffer().error, 'graph_2')
    assert.equal(graph.named('sendAttachment').length, 3)
    app.app.replier.stop()
  })

  test('a token Meta has taken back: the page is marked to connect again, and the sequence is kept as failed', async () => {
    const { owner, payload } = await waiting()
    graph.fail('sendAttachment', new GraphError(400, 190, 460, 'Session has been invalidated'))
    await press(quick(payload))
    assert.equal((await app.store.findPageLink(owner.pageId))?.problem, 'token_gone')
    assert.deepEqual([theOffer().status, theOffer().error], ['failed', 'token_gone'])
  })

  test('a tap or words while the sequence is going do nothing; the sequence itself is once', async () => {
    const { payload } = await waiting()
    // While it is going (taken by the first tap, not yet sent): neither a button nor words start a second one.
    await app.store.updateReplyOffer(theOffer().id, { status: 'sending' }, app.clock.now())
    assert.deepEqual(await press(quick(payload)), [])
    assert.deepEqual(await press(postback(payload)), [])
    assert.deepEqual(await press(chat('سڵاو')), [])
    assert.equal(theOffer().status, 'sending')
    // Back to waiting: it goes, once, however many are tapped at the same time.
    await app.store.updateReplyOffer(theOffer().id, { status: 'pending' }, app.clock.now())
    await app.app.replier.receiveTaps([...tapsIn(quick(payload)), ...tapsIn(postback(payload)), ...tapsIn(chat('سڵاو'))])
    await app.app.replier.idle()
    assert.equal(graph.named('sendAttachment').length, 1)
    assert.equal(graph.named('sendImages').length, 1)
  })

  test('what was offered stays what was offered (the blocks, their order, the first message’s words)', async () => {
    const { owner, payload } = await waiting()
    const template = (await owner.me.get('/v1/my/state')).body.templates[0]
    // The owner reorders the blocks and rewrites the text after the comment.
    const saved = await owner.me.put(`/v1/my/templates/${template.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'A new text', ...everything(owner, { blocks: ['images', 'text', 'voice'] }) })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.deepEqual((await press(quick(payload))).map(([kind]) => kind), ['audio', 'images'], 'the order of the first message')
    assert.ok(!graph.named('sendMessage').some((entry) => (entry.args[3] as { text: string }).text === 'A new text'), 'the text was the first message: not sent again')
  })
})
