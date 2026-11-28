/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" only in the QA build (npm run build:qa), which turns on the test hooks in src/lib/qa.ts. */
  readonly VITE_QA_HOOKS?: string
  /** "true" for a static preview served from a sub-folder: public files load relative to index.html. */
  readonly VITE_RELATIVE_BASE?: string
}
