/*
 * Welambot's service worker, for notifications only: it shows what the server sends about a page's plan (it is
 * active, it ends in 5 days, it has ended; worded on the server in the app's language), and a tap opens that
 * page's screen. It does nothing else: no requests pass through it and nothing is cached here.
 */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  // Every push is shown (browsers require it): a message that could not be read says the app's name.
  event.waitUntil(
    self.registration.showNotification(typeof data.title === 'string' && data.title ? data.title : 'Welambot', {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/brand/welambot-icon-192.png',
      badge: '/brand/welambot-badge-96.png',
      dir: data.dir === 'ltr' || data.dir === 'rtl' ? data.dir : 'auto',
      lang: typeof data.lang === 'string' ? data.lang : '',
      // A newer word about the same page's plan takes the older one's place, and still alerts.
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      renotify: typeof data.tag === 'string',
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/home', page: typeof data.page === 'string' ? data.page : null },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { url = '/home', page = null } = event.notification.data || {}
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
      // The app is open: it goes there itself (no reload). It is not: it opens there, on that page.
      if (open) {
        open.postMessage({ type: 'welambot:open', url, page })
        return open.focus()
      }
      const target = new URL(url, self.location.origin)
      if (page) target.searchParams.set('page', page)
      return self.clients.openWindow(target.href)
    })(),
  )
})
