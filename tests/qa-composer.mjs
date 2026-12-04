// QA for the private message's composer: the ready layouts and parts, the products editor, the voice recorder, the
// buyer's preview (against the server's own rules), the voice encoder, the lazy chunks, and the design rules on every
// new part at every width, language and theme. Run through tests/qa.mjs (groups: composer, voice, composer-design).
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { composerText } from '../src/i18n/composer.ts'
import {
  CONTENT_ICONS,
  DIST,
  FONTS_PRESENT,
  ICON_COLORS,
  PALETTE,
  RABAR,
  SHOTS,
  LANGS,
  auditInPage,
  check,
  ctx,
  dialog,
  group,
  openPage,
  ready,
  settle,
  step,
  unexpected,
  vercel,
  waitClosed,
  waitOpen,
  warnIf,
} from './qa-lib.mjs'

const TYPE_SCALE = new Set(['11/14', '12/18', '14/22', '16/24', '18/28', '20/30', '24/34', '30/40', '40/52'])
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ASSET = (name) => path.join(HERE, 'assets', name)
const DEMO = 'welambot.demo.v5'
const C = composerText.ckb

const text = (page, selector) => page.locator(selector).first().innerText()
const count = (page, selector) => page.locator(selector).count()
const focused = (page) => page.evaluate(() => document.activeElement?.dataset?.qa ?? null)
const blocksOf = (page) => page.getAttribute('[data-qa=blocks]', 'data-blocks')
const toastAction = (page) => page.locator('[data-qa=toast-action]').last()
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const picture = (name) => ({ name, mimeType: 'image/png', buffer: png })
const letters = (value) => [...value].length

/** A mono 16-bit WAV of a tone: a file the browser can decode, of the length asked. */
function wavFile(seconds, rate = 8000) {
  const samples = Math.round(seconds * rate)
  const body = Buffer.alloc(44 + samples * 2)
  body.write('RIFF', 0)
  body.writeUInt32LE(36 + samples * 2, 4)
  body.write('WAVEfmt ', 8)
  body.writeUInt32LE(16, 16)
  body.writeUInt16LE(1, 20)
  body.writeUInt16LE(1, 22)
  body.writeUInt32LE(rate, 24)
  body.writeUInt32LE(rate * 2, 28)
  body.writeUInt16LE(2, 32)
  body.writeUInt16LE(16, 34)
  body.write('data', 36)
  body.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) body.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 8000), 44 + i * 2)
  return body
}

/** Every page of the account on the free plan: the app as such an account sees it (then the page reloads). */
async function freePlan(page) {
  await page.waitForTimeout(300)
  await page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key))
    data.pages = data.pages.map((p) => (p.plan ? { ...p, plan: { ...p.plan, packageId: 'free' } } : p))
    localStorage.setItem(key, JSON.stringify(data))
  }, DEMO)
  await page.reload()
}

/** Keeps every blob the page turns into an address (a recording, a converted file), so a test can read the WAV that was made. */
const keepBlobs = () => {
  const make = URL.createObjectURL.bind(URL)
  window.__blobs = []
  URL.createObjectURL = (blob) => {
    window.__blobs.push(blob)
    return make(blob)
  }
}

/** The last WAV the page made, read the way the server reads it (header, mono, 16 bits, rate, length). */
async function lastWav(page) {
  const made = await page.evaluate(async () => {
    const blob = window.__blobs?.at(-1)
    if (!blob) return null
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { type: blob.type, base64: btoa(binary) }
  })
  if (!made) return null
  const { wavInfo } = await import('../server/src/meta.ts')
  const bytes = Buffer.from(made.base64, 'base64')
  return { type: made.type, size: bytes.length, info: wavInfo(bytes) }
}

