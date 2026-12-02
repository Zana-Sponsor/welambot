import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { crc32, inflateRawSync } from 'node:zlib'
import { APP_TEXTS, planAnswer, type PlannedMessage, readComment, readOrderForm, readTopics, topicKey, withParts } from '../src/answers.ts'
import { GraphError } from '../src/graph.ts'
import { chatsIn, FORM_WORDS, inputOf, ordersSheet, questionOf, readAnswer, stepsOf, summaryOf } from '../src/shop.ts'
import type { ShopOrder, Template, TemplateOrderForm, TemplateTopic, TopicKind } from '../src/types.ts'
import { presetWords } from '../src/words.ts'
import { FakeGraph, PAGE_FB, POST } from './fake-graph.ts'
import { pdf } from './fixtures.ts'
import { addUser, call, readEvents, type Running, signIn, SITE, startApp } from './helpers.ts'

/*
 * What a comment asked (the template's questions, in Kurdish or Arabic), the order form in Messenger, the
 * orders a page's owner sees, changes and downloads, and the console's view of them.
 */

const at = new Date('2026-11-28T10:00:00Z')
let serial = 0

function topic(kind: TopicKind, parts: Partial<TemplateTopic> = {}): TemplateTopic {
  serial += 1
  return {
    id: `t_${serial.toString(16).padStart(8, '0')}`,
    kind,
    name: kind === 'custom' ? 'Warranty' : '',
    words: kind === 'custom' ? ['گەرەنتی', 'ضمان'] : presetWords(kind),
    replies: [`reply ${kind}`],
    repliesAr: [],
    blocks: ['text'],
    message: `message ${kind}`,
    messageAr: '',
    voice: null,
    images: [],
    ...parts,
  }
}

const form = (parts: Partial<TemplateOrderForm> = {}): TemplateOrderForm => ({
  on: true,
  category: 'clothing',
  words: presetWords('order'),
  product: 'Winter coat',
  price: '45,000 IQD',
  fields: ['size', 'color', 'quantity', 'notes'],
  models: [],
  sizes: ['S', 'M', 'L'],
  ages: [],
  colors: ['Black', 'Red'],
  flavors: [],
  weights: [],
  dates: [],
  cities: ['Erbil', 'Duhok'],
  ...parts,
})

/** A template as the engine reads it; `dmSend` and `imageButton` are the fields of a template saved before blocks. */
const template = (parts: Partial<Template> & { dmSend?: string; imageButton?: string } = {}): Template =>
  withParts({ id: 'tpl_1', ownerId: 'usr_1', name: 'T', replies: ['Thanks!'], tag: false, dm: true, dmText: 'Price: 25,000', images: [], createdAt: at, updatedAt: at, ...parts })

/** What a planned private message holds, with the fields a test does not care about at their usual values. */
const planned = (parts: Partial<PlannedMessage> & Pick<PlannedMessage, 'blocks' | 'text'>): PlannedMessage => ({
  voice: null,
  images: [],
  products: [],
  headline: '',
  moreButton: '',
  order: false,
  form: false,
  orderLine: null,
  lang: 'ckb',
  ...parts,
})

const first = () => 0

describe('what a comment asked', () => {
  test('the template’s questions are read on a paid plan, in the template’s order; the language is the matched word’s', () => {
    const price = topic('price')
    const address = topic('address')
    const tpl = template({ topics: [address, price] })
    assert.deepEqual(readComment(tpl, 'نرخی چەندە؟ ناونیشانتان لەکوێیە', { paid: true, platform: 'facebook' }), { topics: ['address', 'price'], order: false, lang: 'ckb' })
    assert.deepEqual(readComment(tpl, 'شكد السعر', { paid: true, platform: 'facebook' }), { topics: ['price'], order: false, lang: 'ar' })
    assert.deepEqual(readComment(tpl, 'زۆر جوانە', { paid: true, platform: 'facebook' }), { topics: [], order: false, lang: 'ckb' })
    // The free plan: nothing is read.
    assert.deepEqual(readComment(tpl, 'نرخ', { paid: false, platform: 'facebook' }), { topics: [], order: false, lang: 'ckb' })
    // A comment without words (a picture, a sticker).
    assert.deepEqual(readComment(tpl, null, { paid: true, platform: 'facebook' }), { topics: [], order: false, lang: 'ckb' })
    // A custom question is keyed by its id.
    const custom = topic('custom')
    assert.deepEqual(readComment(template({ topics: [custom] }), 'گەرەنتی هەیە؟', { paid: true, platform: 'instagram' }).topics, [`c:${custom.id}`])
    assert.equal(topicKey(custom), `c:${custom.id}`)
  })

  test('asking to order: Facebook only, with the form on and something to order', () => {
    const tpl = template({ order: form(), topics: [topic('price')] })
    assert.deepEqual(readComment(tpl, 'دەمەوێت 😍', { paid: true, platform: 'facebook' }), { topics: [], order: true, lang: 'ckb' })
    assert.deepEqual(readComment(tpl, 'اريد واحد شكد سعره', { paid: true, platform: 'facebook' }), { topics: ['price'], order: true, lang: 'ar' })
    assert.equal(readComment(tpl, 'دەمەوێت', { paid: true, platform: 'instagram' }).order, false, 'not on Instagram')
    assert.equal(readComment(template({ order: form({ on: false }) }), 'دەمەوێت', { paid: true, platform: 'facebook' }).order, false, 'the form off')
    assert.equal(readComment(template({ order: form() }), 'دەمەوێت', { paid: false, platform: 'facebook' }).order, false, 'not on the free plan')
  })
})

