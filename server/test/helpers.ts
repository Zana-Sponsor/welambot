import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type App, createApp } from '../src/app.ts'
import type { Graph } from '../src/graph.ts'
import type { Fastpay } from '../src/fastpay.ts'
import type { PushPost } from '../src/push.ts'
import type { Config, FacebookConfig } from '../src/config.ts'
import { silentLogger } from '../src/log.ts'
import { startingPackages } from '../src/packages.ts'
import { hashPassword, newId } from '../src/security.ts'
import { MemoryStore } from '../src/store.ts'
import type { Role, User } from '../src/types.ts'

export const SITE = 'https://welambot.com'

/** Facebook as it is before its secrets are set. */
export const FACEBOOK_OFF: FacebookConfig = {
  appId: '1873196597026505',
  appSecret: '',
  configId: '',
  igConfigId: '',
  graphVersion: 'v27.0',
  siteUrl: SITE,
  apiUrl: 'https://api.welambot.com',
  tokenKey: null,
}
export const COST = 10

/** A clock the tests can move forward. */
export class Clock {
  time: number
  constructor(start = Date.parse('2026-11-28T10:00:00Z')) {
    this.time = start
  }
  now = (): Date => new Date(this.time)
  advance(ms: number): void {
    this.time += ms
  }
}

export interface Running {
  store: MemoryStore
  clock: Clock
  base: string
  app: App
  close(): Promise<void>
}

export interface StartOptions {
  /** Facebook settings over the "off" ones (an app secret and a token key turn it on). */
  facebook?: Partial<FacebookConfig>
  graph?: Graph | null
  random?: () => number
  /** Where the backup helper's requests and report live (a temporary folder in the tests); none: off. */
  opsDir?: string | null
  /** FastPay as the tests stand it in (fake-fastpay.ts); none: paying online is off. */
  fastpay?: Fastpay | null
  /** The push services as the tests stand them in; none: whatever is sent is answered 201 and dropped. */
  pushPost?: PushPost
}

export async function startApp(options: StartOptions = {}): Promise<Running> {
  const clock = new Clock()
  const store = new MemoryStore(startingPackages(clock.now()))
  const config: Config = {
    port: 0,
    mongoUrl: 'mongodb://unused',
    corsOrigins: [SITE, 'https://www.welambot.com'],
    trustProxy: false,
    cookieSecure: false,
    release: 'test',
    passwordCost: COST,
    facebook: { ...FACEBOOK_OFF, ...options.facebook },
    opsDir: options.opsDir ?? null,
    fastpay: null,
  }
  const app = createApp({
    store,
    config,
    log: silentLogger,
    now: clock.now,
    graph: options.graph ?? null,
    random: options.random,
    fastpay: options.fastpay ?? null,
    pushPost: options.pushPost ?? (async () => ({ status: 201 })),
  })
  const server = createServer(app.handle)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    store,
    clock,
    base: `http://127.0.0.1:${port}`,
    app,
    close: () =>
      new Promise<void>((resolve) => {
        app.replier.stop()
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export async function addUser(store: MemoryStore, { email, password, role = 'user', name = 'Test' }: { email: string; password?: string; role?: Role; name?: string }): Promise<User> {
  const now = new Date('2026-11-01T00:00:00Z')
  const user: User = {
    id: newId('usr'),
    email,
    name,
    role,
    status: 'active',
    passwordHash: password ? await hashPassword(password, COST) : null,
    facebookId: null,
    phone: null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  }
  await store.createUser(user)
  return user
}

export interface Answer {
  status: number
  headers: Headers
  // Answers are read loosely in tests (each test checks the fields it cares about).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
  cookies: string[]
}

export async function call(
  base: string,
  method: string,
  path: string,
  options: { body?: unknown; rawBody?: string; contentType?: string; cookie?: string; origin?: string | null; headers?: Record<string, string> } = {},
): Promise<Answer> {
  const headers: Record<string, string> = { ...options.headers }
  const origin = options.origin === undefined ? SITE : options.origin
  if (origin) headers.origin = origin
  if (options.cookie) headers.cookie = options.cookie
  let body: string | undefined
  if (options.rawBody !== undefined) body = options.rawBody
  else if (options.body !== undefined) body = JSON.stringify(options.body)
  if (body !== undefined) headers['content-type'] = options.contentType ?? 'application/json'
  // Redirects are answers to check (the sign-in's, the picture's), not followed.
  const response = await fetch(base + path, { method, headers, redirect: 'manual', ...(body !== undefined ? { body } : {}) })
  const text = await response.text()
  const json = response.headers.get('content-type')?.includes('json') ?? false
  return { status: response.status, headers: response.headers, body: text && json ? JSON.parse(text) : text ? text : null, cookies: response.headers.getSetCookie() }
}

/** The `name=value` part of the session cookie in a reply, for the next request. */
export function sessionFrom(answer: Answer): string {
  const cookie = answer.cookies.find((line) => line.startsWith('wb_session='))
  if (!cookie) throw new Error('no session cookie')
  return cookie.split(';')[0] ?? ''
}

export async function signIn(base: string, email: string, password: string): Promise<string> {
  const answer = await call(base, 'POST', '/v1/auth/login', { body: { email, password } })
  if (answer.status !== 200) throw new Error(`sign-in failed: ${answer.status} ${JSON.stringify(answer.body)}`)
  return sessionFrom(answer)
}

/** Reads a stream's events (name and data) as they come, until `until` has seen what it waits for or time is up. */
export async function readEvents(response: Response, until: (events: { event: string; id: string | null; data: string }[]) => boolean, ms = 3000) {
  const events: { event: string; id: string | null; data: string }[] = []
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const deadline = Date.now() + ms
  try {
    while (Date.now() < deadline && !until(events)) {
      const chunk = await Promise.race([reader.read(), new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(1, deadline - Date.now())))])
      if (chunk === null || chunk.done) break
      buffer += decoder.decode(chunk.value, { stream: true })
      let end
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const field = (name: string) => block.split('\n').find((line) => line.startsWith(`${name}:`))?.slice(name.length + 1).trim() ?? null
        if (field('event')) events.push({ event: field('event') as string, id: field('id'), data: field('data') ?? '' })
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return events
}
