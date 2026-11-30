import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { addUser, call, type Running, signIn, startApp } from './helpers.ts'

const ADMIN = { email: 'admin@welambot.com', password: 'Strong-admin-pass-2026' }
const CUSTOMER = { email: 'customer@example.com', password: 'Customer-pass-2026!' }

let app: Running
let admin: string
let adminId: string
let ops: string

/** What the server's helper (deploy/bin/ops.py) reports. */
function report(state: Record<string, unknown>) {
  writeFileSync(path.join(ops, 'state', 'state.json'), JSON.stringify(state))
}
const requests = () =>
  readdirSync(path.join(ops, 'requests'))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ name, ...JSON.parse(readFileSync(path.join(ops, 'requests', name), 'utf8')) }))

const STATE = {
  version: 1,
  updatedAt: '2026-11-28T09:59:00.000Z',
  bootedAt: '2026-11-27T08:00:00.000Z',
  backups: [
    { name: 'manual-20261128-095000.archive.gz', kind: 'manual', at: '2026-11-28T09:50:00.000Z', bytes: 2048 },
    { name: 'daily-20261128-003000.archive.gz', kind: 'daily', at: '2026-11-28T00:30:00.000Z', bytes: 1024 },
    { name: '../../etc/passwd', kind: 'daily', at: 'x', bytes: 1 },
  ],
  images: {
    ready: true,
    problem: null,
    slots: 2,
    server: 'running',
    items: [
      { id: 'snap200', name: 'admin-20261128-1240', kind: 'admin', at: '2026-11-28T09:40:00.000Z', expiresAt: '2026-12-28T09:40:00.000Z' },
      { id: 'snap100', name: 'auto-20261128-0445', kind: 'auto', at: '2026-11-28T01:45:00.000Z', expiresAt: '2026-12-28T01:45:00.000Z' },
    ],
  },
  disk: { free: 5_000_000_000, total: 100_000_000_000 },
  running: null,
  last: null,
  secretLookingField: 'never shown',
}

beforeEach(async () => {
  ops = mkdtempSync(path.join(tmpdir(), 'welambot-ops-'))
  mkdirSync(path.join(ops, 'requests'))
  mkdirSync(path.join(ops, 'state'))
  app = await startApp({ opsDir: ops })
  adminId = (await addUser(app.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })).id
  await addUser(app.store, { ...CUSTOMER, role: 'user', name: 'Shilan Ahmad' })
  admin = await signIn(app.base, ADMIN.email, ADMIN.password)
  report(STATE)
})

afterEach(async () => {
  await app.close()
  rmSync(ops, { recursive: true, force: true })
})

const get = () => call(app.base, 'GET', '/v1/admin/backups', { cookie: admin })
const post = (body: unknown) => call(app.base, 'POST', '/v1/admin/backups', { cookie: admin, body })
const restore = (body: unknown) => call(app.base, 'POST', '/v1/admin/backups/restore', { cookie: admin, body })