describe('what a comment gets', () => {
  const options = { paid: true, platform: 'facebook' as const, random: first }

  test('a question’s answer: its reply under the comment, its message in private; several questions in one message', () => {
    const price = topic('price', { replies: ['Sent you the price'], message: 'It is 25,000 IQD' })
    const delivery = topic('delivery', { message: 'Delivery: 5,000 IQD everywhere' })
    const tpl = template({ topics: [price, delivery] })
    assert.deepEqual(planAnswer(tpl, { topics: ['price'], lang: 'ckb' }, options), {
      reply: 'Sent you the price',
      message: planned({ blocks: ['text'], text: 'It is 25,000 IQD' }),
      by: 'topics',
    })
    const both = planAnswer(tpl, { topics: ['delivery', 'price'], lang: 'ckb' }, options)
    assert.equal(both.reply, 'reply delivery', 'the first question’s reply')
    assert.equal(both.message?.text, 'Delivery: 5,000 IQD everywhere\n\nIt is 25,000 IQD')
    // A question taken out of the template since: skipped; none left: the usual reply and message.
    assert.deepEqual(planAnswer(tpl, { topics: ['hours'], lang: 'ckb' }, options), { reply: 'Thanks!', message: planned({ blocks: ['text'], text: 'Price: 25,000' }), by: 'default' })
  })

  test('Arabic for a comment in Arabic, where the owner wrote it; Kurdish otherwise, and always on the free plan', () => {
    const price = topic('price', { replies: ['نرخەکەمان نارد'], repliesAr: ['أرسلنا السعر'], message: 'نرخ: 25,000', messageAr: 'السعر: 25,000' })
    const tpl = template({ topics: [price], repliesAr: ['شكراً لك'], dmTextAr: 'السعر في الرسالة' })
    assert.equal(planAnswer(tpl, { topics: ['price'], lang: 'ar' }, options).reply, 'أرسلنا السعر')
    assert.equal(planAnswer(tpl, { topics: ['price'], lang: 'ar' }, options).message?.text, 'السعر: 25,000')
    assert.equal(planAnswer(tpl, { topics: ['price'], lang: 'ckb' }, options).message?.text, 'نرخ: 25,000')
    assert.deepEqual(planAnswer(tpl, { topics: [], lang: 'ar' }, options).reply, 'شكراً لك')
    assert.deepEqual(planAnswer(tpl, { topics: [], lang: 'ar' }, options).message?.text, 'السعر في الرسالة')
    // No Arabic written: the Kurdish.
    const plain = template({ topics: [topic('price', { message: 'نرخ: 25,000' })] })
    assert.equal(planAnswer(plain, { topics: ['price'], lang: 'ar' }, options).message?.text, 'نرخ: 25,000')
    // The free plan: no questions, no Arabic.
    const free = planAnswer(tpl, { topics: ['price'], lang: 'ar' }, { ...options, paid: false })
    assert.deepEqual([free.reply, free.message?.text, free.by], ['Thanks!', 'Price: 25,000', 'default'])
  })

  test('blocks: a question’s own blocks in its order, the template’s own message by its blocks; content without its block is not sent', () => {
    const a = `${'a'.repeat(22)}.jpg`
    const b = `${'b'.repeat(22)}.jpg`
    const v = `${'v'.repeat(22)}.wav`
    const w = `${'w'.repeat(22)}.wav`
    const tpl = template({
      topics: [
        topic('size', { blocks: ['images'], message: '', images: [a, b] }),
        topic('price', { blocks: ['text', 'images'], images: [a] }),
        topic('hours', { blocks: ['voice', 'text'], voice: { media: v, mediaAr: w, seconds: 4 } }),
      ],
    })
    // Only pictures: the first block, no text of its own (the first message's words come from the headline or the app).
    assert.deepEqual(planAnswer(tpl, { topics: ['size'], lang: 'ckb' }, options).message, planned({ blocks: ['images'], text: '', images: [a, b] }))
    // Two questions: the blocks in the order they first appear, the words joined, each picture once.
    assert.deepEqual(planAnswer(tpl, { topics: ['size', 'price'], lang: 'ar' }, options).message, planned({ blocks: ['images', 'text'], text: 'message price', images: [a, b], lang: 'ar' }))
    // A recording: the Arabic one for Arabic buyers, the main one otherwise.
    assert.deepEqual(planAnswer(tpl, { topics: ['hours'], lang: 'ckb' }, options).message, planned({ blocks: ['voice', 'text'], text: 'message hours', voice: v }))
    assert.equal(planAnswer(tpl, { topics: ['hours'], lang: 'ar' }, options).message?.voice, w)
    // The free plan keeps pictures with the text, and no recording (voice is for the paid plans).
    const free = planAnswer(template({ blocks: ['voice', 'text', 'images'], voice: { media: v, mediaAr: null, seconds: 2 }, images: [a] }), {}, { ...options, paid: false }).message
    assert.deepEqual([free?.blocks, free?.voice, free?.images], [['text', 'images'], null, [a]])
    // The template's own message: its blocks, the continue button's words and the headline; a block with nothing in it is left out.
    assert.deepEqual(planAnswer(template({ blocks: ['images', 'text'], dmText: '', images: [a], moreButton: 'Photos', headline: 'Winter' }), {}, options).message, planned({ blocks: ['images'], text: '', images: [a], moreButton: 'Photos', headline: 'Winter' }))
    assert.deepEqual(planAnswer(template({ blocks: ['text', 'voice'], voice: null }), {}, options).message?.blocks, ['text'])
    // Saved before blocks: `dmSend` text sends no pictures; `images` sends pictures with the button’s words.
    assert.deepEqual(planAnswer(template({ dmSend: 'text', images: [a] }), {}, options).message?.images, [], 'text only: no pictures')
    assert.deepEqual(planAnswer(template({ dmSend: 'images', dmText: '', images: [a], imageButton: 'Photos' }), {}, options).message, planned({ blocks: ['images'], text: '', images: [a], moreButton: 'Photos' }))
    assert.equal(planAnswer(template({ dm: false }), {}, options).message, null, 'no private message')
  })

  test('asking to order: the form’s reply and button, after the answers to any question asked with it', () => {
    const tpl = template({ order: form(), topics: [topic('price', { message: 'It is 45,000' })] })
    assert.deepEqual(planAnswer(tpl, { order: true, topics: [], lang: 'ckb' }, options), {
      reply: APP_TEXTS.ckb.orderReply,
      message: planned({ blocks: ['text'], text: APP_TEXTS.ckb.orderIntro('Winter coat', '45,000 IQD'), order: true, form: true }),
      by: 'order',
    })
    assert.equal(planAnswer(tpl, { order: true, topics: ['price'], lang: 'ar' }, options).message?.text, `It is 45,000\n\n${APP_TEXTS.ar.orderIntro('Winter coat', '45,000 IQD')}`)
    // The form turned off since the comment came: the questions, then the usual replies.
    assert.equal(planAnswer(template({ order: form({ on: false }), topics: [topic('price')] }), { order: true, topics: ['price'] }, options).by, 'topics')
    assert.equal(planAnswer(tpl, { order: true }, { ...options, platform: 'instagram' }).by, 'default')
  })

  test('a page whose taps do not come back (it does not send its messages to the app): no order form, no pictures, no cards', () => {
    const a = `${'a'.repeat(22)}.jpg`
    const tpl = template({ order: form(), topics: [topic('price', { message: 'It is 45,000' }), topic('size', { blocks: ['images'], message: '', images: [a] })] })
    const noTaps = { ...options, taps: false }
    // Asked to order and the price: the price, without the form's button.
    assert.deepEqual(planAnswer(tpl, { order: true, topics: ['price'], lang: 'ckb' }, noTaps), {
      reply: 'reply price',
      message: planned({ blocks: ['text'], text: 'It is 45,000', noTaps: true }),
      by: 'topics',
    })
    // Only pictures, which cannot be offered: no message at all.
    assert.equal(planAnswer(tpl, { topics: ['size'], lang: 'ckb' }, noTaps).message, null)
    const own = planAnswer(template({ blocks: ['text', 'images'], images: [a], moreButton: 'Photos' }), {}, noTaps).message
    assert.deepEqual([own?.blocks, own?.text, own?.images, own?.noTaps], [['text'], 'Price: 25,000', [], true], 'the text goes alone')
    // A voice note first needs no tap on Facebook (it is the message itself), but cannot on Instagram.
    const v = `${'v'.repeat(22)}.wav`
    const voiceFirst = template({ blocks: ['voice', 'text'], voice: { media: v, mediaAr: null, seconds: 3 } })
    assert.deepEqual(planAnswer(voiceFirst, {}, noTaps).message?.blocks, ['voice'])
    assert.equal(planAnswer(voiceFirst, {}, { ...noTaps, platform: 'instagram' }).message, null)
  })
})

describe('a template’s questions and order form, checked', () => {
  const valid = { kind: 'price', words: ['نرخ'], replies: ['Sent'], blocks: ['text'], message: 'Price' }

  test('questions: one of each kind (the owner’s own: any number, named), words and a reply each, blocks with what each carries', () => {
    const picture = `${'a'.repeat(22)}.jpg`
    const voice = { media: `${'v'.repeat(22)}.wav`, mediaAr: null }
    const [read] = readTopics([{ ...valid, words: ['  نرخ ', 'نرخ', 'سعر', ''] }])
    assert.equal(read?.kind, 'price')
    assert.match(read?.id ?? '', /^t_[0-9a-f]{8}$/, 'a question without an id gets one')
    assert.deepEqual(read?.words, ['نرخ', 'سعر'], 'trimmed, empty and repeated words left out')
    assert.equal(readTopics([{ ...valid, id: 't_0000abcd' }])[0]?.id, 't_0000abcd', 'the app’s id is kept')
    const refused = (value: unknown, field: string) => assert.throws(() => readTopics(value), (error: { status?: number; code?: string; field?: string }) => error.status === 400 && error.field === field)
    refused([valid, valid], 'topics.1.kind')
    refused([{ ...valid, kind: 'custom' }], 'topics.0.name')
    refused([{ ...valid, words: [] }], 'topics.0.words')
    refused([{ ...valid, replies: ['  '] }], 'topics.0.replies')
    refused([{ ...valid, message: '' }], 'topics.0.message')
    refused([{ ...valid, blocks: ['images'] }], 'topics.0.images')
    refused([{ ...valid, blocks: ['text'], images: [picture] }], 'topics.0.images')
    refused([{ ...valid, blocks: ['text', 'voice'] }], 'topics.0.voice')
    refused([{ ...valid, blocks: ['text'], voice }], 'topics.0.voice')
    refused([{ ...valid, blocks: [] }], 'topics.0.blocks')
    refused([{ ...valid, blocks: ['text', 'text'] }], 'topics.0.blocks')
    refused([{ ...valid, blocks: ['text', 'products'] }], 'topics.0.blocks')
    refused([{ ...valid, id: 'bad' }], 'topics.0.id')
    refused([{ ...valid, id: 't_0000abcd' }, { ...valid, kind: 'address', id: 't_0000abcd' }], 'topics.1.id')
    refused([{ ...valid, message: 'ن'.repeat(501) }], 'topics.0.message')
    refused(Array.from({ length: 11 }, (_, index) => ({ ...valid, kind: 'custom', name: `Q${index}` })), 'topics')
    assert.throws(() => readTopics([{ ...valid, extra: 1 }]), (error: { code?: string }) => error.code === 'unknown_field')
    // Pictures only: no message needed. A recording with its text, in the owner's order.
    assert.deepEqual(readTopics([{ ...valid, blocks: ['images'], message: '', images: [picture] }])[0]?.blocks, ['images'])
    const both = readTopics([{ ...valid, blocks: ['voice', 'text', 'images'], images: [picture], voice: { ...voice, seconds: 3 } }])[0]
    assert.deepEqual([both?.blocks, both?.voice?.media, both?.voice?.seconds], [['voice', 'text', 'images'], voice.media, 3])
    // What a tab opened before blocks sends (`send`): read as the blocks it meant.
    const old = (send: string, extra: Record<string, unknown> = {}) => readTopics([{ kind: 'price', words: ['نرخ'], replies: ['Sent'], send, message: send === 'images' ? '' : 'Price', ...extra }])[0]
    assert.deepEqual(old('text')?.blocks, ['text'])
    assert.deepEqual(old('images', { images: [picture] })?.blocks, ['images'])
    assert.deepEqual(old('both', { images: [picture] })?.blocks, ['text', 'images'])
    assert.throws(() => old('sometimes'), (error: { field?: string }) => error.field === 'topics.0.send')
    assert.equal(readTopics(Array.from({ length: 10 }, (_, index) => ({ ...valid, kind: 'custom', name: `Q${index}` }))).length, 10)
  })

  test('the order form: something to order and words while it is on; its choices short enough for Messenger’s buttons', () => {
    const base = { on: true, category: 'clothing', words: ['دەمەوێت'], product: 'Coat', price: '', fields: ['notes', 'size'], sizes: ['S', 'M'], colors: [], cities: ['Erbil'] }
    assert.deepEqual(readOrderForm(base)?.fields, ['size', 'notes'], 'in the order they are asked')
    assert.equal(readOrderForm(null), null)
    assert.equal(readOrderForm({ ...base, on: false, product: '', words: [] })?.on, false, 'off: kept as it is')
    // Sizes are kept as written: XL and XXL are two (matching would read them alike), a repeat in another case once.
    assert.deepEqual(readOrderForm({ ...base, sizes: ['S', 'XL', 'XXL', 'xxl', '3XL'] })?.sizes, ['S', 'XL', 'XXL', '3XL'])
    const refused = (value: unknown, field: string) => assert.throws(() => readOrderForm(value), (error: { field?: string }) => error.field === field)
    refused({ ...base, product: '' }, 'order.product')
    refused({ ...base, words: [] }, 'order.words')
    refused({ ...base, category: 'cars' }, 'order.category')
    refused({ ...base, fields: ['phone'] }, 'order.fields')
    refused({ ...base, sizes: ['x'.repeat(21)] }, 'order.sizes')
    refused({ ...base, cities: Array.from({ length: 13 }, (_, index) => `City ${index}`) }, 'order.cities')
    refused({ ...base, on: 'yes' }, 'order.on')
  })
})

