import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { describe, test } from 'node:test'
import { silentLogger } from '../src/log.ts'
import { MemoryStore } from '../src/store.ts'
import type { ReplyJob, ReplyStatRow } from '../src/types.ts'

/*
 * The MongoDB store against a real MongoDB (CI starts one: MONGO_TEST_URL), for what the in-memory store
 * cannot prove: the statistics counted by the database itself (days in Erbil time) and settings saved before
 * a field existed. Without MONGO_TEST_URL these tests are skipped.
 */

const URL = process.env.MONGO_TEST_URL

function job(id: string, at: string, fields: Partial<ReplyJob> = {}): ReplyJob {
  return {
    id,
    pageId: 'pg_stats',
    postId: '1001_5001',
    fromId: null,
    status: 'done',
    attempts: 1,
    replied: true,
    liked: false,
    messaged: false,
    error: null,
    createdAt: new Date(at),
    updatedAt: new Date(at),
    ...fields,
  }
}

const sorted = (rows: ReplyStatRow[]) => [...rows].sort((a, b) => `${a.day}|${a.postId}`.localeCompare(`${b.day}|${b.postId}`))

describe('the MongoDB store', { skip: URL ? false : 'MONGO_TEST_URL is not set' }, () => {
  test('statistics are counted the same way as the in-memory store, by day in Erbil time', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const jobs = [
        // 22:30 UTC on the 27th is 01:30 on the 28th in Erbil: counted on the 28th.
        job('a', '2026-11-27T22:30:00Z', { liked: true, messaged: true }),
        job('b', '2026-11-28T09:00:00Z', { error: 'dm_blocked' }),
        job('c', '2026-11-28T09:30:00Z', { postId: '1001_5002', error: 'dm_page', liked: true }),
        // 20:59 UTC on the 27th is 23:59 on the 27th in Erbil.
        job('d', '2026-11-27T20:59:00Z', { replied: false, status: 'failed', error: 'graph_100' }),
        job('own', '2026-11-28T10:00:00Z', { replied: false, status: 'failed', error: 'own_comment' }),
        job('other-page', '2026-11-28T10:00:00Z', { pageId: 'pg_other' }),
        job('too-old', '2026-10-01T10:00:00Z'),
      ]
      const memory = new MemoryStore()
      for (const entry of jobs) {
        assert.equal(await store.addReplyJob(entry), true)
        await memory.addReplyJob(entry)
      }
      const since = new Date('2026-10-29T21:00:00Z')
      const fromMongo = sorted(await store.replyStats('pg_stats', since))
      const fromMemory = sorted(await memory.replyStats('pg_stats', since))
      assert.deepEqual(fromMongo, fromMemory)
      assert.deepEqual(fromMongo, [
        { day: '2026-11-27', postId: '1001_5001', comments: 1, replied: 0, liked: 0, messaged: 0, notMessaged: 0 },
        { day: '2026-11-28', postId: '1001_5001', comments: 2, replied: 2, liked: 1, messaged: 1, notMessaged: 1 },
        { day: '2026-11-28', postId: '1001_5002', comments: 1, replied: 1, liked: 1, messaged: 0, notMessaged: 1 },
      ])
      // A job added twice is refused the second time (one answer per comment).
      assert.equal(await store.addReplyJob(jobs[0] as ReplyJob), false)
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('settings saved before screens could be paused read as none paused; paused screens are kept', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      // As the server saved them until now: no paused list.
      await store.saveAppSettings({ open: false, message: 'Back soon', updatedAt: new Date('2026-11-28T10:00:00Z'), updatedBy: null } as never)
      const old = await store.getAppSettings()
      assert.equal(old.open, false)
      assert.deepEqual(old.paused, [])
      // A pause saved before return times existed reads with none; a return time comes back as a date.
      await store.saveAppSettings({ ...old, open: true, paused: [{ screen: 'plans', message: 'New prices' }] as never })
      assert.deepEqual((await store.getAppSettings()).paused, [{ screen: 'plans', message: 'New prices', until: null }])
      const until = new Date('2026-12-01T14:00:00Z')
      await store.saveAppSettings({ ...old, open: true, paused: [{ screen: 'stats', message: '', until }] })
      assert.deepEqual((await store.getAppSettings()).paused, [{ screen: 'stats', message: '', until }])
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })
})
