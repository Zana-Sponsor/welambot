// One motion style everywhere (src/lib/motion.ts): the press (src/lib/press.ts), the moves, the sheets, the tabs,
// the shapes of what is loading, the short vibration of an important action, and reduced motion.
import { check, dialog, frames, group, openPage, round, settle, step, timing, unexpected, waitClosed, waitOpen } from './qa-lib.mjs'

/** Records each call of navigator.vibrate (a headless browser has nothing to vibrate). */
const RECORD_VIBRATE = () => {
  window.__buzz = []
  Object.defineProperty(Navigator.prototype, 'vibrate', {
    configurable: true,
    value: (pattern) => {
      window.__buzz.push(pattern)
      return true
    },
  })
}

/** A finger on the screen (Chrome's own touch events, so the browser decides what is a tap and what a scroll). */
const finger = (cdp) => ({
  down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
  move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
  up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
})

/** Watches one element: when the pointer went down, and when it first showed pressed. */
const watchPress = (page, selector) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector)
    window.__press = { down: 0, pressed: 0, before: getComputedStyle(el).backgroundColor, ever: false }
    document.addEventListener('pointerdown', () => (window.__press.down ||= performance.now()), { capture: true })
    new MutationObserver(() => {
      if (!el.hasAttribute('data-pressed')) return
      window.__press.ever = true
      window.__press.pressed ||= performance.now()
    }).observe(el, { attributes: true, attributeFilter: ['data-pressed'] })
  }, selector)

const pressNow = (page, selector) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector)
    const style = getComputedStyle(el)
    return { ms: Math.round(window.__press.pressed - window.__press.down), ever: window.__press.ever, scale: style.scale, colour: style.backgroundColor, before: window.__press.before, pressed: el.hasAttribute('data-pressed') }
  }, selector)

