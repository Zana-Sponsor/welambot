import { createServer } from 'node:http'
import { createApp } from './app.ts'
import { facebookReady, loadConfig } from './config.ts'
import { createLogger } from './log.ts'
import { connectMongo } from './mongo.ts'

/* Starts the API: settings, database, HTTP server; stops cleanly when Docker asks (SIGTERM). */

const log = createLogger({ service: 'api' })
/** How often ended plans are looked for. */
const SWEEP_EVERY_MS = 5 * 60 * 1000

async function main(): Promise<void> {
  const config = loadConfig()
  const store = await connectMongo(config.mongoUrl, log, 'welambot-api')
  const app = createApp({ store, config, log: log.child({ release: config.release }) })

  const server = createServer({ maxHeaderSize: 16 * 1024 }, app.handle)
  // Slow or idle clients cannot hold connections open (Caddy in front keeps its own limits too). A request's
  // whole body may take up to a minute (a 2-minute voice recording from a phone on a slow line): Caddy's
  // `read_body 60s` is the cap, this is the backstop a little behind it.
  server.requestTimeout = 70_000
  server.headersTimeout = 10_000
  server.keepAliveTimeout = 65_000
  server.maxRequestsPerSocket = 1000

  await new Promise<void>((resolve) => server.listen(config.port, '0.0.0.0', resolve))
  log.info('api.started', { port: config.port, release: config.release, facebook: facebookReady(config.facebook), fastpay: config.fastpay?.environment ?? 'off' })

  if (facebookReady(config.facebook)) {
    // Comments a restart interrupted are answered now; then Facebook is told (again) where to send them. It
    // checks the address straight away, so this waits until the server answers.
    app.replier
      .resume()
      .then((jobs) => jobs && log.info('replies.resumed', { jobs }))
      .catch((error: unknown) => log.error('replies.resume_failed', { error }))
    setTimeout(() => {
      app.facebook
        .subscribeApp()
        .then((result) =>
          result.ok && !result.error
            ? log.info('facebook.webhook_subscribed', { pageMessages: result.pageMessages, instagram: result.instagram })
            : log.warn('facebook.webhook_not_subscribed', { ok: result.ok, pageMessages: result.pageMessages, instagram: result.instagram, error: result.error }),
        )
        // Pages and Instagram accounts connected before cards' buttons (messaging_postbacks) are asked for them too.
        .then(() => app.facebook.resubscribePages())
        .then((pages) => pages && log.info('facebook.pages_resubscribed', { pages }))
        .catch((error: unknown) => log.error('facebook.webhook_failed', { error }))
    }, 5000).unref()
  } else {
    log.warn('facebook.off', { appSecret: Boolean(config.facebook.appSecret), tokenKey: Boolean(config.facebook.tokenKey) })
  }

  // Plans that ended: their posts switched off and their owners told, soon after (whether or not Facebook is set).
  const sweep = () => {
    app.sweep
      .run()
      .then((result) => (result.closed || result.reminded || result.media) && log.info('plans.closed', { ...result }))
      .catch((error: unknown) => log.error('plans.sweep_failed', { error }))
  }
  setTimeout(sweep, 30_000).unref()
  setInterval(sweep, SWEEP_EVERY_MS).unref()

  // The weekly offer to pages with no plan running: looked at as often as the plans, sent on Sundays (weekly-offers.ts).
  const offers = () => {
    app.weekly
      .run()
      .then((result) => result.sent && log.info('offers.weekly_sent', { ...result }))
      .catch((error: unknown) => log.error('offers.weekly_failed', { error }))
  }
  setTimeout(offers, 45_000).unref()
  setInterval(offers, SWEEP_EVERY_MS).unref()

  // Payments with FastPay the customer never came back from (paid in the app, say): checked with FastPay every
  // 2 minutes while the order was tried in the last half hour, then every hour for a day.
  const checkPayments = (since: number) => () => {
    app.payments
      .sync(new Date(Date.now() - since))
      .then((paid) => paid && log.info('fastpay.synced', { paid }))
      .catch((error: unknown) => log.error('fastpay.sync_failed', { error }))
  }
  if (config.fastpay) {
    setInterval(checkPayments(30 * 60_000), 2 * 60_000).unref()
    setInterval(checkPayments(24 * 60 * 60_000), 60 * 60_000).unref()
  }

  let stopping = false
  const stop = (signal: string) => {
    if (stopping) return
    stopping = true
    log.info('api.stopping', { signal })
    // Finish the requests in flight, then close the database; give up after 10 seconds.
    setTimeout(() => process.exit(1), 10_000).unref()
    // Replies in progress stay pending in the database and are picked up by the next start; the apps' streams
    // end now (each app opens its next one on the new process).
    app.replier.stop()
    app.live.stop()
    server.close(() => {
      store
        .close()
        .catch((error: unknown) => log.error('db.close_failed', { error }))
        .finally(() => process.exit(0))
    })
    server.closeIdleConnections()
  }
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.on('SIGINT', () => stop('SIGINT'))
}

process.on('unhandledRejection', (error) => log.error('unhandled_rejection', { error }))
process.on('uncaughtException', (error) => {
  // Something is broken in a way we did not plan for: say so and stop; Docker starts a fresh process.
  log.error('uncaught_exception', { error })
  process.exit(1)
})

main().catch((error: unknown) => {
  log.error('api.failed_to_start', { error })
  process.exit(1)
})
