/**
 * A focus that is moved a frame later (once the screen has been redrawn) must not take a person away from
 * something they have already gone on to: a key typed in another field would land where they did not choose to be.
 * `from` is what had the focus when the tap was made; the person is still where they were when it still has it, or
 * when nothing in particular has (its button went away with the change).
 */
export function notGoneElsewhere(from: Element | null): boolean {
  const now = document.activeElement
  return now === from || now === null || now === document.body || now === document.documentElement
}
