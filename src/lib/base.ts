/**
 * Where the files in public/ are served from: '/' on the real site, or the folder of
 * index.html when the build is opened as a static preview. Read once, before any routing.
 */
export const BASE: string =
  import.meta.env.VITE_RELATIVE_BASE === 'true'
    ? window.location.pathname.slice(0, window.location.pathname.lastIndexOf('/') + 1)
    : '/'

export const asset = (path: string): string => `${BASE}${path.replace(/^\//, '')}`
