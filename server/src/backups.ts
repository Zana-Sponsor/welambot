import { randomUUID } from 'node:crypto'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { HttpError, RateLimiter, readJson } from './http.ts'
import { asObject, HOUR, type Kit, onlyFields, signedIn } from './kit.ts'
import { peopleFor } from './views.ts'

/*
 * Backups and full images from the admin console (super admins only). The API runs locked down in its own
 * container and cannot touch the server: it leaves a request file for the server's helper
 * (server/deploy/bin/ops.py, run as root by systemd the moment a file appears) and shows what the helper
 * reports in its state file. Two kinds of copy:
 *   - a data backup: the database (customers' data and the pictures they uploaded), kept on the server
 *     (every day at 03:30, before every update and every restore; or now, from here);
 *   - a full image: the whole server (system, data and pictures) at Contabo (every night; or now, from here).
 * Either can be put back from here: a restore needs the word YES, as on GitHub's buttons. Every request goes
 * into the audit record. Contabo's keys stay on the server, readable by root only; the API never sees them.
 */

const BODY_LIMIT = 4 * 1024
const BACKUP_NAME = /^(daily|pre-deploy|pre-restore|manual)-\d{8}-\d{6}\.archive\.gz$/
const IMAGE_ID = /^[A-Za-z0-9_-]{1,64}$/
const REQUEST_FILE = /^\d{13}-[0-9a-f-]{36}\.json$/
const TAKE = ['backup', 'image', 'refresh'] as const
type Take = (typeof TAKE)[number]
const KINDS = ['backup', 'image'] as const
/** The nightly image and the daily backup: what the console says about them (server/deploy). */
const SCHEDULE = { backupAt: '03:30', backupsKept: 14, imageAt: '04:45' }

interface BackupItem {
  name: string
  kind: string
  at: string
  bytes: number
}
interface ImageItem {
  id: string
  name: string
  kind: 'auto' | 'admin' | 'manual'
  at: string | null
  expiresAt: string | null
}
interface Task {
  id: string
  action: string
  target: string | null
  by: string | null
  startedAt: string | null
}
interface Done extends Task {
  finishedAt: string | null
  ok: boolean
  result: string | null
  removed: string[]
  error: string | null
  detail: string | null
}
export interface OpsState {
  updatedAt: string | null
  bootedAt: string | null
  backups: BackupItem[]
  images: { ready: boolean; problem: string | null; slots: number; server: string | null; items: ImageItem[] }
  disk: { free: number; total: number } | null
  running: Task | null
  last: Done | null
}

const text = (value: unknown, max = 200): string | null => (typeof value === 'string' && value ? value.slice(0, max) : null)
const whole = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0)
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [])
const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

function task(value: unknown): Task | null {
  const item = record(value)
  if (!item || typeof item.action !== 'string') return null
  return { id: text(item.id, 40) ?? '', action: item.action.slice(0, 20), target: text(item.target, 80), by: text(item.by, 64), startedAt: text(item.startedAt, 40) }
}

/** The helper's report, read field by field (only what the console shows, whatever the file holds). */
export function readOpsState(raw: unknown): OpsState {
  const state = record(raw) ?? {}
  const images = record(state.images) ?? {}
  const disk = record(state.disk)
  const last = record(state.last)
  const lastTask = task(last)
  return {
    updatedAt: text(state.updatedAt, 40),
    bootedAt: text(state.bootedAt, 40),
    backups: list(state.backups)
      .filter((item) => typeof item.name === 'string' && BACKUP_NAME.test(item.name))
      .map((item) => ({ name: item.name as string, kind: text(item.kind, 20) ?? '', at: text(item.at, 40) ?? '', bytes: whole(item.bytes) })),
    images: {
      ready: images.ready === true,
      problem: text(images.problem, 40),
      slots: whole(images.slots) || 2,
      server: text(images.server, 40),
      items: list(images.items)
        .filter((item) => typeof item.id === 'string' && IMAGE_ID.test(item.id))
        .map((item) => ({
          id: item.id as string,
          name: text(item.name, 80) ?? '',
          kind: item.kind === 'auto' || item.kind === 'admin' ? item.kind : 'manual',
          at: text(item.at, 40),
          expiresAt: text(item.expiresAt, 40),
        })),
    },
    disk: disk ? { free: whole(disk.free), total: whole(disk.total) } : null,
    running: task(state.running),
    last:
      last && lastTask
        ? {
            ...lastTask,
            finishedAt: text(last.finishedAt, 40),
            ok: last.ok === true,
            result: text(last.result, 80),
            removed: Array.isArray(last.removed) ? last.removed.filter((name): name is string => typeof name === 'string').map((name) => name.slice(0, 80)) : [],
            error: text(last.error, 40),
            detail: text(last.detail, 200),
          }
        : null,
  }
}