/** A new template with the private message turned on: the composer, on a paid account or (`free`) on one with no paid plan. */
async function openComposer({ width = 390, lang = 'ckb', theme = 'light', free = false } = {}) {
  const made = await openPage({ width, lang, theme, colorScheme: theme, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
  const { page, context } = made
  if (free) await freePlan(page)
  await context.addInitScript(keepBlobs)
  await page.goto(`${ctx.BASE}/templates/new`)
  await page.locator('[data-qa=template-form]').waitFor()
  await ready(page)
  await context.grantPermissions(['microphone'], { origin: ctx.BASE })
  await page.click('[data-qa=dm-switch]')
  await page.locator('[data-qa=composer]').waitFor()
  return made
}

/** The name and one reply a template needs, so a save is refused only for what the test is about. */
async function nameIt(page, name = 'QA') {
  await page.fill('[data-qa=template-name]', name)
  await page.locator('[data-qa=reply-text]').first().fill('Reply')
}

/** Waits until nothing in the form is still on its way to the server. */
const quiet = (page) => page.waitForFunction(() => document.querySelectorAll('[data-qa=picture-uploading], [data-qa=voice-slot][data-state=uploading]').length === 0, null, { timeout: 15000 })

/** A product, added and filled: name, price, short line and pictures (in the open product). */
async function addProduct(page, { name, price = '', line = '', pictures = 1, outOfStock = false }) {
  await page.click('[data-qa=product-add]')
  const open = page.locator('[data-qa=product][data-state=open]')
  await open.locator('[data-qa=product-name]').fill(name)
  if (price) await open.locator('[data-qa=product-price]').fill(price)
  if (line) await open.locator('[data-qa=product-line]').fill(line)
  if (pictures) await open.locator('[data-qa=picture-input]').setInputFiles(Array.from({ length: pictures }, (_, i) => picture(`p${i}.png`)))
  await quiet(page)
  if (outOfStock) await open.locator('[data-qa=product-stock]').click()
}

// ================================================================ the headers, the chunks, the files
export async function composerStatic() {
  group('Composer: the microphone, the sound, and what is downloaded when')
  const headers = vercel.headers[0].headers
  const header = (key) => headers.find((h) => h.key === key)?.value ?? ''
  const permissions = header('Permissions-Policy')
  const csp = header('Content-Security-Policy')
  check('Permissions-Policy lets this site (and only it) use the microphone', /(^|,\s*)microphone=\(self\)(,|$)/.test(permissions), permissions)
  check('…and keeps the camera, location, payment and the rest shut', ['camera', 'geolocation', 'payment', 'usb'].every((name) => new RegExp(`${name}=\\(\\)`).test(permissions)), permissions)
  const media = (/media-src ([^;]+)(;|$)/.exec(csp)?.[1] ?? '').trim().split(/\s+/).sort()
  check('Content-Security-Policy: sound plays from the site, from a recording in the page (blob:) and from the API, nothing else', JSON.stringify(media) === JSON.stringify(["'self'", 'blob:', 'https://api.welambot.com'].sort()), media.join(' '))
  check('…the recorder’s worklet is the site’s own file (script-src stays on the site: no unsafe-inline, no unsafe-eval)', /script-src[^;]*'self'/.test(csp) && !/unsafe-(inline|eval)/.test(csp))

  const html = readFileSync(path.join(DIST, 'index.html'), 'utf8')
  const startup = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]))
  const files = readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'))
  const read = (file) => readFileSync(path.join(DIST, 'assets', file), 'utf8')
  const first = [...startup].map((asset) => readFileSync(path.join(DIST, asset), 'utf8')).join('\n')
  const later = files.filter((file) => !startup.has(`/assets/${file}`))
  check('The recorder (microphone, Web Audio worklet) is not in the first download', !/welambot-recorder|recorder-worklet\.js|getUserMedia/.test(first))
  const recorder = later.find((file) => /welambot-recorder/.test(read(file)) && /recorder-worklet\.js/.test(read(file)))
  check('The recorder is a download of its own, loaded when a voice part opens', Boolean(recorder), recorder ?? 'none')
  // A sentence of the composer's English words (the bundler may write the Kurdish and Arabic ones as escapes).
  const marker = 'This switch removes: '
  check('The composer’s words (three languages) are not in the first download', !first.includes(marker))
  const editor = later.find((file) => read(file).includes(marker))
  check('The template editor, with the composer, is a download of its own', Boolean(editor), editor ?? 'none')
  check('…and the recorder is not inside it: it comes only with a voice part', Boolean(editor) && Boolean(recorder) && recorder !== editor && !read(editor).includes('welambot-recorder'))

  const workletFile = path.join(DIST, 'recorder-worklet.js')
  const worklet = existsSync(workletFile) ? readFileSync(workletFile, 'utf8') : ''
  check('The worklet is a plain script of the site’s own (it registers the recorder and imports nothing)', /registerProcessor\(\s*['"]welambot-recorder['"]/.test(worklet) && !/^\s*(import|export)\s/m.test(worklet))
}

// ================================================================ the preview is what the server sends
/**
 * The buyer's preview (screens/compose.ts `previewOf`) against the server's own functions (server/src/sequence.ts):
 * every order of every set of parts, on both platforms, with and without an order form, headline and button words.
 * Both are plain functions, so this needs no browser.
 */
export async function previewMatchesServer() {
  group('Composer: the preview shows what the server sends')
  await step('The preview and the server agree on every first message and every message after the first tap', async () => {
    const { previewOf, BUYER } = await import('../src/screens/compose.ts')
    const { buildFirst, restSteps, closingLine } = await import('../server/src/sequence.ts')
    const { APP_TEXTS } = await import('../server/src/answers.ts')

    const words = ['imagesButton', 'orderButton', 'cardTitle', 'voiceLine', 'listen', 'readMore', 'seeAll', 'morePictures', 'soldOut']
    const differ = words.filter((key) => BUYER[key] !== APP_TEXTS.ckb[key])
    for (const [key, args] of [['kinds', [3]], ['fromPrice', ['25,000']], ['closing', ['P', '5']]]) if (BUYER[key](...args) !== APP_TEXTS.ckb[key](...args)) differ.push(key)
    check('The words the buyer reads where the owner wrote none are the same in the app and on the server (Kurdish)', differ.length === 0, differ.join(', ') || `${words.length + 3} texts`)

    const KINDS = ['text', 'voice', 'images', 'products']
    const subsets = (list) => (list.length === 0 ? [[]] : subsets(list.slice(1)).flatMap((rest) => [rest, [list[0], ...rest]]))
    const orders = (list) => (list.length <= 1 ? [list] : list.flatMap((item, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest])))
    const blockLists = subsets(KINDS).filter((s) => s.length).flatMap(orders)
    const productSets = {
      none: [],
      one1: [{ n: 'A', price: '25,000 IQD', line: 'new', pics: 1, inStock: true }],
      one3: [{ n: 'A', price: '25,000 IQD', line: 'new', pics: 3, inStock: true }],
      three: [{ n: 'A', price: '30,000', line: '', pics: 2, inStock: true }, { n: 'B', price: '٢٥٬٠٠٠', line: 'x', pics: 1, inStock: false }, { n: 'C', price: '', line: 'y', pics: 4, inStock: true }],
      allOut: [{ n: 'A', price: '5', line: '', pics: 1, inStock: false }, { n: 'B', price: '6', line: '', pics: 2, inStock: false }],
      oneOut: [{ n: 'A', price: '5', line: '', pics: 1, inStock: false }],
    }
    const orderSets = { none: null, own: { on: true, product: 'P', price: '5' }, ownNoPrice: { on: true, product: 'P', price: '' }, noProduct: { on: true, product: '', price: '' }, off: { on: false, product: 'P', price: '' } }
    const show = (x) => JSON.stringify(x)
    const offerId = 'io_aaaaaaaaaaaaaaaaaaaaaaaa'
    let compared = 0
    const differences = []
    for (const blocks of blockLists) {
      for (const platform of ['facebook', 'instagram']) {
        for (const [pname, plist] of Object.entries(productSets)) {
          if (blocks.includes('products') === (pname === 'none')) continue
          for (const imageCount of [1, 3]) {
            for (const headline of ['', 'Head']) {
              for (const moreButton of ['', 'Go on']) {
                for (const [oname, order] of Object.entries(orderSets)) {
                  const body = 'Hello\nsecond line'
                  const mine = previewOf({
                    platform,
                    blocks,
                    text: blocks.includes('text') ? body : '',
                    headline,
                    moreButton,
                    voice: blocks.includes('voice') ? 23 : null,
                    images: blocks.includes('images') ? Array.from({ length: imageCount }, (_, i) => `m:i${i}`) : [],
                    products: plist.map((p, i) => ({ name: p.n, price: p.price, line: p.line, images: Array.from({ length: p.pics }, (_, k) => `m:p${i}-${k}`), inStock: p.inStock })),
                    order,
                  })
                  const products = plist.map((p, i) => ({ id: `pr_0000000${i}`, name: p.n, nameAr: '', price: p.price, line: p.line, lineAr: '', images: Array.from({ length: p.pics }, (_, k) => `p${i}-${k}`), sizes: null, colors: null, inStock: p.inStock }))
                  const facebook = platform === 'facebook'
                  const orderable = Boolean(order?.on && (order.product || products.length))
                  const formOn = facebook && Boolean(order?.on)
                  const planned = {
                    blocks,
                    text: blocks.includes('text') ? body : '',
                    voice: blocks.includes('voice') ? 'v.wav' : null,
                    images: blocks.includes('images') ? Array.from({ length: imageCount }, (_, i) => `i${i}`) : [],
                    products,
                    headline,
                    moreButton,
                    order: false,
                    form: formOn && orderable,
                    orderLine: !blocks.includes('products') && formOn && order?.product ? { product: order.product, price: order.price } : null,
                    lang: 'ckb',
                  }
                  const first = buildFirst(planned, { platform, cards: facebook, voiceNote: facebook, offerId, orderId: null, mediaUrl: (id) => `m:${id}` })
                  const steps = restSteps(first.rest, { platform, lang: 'ckb', offerId, products, order: facebook && orderable, mediaUrl: (id) => `m:${id}` })
                  if (first.rest.order && order?.on && order.product && facebook && orderable) steps.push(closingLine('ckb', order.product, order.price))

                  const m = first.message
                  const serverFirst = m.cards
                    ? { kind: 'card', title: m.cards[0].title, subtitle: m.cards[0].subtitle, image: m.cards[0].imageUrl, buttons: m.cards[0].buttons.map((b) => b.title) }
                    : m.attachment
                      ? { kind: 'voice', ...((m.quickReplies ?? []).length ? { replies: m.quickReplies.map((q) => q.title) } : {}) }
                      : { kind: 'text', text: m.text, replies: (m.quickReplies ?? []).map((q) => q.title) }
                  const item = mine.first.item
                  const mineFirst =
                    item.kind === 'card'
                      ? { kind: 'card', title: item.title, subtitle: item.subtitle, image: item.image, buttons: item.buttons }
                      : item.kind === 'voice'
                        ? { kind: 'voice', ...(mine.first.replies.length ? { replies: mine.first.replies } : {}) }
                        : { kind: 'text', text: item.text, replies: mine.first.replies }
                  const serverAfter = first.rest.blocks.length
                    ? steps.map((s) =>
                        s.kind === 'text'
                          ? { kind: 'text', text: s.text, replies: s.order ? [BUYER.orderButton] : [] }
                          : s.kind === 'voice'
                            ? { kind: 'voice' }
                            : s.kind === 'images'
                              ? { kind: 'album', n: s.urls.length }
                              : { kind: 'card', title: s.card.title, subtitle: s.card.subtitle, image: s.card.imageUrl, buttons: s.card.buttons.map((b) => b.title) },
                      )
                    : []
                  const mineAfter = mine.after.map((b) =>
                    b.item.kind === 'text'
                      ? { kind: 'text', text: b.item.text, replies: b.replies }
                      : b.item.kind === 'voice'
                        ? { kind: 'voice' }
                        : b.item.kind === 'album'
                          ? { kind: 'album', n: b.item.images.length }
                          : { kind: 'card', title: b.item.title, subtitle: b.item.subtitle, image: b.item.image, buttons: b.item.buttons },
                  )
                  compared++
                  if (show(serverFirst) !== show(mineFirst) || show(serverAfter) !== show(mineAfter)) {
                    if (differences.length < 3) differences.push(show({ blocks, platform, pname, imageCount, headline, moreButton, oname, serverFirst, mineFirst }))
                  }
                }
              }
            }
          }
        }
      }
    }
    check(`The buyer’s preview equals what the server sends in all ${compared} combinations (the first message, and what the first tap brings)`, compared > 10000 && differences.length === 0, differences.join(' | ').slice(0, 400) || `${compared}`)
  })
}

// ================================================================ the WAV the voice becomes
export async function wavEncoder() {
  group('Voice: the WAV file the browser makes, as the server reads it')
  await step('Header, mono, 16 bits, 22.05 kHz, the length, the two-minute cut, and what the server turns away', async () => {
    const { encodeWav, resample, resampleAsync, mixToMono, wavOf, WAV_RATE, WAV_SAMPLES_MAX } = await import('../src/lib/wav.ts')
    const { wavInfo, VOICE_BYTES_MAX } = await import('../server/src/meta.ts')
    const tone = (hz, rate, seconds, amp = 0.5) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate))
    const rms = (list, from = 0, to = list.length) => {
      let sum = 0
      for (let i = from; i < to; i++) sum += list[i] * list[i]
      return Math.sqrt(sum / (to - from))
    }
    const level = 0.5 / Math.SQRT2

    const wav = encodeWav(tone(440, 22050, 2))
    const info = wavInfo(Buffer.from(wav))
    check('A recording’s file is a WAV the server accepts: mono, 16-bit, 22,050 Hz, two seconds long', info?.rate === 22050 && info.seconds === 2 && wav.length === 44 + 2 * 22050 * 2, JSON.stringify(info))
    check('About 2.6 MB a minute (the budget the brief sets)', Math.abs((encodeWav(tone(440, 22050, 60)).length / 1024 / 1024) - 2.52) < 0.1, `${(encodeWav(tone(440, 22050, 60)).length / 1024 / 1024).toFixed(2)} MB`)

    const down = resample(tone(1000, 48000, 5), 48000, 22050)
    check('48 kHz becomes 22.05 kHz with the right length and the sound kept (1 kHz tone, same loudness)', Math.abs(down.length - Math.floor(5 * 22050)) <= 1 && Math.abs(rms(down, 2000, down.length - 2000) - level) / level < 0.02, `${down.length} ${rms(down, 2000, down.length - 2000).toFixed(4)}`)
    const high = resample(tone(15000, 48000, 2), 48000, 22050)
    check('A tone above the new ceiling (15 kHz) is filtered out, not folded back into the voice', rms(high, 2000, high.length - 2000) < 0.01, rms(high, 2000, high.length - 2000).toExponential(2))
    const voice = resample(tone(6000, 48000, 2), 48000, 22050)
    const edge = resample(tone(10000, 48000, 2), 48000, 22050)
    check('A tone well under the ceiling (6 kHz, where speech lives) passes as it was, and one near the edge (10 kHz) keeps most of its strength', Math.abs(rms(voice, 2000, voice.length - 2000) - level) / level < 0.02 && rms(edge, 2000, edge.length - 2000) / level > 0.8, `${rms(voice, 2000, voice.length - 2000).toFixed(4)} ${rms(edge, 2000, edge.length - 2000).toFixed(4)}`)
    const cd = resample(tone(2000, 44100, 3), 44100, 22050)
    const up = resample(tone(1000, 16000, 3), 16000, 22050)
    check('44.1 kHz comes down and 16 kHz goes up, each keeping its sound', Math.abs(rms(cd, 2000, cd.length - 2000) - level) / level < 0.02 && Math.abs(rms(up, 2000, up.length - 2000) - level) / level < 0.02, `${rms(cd, 2000, cd.length - 2000).toFixed(4)} ${rms(up, 2000, up.length - 2000).toFixed(4)}`)
    const same = tone(700, 48000, 1)
    const a = resample(same, 48000, 22050)
    const b = await resampleAsync(same, 48000, 22050)
    check('The unblocking (async) way gives the very same samples', a.length === b.length && a.every((v, i) => v === b[i]))
    check('Two channels are mixed to one (the average)', [...mixToMono([Float32Array.of(1, 0, -1), Float32Array.of(0, 1, -1)])].join() === '0.5,0.5,-1')

    const long = await wavOf([tone(300, 48000, 125)], 48000)
    const cut = wavInfo(Buffer.from(long))
    check('125 seconds are cut at two minutes, and the file stays under the server’s 6 MB', cut !== null && cut.seconds <= 120 && cut.seconds > 119.99 && long.length <= VOICE_BYTES_MAX && WAV_SAMPLES_MAX === 120 * WAV_RATE, `${cut?.seconds} s ${(long.length / 1024 / 1024).toFixed(2)} MB`)

    // What the server turns away (it reads the header, never what the sender says).
    const header = (patch = {}) => {
      const out = Buffer.from(wav)
      if (patch.channels) out.writeUInt16LE(patch.channels, 22)
      if (patch.rate) out.writeUInt32LE(patch.rate, 24)
      if (patch.bits) out.writeUInt16LE(patch.bits, 34)
      return out
    }
    const refused = {
      stereo: wavInfo(header({ channels: 2 })),
      eightBit: wavInfo(header({ bits: 8 })),
      highRate: wavInfo(header({ rate: 44100 })),
      cutOff: wavInfo(Buffer.from(wav).subarray(0, wav.length - 100)),
      notWav: wavInfo(Buffer.from('this is not a sound file at all, only some words that are long enough to pass')),
      empty: wavInfo(Buffer.alloc(0)),
    }
    check('The server turns away stereo, 8-bit, 44.1 kHz, a cut-off file and anything that is not a WAV', Object.values(refused).every((value) => value === null), JSON.stringify(refused))
  })
}

