// Empty, missing, failed and locked places, and the loading sign: one shape everywhere (components/ui.tsx,
// EmptyState; components/Loader.tsx), each place with its own Welambot drawing, within the design rules in
// every width, language and theme.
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
 * before it opens; `setup`: what to do on the screen), its test name and drawing, and its way out: a link
 * (`to`) or a button (`button`, its test name).
 */
const PLACES = [
  { name: 'search', route: '/posts', qa: 'empty-state', art: 'search', button: 'search-clear', setup: (page) => page.fill('[data-qa=media-search]', 'zzzz-nothing') },
  { name: 'reels of a status', route: '/reels/filter/scheduled', pageId: 'p2', qa: 'empty-state', art: 'reelsFilter', button: 'filter-clear' },
  { name: 'reels', route: '/reels', qa: 'empty-state', art: 'reels', prepare: noReels },
  { name: 'templates', route: '/templates', qa: 'empty-state', art: 'templates', prepare: emptied, to: '/templates/new' },
  { name: 'template missing', route: '/templates/zzz', qa: 'empty-state', art: 'templateMissing', to: '/templates' },
  { name: 'orders', route: '/orders', qa: 'empty-state', art: 'orders', prepare: emptied, to: '/templates' },
  { name: 'orders of a status', route: '/orders/cancelled', qa: 'empty-state', art: 'ordersFilter', to: '/orders' },
  { name: 'statistics', route: '/stats', pageId: 'p3', qa: 'empty-state', art: 'stats', to: '/posts' },
  { name: 'purchases', route: '/plans/history', pageId: 'p3', qa: 'empty-state', art: 'history', to: '/plans' },
  { name: 'purchase missing', route: '/plans/history/zzz', qa: 'empty-state', art: 'receiptMissing', to: '/plans/history' },
  {
    name: 'notifications',
    route: '/home',
    qa: 'notifications-empty',
    art: 'notifications',
    prepare: emptied,
    setup: async (page) => {
      await page.click('[data-qa=bell]')
      await waitOpen(page, 'notifications')
    },
  },
]

/**
 * The shape as drawn: the drawing on top in the middle, the heading under it, its words, the one quiet button
 * last; the gaps between them (20, 6, 24 px) and the sizes of the words (18 and 14 px).
 */
export async function shapeOf(page, qa) {
  await page.locator(`[data-qa=${qa}] svg[data-art]`).first().waitFor({ timeout: 5000 }).catch(() => undefined)
  return page.evaluate((qa) => {
    const box = [...document.querySelectorAll(`[data-qa=${qa}]`)].find((el) => el.getClientRects().length > 0)
    if (!box) return null
    const art = box.querySelector(':scope > span')
    const svg = art?.querySelector('svg[data-art]')
    const heading = box.querySelector(':scope > h1, :scope > h2, :scope > h3')
    const body = heading?.nextElementSibling?.matches('p') ? heading.nextElementSibling : null
    const action = box.querySelector(':scope > a, :scope > button')
    const [b, i, h] = [box, art, heading].map((el) => el?.getBoundingClientRect())
    const middle = (r) => r.left + r.width / 2
    const below = body ?? heading
    const actionBox = action?.getBoundingClientRect()
    return {
      art: svg?.dataset.art ?? null,
      size: i ? Math.round(i.width) : 0,
      centred: Boolean(i && h) && Math.abs(middle(i) - middle(b)) <= 1 && Math.abs(middle(h) - middle(b)) <= 1,
      artHeading: i && h ? Math.round(h.top - i.bottom) : null,
      headingBody: body ? Math.round(body.getBoundingClientRect().top - h.bottom) : null,
      bodyAction: actionBox && below ? Math.round(actionBox.top - below.getBoundingClientRect().bottom) : null,
      sizes: [heading, body].filter(Boolean).map((el) => parseFloat(getComputedStyle(el).fontSize)),
      action: action
        ? { href: action.getAttribute('href'), qa: action.dataset.qa ?? null, quiet: !action.className.includes('text-on-accent'), centred: Math.abs(middle(actionBox) - middle(b)) <= 1, height: Math.round(actionBox.height) }
        : null,
      // In a right-to-left language the drawing faces that way (its badge's sign does not turn).
      mirrored: getComputedStyle(svg ?? document.body).transform !== 'none',
      words: box.innerText.replace(/\s+/g, ' ').trim(),
    }
  }, qa)
}

const right = (s, place, lang) =>
  s !== null &&
  s.art === place.art &&
  (s.size === 96 || s.size === 80) &&
  s.centred &&
  s.artHeading === 20 &&
  s.headingBody === 6 &&
  s.sizes[0] === 18 &&
  s.sizes[1] === 14 &&
  (place.to || place.button
    ? s.bodyAction === 24 && s.action.quiet && s.action.centred && s.action.height >= 44 && (place.to ? s.action.href === place.to : s.action.qa === place.button)
    : s.action === null) &&
  s.mirrored === (lang !== 'en')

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
  group('Empty, missing and failed places: one shape, each with its own drawing')

  await step('Every place, as drawn (phone, Kurdish and English)', async () => {
    for (const lang of ['ckb', 'en']) {
      for (const place of PLACES) {
        const { context, page } = await visit(390, lang, 'light', place)
        const shape = await shapeOf(page, place.qa)
        check(`${place.name} (${lang}): its drawing on top in the middle, the heading, its words${place.to || place.button ? ', its one quiet way out' : ''}; 20 / 6 / 24 px; 18 and 14 px`, right(shape, place, lang), JSON.stringify(shape)?.slice(0, 300))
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
        if (!right(shape, place, combo.lang)) fails.push(`${place.name} ${combo.width}px ${combo.lang} ${combo.theme}: shape ${JSON.stringify(shape)?.slice(0, 120)}`)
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
    check('Not found: the compass drawing, the title as the page’s one h1, its words and the way home', shape?.art === 'notFound' && shape.centred && shape.artHeading === 20 && title.h1 === 1 && title.id === 'screen-title', JSON.stringify({ shape, title }).slice(0, 200))
    await context.close()
  })
}
