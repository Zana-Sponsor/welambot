// Full images of the server (Contabo snapshots), through Contabo's API.
//
//   node contabo-image.mjs snapshot         take an image now; the oldest automatic one makes room
//   node contabo-image.mjs list             list the images
//   node contabo-image.mjs restore-latest   put the whole server back as it was in the newest image
//   node contabo-image.mjs drill            recovery drill: an image now, then the whole server back to it
//   node contabo-image.mjs status           the server's state at Contabo (running, stopped, being restored…)
//   node contabo-image.mjs start            starts the server if Contabo says it is stopped (nothing otherwise)
//
// Settings (GitHub secrets): CONTABO_CLIENT_ID, CONTABO_CLIENT_SECRET, CONTABO_API_USER (the e-mail of the
// Contabo account), CONTABO_API_PASSWORD, and VPS_HOST (to find this server among the account's).
// Prints GitHub annotations; never prints a secret.

import { randomUUID } from 'node:crypto'

const AUTH_URL = process.env.CONTABO_AUTH_URL ?? 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
const API_URL = process.env.CONTABO_API_URL ?? 'https://api.contabo.com'
/** How many images the plan keeps (Cloud VPS 6: 2). */
const SLOTS = Number(process.env.CONTABO_SNAPSHOT_SLOTS ?? 2)
const AUTO = 'auto-'
/** Images taken from the admin console (server/deploy/bin/ops.py): made by Welambot too, so they take turns. */
const ADMIN = 'admin-'

const notice = (title, message) => console.log(`::notice title=${title}::${message}`)
const fail = (message) => {
  console.log(`::error title=Server image::${message}`)
  process.exit(1)
}

const required = ['CONTABO_CLIENT_ID', 'CONTABO_CLIENT_SECRET', 'CONTABO_API_USER', 'CONTABO_API_PASSWORD', 'VPS_HOST']

async function token() {
  const body = new URLSearchParams({
    client_id: process.env.CONTABO_CLIENT_ID,
    client_secret: process.env.CONTABO_CLIENT_SECRET,
    username: process.env.CONTABO_API_USER,
    password: process.env.CONTABO_API_PASSWORD,
    grant_type: 'password',
  })
  const response = await fetch(AUTH_URL, { method: 'POST', body, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) fail(`Contabo refused the API sign-in (${response.status}); check the four CONTABO_ secrets`)
  const { access_token: accessToken } = await response.json()
  if (!accessToken) fail('Contabo answered the API sign-in without a token')
  return accessToken
}

function api(accessToken) {
  return async (method, path, body) => {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, 'x-request-id': randomUUID(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    })
    const text = await response.text()
    if (!response.ok) {
      let detail = ''
      try {
        detail = JSON.parse(text).message ?? ''
      } catch {
        // Not JSON.
      }
      throw new Error(`${method} ${path.replace(/\d{5,}/g, '…')}: ${response.status} ${String(detail).slice(0, 160)}`)
    }
    return text ? JSON.parse(text) : {}
  }
}

/** This server among the account's servers, found by its address. */
async function findInstance(call) {
  const host = process.env.VPS_HOST.trim()
  const { data = [] } = await call('GET', '/v1/compute/instances?size=100')
  const instance = data.find((item) => item.ipConfig?.v4?.ip === host || item.ipConfig?.v6?.ip === host)
  if (!instance) fail('No server with the VPS_HOST address in this Contabo account')
  return instance.instanceId
}

async function listImages(call, instanceId) {
  const { data = [] } = await call('GET', `/v1/compute/instances/${instanceId}/snapshots?size=50`)
  return data.slice().sort((a, b) => Date.parse(a.createdDate) - Date.parse(b.createdDate))
}

/** An image's name, and the day it was made (Erbil time). */
const erbil = (date, options) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', hourCycle: 'h23', ...options }).format(date)
const label = (image) => `${image.name} (${erbil(new Date(image.createdDate), { year: 'numeric', month: '2-digit', day: '2-digit' })})`

