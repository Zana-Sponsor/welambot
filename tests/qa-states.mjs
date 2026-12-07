// Empty and failed sections and filters say so in one plain English line (components/ui, EmptyNote; i18n/empty),
// in every language: no icon, no heading, no frame. Missing places (a template or a purchase that is not there,
// a page not found) keep one plain shape (EmptyState), each marked by one small icon for what belongs there (no
// drawings). All within the design rules in every width, language and theme.
import { check, ctx, group, LANGS, openPage, settle, step, waitOpen } from './qa-lib.mjs'
import { designProblems } from './qa-composer.mjs'

const DEMO = 'welambot.demo.v5'

/** The demo as an account with nothing yet (no templates, no notices). */
async function emptied(page) {
  await page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key))
    data.templates = []
    data.notices = []
    data.posts = data.posts.map((post) => ({ ...post, templateId: null, active: false }))
    localStorage.setItem(key, JSON.stringify(data))
  }, DEMO)
}

/** The chosen page with no reels at all. */
async function noReels(page) {
  await page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key))
    data.posts = data.posts.filter((post) => !(post.pageId === data.selectedPageId && post.type === 'reel'))
    localStorage.setItem(key, JSON.stringify(data))
  }, DEMO)
}

/**
 * Every section or filter with nothing in it: where it is, how to reach it (`pageId`: the demo page it needs;
 * `prepare`: the demo data before it opens; `setup`: what to do on the screen), its test name, and the one line
 * it says (`compact`: inside a panel, 40px above and under the line instead of 64).
 */
const NOTES = [
  { name: 'search', route: '/posts', qa: 'empty-note', text: 'No results', setup: (page) => page.fill('[data-qa=media-search]', 'zzzz-nothing') },
  { name: 'reels of a status', route: '/reels/filter/scheduled', pageId: 'p2', qa: 'empty-note', text: 'No scheduled reels' },
  { name: 'reels', route: '/reels', qa: 'empty-note', text: 'No reels yet', prepare: noReels },
  { name: 'templates', route: '/templates', qa: 'templates-empty', text: 'No templates yet', prepare: emptied },
  { name: 'statistics', route: '/stats', pageId: 'p3', qa: 'stats-empty', text: 'No statistics yet' },
  { name: 'purchases', route: '/plans/history', pageId: 'p3', qa: 'history-empty', text: 'No purchases yet' },
  {
    name: 'notifications',
    route: '/home',
    qa: 'notifications-empty',
    text: 'No notifications yet',
    compact: true,
    prepare: emptied,
    setup: async (page) => {
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
    },
  },
]

/** The places that are not there, with their mark's icon and the link back (`to`). */
const PLACES = [
  { name: 'template missing', route: '/templates/zzz', qa: 'empty-state', icon: 'layout-template', to: '/templates' },
  { name: 'purchase missing', route: '/plans/history/zzz', qa: 'empty-state', icon: 'receipt', to: '/plans/history' },
]

/**
 * A note as drawn: its words, their language, and everything around them (an icon, a heading, a link or a button,
 * a frame) that should not be there; the size, colour and font of the line, where it sits and the room around it.
 */
export async function noteOf(page, qa) {
  await page.locator(`[data-qa=${qa}]`).first().waitFor({ timeout: 5000 }).catch(() => undefined)
  return page.evaluate((qa) => {
    const box = [...document.querySelectorAll(`[data-qa=${qa}]`)].find((el) => el.getClientRects().length > 0)
    if (!box) return null
    const line = box.querySelector(':scope > p')
    if (!line) return { words: box.innerText.trim(), line: false }
    const [s, l] = [getComputedStyle(box), getComputedStyle(line)]
    const [b, r] = [box.getBoundingClientRect(), line.getBoundingClientRect()]
    const probe = document.createElement('span')
    probe.className = 'text-fg-2'
    document.body.append(probe)
    const grey = getComputedStyle(probe).color
    probe.remove()
    return {
      words: box.innerText.trim(),
      lang: line.getAttribute('lang'),
      role: box.getAttribute('role'),
      extras: box.querySelectorAll('svg, img, h1, h2, h3, a, button').length,
      frame: s.borderTopWidth !== '0px' || s.boxShadow !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)',
      size: parseFloat(l.fontSize),
      grey: l.color === grey,
      font: l.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      lines: Math.round(r.height / parseFloat(l.lineHeight)),
      centred: l.textAlign === 'center' && Math.abs(r.left + r.width / 2 - (b.left + b.width / 2)) <= 1,
      room: [Math.round(r.top - b.top), Math.round(b.bottom - r.bottom)],
    }
  }, qa)
}

