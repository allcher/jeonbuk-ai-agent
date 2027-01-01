import assert from 'node:assert/strict'
import { existsSync, writeFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'omni-'))
const profile = join(base, 'profile')
const room = join(base, '작업실')
const home = join(base, 'home')
const leader = join(profile, 'bots', 'lead')
for (const dir of [room, home, leader]) {
  mkdirSync(dir, { recursive: true })
}
process.env.JBAI_WORKROOM = room
const bots = new Map([['lead', { id: 'lead', name: '비서', agent: 'opencode', folder: 'lead' }]])
let changed = 0
let body
let count = 0
const bridge = await startBridge({
  teacher: true,
  profile,
  home,
  repo: resolve('.'),
  places: { homes: [], known: [], reserved: [] },
  models: [{ id: 'claude-haiku-5-5', label: '모의' }],
  sessionBot: (id) => id,
  lookup: (id) => bots.get(id),
  requireKey() {},
  filesChanged() {
    changed++
  },
  botService: {
    async create(name) {
      if (name === '생성 실패') {
        throw new Error('이름 중복')
      }
      const id = `bot${++count}`
      const bot = { name, id, agent: name === '연결 실패' ? 'other' : 'opencode' }
      bots.set(id, bot)
      return bot
    },
    async remove(id) {
      assert.ok(bots.delete(id))
    }
  },
  forward(bytes) {
    body = JSON.parse(bytes)
    return Response.json({ content: [{ type: 'text', text: '확인' }] })
  }
})
try {
  const { desk, tickets, rooms } = bridge
  await desk.handle({ action: 'workroom' })
  await desk.handle({ action: 'assistant', botId: 'lead' })
  const url = bridge.environment.JBAI_BRIDGE
  process.env.JBAI_BRIDGE = url
  const { tool } = await Classroom()
  function open(id) {
    const ticket = tickets.issue(id)
    tickets.started(ticket, { onExit() {} })
    return ticket
  }
  const ticket = open('lead')
  async function ask(t, turn) {
    const res = await fetch(`${url}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': t, 'x-jbai-turn': String(turn) },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        messages: Array.from({ length: turn }, (_, i) => ({ role: 'user', content: '부탁 ' + i })),
        tools: [{ name: 'school_folder' }, { name: 'school_list' }]
      }),
      signal: AbortSignal.timeout(10000)
    })
    assert.equal(res.status, 200)
    await res.text()
    return body
  }
  process.env.JBAI_TICKET = ticket
  const make = async (name, extra = {}) =>
    JSON.parse(await tool.school_folder.execute({ name, ...extra }, {}))
  assert.throws(() => open('unknown'))
  await assert.rejects(rooms.operate('invalid', 'school_folder', { name: '없음' }, () => true))
  await assert.rejects(make('부탁 전'))
  const first = await ask(ticket, 1)
  assert.ok(first.tools.some((t) => t.name === 'school_folder'))
  await assert.rejects(make('../밖'))
  await assert.rejects(make('정리할 파일'))
  for (const name of ['생성 실패', '연결 실패']) {
    await assert.rejects(make(name))
    assert.ok(!existsSync(join(room, name)))
    assert.equal(bots.size, 1)
  }
  const map = () => readFileSync(join(leader, '봇 지도.md'), 'utf8')
  const before = changed
  assert.ok((await make('체험학습', { introduction: '김민수 비밀.hwpx' })).created)
  assert.ok(changed > before)
  assert.match(map(), /체험학습 자료를 맡습니다/)
  assert.doesNotMatch(map(), /김민수|hwpx/)
  const row = rooms.catalog.data.folders[0]
  const mail = await rooms.operate(
    ticket,
    'school_mail',
    { action: 'handoff', recipient: row.name, message: '자료 준비' },
    () => true
  )
  assert.equal(mail.recipient, row.botId)
  await rooms.operate(ticket, 'school_mail', { receipt: mail.receipt, failed: true }, () => true)
  const folder = open(row.botId)
  assert.ok(!(await ask(folder, 1)).tools.some((t) => t.name === 'school_folder'))
  await assert.rejects(
    rooms.operate(folder, 'school_folder', { name: '금지' }, () => true),
    /만능봇/
  )
  tickets.revoke(folder)
  assert.equal((await make('체험- 학습', { difference: '다른 일' })).recipient, row.name)
  assert.equal((await make('현장체험학습')).recipient, row.name)
  assert.ok((await make('현장체험학습', { difference: '별도 학년의 업무' })).created)
  const results = await Promise.all(
    ['미술', '음악', '체육', '과학', '수학'].map((name) => make(name))
  )
  assert.equal(results.filter((r) => r.created).length, 4)
  assert.equal(results.filter((r) => r.limit).length, 1)
  assert.equal(rooms.catalog.data.folders.length, 6)
  assert.deepEqual((await ask(ticket, 1)).system, first.system)
  const second = await ask(ticket, 2)
  assert.deepEqual(second.system, first.system)
  assert.match(JSON.stringify(second.messages.at(-1)), /현장체험학습/)
  assert.deepEqual((await ask(ticket, 3)).system, second.system)
  assert.ok((await make('미디어')).created)
  await desk.handle({ action: 'introduction', id: row.id, value: '버스 예약과 숙소 배정' })
  assert.match(map(), /버스 예약과 숙소 배정/)
  assert.match(JSON.stringify((await ask(ticket, 4)).messages.at(-1)), /버스 예약과 숙소 배정/)
  await desk.handle({ action: 'introduction', id: row.id, value: '김민수' })
  assert.doesNotMatch(map(), /김민수/)
  for (const dir of [row.root, rooms.catalog.data.intake]) {
    writeFileSync(join(dir, '임시원본'), '예시')
    await desk.handle({ action: 'introduction', id: row.id, value: '임시원본 준비' })
    assert.doesNotMatch(map(), /임시원본/)
  }
  tickets.revoke(ticket)
  await desk.handle({ action: 'renameFolder', id: row.id, name: '나들이' })
  assert.match(map(), /나들이/)
  await desk.handle({ action: 'remove', id: row.id })
  assert.doesNotMatch(map(), /나들이/)
  console.log(
    '만능봇만 생성, 실패 정리, 즉시 수신자 확인, 중복·여섯 개 제한, 신호·지도·앞머리 통과'
  )
} finally {
  await bridge.close()
}
