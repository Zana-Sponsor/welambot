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

  test('records from earlier versions are brought up to date: the free plan’s switch and days, each page’s free plan, notice kinds; ended plans are found', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const { MongoClient } = await import('mongodb')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    const raw = new MongoClient(`${URL}/${name}`)
    try {
      const at = new Date('2026-11-01T10:00:00Z')
      const now = new Date('2026-11-28T10:00:00Z')
      // As earlier versions saved them: packages without the switch and days, pages without freeTrialAt,
      // plans without closedAt, notices without a kind.
      await raw.db().collection('packages').updateMany({}, { $unset: { enabled: '', days: '' } })
      const plan = { packageId: 'free', postLimit: 10, startsAt: at, endsAt: new Date('2026-11-20T10:00:00Z'), orderId: null, source: 'free' }
      await store.createPage({ id: 'pg_old', ownerId: 'usr_1', platform: 'facebook', externalId: '1001', name: 'Old', url: null, status: 'active', plan, createdAt: at, updatedAt: at } as never)
      await store.createPage({ id: 'pag_hand', ownerId: 'usr_1', platform: 'facebook', externalId: null, name: 'By hand', url: null, status: 'active', plan: null, createdAt: at, updatedAt: at } as never)
      await store.createNotice({ id: 'ntc_old', audience: 'all', userId: null, title: 'Hello', body: 'x', createdAt: at, createdBy: 'usr_admin' } as never)
      // A post left on, on a page with no plan (from before posts stopped with a removed plan).
      await store.savePostSetting({ id: 'pag_hand:1_2', pageId: 'pag_hand', postId: '1_2', active: true, autoLike: false, templateId: 'tpl_1', activatedAt: at, caption: '', image: null, link: null, reel: false, postedAt: null, updatedAt: at })
      // Read before the update: the same answers.
      assert.equal((await store.findPage('pg_old'))?.freeTrialAt?.toISOString(), at.toISOString(), 'a page from Facebook sign-in had its free month')
      assert.equal((await store.findPage('pag_hand'))?.freeTrialAt, null, 'a page an admin made had none')
      assert.equal((await store.findPackage('free'))?.days, 30)
      await store.prepare(now)
      const free = await store.findPackage('free')
      assert.equal(free?.enabled, true)
      assert.equal(free?.days, 30)
      assert.equal((await store.findPackage('pro'))?.days, null)
      assert.equal((await store.findPage('pg_old'))?.freeTrialAt?.toISOString(), at.toISOString())
      assert.equal((await store.findPage('pag_hand'))?.freeTrialAt, null)
      assert.equal((await store.findPostSetting('pag_hand', '1_2'))?.active, false, 'no plan, no post on')
      assert.equal((await store.findPostSetting('pag_hand', '1_2'))?.templateId, 'tpl_1', 'its template stays')
      const notices = await store.listNotices({ limit: 10, kind: 'message' })
      assert.deepEqual(notices.map((notice) => [notice.id, notice.kind, notice.pageId]), [['ntc_old', 'message', null]])
      // The old plan has ended and was never finished; once finished, it is not found again.
      const ended = await store.listEndedPlans(now, 10)
      assert.deepEqual(ended.map((page) => page.id), ['pg_old'])
      assert.equal(ended[0]?.plan?.closedAt, null)
      const oldPlan = ended[0]?.plan
      assert.ok(oldPlan)
      await store.updatePage('pg_old', { plan: { ...oldPlan, closedAt: now } }, now)
      assert.deepEqual(await store.listEndedPlans(now, 10), [])
      // Running it again changes nothing.
      await store.prepare(now)
      assert.equal((await store.findPage('pag_hand'))?.freeTrialAt, null)
    } finally {
      await raw.close()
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
