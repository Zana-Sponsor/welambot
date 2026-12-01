import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { APP_TEXTS, CARD_SEPARATOR } from '../src/answers.ts'
import { GraphError } from '../src/graph.ts'
import { OFFER_LIFE_MS, tapsIn } from '../src/replies.ts'
import { restSteps, SEQUENCE_MAX } from '../src/sequence.ts'
import { FORM_WORDS } from '../src/shop.ts'
import type { OfferRest, TemplateProduct } from '../src/types.ts'
import { FakeGraph, IG_ACCOUNT, IG_MEDIA, PAGE_FB, POST } from './fake-graph.ts'
import { jpeg, wav } from './fixtures.ts'
import { call, type Running, SITE, startApp } from './helpers.ts'

/*
 * Private replies made of blocks (text, voice, pictures, products): the recordings (WAV) and products a template
 * holds, checked; the first message each first block gives on Facebook and Instagram; what the buyer's first tap
 * brings, once, in the owner's order; a card's «More pictures» and «Order»; and what is kept in the log.
 * With the fake Meta of fake-graph.ts.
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
  await app.app.desk.idle()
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
/** The buyer's own words (an answer to the order form, or a first reply: with a quick reply's payload when they tapped a form's button). */
const chat = (text: string, who: Who & { payload?: string } = {}) =>
  messaging(who, { message: { mid: who.mid ?? `c_${++counter}`, text, ...(who.payload ? { quick_reply: { payload: who.payload } } : {}) } })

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

const ORDER = { on: true, category: 'clothing', words: ['دەمەوێت', 'اريد', 'order'], product: 'Winter coat', price: '45,000 IQD', fields: ['size', 'color', 'quantity'], sizes: ['S', 'M', 'L'], colors: ['Black', 'Red'], cities: ['Erbil', 'Duhok'] }

interface Seller {
  me: ReturnType<typeof as>
  pageId: string
  pictures: string[]
  voice: string
  voiceAr: string
  /** Makes a template with these fields and switches the page's post on with it; returns its JSON. */
  publish(fields: Record<string, unknown>): Promise<{ id: string; products: { id: string; name: string; images: { id: string }[] }[]; [key: string]: unknown }>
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

/** A product as the app sends it. */
const product = (name: string, pictures: string[], extra: Record<string, unknown> = {}) => ({ name, price: '25,000 IQD', line: 'Warm and soft', images: pictures, ...extra })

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
      case 'sendCards':
        return [['card', (call.args[4] as { title: string }[])[0]?.title]]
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

// ------------------------------------------------------------------ the template's blocks, voice and products, checked

describe('a template’s blocks, voice and products, checked', () => {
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
    await refused({ blocks: ['products'] }, 'products')
    await refused({ blocks: ['text'], products: [product('Coat', [pictures[0] as string])] }, 'products')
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

    // An update that leaves voice, products and the headline out keeps them.
    const updated = await me.put(`/v1/my/templates/${template.id}`, { ...base, name: 'T2', blocks: ['voice', 'text', 'images'], images: [pictures[0]] })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.deepEqual([updated.body.template.voice.media.id, updated.body.template.headline, updated.body.template.moreButton, updated.body.template.images.length], [voice, 'Voice first', 'Listen', 1])
    // The recording taken out with its block: a template with no voice block holds none.
    const without = await me.put(`/v1/my/templates/${template.id}`, { ...base, blocks: ['text', 'images'], voice: null, images: [pictures[0]] })
    assert.equal(without.status, 200, JSON.stringify(without.body))
    assert.equal(without.body.template.voice, null)
  })

  test('products: at most 10, 1 to 5 of the owner’s own pictures each, a name, price and line that fit a card, their own sizes and colours, in stock or not', async () => {
    const owner = await seller()
    const { me, pictures } = owner
    const base = { name: 'T', replies: ['Hi'], tag: false, dm: true, dmText: 'Price', blocks: ['products'] }
    const refused = async (products: unknown, field: string, status = 400) => {
      const answer = await me.post('/v1/my/templates', { ...base, products })
      assert.equal(answer.status, status, JSON.stringify(answer.body))
      assert.equal(answer.body.field, field)
    }
    const [one, two] = pictures as [string, string]
    await refused([], 'products')
    await refused('coat', 'products')
    await refused(Array.from({ length: 11 }, (_, index) => product(`Kind ${index}`, [one])), 'products')
    await refused([product('', [one])], 'products.0.name')
    await refused([product('x'.repeat(81), [one])], 'products.0.name')
    await refused([product('Coat', [])], 'products.0.images')
    await refused([product('Coat', pictures.slice(0, 6))], 'products.0.images')
    await refused([product('Coat', [one, one])], 'products.0.images')
    await refused([product('Coat', ['x.jpg'])], 'products.0.images')
    await refused([product('Coat', [one], { price: 'x'.repeat(41) })], 'products.0.price')
    await refused([product('Coat', [one], { price: '25,000 IQD', line: 'x'.repeat(70) })], 'products.0.line')
    await refused([product('Coat', [one], { price: '25,000 IQD', lineAr: 'x'.repeat(70) })], 'products.0.lineAr')
    await refused([product('Coat', [one], { sizes: Array.from({ length: 13 }, (_, index) => `S${index}`) })], 'products.0.sizes')
    await refused([product('Coat', [one], { colors: ['x'.repeat(21)] })], 'products.0.colors')
    await refused([product('Coat', [one], { inStock: 'yes' })], 'products.0.inStock')
    await refused([product('Coat', [one], { id: 'pr_zz' })], 'products.0.id')
    await refused([product('Coat', [one], { id: 'pr_0a0a0a0a' }), product('Hat', [two], { id: 'pr_0a0a0a0a' })], 'products.1.id')
    await refused([product('Coat', [one], { colour: 'red' })], 'products.0.colour')
    await refused([product('Coat', [`${'z'.repeat(22)}.jpg`])], 'images', 404)

    const made = await me.post('/v1/my/templates', {
      ...base,
      headline: 'Winter coats',
      products: [
        product('Coat', [one, two], { price: '45,000 IQD', line: 'Warm', nameAr: 'معطف', lineAr: 'دافئ', sizes: ['S', 'M'], colors: ['Black'] }),
        product('Hat', [pictures[2] as string], { inStock: false }),
        product('Scarf', [pictures[3] as string], { price: '' }),
      ],
    })
    assert.equal(made.status, 201, JSON.stringify(made.body))
    const [coat, hat, scarf] = made.body.template.products
    assert.match(coat.id, /^pr_[0-9a-f]{8}$/, 'a product without an id gets one')
    assert.deepEqual([coat.name, coat.nameAr, coat.price, coat.line, coat.lineAr, coat.sizes, coat.colors, coat.inStock], ['Coat', 'معطف', '45,000 IQD', 'Warm', 'دافئ', ['S', 'M'], ['Black'], true])
    assert.deepEqual(coat.images, [{ id: one, url: mediaUrl(one) }, { id: two, url: mediaUrl(two) }], 'the first is the card’s picture')
    assert.deepEqual([hat.inStock, hat.sizes, hat.colors, hat.nameAr], [false, null, null, ''])
    assert.equal(scarf.price, '')
    // The same ids come back on an update that keeps the products (the app sends them back).
    const kept = await me.put(`/v1/my/templates/${made.body.template.id}`, { ...base, products: made.body.template.products.map((item: { id: string; images: { id: string }[] }) => ({ ...item, images: item.images.map((image) => image.id) })) })
    assert.equal(kept.status, 200, JSON.stringify(kept.body))
    assert.deepEqual(kept.body.template.products.map((item: { id: string }) => item.id), [coat.id, hat.id, scarf.id])
    // Ten products fit.
    const ten = await me.post('/v1/my/templates', { ...base, products: Array.from({ length: 10 }, (_, index) => product(`Kind ${index}`, [pictures[index % 5] as string])) })
    assert.equal(ten.status, 201, JSON.stringify(ten.body))
    // A product's two lines share one card: 80 characters in all, price and line joined by " · ".
    const edge = await me.post('/v1/my/templates', { ...base, products: [product('Coat', [one], { price: '45,000 IQD', line: 'x'.repeat(80 - '45,000 IQD'.length - CARD_SEPARATOR.length) })] })
    assert.equal(edge.status, 201, JSON.stringify(edge.body))
  })

