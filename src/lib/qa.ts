/**
 * Test hooks for the automated QA run. They only work in builds made with
 * VITE_QA_HOOKS=true, so a normal production build ignores them.
 */
export function qaEnabled(): boolean {
  return import.meta.env.VITE_QA_HOOKS === 'true'
}

/** Reads a query flag (such as ?qa=crash) in QA builds only. */
export function qaParam(name: string): string | null {
  if (!qaEnabled()) return null
  return new URLSearchParams(window.location.search).get(name)
}
