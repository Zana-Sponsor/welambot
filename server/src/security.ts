import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

/*
 * Passwords, session tokens and ids.
 *
 * Passwords are hashed with scrypt (OWASP's settings: N = 2^17, r = 8, p = 1), each with its own random salt.
 * The hash records its settings, so they can be raised later and old hashes still check. At most a few
 * hashes run at once: each takes about 128 MB for a moment.
 */

export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 256
/** log2 of scrypt's N. Tests use less to stay quick; the server never goes below 15. */
export const DEFAULT_PASSWORD_COST = 17

const KEY_LENGTH = 64
const SALT_LENGTH = 16

/** Lets `limit` jobs run at once; the rest wait their turn. */
/** The gate's line is full: the request is turned away at once (the API answers 503, try again shortly). */
export class BusyError extends Error {}

export class Gate {
  readonly limit: number
  /** How many may wait for a turn; more are turned away, so a flood cannot make everyone wait forever. */
  readonly maxWaiting: number
  private running = 0
  private readonly waiting: Array<() => void> = []

  constructor(limit: number, maxWaiting = Infinity) {
    this.limit = limit
    this.maxWaiting = maxWaiting
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running < this.limit) this.running += 1
    else {
      if (this.waiting.length >= this.maxWaiting) throw new BusyError('busy')
      // The finishing job hands its turn straight to the next in line (running stays the same).
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    }
    try {
      return await job()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running -= 1
    }
  }

  get queued(): number {
    return this.waiting.length
  }
}

/**
 * Password hashing (scrypt, 128 MiB and a few hundred milliseconds of one core each): four at a time,
 * thirty-two more in line at most (about three seconds of waiting).
 */
const hashing = new Gate(4, 32)

function derive(password: string, salt: Buffer, cost: number, r: number, p: number): Promise<Buffer> {
  const N = 2 ** cost
  return hashing.run(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(password.normalize('NFC'), salt, KEY_LENGTH, { N, r, p, maxmem: 128 * N * r * 2 }, (error, key) => (error ? reject(error) : resolve(key)))
      }),
  )
}

/** `scrypt$<cost>$<r>$<p>$<salt>$<hash>`, salt and hash in base64url. */
export async function hashPassword(password: string, cost = DEFAULT_PASSWORD_COST): Promise<string> {
  const salt = randomBytes(SALT_LENGTH)
  const key = await derive(password, salt, cost, 8, 1)
  return ['scrypt', cost, 8, 1, salt.toString('base64url'), key.toString('base64url')].join('$')
}

interface ParsedHash {
  cost: number
  r: number
  p: number
  salt: Buffer
  key: Buffer
}

function parseHash(stored: string): ParsedHash | null {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null
  const [cost, r, p] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  if (![cost, r, p].every(Number.isInteger) || cost < 10 || cost > 18 || r < 1 || r > 32 || p < 1 || p > 4) return null
  const salt = Buffer.from(parts[4] ?? '', 'base64url')
  const key = Buffer.from(parts[5] ?? '', 'base64url')
  if (salt.length < SALT_LENGTH || key.length !== KEY_LENGTH) return null
  return { cost, r, p, salt, key }
}

/** Whether the password matches; false for a hash this code cannot read. Takes as long either way. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored)
  if (!parsed) return false
  const key = await derive(password, parsed.salt, parsed.cost, parsed.r, parsed.p)
  return timingSafeEqual(key, parsed.key)
}

/** Whether a hash was made with weaker settings than today's, so it should be made again at the next sign-in. */
export function needsRehash(stored: string, cost = DEFAULT_PASSWORD_COST): boolean {
  const parsed = parseHash(stored)
  return !parsed || parsed.cost < cost || parsed.r !== 8 || parsed.p !== 1
}

/**
 * Checked for a sign-in to an account that does not exist or has no password, so a wrong e-mail takes as
 * long as a wrong password and the answer does not tell which accounts exist.
 */
const dummyHashes = new Map<number, Promise<string>>()
export function dummyHash(cost = DEFAULT_PASSWORD_COST): Promise<string> {
  let hash = dummyHashes.get(cost)
  if (!hash) {
    hash = hashPassword(randomBytes(24).toString('base64url'), cost)
    dummyHashes.set(cost, hash)
  }
  return hash
}

/** Why a new password cannot be used, or null when it can. */
export function passwordProblem(password: string, email: string | null): string | null {
  if (password.length < PASSWORD_MIN) return 'password_too_short'
  if (password.length > PASSWORD_MAX) return 'password_too_long'
  const lower = password.toLowerCase()
  if (email && (lower === email || lower === email.split('@')[0])) return 'password_is_email'
  if (new Set(password).size < 5) return 'password_too_simple'
  return null
}

/** A random token for the session cookie (256 bits). */
export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

/** How a token is stored and looked up: its SHA-256, so a copy of the database holds no usable tokens. */
export function tokenId(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** A random id with a readable prefix, e.g. `usr_3f9c…`. */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString('hex')}`
}

/** A buyer's order's code: 6 letters and digits that cannot be taken for one another (no 0/O, no 1/I). */
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const ORDER_CODE = /^[2-9A-HJ-NP-Z]{6}$/
export function newOrderCode(): string {
  let code = ''
  for (let index = 0; index < 6; index++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return code
}

/** Compares two strings in constant time (for secrets). */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/

/** The e-mail in the form it is stored (trimmed, lower case), or null if it does not look like one. */
export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && EMAIL.test(email) ? email : null
}