export function backupRoutes(kit: Kit): void {
  const { config, route, audit, store } = kit
  const dir = config.opsDir
  // A full image takes the place of the oldest one: a few an hour at most, whoever asks.
  const imageLimit = new RateLimiter(4, HOUR)

  const requests = () => path.join(dir as string, 'requests')

  async function readState(): Promise<OpsState | null> {
    try {
      return readOpsState(JSON.parse(await readFile(path.join(dir as string, 'state', 'state.json'), 'utf8')))
    } catch {
      // Not written yet (the helper makes it within a minute of a start), or being replaced this instant.
      return null
    }
  }

  /** The requests the helper has not taken yet, oldest first. */
  async function waiting(): Promise<{ action: string; target: string | null; at: string }[]> {
    let names: string[]
    try {
      names = (await readdir(requests())).filter((name) => REQUEST_FILE.test(name)).sort()
    } catch {
      return []
    }
    const found = []
    for (const name of names) {
      try {
        const item = record(JSON.parse(await readFile(path.join(requests(), name), 'utf8')))
        if (item && typeof item.action === 'string') found.push({ action: item.action, target: text(item.target, 80), at: text(item.at, 40) ?? '' })
      } catch {
        // Taken by the helper while this looked.
      }
    }
    return found
  }

  async function ask(action: string, target: string | null, by: string, now: Date): Promise<string> {
    const id = randomUUID()
    const file = `${now.getTime()}-${id}.json`
    const body = JSON.stringify({ id, action, target, by, at: now.toISOString() })
    // Written whole, then given its name: the helper never reads half a request.
    const temp = path.join(requests(), `.${file}.tmp`)
    await writeFile(temp, body, { mode: 0o600 })
    await rename(temp, path.join(requests(), file))
    return id
  }

  const available = () => {
    if (!dir) throw new HttpError(503, 'backups_unavailable')
  }

  const busy = async (state: OpsState | null) => {
    if (state?.running && state.running.action !== 'refresh') throw new HttpError(409, 'backups_busy')
    if ((await waiting()).some((item) => item.action !== 'refresh')) throw new HttpError(409, 'backups_busy')
  }

  route('GET', '/v1/admin/backups', 'super_admin', async () => {
    if (!dir) return { status: 200, body: { available: false, state: null, waiting: [], schedule: SCHEDULE, people: {} } }
    const [state, pending] = await Promise.all([readState(), waiting()])
    const people = await peopleFor(store, [state?.running?.by, state?.last?.by])
    return { status: 200, body: { available: true, state, waiting: pending, schedule: SCHEDULE, people } }
  })

  /** A data backup or a full image now, or the lists again. */
  route('POST', '/v1/admin/backups', 'super_admin', async (context) => {
    available()
    const { user: admin } = signedIn(context)
    const input = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(input, ['action'])
    const action = TAKE.find((name) => name === input.action) as Take | undefined
    if (!action) throw new HttpError(400, 'invalid', { field: 'action' })
    const state = await readState()
    if (action === 'refresh') {
      // One is enough: a second click while one waits changes nothing.
      if (!(await waiting()).some((item) => item.action === 'refresh')) await ask('refresh', null, admin.id, context.now)
      return { status: 202, body: { ok: true } }
    }
    await busy(state)
    if (action === 'image') {
      if (state && !state.images.ready) throw new HttpError(409, 'images_off')
      const limit = imageLimit.hit('image')
      if (!limit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, limit.retryAfter)) } })
    }
    const id = await ask(action, null, admin.id, context.now)
    await audit(context, admin.id, action === 'image' ? 'image.requested' : 'backup.requested', id)
    return { status: 202, body: { ok: true, id } }
  })

  /** The database back to a backup, or the whole server back to a full image: only with the word YES. */
  route('POST', '/v1/admin/backups/restore', 'super_admin', async (context) => {
    available()
    const { user: admin } = signedIn(context)
    const input = asObject(await readJson(context.request, BODY_LIMIT))
    onlyFields(input, ['kind', 'id', 'confirm'])
    const kind = KINDS.find((name) => name === input.kind)
    if (!kind) throw new HttpError(400, 'invalid', { field: 'kind' })
    if (input.confirm !== 'YES') throw new HttpError(400, 'confirm_required')
    const id = typeof input.id === 'string' ? input.id : ''
    const state = await readState()
    if (kind === 'backup') {
      const backup = BACKUP_NAME.test(id) ? state?.backups.find((item) => item.name === id) : undefined
      if (!backup) throw new HttpError(404, 'not_found')
      await busy(state)
      const request = await ask('restore-backup', backup.name, admin.id, context.now)
      await audit(context, admin.id, 'backup.restore_requested', request, { backup: backup.name, madeAt: backup.at })
    } else {
      const image = IMAGE_ID.test(id) ? state?.images.items.find((item) => item.id === id) : undefined
      if (!image) throw new HttpError(404, 'not_found')
      await busy(state)
      const request = await ask('restore-image', image.id, admin.id, context.now)
      await audit(context, admin.id, 'image.restore_requested', request, { image: image.name, madeAt: image.at })
    }
    return { status: 202, body: { ok: true } }
  })
}