// ================================================================ the composer
export async function composerFlows() {
  group('Composer: ready layouts, parts, undo, order, limits and the buyer’s preview')

  await step('Ready layouts, parts, undo and order', async () => {
    const { context, page, log } = await openComposer()
    const presets = await page.$$eval('[data-qa=preset]', (els) => els.map((e) => `${e.dataset.preset}:${e.getAttribute('aria-pressed')}`))
    check('Six ready layouts in a row of equal tiles; “text” is the chosen one on a new message', presets.join() === 'text:true,textVoice:false,voice:false,voicePictures:false,textPictures:false,products:false', presets.join())
    const wanted = { textVoice: 'text,voice', voice: 'voice', voicePictures: 'voice,images', textPictures: 'text,images', products: 'products', text: 'text' }
    const got = {}
    for (const id of Object.keys(wanted)) {
      await page.click(`[data-qa=preset][data-preset=${id}]`)
      got[id] = `${await blocksOf(page)}:${await page.getAttribute(`[data-qa=preset][data-preset=${id}]`, 'aria-pressed')}`
    }
    check('Each layout sets its parts in its order, and is the chosen one: text · text+voice · voice · voice+pictures · text+pictures · products', Object.keys(wanted).every((id) => got[id] === `${wanted[id]}:true`), JSON.stringify(got))

    // A layout that would take away words that were written asks first, in a line in place.
    await page.fill('[data-qa=dm-text]', 'سڵاو، بەخێربێیت')
    await page.click('[data-qa=preset][data-preset=voicePictures]')
    // No dialog of its own (the sheet the form is in aside).
    const asked = await page.evaluate(() => ({ ask: document.querySelector('[data-qa=preset-ask]')?.innerText ?? '', dialogs: [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter((d) => !d.contains(document.querySelector('[data-qa=template-form]'))).length }))
    check('A layout that would drop written words asks first, in a line in place (no dialog), saying which part goes', asked.ask.includes(C.presetLoses(C.blocks.text)) && asked.dialogs === 0 && (await blocksOf(page)) === 'text', JSON.stringify(asked))
    await page.click('[data-qa=preset-cancel]')
    check('“Keep mine” leaves the parts as they are, and the question goes', (await blocksOf(page)) === 'text' && (await count(page, '[data-qa=preset-ask]')) === 0)
    await page.click('[data-qa=preset][data-preset=voicePictures]')
    await page.click('[data-qa=preset-confirm]')
    check('“Switch” applies it', (await blocksOf(page)) === 'voice,images' && (await count(page, '[data-qa=preset-ask]')) === 0)
    await page.click('[data-qa=preset][data-preset=text]')
    check('The words that were taken out come back with the text part (nothing was lost)', (await page.inputValue('[data-qa=dm-text]')) === 'سڵاو، بەخێربێیت')

    // Parts: add, take out with Undo, move.
    await page.click('[data-qa=block-add][data-block=images]')
    await page.click('[data-qa=block-add][data-block=voice]')
    check('Parts are added at the end and leave the list of what can be added (each kind once)', (await blocksOf(page)) === 'text,images,voice' && (await count(page, '[data-qa=block-add][data-block=images]')) === 0 && (await count(page, '[data-qa=block-add][data-block=voice]')) === 0 && (await count(page, '[data-qa=block-add][data-block=products]')) === 1)
    await page.click('[data-qa=block][data-block=images] [data-qa=block-remove]')
    const removed = await page.locator('[data-qa=toast]').last().innerText()
    check('Taking a part out says so, with a way to undo it', (await blocksOf(page)) === 'text,voice' && removed.includes(C.removed(C.blocks.images)) && (await toastAction(page).count()) === 1, removed)
    await toastAction(page).click()
    check('Undo puts it back in its own place', (await blocksOf(page)) === 'text,images,voice')
    await page.click('[data-qa=block][data-block=voice] [data-qa=block-up]')
    check('A part moves up', (await blocksOf(page)) === 'text,voice,images')
    check('…and focus stays on a move button of that part, so it can be moved again', ['block-up', 'block-down'].includes(await focused(page)))
    await page.click('[data-qa=block][data-block=text] [data-qa=block-down]')
    check('A part moves down', (await blocksOf(page)) === 'voice,text,images')
    const edges = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-qa=block]')]
      return { firstUp: cards[0].querySelector('[data-qa=block-up]').disabled, lastDown: cards.at(-1).querySelector('[data-qa=block-down]').disabled }
    })
    check('The first part cannot go up and the last cannot go down', edges.firstUp && edges.lastDown, JSON.stringify(edges))
    check('Each part says when it is sent: the first as the first message, the others after a tap or a reply', (await page.locator('[data-qa=block]').first().getAttribute('data-position')) === 'first' && (await count(page, '[data-qa=block][data-position=later]')) === 2)

    // Without any part: a note, the four kinds to add, and a save is refused with the reason, the focus on the note.
    for (const block of ['voice', 'text', 'images']) await page.click(`[data-qa=block][data-block=${block}] [data-qa=block-remove]`)
    check('With every part taken out a note says what to do, and all four kinds are offered', (await count(page, '[data-qa=blocks-empty]')) === 1 && (await count(page, '[data-qa=block-add]')) === 4)
    await nameIt(page)
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset?.qa === 'blocks-empty', null, { timeout: 3000 }).catch(() => undefined)
    const refused = await page.evaluate(() => ({ alert: document.querySelector('[data-qa=blocks-error]')?.textContent ?? '', focus: document.activeElement?.dataset?.qa, path: location.pathname }))
    check('A message with no part is not saved: the reason shows and the focus goes to the note', refused.alert === C.errors.noBlocks && refused.focus === 'blocks-empty' && refused.path === '/templates/new', JSON.stringify(refused))
    const bad = unexpected(log)
    check('Composer: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Limits: each fault is said where it is, the first takes the focus, and the lines follow what is fixed', async () => {
    const { context, page } = await openComposer()
    await nameIt(page, 'Limits')
    await page.click('[data-qa=preset][data-preset=textPictures]')
    // 600 Kurdish letters are 1,200 bytes: over the thousand Instagram takes.
    await page.fill('[data-qa=dm-text]', 'ئ'.repeat(600))
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset?.qa === 'dm-text', null, { timeout: 3000 }).catch(() => undefined)
    const first = await page.evaluate(() => ({
      focus: document.activeElement?.dataset?.qa,
      alerts: [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent),
      path: location.pathname,
    }))
    check('A text that is too long and no picture: both are said, the focus goes to the first (the text), nothing is saved', first.focus === 'dm-text' && first.alerts.includes(C.errors.textLong) && first.alerts.includes(C.errors.images) && first.alerts.length === 2 && first.path === '/templates/new', JSON.stringify(first))
    await page.fill('[data-qa=dm-text]', 'ئەمە دەقێکی کورتە')
    const followed = await page.evaluate(() => [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent))
    check('Once the text is short enough its line goes, and the missing picture’s stays', followed.length === 1 && followed[0] === C.errors.images, followed.join(' | '))
    await page.locator('[data-qa=picture-input]').setInputFiles([picture('one.png')])
    await page.locator('[data-qa=picture-item]').first().waitFor()
    const busy = await page.evaluate(() => [...document.querySelectorAll('[data-qa=template-form] [role=alert]')].map((e) => e.textContent))
    await quiet(page)
    const done = await page.evaluate(() => document.querySelectorAll('[data-qa=template-form] [role=alert]').length)
    check('A picture still on its way is said to be (“wait”), and the line is gone once it is kept', (busy.length === 0 || busy[0] === C.errors.imagesBusy) && done === 0, `${busy.join('|')} → ${done}`)

    // The voice part without a recording: the first fault is the record button.
    await page.click('[data-qa=block-add][data-block=voice]')
    await page.locator('[data-qa=voice-record]').waitFor()
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset?.qa === 'voice-record', null, { timeout: 3000 }).catch(() => undefined)
    check('A voice part with no recording is refused, with the reason, and the focus goes to “Record”', (await focused(page)) === 'voice-record' && (await text(page, '[data-qa=voice-error]')) === C.errors.voice, `${await focused(page)}`)

    // The words that go before the pictures, and on the continue button, stop at their limits.
    await page.click('[data-qa=block][data-block=voice] [data-qa=block-remove]')
    await page.click('[data-qa=preset][data-preset=voicePictures]')
    const ask = await count(page, '[data-qa=preset-confirm]')
    if (ask) await page.click('[data-qa=preset-confirm]')
    await page.locator('[data-qa=headline]').waitFor()
    const limits = await page.evaluate(() => ({ headline: document.querySelector('[data-qa=headline]').maxLength, more: document.querySelector('[data-qa=more-button]')?.maxLength }))
    check('The headline’s box stops at 80 characters and the continue button’s at 20', limits.headline === 80 && limits.more === 20, JSON.stringify(limits))
    await page.locator('[data-qa=more-button]').pressSequentially('ا'.repeat(30))
    check('Typing past 20 characters in the button’s box is not possible', letters(await page.inputValue('[data-qa=more-button]')) === 20)
    await context.close()
  })

  await step('The buyer’s preview: Facebook and Instagram, the first message and what comes after the tap', async () => {
    const { context, page } = await openComposer()
    await page.fill('[data-qa=dm-text]', 'نرخی ئەم جلە ٢٥ هەزار دینارە.')
    await page.click('[data-qa=preset][data-preset=textPictures]')
    await page.locator('[data-qa=picture-input]').setInputFiles([picture('a.png'), picture('b.png')])
    await page.locator('[data-qa=picture-remove]').nth(1).waitFor()
    await quiet(page)
    const platforms = await page.$$eval('[data-qa=preview-platform] [role=tab]', (els) => els.map((e) => `${e.dataset.value}:${e.getAttribute('aria-selected')}`))
    check('The preview has a Facebook and an Instagram view; a Facebook page starts on Facebook', platforms.join() === 'facebook:true,instagram:false', platforms.join())
    const steps = await page.$$eval('[data-qa=preview-step] [role=tab]', (els) => els.map((e) => e.dataset.value))
    check('With more to come there are two steps: the first message, and what follows the first tap', steps.join() === 'first,after', steps.join())
    check('First message: the text, with the continue button under it (the pictures’ ready words) and a note on when the rest comes', (await text(page, '[data-qa=preview-text]')).includes('نرخی ئەم جلە') && (await page.locator('[data-qa=preview-messages] [data-qa=preview-button]').allInnerTexts()).join() === 'وێنەکان ببینە' && (await count(page, '[data-qa=preview-note]')) === 1)
    check('…and the note names that button', (await text(page, '[data-qa=preview-note]')).includes('وێنەکان ببینە'))
    await page.click('[data-qa=preview-step] [data-value=after]')
    check('After the tap: the pictures, in one album', (await count(page, '[data-qa=preview-album] [data-qa=picture]')) === 2 && (await count(page, '[data-qa=preview-text]')) === 0)
    await page.click('[data-qa=preview-platform] [data-value=instagram]')
    check('Instagram says what it does differently, and the step goes back to the first message', (await count(page, '[data-qa=preview-platform-note]')) === 1 && (await page.getAttribute('[data-qa=preview-dm]', 'data-platform')) === 'instagram' && (await page.getAttribute('[data-qa=preview-messages]', 'data-step')) === 'first')
    await page.fill('[data-qa=more-button]', 'ببینە')
    check('The continue button’s own words show in the preview as they are typed', (await text(page, '[data-qa=preview-messages] [data-qa=preview-button]')).trim() === 'ببینە')

    // Voice first: Facebook plays the note itself; Instagram gets a line and «Listen», the note after the tap.
    await page.click('[data-qa=preset][data-preset=voicePictures]')
    await page.click('[data-qa=preset-confirm]')
    await page.locator('[data-qa=voice-file]').setInputFiles(ASSET('voice.ogg'))
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    await page.fill('[data-qa=more-button]', '')
    await page.click('[data-qa=preview-platform] [data-value=facebook]')
    check('Facebook: a voice first goes as the voice note itself, with “See the pictures” under it', (await count(page, '[data-qa=preview-voice]')) === 1 && (await page.locator('[data-qa=preview-messages] [data-qa=preview-button]').allInnerTexts()).join() === 'وێنەکان ببینە')
    await page.click('[data-qa=preview-platform] [data-value=instagram]')
    check('Instagram: a voice first goes as a line with a “Listen” button', (await count(page, '[data-qa=preview-voice]')) === 0 && (await text(page, '[data-qa=preview-text]')).includes('پەیامێکی دەنگیمان بۆ ناردیت') && (await page.locator('[data-qa=preview-messages] [data-qa=preview-button]').allInnerTexts()).join() === 'گوێ بگرە')
    await page.click('[data-qa=preview-step] [data-value=after]')
    check('…and after the tap the voice note, then the pictures', (await count(page, '[data-qa=preview-voice]')) === 1 && (await count(page, '[data-qa=preview-album]')) === 1)
    await page.fill('[data-qa=headline]', 'ببیستە')
    await page.click('[data-qa=preview-step] [data-value=first]')
    check('A headline replaces the ready line', (await text(page, '[data-qa=preview-text]')).trim() === 'ببیستە')
    await context.close()
  })

  await step('The free plan: text and pictures; voice and products show what a plan adds', async () => {
    const { context, page } = await openComposer({ free: true })
    check('Voice and products are offered as paid (a lock), not hidden', (await count(page, '[data-qa=block-add][data-block=voice]')) === 1 && (await count(page, '[data-qa=block-add][data-block=products]')) === 1 && (await page.locator('[data-qa=block-add][data-block=voice] svg[data-icon=lock]').count()) === 1)
    await page.click('[data-qa=block-add][data-block=images]')
    check('Pictures can be added on the free plan', (await blocksOf(page)) === 'text,images' && (await count(page, '[data-qa=composer-lock]')) === 0)
    await page.click('[data-qa=block-add][data-block=voice]')
    const lock = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-qa=composer-lock]').length, href: document.querySelector('[data-qa=composer-lock-plans]')?.getAttribute('href'), lists: document.querySelectorAll('[data-qa=composer-lock] ul, [data-qa=composer-lock] ol').length, blocks: document.querySelector('[data-qa=blocks]').dataset.blocks }))
    check('A tap on voice opens the plans card (what is not there in a title and one line, the way to the plans; no list) and does not add the part', lock.cards === 1 && lock.href === '/plans' && lock.lists === 0 && lock.blocks === 'text,images', JSON.stringify(lock))
    await page.click('[data-qa=preset][data-preset=products]')
    check('A ready layout that needs a paid part opens the same card and changes nothing', (await blocksOf(page)) === 'text,images' && (await count(page, '[data-qa=composer-lock]')) === 1)
    await page.click('[data-qa=preset][data-preset=textPictures]')
    check('A free layout takes the card away again', (await count(page, '[data-qa=composer-lock]')) === 0)
    await context.close()
  })

  await step('A template saved with every part is opened again as it was (parts in order, words, voice, pictures, products)', async () => {
    const { context, page, log } = await openComposer()
    await nameIt(page, 'Round trip')
    await page.click('[data-qa=order-switch]')
    await page.fill('[data-qa=dm-text]', 'سڵاو بەخێربێیت، ئەمە بەرهەمەکانمانە')
    await page.click('[data-qa=block-add][data-block=voice]')
    await page.locator('[data-qa=voice-file]').setInputFiles(ASSET('voice.ogg'))
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    await page.click('[data-qa=block-add][data-block=images]')
    await page.locator('[data-qa=block][data-block=images] [data-qa=picture-input]').setInputFiles([picture('a.png'), picture('b.png')])
    await page.click('[data-qa=block-add][data-block=products]')
    await addProduct(page, { name: 'جانتای چەرمی', price: '25,000 دینار', line: 'ڕەنگی قاوەیی', pictures: 2 })
    const open = page.locator('[data-qa=product][data-state=open]')
    await open.locator('[data-qa=product-sizes] [data-qa=word-input]').fill('40')
    await open.locator('[data-qa=product-sizes] [data-qa=word-input]').press('Enter')
    await addProduct(page, { name: 'پشتێن', price: '15,000 دینار', pictures: 1, outOfStock: true })
    await page.click('[data-qa=block][data-block=products] [data-qa=block-up]')
    await page.click('[data-qa=block][data-block=products] [data-qa=block-up]')
    await quiet(page)
    check('Before saving: products moved up to the second place, the order form takes each card’s own product and price', (await blocksOf(page)) === 'text,products,voice,images' && (await count(page, '[data-qa=order-products-note]')) === 1 && (await count(page, '[data-qa=order-product]')) === 0)
    await page.click('[data-qa=template-save]')
    await waitClosed(page, 'template-sheet')
    const card = (await text(page, '[data-qa=template-card]')).replace(/\s+/g, ' ')
    check('Saved: the new template is first in the list', card.startsWith('Round trip'), card)
    await page.click('[data-qa=template-card] a >> nth=0')
    await page.locator('[data-qa=template-form]').waitFor()
    await page.locator('[data-qa=blocks]').waitFor()
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    const again = await page.evaluate(() => ({
      blocks: document.querySelector('[data-qa=blocks]').dataset.blocks,
      text: document.querySelector('[data-qa=dm-text]').value,
      images: document.querySelectorAll('[data-qa=block][data-block=images] [data-qa=picture-item]').length,
      voice: document.querySelector('[data-qa=voice-time]')?.textContent.replace(/\s+/g, ' ').trim(),
      products: [...document.querySelectorAll('[data-qa=product] [data-qa=product-toggle]')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()),
    }))
    check('Opened again: the parts in the order they were saved, the words, the two pictures, the recording (2 seconds) and both products', again.blocks === 'text,products,voice,images' && again.text === 'سڵاو بەخێربێیت، ئەمە بەرهەمەکانمانە' && again.images === 2 && again.voice === '0:00 / 0:02' && again.products.length === 2 && again.products[0].includes('جانتای چەرمی') && again.products[1].includes('پشتێن'), JSON.stringify(again))
    await page.locator('[data-qa=product-toggle]').first().click()
    const sizes = await page.locator('[data-qa=product][data-state=open] [data-qa=product-sizes] [data-qa=word]').allInnerTexts()
    check('The first product’s own size list came back', sizes.length === 1 && sizes[0].includes('40'), sizes.join())
    const bad = unexpected(log)
    check('Saving and opening again: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })
}

// ================================================================ products
export async function productFlows() {
  group('Composer: products')

  // A slow phone draws a frame late; a person who has already gone on to the price must not be taken back to the name
  // (what they type next would land in the name: this happened on a slow computer).
  await step('The name box takes the focus only if the person has not gone on to another box in the meantime', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=products]')
    const went = await page.evaluate(async () => {
      document.querySelector('[data-qa=product-add]').click()
      // The new product is drawn in this task; the focus on its name is due a frame later, and the person goes to the price first.
      let price = null
      for (let turn = 0; turn < 200 && !price; turn++) {
        await Promise.resolve()
        price = document.querySelector('[data-qa=product][data-state=open] [data-qa=product-price]')
      }
      price?.focus()
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      return { drawn: Boolean(price), onPrice: document.activeElement === price, active: document.activeElement?.dataset?.qa ?? document.activeElement?.tagName }
    })
    check('Gone to the price at once, the person stays there: the late focus does not move them back to the name', went.drawn && went.onPrice, JSON.stringify(went))
    await page.keyboard.type('25000')
    check('What they type next lands in the price, and the name stays empty', (await page.inputValue('[data-qa=product-price]')) === '25000' && (await page.inputValue('[data-qa=product-name]')) === '')
    await context.close()
  })

  await step('Pictures, name, price, the shared counter, own sizes and colours, in stock, copies, order and the limit of ten', async () => {
    const { context, page, log } = await openComposer()
    await page.click('[data-qa=preset][data-preset=products]')
    check('The products part starts empty, says how many can be added, and offers “Add a product”', (await count(page, '[data-qa=product]')) === 0 && (await text(page, '[data-qa=products-editor]')).includes(C.products.count(0, 10)) && (await count(page, '[data-qa=product-add]')) === 1)
    await page.click('[data-qa=product-add]')
    const open = page.locator('[data-qa=product][data-state=open]')
    await page.waitForFunction(() => document.activeElement?.dataset?.qa === 'product-name', null, { timeout: 3000 }).catch(() => undefined)
    check('A new product opens at once, with its name box in focus', (await open.count()) === 1 && (await focused(page)) === 'product-name')
    await open.locator('[data-qa=product-name]').fill('جانتای چەرمی')
    const price = '25,000 دینار'
    await open.locator('[data-qa=product-price]').fill(price)
    const left = (selector = 'product-left') => open.locator(`[data-qa=${selector}]`)
    check('The counter starts from what the price takes of the card’s 80 characters', (await left().innerText()) === C.products.left(80 - letters(price)) && (await left().getAttribute('data-over')) === 'false', await left().innerText())
    const line = 'ڕەنگی قاوەیی'
    await open.locator('[data-qa=product-line]').fill(line)
    check('Price and short line share the one counter (they are joined with “ · ” on the card)', (await left().innerText()) === C.products.left(80 - letters(`${price} · ${line}`)), await left().innerText())
    await open.locator('[data-qa=product-line]').fill('ا'.repeat(80))
    const over = letters(`${price} · ${'ا'.repeat(80)}`) - 80
    check('Over the 80 it says by how much, in red, and the short line is marked', (await left().innerText()) === C.products.over(over) && (await left().getAttribute('data-over')) === 'true' && (await open.locator('[data-qa=product-line]').getAttribute('aria-invalid')) === 'true', await left().innerText())
    await open.locator('[data-qa=product-line]').fill(line)
    check('Without the order form there are no size or colour lists on a product', (await open.locator('[data-qa=product-sizes]').count()) === 0 && (await open.locator('[data-qa=product-colors]').count()) === 0)

    await open.locator('[data-qa=picture-input]').setInputFiles([picture('a.png'), picture('b.png'), picture('c.png')])
    await open.locator('[data-qa=picture-item]').nth(2).waitFor()
    await quiet(page)
    await open.locator('[data-qa=picture-input]').setInputFiles([picture('d.png'), picture('e.png'), picture('f.png')])
    await page.waitForFunction(() => document.querySelectorAll('[data-qa=product][data-state=open] [data-qa=picture-item]').length === 5, null, { timeout: 8000 })
    await quiet(page)
    const pictureError = await open.locator('[data-qa=picture-error]').innerText()
    check('A product has up to 5 pictures; more are refused with a message that names the limit', (await open.locator('[data-qa=picture-item]').count()) === 5 && pictureError.includes('5') && (await open.locator('[data-qa=picture-add]').count()) === 0, pictureError)
    check('The product’s row shows its first picture, its price and “in stock”', (await text(page, '[data-qa=product-toggle]')).includes(price) && (await text(page, '[data-qa=product-toggle]')).includes(C.products.stockOn))

    // The order form on (clothing: sizes and colours): each product may have its own.
    await page.click('[data-qa=order-switch]')
    check('With the order form asking sizes and colours, a product can have its own lists, and the form takes each card’s product and price', (await open.locator('[data-qa=product-sizes]').count()) === 1 && (await open.locator('[data-qa=product-colors]').count()) === 1 && (await count(page, '[data-qa=order-products-note]')) === 1)
    for (const size of ['38', '39', '40']) {
      await open.locator('[data-qa=product-sizes] [data-qa=word-input]').fill(size)
      await open.locator('[data-qa=product-sizes] [data-qa=word-input]').press('Enter')
    }
    check('A size is added with Enter', (await open.locator('[data-qa=product-sizes] [data-qa=word]').count()) === 3)
    await open.locator('[data-qa=product-sizes] [data-qa=word]').first().click()
    check('…and a tap on it takes it out', (await open.locator('[data-qa=product-sizes] [data-qa=word]').allInnerTexts()).map((word) => word.trim()).join() === '39,40')
    await open.locator('[data-qa=product-colors] [data-qa=word-input]').fill('ڕەش')
    await open.locator('[data-qa=product-colors] [data-qa=word-input]').press('Enter')
    check('Colours work the same', (await open.locator('[data-qa=product-colors] [data-qa=word]').count()) === 1)

    // In stock.
    check('“In stock” is on for a new product', (await open.locator('[data-qa=product-stock]').getAttribute('aria-checked')) === 'true')
    await open.locator('[data-qa=product-stock]').click()
    check('Turned off, the product’s row says it is out of stock', (await open.locator('[data-qa=product-stock]').getAttribute('aria-checked')) === 'false' && (await text(page, '[data-qa=product-toggle]')).includes(C.products.stockOff))
    await open.locator('[data-qa=product-stock]').click()

    // Copy, move, remove with Undo.
    const before = await page.$$eval('[data-qa=product]', (els) => els.map((e) => e.dataset.product))
    await open.locator('[data-qa=product-duplicate]').click()
    const ids = await page.$$eval('[data-qa=product]', (els) => els.map((e) => e.dataset.product))
    const copy = page.locator('[data-qa=product][data-state=open]')
    check('A copy: a new product with its own id right after the first, open, with the same words, five pictures and its own lists', before.length === 1 && ids.length === 2 && ids[0] === before[0] && ids[1] !== ids[0] && (await copy.getAttribute('data-product')) === ids[1] && (await copy.locator('[data-qa=product-name]').inputValue()) === 'جانتای چەرمی' && (await copy.locator('[data-qa=picture-item]').count()) === 5 && (await copy.locator('[data-qa=product-sizes] [data-qa=word]').count()) === 2)
    await copy.locator('[data-qa=product-up]').click()
    const moved = await page.$$eval('[data-qa=product]', (els) => els.map((e) => e.dataset.product))
    check('A product moves up', moved[0] === ids[1] && moved[1] === ids[0])
    await page.locator('[data-qa=product][data-state=open] [data-qa=product-remove]').click()
    check('Removing a product says so, with Undo', (await count(page, '[data-qa=product]')) === 1 && (await toastAction(page).count()) === 1)
    await toastAction(page).click()
    check('Undo brings it back in its place', (await page.$$eval('[data-qa=product]', (els) => els.map((e) => e.dataset.product))).join() === moved.join())

    // The limit of ten, and a save that finds what is missing.
    while ((await count(page, '[data-qa=product-add]')) > 0) await page.click('[data-qa=product-add]')
    const ten = await count(page, '[data-qa=product]')
    check('Up to 10 products: the add button goes at 10, the count says so, and a copy is no longer possible', ten === 10 && (await text(page, '[data-qa=products-editor]')).includes(C.products.count(10, 10)))
    await nameIt(page, 'Products')
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.closest?.('[data-qa=product]') !== null && document.activeElement?.dataset?.qa === 'picture-add', null, { timeout: 4000 }).catch(() => undefined)
    const refused = await page.evaluate(() => {
      const products = [...document.querySelectorAll('[data-qa=product]')]
      const active = document.activeElement
      const home = active?.closest('[data-qa=product]')
      return { focus: active?.dataset?.qa, index: home ? products.indexOf(home) : -1, open: products.filter((p) => p.dataset.state === 'open').length, openIndex: products.findIndex((p) => p.dataset.state === 'open'), path: location.pathname }
    })
    check('Products with no picture or name are not saved: the first broken one (the third) opens, and its first missing field takes the focus', refused.focus === 'picture-add' && refused.index === 2 && refused.open === 1 && refused.openIndex === 2 && refused.path === '/templates/new', JSON.stringify(refused))
    const broken = await text(page, '[data-qa=product][data-state=open]')
    check('The product says what is missing: a picture and a name', broken.includes(C.errors.productImages) && broken.includes(C.errors.productName), broken.replace(/\s+/g, ' ').slice(0, 160))
    await page.locator('[data-qa=product][data-state=open] [data-qa=picture-input]').setInputFiles([picture('x.png')])
    await quiet(page)
    await page.click('[data-qa=template-save]')
    await page.waitForFunction(() => document.activeElement?.dataset?.qa === 'product-name', null, { timeout: 4000 }).catch(() => undefined)
    check('With the picture added, the next save takes the focus to the name', (await focused(page)) === 'product-name' && (await page.evaluate(() => document.activeElement.closest('[data-qa=product]').dataset.state)) === 'open')
    const bad = unexpected(log)
    check('Products: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Products in the buyer’s preview: the cover card, the cards after the tap, «Order» and «More pictures», sold out', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=products]')
    await addProduct(page, { name: 'جانتا', price: '25,000 دینار', pictures: 2 })
    await addProduct(page, { name: 'پشتێن', price: '15,000 دینار', pictures: 1 })
    const title = () => text(page, '[data-qa=preview-card-title]')
    const subtitle = () => text(page, '[data-qa=preview-card-subtitle]')
    check('Facebook, two kinds: one cover card, “2 kinds”, from the lowest price, with “See all kinds” under it', (await count(page, '[data-qa=preview-card]')) === 1 && (await title()).includes('2 جۆر') && (await subtitle()).includes('15,000 دینار') && (await page.locator('[data-qa=preview-card] [data-qa=preview-button]').allInnerTexts()).join() === 'هەموو جۆرەکان ببینە')
    await page.click('[data-qa=preview-step] [data-value=after]')
    const cards = await page.$$eval('[data-qa=preview-card]', (els) => els.map((card) => ({ title: card.querySelector('[data-qa=preview-card-title]')?.textContent, buttons: [...card.querySelectorAll('[data-qa=preview-button]')].map((b) => b.textContent) })))
    check('After the tap: one card for each product; the one with two pictures offers “More pictures”', cards.length === 2 && cards[0].title === 'جانتا' && cards[0].buttons.join() === 'وێنەی زیاتر' && cards[1].title === 'پشتێن' && cards[1].buttons.length === 0, JSON.stringify(cards))
    await page.click('[data-qa=order-switch]')
    const ordered = await page.$$eval('[data-qa=preview-card]', (els) => els.map((card) => [...card.querySelectorAll('[data-qa=preview-button]')].map((b) => b.textContent.trim())))
    check('With the order form on, each card carries «Order» first (Facebook)', ordered.length === 2 && ordered[0].join() === '🛒 داواکردن,وێنەی زیاتر' && ordered[1].join() === '🛒 داواکردن', JSON.stringify(ordered))
    await page.click('[data-qa=preview-platform] [data-value=instagram]')
    await page.click('[data-qa=preview-step] [data-value=after]')
    const instagram = await page.$$eval('[data-qa=preview-card]', (els) => els.map((card) => [...card.querySelectorAll('[data-qa=preview-button]')].map((b) => b.textContent.trim())))
    check('Instagram: no «Order» (the form is a Messenger thing); “More pictures” stays', instagram.length === 2 && instagram[0].join() === 'وێنەی زیاتر' && instagram[1].length === 0, JSON.stringify(instagram))
    await page.click('[data-qa=preview-platform] [data-value=facebook]')
    // One kind sold out: the other goes alone, as its own first card.
    const showProduct = async (index) => {
      const toggle = page.locator('[data-qa=product-toggle]').nth(index)
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    }
    await showProduct(1)
    await page.locator('[data-qa=product][data-state=open] [data-qa=product-stock]').click()
    const lone = await page.evaluate(() => ({ steps: document.querySelectorAll('[data-qa=preview-step]').length, cards: document.querySelectorAll('[data-qa=preview-card]').length, title: document.querySelector('[data-qa=preview-card-title]')?.textContent }))
    check('With one kind out of stock the other is the only card, shown as the first message (no second step)', lone.steps === 0 && lone.cards === 1 && lone.title === 'جانتا', JSON.stringify(lone))
    await showProduct(0)
    await page.locator('[data-qa=product][data-state=open] [data-qa=product-stock]').click()
    check('With none in stock the buyer reads that nothing is available', (await text(page, '[data-qa=preview-text]')).includes('هیچ جۆرێک بەردەست نییە'))
    await context.close()
  })

  await step('Arabic: a name and a short line in Arabic, each line with its own counter', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=products]')
    await page.click('[data-qa=product-add]')
    const open = page.locator('[data-qa=product][data-state=open]')
    check('Without Arabic a product has no Arabic fields', (await open.locator('[data-qa=product-name]').count()) === 1 && (await count(page, '[data-qa=product-name-ar]')) === 0 && (await count(page, '[data-qa=product-line-ar]')) === 0)
    await page.click('[data-qa=arabic-switch]')
    check('With Arabic on, a product has an Arabic name and an Arabic short line, with their own counter', (await open.locator('[data-qa=product-name-ar]').count()) === 1 && (await open.locator('[data-qa=product-line-ar]').count()) === 1 && (await open.locator('[data-qa=product-left-ar]').count()) === 1)
    check('The Arabic fields read right to left', (await open.locator('[data-qa=product-name-ar]').getAttribute('dir')) === 'rtl' && (await open.locator('[data-qa=product-line-ar]').getAttribute('dir')) === 'rtl')
    await open.locator('[data-qa=product-price]').fill('25,000 دينار')
    await open.locator('[data-qa=product-line-ar]').fill('ا'.repeat(80))
    check('The Arabic line counts with the price too: its counter is over, the Kurdish one is not', (await open.locator('[data-qa=product-left-ar]').getAttribute('data-over')) === 'true' && (await open.locator('[data-qa=product-left]').getAttribute('data-over')) === 'false')
    await context.close()
  })
}