describe('the order form’s conversation, piece by piece', () => {
  const order = (parts: Partial<ShopOrder> = {}): ShopOrder => ({
    id: 'so_1',
    code: 'K7Q29P',
    ownerId: 'usr_1',
    pageId: 'pg_1',
    postId: POST,
    templateId: 'tpl_1',
    productId: null,
    buyerId: 'psid_77',
    buyerName: 'Sara Ali',
    lang: 'ckb',
    category: 'clothing',
    product: 'Winter coat',
    price: '45,000 IQD',
    phone: null,
    city: null,
    address: null,
    model: null,
    size: null,
    age: null,
    color: null,
    flavor: null,
    weight: null,
    quantity: null,
    date: null,
    message: null,
    notes: null,
    status: 'incomplete',
    pending: [],
    steps: ['phone', 'city', 'address', 'size', 'color', 'quantity', 'notes', 'confirm'],
    step: 'phone',
    lastMessageId: null,
    lastBuyerAt: at,
    placedAt: null,
    createdAt: at,
    updatedAt: at,
    ...parts,
  })
  const read = (step: ShopOrder['step'], text: string | null, payload: string | null = null, lang: 'ckb' | 'ar' = 'ckb') => readAnswer({ step, lang }, inputOf({ text, payload }))

  test('messages to a page: words and taps; never the page’s own, a picture’s button or Instagram', () => {
    const body = (message: Record<string, unknown>, sender = 'psid_77', object = 'page') => ({ object, entry: [{ id: PAGE_FB, messaging: [{ sender: { id: sender }, recipient: { id: PAGE_FB }, message }] }] })
    assert.deepEqual(chatsIn(body({ mid: 'm1', text: ' 0750 123 4567 ' })), [{ pageExternalId: PAGE_FB, senderId: 'psid_77', messageId: 'm1', text: ' 0750 123 4567 ', payload: null }])
    assert.deepEqual(chatsIn(body({ mid: 'm2', text: '🛒 داواکردن', quick_reply: { payload: `WB_ORD:oo_${'a'.repeat(24)}` } }))[0]?.payload, `WB_ORD:oo_${'a'.repeat(24)}`)
    assert.deepEqual(chatsIn(body({ mid: 'm3', text: 'x', is_echo: true })), [])
    assert.deepEqual(chatsIn(body({ mid: 'm4', quick_reply: { payload: `WB_IMG:io_${'a'.repeat(24)}` } })), [])
    assert.deepEqual(chatsIn(body({ mid: 'm5', text: 'x' }, PAGE_FB)), [], 'the page itself')
    assert.deepEqual(chatsIn(body({ mid: 'm6', text: 'x' }, 'igsid_1', 'instagram')), [])
    assert.deepEqual(chatsIn(body({ mid: 'm7', attachments: [{ type: 'image' }] }))[0]?.text, null, 'a picture: no words')
    assert.deepEqual(chatsIn(null), [])
  })

  test('the questions: always the phone, the city and the address; then the form’s own; then the summary', () => {
    assert.deepEqual(stepsOf({ fields: ['quantity', 'notes'] }), ['phone', 'city', 'address', 'quantity', 'notes', 'confirm'])
    assert.deepEqual(stepsOf({ fields: [] }), ['phone', 'city', 'address', 'confirm'])
    const phone = questionOf(order(), 'phone', form())
    assert.equal(phone.askPhone, true, 'Messenger’s button with the buyer’s own number')
    assert.deepEqual(phone.buttons?.map((b) => b.payload), ['WB_ANS:cancel'])
    assert.deepEqual(questionOf(order(), 'city', form()).buttons?.map((b) => b.title), ['Erbil', 'Duhok', FORM_WORDS.ckb.buttons.cancel])
    assert.deepEqual(questionOf(order({ lang: 'ar' }), 'quantity', null).buttons?.map((b) => b.payload), ['WB_ANS:v:1', 'WB_ANS:v:2', 'WB_ANS:v:3', 'WB_ANS:v:4', 'WB_ANS:v:5', 'WB_ANS:cancel'])
    assert.equal(questionOf(order({ lang: 'ar' }), 'notes', null).text, FORM_WORDS.ar.questions.notes)
    const many = form({ sizes: Array.from({ length: 12 }, (_, index) => `S${index}`) })
    assert.equal(questionOf(order(), 'size', many).buttons?.length, 13, 'Messenger’s most: 12 choices and “cancel”')
    for (const words of Object.values(FORM_WORDS)) for (const title of Object.values(words.buttons)) assert.ok([...title].length <= 20, title)
  })

  test('the summary shows what was asked, the phone as people read it', () => {
    const summary = summaryOf(order({ phone: '07501234567', city: 'Erbil', address: 'Azadi, near the mosque', size: 'M', color: 'Black', quantity: 2, notes: null, steps: ['phone', 'city', 'address', 'size', 'quantity', 'confirm'] }))
    assert.ok(summary.startsWith(FORM_WORDS.ckb.summary))
    assert.ok(summary.includes('Winter coat — 45,000 IQD'))
    assert.ok(summary.includes('0750 123 4567'))
    assert.ok(summary.includes(`${FORM_WORDS.ckb.labels.size}: M`))
    assert.ok(!summary.includes('Black'), 'colour was not asked')
    assert.ok(!summary.includes(FORM_WORDS.ckb.labels.notes))
    assert.ok(summary.endsWith(FORM_WORDS.ckb.confirm))
  })

  test('each answer: right ones move on, wrong ones are asked again saying why', () => {
    assert.deepEqual(read('phone', '٠٧٥٠ ١٢٣ ٤٥٦٧'), { kind: 'next', patch: { phone: '07501234567' } })
    assert.deepEqual(read('phone', null, '+964 770 123 4567'), { kind: 'next', patch: { phone: '07701234567' } }, 'the number Messenger offered')
    assert.deepEqual(read('phone', '12345'), { kind: 'again', warning: FORM_WORDS.ckb.phoneWrong })
    assert.deepEqual(read('phone', '12345', null, 'ar'), { kind: 'again', warning: FORM_WORDS.ar.phoneWrong })
    assert.deepEqual(read('phone', null), { kind: 'again', warning: null }, 'a sticker: the question again')
    assert.deepEqual(read('city', null, 'WB_ANS:v:Erbil'), { kind: 'next', patch: { city: 'Erbil' } })
    assert.deepEqual(read('city', 'Soran'), { kind: 'next', patch: { city: 'Soran' } }, 'a city typed')
    assert.deepEqual(read('city', 'x'), { kind: 'again', warning: FORM_WORDS.ckb.cityWrong })
    assert.deepEqual(read('address', 'Azadi'), { kind: 'next', patch: { address: 'Azadi' } })
    assert.deepEqual(read('address', 'Az'), { kind: 'again', warning: FORM_WORDS.ckb.addressWrong })
    assert.deepEqual(read('size', null, 'WB_ANS:v:M'), { kind: 'next', patch: { size: 'M' } })
    assert.deepEqual(read('color', 'سوور'), { kind: 'next', patch: { color: 'سوور' } })
    assert.deepEqual(read('quantity', 'دوو'), { kind: 'next', patch: { quantity: 2 } })
    assert.deepEqual(read('quantity', null, 'WB_ANS:v:3'), { kind: 'next', patch: { quantity: 3 } })
    assert.deepEqual(read('quantity', '0'), { kind: 'again', warning: FORM_WORDS.ckb.quantityWrong })
    assert.deepEqual(read('notes', null, 'WB_ANS:skip'), { kind: 'next', patch: { notes: null } })
    assert.deepEqual(read('notes', 'نەخێر'), { kind: 'next', patch: { notes: null } })
    assert.deepEqual(read('notes', 'نا، بەڵام ڕەشی بێت'), { kind: 'next', patch: { notes: 'نا، بەڵام ڕەشی بێت' } }, '“no, but…” is a note')
    assert.deepEqual(read('confirm', null, 'WB_ANS:yes'), { kind: 'placed' })
    assert.deepEqual(read('confirm', 'بەڵێ ڕاستە'), { kind: 'placed' })
    assert.deepEqual(read('confirm', 'نعم'), { kind: 'placed' })
    assert.deepEqual(read('confirm', null, 'WB_ANS:edit'), { kind: 'restart' })
    assert.deepEqual(read('confirm', 'hmm'), { kind: 'again', warning: null })
  })

  test('cancelling: the button at any question, or the word alone (an address may contain it)', () => {
    assert.deepEqual(read('address', null, 'WB_ANS:cancel'), { kind: 'cancelled' })
    assert.deepEqual(read('phone', 'هەڵوەشاندنەوە'), { kind: 'cancelled' })
    assert.deepEqual(read('city', 'الغاء'), { kind: 'cancelled' })
    assert.deepEqual(read('address', 'شارع الغاء الرسوم قرب الجامع'), { kind: 'next', patch: { address: 'شارع الغاء الرسوم قرب الجامع' } })
  })

  test('the Excel sheet: right to left, oldest first, the phone as text, statuses in the language asked', () => {
    const orders = [
      order({ id: 'so_2', phone: '07701234567', city: 'Duhok', address: 'Masike', quantity: 1, status: 'approved', placedAt: new Date('2026-11-28T09:00:00Z'), createdAt: new Date('2026-11-28T08:58:00Z') }),
      order({ id: 'so_1', buyerName: 'Sara <Ali> & co', phone: '07501234567', city: 'Erbil', address: 'Azadi', quantity: 2, status: 'received', placedAt: new Date('2026-11-27T21:30:00Z') }),
    ]
    const files = unzip(ordersSheet(orders, 'ckb'))
    assert.deepEqual([...files.keys()].sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? ''
    assert.ok(sheet.includes('rightToLeft="1"'))
    assert.ok(sheet.includes('<pane ySplit="1"'), 'the header stays in view')
    // #, code, date, buyer, phone, city, address, product, price; the four questions asked; the status.
    assert.ok(sheet.includes('<autoFilter ref="A1:N3"/>'))
    assert.ok(sheet.includes('<t xml:space="preserve">کۆد</t>') && sheet.includes('K7Q29P'), 'each order’s code')
    assert.ok(!sheet.includes('مۆدێل'), 'no column for a question none of them was asked')
    // 21:30 UTC on the 27th is 00:30 on the 28th in Erbil; the older order first.
    assert.ok(sheet.indexOf('2026-11-28 00:30') < sheet.indexOf('2026-11-28 12:00'))
    assert.ok(sheet.includes('<t xml:space="preserve">07501234567</t>'), 'a phone keeps its 0')
    assert.ok(sheet.includes('Sara &lt;Ali&gt; &amp; co'))
    assert.ok(sheet.includes('وەرگیراوە') && sheet.includes('پەسەندکرا'))
    assert.ok(files.get('xl/workbook.xml')?.includes('داواکارییەکان'))
    const english = unzip(ordersSheet(orders, 'en')).get('xl/worksheets/sheet1.xml') ?? ''
    assert.ok(!english.includes('rightToLeft') && english.includes('Approved'))
    // A cake shop's questions: a column each, the delivery date apart from the order's date.
    const cake = order({ id: 'so_3', flavor: 'Chocolate', weight: '2 kg', date: 'Friday 5pm', message: 'Happy birthday', status: 'received', steps: ['phone', 'city', 'address', 'flavor', 'weight', 'date', 'message', 'confirm'] })
    const cakes = unzip(ordersSheet([cake], 'en')).get('xl/worksheets/sheet1.xml') ?? ''
    for (const title of ['Flavour', 'Weight', 'Delivery date', 'Message', 'Chocolate', 'Friday 5pm', 'Happy birthday']) assert.ok(cakes.includes(`>${title}<`), title)
    assert.ok(cakes.includes('<autoFilter ref="A1:N2"/>'))
  })
})

// ------------------------------------------------------------------ through the API, with a fake Facebook

const SECRET = 'test-app-secret'
const KEY = randomBytes(32)
const ADMIN = { email: 'admin@welambot.com', password: 'Admin-pass-2026!' }
let app: Running
let graph: FakeGraph
let mids = 0

beforeEach(async () => {
  graph = new FakeGraph()
  app = await startApp({ facebook: { appSecret: SECRET, tokenKey: KEY, configId: '998877665544' }, graph, random: first })
})

afterEach(async () => {
  await app.app.desk.idle()
  await app.close()
})

async function visit(path: string, cookie?: string) {
  const response = await fetch(app.base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
  return { status: response.status, location: response.headers.get('location') ?? '', cookies: response.headers.getSetCookie() }
}
const cookiePart = (cookies: string[], name: string) => cookies.find((line) => line.startsWith(`${name}=`))?.split(';')[0] ?? ''

const as = (cookie: string) => ({
  get: (path: string) => call(app.base, 'GET', path, { cookie }),
  post: (path: string, body?: unknown) => call(app.base, 'POST', path, { cookie, ...(body === undefined ? {} : { body }) }),
  put: (path: string, body: unknown) => call(app.base, 'PUT', path, { cookie, body }),
  patch: (path: string, body: unknown) => call(app.base, 'PATCH', path, { cookie, body }),
  del: (path: string) => call(app.base, 'DELETE', path, { cookie }),
  bytes: async (path: string) => {
    const response = await fetch(app.base + path, { headers: { origin: SITE, cookie } })
    return { status: response.status, type: response.headers.get('content-type'), disposition: response.headers.get('content-disposition'), body: Buffer.from(await response.arrayBuffer()) }
  },
  receipt: async (id: string, bytes: Buffer, type = 'image/png') => {
    const response = await fetch(`${app.base}/v1/my/shop-orders/${id}/receipt`, { method: 'PUT', headers: { origin: SITE, cookie, 'content-type': type }, body: bytes })
    return { status: response.status, body: (await response.json()) as { told?: string; order?: { waiting: number } } }
  },
  upload: async (bytes: Buffer) => {
    const response = await fetch(`${app.base}/v1/my/media`, { method: 'POST', headers: { origin: SITE, cookie, 'content-type': 'image/jpeg' }, body: bytes })
    return (await response.json()) as { image: { id: string } }
  },
})

async function notify(body: unknown) {
  const raw = JSON.stringify(body)
  const response = await fetch(`${app.base}/v1/facebook/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` },
    body: raw,
  })
  assert.equal(response.status, 200)
}

