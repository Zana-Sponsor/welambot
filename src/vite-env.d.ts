/// <reference types="vite/client" />

/**
 * True in the production build only (vite.config.ts): the app works on Welambot's server. Every other
 * build keeps the demo in the browser. A constant, so each build leaves out the other half.
 */
declare const __LIVE__: boolean

interface ImportMetaEnv {
  /** "true" only in the QA build (npm run build:qa), which turns on the test hooks in src/lib/qa.ts. */
  readonly VITE_QA_HOOKS?: string
  /** "true" for a static preview served from a sub-folder: public files load relative to index.html. */
  readonly VITE_RELATIVE_BASE?: string
}