// ================================================================ voice
export async function voiceFlows() {
  group('Voice: recorded with the browser’s fake microphone, or uploaded')
  const E = C.voice.errors

  await step('Record, play, pause, record again and remove', async () => {
    const { context, page, log } = await openComposer()
    await page.click('[data-qa=preset][data-preset=voice]')
    await page.locator('[data-qa=voice-slot]').waitFor()
    check('An empty voice part offers “Record” (the main button) and “Upload a file”, and says how long it may be', (await count(page, '[data-qa=voice-slot][data-state=empty] [data-qa=voice-record]')) === 1 && (await count(page, '[data-qa=voice-upload]')) === 1 && (await text(page, '[data-qa=voice-slot]')).includes(C.voice.maxNote))
    await page.click('[data-qa=voice-record]')
    await page.locator('[data-qa=voice-slot][data-state=recording]').waitFor({ timeout: 8000 })
    await page.locator('[data-qa=voice-stop]:not([disabled])').waitFor({ timeout: 8000 })
    // The fake microphone beeps now and then: the meter is read through the next two seconds, and must rise with a beep.
    const peak = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let highest = 0
          const timer = setInterval(() => {
            const match = /scaleX\(([\d.]+)\)/.exec(document.querySelector('[data-qa=voice-meter]')?.style.transform ?? '')
            highest = Math.max(highest, match ? Number(match[1]) : 0)
          }, 40)
          setTimeout(() => {
            clearInterval(timer)
            resolve(highest)
          }, 1900)
        }),
    )
    const timer = (await text(page, '[data-qa=voice-timer]')).replace(/\s+/g, ' ').trim()
    check('While recording: a timer against the 2:00 limit that counts, a level meter, “Stop” and “Cancel”', /^0:0[1-3] \/ 2:00$/.test(timer) && (await count(page, '[data-qa=voice-meter]')) === 1 && (await count(page, '[data-qa=voice-stop]')) === 1 && (await count(page, '[data-qa=voice-cancel]')) === 1, timer)
    warnIf('The level meter rises with the microphone’s sound (the fake microphone beeps)', peak > 0.1, `highest ${peak}`)
    await page.click('[data-qa=voice-stop]')
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    const time = (await text(page, '[data-qa=voice-time]')).trim()
    check('Stopped: a player shows the length of what was caught (about two seconds), ready to play', /^0:00 \/ 0:0[2-3]$/.test(time), time)
    const recorded = await lastWav(page)
    check('The recording is made the same file as an uploaded one: audio/wav, 16-bit mono at 22,050 Hz, as long as the player says', recorded?.type === 'audio/wav' && recorded.info?.rate === 22050 && recorded.info.seconds > 1.5 && recorded.info.seconds < 3.2 && Math.ceil(recorded.info.seconds) === Number(time.slice(-1)), JSON.stringify(recorded))
    await page.click('[data-qa=voice-play]')
    await page.waitForFunction(() => document.querySelector('[data-qa=voice-play]')?.dataset.playing === 'true', null, { timeout: 4000 })
    check('Play plays the recording, and the button becomes “Pause”', (await page.getAttribute('[data-qa=voice-play]', 'aria-label')) === C.voice.pause)
    await page.waitForFunction(() => /^0:01/.test(document.querySelector('[data-qa=voice-time]')?.textContent.trim() ?? ''), null, { timeout: 4000 }).then(
      () => check('…and the time moves on while it plays', true),
      () => warnIf('…and the time moves on while it plays (the test browser may have no sound output)', false, 'no progress'),
    )
    const stillPlaying = (await page.getAttribute('[data-qa=voice-play]', 'data-playing')) === 'true'
    if (stillPlaying) await page.click('[data-qa=voice-play]')
    await page.waitForFunction(() => document.querySelector('[data-qa=voice-play]')?.dataset.playing === 'false', null, { timeout: 4000 })
    check(stillPlaying ? 'A second tap pauses it, and the button is “Play” again' : 'It played to its end by itself, and the button is “Play” again', (await page.getAttribute('[data-qa=voice-play]', 'aria-label')) === C.voice.play && (await count(page, '[data-qa=voice-error]')) === 0)
    await page.click('[data-qa=voice-again]')
    await page.locator('[data-qa=voice-slot][data-state=recording]').waitFor({ timeout: 8000 })
    await page.click('[data-qa=voice-cancel]')
    check('“Record again” starts a new recording; “Cancel” leaves nothing recorded', (await count(page, '[data-qa=voice-slot][data-state=empty]')) === 1)
    await page.click('[data-qa=voice-record]')
    await page.locator('[data-qa=voice-stop]:not([disabled])').waitFor({ timeout: 8000 })
    await page.waitForTimeout(1200)
    await page.click('[data-qa=voice-stop]')
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    await page.click('[data-qa=voice-remove]')
    check('Remove empties the part again, ready for a new one', (await count(page, '[data-qa=voice-slot][data-state=empty]')) === 1)
    // A recording shorter than half a second is not a message.
    await page.click('[data-qa=voice-record]')
    await page.locator('[data-qa=voice-stop]:not([disabled])').waitFor({ timeout: 8000 })
    await page.click('[data-qa=voice-stop]')
    await page.locator('[data-qa=voice-error]').waitFor({ timeout: 8000 })
    check('A tap on the microphone that caught under half a second is refused with the reason, and nothing is kept', (await text(page, '[data-qa=voice-error]')) === E.short && (await count(page, '[data-qa=voice-slot][data-state=empty]')) === 1, await text(page, '[data-qa=voice-error]'))
    const bad = unexpected(log)
    check('Voice: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })

  await step('An uploaded ogg becomes the WAV the server takes', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=voice]')
    await page.locator('[data-qa=voice-file]').setInputFiles(ASSET('voice.ogg'))
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
    check('An ogg file is read and made a WAV: its length (1.6 seconds, shown as 2) is kept, and it can be played', (await text(page, '[data-qa=voice-time]')).trim() === '0:00 / 0:02' && (await count(page, '[data-qa=voice-error]')) === 0)
    const wav = await lastWav(page)
    check('The file kept is what the server takes: audio/wav, a WAV of 16-bit mono at 22,050 Hz, 1.6 seconds, under 6 MB', wav?.type === 'audio/wav' && wav.info?.rate === 22050 && Math.abs(wav.info.seconds - 1.6) < 0.1 && wav.size < 6 * 1024 * 1024, JSON.stringify(wav))
    await page.click('[data-qa=voice-play]')
    await page.waitForFunction(() => document.querySelector('[data-qa=voice-play]')?.dataset.playing === 'true', null, { timeout: 4000 })
    check('…and the converted file plays in the browser', (await count(page, '[data-qa=voice-error]')) === 0)
    await context.close()
  })

  await step('An uploaded m4a becomes a WAV too (where the browser reads AAC)', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=voice]')
    const aac = await page.evaluate(() => Boolean(new Audio().canPlayType('audio/mp4; codecs="mp4a.40.2"')))
    await page.locator('[data-qa=voice-file]').setInputFiles(ASSET('voice.m4a'))
    if (aac) {
      await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
      const wav = await lastWav(page)
      check('An m4a file is read and made a WAV: its length (1.6 seconds, shown as 2) is kept, audio/wav, 16-bit mono at 22,050 Hz', (await text(page, '[data-qa=voice-time]')).trim() === '0:00 / 0:02' && wav?.type === 'audio/wav' && wav.info?.rate === 22050 && Math.abs(wav.info.seconds - 1.6) < 0.1, JSON.stringify(wav))
    } else {
      await page.locator('[data-qa=voice-error]').waitFor({ timeout: 10000 })
      warnIf('An m4a file is read and made a WAV (this test browser has no AAC decoder, as Playwright’s Chromium has none; real Chrome, Safari and Edge do)', false, 'no AAC in this browser')
      check('…a browser that cannot read the file says so, and keeps nothing', (await text(page, '[data-qa=voice-error]')) === E.type && (await count(page, '[data-qa=voice-slot][data-state=empty]')) === 1)
    }
    await context.close()
  })

  await step('Files that cannot be a voice are refused, each with its own reason', async () => {
    const cases = [
      { name: 'notes.m4a', type: 'audio/mp4', buffer: Buffer.from('this is not sound'), reason: E.type, why: 'a file that is not sound' },
      { name: 'big.wav', type: 'audio/wav', buffer: Buffer.alloc(10 * 1024 * 1024 + 10), reason: E.size, why: 'a file over 10 MB' },
      { name: 'long.wav', type: 'audio/wav', buffer: wavFile(125), reason: E.long, why: 'a recording over two minutes' },
      { name: 'tiny.wav', type: 'audio/wav', buffer: wavFile(0.2), reason: E.short, why: 'a sound under half a second' },
    ]
    for (const item of cases) {
      const { context, page } = await openComposer()
      await page.click('[data-qa=preset][data-preset=voice]')
      await page.locator('[data-qa=voice-file]').setInputFiles([{ name: item.name, mimeType: item.type, buffer: item.buffer }])
      await page.locator('[data-qa=voice-error]').waitFor({ timeout: 15000 })
      check(`Refused with the reason, and nothing kept: ${item.why}`, (await text(page, '[data-qa=voice-error]')) === item.reason && (await count(page, '[data-qa=voice-slot][data-state=empty]')) === 1, await text(page, '[data-qa=voice-error]'))
      await context.close()
    }
  })

  await step('The microphone refused, or not there: the reason, and the upload stays', async () => {
    const refused = await openComposer()
    await refused.context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'))
    })
    await refused.page.reload()
    await refused.page.locator('[data-qa=template-form]').waitFor()
    await refused.page.click('[data-qa=dm-switch]')
    await refused.page.click('[data-qa=preset][data-preset=voice]')
    await refused.page.click('[data-qa=voice-record]')
    await refused.page.locator('[data-qa=voice-error]').waitFor({ timeout: 6000 })
    check('When the microphone is refused, the message says how to allow it for this site; the part stays empty and “Upload a file” is still there', (await text(refused.page, '[data-qa=voice-error]')) === E.blocked && (await count(refused.page, '[data-qa=voice-slot][data-state=empty]')) === 1 && (await count(refused.page, '[data-qa=voice-upload]')) === 1, await text(refused.page, '[data-qa=voice-error]'))
    await refused.context.close()

    const missing = await openComposer()
    await missing.context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'))
    })
    await missing.page.reload()
    await missing.page.locator('[data-qa=template-form]').waitFor()
    await missing.page.click('[data-qa=dm-switch]')
    await missing.page.click('[data-qa=preset][data-preset=voice]')
    await missing.page.click('[data-qa=voice-record]')
    await missing.page.locator('[data-qa=voice-error]').waitFor({ timeout: 6000 })
    check('A computer with no microphone says so', (await text(missing.page, '[data-qa=voice-error]')) === E.nomic)
    await missing.context.close()

    const none = await openComposer()
    await none.context.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
    })
    await none.page.reload()
    await none.page.locator('[data-qa=template-form]').waitFor()
    await none.page.click('[data-qa=dm-switch]')
    await none.page.click('[data-qa=preset][data-preset=voice]')
    await none.page.locator('[data-qa=voice-slot]').waitFor()
    check('Where the browser cannot record at all there is no Record button: a file is uploaded instead, and the note says why', (await count(none.page, '[data-qa=voice-record]')) === 0 && (await count(none.page, '[data-qa=voice-upload]')) === 1 && (await text(none.page, '[data-qa=voice-slot]')).includes(E.unsupported))
    await none.context.close()
  })

  await step('Recording stops by itself at 2:00 and keeps what was caught', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=preset][data-preset=voice]')
    await page.click('[data-qa=voice-record]')
    await page.locator('[data-qa=voice-slot][data-state=recording]').waitFor({ timeout: 8000 })
    await page.locator('[data-qa=voice-stop]:not([disabled])').waitFor({ timeout: 8000 })
    await page.waitForTimeout(60000)
    const half = (await text(page, '[data-qa=voice-timer]')).replace(/\s+/g, ' ').trim()
    check('One minute in, the timer says so (the recording is still going)', /^1:0[0-9] \/ 2:00$/.test(half) && (await count(page, '[data-qa=voice-slot][data-state=recording]')) === 1, half)
    await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 90000 })
    const time = (await text(page, '[data-qa=voice-time]')).trim()
    check('At 2:00 the recording stops by itself and is kept, two minutes long', time === '0:00 / 2:00', time)
    check('…and the part is ready to play, with no complaint', (await count(page, '[data-qa=voice-play]')) === 1 && (await count(page, '[data-qa=voice-error]')) === 0)
    await context.close()
  })

  await step('With Arabic on there is a second, optional recording for Arabic buyers', async () => {
    const { context, page } = await openComposer()
    await page.click('[data-qa=arabic-switch]')
    await page.click('[data-qa=preset][data-preset=voice]')
    await page.locator('[data-qa=voice-slot]').nth(1).waitFor()
    check('Two slots: Kurdish and Arabic, each with Record and Upload', (await page.$$eval('[data-qa=voice-slot]', (els) => els.map((e) => e.dataset.slot))).join() === 'ckb,ar' && (await count(page, '[data-qa=voice-upload]')) === 2)
    await page.locator('[data-qa=voice-slot][data-slot=ar] [data-qa=voice-file]').setInputFiles(ASSET('voice.ogg'))
    await page.locator('[data-qa=voice-slot][data-slot=ar][data-state=ready]').waitFor({ timeout: 15000 })
    check('The Arabic one takes a file of its own, and the Kurdish one stays empty (the Kurdish recording is the one that is required)', (await page.getAttribute('[data-qa=voice-slot][data-slot=ckb]', 'data-state')) === 'empty')
    await context.close()
  })
}

