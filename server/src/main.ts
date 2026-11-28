import { createServer } from 'node:http'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createLogger } from './log.ts'
import { connectMongo } from './mongo.ts'

/* Starts the API: settings, database, HTTP server; stops cleanly when Docker asks (SIGTERM). */

const log = createLogger({ service: 'api' })

async function main(): Promise<void> {
  const config = loadConfig()
  const store = await connectMongo(config.mongoUrl, log, 'welambot-api')
  const app = createApp({ store, config, log: log.child({ release: config.release }) })

  const server = createServer({ maxHeaderSize: 16 * 1024 }, app.handle)
  // Slow or idle clients cannot hold connections open (Caddy in front keeps its own limits too).
  server.requestTimeout = 15_000
  server.headersTimeout = 10_000
  server.keepAliveTimeout = 65_000
  server.maxRequestsPerSocket = 1000

  await new Promise<void>((resolve) => server.listen(config.port, '0.0.0.0', resolve))
  log.info('api.started', { port: config.port, release: config.release })

  let stopping = false
  const stop = (signal: string) => {
    if (stopping) return
    stopping = true
    log.info('api.stopping', { signal })
    // Finish the requests in flight, then close the database; give up after 10 seconds.
    setTimeout(() => process.exit(1), 10_000).unref()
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