const comment = (id: string, text: string, from = 'psid_77') => ({
  object: 'page',
  entry: [
    {
      id: PAGE_FB,
      time: 1764320000,
      changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: id, post_id: POST, parent_id: POST, from: { id: from, name: 'Sara Ali' }, message: text, created_time: 1764320000 } }],
    },
  ],
})

/** A message from the buyer to the page: words, a button's payload, or both (a tap carries its title too). */
const chat = (options: { text?: string; payload?: string; mid?: string; from?: string; page?: string }) => ({
  object: 'page',
  entry: [
    {
      id: options.page ?? PAGE_FB,
      time: 1764320000,
      messaging: [
        {
          sender: { id: options.from ?? 'psid_77' },
          recipient: { id: options.page ?? PAGE_FB },
          timestamp: 1764320000000,
          message: { mid: options.mid ?? `m_${(mids += 1)}`, ...(options.text ? { text: options.text } : {}), ...(options.payload ? { quick_reply: { payload: options.payload } } : {}) },
        },
      ],
    },
  ],
})

/** A tap on a card's button (Meta's `messaging_postbacks` event). */
const postback = (payload: string, options: { mid?: string; from?: string } = {}) => ({
  object: 'page',
  entry: [
    {
      id: PAGE_FB,
      time: 1764320000,
      messaging: [{ sender: { id: options.from ?? 'psid_77' }, recipient: { id: PAGE_FB }, timestamp: 1764320000000, postback: { mid: options.mid ?? `pb_${(mids += 1)}`, title: 'Button', payload } }],
    },
  ],
})

/** The private reply the n-th comment got (from the end: -1 is the last), with its first quick reply as `button`. */
const privateMessage = (index = -1) => {
  const raw = graph.named('privateReply').at(index)?.args[3] as { text: string; quickReplies?: { title: string; payload: string }[] }
  return { ...raw, button: raw.quickReplies?.[0] }
}

/** What the page sent the buyer in Messenger since `from` (the n-th message on). */
const sent = (from = 0) => graph.named('sendMessage').slice(from).map((entry) => entry.args[3] as { text: string; buttons?: { title: string; payload: string }[]; askPhone?: boolean })

async function say(options: Parameters<typeof chat>[0]) {
  const before = graph.named('sendMessage').length
  await notify(chat(options))
  await app.app.desk.idle()
  return sent(before)
}

/** Signs in with Facebook, starts the free plan, makes the template and switches the post on with it. */
async function ready(fields: Record<string, unknown> = {}, { paid = true } = {}) {
  const start = await visit('/v1/auth/facebook/start?next=%2Fhome')
  const state = new URL(start.location).searchParams.get('state') ?? ''
  const back = await visit(`/v1/auth/facebook/callback?code=CODE-1&state=${state}`, cookiePart(start.cookies, 'wb_fb_state'))
  const session = cookiePart(back.cookies, 'wb_session')
  const me = as(session)
  const page = await app.store.findPageByExternalId('facebook', PAGE_FB)
  const pageId = page?.id ?? ''
  assert.equal((await me.post(`/v1/my/pages/${pageId}/free`)).status, 200)
  if (paid) {
    const free = (await app.store.findPage(pageId))?.plan
    assert.ok(free)
    await app.store.updatePage(pageId, { plan: { ...free, packageId: 'pro', source: 'admin' } }, app.clock.now())
  }
  const made = await me.post('/v1/my/templates', { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'Welcome to our shop.', ...fields })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const on = await me.put(`/v1/my/pages/${pageId}/posts/${POST}`, { active: true, autoLike: false, templateId: made.body.template.id })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  return { session, me, pageId, template: made.body.template }
}

const PRICE = { id: 't_00000001', kind: 'price', words: ['نرخ', 'سعر', 'شكد', 'price'], replies: ['سڵاو بەڕێز، نرخەکەمان لەنامەی تایبەت نارد'], repliesAr: ['أهلاً، أرسلنا السعر في رسالة خاصة'], blocks: ['text'], message: 'نرخ: 45,000 دینار', messageAr: 'السعر: 45,000 دينار' }
const ORDER = { on: true, category: 'clothing', words: ['دەمەوێت', 'اريد', 'order'], product: 'Winter coat', price: '45,000 IQD', fields: ['size', 'color', 'quantity', 'notes'], sizes: ['S', 'M', 'L'], colors: ['Black', 'Red'], cities: ['Erbil', 'Duhok'] }