  test('with products, the order form needs no product of its own (each product brings its name and price)', async () => {
    const { me, pictures } = await seller()
    const base = { name: 'T', replies: ['Hi'], tag: false, dm: true, dmText: 'Price' }
    const form = { ...ORDER, product: '', price: '' }
    const without = await me.post('/v1/my/templates', { ...base, blocks: ['text'], order: form })
    assert.equal(without.status, 400)
    assert.equal(without.body.field, 'order.product')
    const withProducts = await me.post('/v1/my/templates', { ...base, blocks: ['products'], products: [product('Coat', [pictures[0] as string])], order: form })
    assert.equal(withProducts.status, 201, JSON.stringify(withProducts.body))
    assert.equal(withProducts.body.template.order.product, '')
  })

  test('the pictures, recordings and products a template uses are the owner’s own, however they are sent', async () => {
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
      { blocks: ['products'], products: [product('Coat', [theirs.id])] },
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
  const item = (id: string, extra: Partial<TemplateProduct> = {}): TemplateProduct => ({ id, name: id, nameAr: '', price: '1,000', line: '', lineAr: '', images: [`${'a'.repeat(22)}.jpg`], sizes: null, colors: null, inStock: true, ...extra })
  const ids = Array.from({ length: 10 }, (_, index) => `pr_0000000${index}`)
  const products = ids.map((id) => item(id))
  const context = { platform: 'facebook' as const, lang: 'ckb' as const, offerId: `io_${'a'.repeat(24)}`, products, order: true, mediaUrl: (id: string) => `${API}/v1/media/${id}` }
  const rest = (parts: Partial<OfferRest>): OfferRest => ({ blocks: [], text: '', voice: null, images: [], products: [], order: false, ...parts })

  test('the blocks go in the owner’s order, one message each; a block with nothing to send is left out', () => {
    const steps = restSteps(rest({ blocks: ['voice', 'text', 'images', 'products'], text: 'Hello', voice: `${'v'.repeat(22)}.wav`, images: [`${'a'.repeat(22)}.jpg`, `${'b'.repeat(22)}.jpg`], products: ids.slice(0, 2) }), context)
    assert.deepEqual(steps.map((step) => step.kind), ['voice', 'text', 'images', 'card', 'card'])
    assert.deepEqual(restSteps(rest({ blocks: ['text', 'voice', 'images'], text: ' ', voice: null, images: [] }), context), [])
    // Pictures the owner deleted are skipped; the others go.
    const partly = restSteps(rest({ blocks: ['images'], images: [`${'a'.repeat(22)}.jpg`, `${'b'.repeat(22)}.jpg`] }), { ...context, mediaUrl: (id) => (id.startsWith('a') ? `${API}/v1/media/${id}` : null) })
    assert.deepEqual(partly.map((step) => (step.kind === 'images' ? step.urls.length : 0)), [1])
  })

  test('a sequence is at most 15 messages: the order line keeps its place', () => {
    const many = restSteps(rest({ blocks: ['products', 'products', 'products'], products: ids }), context)
    assert.equal(many.length, SEQUENCE_MAX)
    const closing = restSteps(rest({ blocks: ['products', 'products', 'products'], products: ids, order: true }), context)
    assert.equal(closing.length, SEQUENCE_MAX - 1, 'room for the order line')
    // The most a template can make: voice, text, pictures, ten cards.
    const most = restSteps(rest({ blocks: ['text', 'voice', 'images', 'products'], text: 'x', voice: `${'v'.repeat(22)}.wav`, images: [`${'a'.repeat(22)}.jpg`], products: ids }), context)
    assert.equal(most.length, 13)
  })

  test('cards: in stock only, each with its own buttons; nothing in stock: one line', () => {
    const stock = [item('pr_00000001'), item('pr_00000002', { inStock: false }), item('pr_00000003', { images: [`${'a'.repeat(22)}.jpg`, `${'b'.repeat(22)}.jpg`] })]
    const steps = restSteps(rest({ blocks: ['products'], products: stock.map((entry) => entry.id) }), { ...context, products: stock })
    assert.deepEqual(steps.map((step) => (step.kind === 'card' ? step.productId : step.kind)), ['pr_00000001', 'pr_00000003'])
    const payloads = steps.map((step) => (step.kind === 'card' ? step.card.buttons.map((button) => button.payload) : []))
    assert.deepEqual(payloads[0], [`WB_BUY:${context.offerId}:pr_00000001`], 'one picture: no «More pictures»')
    assert.deepEqual(payloads[1], [`WB_BUY:${context.offerId}:pr_00000003`, `WB_PICS:${context.offerId}:pr_00000003`])
    // No form (or Instagram): no «Order».
    const plain = restSteps(rest({ blocks: ['products'], products: ['pr_00000003'] }), { ...context, products: stock, order: false })
    assert.deepEqual(plain.map((step) => (step.kind === 'card' ? step.card.buttons.map((button) => button.payload) : [])), [[`WB_PICS:${context.offerId}:pr_00000003`]])
    const none = restSteps(rest({ blocks: ['products'], products: ['pr_00000002'] }), { ...context, products: stock })
    assert.deepEqual(none, [{ kind: 'text', text: APP_TEXTS.ckb.soldOut }])
    // A product taken out of the template since the offer was made is not sent.
    assert.deepEqual(restSteps(rest({ blocks: ['products'], products: ['pr_0000dead'] }), { ...context, products: stock }), [{ kind: 'text', text: APP_TEXTS.ckb.soldOut }])
  })

  test('the app’s own button titles fit Messenger’s 20 characters in both languages', () => {
    for (const words of Object.values(APP_TEXTS)) {
      for (const title of [words.imagesButton, words.orderButton, words.listen, words.readMore, words.seeAll, words.morePictures]) assert.ok([...title].length <= 20, title)
    }
    for (const words of Object.values(FORM_WORDS)) for (const title of Object.values(words.buttons)) assert.ok([...title].length <= 20, title)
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
  await app.app.desk.idle()
  return sequence(before)
}

/** The buyer's words to the order form, answered: what the page said. */
async function say(text: string, who: Who & { payload?: string } = {}) {
  const before = graph.named('sendMessage').length
  await notify(chat(text, who))
  await app.app.replier.idle()
  await app.app.desk.idle()
  return graph
    .named('sendMessage')
    .slice(before)
    .map((entry) => entry.args[3] as { text: string; buttons?: { title: string; payload: string }[]; askPhone?: boolean })
}

/** The offer a comment made (the only one, unless the test made more). */
const theOffer = () => {
  const [offer] = app.store.replyOfferList()
  assert.ok(offer, 'an offer was kept')
  return offer
}

/** The cards Meta was given, in order (each message carries one). */
const cardsSent = () => graph.named('sendCards').map((entry) => (entry.args[4] as NonNullable<Sent['cards']>)[0] as NonNullable<Sent['cards']>[number])

/** The fields of a template with every kind of block: a text, a recording (and an Arabic one), three pictures and two products; only what the blocks use. */
function everything(owner: Seller, extra: Record<string, unknown> = {}) {
  const [p0, p1, p2, c1, c2, c3] = owner.pictures as [string, string, string, string, string, string]
  const blocks = (extra.blocks as string[] | undefined) ?? ['text', 'voice', 'images', 'products']
  return {
    blocks,
    ...(blocks.includes('voice') ? { voice: { media: owner.voice, mediaAr: owner.voiceAr } } : {}),
    ...(blocks.includes('images') ? { images: [p0, p1, p2] } : {}),
    ...(blocks.includes('products')
      ? {
          products: [
            product('Coat', [c1, c2, c3], { price: '45,000 IQD', line: 'Warm and soft', nameAr: 'معطف', lineAr: 'دافئ وناعم', sizes: ['S', 'M'], colors: ['Navy', 'Olive'] }),
            product('Hat', [p0], { price: '12,000 IQD', line: 'Wool' }),
          ],
        }
      : {}),
    // The order form needs a product of its own unless the products carry theirs.
    ...(blocks.includes('products') ? { order: { ...ORDER, product: '', price: '' } } : {}),
    ...extra,
  }
}

const urlOf = mediaUrl
const text = (value: string): [string, string] => ['text', value]

describe('the first message, by the owner’s first block: Facebook', () => {
  test('text first: the text with the next block’s button; one tap brings the voice, the pictures and a card for each product, once', async () => {
    const owner = await seller()
    const made = await owner.publish(everything(owner))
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
    assert.deepEqual(offer.rest?.blocks, ['voice', 'images', 'products'])
    assert.deepEqual([offer.rest?.voice, offer.rest?.images.length, offer.rest?.products, offer.rest?.order], [owner.voice, 3, made.products.map((item) => item.id), false])
    assert.equal(offer.expiresAt?.getTime(), (app.store.replyJobList()[0] as { createdAt: Date }).createdAt.getTime() + OFFER_LIFE_MS, 'a week from the comment, as Meta allows')

    const sent = await press(quick(payload))
    assert.deepEqual(sent, [
      ['audio', urlOf(owner.voice)],
      ['images', owner.pictures.slice(0, 3).map(urlOf)],
      ['card', 'Coat'],
      ['card', 'Hat'],
    ])
    // Each product its own card: its first picture, name, price and line, «Order» and (with more pictures) «More pictures».
    const [coat, hat] = made.products
    const [coatCard, hatCard] = cardsSent()
    assert.deepEqual(coatCard, {
      title: 'Coat',
      subtitle: '45,000 IQD · Warm and soft',
      imageUrl: urlOf(owner.pictures[3] as string),
      buttons: [
        { title: APP_TEXTS.ckb.orderButton, payload: `WB_BUY:${offer.id}:${coat?.id}` },
        { title: APP_TEXTS.ckb.morePictures, payload: `WB_PICS:${offer.id}:${coat?.id}` },
      ],
    })
    assert.deepEqual(hatCard?.buttons, [{ title: APP_TEXTS.ckb.orderButton, payload: `WB_BUY:${offer.id}:${hat?.id}` }], 'one picture: no «More pictures»')
    assert.equal(hatCard?.subtitle, '12,000 IQD · Wool')
    assert.deepEqual(graph.named('sendAttachment')[0]?.args.slice(0, 4), ['facebook', PAGE_FB, 'PAGE-TOKEN-1001', 'psid_77'])
    assert.deepEqual([theOffer().status, theOffer().progress], ['sent', 4])
    assert.ok(theOffer().restSentAt, 'the first tap is kept')

    // The same notification twice, and the tap again after it all went: no second sequence; the second tap brings the cards only.
    const again = quick(payload, { mid: 'dup_1' })
    assert.deepEqual(await press(again), [['card', 'Coat'], ['card', 'Hat']])
    assert.deepEqual(await press(again), [], 'the same message id is the same tap')
    assert.deepEqual(await press(quick(payload)), [['card', 'Coat'], ['card', 'Hat']])
    assert.equal(graph.named('sendAttachment').length, 1)
    assert.equal(graph.named('sendImages').length, 1)
    // The log: kinds and counts, no ids, no words of the buyer.
    const log = (await activity()).filter((entry) => entry.action === 'facebook.sequence')
    assert.deepEqual(log.map((entry) => [entry.details.status, entry.details.messages, entry.details.skipped]), [['sent', 4, 0]])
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

  test('products first, several: a cover card with the headline and the count, the lowest price and «See all kinds»; the cards after the tap, then the other blocks', async () => {
    const owner = await seller()
    const made = await owner.publish(everything(owner, { blocks: ['products', 'text'], headline: 'Winter coats' }))
    await comment(owner, 'c_1')
    const [cover] = firstMessage().cards ?? []
    assert.deepEqual(cover, {
      title: `Winter coats${' · '}${APP_TEXTS.ckb.kinds(2)}`,
      subtitle: APP_TEXTS.ckb.fromPrice('12,000 IQD'),
      imageUrl: urlOf(owner.pictures[3] as string),
      buttons: [{ title: APP_TEXTS.ckb.seeAll, payload: cover?.buttons[0]?.payload ?? '' }],
    })
    assert.deepEqual(theOffer().rest?.blocks, ['products', 'text'])
    assert.deepEqual(theOffer().rest?.products, made.products.map((item) => item.id))
    assert.deepEqual(await press(postback(cover?.buttons[0]?.payload ?? '')), [['card', 'Coat'], ['card', 'Hat'], text('The price is 25,000 IQD.')])
  })

  test('products first, one kind: its complete card (picture, words, «Order», «More pictures») and the next block’s button', async () => {
    const owner = await seller()
    const [coat] = (await owner.publish(everything(owner, { blocks: ['products', 'text'], products: [product('Coat', owner.pictures.slice(3, 6), { price: '45,000 IQD', line: 'Warm and soft' })] }))).products
    await comment(owner, 'c_1')
    const [card] = firstMessage().cards ?? []
    const offer = theOffer()
    assert.deepEqual(card, {
      title: 'Coat',
      subtitle: '45,000 IQD · Warm and soft',
      imageUrl: urlOf(owner.pictures[3] as string),
      buttons: [
        { title: APP_TEXTS.ckb.orderButton, payload: `WB_BUY:${offer.id}:${coat?.id}` },
        { title: APP_TEXTS.ckb.morePictures, payload: `WB_PICS:${offer.id}:${coat?.id}` },
        { title: APP_TEXTS.ckb.readMore, payload: `WB_MORE:${offer.id}` },
      ],
    })
    assert.deepEqual(offer.rest?.products, [], 'the card was complete: no cards after the tap')
    assert.deepEqual(await press(postback(`WB_MORE:${offer.id}`)), [text('The price is 25,000 IQD.')])
  })

  test('products first with nothing in stock: one line; and the other blocks go on a tap', async () => {
    const owner = await seller()
    await owner.publish(everything(owner, { blocks: ['products', 'text'], products: [product('Coat', [owner.pictures[3] as string], { inStock: false })] }))
    await comment(owner, 'c_1')
    const first = firstMessage()
    assert.equal(first.text, APP_TEXTS.ckb.soldOut)
    assert.deepEqual(await press(quick(continuePayload(first))), [text('The price is 25,000 IQD.')])
  })

  test('a comment that asks to order, with products: the products first, «Order» on every card', async () => {
    const owner = await seller()
    const made = await owner.publish(everything(owner, { blocks: ['products'], headline: 'Winter coats' }))
    await comment(owner, 'c_1', 'دەمەوێت')
    assert.equal(graph.named('reply')[0]?.args[2], APP_TEXTS.ckb.orderReply)
    const [cover] = firstMessage().cards ?? []
    assert.equal(cover?.title, `Winter coats · ${APP_TEXTS.ckb.kinds(2)}`)
    assert.deepEqual(await press(postback(cover?.buttons[0]?.payload ?? '')), [['card', 'Coat'], ['card', 'Hat']])
    assert.ok(cardsSent().every((card) => card.buttons[0]?.payload.startsWith('WB_BUY:')), 'every card has «Order»')
    assert.equal(made.products.length, 2)
  })
})

describe('the first message, by the owner’s first block: Instagram', () => {
  test('text first: the text with the next block’s button; after the tap the voice note, the pictures and cards (no «Order» on Instagram)', async () => {
    const owner = await seller({ platform: 'instagram' })
    const made = await owner.publish(everything(owner))
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    assert.equal(first.text, 'The price is 25,000 IQD.')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.listen])
    assert.deepEqual([theOffer().platform, theOffer().recipientId], ['instagram', 'igsid_5'])
    const sent = await press(quick(continuePayload(first), { platform: 'instagram' }))
    assert.deepEqual(sent, [['audio', urlOf(owner.voice)], ['images', owner.pictures.slice(0, 3).map(urlOf)], ['card', 'Coat'], ['card', 'Hat']])
    for (const call of graph.calls.filter((entry) => entry.name.startsWith('send') && entry.name !== 'sendMessage')) assert.equal(call.args[0], 'instagram', call.name)
    const [coat, hat] = cardsSent()
    const offer = theOffer()
    assert.deepEqual(coat?.buttons, [{ title: APP_TEXTS.ckb.morePictures, payload: `WB_PICS:${offer.id}:${made.products[0]?.id}` }], 'no «Order»: ordering is Facebook’s')
    assert.deepEqual(hat?.buttons, [], 'one picture: no button at all')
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

  test('products first, several: the cover as words with «See all kinds»; one kind: its name and line with «More pictures» (all its pictures)', async () => {
    const owner = await seller({ platform: 'instagram' })
    await owner.publish(everything(owner, { blocks: ['products'], headline: 'Winter coats' }))
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    assert.equal(first.text, `Winter coats · ${APP_TEXTS.ckb.kinds(2)}\n${APP_TEXTS.ckb.fromPrice('12,000 IQD')}`)
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.seeAll])
    assert.deepEqual(await press(quick(continuePayload(first), { platform: 'instagram' })), [['card', 'Coat'], ['card', 'Hat']])
  })

  test('products first, one kind: its name and line as words with «More pictures»; that button brings all its pictures (the first was not shown)', async () => {
    const owner = await seller({ platform: 'instagram' })
    const [coat] = (await owner.publish(everything(owner, { blocks: ['products', 'text'], products: [product('Coat', owner.pictures.slice(3, 6), { price: '45,000 IQD', line: 'Warm and soft' })] }))).products
    await comment(owner, '18000000000000001')
    const first = firstMessage()
    const offer = theOffer()
    assert.deepEqual(first, {
      text: 'Coat · 45,000 IQD · Warm and soft',
      quickReplies: [
        { title: APP_TEXTS.ckb.morePictures, payload: `WB_PICS:${offer.id}:${coat?.id}` },
        { title: APP_TEXTS.ckb.readMore, payload: `WB_MORE:${offer.id}` },
      ],
    })
    assert.deepEqual(await press(quick(`WB_PICS:${offer.id}:${coat?.id}`, { platform: 'instagram' })), [['images', owner.pictures.slice(3, 6).map(urlOf)]], 'all three, and no «Order» line on Instagram')
    assert.deepEqual(await press(quick(`WB_MORE:${offer.id}`, { platform: 'instagram' })), [text('The price is 25,000 IQD.')])
  })
})

describe('plans and pages that cannot take every block', () => {
  test('the free plan: voice and products are kept in the template but never sent; the pictures still are, in Kurdish', async () => {
    const owner = await seller({ paid: false })
    await owner.publish(everything(owner))
    await comment(owner, 'c_1')
    const first = firstMessage()
    assert.equal(first.text, 'The price is 25,000 IQD.')
    assert.deepEqual(first.quickReplies?.map((reply) => reply.title), [APP_TEXTS.ckb.imagesButton], 'the next block that goes is the pictures')
    assert.deepEqual(theOffer().rest?.blocks, ['images'])
    assert.deepEqual(theOffer().rest?.products, [])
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
    await edit({ blocks: ['voice', 'text'], voice: { media: owner.voice }, images: [], products: [] })
    await notify(fbComment('c_2'))
    await app.app.replier.idle()
    assert.deepEqual(privateReplies()[1], { attachment: { type: 'audio', url: urlOf(owner.voice) } }, 'the voice note itself needs no button')

    // Pictures or products first: nothing that could go without a tap, so no private message at all (the public reply still goes).
    await edit({ blocks: ['images'], images: owner.pictures.slice(0, 2), voice: null, products: [] })
    await notify(fbComment('c_3'))
    await app.app.replier.idle()
    assert.equal(privateReplies().length, 2)
    assert.equal(graph.named('reply').length, 3)
  })
})

describe('after the first message: a card’s «More pictures» and «Order»', () => {
  /** Facebook, a paid page: the template with every block, the first comment answered and the first tap taken (the cards are out). */
  async function cardsOut(fields: Record<string, unknown> = {}) {
    const owner = await seller()
    const made = await owner.publish(everything(owner, fields))
    await comment(owner, 'c_1')
    await press(quick(continuePayload(firstMessage())))
    const [coat, hat] = made.products
    return { owner, made, offer: theOffer(), coat: coat as (typeof made.products)[number], hat: hat as (typeof made.products)[number] }
  }

  test('«More pictures» brings the other pictures in one message, then the line with «Order» (the card showed the first)', async () => {
    const { owner, offer, coat } = await cardsOut()
    const before = graph.calls.length
    await notify(postback(`WB_PICS:${offer.id}:${coat.id}`))
    await app.app.replier.idle()
    assert.deepEqual(sequence(before), [['images', owner.pictures.slice(4, 6).map(urlOf)], text(APP_TEXTS.ckb.pictureLine('Coat', '45,000 IQD'))])
    assert.ok(graph.calls.slice(before).filter((entry) => entry.name.startsWith('send')).every((entry) => entry.args[entry.name === 'sendMessage' ? 2 : 3] === 'psid_77'), 'to the buyer')
    assert.deepEqual((graph.named('sendMessage').at(-1)?.args[3] as { buttons: unknown }).buttons, [{ title: APP_TEXTS.ckb.orderButton, payload: `WB_BUY:${offer.id}:${coat.id}` }])
    // Again: the same pictures again (the buyer asked again), never more.
    assert.deepEqual((await press(postback(`WB_PICS:${offer.id}:${coat.id}`))).map(([kind]) => kind), ['images', 'text'])
  })

  test('«More pictures» for a kind with one picture, for a product the template no longer has, or an offer that is not there: nothing', async () => {
    const { offer, hat, coat } = await cardsOut()
    assert.deepEqual(await press(postback(`WB_PICS:${offer.id}:${hat.id}`)), [], 'one picture: the card showed it')
    assert.deepEqual(await press(postback(`WB_PICS:${offer.id}:pr_00000000`)), [])
    assert.deepEqual(await press(postback(`WB_PICS:io_${'0'.repeat(24)}:${coat.id}`)), [])
  })

  /** A tap on a card's «Order», answered: what the page said to the buyer since. */
  async function ordered(payload: string, who: Who = {}) {
    const before = graph.named('sendMessage').length
    await notify(postback(payload, who))
    await app.app.replier.idle()
    await app.app.desk.idle()
    return graph
      .named('sendMessage')
      .slice(before)
      .map((entry) => entry.args[3] as { text: string; buttons?: { title: string; payload: string }[]; askPhone?: boolean })
  }

  test('«Order» starts the order form for that kind: its own name and price, its own sizes and colours; the placed order keeps them', async () => {
    const { owner, offer, coat } = await cardsOut()
    let out = await ordered(`WB_BUY:${offer.id}:${coat.id}`, { mid: 'buy_1' })
    assert.equal(out.length, 1)
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ckb.phone))
    assert.equal(out[0]?.askPhone, true)
    const started = app.store.shopOrderList()[0]
    assert.deepEqual([started?.product, started?.price, started?.productId, started?.status, started?.buyerName, started?.lang], ['Coat', '45,000 IQD', coat.id, 'incomplete', 'Sara Ali', 'ckb'])
    // The same card tapped twice (Meta sends the notification again): one order.
    assert.deepEqual(await ordered(`WB_BUY:${offer.id}:${coat.id}`, { mid: 'buy_1' }), [], 'the same message id again')

    out = await say('07501234567')
    assert.equal(out[0]?.text, FORM_WORDS.ckb.city)
    out = await say('Erbil', { payload: 'WB_ANS:v:Erbil' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.address)
    out = await say('Azadi street 12')
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.size)
    assert.deepEqual(out[0]?.buttons?.map((button) => button.title), ['S', 'M', FORM_WORDS.ckb.buttons.cancel], 'the kind’s own sizes, not the form’s S, M and L')
    out = await say('M', { payload: 'WB_ANS:v:M' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.color)
    assert.deepEqual(out[0]?.buttons?.map((button) => button.title), ['Navy', 'Olive', FORM_WORDS.ckb.buttons.cancel], 'the kind’s own colours')
    out = await say('Olive', { payload: 'WB_ANS:v:Olive' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.quantity)
    out = await say('2')
    assert.ok(out[0]?.text.includes('Coat — 45,000 IQD'), 'the summary names the kind and its price')
    out = await say('yes', { payload: 'WB_ANS:yes' })
    const placed = app.store.shopOrderList()[0]
    assert.equal(out[0]?.text, FORM_WORDS.ckb.placed(placed?.code ?? ''))
    assert.deepEqual([placed?.product, placed?.price, placed?.size, placed?.color, placed?.quantity, placed?.status, placed?.productId], ['Coat', '45,000 IQD', 'M', 'Olive', 2, 'received', coat.id])
    // The owner's list shows the kind it was for, and the owner can change the kind’s price afterwards without touching the order.
    const list = await owner.me.get(`/v1/my/shop-orders?pageId=${owner.pageId}`)
    assert.deepEqual([list.body.orders[0].product, list.body.orders[0].price], ['Coat', '45,000 IQD'])
  })

  test('«Order» on another kind while one is being filled starts that kind’s form from the start; a kind without sizes asks the form’s own', async () => {
    const { offer, coat, hat } = await cardsOut()
    await ordered(`WB_BUY:${offer.id}:${coat.id}`)
    await say('07501234567')
    const out = await ordered(`WB_BUY:${offer.id}:${hat.id}`)
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ckb.phone), 'the new kind begins with the phone')
    const orders = app.store.shopOrderList()
    assert.equal(orders.length, 1, 'the unfinished one was dropped')
    assert.deepEqual([orders[0]?.product, orders[0]?.productId, orders[0]?.phone], ['Hat', hat.id, null])
    await say('07501234567')
    await say('Erbil', { payload: 'WB_ANS:v:Erbil' })
    const size = await say('Azadi street 12')
    assert.deepEqual(size[0]?.buttons?.map((button) => button.title), ['S', 'M', 'L', FORM_WORDS.ckb.buttons.cancel])
  })

  test('«Order» for an Arabic buyer: the kind’s Arabic name and the Arabic form', async () => {
    const owner = await seller()
    const made = await owner.publish(everything(owner))
    graph.recipientId = 'psid_88'
    await notify(fbComment('c_ar', 'هذا جميل جداً', 'psid_88'))
    await app.app.replier.idle()
    await press(quick(continuePayload(firstMessage()), { from: 'psid_88' }))
    const [coat] = made.products
    const card = cardsSent()[0]
    assert.deepEqual([card?.title, card?.subtitle], ['معطف', '45,000 IQD · دافئ وناعم'])
    assert.deepEqual(card?.buttons.map((button) => button.title), [APP_TEXTS.ar.orderButton, APP_TEXTS.ar.morePictures])
    const out = await ordered(`WB_BUY:${theOffer().id}:${coat?.id}`, { from: 'psid_88' })
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ar.phone))
    assert.deepEqual([app.store.shopOrderList()[0]?.product, app.store.shopOrderList()[0]?.lang], ['معطف', 'ar'])
  })

  test('a kind that has run out since the card went: the buyer is told and shown the kinds still in stock; nothing is ordered', async () => {
    const { owner, made, offer, coat, hat } = await cardsOut()
    const inputs = made.products.map((item) => ({ ...item, images: item.images.map((image) => image.id), inStock: item.name !== 'Coat' }))
    const saved = await owner.me.put(`/v1/my/templates/${made.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...everything(owner, { products: inputs }) })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    const cards = graph.named('sendCards').length
    const out = await ordered(`WB_BUY:${offer.id}:${coat.id}`)
    assert.deepEqual(out.map((message) => message.text), [APP_TEXTS.ckb.ranOut])
    assert.equal(graph.named('sendCards').length, cards + 1, 'the kind that is left')
    assert.equal(cardsSent().at(-1)?.title, 'Hat')
    assert.deepEqual(app.store.shopOrderList(), [])
    // The kind in stock is still orderable.
    assert.ok((await ordered(`WB_BUY:${offer.id}:${hat.id}`))[0]?.text.endsWith(FORM_WORDS.ckb.phone))

    // Everything out of stock: one line, no cards.
    await app.store.deleteShopOrder(app.store.shopOrderList()[0]?.id ?? '')
    const none = made.products.map((item) => ({ ...item, images: item.images.map((image) => image.id), inStock: false }))
    assert.equal((await owner.me.put(`/v1/my/templates/${made.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...everything(owner, { products: none }) })).status, 200)
    const calls = graph.named('sendCards').length
    assert.deepEqual((await ordered(`WB_BUY:${offer.id}:${hat.id}`)).map((message) => message.text), [APP_TEXTS.ckb.soldOut])
    assert.equal(graph.named('sendCards').length, calls)
    // And a kind taken out of the template: the same answer.
    assert.deepEqual((await ordered(`WB_BUY:${offer.id}:pr_00000000`)).map((message) => message.text), [APP_TEXTS.ckb.soldOut])
  })

  test('the order form switched off since: the buyer is told it is not available, and nothing is started', async () => {
    const { owner, made, offer, coat } = await cardsOut()
    const inputs = made.products.map((item) => ({ ...item, images: item.images.map((image) => image.id) }))
    assert.equal((await owner.me.put(`/v1/my/templates/${made.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...everything(owner, { products: inputs, order: { ...ORDER, on: false, product: '', price: '' } }) })).status, 200)
    const out = await ordered(`WB_BUY:${offer.id}:${coat.id}`)
    assert.deepEqual(out.map((message) => message.text), [FORM_WORDS.ckb.unavailable])
    assert.deepEqual(app.store.shopOrderList(), [])
  })

  test('someone else’s tap, or one after the week: one polite line and nothing else (no order, no pictures, no cards)', async () => {
    const { offer, coat } = await cardsOut()
    const before = graph.calls.length
    const stranger = { from: 'psid_99' }
    for (const body of [postback(`WB_BUY:${offer.id}:${coat.id}`, stranger), postback(`WB_PICS:${offer.id}:${coat.id}`, stranger), quick(`WB_MORE:${offer.id}`, stranger)]) await press(body)
    const lines = graph.calls.slice(before)
    assert.deepEqual(lines.map((entry) => [entry.name, entry.args[2], (entry.args[3] as { text: string }).text]), Array.from({ length: 3 }, () => ['sendMessage', 'psid_99', APP_TEXTS.ckb.expired]))
    assert.deepEqual(app.store.shopOrderList(), [])
    // The week passes: the commenter's own tap is late.
    app.clock.advance(OFFER_LIFE_MS + 60_000)
    const late = graph.calls.length
    assert.deepEqual(await press(postback(`WB_BUY:${offer.id}:${coat.id}`)), [text(APP_TEXTS.ckb.expired)])
    assert.deepEqual(await press(quick(`WB_MORE:${offer.id}`)), [text(APP_TEXTS.ckb.expired)])
    assert.equal(graph.calls.slice(late).filter((entry) => entry.name !== 'sendMessage').length, 0)
    assert.deepEqual(app.store.shopOrderList(), [])
    const results = (await activity()).filter((entry) => entry.action === 'facebook.tap').map((entry) => entry.details.result)
    assert.deepEqual([...new Set(results)].sort(), ['expired', 'other_person'])
  })

  test('a tap from the other platform, or on an offer nobody made, is ignored without a word', async () => {
    const { offer, coat } = await cardsOut()
    const before = graph.calls.length
    assert.deepEqual(await press(quick(`WB_MORE:${offer.id}`, { platform: 'instagram' })), [])
    assert.deepEqual(await press(postback(`WB_BUY:io_${'1'.repeat(24)}:${coat.id}`)), [])
    assert.deepEqual(await press(postback(`WB_BUY:${offer.id}`)), [], 'a button that names no kind')
    assert.deepEqual(await press(postback('WB_BUY:oops')), [])
    assert.deepEqual(graph.calls.slice(before).filter((entry) => entry.name.startsWith('send')), [])
    const results = (await activity()).filter((entry) => entry.action === 'facebook.tap').map((entry) => entry.details.result)
    assert.deepEqual(results.sort(), ['mismatch', 'unknown'])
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
      ['card', 'Coat'],
      ['card', 'Hat'],
    ])
    assert.equal(theOffer().status, 'sent')
    assert.deepEqual(await press(chat('سوپاس')), [], 'once')
    // The first button, tapped after the words, only brings the cards again (the text and voice went).
    assert.deepEqual(await press(quick(continuePayload(firstMessage()))), [['card', 'Coat'], ['card', 'Hat']])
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

  test('someone else’s words, the account’s own message, words after the week, or an answer to a form under way bring nothing', async () => {
    const owner = await seller()
    const made = await owner.publish(everything(owner, { blocks: ['products', 'text'], products: [product('Coat', owner.pictures.slice(3, 6), { price: '45,000 IQD', line: 'Warm' })] }))
    await comment(owner, 'c_1')
    assert.deepEqual(await press(chat('سڵاو', { from: 'psid_99' })), [], 'another person')
    assert.deepEqual(await press(chat('سڵاو', { from: PAGE_FB })), [], 'the page’s own message')
    assert.equal(theOffer().status, 'pending')

    // The buyer starts the order from the card: their words are the form's answers, and the blocks never go into the middle of it.
    const coat = made.products[0]
    const card = (firstMessage().cards ?? [])[0]
    const buy = card?.buttons[0]?.payload ?? ''
    assert.equal(buy, `WB_BUY:${theOffer().id}:${coat?.id}`)
    await notify(postback(buy))
    await app.app.replier.idle()
    await app.app.desk.idle()
    const out = await say('07501234567')
    assert.equal(out[0]?.text, FORM_WORDS.ckb.city)
    assert.ok(graph.named('sendMessage').every((entry) => (entry.args[3] as { text: string }).text !== 'The price is 25,000 IQD.'), 'not in the middle of the form')
    assert.equal(theOffer().status, 'pending')
    // The form ends (the buyer cancels): the next words are a first reply again, and bring what waited.
    assert.equal((await say('x', { payload: 'WB_ANS:cancel' }))[0]?.text, FORM_WORDS.ckb.cancelled)
    assert.deepEqual(await press(chat('سڵاو')), [text('The price is 25,000 IQD.')])

    // A week after the comment, a first reply brings nothing (Meta’s time for the private reply is over).
    await comment(owner, 'c_2')
    app.clock.advance(OFFER_LIFE_MS + 60_000)
    assert.deepEqual(await press(chat('سڵاو', { from: 'psid_77' })), [])
  })
})

describe('the order line that closes a sequence', () => {
  test('with the order form on and no products block: the form’s own product and its «Order» button after the last block', async () => {
    const owner = await seller()
    await owner.publish({ blocks: ['text', 'images'], images: owner.pictures.slice(0, 2), order: ORDER })
    await comment(owner, 'c_1')
    const sent = await press(quick(continuePayload(firstMessage())))
    assert.deepEqual(sent, [['images', owner.pictures.slice(0, 2).map(urlOf)], text(APP_TEXTS.ckb.closing('Winter coat', '45,000 IQD'))])
    const line = graph.named('sendMessage').at(-1)?.args[3] as { text: string; buttons: { title: string; payload: string }[] }
    assert.equal(line.buttons[0]?.title, APP_TEXTS.ckb.orderButton)
    assert.match(line.buttons[0]?.payload ?? '', /^WB_ORD:oo_[0-9a-f]{24}$/)
    assert.equal(app.store.orderOfferList().length, 1, 'the line made its order offer')
    // The tap starts the form for the form's own product.
    const out = await say('x', { payload: line.buttons[0]?.payload ?? '' })
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ckb.phone))
    assert.deepEqual([app.store.shopOrderList()[0]?.product, app.store.shopOrderList()[0]?.price, app.store.shopOrderList()[0]?.productId], ['Winter coat', '45,000 IQD', null])
  })

  test('no line when the form is off, when products carry their own «Order», or on Instagram', async () => {
    const off = await seller()
    await off.publish({ blocks: ['text', 'images'], images: off.pictures.slice(0, 2), order: { ...ORDER, on: false } })
    await comment(off, 'c_1')
    assert.deepEqual(await press(quick(continuePayload(firstMessage()))), [['images', off.pictures.slice(0, 2).map(urlOf)]])
    assert.deepEqual(app.store.orderOfferList(), [])
  })

  test('Instagram: no ordering at all (the form is Facebook’s)', async () => {
    const owner = await seller({ platform: 'instagram' })
    await owner.publish({ blocks: ['text', 'images'], images: owner.pictures.slice(0, 2), order: ORDER })
    await comment(owner, '18000000000000001')
    assert.deepEqual(await press(quick(continuePayload(firstMessage()), { platform: 'instagram' })), [['images', owner.pictures.slice(0, 2).map(urlOf)]])
    assert.deepEqual(app.store.orderOfferList(), [])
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

  test('a card Meta will not take is skipped (the others go and the sequence is sent); only kinds and codes are logged', async () => {
    const { payload } = await waiting()
    graph.fail('sendCards', new GraphError(400, 100, null, '(#100) Invalid parameter: Sara Ali'))
    await press(quick(payload))
    assert.equal(graph.named('sendCards').length, 2, 'the second card was still tried')
    assert.deepEqual([theOffer().status, theOffer().progress, theOffer().error], ['sent', 4, null])
    assert.deepEqual((await sequenceLog()).map((log) => [log.status, log.messages, log.skipped]), [['sent', 3, 1]])
    assert.ok(!JSON.stringify(await activity()).includes('Sara Ali'), 'Meta’s own words are not kept')
  })

  test('a voice note, pictures or a card Meta refuses for another reason end the sequence, kept as failed with the code; a second tap does not start it again', async () => {
    for (const [name, error, error_] of [
      ['sendAttachment', new GraphError(400, 100, 2018047, 'Upload attachment failure'), 'graph_100'],
      ['sendImages', new GraphError(400, 100, null, '(#100) Invalid parameter'), 'graph_100'],
      ['sendCards', new GraphError(400, 100, 33, 'Object does not exist'), 'graph_100'],
      ['sendCards', new GraphError(400, 200, null, 'Permissions error'), 'graph_200'],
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
    assert.deepEqual(graph.named('sendCards').length, 2)
    assert.equal(theOffer().progress, 4)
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

  test('a tap or words while the sequence is going do nothing; the sequence itself is once, the cards again only after it went', async () => {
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
    assert.ok(graph.named('sendCards').length <= 6, 'and at most the cards again for a tap that came after it')
  })

  test('a kind taken out of the template since the first message is not sent', async () => {
    const { owner, payload } = await waiting()
    const template = (await owner.me.get('/v1/my/state')).body.templates[0]
    const [coat, hat] = template.products
    const inputs = [hat].map((item: { images: { id: string }[] }) => ({ ...item, images: item.images.map((image) => image.id) }))
    const saved = await owner.me.put(`/v1/my/templates/${template.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'The price is 25,000 IQD.', ...everything(owner, { products: inputs }) })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.deepEqual(await press(quick(payload)), [['audio', urlOf(owner.voice)], ['images', owner.pictures.slice(0, 3).map(urlOf)], ['card', 'Hat']])
    assert.ok(!JSON.stringify(graph.named('sendCards')).includes(coat.id))
  })

  test('what was offered stays what was offered (the blocks, their order, the first message’s words); the cards show the kinds as they are now (price, stock)', async () => {
    const { owner, payload } = await waiting()
    const template = (await owner.me.get('/v1/my/state')).body.templates[0]
    const inputs = template.products.map((item: { name: string; images: { id: string }[] }) => ({ ...item, images: item.images.map((image) => image.id), ...(item.name === 'Coat' ? { price: '40,000 IQD' } : {}) }))
    // The owner reorders the blocks, rewrites the text and lowers a price after the comment.
    const saved = await owner.me.put(`/v1/my/templates/${template.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'A new text', ...everything(owner, { blocks: ['products', 'text', 'voice', 'images'], products: inputs }) })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.deepEqual((await press(quick(payload))).map(([kind]) => kind), ['audio', 'images', 'card', 'card'], 'the order of the first message')
    assert.equal(cardsSent()[0]?.subtitle, '40,000 IQD · Warm and soft', 'the price now')
  })
})
