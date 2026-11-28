export interface LoggedError {
  source: string
  message: string
  time: number
}

declare global {
  interface Window {
    __qaErrors?: LoggedError[]
  }
}

/**
 * One place for runtime errors. Today it writes to the console; the server-side
 * error log from the specification plugs in here later.
 */
export function logError(source: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  if (import.meta.env.VITE_QA_HOOKS === 'true') {
    window.__qaErrors ??= []
    window.__qaErrors.push({ source, message, time: Date.now() })
  }
  console.error(`[welambot] ${source}:`, error)
}
