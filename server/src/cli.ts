import { type Config, loadConfig } from './config.ts'
import { checkFastpayKeys } from './fastpay.ts'
import { createLogger } from './log.ts'
import { connectMongo } from './mongo.ts'
import { hashPassword, newId, normaliseEmail, passwordProblem } from './security.ts'
import type { Store } from './store.ts'

/*
 * Commands the deploy runs inside the API container:
 *
 *   ensure-admin           e-mail and password on stdin (JSON): makes sure that account exists as an active super
 *                          admin. Creates it with that password the first time; later it never changes the
 *                          password (the admin may have changed it in the panel).
 *   reset-admin-password   e-mail and password on stdin (JSON): sets that super admin's password and signs it out
 *                          everywhere.
 *   check                  answers whether the database is up, with counts.
 *   fastpay-check          whether FastPay takes the store's keys (FASTPAY_ in .env): asks it about an order
 *                          that cannot exist (a validation; nothing is paid or changed) and says what it answered.
 *
 * Secrets come on stdin as JSON, never as arguments (arguments show in process lists). Nothing secret is
 * printed.
 */

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * The e-mail and password, sent as JSON on stdin ({"email": ..., "password": ...}), so any character in
 * the password arrives as it is. A line break pasted at the end of a secret is dropped; nothing else is.
 */
async function credentials(): Promise<{ email: string; password: string }> {
  let input: { email?: unknown; password?: unknown }
  try {
    input = JSON.parse(await readStdin()) as { email?: unknown; password?: unknown }
  } catch {
    throw new Error('expected {"email": ..., "password": ...} on stdin')
  }
  const email = normaliseEmail(input.email)
  if (!email) throw new Error('ADMIN_EMAIL is not a valid e-mail address')
  const password = typeof input.password === 'string' ? input.password.replace(/[\r\n]+$/, '') : ''
  if (!password) throw new Error('ADMIN_PASSWORD is empty (check the secret is a repository secret with that exact name)')
  const problem = passwordProblem(password, email)
  if (problem === 'password_too_short') throw new Error('ADMIN_PASSWORD has fewer than 12 characters')
  if (problem) throw new Error(`ADMIN_PASSWORD cannot be used: ${problem.replaceAll('_', ' ')}`)
  return { email, password }
}

async function ensureAdmin(store: Store, cost: number): Promise<string> {
  const { email, password } = await credentials()
  const now = new Date()
  const existing = await store.findUserByEmail(email)
  if (!existing) {
    const id = newId('usr')
    await store.createUser({
      id,
      email,
      name: 'Super admin',
      role: 'super_admin',
      status: 'active',
      passwordHash: await hashPassword(password, cost),
      facebookId: null,
      phone: null,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    })
    await store.addAudit({ id: newId('aud'), at: now, actorId: null, action: 'admin.created', target: id, ip: null, details: { by: 'deploy' } })
    return 'super admin created'
  }
  if (existing.role === 'super_admin' && existing.status === 'active') return 'super admin already set up'
  await store.updateUser(existing.id, { role: 'super_admin', status: 'active' }, now)
  await store.deleteUserSessions(existing.id)
  await store.addAudit({ id: newId('aud'), at: now, actorId: null, action: 'admin.restored', target: existing.id, ip: null, details: { by: 'deploy' } })
  return 'super admin role restored'
}

async function resetAdminPassword(store: Store, cost: number): Promise<string> {
  const { email, password } = await credentials()
  const now = new Date()
  const user = await store.findUserByEmail(email)
  if (!user || user.role !== 'super_admin') throw new Error('no super admin with ADMIN_EMAIL; run a deploy first')
  await store.updateUser(user.id, { passwordHash: await hashPassword(password, cost), status: 'active' }, now)
  const ended = await store.deleteUserSessions(user.id)
  await store.addAudit({ id: newId('aud'), at: now, actorId: null, action: 'admin.password_reset', target: user.id, ip: null, details: { by: 'ops', sessionsEnded: ended } })
  return `password reset; ${ended} session(s) ended`
}

async function check(store: Store): Promise<string> {
  const up = await store.ping()
  const packages = await store.listPackages()
  const admins = await store.countActiveSuperAdmins()
  return `database ${up ? 'up' : 'DOWN'}; ${packages.length} packages; ${admins} active super admin(s)`
}

/**
 * FastPay's answer about an order that cannot exist, with the store's keys: "not found" (404) means FastPay
 * took the keys and looked; a refusal of the keys is an error, with FastPay's words. The keys are never printed.
 */
async function fastpayCheck(config: Config): Promise<string> {
  if (!config.fastpay) return 'fastpay: off (no keys in .env)'
  const answer = await checkFastpayKeys(config.fastpay)
  const words = `${answer.code} "${answer.said || 'no message'}"`
  const refunds = `refunds of page payments ${config.fastpay.refundKey ? 'on' : 'off (no FASTPAY_REFUND_SECRET_KEY)'}`
  const app = answer.app.ok ? 'the app (QR API) took them too' : `the app (QR API) answered ${answer.app.code} "${answer.app.said || 'no message'}"`
  if (answer.ok) return `fastpay (${config.fastpay.environment}): FastPay took the keys (asked about an order that does not exist: ${words}); ${app}; ${refunds}`
  throw new Error(`fastpay (${config.fastpay.environment}): FastPay answered ${words}`)
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? ''
  const config = loadConfig()
  // FastPay's check needs no database.
  if (command === 'fastpay-check') {
    process.stdout.write(`${await fastpayCheck(config)}\n`)
    return
  }
  const log = createLogger({ service: 'cli' }, (line) => process.stderr.write(`${line}\n`))
  const store = await connectMongo(config.mongoUrl, log, 'welambot-cli')
  try {
    let result: string
    if (command === 'ensure-admin') result = await ensureAdmin(store, config.passwordCost)
    else if (command === 'reset-admin-password') result = await resetAdminPassword(store, config.passwordCost)
    else if (command === 'check') result = await check(store)
    else throw new Error(`unknown command "${command}" (ensure-admin, reset-admin-password, check, fastpay-check)`)
    process.stdout.write(`${result}\n`)
  } finally {
    await store.close()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
