import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // The production build works on Welambot's server; every other one (QA, development) keeps the demo in
  // the browser. A constant, so each build leaves out the other half (src/data/store.ts).
  define: { __LIVE__: JSON.stringify(mode === 'production') },
  build: {
    target: 'es2022',
    sourcemap: false,
    // One small bundle, so most screens open without waiting for a download. The exceptions load when
    // opened: the legal texts, the admin console and Plans (src/shell/AppShell.tsx).
    modulePreload: { polyfill: false },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
}))
