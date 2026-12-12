// Videos and their posters on welambot.com (/media/*), on Cloudflare (wrangler.jsonc).
//
// Cloudflare sends static files whole: a request for part of a file (a Range header) still gets all of it, with
// 200. Safari on an iPhone asks a video for its first bytes before it plays it and gives up when the whole file
// comes back, so /media/* comes here first. The file still comes from the static files, with its headers (those
// in public/_headers included), and when the browser asked for part of it, only that part goes back (206, with
// Content-Range), as Vercel did. Every other address is a static file that never runs this code.

/** @typedef {{ ASSETS: { fetch(request: Request): Promise<Response> } }} Env */

/**
 * The part of a file of `size` bytes that a Range header asks for, as its first and last byte; `null` when the
 * header is not one plain byte range (then the whole file goes back, as the standard allows); 'unsatisfiable' when
 * it starts past the end of the file.
 * @param {string} header
 * @param {number} size
 * @returns {{ start: number, end: number } | 'unsatisfiable' | null}
 */
export function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (match[1] === '' && match[2] === '')) return null
  if (match[1] === '') {
    // The last N bytes.
    const last = Number(match[2])
    return last === 0 || size === 0 ? 'unsatisfiable' : { start: Math.max(0, size - last), end: size - 1 }
  }
  const start = Number(match[1])
  if (start >= size) return 'unsatisfiable'
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  return end < start ? null : { start, end }
}

/**
 * Whether the part asked for may come from the file as it is now. An If-Range header names the version the browser
 * already has part of (its ETag or its date); any other version goes back whole.
 * @param {Request} request
 * @param {Response} response
 */
function sameVersion(request, response) {
  const ifRange = request.headers.get('If-Range')
  if (!ifRange) return true
  if (ifRange.startsWith('W/')) return false
  if (ifRange.startsWith('"')) return ifRange === response.headers.get('ETag')
  return ifRange === response.headers.get('Last-Modified')
}

export default {
  /**
   * @param {Request} request
   * @param {Env} env
   * @returns {Promise<Response>}
   */
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request)
    // Not changed: 304 (the browser's copy is current), a missing file, anything but GET or HEAD.
    if (response.status !== 200 || (request.method !== 'GET' && request.method !== 'HEAD')) return response
    const headers = new Headers(response.headers)
    headers.set('Accept-Ranges', 'bytes')
    const range = request.headers.get('Range')
    if (request.method === 'HEAD' || !range || headers.has('Content-Encoding') || !sameVersion(request, response)) {
      return new Response(response.body, { status: 200, headers })
    }
    const file = await response.arrayBuffer()
    const part = byteRange(range, file.byteLength)
    if (part === null) return new Response(file, { status: 200, headers })
    headers.delete('Content-Length')
    if (part === 'unsatisfiable') {
      headers.set('Content-Range', `bytes */${file.byteLength}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set('Content-Range', `bytes ${part.start}-${part.end}/${file.byteLength}`)
    headers.set('Content-Length', String(part.end - part.start + 1))
    // Cloudflare leaves the cache header off a file asked for in parts; the browser checks it again on each visit,
    // as it does for the whole file (and as on Vercel).
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
    return new Response(file.slice(part.start, part.end + 1), { status: 206, headers })
  },
}