describe('backups and full images in the console', () => {
  test('super admins only: signed out 401, a customer 403', async () => {
    const customer = await signIn(app.base, CUSTOMER.email, CUSTOMER.password)
    for (const [method, route, body] of [
      ['GET', '/v1/admin/backups', undefined],
      ['POST', '/v1/admin/backups', { action: 'backup' }],
      ['POST', '/v1/admin/backups/restore', { kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'YES' }],
    ] as const) {
      assert.equal((await call(app.base, method, route, { body })).status, 401, route)
      assert.equal((await call(app.base, method, route, { cookie: customer, body })).status, 403, route)
    }
    assert.deepEqual(requests(), [])
  })

  test('the lists as the helper reports them, field by field', async () => {
    const answer = await get()
    assert.equal(answer.status, 200)
    assert.equal(answer.body.available, true)
    assert.deepEqual(
      answer.body.state.backups.map((item: { name: string }) => item.name),
      ['manual-20261128-095000.archive.gz', 'daily-20261128-003000.archive.gz'],
    )
    assert.deepEqual(answer.body.state.images.items[0], STATE.images.items[0])
    assert.equal(answer.body.state.images.server, 'running')
    assert.deepEqual(answer.body.state.disk, STATE.disk)
    assert.equal(answer.body.schedule.backupAt, '03:30')
    assert.ok(!JSON.stringify(answer.body).includes('never shown'))
  })

  test('a data backup now: a request for the helper and a line in the audit record', async () => {
    const answer = await post({ action: 'backup' })
    assert.equal(answer.status, 202)
    const [request] = requests()
    assert.match(request.name, /^\d{13}-[0-9a-f-]{36}\.json$/)
    assert.deepEqual({ action: request.action, target: request.target, by: request.by, at: request.at }, { action: 'backup', target: null, by: adminId, at: '2026-11-28T10:00:00.000Z' })
    assert.equal(request.id, answer.body.id)
    const audit = await app.store.listAudit(5)
    assert.ok(audit.some((entry) => entry.action === 'backup.requested' && entry.actorId === adminId && entry.target === request.id))
    // Waiting: the console shows it, and nothing else can start until it is done.
    assert.deepEqual((await get()).body.waiting, [{ action: 'backup', target: null, at: '2026-11-28T10:00:00.000Z' }])
    assert.equal((await post({ action: 'image' })).body.error, 'backups_busy')
    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'YES' })).body.error, 'backups_busy')
    // Asking for the lists again is always fine, once.
    assert.equal((await post({ action: 'refresh' })).status, 202)
    assert.equal((await post({ action: 'refresh' })).status, 202)
    // (The tests' clock stands still, so both carry the same time.)
    assert.deepEqual(requests().map((item) => item.action).sort(), ['backup', 'refresh'])
  })

  test('nothing new starts while the helper is at work', async () => {
    report({ ...STATE, running: { id: 'x', action: 'restore-backup', target: 'daily-20261128-003000.archive.gz', by: adminId, startedAt: '2026-11-28T09:59:30.000Z' } })
    const answer = await post({ action: 'backup' })
    assert.equal(answer.status, 409)
    assert.equal(answer.body.error, 'backups_busy')
    const shown = await get()
    assert.equal(shown.body.state.running.action, 'restore-backup')
    assert.equal(shown.body.people[adminId].name, 'Admin')
  })

  test('a full image now; off until Contabo is set up on the server; a few an hour at most', async () => {
    report({ ...STATE, images: { ready: false, problem: 'not_set_up', slots: 2, items: [] } })
    assert.equal((await post({ action: 'image' })).body.error, 'images_off')
    report(STATE)
    for (let i = 0; i < 4; i += 1) {
      assert.equal((await post({ action: 'image' })).status, 202)
      for (const name of readdirSync(path.join(ops, 'requests'))) rmSync(path.join(ops, 'requests', name))
    }
    const limited = await post({ action: 'image' })
    assert.equal(limited.status, 429)
    assert.ok(Number(limited.headers.get('retry-after')) > 0)
    assert.ok((await app.store.listAudit(10)).some((entry) => entry.action === 'image.requested'))
  })

  test('a restore needs the word YES and a backup or image that is there', async () => {
    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz' })).body.error, 'confirm_required')
    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'yes' })).body.error, 'confirm_required')
    assert.equal((await restore({ kind: 'backup', id: 'daily-20200101-000000.archive.gz', confirm: 'YES' })).status, 404)
    assert.equal((await restore({ kind: 'backup', id: '../../etc/passwd', confirm: 'YES' })).status, 404)
    assert.equal((await restore({ kind: 'image', id: 'snap999', confirm: 'YES' })).status, 404)
    assert.equal((await restore({ kind: 'disk', id: 'x', confirm: 'YES' })).body.field, 'kind')
    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'YES', extra: 1 })).status, 400)
    assert.deepEqual(requests(), [])

    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'YES' })).status, 202)
    assert.deepEqual(
      requests().map((item) => [item.action, item.target]),
      [['restore-backup', 'daily-20261128-003000.archive.gz']],
    )
    const audit = await app.store.listAudit(5)
    const line = audit.find((entry) => entry.action === 'backup.restore_requested')
    assert.equal(line?.details?.backup, 'daily-20261128-003000.archive.gz')
  })

  test('the whole server back to a full image, with YES', async () => {
    assert.equal((await restore({ kind: 'image', id: 'snap100', confirm: 'YES' })).status, 202)
    assert.deepEqual(
      requests().map((item) => [item.action, item.target]),
      [['restore-image', 'snap100']],
    )
    const line = (await app.store.listAudit(5)).find((entry) => entry.action === 'image.restore_requested')
    assert.equal(line?.details?.image, 'auto-20261128-0445')
  })

  test('before the helper has reported anything', async () => {
    rmSync(path.join(ops, 'state', 'state.json'))
    const answer = await get()
    assert.equal(answer.body.available, true)
    assert.equal(answer.body.state, null)
    assert.equal((await restore({ kind: 'backup', id: 'daily-20261128-003000.archive.gz', confirm: 'YES' })).status, 404)
    assert.equal((await post({ action: 'backup' })).status, 202)
  })
})

describe('where the API has no helper (local runs)', () => {
  test('the console is told, and nothing is written', async () => {
    const local = await startApp()
    try {
      await addUser(local.store, { ...ADMIN, role: 'super_admin', name: 'Admin' })
      const cookie = await signIn(local.base, ADMIN.email, ADMIN.password)
      const answer = await call(local.base, 'GET', '/v1/admin/backups', { cookie })
      assert.equal(answer.status, 200)
      assert.equal(answer.body.available, false)
      assert.equal((await call(local.base, 'POST', '/v1/admin/backups', { cookie, body: { action: 'backup' } })).status, 503)
    } finally {
      await local.close()
    }
  })
})
