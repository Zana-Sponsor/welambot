import { loadConfig } from './config.ts'
import { createLogger } from './log.ts'
import { connectMongo } from './mongo.ts'
import { hashPassword, newId, normaliseEmail, passwordProblem } from './security.ts'
import type { Store } from './store.ts'

/*
 * Commands the deploy runs inside the API container:
 *
 *   ensure-admin           e-mail and password on stdin: makes sure that account exists as an active super
 *                          admin. Creates it with that password the first time; later it never changes the
 *                          password (the admin may have changed it in the panel).
 *   reset-admin-password   e-mail and password on stdin: sets that super admin's password and signs it out
 *                          everywhere.
 *   check                  answers whether the database is up, with counts.
 *
 * Secrets come on stdin, never as arguments (arguments show in process lists). Nothing secret is printed.
 */

async function readStdinLines(): Promise<string[]> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8').split('\n').map((line) => line.replace(/\r$/, ''))
}

async function credentials(): Promise<{ email: string; password: string }> {
  const [emailLine = '', password = ''] = await readStdinLines()
  const email = normaliseEmail(emailLine)
  if (!email) throw new Error('ADMIN_EMAIL is not a valid e-mail address')
  const problem = passwordProblem(password, email)
  if (problem) throw new Error(`ADMIN_PASSWORD cannot be used: ${problem.replaceAll('_', ' ')} (at least 12 characters, not just the e-mail)`)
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

async function main(): Promise<void> {
  const command = process.argv[2] ?? ''
  const config = loadConfig()
  const log = createLogger({ service: 'cli' }, (line) => process.stderr.write(`${line}\n`))
  const store = await connectMongo(config.mongoUrl, log, 'welambot-cli')
  try {
    let result: string
    if (command === 'ensure-admin') result = await ensureAdmin(store, config.passwordCost)
    else if (command === 'reset-admin-password') result = await resetAdminPassword(store, config.passwordCost)
    else if (command === 'check') result = await check(store)
    else throw new Error(`unknown command "${command}" (ensure-admin, reset-admin-password, check)`)
    process.stdout.write(`${result}\n`)
  } finally {
    await store.close()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
