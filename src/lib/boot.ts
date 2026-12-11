/*
 * The start-up sign (index.html, #wb-boot): over the window while the app's code downloads, and for as long as
 * the app's first screen is itself still waiting (live: until the server has said who is signed in; or a
 * screen's code on a slow line), so there is only ever one loading sign. Then it fades away over what the app
 * shows. One that never became visible (a quick start: it shows only after 350 ms) simply goes.
 */

import { MOTION } from './motion'

let wanted = false
let holds = 0

/** Whether the start-up sign is still over the window. */
export const bootActive = (): boolean => document.getElementById('wb-boot') !== null

function finish(): void {
  const boot = document.getElementById('wb-boot')
  if (!boot) return
  boot.id = ''
  const opacity = Number.parseFloat(getComputedStyle(boot).opacity)
  if (!(opacity > 0.01) || typeof boot.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    boot.remove()
    return
  }
  // From where its own appearance had got to; nothing under it is blocked meanwhile.
  boot.style.animation = 'none'
  boot.style.pointerEvents = 'none'
  boot.removeAttribute('role')
  const remove = () => boot.remove()
  boot.animate([{ opacity }, { opacity: 0 }], { duration: MOTION.loaded.ms, easing: MOTION.loaded.easing, fill: 'forwards' }).finished.then(remove, remove)
}

/** The app is up: the start-up sign fades away, unless the first screen still waits under it (holdBoot). */
export function bootDone(): void {
  wanted = true
  if (holds === 0) finish()
}

/** The app's first screen is still waiting: the start-up sign stays until the returned function is called. */
export function holdBoot(): () => void {
  holds += 1
  let held = true
  return () => {
    if (!held) return
    held = false
    holds -= 1
    if (holds === 0 && wanted) finish()
  }
}