const plain = (n, note) =>
  n !== null &&
  n.words === note.text &&
  n.lang === 'en' &&
  n.role === 'status' &&
  n.extras === 0 &&
  !n.frame &&
  n.size === 16 &&
  n.grey &&
  n.font === 'Rabar' &&
  n.lines === 1 &&
  n.centred &&
  n.room.every((px) => px === (note.compact ? 40 : 64))

/**
 * The shape as drawn: the mark (a soft blue tile with one icon) on top in the middle, the heading under it, its
 * words, the one quiet button last; the gaps between them (16, 4, 20 px) and the sizes of the words (an 18 px
 * heading under a 48 px tile, 16 px under a panel's 40 px one; 14 px under it).
 */
export async function shapeOf(page, qa) {
  await page.locator(`[data-qa=${qa}] [data-qa=empty-mark] svg[data-icon]`).first().waitFor({ timeout: 5000 }).catch(() => undefined)
  return page.evaluate((qa) => {
    const box = [...document.querySelectorAll(`[data-qa=${qa}]`)].find((el) => el.getClientRects().length > 0)
    if (!box) return null
    const art = box.querySelector(':scope > [data-qa=empty-mark]')
    const svg = art?.querySelector('svg[data-icon]')
    const heading = box.querySelector(':scope > h1, :scope > h2, :scope > h3')
    const body = heading?.nextElementSibling?.matches('p') ? heading.nextElementSibling : null
    const action = box.querySelector(':scope > a, :scope > button')
    const [b, i, h] = [box, art, heading].map((el) => el?.getBoundingClientRect())
    const middle = (r) => r.left + r.width / 2
    const below = body ?? heading
    const actionBox = action?.getBoundingClientRect()
    return {
      icon: svg?.dataset.icon ?? null,
      size: i ? Math.round(i.width) : 0,
      // The mark is a square tile; no drawing, no picture.
      square: Boolean(i) && Math.round(i.width) === Math.round(i.height),
      drawings: box.querySelectorAll('svg[data-art], img').length,
      centred: Boolean(i && h) && Math.abs(middle(i) - middle(b)) <= 1 && Math.abs(middle(h) - middle(b)) <= 1,
      artHeading: i && h ? Math.round(h.top - i.bottom) : null,
      headingBody: body ? Math.round(body.getBoundingClientRect().top - h.bottom) : null,
      bodyAction: actionBox && below ? Math.round(actionBox.top - below.getBoundingClientRect().bottom) : null,
      sizes: [heading, body].filter(Boolean).map((el) => parseFloat(getComputedStyle(el).fontSize)),
      // How many lines the heading and the words take: one each on a phone, never a stack of texts.
      lines: [heading, body].filter(Boolean).map((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))),
      texts: box.querySelectorAll(':scope > p, :scope > ul, :scope > ol').length,
      action: action
        ? { href: action.getAttribute('href'), qa: action.dataset.qa ?? null, quiet: !action.className.includes('text-on-accent'), centred: Math.abs(middle(actionBox) - middle(b)) <= 1, height: Math.round(actionBox.height) }
        : null,
      words: box.innerText.replace(/\s+/g, ' ').trim(),
    }
  }, qa)
}

const right = (s, place) =>
  s !== null &&
  s.icon === place.icon &&
  (s.size === 48 || s.size === 40) &&
  s.square &&
  s.drawings === 0 &&
  s.centred &&
  s.artHeading === 16 &&
  s.headingBody === 4 &&
  s.sizes[0] === (s.size === 48 ? 18 : 16) &&
  s.sizes[1] === 14 &&
  (place.to || place.button
    ? s.bodyAction === 20 && s.action.quiet && s.action.centred && s.action.height >= 36 && (place.to ? s.action.href === place.to : s.action.qa === place.button)
    : s.action === null)