// ================================================================ orders
export async function ordersChosenProduct() {
  group('Composer: the order’s details show the chosen product')
  await step('The chosen product and its price show in an order’s details', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/orders', session: true, waitFor: '[data-qa=orders-list]' })
    await page.click('[data-qa=order-row][data-order=so_d2]')
    await waitOpen(page, 'order')
    const rows = await page.$$eval(`${dialog('order')} [data-qa=order-details] dl > div`, (els) => els.map((row) => [row.querySelector('dt')?.textContent.trim(), row.querySelector('dd')?.textContent.trim()]))
    const product = rows.find(([, value]) => value === 'جانتای چەرمی دەستکرد')
    const price = rows.find(([, value]) => value === '35,000 دینار')
    check('The product the buyer chose and its price are rows of the details, each with its label', Boolean(product?.[0]) && Boolean(price?.[0]) && product[0] !== price[0], JSON.stringify([product, price]))
    const bad = unexpected(log)
    check('Orders: no console errors', bad.errors.length === 0 && bad.failed.length === 0, [...bad.errors, ...bad.failed].slice(0, 2).join(' | '))
    await context.close()
  })
}

// ================================================================ the design rules on every new part
/** Waits until nothing moves: the page has stopped scrolling and every transition and one-shot animation is over (colours are then measured at rest). */
async function atRest(page) {
  for (let round = 0; round < 3; round++) {
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          let last = window.scrollY
          let still = 0
          let frames = 0
          const look = () => {
            frames += 1
            still = window.scrollY === last ? still + 1 : 0
            last = window.scrollY
            if (still >= 3 || frames > 120) resolve(undefined)
            else requestAnimationFrame(look)
          }
          requestAnimationFrame(look)
        }),
    )
    await settle(page)
  }
}

