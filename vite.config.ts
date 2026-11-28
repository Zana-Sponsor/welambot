import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // One small bundle, so every screen opens without waiting for a download. The one exception is the
    // legal texts (three languages, long, rarely read): their screen loads when opened (src/shell/AppShell.tsx).
    modulePreload: { polyfill: false },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
})
