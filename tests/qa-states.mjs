// Empty, missing, failed and locked places, and the loading sign: one plain shape everywhere (components/ui,
// EmptyState; components/Loader.tsx), each place marked by one small icon for what belongs there (no
// drawings), within the design rules in every width, language and theme.
import { check, ctx, group, LANGS, openPage, settle, step, waitOpen } from './qa-lib.mjs'
import { designProblems } from './qa-composer.mjs'

const DEMO = 'welambot.demo.v5'
const ORDERS = 'welambot.demo.orders.v1'

/** The demo as an account with nothing yet (no templates, no notices) and, for Orders, no orders. */
async function emptied(page) {
  await page.evaluate(
    ({ key, orders }) => {
      const data = JSON.parse(localStorage.getItem(key))
      data.templates = []
      data.notices = []
      data.posts = data.posts.map((post) => ({ ...post, templateId: null, active: false }))
      localStorage.setItem(key, JSON.stringify(data))
      localStorage.setItem(orders, '[]')
    },
    { key: DEMO, orders: ORDERS },
  )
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
 * Every place: where it is, how to reach it (`pageId`: the demo page it needs; `prepare`: the demo data
 * before it opens; `setup`: what to do on the screen), its test name and its mark's icon, and its way out: a
 * link (`to`) or a button (`button`, its test name).
 */
const PLACES = [
  { name: 'search', route: '/posts', qa: 'empty-state', icon: 'search', button: 'search-clear', setup: (page) => page.fill('[data-qa=media-search]', 'zzzz-nothing') },
  { name: 'reels of a status', route: '/reels/filter/scheduled', pageId: 'p2', qa: 'empty-state', icon: 'clapperboard', button: 'filter-clear' },
  { name: 'reels', route: '/reels', qa: 'empty-state', icon: 'clapperboard', prepare: noReels },
  { name: 'templates', route: '/templates', qa: 'empty-state', icon: 'layout-template', prepare: emptied, to: '/templates/new' },
  { name: 'template missing', route: '/templates/zzz', qa: 'empty-state', icon: 'layout-template', to: '/templates' },
  { name: 'orders', route: '/orders', qa: 'empty-state', icon: 'shopping-bag', prepare: emptied, to: '/templates' },
  { name: 'orders of a status', route: '/orders/cancelled', qa: 'empty-state', icon: 'shopping-bag', to: '/orders' },
  { name: 'statistics', route: '/stats', pageId: 'p3', qa: 'empty-state', icon: 'chart-column', to: '/posts' },
  { name: 'purchases', route: '/plans/history', pageId: 'p3', qa: 'empty-state', icon: 'receipt', to: '/plans' },
  { name: 'purchase missing', route: '/plans/history/zzz', qa: 'empty-state', icon: 'receipt', to: '/plans/history' },
  {
    name: 'notifications',
    route: '/home',
    qa: 'notifications-empty',
    icon: 'bell',
    prepare: emptied,
    setup: async (page) => {
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
    },
  },
]

/**
 * The shape as drawn: the mark (an outlined tile with one icon) on top in the middle, the heading under it, its
 * words, the one quiet button last; the gaps between them (16, 4, 20 px) and the sizes of the words (16 and
 * 14 px).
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
  (s.size === 40 || s.size === 36) &&
  s.square &&
  s.drawings === 0 &&
  s.centred &&
  s.artHeading === 16 &&
  s.headingBody === 4 &&
  s.sizes[0] === 16 &&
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
  group('Empty, missing and failed places: one plain shape, each with its own mark')

  await step('Every place, as drawn (phone, Kurdish and English)', async () => {
    for (const lang of ['ckb', 'en']) {
      for (const place of PLACES) {
        const { context, page } = await visit(390, lang, 'light', place)
        const shape = await shapeOf(page, place.qa)
        check(`${place.name} (${lang}): its mark on top in the middle (one icon, no drawing), the heading, its words${place.to || place.button ? ', its one quiet way out' : ''}; 16 / 4 / 20 px; 16 and 14 px`, right(shape, place), JSON.stringify(shape)?.slice(0, 300))
        check(`${place.name} (${lang}): one concise heading and at most one short line under it, each on one line of a phone`, shape !== null && shape.texts <= 1 && shape.lines.every((count) => count === 1), JSON.stringify({ lines: shape?.lines, texts: shape?.texts, words: shape?.words }))
        await context.close()
      }
    }
  })

  await step('No empty place while the data is still loading', async () => {
    // Orders on a slow line: the loading sign first, never "no orders yet" before the list has come.
    const { context, page } = await openPage({ width: 390, route: '/orders', session: true, waitFor: '[data-qa=orders-screen]' })
    const seen = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const found = { loader: false, emptyFirst: false }
          const look = () => {
            if (document.querySelector('[data-qa=screen-loader]')) found.loader = true
            if (!document.querySelector('[data-qa=orders-list]') && document.querySelector('[data-qa=empty-state]')) found.emptyFirst = true
          }
          const observer = new MutationObserver(look)
          observer.observe(document.body, { childList: true, subtree: true })
          look()
          setTimeout(() => {
            observer.disconnect()
            resolve(found)
          }, 1200)
        }),
    )
    check('The orders list never shows its empty place before it has loaded', !seen.emptyFirst, JSON.stringify(seen))
    await context.close()
  })

  await step('Within the design rules in every width, language and theme', async () => {
    const fails = []
    const combos = []
    for (const width of [320, 375, 430, 768, 1024, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'light' })
    for (const width of [390, 1440]) for (const lang of LANGS) combos.push({ width, lang, theme: 'dark' })
    const places = PLACES.filter((place) => ['search', 'reels of a status', 'templates', 'orders', 'statistics', 'purchase missing'].includes(place.name))
    let runs = 0
    for (const combo of combos) {
      for (const place of places) {
        const { context, page } = await visit(combo.width, combo.lang, combo.theme, place)
        const shape = await shapeOf(page, place.qa)
        if (!right(shape, place)) fails.push(`${place.name} ${combo.width}px ${combo.lang} ${combo.theme}: shape ${JSON.stringify(shape)?.slice(0, 120)}`)
        const problems = await designProblems(page, combo.width, combo.lang, combo.theme)
        if (problems.length) fails.push(`${place.name} ${combo.width}px ${combo.lang} ${combo.theme}: ${problems.join(' | ')}`)
        runs += 1
        await context.close()
      }
    }
    check(`${runs} places × widths × languages × themes: shape, sizes, contrast, colours, corners, icons, touch targets, no sideways scrolling`, fails.length === 0, fails.slice(0, 3).join(' ‖ '))
  })

  await step('The not-found page takes the same shape, as its title', async () => {
    const { context, page } = await openPage({ width: 390, route: '/no-such-page', waitFor: '[data-qa=not-found]' })
    const shape = await shapeOf(page, 'not-found-state')
    const title = await page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, id: document.querySelector('h1')?.id }))
    check('Not found: its mark, the title as the page’s one h1, its words and the way home', shape?.icon === 'search' && shape.centred && shape.artHeading === 16 && title.h1 === 1 && title.id === 'screen-title', JSON.stringify({ shape, title }).slice(0, 200))
    await context.close()
  })
}