/** What the design rules (the same as every screen's) find on the screen as it is now. */
export async function designProblems(page, width, lang, theme) {
  await atRest(page)
  const a = await page.evaluate(auditInPage, { minTarget: width < 1024 ? 40 : 32, palette: [...PALETTE[theme], ...PALETTE.shared], iconColors: ICON_COLORS[theme], contentIcons: CONTENT_ICONS })
  const offScale = Object.keys(a.typeScale).filter((k) => !TYPE_SCALE.has(k))
  return [
    a.overflowX > 0 && `${a.overflowX}px too wide`,
    a.small.length && `small ${a.small.slice(0, 2).map((t) => `${t.el} ${t.w}×${t.h}`).join('; ')}`,
    a.unnamed.length && `unnamed ${a.unnamed.slice(0, 2).map((t) => t.el).join('; ')}`,
    FONTS_PRESENT && a.truncated.length && `clipped ${a.truncated.slice(0, 2).join('; ')}`,
    a.contrastFails.length && `contrast ${a.contrastFails.slice(0, 2).map((c) => `${c.el} ${c.ratio}:1`).join('; ')}`,
    offScale.length && `type ${offScale.map((k) => `${k} ${a.typeScale[k].sample[0]}`).join('; ')}`,
    (a.families.length !== 1 || a.families[0] !== RABAR[lang]) && `fonts ${a.families.join(', ')}`,
    a.rounded.length && `radius ${a.rounded.slice(0, 2).join('; ')}`,
    a.offPalette.length && `colour ${a.offPalette.slice(0, 2).join('; ')}`,
    (a.icons.misplaced.length || a.icons.offColor.length || a.icons.offStroke || a.images) && `icons ${[...a.icons.misplaced, ...a.icons.offColor].slice(0, 2).join('; ')} ${a.icons.offStroke ? `${a.icons.offStroke} off stroke` : ''} ${a.images ? `${a.images} images` : ''}`,
  ].filter(Boolean)
}

