import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const port = 20000 + Math.floor(Math.random() * 20000)
const base = 'http://127.0.0.1:' + port
let server

before(async () => {
  server = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: 'inherit'
  })
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw Error('Server exited during startup')
    const response = await fetch(base + '/health').catch(() => null)
    if (response?.ok) return
    await delay(100)
  }
  throw Error('Server did not start')
})

after(() => server?.kill())

test('visitors can open the form without a cookie', async () => {
  const page = await fetch(base + '/')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Get download links/)
})

const example = 'https://youtu.be/aqz-KE-bpKQ'
for (const [label, body] of [
  ['unrelated host', { links: ['https://example.org/watch?v=aqz-KE-bpKQ'] }],
  ['lookalike domain', { links: ['https://x.com.example.org/user/status/123'] }],
  ['invalid video ID', { links: ['https://youtu.be/123'] }],
  ['unsupported format', { links: [example], ext: 'exe' }],
  ['unsupported quality', { links: [example], quality: '9999' }],
  ['oversized batch', { links: Array(6).fill(example) }]
]) {
  test('rejects ' + label, async () => {
    const response = await fetch(base + '/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ext: 'mp4', ...body })
    })
    assert.equal(response.status, 400)
  })
}

test('unknown downloads return 404', async () => {
  assert.equal((await fetch(base + '/download/missing')).status, 404)
})
