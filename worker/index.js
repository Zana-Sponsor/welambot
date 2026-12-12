// The only addresses on welambot.com that run code before Cloudflare's static files (wrangler.jsonc,
// run_worker_first): videos (/media/*) and the admin console (/admin). Every other address is a static file.
import media from './media.js'

// The admin console stays out of search engines. Its addresses have no file of their own (index.html is sent for
// them), and Cloudflare's _headers rules for a path only reach the files themselves, so the header is added here.
export const ADMIN_ROBOTS = 'noindex, nofollow'

/** @param {string} pathname */
export const isAdminPath = (pathname) => pathname === '/admin' || pathname.startsWith('/admin/')

export default {
  /**
   * @param {Request} request
   * @param {import('./media.js').Env} env
   * @returns {Promise<Response>}
   */
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/media/')) return media.fetch(request, env)
    const response = await env.ASSETS.fetch(request)
    if (!isAdminPath(pathname)) return response
    const headers = new Headers(response.headers)
    headers.set('X-Robots-Tag', ADMIN_ROBOTS)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  },
}