/** All four parts filled: a text, a voice, pictures and a product with its picture, that product open. */
async function fillAll(page) {
  for (const block of ['voice', 'images', 'products']) await page.click(`[data-qa=block-add][data-block=${block}]`)
  await page.fill('[data-qa=dm-text]', 'سڵاو! ئەمە نامەی تاقیکردنەوەیە')
  await page.locator('[data-qa=voice-file]').setInputFiles(ASSET('voice.ogg'))
  await page.locator('[data-qa=block][data-block=images] [data-qa=picture-input]').setInputFiles([picture('a.png'), picture('b.png')])
  await page.click('[data-qa=product-add]')
  await page.fill('[data-qa=product-name]', 'جانتای چەرمی')
  await page.fill('[data-qa=product-price]', '25000')
  await page.locator('[data-qa=product][data-state=open] [data-qa=picture-input]').setInputFiles([picture('c.png'), picture('d.png')])
  await page.locator('[data-qa=voice-slot][data-state=ready]').waitFor({ timeout: 15000 })
  await quiet(page)
  await settle(page)
}

export async function composerDesign() {
  group('Composer: the design rules on every new part (3 languages × 4 widths × light and dark)')
  const tally = new Map()
  const note = (name, ok, label, detail) => {
    const entry = tally.get(name) ?? { total: 0, fails: [] }
    entry.total += 1
    if (!ok) entry.fails.push(`${label}: ${detail}`)
    tally.set(name, entry)
  }
  mkdirSync(SHOTS, { recursive: true })
  for (const width of [320, 390, 768, 1440]) {
    for (const lang of LANGS) {
      for (const theme of ['light', 'dark']) {
        const label = `${width}px ${lang} ${theme}`
        let session = null
        try {
          session = await openComposer({ width, lang, theme })
          const { page } = session
          const empty = await designProblems(page, width, lang, theme)
          note('the composer as it opens (ready layouts, the first part, what can be added)', empty.length === 0, label, empty.join(' ; '))
          await fillAll(page)
          const filled = await designProblems(page, width, lang, theme)
          note('the composer filled (text, voice, pictures, an open product)', filled.length === 0, label, filled.join(' ; '))
          // One look at the main states, as pictures the person reviewing can open (phone width, Kurdish, light).
          const look = width === 390 && lang === 'ckb' && theme === 'light'
          const shoot = (selector, name) => look && page.locator(selector).first().screenshot({ path: path.join(SHOTS, `${name}.jpg`), type: 'jpeg', quality: 82 })
          await shoot('[data-qa=composer]', 'composer-filled')
          await shoot('[data-qa=reply-preview]', 'composer-preview-first')
          await page.click('[data-qa=preview-step] [data-value=after]')
          const after = await designProblems(page, width, lang, theme)
          note('the preview after the tap (voice, pictures, a product card)', after.length === 0, label, after.join(' ; '))
          await shoot('[data-qa=reply-preview]', 'composer-preview-after')
          await page.click('[data-qa=preview-platform] [data-value=instagram]')
          const instagram = await designProblems(page, width, lang, theme)
          note('the preview on Instagram', instagram.length === 0, label, instagram.join(' ; '))
          await shoot('[data-qa=reply-preview]', 'composer-preview-instagram')
          await page.click('[data-qa=voice-again]')
          await page.locator('[data-qa=voice-stop]:not([disabled])').waitFor({ timeout: 8000 })
          const recording = await designProblems(page, width, lang, theme)
          note('the voice part while it records', recording.length === 0, label, recording.join(' ; '))
          await shoot('[data-qa=voice-slot]', 'composer-voice-recording')
          await page.click('[data-qa=voice-cancel]')
          await page.click('[data-qa=template-save]')
          await page.waitForTimeout(150)
          const faults = await designProblems(page, width, lang, theme)
          note('every fault shown at once (no name, no reply, no recording)', faults.length === 0, label, faults.join(' ; '))
          await shoot('[data-qa=composer]', 'composer-faults')
        } catch (error) {
          note('every state opened and measured', false, label, String(error?.message ?? error).split('\n')[0])
        } finally {
          await session?.context.close()
        }
      }
    }
  }
  for (const [name, entry] of tally) check(`Right in all ${entry.total} widths, languages and themes: ${name}`, entry.fails.length === 0, entry.fails.slice(0, 3).join(' ‖ '))
}