describe('templates with questions, Arabic and an order form', () => {
  test('kept and sent back; an older app that does not send them leaves them as they are; checked', async () => {
    const { me, template } = await ready({ topics: [PRICE], repliesAr: ['شكراً'], dmTextAr: 'أهلاً بك', order: ORDER })
    // A question as the app reads it: its blocks (and, for one release, the `send` an older tab reads).
    assert.deepEqual(template.topics, [{ ...PRICE, name: '', voice: null, images: [], send: 'text' }])
    assert.deepEqual(template.repliesAr, ['شكراً'])
    assert.equal(template.dmTextAr, 'أهلاً بك')
    assert.equal(template.dmSend, 'text', 'for an app tab opened before blocks')
    assert.deepEqual([template.blocks, template.headline, template.moreButton, template.voice, template.products], [['text'], '', '', null, []])
    // Sent as an older app does (no lists for the newer questions): kept, with those lists empty.
    assert.deepEqual(template.order, { ...ORDER, models: [], ages: [], flavors: [], weights: [], dates: [] })
    // An app from before: name, replies and the message only.
    const old = await me.put(`/v1/my/templates/${template.id}`, { name: 'Shop 2', replies: ['Hi'], tag: false, dm: true, dmText: 'Welcome', images: [], imageButton: '' })
    assert.equal(old.status, 200, JSON.stringify(old.body))
    assert.deepEqual([old.body.template.name, old.body.template.topics.length, old.body.template.order?.product, old.body.template.repliesAr], ['Shop 2', 1, 'Winter coat', ['شكراً']])
    // Taken out by the new app.
    const cleared = await me.put(`/v1/my/templates/${template.id}`, { name: 'Shop', replies: ['Hi'], tag: false, dm: true, dmText: 'x', images: [], imageButton: '', topics: [], order: null, repliesAr: [], dmTextAr: '' })
    assert.deepEqual([cleared.body.template.topics, cleared.body.template.order, cleared.body.template.repliesAr], [[], null, []])
    const refused = async (fields: Record<string, unknown>, field: string, status = 400) => {
      const answer = await me.post('/v1/my/templates', { name: 'Bad', replies: ['Hi'], tag: false, dm: true, dmText: 'x', ...fields })
      assert.equal(answer.status, status, JSON.stringify(answer.body))
      assert.equal(answer.body.field, field)
    }
    await refused({ topics: [PRICE, PRICE] }, 'topics.1.kind')
    await refused({ order: { ...ORDER, product: '' } }, 'order.product')
    await refused({ dmSend: 'images' }, 'images')
    await refused({ dmSend: 'sometimes' }, 'dmSend')
    await refused({ dmText: '', dmSend: 'text' }, 'dmText')
    await refused({ blocks: ['text', 'text'] }, 'blocks')
    await refused({ blocks: ['pictures'] }, 'blocks')
    await refused({ blocks: [] }, 'blocks')
    await refused({ blocks: ['text', 'voice'] }, 'voice')
    await refused({ headline: 'x'.repeat(81) }, 'headline')
    await refused({ moreButton: 'x'.repeat(21) }, 'moreButton')
    // Someone else's picture in a question.
    await refused({ topics: [{ ...PRICE, blocks: ['images'], images: [`${'z'.repeat(22)}.jpg`] }] }, 'images', 404)
    // Pictures only: no text needed.
    const pic = await me.upload(jpeg())
    const pictures = await me.post('/v1/my/templates', { name: 'Pics', replies: ['Hi'], tag: false, dm: true, dmText: '', dmSend: 'images', images: [pic.image.id], imageButton: 'Photos' })
    assert.equal(pictures.status, 201, JSON.stringify(pictures.body))
    assert.equal(pictures.body.template.dmSend, 'images', 'an older tab’s field')
    assert.deepEqual([pictures.body.template.blocks, pictures.body.template.moreButton], [['images'], 'Photos'])
    // The same, as blocks: pictures first, then the text; the headline and the button’s words kept.
    const composed = await me.post('/v1/my/templates', { name: 'Blocks', replies: ['Hi'], tag: false, dm: true, dmText: 'Price inside', blocks: ['images', 'text'], images: [pic.image.id], headline: 'Winter coats', moreButton: 'Read more' })
    assert.equal(composed.status, 201, JSON.stringify(composed.body))
    assert.deepEqual([composed.body.template.blocks, composed.body.template.headline, composed.body.template.moreButton], [['images', 'text'], 'Winter coats', 'Read more'])
    assert.equal(composed.body.template.dmSend, 'both')
  })
})

describe('answers by question', () => {
  test('a paid page: the question’s reply and message, in Kurdish or Arabic; the usual ones otherwise; counted per post', async () => {
    const { me, pageId } = await ready({ topics: [PRICE], repliesAr: ['شكراً لك'], dmTextAr: 'أهلاً بك في متجرنا' })
    await notify(comment('c_1', 'نرخی چەندە؟'))
    await notify(comment('c_2', 'شكد السعر؟'))
    await notify(comment('c_3', 'زۆر جوانە'))
    await notify(comment('c_4', 'هذا جميل جداً'))
    await app.app.replier.idle()
    const replies = Object.fromEntries(graph.named('reply').map((entry) => [entry.args[0], entry.args[2]]))
    const messages = Object.fromEntries(graph.named('privateReply').map((entry) => [entry.args[2], (entry.args[3] as { text: string }).text]))
    assert.deepEqual(replies, { c_1: PRICE.replies[0], c_2: PRICE.repliesAr[0], c_3: 'Thank you!', c_4: 'شكراً لك' })
    assert.deepEqual(messages, { c_1: PRICE.message, c_2: PRICE.messageAr, c_3: 'Welcome to our shop.', c_4: 'أهلاً بك في متجرنا' })
    const jobs = Object.fromEntries(app.store.replyJobList().map((job) => [job.id, [job.topics ?? [], job.lang]]))
    assert.deepEqual(jobs, { c_1: [['price'], 'ckb'], c_2: [['price'], 'ar'], c_3: [[], 'ckb'], c_4: [[], 'ar'] })
    assert.ok(app.store.replyJobList().every((job) => !('text' in job)), 'the words are not kept')
    const stats = await me.get(`/v1/my/pages/${pageId}/stats`)
    assert.deepEqual(stats.body.totals.topics, { price: 2 })
    assert.deepEqual(stats.body.posts[0].topics, { price: 2 })
    assert.equal(stats.body.posts[0].comments, 4)
  })

  test('the free plan: the usual reply and message for every comment, in Kurdish', async () => {
    await ready({ topics: [PRICE], repliesAr: ['شكراً لك'] }, { paid: false })
    await notify(comment('c_1', 'نرخ؟'))
    await notify(comment('c_2', 'شكد السعر'))
    await app.app.replier.idle()
    assert.deepEqual(
      graph.named('reply').map((entry) => entry.args[2]),
      ['Thank you!', 'Thank you!'],
    )
    assert.ok(app.store.replyJobList().every((job) => !job.topics))
  })

  test('a question answered with pictures: the first as a card with the button, the others on a tap (a card’s button is a postback)', async () => {
    const { me } = await ready()
    const [one, two, three] = [await me.upload(jpeg()), await me.upload(jpeg(901)), await me.upload(jpeg(902))]
    const templates = (await me.get('/v1/my/state')).body.templates
    const updated = await me.put(`/v1/my/templates/${templates[0].id}`, {
      name: 'Shop',
      replies: ['Thank you!'],
      tag: false,
      dm: true,
      dmText: 'Welcome',
      topics: [{ kind: 'size', words: ['سایز', 'قیاس'], replies: ['سایزەکانمان نارد'], blocks: ['images'], message: '', images: [one.image.id, two.image.id, three.image.id] }],
    })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    await notify(comment('c_1', 'سایزی چی هەیە؟'))
    await app.app.replier.idle()
    const [card] = (graph.named('privateReply')[0]?.args[3] as { cards: { title: string; subtitle: string; imageUrl: string; buttons: { title: string; payload: string }[] }[] }).cards
    assert.equal(card?.title, APP_TEXTS.ckb.cardTitle, 'no words of its own: the app’s')
    assert.equal(card?.imageUrl, `https://api.welambot.com/v1/media/${one.image.id}`, 'the first picture is the card’s')
    assert.deepEqual(card?.buttons.map((button) => button.title), [APP_TEXTS.ckb.imagesButton])
    const payload = card?.buttons[0]?.payload ?? ''
    assert.match(payload, /^WB_MORE:io_[0-9a-f]{24}$/)
    await notify(postback(payload))
    await app.app.replier.idle()
    await app.app.desk.idle()
    assert.deepEqual(graph.named('sendImages').map((entry) => entry.args[4]), [[two.image.id, three.image.id].map((id) => `https://api.welambot.com/v1/media/${id}`)], 'the pictures the card did not show')
    assert.equal(graph.named('sendMessage').length, 0, 'a picture’s tap is not the order form’s')
  })
})

