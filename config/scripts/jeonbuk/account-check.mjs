import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { registerHooks } from 'node:module'
import { randomUUID, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { EngineTickets } from '../../../src/main/jeonbuk/tickets.mjs'
import { creditMeter } from '../../../src/main/jeonbuk/credit-meter.mjs'
import { clearSavedCopy, keyConnection } from '../../../src/main/jeonbuk/key-connection.ts'

let latest
const meter = creditMeter(
  (reading) => {
    latest = reading
  },
  async () => {}
)
meter.balance({ status: 'ready', remaining: 700 })
const one = meter.start({ botId: 'a', name: '과학' }, 'claude-haiku-5-5', 1)
const two = meter.start({ botId: 'b', name: '수학' }, 'claude-sonnet-5-6', 1)
const fragment = Buffer.from(
  'data: {"type":"message_start","message":{"usage":{"input_tokens":1000,"cache_read_input_tokens":200}}}\r\ndata: {"usage":{"output_tokens":10}}\n'
)
for (const byte of fragment) {
  one.write(Uint8Array.of(byte))
}
assert.equal(latest.bots[0].amount, 0.107)
one.write(Buffer.from('data: {"usage":{"output_tokens":20}}\n'))
two.write(
  Buffer.from(
    'data: {"type":"message_delta","usage":{"output_tokens":100},"billing":{"deducted_credit":"2.4517"}}\n'
  )
)
two.finish()
assert.equal(latest.active, 1)
one.finish()
assert.deepEqual(latest.bots, [
  { id: 'a', name: '과학', amount: 0.112, estimated: true, unknown: false },
  { id: 'b', name: '수학', amount: 2.4517, estimated: false, unknown: false }
])
meter.balance({ status: 'offline' })
assert.equal(latest.last.remaining, 700)
assert.equal(latest.failed, true)
let reduced
const stream = creditMeter(
  (state) => {
    reduced = state
  },
  async () => stream.balance({ status: 'ready', remaining: 698.68 })
)
stream.balance({ status: 'ready', remaining: 700 })
const noBill = stream.start({ botId: 'g', name: '과학' }, 'compatible', 1, {
  input: 0.1,
  output: 0.5,
  cache: 0.01
})
noBill.write(
  Buffer.from(
    'data: {"usage":{"prompt_tokens":8000,"completion_tokens":200,"prompt_tokens_details":{"cached_tokens":1000}}}\n'
  )
)
assert.equal(reduced.bots[0].amount, 0.81)
noBill.finish()
await new Promise((resolve) => setImmediate(resolve))
assert.deepEqual(reduced.bots[0], {
  id: 'g',
  name: '과학',
  amount: 1.32,
  estimated: true,
  unknown: false
})
stream.balance({ status: 'ready', remaining: 680 })
assert.equal(reduced.bots[0].amount, 1.32)
const old = meter.start({ botId: 'a', name: '과학' }, 'claude-haiku-5-5', 2)
assert.equal(latest.bots.length, 1)
meter.reset()
old.finish(8)
assert.equal(latest.last, undefined)
assert.deepEqual(latest.bots, [])

assert(process.argv[2] && process.platform === 'win32')
const shared = new URL('../../../src/shared/jeonbuk.ts', import.meta.url)
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('jeonbuk-product.json')) {
      return { ...next(specifier, context), importAttributes: { type: 'json' } }
    }
    return specifier === '#shared/jeonbuk'
      ? { shortCircuit: true, url: shared.href }
      : next(specifier, context)
  }
})
const { jeonbuk } = await import(shared)
const {
  bindJeonbukStorage,
  forgetSchoolKey,
  jeonbukCredits,
  forwardMessage,
  requireJeonbukKey,
  schoolModels
} = await import('../../../src/main/jeonbuk.ts')
hook.deregister()
const dir = mkdtempSync(join(resolve(process.argv[2]), 'account-'))
const stored = join(dir, 'jeonbuk-key.bin')
const sample = join(dir, 'school-catalog.json')
const conversation = join(dir, 'conversation.txt')
writeFileSync(conversation, '이어 볼 대화')
writeFileSync(sample, '{"folders":[]}')
let expected = randomUUID()
let requests = 0
let state
let mode = 200
let waiting
let remaining = 100
const local = createServer(async (req, res) => {
  const credits = req.url === '/credits/'
  const matches =
    req.url !== '/claude/v1/messages'
      ? req.headers.authorization === `Bearer ${expected}`
      : req.headers['x-api-key'] === expected
  if (!matches) {
    res.writeHead(401).end()
    return
  }
  requests++
  if (req.url === '/models/') {
    res.end(
      JSON.stringify({
        data: [
          {
            id: 'claude-haiku-5-5',
            type: 'llm',
            pricing: { per_tokens: 1000000, input: 0.1, output: 0.5 }
          },
          { id: 'other', type: 'audio' },
          { id: 'unknown', type: 'image' },
          { id: 'gemini-3.1-flash-lite-image', type: 'image' },
          { id: 'z-image-turbo', type: 'image' },
          { id: 'bytedance/seedance-1.0-pro/fast', type: 'video' }
        ]
      })
    )
    return
  }
  if (req.url === '/estimate/') {
    let text = ''
    for await (const bytes of req) {
      text += bytes
    }
    const { kind, model, prompt } = JSON.parse(text)
    assert.equal(prompt, undefined)
    res.end(
      JSON.stringify({
        kind,
        model,
        credits: model === 'unknown' ? null : kind === 'image' ? 5 : 31.64,
        bound: 'exact'
      })
    )
    return
  }
  if (credits) {
    res.writeHead(200).end(JSON.stringify({ total: { remaining } }))
  } else if (mode === 0) {
    waiting()
  } else {
    res.writeHead(mode).end(mode === 200 ? '성공' : expected)
  }
})
const tickets = new EngineTickets({ byBot: () => ({ id: 'folder' }) }, () => 'test')
const mock = new Map()
const storage = {
  isEncryptionAvailable: () => true,
  encryptString(text) {
    const protectedValue = randomBytes(32)
    mock.set(protectedValue.toString('hex'), text)
    return protectedValue
  },
  decryptString(bytes) {
    return mock.get(bytes.toString('hex'))
  }
}
try {
  local.listen(0, '127.0.0.1')
  await once(local, 'listening')
  jeonbuk.gateway = `http://127.0.0.1:${local.address().port}`
  bindJeonbukStorage(dir, storage, {
    notify: (info) => {
      state = info.status
    },
    stop: () => tickets.stopEngines()
  })
  const send = () => forwardMessage(Buffer.from('{}'), AbortSignal.timeout(5000))
  const check = async () => assert.equal((await jeonbukCredits(expected)).status, 'ready')
  assert.equal((await jeonbukCredits()).status, 'missing')
  let copied = randomBytes(20).toString('hex')
  const pasted = copied
  const readCopy = async () => copied
  const clearCopy = async (unchanged) => {
    if (await unchanged()) {
      copied = ''
    }
  }
  const ready = { status: 'ready', remaining: 100 }
  await clearSavedCopy({ status: 'invalid' }, pasted, readCopy, clearCopy)
  assert.equal(copied, pasted)
  await clearSavedCopy(ready, pasted, readCopy, async (unchanged) => {
    copied = '다음에 복사한 문장'
    await clearCopy(unchanged)
  })
  assert.equal(copied, '다음에 복사한 문장')
  copied = pasted
  await clearSavedCopy(ready, pasted, readCopy, clearCopy)
  assert.equal(copied, '')
  copied = randomBytes(20).toString('hex')
  let reads = 0
  const connect = () =>
    keyConnection(
      async () => {
        reads++
        return copied
      },
      jeonbukCredits,
      clearCopy
    )
  const first = connect()
  assert.equal(reads, 1)
  const previousCopy = copied
  assert.equal(await first.preview(), undefined)
  copied = '새 글'
  assert.equal(await first.preview(), undefined)
  copied = previousCopy
  assert.equal(await first.preview(), undefined)
  for (copied of [
    '복사한 문장',
    'a'.repeat(19),
    'b'.repeat(201),
    'c '.repeat(30),
    `${'d'.repeat(20)}\nabc`,
    `${'e'.repeat(20)}+xyz`
  ]) {
    assert.equal(await first.preview(), undefined)
  }
  copied = `sk-${'a'.repeat(17)}`
  const old = await first.preview()
  assert.equal(old.suffix, 'aaaa')
  assert.deepEqual(await first.preview(), old)
  copied = '일반 문장'
  const removing = first.preview()
  assert.equal((await first.confirm(old.id)).status, 'invalid')
  assert.equal(await removing, undefined)
  copied = `sk-${'a'.repeat(17)}`
  assert.equal(await first.preview(), undefined)
  copied = `sk_${'b'.repeat(197)}`
  const wrong = await first.preview()
  assert.equal(wrong.suffix, 'bbbb')
  copied = `sk-${'c'.repeat(20)}`
  const delayed = first.preview()
  expected = `sk-${randomBytes(20).toString('hex')}_abc`
  copied = ` \t${expected}\r\n `
  const found = await first.preview()
  assert.equal(await delayed, undefined)
  assert.notEqual(wrong.id, found.id)
  assert.equal((await first.confirm(wrong.id)).status, 'invalid')
  assert.deepEqual(Object.keys(found).sort(), ['id', 'suffix'])
  assert.equal(found.suffix, expected.slice(-4))
  assert.equal((await first.confirm('틀린 번호')).status, 'invalid')
  assert.equal(requests, 0)
  assert(!existsSync(stored))
  const focus = first.preview()
  const saving = first.confirm(found.id)
  assert.equal(await focus, undefined)
  assert.equal((await first.confirm(found.id)).status, 'invalid')
  assert.equal((await saving).status, 'ready')
  assert.equal(copied, '')
  assert(!readFileSync(stored).includes(expected))
  first.close()
  const second = connect()
  copied = `sk-${'x'.repeat(20)}`
  const stale = await second.preview()
  copied = expected
  assert.equal((await second.confirm(stale.id)).status, 'invalid')
  assert.equal(requests, 1)
  const switching = second.confirm((await second.preview()).id)
  copied = '새로 복사한 글'
  assert.equal((await switching).status, 'ready')
  assert.equal(copied, '새로 복사한 글')
  copied = randomBytes(20).toString('hex')
  assert.equal((await second.confirm((await second.preview()).id)).status, 'invalid')
  assert(copied)
  assert(existsSync(stored) && existsSync(`${stored}.locked`))
  assert.equal(await second.preview(), undefined)
  copied = randomBytes(20).toString('hex')
  const cancelled = await second.preview()
  second.close()
  const before = reads
  assert.equal(await second.preview(), undefined)
  assert.equal((await second.confirm(cancelled.id)).status, 'invalid')
  assert.equal(reads, before)
  const closing = connect()
  const late = closing.preview()
  closing.close()
  assert.equal(await late, undefined)
  assert.equal((await forgetSchoolKey()).status, 'missing')
  assert(!existsSync(stored) && !existsSync(`${stored}.locked`))
  assert.equal(readFileSync(conversation, 'utf8'), '이어 볼 대화')
  assert.equal(readFileSync(sample, 'utf8'), '{"folders":[]}')
  storage.isEncryptionAvailable = () => false
  assert.equal((await jeonbukCredits(expected)).status, 'storage')
  storage.isEncryptionAvailable = () => true
  console.log(
    '복사한 키의 줄표·밑줄·앞뒤 공백, 새 키로 교체·일반 글로 취소·지난 번호 거절, 다른 글 보존과 연결 끊기 통과'
  )
  await check()
  const chat = await schoolModels.menu({ kind: 'llm' })
  assert.equal(chat.count, 1)
  assert.deepEqual(chat.rows[0].rates, { input: 0.1, output: 0.5 })
  const pictures = await schoolModels.menu({ kind: 'image' })
  assert.equal(pictures.rows[0].price.credits, 5)
  assert.equal(pictures.rows[1].quoteOnly, true)
  assert.equal(pictures.rows[2].price, undefined)
  await assert.rejects(schoolModels.menu({ kind: 'image', pick: 'z-image-turbo' }))
  await assert.rejects(schoolModels.menu({ kind: 'image', pick: 'unknown' }))
  assert.equal((await schoolModels.menu({ kind: 'video' })).rows[0].price.credits, 31.64)
  assert.equal((await schoolModels.chosen('image')).id, 'gemini-3.1-flash-lite-image')
  assert(!readFileSync(stored).includes(expected))
  assert.equal(await (await send()).text(), '성공')
  const engine = tickets.issue('첫 대화')
  let closed = false
  tickets.started(engine, {
    onExit() {},
    close() {
      closed = true
    }
  })
  mode = 0
  const started = new Promise((resolve) => {
    waiting = resolve
  })
  const interrupted = assert.rejects(send(), { name: 'AbortError' })
  await started
  assert.equal((await forgetSchoolKey()).status, 'missing')
  await interrupted
  assert.equal(closed, true)
  assert.throws(() => tickets.require(engine))
  assert(!existsSync(stored))
  assert(!existsSync(`${stored}.locked`))
  assert.equal(readFileSync(sample, 'utf8'), '{"folders":[]}')
  const count = requests
  await assert.rejects(send())
  assert.equal(requests, count)
  expected = randomUUID()
  await check()
  expected = randomUUID()
  await check()
  mode = 200
  assert.equal(await (await send()).text(), '성공')
  for (const code of [401, 403, 402, 429]) {
    mode = code
    remaining = code === 429 ? 0 : 100
    const body = await (await send()).text()
    assert(!body.includes(expected))
    if (code === 401 || code === 403) {
      assert.equal(state, 'invalid')
      assert.throws(requireJeonbukKey)
      assert.equal((await jeonbukCredits()).status, 'invalid')
      await check()
    } else {
      assert.equal(state, 'empty')
      requireJeonbukKey()
    }
  }
  local.closeAllConnections()
  await new Promise((done) => local.close(done))
  await assert.rejects(send())
  assert.equal(state, 'offline')
  assert.equal((await jeonbukCredits()).status, 'offline')
  assert(existsSync(stored))
  console.log(
    '가짜 중계에서 키 저장·교체·삭제와 전송 중단, 폴더 보존, 401·403·402·429·연결 끊김 구분 통과'
  )
} finally {
  local.closeAllConnections()
  local.close()
  rmSync(dir, { recursive: true, force: true })
}