async function main() {
  const command = process.argv[2] ?? ''
  if (!['snapshot', 'list', 'restore-latest', 'drill', 'status', 'start'].includes(command)) fail(`unknown command "${command}"`)
  const missing = required.filter((name) => !process.env[name])
  if (missing.length) {
    // Not set up yet: nothing to do (a scheduled run should not fail every day for that).
    notice('Server image not set up', `Add the GitHub secrets ${missing.join(', ')} to take images automatically.`)
    return
  }
  const call = api(await token())
  const instanceId = await findInstance(call)
  const images = await listImages(call, instanceId)

  if (command === 'list') {
    notice('Server images', images.length ? images.map(label).join(' · ') : 'none yet')
    return
  }

  if (command === 'status' || command === 'start') {
    const { data: [instance] = [] } = await call('GET', `/v1/compute/instances/${instanceId}`)
    const state = String(instance?.status ?? 'unknown')
    const facts = [`status ${state}`, instance?.productName ?? instance?.productId, instance?.region, instance?.osType].filter(Boolean).join(' · ')
    notice('Server at Contabo', `${facts}; images: ${images.length ? images.map(label).join(' · ') : 'none'}`)
    if (command === 'start') {
      if (state !== 'stopped') {
        notice('Server start', `not started: Contabo says it is ${state}, not stopped`)
        return
      }
      await call('POST', `/v1/compute/instances/${instanceId}/actions/start`, {})
      notice('Server start', 'Contabo is starting the server; it answers again in a minute or two')
    }
    return
  }

  if (command === 'restore-latest') {
    const latest = images.at(-1)
    if (!latest) fail('There is no image to go back to')
    await call('POST', `/v1/compute/instances/${instanceId}/snapshots/${latest.snapshotId}/rollback`, {})
    notice('Server restored', `The server is going back to ${label(latest)}; it restarts in a few minutes.`)
    return
  }

  const name = await snapshot(call, instanceId, images)
  if (command === 'snapshot') {
    notice('Server image taken', `${name}; Contabo keeps each image 30 days, and this keeps the newest ${SLOTS}.`)
    return
  }

  // drill: the whole server back to the image just taken (same data, so nothing is lost); Contabo accepts
  // the rollback once the image is complete, so it is tried for up to ten minutes.
  let image
  for (let attempt = 0; attempt < 24 && !image; attempt += 1) {
    image = (await listImages(call, instanceId)).filter((item) => item.name === name).at(-1)
    if (!image) await sleep(5000)
  }
  if (!image) fail(`the new image ${name} did not appear`)
  const started = Date.now()
  for (;;) {
    try {
      await call('POST', `/v1/compute/instances/${instanceId}/snapshots/${image.snapshotId}/rollback`, {})
      break
    } catch (error) {
      if (Date.now() - started > 10 * 60_000) throw error
      console.log(`the image is not ready yet (${error instanceof Error ? error.message : error}); trying again in 30 s`)
      await sleep(30_000)
    }
  }
  notice('Image drill', `${name} taken; the whole server is going back to it now`)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Takes an image, first removing the oldest one Welambot made (nightly or from the console) if the plan's
 * slots are full; images made by hand in Contabo's panel are never removed. Returns its name.
 */
async function snapshot(call, instanceId, images) {
  const auto = images.filter((image) => String(image.name).startsWith(AUTO) || String(image.name).startsWith(ADMIN))
  let free = SLOTS - images.length
  while (free < 1 && auto.length) {
    const oldest = auto.shift()
    await call('DELETE', `/v1/compute/instances/${instanceId}/snapshots/${oldest.snapshotId}`)
    console.log(`removed ${label(oldest)}`)
    free += 1
  }
  if (free < 1) fail('Both image slots hold images made by hand; delete one in the Contabo panel')
  // Named by the time in Erbil, e.g. auto-20261128-2055.
  const now = new Date()
  const stamp = `${erbil(now, { year: 'numeric', month: '2-digit', day: '2-digit' }).replaceAll('-', '')}-${erbil(now, { hour: '2-digit', minute: '2-digit' }).replace(':', '')}`
  const name = `${AUTO}${stamp}`
  await call('POST', `/v1/compute/instances/${instanceId}/snapshots`, { name, description: 'Welambot: full image of the server, taken automatically' })
  return name
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