describe('the order form in Messenger', () => {
  /** A comment asking to order, answered; returns the form's button payload. */
  async function asked(text = 'دەمەوێت 😍', id = 'c_o1') {
    await notify(comment(id, text))
    await app.app.replier.idle()
    return privateMessage()
  }

  test('from the comment to a placed order: each question, wrong answers asked again, the summary, the thanks', async () => {
    const { me, pageId } = await ready({ topics: [PRICE], order: ORDER })
    const message = await asked('نرخی چەندە؟ دەمەوێت')
    assert.equal(graph.named('reply')[0]?.args[2], APP_TEXTS.ckb.orderReply)
    assert.equal(message.text, `${PRICE.message}\n\n${APP_TEXTS.ckb.orderIntro('Winter coat', '45,000 IQD')}`)
    assert.equal(message.button?.title, '🛒 داواکردن')
    assert.match(message.button?.payload ?? '', /^WB_ORD:oo_[0-9a-f]{24}$/)
    const job = app.store.replyJobList()[0]
    assert.deepEqual([job?.order, job?.topics, job?.fromName], [true, ['price'], null], 'the name is not kept with the job')
    assert.equal(app.store.orderOfferList()[0]?.buyerName, 'Sara Ali')

    // The tap: the order starts with the phone.
    let out = await say({ text: '🛒 داواکردن', payload: message.button?.payload ?? '', mid: 'tap_1' })
    assert.equal(out.length, 1)
    assert.ok(out[0]?.text.startsWith(FORM_WORDS.ckb.start('Sara')))
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ckb.phone))
    assert.equal(out[0]?.askPhone, true)
    // The same tap again (Meta sends it twice): nothing more.
    assert.deepEqual(await say({ text: '🛒 داواکردن', payload: message.button?.payload ?? '', mid: 'tap_1' }), [])
    assert.equal(app.store.shopOrderList().length, 1)

    out = await say({ text: '0750 123' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.phoneWrong)
    out = await say({ text: '٠٧٥٠ ١٢٣ ٤٥٦٧' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.city)
    assert.deepEqual(out[0]?.buttons?.map((b) => b.title), ['Erbil', 'Duhok', FORM_WORDS.ckb.buttons.cancel])
    out = await say({ text: 'Erbil', payload: 'WB_ANS:v:Erbil' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.address)
    out = await say({ text: 'aa' })
    assert.equal(out[0]?.text, `${FORM_WORDS.ckb.addressWrong}\n\n${FORM_WORDS.ckb.address}`)
    out = await say({ text: 'گەڕەکی ئازادی، نزیک مزگەوتی گەورە' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.size)
    out = await say({ text: 'M', payload: 'WB_ANS:v:M' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.color)
    out = await say({ text: 'ڕەش' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.quantity)
    out = await say({ text: 'دوو دانە' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.notes)
    out = await say({ text: 'نییە', payload: 'WB_ANS:skip' })
    assert.ok(out[0]?.text.includes('0750 123 4567') && out[0]?.text.includes('ڕەش') && out[0]?.text.includes(': 2'))
    assert.deepEqual(out[0]?.buttons?.map((b) => b.payload), ['WB_ANS:yes', 'WB_ANS:edit', 'WB_ANS:cancel'])
    // Not on the open list yet: still being filled.
    assert.deepEqual((await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders, [])
    out = await say({ text: '✅ بەڵێ، بینێرە', payload: 'WB_ANS:yes' })
    const code = app.store.shopOrderList()[0]?.code ?? ''
    assert.match(code, /^[2-9A-HJ-NP-Z]{6}$/, 'a short code with no look-alike letters')
    assert.equal(out[0]?.text, FORM_WORDS.ckb.placed(code))
    assert.ok(out[0]?.text.includes(`کۆدی داواکاری: ${code}`))

    const list = await me.get(`/v1/my/shop-orders?pageId=${pageId}`)
    assert.equal(list.status, 200)
    const [order] = list.body.orders
    assert.equal(order.code, code)
    assert.deepEqual(
      { buyerName: order.buyerName, phone: order.phone, city: order.city, address: order.address, size: order.size, color: order.color, quantity: order.quantity, notes: order.notes, status: order.status, product: order.product, price: order.price, step: order.step, canTell: order.canTell },
      { buyerName: 'Sara Ali', phone: '07501234567', city: 'Erbil', address: 'گەڕەکی ئازادی، نزیک مزگەوتی گەورە', size: 'M', color: 'ڕەش', quantity: 2, notes: null, status: 'received', product: 'Winter coat', price: '45,000 IQD', step: null, canTell: true },
    )
    assert.equal('buyerId' in order, false, 'the buyer’s Messenger id stays on the server')
    assert.deepEqual(list.body.counts, { received: 1 })
    // The first screen counts the new ones per page.
    assert.deepEqual((await me.get('/v1/my/state')).body.shopOrders, { [pageId]: 1 })
    // The owner's notice: the buyer's first name, what and the code (worded by the app); the pulse has it too.
    const notice = (await me.get('/v1/my/state')).body.notices.find((entry: { kind: string }) => entry.kind === 'shop_order')
    assert.deepEqual(notice?.data, { pageName: 'Shilan Shop', orderId: order.id, code, product: 'Winter coat', buyer: 'Sara' })
    assert.equal(notice?.pageId, pageId)
    const pulse = await me.get('/v1/my/pulse')
    assert.equal(pulse.status, 200)
    assert.deepEqual([pulse.body.shopOrders, pulse.body.notices[0]?.id], [{ [pageId]: 1 }, notice?.id])
    // Done: what the buyer writes now is the page's to answer.
    assert.deepEqual(await say({ text: 'سوپاس' }), [])
    // Logged without the buyer.
    await new Promise((resolve) => setTimeout(resolve, 20))
    const logged = (await app.store.listEvents({ kind: 'activity', limit: 50 })).filter((entry) => entry.action.startsWith('shop.'))
    assert.deepEqual(logged.map((entry) => entry.action).sort(), ['shop.order_placed', 'shop.order_started'])
    assert.ok(!JSON.stringify(logged).includes('07501234567') && !JSON.stringify(logged).includes('psid_77'))
  })

  test('in Arabic for a comment in Arabic; editing at the summary starts again; cancelling drops the order', async () => {
    await ready({ order: { ...ORDER, fields: [] } })
    const message = await asked('اريد واحد')
    assert.equal(graph.named('reply')[0]?.args[2], APP_TEXTS.ar.orderReply)
    assert.equal(message.button?.title, '🛒 اطلب الآن')
    let out = await say({ payload: message.button?.payload ?? '', text: '🛒 اطلب الآن' })
    assert.ok(out[0]?.text.endsWith(FORM_WORDS.ar.phone))
    await say({ text: '07701234567' })
    await say({ text: 'Duhok', payload: 'WB_ANS:v:Duhok' })
    out = await say({ text: 'مقابل الجامع الكبير' })
    assert.ok(out[0]?.text.startsWith(FORM_WORDS.ar.summary))
    out = await say({ payload: 'WB_ANS:edit', text: '✏️ تعديل' })
    assert.equal(out[0]?.text, FORM_WORDS.ar.phone)
    assert.equal(app.store.shopOrderList()[0]?.phone, null, 'the answers start over')
    out = await say({ payload: 'WB_ANS:cancel', text: '❌ إلغاء' })
    assert.equal(out[0]?.text, FORM_WORDS.ar.cancelled)
    assert.deepEqual(app.store.shopOrderList(), [], 'never sent: nothing kept')
  })

  test('only the form’s conversations are answered: other messages, other pages, unknown or another page’s buttons', async () => {
    await ready({ order: ORDER })
    assert.deepEqual(await say({ text: 'سڵاو، ئەم بەرهەمە هەیە؟' }), [])
    assert.deepEqual(await say({ payload: `WB_ORD:oo_${'f'.repeat(24)}`, text: 'x' }), [])
    assert.deepEqual(await say({ payload: 'WB_ORD:bad', text: 'x' }), [])
    const message = await asked()
    assert.deepEqual(await say({ payload: message.button?.payload ?? '', text: 'x', page: '9999' }), [], 'another page')
    assert.equal(app.store.shopOrderList().length, 0)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const taps = (await app.store.listEvents({ kind: 'activity', limit: 50 })).filter((entry) => entry.action === 'shop.tap')
    assert.deepEqual(taps.map((entry) => entry.details.result), ['unknown'])
  })

  test('the form turned off before the tap: the buyer is told it is not available; a free plan: no form at all', async () => {
    const { me, template } = await ready({ order: ORDER })
    const message = await asked()
    await me.put(`/v1/my/templates/${template.id}`, { name: 'Shop', replies: ['Thank you!'], tag: false, dm: true, dmText: 'Welcome', images: [], imageButton: '', order: { ...ORDER, on: false } })
    const out = await say({ payload: message.button?.payload ?? '', text: 'x' })
    assert.deepEqual(out.map((entry) => entry.text), [FORM_WORDS.ckb.unavailable])
    assert.equal(app.store.shopOrderList().length, 0)
  })

  test('a conversation left for a day is not taken up again; Messenger refusing a question keeps the step', async () => {
    await ready({ order: ORDER })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    graph.fail('sendMessage', new GraphError(400, 551, null, 'This person isn’t available right now.'))
    assert.equal((await say({ text: '07501234567' })).length, 1, 'tried, and refused')
    assert.equal(app.store.shopOrderList()[0]?.step, 'phone', 'the answer is asked again next time')
    const out = await say({ text: '07501234567' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.city)
    app.clock.advance(25 * 60 * 60 * 1000)
    assert.deepEqual(await say({ text: 'Erbil' }), [])
    assert.equal(app.store.shopOrderList()[0]?.status, 'incomplete')
  })

  test('the owner: statuses (the buyer told while Messenger allows), the unsent ones apart, delete, Excel; no one else', async () => {
    const { me, pageId } = await ready({ order: { ...ORDER, fields: ['quantity'] } })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    for (const text of ['07501234567', 'Erbil', 'Azadi street 12', '3']) await say({ text })
    await say({ payload: 'WB_ANS:yes', text: 'yes' })
    // A second buyer leaves after the phone.
    await notify(comment('c_o2', 'order please', 'psid_88'))
    await app.app.replier.idle()
    const second = privateMessage()
    await say({ payload: second.button?.payload ?? '', text: 'x', from: 'psid_88' })
    await say({ text: '07801234567', from: 'psid_88' })

    const placed = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body
    assert.equal(placed.orders.length, 1)
    assert.deepEqual(placed.counts, { received: 1, incomplete: 1 })
    const unsent = (await me.get(`/v1/my/shop-orders?pageId=${pageId}&status=incomplete`)).body.orders
    assert.deepEqual([unsent.length, unsent[0].phone, unsent[0].step], [1, '07801234567', 'city'])

    const id = placed.orders[0].id
    const before = graph.named('sendMessage').length
    const approved = await me.patch(`/v1/my/shop-orders/${id}`, { status: 'approved' })
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    assert.deepEqual([approved.body.order.status, approved.body.told], ['approved', 'sent'])
    const code = placed.orders[0].code
    assert.equal(sent(before)[0]?.text, `${FORM_WORDS.ckb.told.approved}\n🧾 کۆدی داواکاری: ${code}\n🛍️ بەرهەم: Winter coat`)
    assert.equal((await me.patch(`/v1/my/shop-orders/${id}`, { status: 'shipped', notify: false })).body.told, 'off')
    assert.equal((await me.patch(`/v1/my/shop-orders/${id}`, { status: 'received' })).body.told, 'off', 'nothing to tell')
    // A day later Messenger no longer lets the page write: the news waits for the buyer.
    app.clock.advance(25 * 60 * 60 * 1000)
    const quiet = graph.named('sendMessage').length
    const late = await me.patch(`/v1/my/shop-orders/${id}`, { status: 'delivered' })
    assert.deepEqual([late.body.order.status, late.body.told, late.body.order.canTell, late.body.order.waiting], ['delivered', 'queued', false, 1])
    assert.equal(graph.named('sendMessage').length, quiet, 'nothing sent outside the 24 hours')
    // The buyer writes (about anything): the waiting news goes first, with the code; the window is open again.
    const back = await say({ text: 'سڵاو، کەی دەگات؟' })
    assert.deepEqual(back.map((entry) => entry.text), [`${FORM_WORDS.ckb.told.delivered}\n🧾 کۆدی داواکاری: ${code}\n🛍️ بەرهەم: Winter coat`])
    const after = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders[0]
    assert.deepEqual([after.waiting, after.canTell], [0, true])
    assert.deepEqual(await say({ text: 'سوپاس' }), [], 'sent once')
    assert.equal((await me.patch(`/v1/my/shop-orders/${id}`, { status: 'incomplete' })).status, 400)
    assert.equal((await me.patch(`/v1/my/shop-orders/${id}`, { status: 'approved', extra: 1 })).status, 400)

    // Excel: the orders sent (the unsent one apart), for the delivery company.
    const sheet = await me.bytes(`/v1/my/shop-orders/export?pageId=${pageId}&lang=ckb`)
    assert.equal(sheet.status, 200)
    assert.equal(sheet.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    assert.match(sheet.disposition ?? '', /attachment; filename="welambot-orders-\d{4}-\d{2}-\d{2}\.xlsx"/)
    const rows = unzip(sheet.body).get('xl/worksheets/sheet1.xml') ?? ''
    assert.ok(rows.includes('07501234567') && rows.includes('Azadi street 12') && rows.includes('گەیەندرا'))
    assert.ok(!rows.includes('07801234567'), 'not the unsent one')

    // Someone else: as if there were none.
    await addUser(app.store, { email: 'other@example.com', password: 'Other-pass-2026!', name: 'Other' })
    const other = as(await signIn(app.base, 'other@example.com', 'Other-pass-2026!'))
    assert.equal((await other.patch(`/v1/my/shop-orders/${id}`, { status: 'approved' })).status, 404)
    assert.equal((await other.del(`/v1/my/shop-orders/${id}`)).status, 404)
    assert.equal((await other.get(`/v1/my/shop-orders?pageId=${pageId}`)).status, 404)
    assert.deepEqual((await other.get('/v1/my/shop-orders')).body.orders, [])
    assert.equal((await other.bytes(`/v1/my/shop-orders/export?pageId=${pageId}`)).status, 404)
    assert.equal((await call(app.base, 'GET', '/v1/my/shop-orders')).status, 401)

    // The console sees them (read only); a customer does not.
    await addUser(app.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })
    const admin = as(await signIn(app.base, ADMIN.email, ADMIN.password))
    const console = await admin.get(`/v1/admin/shop-orders?pageId=${pageId}`)
    assert.equal(console.status, 200)
    assert.equal(console.body.orders.length, 2)
    assert.equal(console.body.pages[pageId].name, 'Shilan Shop')
    assert.equal((await me.get('/v1/admin/shop-orders')).status, 403)

    assert.equal((await me.del(`/v1/my/shop-orders/${id}`)).status, 200)
    assert.equal((await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders.length, 0)
  })

  test('the receipt’s picture: sent with the approval, or waiting with it; Meta fetches it; checked; gone with the order', async () => {
    const { me, pageId } = await ready({ order: { ...ORDER, fields: [] } })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    for (const text of ['07501234567', 'Erbil', 'Azadi street 12']) await say({ text })
    await say({ payload: 'WB_ANS:yes', text: 'yes' })
    const [order] = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders
    assert.equal((await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'approved' })).body.told, 'sent')
    // Within Messenger's 24 hours: the picture goes at once, by its address on the API.
    const sentReceipt = await me.receipt(order.id, png(1080, 1600))
    assert.equal(sentReceipt.status, 200, JSON.stringify(sentReceipt.body))
    assert.equal(sentReceipt.body.told, 'sent')
    const [picture] = graph.named('sendImages')
    assert.deepEqual([picture?.args[0], picture?.args[1], picture?.args[3]], ['facebook', PAGE_FB, 'psid_77'])
    const url = (picture?.args[4] as string[])[0] ?? ''
    assert.match(url, /\/v1\/receipts\/[A-Za-z0-9_-]{22}\.png$/)
    const fetched = await fetch(app.base + new URL(url).pathname)
    assert.deepEqual([fetched.status, fetched.headers.get('content-type'), fetched.headers.get('cache-control')], [200, 'image/png', 'private, no-store'])
    assert.equal(Buffer.from(await fetched.arrayBuffer()).length, png(1080, 1600).length)
    // Kept an hour after Messenger has it, then gone.
    app.clock.advance(61 * 60 * 1000)
    assert.equal((await fetch(app.base + new URL(url).pathname)).status, 404)
    assert.equal((await fetch(`${app.base}/v1/receipts/..%2Fsecret.png`)).status, 404)

    // Outside the 24 hours: it waits with the approval's message, and both go when the buyer writes.
    await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'received' })
    app.clock.advance(25 * 60 * 60 * 1000)
    assert.equal((await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'approved' })).body.told, 'queued')
    const waiting = await me.receipt(order.id, png(1080, 1600))
    assert.deepEqual([waiting.body.told, waiting.body.order?.waiting], ['queued', 1], 'with the approval, not a second message')
    const images = graph.named('sendImages').length
    const back = await say({ text: 'سڵاو' })
    assert.deepEqual(back.map((entry) => entry.text), [`${FORM_WORDS.ckb.told.approved}\n🧾 کۆدی داواکاری: ${order.code}\n🛍️ بەرهەم: Winter coat`])
    assert.equal(graph.named('sendImages').length, images + 1, 'then the picture')

    // Checked: a PNG of a receipt's size, of the owner's own sent order.
    assert.equal((await me.receipt(order.id, jpeg(1080, 1600), 'image/jpeg')).status, 415)
    assert.equal((await me.receipt(order.id, png(200, 200))).status, 400)
    assert.equal((await me.receipt(order.id, Buffer.from('not a picture'))).status, 400)
    assert.equal((await me.receipt('so_missing', png(1080, 1600))).status, 404)
    await addUser(app.store, { email: 'other@example.com', password: 'Other-pass-2026!', name: 'Other' })
    const other = as(await signIn(app.base, 'other@example.com', 'Other-pass-2026!'))
    assert.equal((await other.receipt(order.id, png(1080, 1600))).status, 404)

    // Deleted: its notice and its pictures go with it.
    assert.ok(app.store.receiptList().length >= 1)
    assert.equal((await me.del(`/v1/my/shop-orders/${order.id}`)).status, 200)
    assert.deepEqual(app.store.receiptList(), [])
    assert.equal((await me.get('/v1/my/pulse')).body.notices.filter((entry: { kind: string }) => entry.kind === 'shop_order').length, 0)
  })

  test('the receipt as a PDF: a file attachment named with the order’s code, kept an hour after Messenger has it; waiting outside the 24 hours; checked', async () => {
    const { me, pageId } = await ready({ order: { ...ORDER, fields: [] } })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    for (const text of ['07501234567', 'Erbil', 'Azadi street 12']) await say({ text })
    await say({ payload: 'WB_ANS:yes', text: 'yes' })
    const [order] = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders
    assert.equal((await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'approved' })).body.told, 'sent')
    const document = pdf()
    const sentReceipt = await me.receipt(order.id, document, 'application/pdf')
    assert.equal(sentReceipt.status, 200, JSON.stringify(sentReceipt.body))
    assert.equal(sentReceipt.body.told, 'sent')
    // Within Messenger's 24 hours: a file (not a picture), by an address that ends in a name the buyer sees.
    assert.equal(graph.named('sendImages').length, 0)
    const [file] = graph.named('sendAttachment')
    assert.deepEqual([file?.args[0], file?.args[1], file?.args[3]], ['facebook', PAGE_FB, 'psid_77'])
    const attachment = file?.args[4] as { type: string; url: string }
    assert.equal(attachment.type, 'file')
    assert.match(attachment.url, new RegExp(`^https://api\\.welambot\\.com/v1/receipts/[A-Za-z0-9_-]{22}/welambot-${order.code}\\.pdf$`))
    // Meta fetches it: a PDF, shown inline under the same name, never kept by a cache or an index.
    const fetched = await fetch(app.base + new URL(attachment.url).pathname)
    assert.deepEqual([fetched.status, fetched.headers.get('content-type'), fetched.headers.get('content-disposition'), fetched.headers.get('cache-control')], [200, 'application/pdf', `inline; filename="welambot-${order.code}.pdf"`, 'private, no-store'])
    assert.equal(fetched.headers.get('x-robots-tag'), 'noindex')
    assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), document)
    const id = new URL(attachment.url).pathname.split('/')[3] ?? ''
    for (const odd of [`/v1/receipts/${id}`, `/v1/receipts/${id}/receipt.pdf`, `/v1/receipts/${id}/..%2Fsecret.pdf`, `/v1/receipts/${'A'.repeat(22)}/welambot-${order.code}.pdf`]) assert.equal((await fetch(app.base + odd)).status, 404, odd)
    // Kept an hour after Messenger has it, then gone.
    app.clock.advance(61 * 60 * 1000)
    assert.equal((await fetch(app.base + new URL(attachment.url).pathname)).status, 404)

    // Outside the 24 hours: it waits with the approval's message, and both go when the buyer writes (a file again).
    await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'received' })
    app.clock.advance(25 * 60 * 60 * 1000)
    assert.equal((await me.patch(`/v1/my/shop-orders/${order.id}`, { status: 'approved' })).body.told, 'queued')
    const waiting = await me.receipt(order.id, pdf(), 'application/pdf')
    assert.deepEqual([waiting.body.told, waiting.body.order?.waiting], ['queued', 1], 'with the approval, not a second message')
    const before = graph.named('sendAttachment').length
    const back = await say({ text: 'سڵاو' })
    assert.deepEqual(back.map((entry) => entry.text), [`${FORM_WORDS.ckb.told.approved}\n🧾 کۆدی داواکاری: ${order.code}\n🛍️ بەرهەم: Winter coat`])
    assert.equal(graph.named('sendAttachment').length, before + 1, 'then the file')
    assert.equal(graph.named('sendImages').length, 0)

    // Checked: a PDF of the owner's own placed order, at most 3 MB.
    assert.equal((await me.receipt(order.id, pdf(), 'image/jpeg')).status, 415)
    assert.equal((await me.receipt(order.id, pdf(), 'application/zip')).status, 415)
    assert.equal((await me.receipt(order.id, Buffer.from('not a pdf at all'.repeat(20)), 'application/pdf')).status, 400)
    assert.equal((await me.receipt(order.id, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 0x20)]), 'application/pdf')).status, 400, 'no end marker: cut short')
    assert.equal((await me.receipt(order.id, pdf(3 * 1024 * 1024), 'application/pdf')).status, 413, 'over 3 MB')
    assert.equal((await me.receipt('so_missing', pdf(), 'application/pdf')).status, 404)
    await addUser(app.store, { email: 'other@example.com', password: 'Other-pass-2026!', name: 'Other' })
    const other = as(await signIn(app.base, 'other@example.com', 'Other-pass-2026!'))
    assert.equal((await other.receipt(order.id, pdf(), 'application/pdf')).status, 404, 'someone else’s order')
    // The file goes with the order.
    assert.equal((await me.del(`/v1/my/shop-orders/${order.id}`)).status, 200)
    assert.deepEqual(app.store.receiptList(), [])
  })

  test('a cake shop’s questions: flavour and weight from the owner’s choices, when it is wanted, words to write; in the summary', async () => {
    const cakes = { ...ORDER, category: 'sweets', product: 'Birthday cake', fields: ['flavor', 'weight', 'date', 'message'], flavors: ['Chocolate', 'Vanilla'], weights: ['1 kg', '2 kg'], dates: ['ئەمڕۆ', 'سبەینێ'] }
    const { me, pageId } = await ready({ order: cakes })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    for (const text of ['07501234567', 'Erbil']) await say({ text })
    let out = await say({ text: 'Azadi street 12' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.flavor)
    assert.deepEqual(out[0]?.buttons?.map((b) => b.title), ['Chocolate', 'Vanilla', FORM_WORDS.ckb.buttons.cancel])
    out = await say({ text: 'Chocolate', payload: 'WB_ANS:v:Chocolate' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.weight)
    out = await say({ text: '3 kg' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.date)
    assert.deepEqual(out[0]?.buttons?.map((b) => b.title), ['ئەمڕۆ', 'سبەینێ', FORM_WORDS.ckb.buttons.cancel])
    out = await say({ text: 'x'.repeat(81) })
    assert.ok(out[0]?.text.startsWith(FORM_WORDS.ckb.choiceWrong), 'too long for a day and a time')
    out = await say({ text: 'هەینی، کاتژمێر 5ی ئێوارە' })
    assert.equal(out[0]?.text, FORM_WORDS.ckb.questions.message)
    assert.deepEqual(out[0]?.buttons?.map((b) => b.payload), ['WB_ANS:skip', 'WB_ANS:cancel'])
    out = await say({ text: 'لەدایکبوونت پیرۆز بێت شیلان' })
    assert.ok(out[0]?.text.startsWith(FORM_WORDS.ckb.summary))
    for (const part of ['😋 تام: Chocolate', '⚖️ کێش: 3 kg', '📅 کات: هەینی، کاتژمێر 5ی ئێوارە', '✍️ نووسین: لەدایکبوونت پیرۆز بێت شیلان']) assert.ok(out[0]?.text.includes(part), part)
    await say({ payload: 'WB_ANS:yes', text: 'yes' })
    const [order] = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders
    assert.deepEqual([order.category, order.flavor, order.weight, order.date, order.message, order.quantity], ['sweets', 'Chocolate', '3 kg', 'هەینی، کاتژمێر 5ی ئێوارە', 'لەدایکبوونت پیرۆز بێت شیلان', null])
  })

  test('car accessories ask the car’s model and year', () => {
    const order = { lang: 'ckb' as const, category: 'car' as const, product: 'Seat covers', price: '', phone: null, city: null, address: null, steps: [], model: null, size: null, age: null, color: null, flavor: null, weight: null, quantity: null, date: null, message: null, notes: null }
    assert.equal(questionOf(order, 'model', null).text, FORM_WORDS.ckb.carModel)
    assert.equal(questionOf({ ...order, category: 'phones' }, 'model', null).text, FORM_WORDS.ckb.questions.model)
    assert.equal(questionOf({ ...order, lang: 'ar' }, 'model', null).text, FORM_WORDS.ar.carModel)
  })

  test('Facebook’s deletion request takes the owner’s orders with it', async () => {
    await ready({ order: ORDER })
    const message = await asked()
    await say({ payload: message.button?.payload ?? '', text: 'x' })
    assert.equal(app.store.shopOrderList().length, 1)
    const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: 'fbu_1', issued_at: 1764320000 })).toString('base64url')
    const signature = createHmac('sha256', SECRET).update(payload).digest('base64url')
    const deleted = await call(app.base, 'POST', '/v1/facebook/data-deletion', { rawBody: `signed_request=${signature}.${payload}`, contentType: 'application/x-www-form-urlencoded', origin: null })
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
    assert.equal(app.store.shopOrderList().length, 0)
  })

  test('real time: the owner’s open app hears of a placed order at once, and of a status changed on another device', async () => {
    const { session, me, pageId } = await ready({ order: { ...ORDER, fields: ['quantity'] } })
    const stream = await fetch(`${app.base}/v1/my/live`, { headers: { cookie: session, origin: SITE } })
    assert.equal(stream.status, 200)
    const placing = (async () => {
      const message = await asked()
      await say({ payload: message.button?.payload ?? '', text: 'x' })
      for (const text of ['07501234567', 'Erbil', 'Azadi street 12', '2']) await say({ text })
      await say({ payload: 'WB_ANS:yes', text: 'yes' })
      const id = (await me.get(`/v1/my/shop-orders?pageId=${pageId}`)).body.orders[0].id
      assert.equal((await me.patch(`/v1/my/shop-orders/${id}`, { status: 'approved', notify: false })).status, 200)
    })()
    const events = await readEvents(stream, (list) => list.some((e) => e.event === 'orders'), 8000)
    await placing
    const kinds = events.map((e) => e.event)
    assert.equal(kinds[0], 'hello')
    assert.ok(kinds.indexOf('notices') > 0 && kinds.indexOf('orders') > kinds.indexOf('notices'), kinds.join())
    assert.equal(events.find((e) => e.event === 'notices')?.data, JSON.stringify({ pageId }))
    assert.equal(events.find((e) => e.event === 'orders')?.data, JSON.stringify({ pageId }))
  })
})

