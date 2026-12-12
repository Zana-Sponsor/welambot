import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { describe, test } from 'node:test'
import { silentLogger } from '../src/log.ts'
import { MemoryStore, versionsOf } from '../src/store.ts'
import type { LogEvent, Order, Page, PagePlan, PostSetting, ReplyJob, ReplyStatRow, User } from '../src/types.ts'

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
    fromName: null,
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
        // 22:30 UTC on the 27th is 01:30 on the 28th in Erbil: counted on the 28th. It asked two questions.
        job('a', '2026-11-27T22:30:00Z', { liked: true, messaged: true, topics: ['price', 'c:t_00000001'], lang: 'ar' }),
        job('b', '2026-11-28T09:00:00Z', { error: 'dm_blocked', topics: ['price'] }),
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
        { day: '2026-11-27', postId: '1001_5001', comments: 1, replied: 0, liked: 0, messaged: 0, notMessaged: 0, topics: {} },
        { day: '2026-11-28', postId: '1001_5001', comments: 2, replied: 2, liked: 1, messaged: 1, notMessaged: 1, topics: { price: 2, 'c:t_00000001': 1 } },
        { day: '2026-11-28', postId: '1001_5002', comments: 1, replied: 1, liked: 1, messaged: 0, notMessaged: 1, topics: {} },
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
      // Start-up no longer switches posts off: the plans' regular run does, with the reason (sweep.ts), once it finds the page.
      assert.equal((await store.findPostSetting('pag_hand', '1_2'))?.active, true, 'start-up leaves posts as they are')
      assert.deepEqual(await store.listPlanlessWithActivePosts(10), ['pag_hand'])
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

  test('a post’s settings change in one step each, as in the in-memory store: only those changed, a version up (none in old records: 0); off with the reason; pages with no plan found', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const { MongoClient } = await import('mongodb')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    const raw = new MongoClient(`${URL}/${name}`)
    try {
      const at = new Date('2026-12-06T10:00:00Z')
      const later = new Date('2026-12-06T11:00:00Z')
      const zero = { active: 0, autoLike: 0, templateId: 0 }
      const fresh = (postId: string, pageId = 'pg_1'): PostSetting => ({ id: `${pageId}:${postId}`, pageId, postId, active: false, autoLike: false, templateId: null, activatedAt: null, caption: '', image: null, link: null, reel: false, postedAt: null, updatedAt: at })
      const plan: PagePlan = { packageId: 'pro', postLimit: 30, startsAt: at, endsAt: new Date('2027-01-06T10:00:00Z'), orderId: null, source: 'admin', closedAt: null }
      const page = (id: string, withPlan: boolean): Page => ({ id, ownerId: 'usr_1', platform: 'facebook', externalId: `ext_${id}`, name: id, url: null, status: 'active', plan: withPlan ? plan : null, freeTrialAt: null, createdAt: at, updatedAt: at })
      // What a post keeps: its settings, their versions (missing: 0) and why its replies went off.
      const kept = (setting: PostSetting | null | undefined) => (setting ? [setting.active, setting.autoLike, setting.templateId, versionsOf(setting), setting.offReason ?? null] : null)
      const memory = new MemoryStore()
      // As earlier versions saved them: a post's record with no versions; a page whose record has no word on its plan.
      await raw.db().collection('post_settings').insertOne({ _id: 'pg_1:1_2', pageId: 'pg_1', postId: '1_2', active: true, autoLike: true, templateId: 'tpl_1', activatedAt: at, caption: '', image: null, link: null, reel: false, postedAt: null, updatedAt: at } as never)
      await memory.savePostSetting({ ...fresh('1_2'), active: true, autoLike: true, templateId: 'tpl_1', activatedAt: at })
      await raw.db().collection('pages').insertOne({ _id: 'pg_unsaid', ownerId: 'usr_1', platform: 'facebook', externalId: 'ext_unsaid', name: 'Unsaid', url: null, status: 'active', freeTrialAt: null, createdAt: at, updatedAt: at } as never)
      await memory.createPage({ ...page('pg_unsaid', false), plan: undefined } as unknown as Page)
      for (const target of [store, memory]) {
        await target.createPage(page('pg_1', true))
        await target.createPage(page('pg_none', false))
        // A post with no record yet: made, only the setting changed a version up.
        const liked = await target.changePostSetting(fresh('1_1'), { set: { autoLike: true } }, zero, at)
        assert.deepEqual(kept(liked), [false, true, null, { active: 0, autoLike: 1, templateId: 0 }, null])
        // Read at an older version (a change came between): refused, nothing saved.
        assert.equal(await target.changePostSetting(fresh('1_1'), { set: { autoLike: false } }, zero, at), null)
        assert.deepEqual(kept(await target.findPostSetting('pg_1', '1_1')), kept(liked))
        // Other settings, from what is there now: saved, the like kept.
        const on = await target.changePostSetting(fresh('1_1'), { set: { templateId: 'tpl_1', active: true }, activatedAt: at, offReason: null }, { active: 0, autoLike: 1, templateId: 0 }, later)
        assert.deepEqual(kept(on), [true, true, 'tpl_1', { active: 1, autoLike: 1, templateId: 1 }, null])
        assert.equal(on?.activatedAt?.toISOString(), at.toISOString())
        assert.equal(on?.updatedAt.toISOString(), later.toISOString())
        // A record saved before versions counts each setting at 0.
        const old = await target.changePostSetting(fresh('1_2'), { set: { autoLike: false } }, zero, at)
        assert.deepEqual(kept(old), [true, false, 'tpl_1', { active: 0, autoLike: 1, templateId: 0 }, null])
        await target.changePostSetting(fresh('1_3'), { set: { templateId: 'tpl_2', active: true }, activatedAt: at }, zero, at)
        // The template deleted: taken off its posts, those on turned off and why, each setting a version up.
        const released = await target.releaseTemplate('tpl_1', later)
        assert.deepEqual(released.map(({ after }) => after.postId).sort(), ['1_1', '1_2'])
        for (const { before, after } of released) {
          assert.equal(before.templateId, 'tpl_1')
          assert.deepEqual(kept(await target.findPostSetting('pg_1', after.postId)), kept(after), 'as it was saved')
        }
        assert.deepEqual(kept(await target.findPostSetting('pg_1', '1_1')), [false, true, null, { active: 2, autoLike: 1, templateId: 2 }, 'template_deleted'])
        // The page's replies turned off (its plan ended): only the post still on, with the reason.
        const stopped = await target.deactivatePosts('pg_1', 'plan_ended', later)
        assert.deepEqual(
          stopped.map(({ before, after }) => [before.postId, before.active, kept(after)]),
          [['1_3', true, [false, false, 'tpl_2', { active: 2, autoLike: 0, templateId: 1 }, 'plan_ended']]],
        )
        assert.deepEqual(kept(await target.findPostSetting('pg_1', '1_3')), kept(stopped[0]?.after))
        assert.deepEqual(await target.deactivatePosts('pg_1', 'plan_ended', later), [], 'none left on')
        // Pages with a post on and no plan, said outright: not one with a plan, nor one whose record says nothing.
        await target.changePostSetting(fresh('2_1', 'pg_none'), { set: { templateId: 'tpl_2', active: true }, activatedAt: at }, zero, at)
        await target.changePostSetting(fresh('3_1', 'pg_unsaid'), { set: { templateId: 'tpl_2', active: true }, activatedAt: at }, zero, at)
        await target.changePostSetting(fresh('1_4'), { set: { templateId: 'tpl_2', active: true }, activatedAt: at }, zero, at)
        assert.deepEqual(await target.listPlanlessWithActivePosts(10), ['pg_none'])
      }
    } finally {
      await raw.close()
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('packages saved before the unlimited plans become them once: 1, 2 and 3 months, the old Pro off sale; running plans get unlimited posts', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const { MongoClient } = await import('mongodb')
    const { UNLIMITED_POSTS } = await import('../src/packages.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    const raw = new MongoClient(`${URL}/${name}`)
    try {
      const at = new Date('2026-11-01T10:00:00Z')
      const now = new Date('2026-11-28T10:00:00Z')
      // As the version before saved them: no 2-month package, Plus 50 posts, Pro 150, three months of Pro for
      // 80,000 with an offer, Pro recommended.
      // (Ids here are words, not ObjectIds: `as never`, as below.)
      const packages = raw.db().collection('packages')
      await packages.deleteOne({ _id: 'pro2' } as never)
      await packages.updateOne({ _id: 'basic' } as never, { $set: { price: 15000, months: 1, postLimit: 50, recommended: false, enabled: true, sort: 1 } })
      await packages.updateOne({ _id: 'pro' } as never, { $set: { price: 30000, months: 1, postLimit: 150, recommended: true, enabled: true, sort: 2 } })
      await packages.updateOne({ _id: 'pro3' } as never, { $set: { price: 80000, months: 3, postLimit: 150, recommended: false, enabled: true, sort: 3, salePrice: 70000, saleEndsAt: new Date('2026-12-31T00:00:00Z') } })
      const running = { packageId: 'pro', postLimit: 150, startsAt: at, endsAt: new Date('2026-12-10T10:00:00Z'), orderId: null, source: 'order', closedAt: null }
      const ended = { packageId: 'basic', postLimit: 50, startsAt: at, endsAt: new Date('2026-11-20T10:00:00Z'), orderId: null, source: 'order', closedAt: null }
      const free = { packageId: 'free', postLimit: 10, startsAt: at, endsAt: new Date('2026-12-01T10:00:00Z'), orderId: null, source: 'free', closedAt: null }
      for (const [id, plan] of [['pg_running', running], ['pg_ended', ended], ['pg_free', free]] as const) {
        await store.createPage({ id, ownerId: 'usr_1', platform: 'facebook', externalId: null, name: id, url: null, status: 'active', plan, freeTrialAt: null, createdAt: at, updatedAt: at } as never)
      }
      await store.prepare(now)
      const list = await store.listPackages()
      assert.deepEqual(
        list.map((pkg) => [pkg.id, pkg.price, pkg.months, pkg.postLimit, pkg.enabled, pkg.recommended, pkg.salePrice]),
        [
          ['free', 0, 1, 10, true, false, null],
          ['basic', 15000, 1, UNLIMITED_POSTS, true, false, null],
          ['pro2', 25000, 2, UNLIMITED_POSTS, true, false, null],
          ['pro3', 35000, 3, UNLIMITED_POSTS, true, true, null],
          ['pro', 30000, 1, 150, false, false, null],
        ],
      )
      assert.equal((await store.findPage('pg_running'))?.plan?.postLimit, UNLIMITED_POSTS, 'a running paid plan: unlimited')
      assert.equal((await store.findPage('pg_ended'))?.plan?.postLimit, 50, 'an ended plan stays as it was')
      assert.equal((await store.findPage('pg_free'))?.plan?.postLimit, 10, 'the free plan keeps its limit')
      // Once only: what an admin sets afterwards stays.
      await store.updatePackage('pro3', { price: 36000 }, 'usr_admin', now)
      await store.prepare(now)
      assert.equal((await store.findPackage('pro3'))?.price, 36000)
    } finally {
      await raw.close()
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('special offers: the newest open one of each page; using or withdrawing one applies once', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const at = new Date('2026-11-28T10:00:00Z')
      const offer = (id: string, pageId: string, minutes: number, status: 'open' | 'used' = 'open') => ({
        id,
        pageId,
        userId: 'usr_1',
        packageId: 'pro3' as const,
        price: 25000,
        percent: null,
        note: '',
        endsAt: new Date('2026-12-05T20:59:59Z'),
        status,
        orderId: null,
        noticeId: null,
        createdAt: new Date(at.getTime() + minutes * 60_000),
        createdBy: 'usr_admin',
        updatedAt: at,
      })
      await store.createSpecialOffer(offer('spo_old', 'pag_a', 0))
      await store.createSpecialOffer(offer('spo_new', 'pag_a', 5))
      await store.createSpecialOffer(offer('spo_used', 'pag_b', 1, 'used'))
      assert.deepEqual((await store.openSpecialOffers(['pag_a', 'pag_b'])).map((item) => item.id), ['spo_new'])
      assert.deepEqual(await store.openSpecialOffers([]), [])
      const used = await store.updateSpecialOffer('spo_new', { status: 'used', orderId: 'ord_1' }, at, 'open')
      assert.equal(used?.status, 'used')
      assert.equal(await store.updateSpecialOffer('spo_new', { status: 'used', orderId: 'ord_2' }, at, 'open'), null, 'once')
      assert.equal((await store.findSpecialOffer('spo_new'))?.orderId, 'ord_1')
      assert.deepEqual((await store.openSpecialOffers(['pag_a'])).map((item) => item.id), ['spo_old'])
      assert.equal((await store.findSpecialOffer('spo_new'))?.endsAt.toISOString(), '2026-12-05T20:59:59.000Z')
      // An admin's offer read back has no percent; the weekly offer keeps its own.
      assert.equal((await store.findSpecialOffer('spo_old'))?.percent, null)
      await store.createSpecialOffer({ ...offer('spo_week', 'pag_c', 10), userId: 'usr_2', packageId: null, price: null, percent: 10, createdBy: 'system' })
      assert.equal((await store.findSpecialOffer('spo_week'))?.percent, 10)
      // Who had the weekly offer since a moment: only the weekly offer counts, whatever came of it.
      assert.deepEqual(await store.weeklyOfferUsersSince(['usr_1', 'usr_2'], at), ['usr_2'])
      assert.deepEqual(await store.weeklyOfferUsersSince(['usr_2'], new Date(at.getTime() + 11 * 60_000)), [])
      assert.deepEqual(await store.weeklyOfferUsersSince([], at), [])
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('pictures and recordings come back as the bytes that went in; what templates and waiting offers use is kept; an offer is taken once', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const at = new Date('2026-11-01T10:00:00Z')
      const later = new Date('2026-11-02T10:00:00Z')
      const bytes = randomBytes(2048)
      const media = (id: string) => ({ id, ownerId: 'usr_1', type: 'image/jpeg' as const, size: bytes.length, width: 800, height: 600, seconds: 0, data: bytes, createdAt: at })
      const recording = (id: string) => ({ id, ownerId: 'usr_1', type: 'audio/wav' as const, size: bytes.length, width: 0, height: 0, seconds: 3, data: bytes, createdAt: at })
      const [a, b, c, d, e] = [`${'A'.repeat(22)}.jpg`, `${'B'.repeat(22)}.jpg`, `${'C'.repeat(22)}.jpg`, `${'D'.repeat(22)}.jpg`, `${'E'.repeat(22)}.jpg`]
      const [v1, v2, v3, v4] = [`${'F'.repeat(22)}.wav`, `${'G'.repeat(22)}.wav`, `${'H'.repeat(22)}.wav`, `${'I'.repeat(22)}.wav`]
      for (const id of [a, b, c, d, e]) await store.addMedia(media(id))
      for (const id of [v1, v2, v3, v4]) await store.addMedia(recording(id))
      await assert.rejects(store.addMedia(media(a)), 'one id, one picture')
      const found = await store.findMedia(a)
      assert.ok(found && Buffer.isBuffer(found.data), 'a Buffer, whatever the driver gives')
      assert.deepEqual(found?.data, bytes)
      assert.equal(found?.type, 'image/jpeg')
      assert.equal(await store.findMedia('none.jpg'), null)
      const heard = await store.findMedia(v1)
      assert.deepEqual([heard?.type, heard?.seconds], ['audio/wav', 3])
      const own = await store.findOwnMedia('usr_1', [a, b, v1, 'other.jpg'])
      assert.deepEqual(own.map((entry) => entry.id).sort(), [a, b, v1].sort())
      assert.equal('data' in (own[0] ?? {}), false, 'no bytes when only the ids are needed')
      assert.equal((await store.findOwnMedia('usr_2', [a])).length, 0, 'someone else’s')
      assert.deepEqual([await store.countMediaOf('usr_1'), await store.countMediaOf('usr_1', 'image'), await store.countMediaOf('usr_1', 'voice')], [5, 5, 4], 'pictures and recordings are counted apart')

      // A template uses a, a recording v1 (and v4 in a question), and d in a question; an offer waiting for its tap
      // uses b and v2; nothing uses c, e or v3.
      const sizes = { id: 't_00000001', kind: 'size' as const, name: '', words: ['سایز'], replies: ['Sent'], repliesAr: [], blocks: ['images' as const, 'voice' as const], message: '', messageAr: '', voice: { media: v4, mediaAr: null, seconds: 3 }, images: [d] }
      await store.saveTemplate({
        id: 'tpl_pics',
        ownerId: 'usr_1',
        name: 'P',
        replies: ['Hi'],
        repliesAr: [],
        tag: false,
        dm: true,
        dmText: 'Price',
        dmTextAr: '',
        blocks: ['text', 'voice', 'images'],
        headline: '',
        moreButton: 'Photos',
        voice: { media: v1, mediaAr: null, seconds: 3 },
        images: [a],
        topics: [sizes],
        createdAt: at,
        updatedAt: at,
      })
      const saved = await store.findTemplate('tpl_pics')
      assert.deepEqual([saved?.blocks, saved?.voice?.media, saved?.topics[0]?.voice?.media, saved?.moreButton], [['text', 'voice', 'images'], v1, v4, 'Photos'])
      const offerId = `io_${'a'.repeat(24)}`
      const waiting = new Date('2026-11-08T10:00:00Z')
      await store.addReplyOffer({
        id: offerId,
        pageId: 'pg_1',
        platform: 'facebook',
        recipientId: 'psid_1',
        commentId: 'c_1',
        postId: '1001_5001',
        lang: 'ckb',
        templateId: 'tpl_pics',
        rest: { blocks: ['voice', 'images'], text: 'Price', voice: v2, images: [b] },
        images: [],
        status: 'pending',
        attempts: 0,
        error: null,
        progress: 0,
        restSentAt: null,
        createdAt: at,
        updatedAt: at,
        sentAt: null,
        expiresAt: waiting,
      })
      assert.deepEqual((await store.unusedMedia(later, 10)).sort(), [c, e, v3].sort())
      assert.deepEqual(await store.unusedMedia(at, 10), [], 'only files older than the time given')

      // The person's first written reply finds the offer waiting for them: theirs, with blocks to send, in time.
      assert.equal((await store.findWaitingReplyOffer('pg_1', 'psid_1', later))?.id, offerId)
      assert.equal(await store.findWaitingReplyOffer('pg_1', 'psid_2', later), null, 'someone else')
      assert.equal(await store.findWaitingReplyOffer('pg_2', 'psid_1', later), null, 'another page')
      assert.equal(await store.findWaitingReplyOffer('pg_1', 'psid_1', new Date('2026-11-09T10:00:00Z')), null, 'after its 7 days')

      const claimed = await store.claimReplyOffer(offerId, at)
      assert.equal(claimed?.status, 'sending')
      assert.equal(claimed?.restSentAt?.toISOString(), at.toISOString(), 'the first claim notes when the other blocks were taken')
      assert.equal(await store.claimReplyOffer(offerId, at), null, 'taken once')
      assert.equal(await store.findWaitingReplyOffer('pg_1', 'psid_1', later), null, 'no longer waiting')
      assert.deepEqual((await store.retryableReplyOffers(at, 10)).map((offer) => offer.id), [offerId], 'being sent: picked up after a restart')
      // A retry goes back to waiting where it stopped, and a second claim keeps the first time.
      await store.updateReplyOffer(offerId, { status: 'pending', attempts: 1, progress: 1 }, later)
      const again = await store.claimReplyOffer(offerId, later)
      assert.deepEqual([again?.progress, again?.restSentAt?.toISOString()], [1, at.toISOString()])
      assert.deepEqual((await store.unusedMedia(new Date('2026-11-03T10:00:00Z'), 10)).sort(), [c, e, v3].sort(), 'still needed while it is being sent')
      await store.updateReplyOffer(offerId, { status: 'sent', sentAt: later }, later)
      assert.equal((await store.findReplyOffer(offerId))?.status, 'sent')
      assert.deepEqual(await store.retryableReplyOffers(at, 10), [])
      assert.deepEqual((await store.unusedMedia(new Date('2026-11-03T10:00:00Z'), 10)).sort(), [b, c, e, v2, v3].sort(), 'once sent, the offer no longer needs its files')
      assert.equal(await store.deleteMedia([c]), 1)
      assert.equal(await store.deleteMediaOf('usr_1'), 8)
      assert.deepEqual([await store.countMediaOf('usr_1', 'image'), await store.countMediaOf('usr_1', 'voice')], [0, 0])
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('templates, page links and reply jobs from before Instagram and pictures read with their defaults, and are brought up to date', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const { MongoClient } = await import('mongodb')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    const raw = new MongoClient(`${URL}/${name}`)
    try {
      const at = new Date('2026-11-01T10:00:00Z')
      const now = new Date('2026-11-28T10:00:00Z')
      const db = raw.db()
      // As earlier versions saved them.
      await db.collection('templates').insertOne({ _id: 'tpl_old', ownerId: 'usr_1', name: 'Old', replies: ['Hi'], tag: false, dm: true, dmText: 'Price', createdAt: at, updatedAt: at } as never)
      // From before blocks: its message was text and pictures (`dmSend`), its question sent only pictures, its offer had pictures.
      const picture = `${'A'.repeat(22)}.jpg`
      await db.collection('templates').insertOne({
        _id: 'tpl_both',
        ownerId: 'usr_1',
        name: 'Both',
        replies: ['Hi'],
        tag: false,
        dm: true,
        dmText: 'Price',
        dmSend: 'both',
        images: [picture],
        imageButton: 'Photos',
        topics: [{ id: 't_00000001', kind: 'size', name: '', words: ['سایز'], replies: ['Sent'], repliesAr: [], send: 'images', message: '', messageAr: '', images: [picture] }],
        createdAt: at,
        updatedAt: at,
      } as never)
      await db.collection('image_offers').insertOne({ _id: `io_${'c'.repeat(24)}`, pageId: 'pg_on', recipientId: 'psid_1', commentId: 'c_old', images: [picture], status: 'pending', attempts: 0, error: null, createdAt: at, updatedAt: at, sentAt: null } as never)
      await db.collection('page_links').insertOne({ _id: 'pg_on', token: null, connectedBy: 'fbu_1', tasks: ['MODERATE'], subscribed: true, problem: null, updatedAt: at } as never)
      await db.collection('page_links').insertOne({ _id: 'pg_off', token: null, connectedBy: 'fbu_1', tasks: [], subscribed: false, problem: 'not_subscribed', updatedAt: at } as never)
      await db.collection('reply_jobs').insertOne({ _id: 'c_old', pageId: 'pg_on', postId: '1_2', fromId: 'psid_1', status: 'pending', attempts: 0, replied: false, liked: false, messaged: false, error: null, createdAt: now, updatedAt: now } as never)
      // Read before the update: the same answers.
      const template = await store.findTemplate('tpl_old')
      assert.deepEqual([template?.images, template?.blocks, template?.moreButton, template?.headline, template?.voice], [[], ['text'], '', '', null])
      // Nor questions or Arabic: none, and its message is its text.
      assert.deepEqual([template?.repliesAr, template?.dmTextAr, template?.topics], [[], '', []])
      // What `dmSend` and `imageButton` meant, read as blocks (no change of the database).
      const both = await store.findTemplate('tpl_both')
      assert.deepEqual([both?.blocks, both?.moreButton, both?.images], [['text', 'images'], 'Photos', [picture]])
      assert.deepEqual([both?.topics[0]?.blocks, both?.topics[0]?.voice, both?.topics[0]?.images], [['images'], null, [picture]])
      assert.deepEqual((await store.listTemplates('usr_1')).map((entry) => entry.blocks).sort(), [['text'], ['text', 'images']])
      // An offer made before blocks: its pictures, no snapshot of blocks, no expiry, the platform it always was.
      const oldOffer = await store.findReplyOffer(`io_${'c'.repeat(24)}`)
      assert.deepEqual([oldOffer?.rest, oldOffer?.images, oldOffer?.platform, oldOffer?.expiresAt, oldOffer?.progress, oldOffer?.restSentAt], [null, [picture], 'facebook', null, 0, null])
      assert.equal((await store.claimReplyOffer(`io_${'c'.repeat(24)}`, at))?.restSentAt?.toISOString(), at.toISOString())
      // A picture or recording kept before lengths: none.
      assert.equal(await store.countMediaOf('usr_1', 'voice'), 0)
      assert.deepEqual((await store.listTemplates('usr_1'))[0]?.images, [])
      assert.deepEqual((await store.findPageLink('pg_on'))?.fields, ['feed'], 'a subscribed page sent its feed')
      assert.deepEqual((await store.findPageLink('pg_off'))?.fields, [])
      assert.equal((await store.findReplyJob('c_old'))?.fromName, null)
      assert.equal((await store.pendingReplyJobs(at, 10))[0]?.fromName, null)
      await store.prepare(now)
      const doc = await db.collection('templates').findOne({ _id: 'tpl_old' } as never)
      assert.deepEqual(doc?.images, [])
      assert.deepEqual((await db.collection('page_links').findOne({ _id: 'pg_on' } as never))?.fields, ['feed'])
      assert.deepEqual((await db.collection('page_links').findOne({ _id: 'pg_off' } as never))?.fields, [])
      // Running it again changes nothing.
      await store.prepare(now)
      assert.deepEqual((await store.findPageLink('pg_on'))?.fields, ['feed'])
    } finally {
      await raw.close()
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('what products, order forms and buyers’ orders kept goes for good the first time this version starts; running it again changes nothing', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const { MongoClient } = await import('mongodb')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    const raw = new MongoClient(`${URL}/${name}`)
    try {
      const at = new Date('2026-12-01T10:00:00Z')
      const now = new Date('2026-12-07T10:00:00Z')
      const db = raw.db()
      const bytes = randomBytes(64)
      const picture = (id: string) => ({ id, ownerId: 'usr_1', type: 'image/jpeg' as const, size: bytes.length, width: 800, height: 600, seconds: 0, data: bytes, createdAt: at })
      // a: a product's picture that the template's own pictures use too; e and f: products' pictures only; g: a
      // product's picture that an offer still waiting will send; h: a picture nothing ever used (the sweep's, not this).
      const [a, e, f, g, h] = ['A', 'E', 'F', 'G', 'H'].map((letter) => `${letter.repeat(22)}.jpg`) as [string, string, string, string, string]
      for (const id of [a, e, f, g, h]) await store.addMedia(picture(id))
      // As the version with products and order forms kept them.
      await db.collection('shop_orders').insertOne({ _id: 'so_1', code: 'AAAAAA', ownerId: 'usr_1', pageId: 'pg_1', buyerId: 'psid_1', buyerName: 'Sara', phone: '07501234567', status: 'received', createdAt: at } as never)
      await db.collection('shop_receipts').insertOne({ _id: 'r1.png', orderId: 'so_1', ownerId: 'usr_1', data: Buffer.from([1, 2, 3]), size: 3, createdAt: at, expiresAt: now } as never)
      await db.collection('order_offers').insertOne({ _id: `oo_${'a'.repeat(24)}`, pageId: 'pg_1', buyerName: 'Sara', status: 'pending', createdAt: at } as never)
      await db.collection('templates').createIndex({ 'products.images': 1 })
      const template = { ownerId: 'usr_1', replies: ['Hi'], repliesAr: [], tag: false, dmTextAr: '', headline: '', moreButton: '', voice: null, topics: [], createdAt: at, updatedAt: at }
      const order = { on: true, category: 'clothing', words: ['order'], product: 'Coat', price: '', fields: ['size'], sizes: ['S'], colors: [], cities: [] }
      await db.collection('templates').insertOne({ _id: 'tpl_shop', ...template, name: 'Shop', dm: true, dmText: 'Price', blocks: ['products', 'text', 'images'], images: [a], products: [{ id: 'pr_1', name: 'Coat', images: [e, a] }], order } as never)
      await db.collection('templates').insertOne({ _id: 'tpl_cards', ...template, name: 'Cards', dm: true, dmText: '', blocks: ['products'], images: [], products: [{ id: 'pr_2', name: 'Hat', images: [f, g] }], order: null } as never)
      await db.collection('templates').insertOne({ _id: 'tpl_plain', ...template, name: 'Plain', dm: true, dmText: 'Price', blocks: ['text'], images: [] } as never)
      const offer = { pageId: 'pg_1', platform: 'facebook', recipientId: 'psid_1', commentId: 'c_1', postId: '1001_5001', lang: 'ckb', templateId: 'tpl_shop', images: [], attempts: 0, error: null, progress: 0, restSentAt: null, createdAt: at, updatedAt: at, sentAt: null, expiresAt: now }
      await db.collection('image_offers').insertOne({ _id: `io_${'a'.repeat(24)}`, ...offer, status: 'pending', buyerName: 'Sara', rest: { blocks: ['products', 'text', 'images'], text: 'Price', voice: null, images: [g], products: ['pr_2'], order: true } } as never)
      await db.collection('image_offers').insertOne({ _id: `io_${'b'.repeat(24)}`, ...offer, status: 'sent', buyerName: 'Ali', rest: { blocks: ['products'], text: '', voice: null, images: [], products: ['pr_1'], order: false } } as never)
      const job = { pageId: 'pg_1', postId: '1001_5001', fromId: 'psid_1', status: 'done', attempts: 1, replied: true, liked: false, messaged: true, error: null, createdAt: now, updatedAt: now }
      await db.collection('reply_jobs').insertOne({ _id: '1001_5001_7001', ...job, fromName: 'Sara Ali', order: true, topics: ['price'] } as never)
      await db.collection('reply_jobs').insertOne({ _id: '18000000000000001', ...job, pageId: 'pg_ig', fromName: 'sara.shop' } as never)
      const notice = { audience: 'user', userId: 'usr_1', pageId: 'pg_1', title: '', body: '', createdAt: at, createdBy: 'system' }
      await db.collection('notices').insertOne({ _id: 'ntc_order', ...notice, kind: 'shop_order', data: { orderId: 'so_1', code: 'AAAAAA', product: 'Coat', buyer: 'Sara' } } as never)
      await db.collection('notices').insertOne({ _id: 'ntc_plan', ...notice, kind: 'plan_active', data: {} } as never)
      const line = { at: new Date(), kind: 'activity', userId: 'usr_1', ip: null, path: null, status: null, message: null, requestId: null }
      await db.collection('events').insertOne({ _id: 'evt_order', ...line, action: 'shop.order_placed', details: { pageId: 'pg_1', orderId: 'so_1' } } as never)
      await db.collection('events').insertOne({ _id: 'evt_login', ...line, action: 'auth.login', details: {} } as never)

      await store.prepare(now)
      const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((item: { name: string }) => item.name)
      for (const gone of ['shop_orders', 'shop_receipts', 'order_offers']) assert.ok(!names.includes(gone), `${gone} is dropped`)
      assert.deepEqual((await db.collection('notices').find({}).toArray()).map((doc: { _id: unknown }) => doc._id), ['ntc_plan'], 'only the notices of new orders go')
      assert.deepEqual((await db.collection('events').find({ _id: { $in: ['evt_order', 'evt_login'] } } as never).toArray()).map((doc: { _id: unknown }) => doc._id), ['evt_login'], 'only the log’s lines about orders go')
      // Templates: the products block and what it held go; a private message left with no block is off; nothing else changes.
      const shop = await db.collection('templates').findOne({ _id: 'tpl_shop' } as never)
      assert.deepEqual([shop?.blocks, shop?.dm, 'products' in (shop ?? {}), 'order' in (shop ?? {}), shop?.images], [['text', 'images'], true, false, false, [a]])
      const cards = await db.collection('templates').findOne({ _id: 'tpl_cards' } as never)
      assert.deepEqual([cards?.blocks, cards?.dm, 'products' in (cards ?? {})], [[], false, false])
      assert.deepEqual((await store.findTemplate('tpl_cards'))?.dm, false)
      assert.deepEqual((await db.collection('templates').findOne({ _id: 'tpl_plain' } as never))?.blocks, ['text'])
      assert.ok(!(await db.collection('templates').listIndexes().toArray()).some((index: { name?: string }) => index.name === 'products.images_1'), 'the products’ index is dropped')
      // Offers: the cards still to send, the order line and the commenter's name go; what else waits still goes.
      const waiting = await db.collection('image_offers').findOne({ _id: `io_${'a'.repeat(24)}` } as never)
      assert.deepEqual([waiting?.rest, 'buyerName' in (waiting ?? {}), waiting?.status], [{ blocks: ['text', 'images'], text: 'Price', voice: null, images: [g] }, false, 'pending'])
      const sent = await db.collection('image_offers').findOne({ _id: `io_${'b'.repeat(24)}` } as never)
      assert.deepEqual([sent?.rest, 'buyerName' in (sent ?? {})], [{ blocks: [], text: '', voice: null, images: [] }, false])
      // Comments: the mark of asking to order and a Facebook commenter's name go; an Instagram username stays (the mention).
      const facebook = await db.collection('reply_jobs').findOne({ _id: '1001_5001_7001' } as never)
      assert.deepEqual([facebook?.fromName, 'order' in (facebook ?? {}), facebook?.topics], [null, false, ['price']])
      assert.equal((await db.collection('reply_jobs').findOne({ _id: '18000000000000001' } as never))?.fromName, 'sara.shop')
      // The products' pictures that nothing else uses go; a picture the template or a waiting offer still uses stays.
      const left = (await db.collection('media').find({}, { projection: { _id: 1 } }).toArray()).map((doc: { _id: unknown }) => doc._id).sort()
      assert.deepEqual(left, [a, g, h].sort())

      // Running it again (every start) changes nothing and fails on nothing.
      await store.prepare(now)
      assert.deepEqual((await db.collection('notices').find({}).toArray()).map((doc: { _id: unknown }) => doc._id), ['ntc_plan'])
      assert.deepEqual((await db.collection('templates').findOne({ _id: 'tpl_shop' } as never))?.blocks, ['text', 'images'])
      assert.deepEqual((await db.collection('media').find({}, { projection: { _id: 1 } }).toArray()).map((doc: { _id: unknown }) => doc._id).sort(), [a, g, h].sort())
    } finally {
      await raw.close()
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('plans 5 days from their end are found until their owner is told (again for a new end); push subscriptions and keys are kept', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const now = new Date('2026-11-28T10:00:00Z')
      const day = 24 * 60 * 60 * 1000
      const plan = (endsIn: number): PagePlan => ({ packageId: 'basic', postLimit: 10, startsAt: new Date(now.getTime() - 20 * day), endsAt: new Date(now.getTime() + endsIn * day), orderId: null, source: 'admin', closedAt: null })
      const page = (id: string, pagePlan: PagePlan): Page => ({ id, ownerId: 'usr_1', platform: 'facebook', externalId: null, name: id, url: null, status: 'active', plan: pagePlan, freeTrialAt: null, createdAt: now, updatedAt: now })
      // Saved as before the field existed (none at all), and one already told of its end.
      await store.createPage(page('pg_soon', plan(3)))
      await store.createPage(page('pg_later', plan(9)))
      await store.createPage(page('pg_past', plan(-1)))
      const told = plan(4)
      await store.createPage(page('pg_told', { ...told, endingNoticeFor: told.endsAt }))
      const until = new Date(now.getTime() + 5 * day)
      assert.deepEqual((await store.listEndingPlans(now, until, 10)).map((item) => item.id), ['pg_soon'])
      const soon = (await store.findPage('pg_soon'))?.plan as PagePlan
      await store.updatePage('pg_soon', { plan: { ...soon, endingNoticeFor: soon.endsAt } }, now)
      assert.deepEqual(await store.listEndingPlans(now, until, 10), [])
      // Its end moved: found again, for the new end.
      await store.updatePage('pg_soon', { plan: { ...soon, endingNoticeFor: soon.endsAt, endsAt: new Date(now.getTime() + 4 * day) } }, now)
      assert.deepEqual((await store.listEndingPlans(now, until, 10)).map((item) => item.id), ['pg_soon'])

      // One record per browser (its endpoint, a long address), replaced when it subscribes again.
      const subscription = { endpoint: `https://fcm.googleapis.com/fcm/send/${'x'.repeat(600)}`, userId: 'usr_1', sessionId: 's1', p256dh: 'key', auth: 'secret', lang: 'ckb' as const, createdAt: now, updatedAt: now }
      await store.savePushSubscription(subscription)
      await store.savePushSubscription({ ...subscription, sessionId: 's2', lang: 'en' })
      assert.deepEqual(await store.listPushSubscriptions('usr_1'), [{ ...subscription, sessionId: 's2', lang: 'en' }])
      assert.deepEqual(await store.listPushSubscriptions('usr_2'), [])
      assert.equal(await store.deletePushSubscription(subscription.endpoint), true)
      assert.equal(await store.deletePushSubscription(subscription.endpoint), false)
      await store.savePushSubscription(subscription)
      assert.equal(await store.deletePushSubscriptionsOf('usr_1'), 1)
      // The keys: kept once, whoever saves first; beside the app's settings, which stay as they were.
      const settings = await store.getAppSettings()
      assert.equal(await store.getPushKeys(), null)
      const first = { publicKey: 'public-1', privateKey: 'private-1', createdAt: now }
      assert.deepEqual(await store.savePushKeys(first), first)
      assert.deepEqual(await store.savePushKeys({ publicKey: 'public-2', privateKey: 'private-2', createdAt: now }), first)
      assert.deepEqual(await store.getPushKeys(), first)
      assert.deepEqual(await store.getAppSettings(), settings)
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })

  test('an account deleted: its pages with their links, posts’ settings and replies, its log and the account go, as in the in-memory store; the free plan’s marks stay, the earliest time kept', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const now = new Date('2026-12-06T10:00:00Z')
      const user = (id: string): User => ({ id, email: null, name: id, role: 'user', status: 'active', passwordHash: null, facebookId: `fb_${id}`, phone: null, createdAt: now, updatedAt: now, lastLoginAt: now })
      const page = (id: string, ownerId: string): Page => ({ id, ownerId, platform: 'facebook', externalId: `ext_${id}`, name: id, url: null, status: 'active', plan: null, freeTrialAt: null, createdAt: now, updatedAt: now })
      const line = (id: string, userId: string): LogEvent => ({ id, at: now, kind: 'activity', action: 'auth.login', userId, ip: null, path: null, status: null, message: null, requestId: null, details: {} })
      const memory = new MemoryStore()
      for (const target of [store, memory]) {
        await target.createUser(user('usr_gone'))
        await target.createUser(user('usr_kept'))
        for (const [id, owner] of [['pg_a', 'usr_gone'], ['pg_b', 'usr_gone'], ['pg_c', 'usr_kept']] as const) {
          await target.createPage(page(id, owner))
          await target.savePageLink({ pageId: id, token: 'sealed', connectedBy: 'fb', tasks: [], subscribed: true, fields: [], problem: null, updatedAt: now })
          await target.savePostSetting({ id: `${id}:1_2`, pageId: id, postId: '1_2', active: true, autoLike: false, templateId: null, activatedAt: now, caption: '', image: null, link: null, reel: false, postedAt: null, updatedAt: now })
          await target.addReplyJob(job(`job_${id}`, '2026-12-06T09:00:00Z', { pageId: id }))
        }
        await target.addEvent(line('ev_gone', 'usr_gone'))
        await target.addEvent(line('ev_kept', 'usr_kept'))

        assert.equal(await target.deletePagesOf('usr_gone'), 2)
        assert.equal(await target.deleteEventsOf('usr_gone'), 1)
        assert.equal(await target.deleteUser('usr_gone'), true)
        assert.equal(await target.deleteUser('usr_gone'), false)
        assert.equal(await target.findUserById('usr_gone'), null)
        assert.equal((await target.findUserById('usr_kept'))?.id, 'usr_kept')
        assert.deepEqual((await target.findPagesByIds(['pg_a', 'pg_b', 'pg_c'])).map((item) => item.id), ['pg_c'])
        assert.deepEqual((await target.listPageLinks(['pg_a', 'pg_b', 'pg_c'])).map((item) => item.pageId), ['pg_c'])
        for (const id of ['pg_a', 'pg_b']) {
          assert.deepEqual(await target.listPostSettings(id), [])
          assert.equal(await target.findReplyJob(`job_${id}`), null)
        }
        assert.equal((await target.listPostSettings('pg_c')).length, 1)
        assert.ok(await target.findReplyJob('job_pg_c'))
        assert.deepEqual((await target.listEvents({ limit: 10 })).map((item) => item.id), ['ev_kept'])

        // The marks: made once, the earliest time kept, found by their ids.
        await target.saveFreeMarks([{ id: 'a'.repeat(64), at: new Date('2026-12-01T00:00:00Z') }, { id: 'b'.repeat(64), at: now }])
        await target.saveFreeMarks([{ id: 'a'.repeat(64), at: now }, { id: 'b'.repeat(64), at: new Date('2026-11-01T00:00:00Z') }])
        const marks = (await target.findFreeMarks(['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)])).sort((x, y) => x.id.localeCompare(y.id))
        assert.deepEqual(marks, [
          { id: 'a'.repeat(64), at: new Date('2026-12-01T00:00:00Z') },
          { id: 'b'.repeat(64), at: new Date('2026-11-01T00:00:00Z') },
        ])
        assert.deepEqual(await target.findFreeMarks([]), [])
      }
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
      assert.equal(old.instagram, false, 'Instagram is not offered to every customer until an admin says so')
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

  test('an order is found by any of its FastPay ids; paying it online is kept with it', async () => {
    const { connectMongo } = await import('../src/mongo.ts')
    const name = `welambot_test_${randomBytes(4).toString('hex')}`
    const store = await connectMongo(`${URL}/${name}`, silentLogger, 'welambot-test')
    try {
      const at = new Date('2026-12-01T10:00:00Z')
      const order = (id: string): Order => ({ id, userId: 'usr_1', pageId: 'pag_a', packageId: 'pro3', months: 3, amount: 35000, status: 'pending' as const, method: 'fastpay' as const, note: '', createdAt: at, updatedAt: at, paidAt: null, createdBy: 'usr_1' })
      await store.createOrder(order('ord_a'))
      await store.createOrder(order('ord_b'))
      assert.equal(await store.findOrderByFastpayId('WBfirst12345'), null, 'orders without FastPay ids')
      await store.updateOrder('ord_a', { fastpay: { attempts: ['WBfirst12345', 'WBsecond1234'], paidId: null, transactionId: null } }, at, 'pending')
      assert.equal((await store.findOrderByFastpayId('WBfirst12345'))?.id, 'ord_a')
      assert.equal((await store.findOrderByFastpayId('WBsecond1234'))?.id, 'ord_a')
      assert.equal(await store.findOrderByFastpayId('WBother12345'), null)
      // Waiting and tried with FastPay since a moment: only ord_a (ord_b was never tried).
      assert.deepEqual((await store.listWaitingFastpayOrders(new Date(at.getTime() - 60_000), 10)).map((item) => item.id), ['ord_a'])
      assert.deepEqual(await store.listWaitingFastpayOrders(new Date(at.getTime() + 60_000), 10), [])
      const paid = await store.updateOrder('ord_a', { status: 'paid', paidAt: at, fastpay: { attempts: ['WBfirst12345', 'WBsecond1234'], paidId: 'WBsecond1234', transactionId: 'GW123' } }, at, 'pending')
      assert.deepEqual(paid?.fastpay, { attempts: ['WBfirst12345', 'WBsecond1234'], paidId: 'WBsecond1234', transactionId: 'GW123' })
      assert.equal(await store.updateOrder('ord_a', { status: 'paid' }, at, 'pending'), null, 'once')
      assert.deepEqual(await store.listWaitingFastpayOrders(new Date(0), 10), [], 'paid: no longer waiting')
      assert.equal((await store.findOrder('ord_b'))?.fastpay, undefined)
      // Cancelled by its customer: still checked on (a payment may still come); by an admin: not.
      await store.createOrder(order('ord_c'))
      await store.createOrder(order('ord_d'))
      await store.updateOrder('ord_c', { status: 'cancelled', cancelledBy: 'customer', fastpay: { attempts: ['WQthird12345'], paidId: null, transactionId: null } }, at, 'pending')
      await store.updateOrder('ord_d', { status: 'cancelled', cancelledBy: 'admin', fastpay: { attempts: ['WQfourth1234'], paidId: null, transactionId: null } }, at, 'pending')
      assert.deepEqual((await store.listWaitingFastpayOrders(new Date(0), 10)).map((item) => item.id), ['ord_c'])
    } finally {
      await store.dropDatabaseForTests()
      await store.close()
    }
  })
})