async function visit(width, lang, theme, place) {
  const { context, page, log } = await openPage({ width, lang, theme, route: '/templates', session: true, pageId: place.pageId ?? 'p1', waitFor: '[data-qa=templates-screen]' })
  if (place.prepare) await place.prepare(page)
  await page.goto(ctx.BASE + place.route)
  await page.waitForLoadState('domcontentloaded')
  if (place.setup) await place.setup(page)
  await page.locator(`[data-qa=${place.qa}]`).first().waitFor({ timeout: 6000 })
  await settle(page)
  return { context, page, log }
}

export async function emptyStates() {
  group('Empty and failed sections: one plain English line; missing places: one plain shape')

  await step('Every empty section or filter says so in one plain English line, in every language (phone)', async () => {
    for (const lang of LANGS) {
      for (const note of NOTES) {
        const { context, page } = await visit(390, lang, 'light', note)
        const drawn = await noteOf(page, note.qa)
        check(
          `${note.name} (${lang}): “${note.text}”, in English, one line, 16px in the second grey, centred, ${note.compact ? 40 : 64}px above and under it; no icon, heading, button or frame`,
          plain(drawn, note),
          JSON.stringify(drawn)?.slice(0, 300),
        )
        await context.close()
      }
    }
  })

  await step('A place that is not there keeps its shape (phone, Kurdish and English)', async () => {
    for (const lang of ['ckb', 'en']) {
      for (const place of PLACES) {
        const { context, page } = await visit(390, lang, 'light', place)
        const shape = await shapeOf(page, place.qa)
        check(`${place.name} (${lang}): its mark on top in the middle (one icon, no drawing), the heading, its words, its one quiet way out; 16 / 4 / 20 px; 18 and 14 px`, right(shape, place), JSON.stringify(shape)?.slice(0, 300))
        check(`${place.name} (${lang}): one concise heading and at most one short line under it, each on one line of a phone`, shape !== null && shape.texts <= 1 && shape.lines.every((count) => count === 1), JSON.stringify({ lines: shape?.lines, texts: shape?.texts, words: shape?.words }))
        await context.close()
      }
    }
  })

  await step('Within the design rules in every width, language and theme', async () => {
    const fails = []
    const combos = []
    for (const width of [320, 375, 430, 768, 1024, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
    for (const width of [390, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'dark' })
    const places = [...NOTES.filter((note) => ['search', 'reels of a status', 'templates', 'statistics'].includes(note.name)), ...PLACES.filter((place) => place.name === 'purchase missing')]
    let runs = 0
    for (const combo of combos) {
      for (const place of places) {
        const { context, page } = await visit(combo.width, combo.lang, combo.theme, place)
        const ok = place.text ? plain(await noteOf(page, place.qa), place) : right(await shapeOf(page, place.qa), place)
        if (!ok) fails.push(`${place.name} ${combo.width}px ${combo.lang} ${combo.theme}: not as drawn`)
        const problems = await designProblems(page, combo.width, combo.lang, combo.theme)
        if (problems.length) fails.push(`${place.name} ${combo.width}px ${combo.lang} ${combo.theme}: ${problems.join(' | ')}`)
        runs += 1
        await context.close()
      }
    }
    check(`${runs} places × widths × languages × themes: as drawn, contrast, colours, corners, icons, touch targets, no sideways scrolling`, fails.length === 0, fails.slice(0, 3).join(' ‖ '))
  })

  await step('The not-found page takes the same shape, as its title', async () => {
    const { context, page } = await openPage({ width: 390, route: '/no-such-page', waitFor: '[data-qa=not-found]' })
    const shape = await shapeOf(page, 'not-found-state')
    const title = await page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, id: document.querySelector('h1')?.id }))
    check('Not found: its mark, the title as the page’s one h1, its words and the way home', shape?.icon === 'search' && shape.centred && shape.artHeading === 16 && title.h1 === 1 && title.id === 'screen-title', JSON.stringify({ shape, title }).slice(0, 200))
    await context.close()
  })
}