/** A PNG's first bytes (the signature and its size): enough for the API to take it as one. */
function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(13)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), length, Buffer.from('IHDR'), header, Buffer.alloc(4), Buffer.alloc(2048, 7)])
}

/** A JPEG's first bytes: enough for the API to take it as one. */
function jpeg(width = 640, height = 480): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  const frame = Buffer.alloc(19)
  frame.set([0xff, 0xc0], 0)
  frame.writeUInt16BE(17, 2)
  frame[4] = 8
  frame.writeUInt16BE(height, 5)
  frame.writeUInt16BE(width, 7)
  frame.set([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 9)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, frame, randomBytes(64), Buffer.from([0xff, 0xd9])])
}

/** A zip's files (as the workbook writes them), each checked against its CRC. */
function unzip(bytes: Buffer): Map<string, string> {
  const files = new Map<string, string>()
  let offset = 0
  while (offset + 4 <= bytes.length && bytes.readUInt32LE(offset) === 0x04034b50) {
    const method = bytes.readUInt16LE(offset + 8)
    const crc = bytes.readUInt32LE(offset + 14)
    const size = bytes.readUInt32LE(offset + 18)
    const nameLength = bytes.readUInt16LE(offset + 26)
    const extra = bytes.readUInt16LE(offset + 28)
    const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8')
    const start = offset + 30 + nameLength + extra
    const data = method === 8 ? inflateRawSync(bytes.subarray(start, start + size)) : bytes.subarray(start, start + size)
    assert.equal(crc32(data) >>> 0, crc, `${name}: its CRC`)
    files.set(name, data.toString('utf8'))
    offset = start + size
  }
  return files
}
