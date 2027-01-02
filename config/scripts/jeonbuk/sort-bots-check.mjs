import assert from 'node:assert/strict'
import {
  mkdirSync,
  renameSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'sort-bots-'))
const room = join(base, '작업실')
const profile = join(base, 'profile')
const home = join(base, 'home')
const inbox = join(room, '정리할 파일')
for (const dir of [room, profile, home]) {
  mkdirSync(dir)
}
process.env.JBAI_WORKROOM = room
const bots = new Map([['leader', { id: 'leader', name: '비서', agent: 'opencode' }]])
const chats = new Set()
let count = 0
let bridge
let ticket
async function open() {
  bridge = await startBridge({
    repo: resolve('.'),
    teacher: true,
    home,
    profile,
    places: { homes: [], known: [], reserved: [] },
    models: [{ id: 'claude-haiku-5-5', label: '모의' }],
    lookup: (id) => bots.get(id),
    sessionBot: (id) => id,
    requireKey() {},
    filesChanged() {},
    forward() {
      throw new Error('외부 요청 금지')
    },
    botService: {
      list: () => [...bots.values()],
      ensureHome: async () => false,
      async create(name) {
        const bot = { id: `bot${++count}`, name, agent: 'opencode' }
        bots.set(bot.id, bot)
        return bot
      },
      async remove(id) {
        assert.ok(bots.delete(id))
      },
      hasChat: (id, _row, mailOnly) => !mailOnly && chats.has(id)
    }
  })
  const { desk, tickets } = bridge
  await desk.handle({ action: 'workroom' })
  await desk.handle({ action: 'assistant', botId: 'leader' })
  ticket = tickets.issue('leader')
  tickets.started(ticket, { onExit() {} })
  process.env.JBAI_BRIDGE = bridge.environment.JBAI_BRIDGE
  process.env.JBAI_TICKET = ticket
}
const { tool } = await Classroom()
const ask = async (name, args = {}) => JSON.parse(await tool[name].execute(args, {}))
const turn = (id) => bridge.rooms.turn(bridge.tickets.require(ticket).signal, String(id))
const report = async () => (await bridge.desk.handle({ action: 'report' })).sorting
const undo = async (id) => (await bridge.desk.handle({ action: 'undo', id })).sorting
const listing = () => readdirSync(inbox).map((name) => [name, readFileSync(join(inbox, name))])
try {
  await open()
  const intake = () => bridge.desk.handle({ action: 'intakeStatus', botId: 'leader' })
  assert.equal((await intake()).hasIntakeFiles, false)
  assert.equal((await intake()).intake, inbox)
  turn(1)
  await ask('school_folder', { name: '독서' })
  await ask('school_folder', { name: '연극' })
  const made = await report()
  assert.equal(made.files.length, 2)
  assert.equal(made.foldersOnly, true)
  assert.equal(made.undoable, true)
  assert.equal((await undo(made.id)).foldersOnly, true)
  assert.equal(bots.size, 1)
  assert.ok(!existsSync(join(room, '독서')))
  turn(2)
  await ask('school_folder', { name: '기존' })
  for (const [name, text] of [
    ['가.txt', '도예 재료'],
    ['나.txt', '연극 대본'],
    ['다.txt', '독서 안내'],
    ['라.txt', '여러 활동'],
    ['마.txt', '원래 자료']
  ]) {
    writeFileSync(join(inbox, name), text)
  }
  const form = '물품 신청.hwpx'
  const application = (value) =>
    makeHwpx([
      { type: 'title', text: '신청서' },
      { type: 'table', headers: ['항목', '값'], rows: [['품목', value]] }
    ])
  writeFileSync(join(inbox, form), application(''))
  const before = listing()
  assert.equal((await intake()).hasIntakeFiles, true)
  turn(3)
  await assert.rejects(ask('school_move', { choices: [] }))
  const plan = await ask('school_sort')
  assert.equal(plan.files.length, 6)
  await assert.rejects(
    ask('school_move', { choices: [{ name: '가.txt', group: '../밖', reason: '경로' }] })
  )
  const result = await ask('school_move', {
    choices: [
      { name: form, group: '도예', reason: '재료 신청' },
      { name: '가.txt', group: '도예', reason: '도예 재료' },
      { name: '나.txt', group: '연극', reason: '대본' },
      { name: '다.txt', group: '독서', reason: '독서 모임' },
      { name: '라.txt', reason: '여러 일이 섞였어요' },
      { name: '마.txt', recipient: '기존', reason: '기존 업무' }
    ]
  })
  assert.equal(result.created.length, 3)
  assert.ok(!(await report()).foldersOnly)
  assert.deepEqual(readdirSync(inbox), ['라.txt'])
  assert.match(result.files.find((f) => f.uncertain).reason, /여러/)
  const { tickets, rooms } = bridge
  const botFor = (name) => rooms.catalog.data.folders.find((r) => r.name === name)
  const target = botFor('연극')
  const mailOnly = botFor('도예')
  for (const bot of [mailOnly, target]) {
    const id = bot === mailOnly ? 'msg_abcdef000001' : 'msg_abcdef000002'
    const sent = await rooms.operate(
      ticket,
      'school_mail',
      { recipient: bot.name, action: 'handoff', message: '자료를 확인해 주세요.' },
      () => true
    )
    assert.equal(sent.recipient, bot.botId)
    const answer = rooms.operate(ticket, 'school_mail', { receipt: sent.receipt, id }, () => true)
    chats.add(bot.botId)
    const key = tickets.issue(bot.botId)
    tickets.started(key, { onExit() {} })
    const current = rooms.turn(tickets.require(key).signal, id)
    rooms.delegations.started(bot, current, id)
    if (bot === mailOnly) {
      const filled = application('점토')
      writeFileSync(join(room, bot.name, form), filled)
      before.find(([name]) => name === form)[1] = filled
    }
    await rooms.operate(
      key,
      'school_mail',
      { action: 'reply', recipient: id, message: '확인했어요.' },
      () => true
    )
    assert.equal((await answer).state, 'done')
    tickets.revoke(key)
  }
  tickets.person(target.botId, '여기에서 계속해 주세요.')
  writeFileSync(join(room, '독서', '새 글.txt'), '보존')
  await bridge.close()
  await open()
  assert.equal((await report()).id, result.id)
  const restored = await undo(result.id)
  assert.deepEqual(listing(), before)
  assert.match(JSON.stringify(restored), /대화를 지키기/)
  assert.match(JSON.stringify(restored), /새 자료/)
  assert.equal(readFileSync(join(room, '독서', '새 글.txt'), 'utf8'), '보존')
  assert.ok(!existsSync(join(room, '도예')))
  assert.ok(bots.has(target.botId))
  assert.ok(!bots.has(mailOnly.botId))
  assert.ok(existsSync(join(room, '기존')))
  console.log('단독 생성과 묶음 되돌리기, 혼합 보류, 재시작, 새 자료·대화·기존 폴더 보존 통과')
  turn(4)
  const many = Array.from({ length: 7 }, (_, i) => `두번째${i}.txt`)
  for (const name of many) {
    writeFileSync(join(inbox, name), '업무 메모')
  }
  const snapshot = listing()
  await ask('school_sort')
  const limited = await ask('school_move', {
    choices: many.map((name, i) => ({ name, group: `갈래${i}`, reason: '서로 다른 일' }))
  })
  assert.equal(limited.created.length, 6)
  assert.match(limited.notice, /여섯/)
  assert.ok(existsSync(join(inbox, many.at(-1))))
  const busy = bridge.rooms.catalog.data.folders.find((row) => row.name === '갈래1')
  const busyTicket = bridge.tickets.issue(busy.botId)
  bridge.tickets.started(busyTicket, { onExit() {} })
  bridge.tickets.mark(busyTicket, {})
  writeFileSync(join(inbox, many[0]), '새로 둔 자료')
  const conflict = await undo(limited.id)
  assert.match(JSON.stringify(conflict), /같은 이름/)
  assert.match(JSON.stringify(conflict), /아직 일하고/)
  assert.ok(bots.has(busy.botId))
  assert.equal(readFileSync(join(inbox, many[0]), 'utf8'), '새로 둔 자료')
  assert.equal(readFileSync(join(room, '갈래0', many[0]), 'utf8'), '업무 메모')
  bridge.tickets.revoke(busyTicket)
  renameSync(join(inbox, many[0]), join(home, '보존.txt'))
  await undo(limited.id)
  assert.ok(!existsSync(join(room, '갈래0')))
  assert.deepEqual(listing(), snapshot)
  console.log('정리 중 새 폴더 여섯 개 제한과 일곱째 원본 보존 통과')
  {
    const source = process.argv[3] ? resolve(process.argv[3]) : join(base, '연습 묶음')
    if (!process.argv[3]) {
      mkdirSync(source)
      for (let i = 1; i <= 17; i++) {
        writeFileSync(join(source, `그림자 관찰 ${i}.txt`), `${i}번째 길이 ${i * 3}칸`)
      }
    }
    const samples = readdirSync(source)
    assert.equal(samples.length, 17)
    for (const name of samples) {
      copyFileSync(join(source, name), join(inbox, name))
    }
    turn(5)
    const snapshot = listing()
    const { files } = await ask('school_sort')
    assert.equal(files.filter((f) => samples.includes(f.name)).length, 17)
    // 가짜 중계는 의미 판정 대신 두 묶음으로 나눠 원본 이동과 복원을 확인한다.
    const choices = files
      .filter((file) => samples.includes(file.name))
      .map(({ name }, i) => ({ name, group: i % 2 ? '첫 묶음' : '둘째 묶음', reason: '복원 연습' }))
    const batch = await ask('school_move', { choices })
    assert.equal(batch.files.filter((f) => f.location).length, 17)
    await undo(batch.id)
    assert.deepEqual(listing(), snapshot)
    console.log('사본 17개 이동 후 모두 원래 이름과 바이트로 복원 통과')
  }
} finally {
  await bridge?.close()
}
