import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { creditMeter } from '../../../src/main/jeonbuk/credit-meter.mjs'
import { createModelMenu } from '../../../src/main/jeonbuk/model-menu.mjs'

assert(process.argv[2])
const dir = mkdtempSync(join(resolve(process.argv[2]), 'picture-'))
const profile = join(dir, '앱')
const root = join(dir, '지어낸 그림')
mkdirSync(profile)
mkdirSync(root)
const sample =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const model = 'gemini-3.1-flash-lite-image'
let count = 0
let mode = ''
let cost = 5
const local = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) {
    body += chunk
  }
  if (req.url === '/models/') {
    return res.end(JSON.stringify({ data: [{ type: 'image', id: model }] }))
  }
  if (req.url === '/estimate/') {
    assert.deepEqual(JSON.parse(body), {
      kind: 'image',
      model,
      number_of_images: 1,
      aspect_ratio: '1:1'
    })
    return res.end(JSON.stringify({ kind: 'image', model, credits: cost, bound: 'exact' }))
  }
  if (req.method === 'POST') {
    assert.equal(req.url, '/images/generate/')
    assert.deepEqual(JSON.parse(body), {
      model,
      number_of_images: 1,
      aspect_ratio: '1:1',
      prompt: '가린 그림'
    })
    count++
    if (mode === 'deny') {
      return res.writeHead(403).end()
    }
    if (mode === 'timeout') {
      return
    }
    if (mode === 'async') {
      return res.end(
        JSON.stringify({ status: 'processing', operation_id: 'demo/a.no:1', credits_charged: 5 })
      )
    }
  } else {
    assert.equal(req.url, '/images/generate/demo/a.no:1/?model=gemini-3.1-flash-lite-image')
    if (mode === 'async') {
      return res.writeHead(503).end()
    }
  }
  res.end(
    JSON.stringify({ status: 'completed', model, data: [{ url: sample }], credits_charged: 5 })
  )
})
local.listen(0, '127.0.0.1')
await once(local, 'listening')
const signal = new AbortController().signal
async function call(path, body, stop) {
  const response = await fetch(`http://127.0.0.1:${local.address().port}/${path}`, {
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
    signal: AbortSignal.any([
      stop,
      AbortSignal.timeout(mode === 'timeout' && path === 'images/generate/' ? 300 : 5000)
    ])
  })
  if (!response.ok) {
    throw Object.assign(new Error('거절'), { status: response.status })
  }
  return response.json()
}
const session = () => signal
let notify
let current
const options = {
  profile,
  repo: process.cwd(),
  home: join(dir, 'home'),
  models: [{ id: 'demo', label: '확인' }],
  sessionBot: () => 'bot',
  lookup: () => ({ agent: 'opencode', id: 'bot', name: '지어낸 그림' }),
  requireKey() {},
  media: {
    session,
    call,
    models: createModelMenu({ session, call, chat: [] }),
    normalize: (url, lesson) =>
      lesson ? 'data:image/jpeg;base64,ZmFrZQ==' : Buffer.from(url.split(',')[1], 'base64'),
    mask: (text) => text.replace('시험', '가린'),
    balance: async () => ({ status: 'ready', remaining: 20 }),
    meter: creditMeter(
      () => {},
      async () => {}
    ),
    pollMs: 5,
    publish: (state) => {
      current = state
      notify?.(state)
    }
  }
}
let app
let ticket
async function tool(tool, args) {
  const response = await fetch(new URL('/tool', app.environment.JBAI_BRIDGE), {
    method: 'POST',
    headers: { 'x-jbai': ticket },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(5000)
  })
  return response.json()
}
function eventWhen(check) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('기록을 받지 못했습니다.')), 4000)
    notify = (state) => {
      if (check(state)) {
        clearTimeout(timeout)
        notify = undefined
        resolve(state)
      }
    }
  })
}
async function attempt(test) {
  mode = test
  cost = test === 'no-price' ? undefined : test === 'insufficient' ? 25 : 5
  const waiting = eventWhen((state) => state.pending)
  const result = tool('school_image', { prompt: '시험 그림' })
  const { pending } = await waiting
  assert.equal(pending.prompt, '가린 그림')
  assert.equal(pending.canCreate, !['no-price', 'insufficient'].includes(test))
  if (test === 'changed') {
    cost = 60
  }
  const click = () =>
    app.rooms.pictures.control({ action: 'answer', id: pending.id, allow: test !== 'cancel' })
  await Promise.all([click(), click()])
  return result
}
try {
  app = await startBridge(options)
  await app.desk.handle({ action: 'attach', root, botId: 'bot' })
  ticket = app.tickets.issue('가짜 대화')
  app.tickets.started(ticket, { onExit() {} })
  assert.match(
    (await tool('school_image', { prompt: '시험', input_images: ['사진'] })).error,
    /사진/
  )
  for (const kind of ['no-price', 'insufficient', 'cancel', 'changed']) {
    assert.match(await attempt(kind), /만들지/)
  }
  assert.equal(count, 0)
  assert.match(await attempt('deny'), /허용하지/)
  assert.match(await attempt('timeout'), /응답 시간/)
  assert.equal(count, 2)
  const result = await attempt('success')
  assert.match(result.name, /^수업 그림 .+\.png$/)
  assert.equal(count, 3)
  const id = current.records[0].id
  assert.equal(current.records[0].model, 'Nano Banana 2 Lite')
  const file = join(root, result.name)
  assert.equal((await app.rooms.pictures.control({ action: 'preview', id })).image, sample)
  const name = '작품.html'
  const text = `<img src="그림:${result.name}" alt="달">`
  assert.match(await tool('school_create', { name, text }), /만들었/)
  assert(readFileSync(join(root, name), 'utf8').includes('data:image/jpeg;base64,'))
  assert((await tool('school_read', { name })).includes(text))
  await app.rooms.pictures.control({ action: 'undo', id })
  assert(!existsSync(file))
  assert.match(await attempt('async'), /전북AI/)
  assert.equal(current.paused, true)
  app.close()
  mode = 'completed'
  app = await startBridge(options)
  const ready = eventWhen((state) => !state.busy && state.records.length === 1)
  await app.rooms.pictures.control({ action: 'list' })
  const record = (await ready).records[0]
  assert.equal(count, 4)
  const changed = join(root, record.name)
  writeFileSync(changed, '바뀐 그림')
  await assert.rejects(app.rooms.pictures.control({ action: 'undo', id: record.id }), /바뀌/)
  assert.equal(readFileSync(changed, 'utf8'), '바뀐 그림')
  for (const [teacher, botHome] of [
    [true, false],
    [false, false],
    [false, true]
  ]) {
    app.close()
    const workspace = botHome
      ? join(profile, 'bots', 'bot')
      : join(dir, teacher ? '교사 시험' : '원본 시험')
    mkdirSync(workspace, { recursive: true })
    const sessionId = teacher ? '교사용 대화' : botHome ? '원본 기본 폴더' : '원본 대화'
    app = await startBridge({ ...options, teacher })
    ticket = app.tickets.issue(sessionId, workspace)
    app.tickets.started(ticket, { onExit() {} })
    const before = count
    app.tickets.person(sessionId, '시험 그림')
    const content = teacher
      ? '시험 그림'
      : `<orca-first-run>${'안내'.repeat(1200)}</orca-first-run>\n\n시험 그림`
    const confirm = eventWhen((state) => state.pending?.direct)
    const send = () =>
      fetch(new URL('/v1/chat/completions', app.environment.JBAI_BRIDGE), {
        method: 'POST',
        headers: { authorization: `Bearer ${ticket}`, 'x-jbai-turn': '4' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
        signal: AbortSignal.timeout(6000)
      }).then((response) => response.json())
    const reply = send()
    const { pending } = await confirm
    assert.equal(pending.prompt, '가린 그림')
    assert.equal(count, before)
    await app.rooms.pictures.control({ action: 'answer', id: pending.id, allow: true })
    const text = (await reply).choices[0].message.content
    const saved = current.records[0]
    assert(text.includes(saved.name))
    assert(existsSync(join(teacher ? root : workspace, saved.name)))
    assert.equal((await send()).choices[0].message.content, text)
    assert.equal(count, before + 1)
    const inline = { action: 'inline', name: saved.name, sessionId }
    assert.equal((await app.rooms.pictures.control(inline)).image, sample)
    assert.equal(
      (await app.rooms.pictures.control({ ...inline, sessionId: '다른 대화' })).image,
      undefined
    )
    if (teacher || botHome) {
      app.close()
      app = await startBridge({ ...options, teacher: !teacher })
      assert.equal((await app.rooms.pictures.control(inline)).image, sample)
      app.close()
      app = await startBridge({ ...options, teacher })
      assert.equal((await app.rooms.pictures.control(inline)).image, sample)
    }
    await app.rooms.pictures.control({ action: 'undo', id: saved.id })
    assert.equal((await app.rooms.pictures.control(inline)).image, undefined)
  }
  console.log(
    '교사용·원본에서 그림을 직접 선택해 승인한 뒤 1장씩 저장하고, 대화별 첨부와 중복 차단, 되돌리기 통과'
  )
  console.log(
    '사진 입력 거절, 설명 가리기, 값 없음·부족·취소·값 변경 0건, 서버 거절·시간 초과·두 번 누름·재시작 합계 4건, 미리보기·HTML·되돌리기·사용자 수정 보존 통과'
  )
} finally {
  app?.close()
  local.closeAllConnections()
  local.close()
  rmSync(dir, { recursive: true, force: true })
}