export async function motionFlows() {
  group('Motion and the press (one style everywhere)')

  await step('The press: under a finger at once, a slight shrink and its colour; let go, it eases back', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    const cdp = await context.newCDPSession(page)
    const touch = finger(cdp)
    const like = '[data-qa=post-card]:nth-child(1) [data-qa=auto-like]'
    const chip = '[data-qa=home-page-switch]'
    await page.locator(like).waitFor()
    await page.waitForTimeout(300)
    const box = await page.locator(chip).boundingBox()
    await watchPress(page, chip)
    await touch.down(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(200)
    const held = await pressNow(page, chip)
    // Moved off before lifting: a press let go, not a tap.
    await touch.move(box.x + box.width / 2, box.y + box.height / 2 + 40)
    await touch.up()
    await page.waitForTimeout(350)
    const after = await pressNow(page, chip)
    check(
      'A finger on a button: it shows pressed within a tenth of a second (a phone browser’s own :active waits about that long first), shrunk to 0.97 and in its pressed colour',
      held.ms > 0 && held.ms <= 100 && held.scale === '0.97' && held.pressed && held.colour !== held.before,
      JSON.stringify(held),
    )
    check('…let go, it eases back to its size and its colour', after.scale === 'none' && !after.pressed && after.colour === held.before, JSON.stringify(after))
    // A part of a larger surface (a card's action bar, a row of a list): its colour at once, no shrink.
    const likeBox = await page.locator(like).boundingBox()
    await watchPress(page, like)
    await touch.down(likeBox.x + likeBox.width / 2, likeBox.y + likeBox.height / 2)
    await page.waitForTimeout(200)
    const part = await pressNow(page, like)
    await touch.move(likeBox.x + likeBox.width / 2, likeBox.y + likeBox.height / 2 + 40)
    await touch.up()
    check('A card’s action or a row of a list: pressed within a tenth of a second, in its colour only (it stays level with what is around it)', part.ms > 0 && part.ms <= 100 && part.pressed && part.scale === 'none' && part.colour !== part.before, JSON.stringify(part))

    // A finger that scrolls, from a card: nothing gives way.
    const card = '[data-qa=post-card]:nth-child(2) [data-qa=reply-button]'
    const from = await page.locator(card).boundingBox()
    await watchPress(page, card)
    await touch.down(from.x + from.width / 2, from.y + from.height / 2)
    for (let i = 1; i <= 6; i++) await touch.move(from.x + from.width / 2, from.y + from.height / 2 - i * 14)
    await touch.up()
    await page.waitForTimeout(250)
    const scrolled = await pressNow(page, card)
    check('A finger that scrolls from a button or a card presses nothing (no jump as a scroll starts)', !scrolled.ever && scrolled.scale === 'none', JSON.stringify(scrolled))

    // A mouse: at once.
    const bell = '[data-qa=bell]'
    const bellBox = await page.locator(bell).boundingBox()
    await watchPress(page, bell)
    await page.mouse.move(bellBox.x + bellBox.width / 2, bellBox.y + bellBox.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(150)
    const mouse = await pressNow(page, bell)
    await page.mouse.up()
    await waitOpen(page, 'notifications')
    await page.keyboard.press('Escape')
    await waitClosed(page, 'notifications')
    check('Under a mouse it gives way at once (in the same frame)', mouse.ms >= 0 && mouse.ms <= 20 && mouse.scale === '0.97', JSON.stringify(mouse))

    // The browser's own grey flash is gone, and what can be pressed animates only transform and opacity.
    const looks = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('button, a[href], [role=tab], [role=switch]')].filter((el) => el.getClientRects().length > 0)
      const colours = controls.map((el) => getComputedStyle(el).transitionProperty).filter((property) => /color|background|border|shadow|width|height/.test(property))
      return {
        highlight: getComputedStyle(document.documentElement).webkitTapHighlightColor,
        button: getComputedStyle(document.querySelector('[data-qa=auto-like]')).webkitTapHighlightColor,
        controls: controls.length,
        colours: [...new Set(colours)],
      }
    })
    check('No grey flash where a finger taps: the browser’s tap highlight is transparent everywhere', looks.highlight === 'rgba(0, 0, 0, 0)' && looks.button === 'rgba(0, 0, 0, 0)', JSON.stringify(looks))
    check('Everything that can be pressed animates only transform and opacity (its colours change at once)', looks.controls > 10 && looks.colours.length === 0, JSON.stringify(looks))
    const bad = unexpected(log)
    check('The press: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()

    // With reduced motion: the colour answers, nothing shrinks.
    const still = await openPage({ width: 390, route: '/home', session: true, reducedMotion: 'reduce' })
    const stillCdp = await still.context.newCDPSession(still.page)
    await still.page.locator(chip).waitFor()
    const stillBox = await still.page.locator(chip).boundingBox()
    await watchPress(still.page, chip)
    await finger(stillCdp).down(stillBox.x + stillBox.width / 2, stillBox.y + stillBox.height / 2)
    await still.page.waitForTimeout(200)
    const calm = await pressNow(still.page, chip)
    await finger(stillCdp).move(stillBox.x + stillBox.width / 2, stillBox.y + stillBox.height / 2 + 40)
    await finger(stillCdp).up()
    check('With reduced motion a press changes the colour only (nothing shrinks)', calm.pressed && calm.scale === 'none' && calm.colour !== calm.before, JSON.stringify(calm))
    await still.context.close()
  })

  await step('The template form’s tick cards: pressed by their row, the whole card gives way and tints; what a card opens presses nothing', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/templates/new', session: true, waitFor: '[data-qa=template-form]' })
    const cdp = await context.newCDPSession(page)
    const touch = finger(cdp)
    await page.waitForTimeout(500)
    const card = (qa) => page.evaluate((qa) => {
      const el = document.querySelector(`[data-qa=${qa}]`).parentElement
      const style = getComputedStyle(el)
      return { pressed: el.hasAttribute('data-pressed'), scale: style.scale, colour: style.backgroundColor }
    }, qa)
    const before = await card('tag-switch')
    const row = await page.locator('[data-qa=tag-switch]').boundingBox()
    await touch.down(row.x + row.width / 2, row.y + row.height / 2)
    await page.waitForTimeout(200)
    const held = await card('tag-switch')
    // Slid off before lifting: let go, not ticked.
    await touch.move(row.x + row.width / 2, row.y + row.height / 2 + 40)
    await touch.up()
    await page.waitForTimeout(350)
    const after = await card('tag-switch')
    check('A tick card pressed by its row: the whole card shrinks to 0.97 and tints at once; let go, it eases back', held.pressed && held.scale === '0.97' && held.colour !== before.colour && !after.pressed && after.scale === 'none' && after.colour === before.colour, JSON.stringify({ before, held, after }))
    // A ticked card's text box: a tap into it presses nothing.
    await page.click('[data-qa=message-switch]')
    const field = page.locator('[data-qa=message-switch]').locator('xpath=..').locator('textarea, input:not([type=checkbox])').first()
    await field.waitFor()
    await settle(page)
    const box = await field.boundingBox()
    await touch.down(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(200)
    const typing = await card('message-switch')
    await touch.up()
    check('…a tap into what a ticked card opens (its text box) presses nothing', !typing.pressed && typing.scale === 'none', JSON.stringify(typing))
    const bad = unexpected(log)
    check('Tick cards: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('A short vibration for an important action: a post or its likes turned on, a template saved', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true, init: RECORD_VIBRATE })
    const card = (id) => `[data-qa=post-card][data-post="${id}"]`
    await page.locator(card('p1-post-1')).waitFor()
    const buzzes = () => page.evaluate(() => window.__buzz.splice(0))
    await page.click(`${card('p1-post-1')} [data-qa=post-switch]`)
    const off = await buzzes()
    await page.click(`${card('p1-post-1')} [data-qa=post-switch]`)
    const on = await buzzes()
    const like = `${card('p1-post-1')} [data-qa=auto-like]`
    const liked = (await page.getAttribute(like, 'aria-pressed')) === 'true'
    if (liked) await page.click(like)
    await buzzes()
    await page.click(like)
    const likeOn = await buzzes()
    await page.click(`${card('p1-post-2')} [data-qa=reply-button]`)
    await waitOpen(page, 'reply')
    await page.click(`${dialog('reply')} [data-template=t1]`)
    await page.click('[data-qa=reply-save]')
    await waitClosed(page, 'reply')
    const saved = await buzzes()
    check(
      'A short vibration (10–12 ms, where the phone can) when a post or its likes turn on and when a choice is saved; none when something turns off',
      off.length === 0 && JSON.stringify(on) === '[10]' && JSON.stringify(likeOn) === '[10]' && saved.length === 1 && [10, 12].includes(saved[0]),
      JSON.stringify({ off, on, likeOn, saved }),
    )
    const bad = unexpected(log)
    check('Vibration: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Sheets rise on a soft spring, and a swipe down on the handle or the header closes them', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/home', session: true })
    await page.click('[data-qa=reply-button] >> nth=0')
    await waitOpen(page, 'reply')
    const rising = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('[data-qa=reply]'))
      return { duration: s.transitionDuration, curve: s.transitionTimingFunction.slice(0, 7), property: s.transitionProperty }
    })
    check('A sheet rises on a spring (CSS linear(), settled in 420 ms), moving only transform and opacity', rising.duration === '0.42s' && rising.curve === 'linear(' && rising.property === 'translate, opacity', JSON.stringify(rising))
    await page.waitForTimeout(500)
    const top = await page.evaluate(() => Math.round(document.querySelector('[data-qa=reply]').getBoundingClientRect().top))
    // A short swipe on the header: it follows the finger, then springs back.
    // Its title, in the middle of the header (not on a button).
    const header = await page.locator(`${dialog('reply')} [data-grip] h2`).first().boundingBox()
    const x = header.x + header.width / 2
    const y = header.y + header.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 4; i++) await page.mouse.move(x, y + i * 10)
    const following = await page.evaluate(() => Math.round(document.querySelector('[data-qa=reply]').getBoundingClientRect().top))
    await page.waitForTimeout(150)
    await page.mouse.up()
    await page.waitForTimeout(600)
    const back = await page.evaluate(() => ({ top: Math.round(document.querySelector('[data-qa=reply]').getBoundingClientRect().top), state: document.querySelector('[data-qa=reply]').dataset.state }))
    check('A short swipe down on the header: the sheet follows the finger, then springs back into place', following - top >= 30 && back.top === top && back.state === 'open', JSON.stringify({ top, following, back }))
    // A long one closes it.
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + i * 20)
    await page.mouse.up()
    await waitClosed(page, 'reply')
    check('A longer swipe down on the header closes it', true)
    // Shutting: a little faster, on the sheet's curve.
    await page.click('[data-qa=reply-button] >> nth=0')
    await waitOpen(page, 'reply')
    await page.waitForTimeout(450)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('[data-qa=reply]')?.dataset.state === 'closed')
    const shutting = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('[data-qa=reply]'))
      return { duration: s.transitionDuration, curve: s.transitionTimingFunction }
    })
    await waitClosed(page, 'reply')
    check('…and shuts a little faster (220 ms, eased)', shutting.duration === '0.22s' && shutting.curve.startsWith('cubic-bezier('), JSON.stringify(shutting))
    const bad = unexpected(log)
    check('Sheets: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Tabs fade their content (150 ms) and keep the screen: Plans and its history are one screen', async () => {
    const { context, page, log } = await openPage({ width: 390, route: '/plans', session: true })
    await page.locator('[data-qa=plans-screen]').waitFor()
    await page.waitForTimeout(400)
    await page.evaluate(() => {
      document.querySelector('[data-qa=plans-screen]').__kept = true
      window.__layers = 0
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) if (node.classList?.contains('wb-leaving')) window.__layers += 1
      }).observe(document.body, { childList: true })
    })
    const moving = await frames(page, async () => {
      await page.click('[data-qa=plans-tabs] [data-value=history]')
      await page.waitForURL('**/plans/history')
    }, 400)
    const fade = await page.evaluate(() => ({
      kept: document.querySelector('[data-qa=plans-screen]')?.__kept === true,
      layers: window.__layers,
    }))
    await page.click('[data-qa=plans-tabs] [data-value=packages]')
    await page.waitForURL(/\/plans$/)
    const content = await page.evaluate(() =>
      [...document.querySelectorAll('[data-qa=plans-screen] [data-slot=tabs-content]')].flatMap((el) => el.getAnimations().map((a) => ({ ms: a.effect.getTiming().duration, from: a.effect.getKeyframes()[0]?.opacity, to: a.effect.getKeyframes().at(-1)?.opacity }))),
    )
    check('Switching tabs: the content fades in where it stands, 150 ms, opacity only', content.length === 1 && content[0].ms === 150 && content[0].from === '0' && content[0].to === '1', JSON.stringify(content))
    check('…and Plans ↔ History is the same screen: no page slides', fade.kept && fade.layers === 0, JSON.stringify(fade))
    timing('…smoothly', moving.janky <= 1, `p95 ${Math.round(moving.p95)} ms`)
    const bad = unexpected(log)
    check('Tabs: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('A first visit to Plans on a slow line shows the shapes of the packages, then the packages', async () => {
    // A page with no plan running (the packages to choose from), on a slow line.
    const { context, page, log } = await openPage({ width: 390, route: '/plans', session: true, pageId: 'p3', waitFor: '[data-qa=plans-screen]', db: { delay: 2500 } })
    const waiting = await page.evaluate(() => {
      const shapes = document.querySelector('[data-qa=packages-loading]')
      return { shapes: shapes?.querySelectorAll('.wb-bone').length ?? 0, role: shapes?.getAttribute('role') ?? null, rows: document.querySelectorAll('[data-qa=package-option]:not([hidden] *)').length, ring: document.querySelectorAll('[data-qa=plans-screen] [data-qa=screen-loader]').length }
    })
    await page.locator('[data-qa=package-option]').first().waitFor({ state: 'visible', timeout: 8000 })
    const ready = await page.evaluate(() => ({ shapes: document.querySelectorAll('[data-qa=packages-loading]').length, rows: document.querySelectorAll('[data-qa=package-option]').length }))
    check('The packages’ rows, shaped, while the prices come (no blank, no lone ring); then the rows themselves', waiting.shapes >= 12 && waiting.role === 'status' && waiting.rows === 0 && waiting.ring === 0 && ready.shapes === 0 && ready.rows >= 3, JSON.stringify({ waiting, ready }))
    const bad = unexpected(log)
    check('Shapes: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
  })

  await step('Dialogs and menus on a computer fade in quickly (150 ms); with reduced motion tabs still fade', async () => {
    const { context, page, log } = await openPage({ width: 1440, route: '/home', session: true })
    await page.click('[data-qa=bell]')
    await waitOpen(page, 'notifications')
    const menu = await page.evaluate(() => getComputedStyle(document.querySelector('[data-qa=notifications]')).transitionDuration)
    await page.keyboard.press('Escape')
    await waitClosed(page, 'notifications')
    check('A menu under its button fades in over the quick 150 ms', menu === '0.15s', menu)
    const bad = unexpected(log)
    check('Dialogs: no console errors', bad.errors.length === 0, bad.errors.slice(0, 2).join(' | '))
    await context.close()
    const still = await openPage({ width: 390, route: '/plans', session: true, reducedMotion: 'reduce' })
    await still.page.locator('[data-qa=plans-screen]').waitFor()
    await still.page.click('[data-qa=plans-tabs] [data-value=history]')
    await still.page.waitForURL('**/plans/history')
    const faded = await still.page.evaluate(() => [...document.querySelectorAll('[data-slot=tabs-content]')].flatMap((el) => el.getAnimations().map((a) => a.effect.getTiming().duration)))
    check('With reduced motion a tab’s content still fades (a fade is not a move)', faded.length === 1 && faded[0] === 150, JSON.stringify(faded))
    await still.context.close()
  })

  await step('The side menu, a dialog, the reel player and the full-screen form come in softly where they stand and close with a quick fade; nothing slides sideways', async () => {
    // Each frame of a panel for 600 ms from now: how see-through it is, its move and growth, its timing, its edges.
    const sample = (page, qa) =>
      page.evaluate((qa) => {
        window.__panel = []
        const t0 = performance.now()
        const tick = () => {
          const el = document.querySelector(`[role=dialog][data-qa="${qa}"]`)
          if (el) {
            const s = getComputedStyle(el)
            const r = el.getBoundingClientRect()
            window.__panel.push({ t: Math.round(performance.now() - t0), state: el.dataset.state, opacity: Number(s.opacity), translate: s.translate, scale: s.scale, ms: s.transitionDuration, curve: s.transitionTimingFunction, start: Math.round(document.documentElement.dir === 'rtl' ? innerWidth - r.right : r.left) })
          } else window.__panel.push({ t: Math.round(performance.now() - t0), gone: true })
          if (performance.now() - t0 < 600) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, qa)
    const samples = (page) => page.waitForTimeout(650).then(() => page.evaluate(() => window.__panel))
    const shown = (list) => list.filter((x) => !x.gone)
    const opening = (list) => shown(list).filter((x) => x.state === 'open')
    const closing = (list) => shown(list).filter((x) => x.state === 'closed')
    const scaleOf = (x) => (x.scale === 'none' ? 1 : Number(x.scale))
    // Never moved; grown from 0.98 at most, and full size by the end.
    const grew = (list) => {
      const s = shown(list).map(scaleOf)
      return shown(list).every((x) => x.translate === 'none') && s.length > 0 && Math.min(...s) >= 0.98 - 1e-6 && Math.min(...s) < 1 && s.at(-1) === 1
    }
    // A quick fade, speeding up as it goes (lib/motion.ts: 90 ms), where it stands (no move, no shrink), then gone.
    const AWAY = 'cubic-bezier(0.4, 0, 1, 1)'
    const fadedOut = (list) => {
      const c = closing(list)
      return c.length > 0 && c.every((x) => x.ms === '0.09s' && x.curve === AWAY && x.translate === 'none' && x.scale === 'none') && c.at(-1).opacity < c[0].opacity + 1e-6 && list.at(-1)?.gone === true
    }
    const brief = (list) => JSON.stringify(list.filter((_, i) => i % 2 === 0).map((x) => (x.gone ? [x.t, 'gone'] : [x.t, x.state, round(x.opacity, 2), x.translate, x.scale, x.ms, x.start]))).slice(0, 500)

    // The side menu on a phone (Kurdish: on the right).
    const phone = await openPage({ width: 390, route: '/home', session: true })
    await settle(phone.page)
    await sample(phone.page, 'menu')
    await phone.page.click('[data-qa=menu-button]')
    await waitOpen(phone.page, 'menu')
    let list = await samples(phone.page)
    check(
      'The side menu fades in where it stands as it grows a hair from its own edge (200 ms, ease-out): it never slides, and its edge never leaves the screen’s',
      grew(list) && opening(list).every((x) => x.ms === '0.2s' && x.curve === 'cubic-bezier(0, 0, 0.2, 1)') && shown(list).every((x) => x.start === 0),
      brief(list),
    )
    await sample(phone.page, 'menu')
    await phone.page.keyboard.press('Escape')
    await waitClosed(phone.page, 'menu')
    list = await samples(phone.page)
    check('…and closes with a quick fade where it stands (90 ms, no slide, no shrink)', fadedOut(list) && shown(list).every((x) => x.start === 0), brief(list))
    await phone.context.close()

    // A dialog on a computer: a post's reply settings.
    const desk = await openPage({ width: 1440, route: '/home', session: true })
    await settle(desk.page)
    await sample(desk.page, 'reply')
    await desk.page.click('[data-qa=reply-button] >> nth=0')
    await waitOpen(desk.page, 'reply')
    list = await samples(desk.page)
    check('A dialog fades in as it grows a hair into place (150 ms)', grew(list) && opening(list).every((x) => x.ms === '0.15s'), brief(list))
    await sample(desk.page, 'reply')
    await desk.page.keyboard.press('Escape')
    await waitClosed(desk.page, 'reply')
    list = await samples(desk.page)
    check('…and closes with the same quick fade (90 ms, no shrink)', fadedOut(list), brief(list))
    await desk.context.close()

    // The reel player across the whole window.
    const reels = await openPage({ width: 390, route: '/reels', session: true, waitFor: '[data-qa=reels-screen]' })
    await settle(reels.page)
    await sample(reels.page, 'reel')
    await reels.page.click('[data-qa=reel-play] >> nth=0')
    await waitOpen(reels.page, 'reel')
    list = await samples(reels.page)
    check('The reel player fades in as it grows a hair into place (200 ms)', grew(list) && opening(list).every((x) => x.ms === '0.2s'), brief(list))
    await sample(reels.page, 'reel')
    await reels.page.keyboard.press('Escape')
    await waitClosed(reels.page, 'reel')
    list = await samples(reels.page)
    check('…and closes with the quick fade (90 ms, no shrink)', fadedOut(list), brief(list))
    await reels.context.close()

    // The full-screen form: it still rises a little as it opens (unchanged); it closes with the quick fade.
    const form = await openPage({ width: 390, route: '/templates', session: true, waitFor: '[data-qa=templates-screen]' })
    await settle(form.page)
    await form.page.click('[data-qa=template-new]')
    await waitOpen(form.page, 'template-sheet')
    await form.page.waitForTimeout(500)
    await sample(form.page, 'template-sheet')
    await form.page.keyboard.press('Escape')
    await waitClosed(form.page, 'template-sheet')
    list = await samples(form.page)
    check('The full-screen form closes with the quick fade where it stands (90 ms; it no longer sinks)', fadedOut(list), brief(list))
    await form.context.close()
  })
}
