import assert from 'node:assert/strict'
import * as checks from './workroom-bots.mjs'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { schoolWorkroom } from '../../../src/main/jeonbuk/workroom-root.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), '새 판 시험 '))
const profile = join(base, '가짜 사용자')
const home = join(base, '가짜 홈')
const app = join(base, '앞 판')
const next = join(base, '새 내려받기')
const moved = join(base, '옮긴 한글 폴더')
const room = join(app, '작업실')
const other = join(next, '작업실')
const relocated = join(moved, '작업실')
const inbox = '정리할 파일'
const subject = '독서 활동'
const doc = '안내.hwpx'
const paper = '독서 활동 계획서.txt'
const catalog = join(profile, 'school-catalog.json')
const sample = makeHwpx([{ type: 'paragraph', text: '모임은 4월 6일입니다.' }])
const windows = join(base, '가상 Windows')
const settings = join(base, '가상 AppData')
const read = (...parts) => readFileSync(join(...parts))
const create = (...parts) => mkdirSync(join(...parts), { recursive: true })
for (const path of [profile, home, room, other, windows, settings]) {
  create(path)
}
const bots = [
  { id: 'lead', name: '비서', agent: 'opencode' },
  { id: 'books', name: subject, agent: 'opencode' }
]
const sessions = new Map([
  ['비서 지난 대화', 'lead'],
  ['독서 지난 대화', 'books'],
  ['새 독서 대화', 'newbooks']
])
const require = createRequire(import.meta.url)
require('tsx/cjs')
const {
  seedJournalDb,
  makeRecord
} = require('../../../src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-seed.test-fixture.ts')
const {
  captureOrcaJournalSqliteSession
} = require('../../../src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-sqlite-capture.ts')
const { folderWorkspaceKey } = require('../../../src/shared/workspace/identity/workspace-scope.ts')
const { registerRoomFiles } = require('../../../src/main/jeonbuk/workroom-workspaces.ts')
const { assertBotNameFree, freeBotName } = require('../../../src/main/bots/create/bot-free-name.ts')
const { botOfAddress } = require('../../../src/shared/bot-roster.ts')
const { bindRoomSession } = require('../../../src/main/jeonbuk/workroom-session.ts')
const dbPath = join(profile, 'agent-session-domain.db')
seedJournalDb(
  dbPath,
  Array.from(sessions, ([sessionId, bot]) => {
    const launchDirectory = join(profile, 'bots', bot)
    create(launchDirectory)
    return {
      record: makeRecord({
        sessionId,
        launchDirectory,
        workspaceId: folderWorkspaceKey(bot),
        workspaceKind: 'folder',
        provider: 'opencode',
        handle: { transport: 'acp', agent: 'opencode', nativeId: bot }
      }),
      lastActivityAt: 1775000000000,
      lastSequence: 2,
      messages: [
        { itemId: 'a', ordinal: 1, role: 'user', text: sessionId },
        { itemId: 'b', ordinal: 2, role: 'assistant', text: `${bot} 모임 자료를 확인했습니다.` }
      ]
    }
  })
)
let bridge
let reply
let roomFolders = []
let interruptRename = false
async function open(path, chooseRoom, owner = profile, known = [], botService) {
  process.env.JBAI_WORKROOM = path
  bridge = await startBridge({
    repo: resolve('.'),
    profile: owner,
    chooseRoom,
    approve: async () => true,
    home,
    roomFolders,
    places: {
      homes: [],
      known,
      reserved: [
        [windows, 'Windows'],
        [settings, 'AppData']
      ]
    },
    models: [{ id: 'claude-haiku-5-5', label: '모의' }],
    lookup: (id) => bots.find((bot) => bot.id === id),
    botService,
    async renameRoomBot(id, name) {
      if (owner !== profile) {
        return
      }
      assertBotNameFree(bots, name, id)
      bots.find((bot) => bot.id === id).name = name
      if (interruptRename) {
        interruptRename = false
        throw new Error('이름 보관 직후 종료')
      }
    },
    sessionBot: (session) => sessions.get(session),
    requireKey() {},
    forward(bytes) {
      assert.ok(reply)
      assert.doesNotMatch(JSON.stringify(JSON.parse(bytes).system ?? ''), /\.전북AI-작업실/)
      return Response.json({ content: [reply] })
    }
  })
  bindRoomSession({
    bots: () => bots.map((bot) => ({ ...bot, folderWorkspaceId: bot.id })),
    rows: async () => bridge.desk.snapshot().rows
  })
  return bridge.desk.handle({ action: 'workroom' })
}
const desk = (action, options = {}) => bridge.desk.handle({ action, ...options })
async function askBot(session, name, input = {}) {
  const { messages } = captureOrcaJournalSqliteSession({
    dbPath,
    orcaSessionId: session,
    platform: process.platform
  })
  assert.deepEqual(
    messages.map((m) => m.text),
    [session, `${sessions.get(session)} 모임 자료를 확인했습니다.`]
  )
  const ticket = bridge.tickets.issue(session, join(profile, 'bots', sessions.get(session)))
  bridge.tickets.started(ticket, { onExit() {} })
  try {
    const url = bridge.environment.JBAI_BRIDGE
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    process.env.JBAI_BRIDGE = url
    process.env.JBAI_TICKET = ticket
    reply = { type: 'tool_use', id: '시험', name, input }
    const response = await fetch(`${url}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': ticket, 'x-jbai-turn': '1' },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        messages: [
          ...messages.map(({ role, text }) => ({ role, content: text })),
          { role: 'user', content: '지난 대화에서 이어서 작업해 주세요.' }
        ]
      }),
      signal: AbortSignal.timeout(15000)
    })
    assert.equal(response.status, 200)
    const [step] = (await response.json()).content
    const { tool } = await Classroom()
    const result = await tool[step.name].execute(step.input, {})
    return result.startsWith('{') ? JSON.parse(result) : result
  } finally {
    reply = undefined
    bridge.tickets.revoke(ticket)
    delete process.env.JBAI_BRIDGE
    delete process.env.JBAI_TICKET
  }
}
function close() {
  bridge?.close()
  bridge = undefined
}
function checkDesk(snapshot, path, ids) {
  assert.equal(schoolWorkroom(), path)
  if (snapshot.roomNotice) {
    assert.equal(snapshot.roomNotice.path, path)
    assert.doesNotMatch(snapshot.roomNotice.text, /[\\/]/)
  }
  assert.equal(snapshot.intake, join(path, inbox))
  assert.equal(snapshot.rows[1].root, join(path, subject))
  assert.ok(!snapshot.rows[1].outside)
  assert.deepEqual(
    snapshot.rows.map((row) => [row.id, row.botId]),
    ids
  )
}
function contents(dir) {
  return readdirSync(dir, { withFileTypes: true }).map((entry) => {
    const file = join(dir, entry.name)
    return [entry.name, entry.isDirectory() ? contents(file) : read(file)]
  })
}
const unexpected = async () => assert.fail('다시 묻지 않아야 합니다.')
const checkBots = (active, hidden) =>
  checks.checkRoomBots(bridge, bots, askBot, subject, active, hidden)
try {
  await checks.checkRoomMarker(base, open, close, unexpected)
  const legacyPath = join(base, '덮어쓴 자리', '작업실')
  const legacyOwner = join(base, '덮어쓴 사용자')
  create(legacyOwner)
  create(legacyPath, inbox)
  create(legacyPath, subject)
  const legacyCatalog = join(legacyOwner, 'school-catalog.json')
  const empty = await open(legacyPath, unexpected, legacyOwner)
  bridge.rooms.catalog.setAssistant(bots[0])
  await desk('attach', { root: join(legacyPath, subject), botId: 'books' })
  close()
  writeFileSync(join(legacyPath, subject, doc), sample)
  const old = JSON.parse(read(legacyCatalog))
  delete old.workroom
  writeFileSync(legacyCatalog, JSON.stringify(old))
  renameSync(join(legacyPath, '.전북AI-작업실'), join(base, '덮어쓰기 전 식별표'))
  await assert.rejects(
    open(other, async () => ({ action: 'close' }), legacyOwner),
    /연결하지 않았습니다/
  )
  const resumed = await open(legacyPath, unexpected, legacyOwner)
  assert.equal(resumed.intake, empty.intake)
  assert.equal(resumed.roomNotice, undefined)
  assert.equal(resumed.rows[1].root, join(legacyPath, subject))
  assert.deepEqual(read(legacyPath, subject, doc), sample)
  close()
  console.log('식별표와 등록 기록 없는 옛 판은 같은 자리의 정리 폴더로만 이어 쓰기 통과')
  assert.equal((await open(room)).roomNotice, undefined)
  bridge.rooms.catalog.setAssistant(bots[0])
  const { candidate } = await desk('createFolder', { name: subject })
  const initial = await desk('attach', { root: candidate.root, botId: 'books' })
  const ids = initial.rows.map((row) => [row.id, row.botId])
  roomFolders = initial.rows.map((row) => ({
    id: `school-room-${row.id}`,
    folderPath: row.root ?? initial.intake
  }))
  writeFileSync(join(room, subject, doc), sample)
  const edited = await askBot('독서 지난 대화', 'school_hwpx_edit', {
    name: doc,
    before: '4월 6일',
    after: '4월 8일'
  })
  assert.equal(edited.status, 'changed')
  const saved = read(room, subject, doc)
  writeFileSync(join(room, inbox, paper), '독서 활동 계획서')
  await askBot('비서 지난 대화', 'school_sort')
  const { sorting } = await desk('report')
  assert.equal(read(room, subject, paper).toString(), '독서 활동 계획서')
  close()
  const first = await open(other)
  checkDesk(first, room, ids)
  assert.match(first.roomNotice.text, /앞 판/)
  assert.deepEqual(readdirSync(other), [])
  assert.deepEqual(read(room, subject, doc), saved)
  assert.equal((await askBot('독서 지난 대화', 'school_hwpx_find', { word: '4월 8일' })).total, 1)
  close()
  console.log('새 폴더에서 열기와 같은 대화로 파일 찾기 통과')
  create(other, subject)
  create(other, inbox)
  writeFileSync(join(other, subject, doc), '다른 작업실 자료')
  writeFileSync(join(other, inbox, paper), '다른 작업실 정리')
  checkDesk(await open(other), room, ids)
  assert.equal(read(other, subject, doc).toString(), '다른 작업실 자료')
  assert.equal(read(other, inbox, paper).toString(), '다른 작업실 정리')
  close()
  console.log('같은 이름의 자료가 든 다른 작업실 분리 통과')
  const marker = join(room, '.전북AI-작업실')
  chmodSync(marker, 0o444)
  try {
    const locked = await open(other)
    checkDesk(locked, room, ids)
    assert.match(locked.roomNotice.text, /읽기 전용/)
    assert.deepEqual(read(room, subject, doc), saved)
    close()
  } finally {
    chmodSync(marker, 0o666)
  }
  const data = JSON.parse(read(catalog))
  const legacy = { ...data }
  delete legacy.workroom
  renameSync(marker, join(base, '시험 전 식별표'))
  writeFileSync(catalog, JSON.stringify(legacy))
  checkDesk(await open(other), room, ids)
  close()
  console.log('읽기 전용 식별표와 이전 판 목록 통과')
  const records = openWorkspaceService(resolve('.'), profile, {
    homes: [],
    known: [],
    reserved: []
  })
  const backups = []
  try {
    for (const root of [room, join(room, subject)]) {
      const name = `보관 ${backups.length}.txt`
      const path = join(room, subject, name)
      writeFileSync(path, name)
      const id = await records.run(root, 'commandStore', [{ targets: [path], paths: [path] }])
      renameSync(path, join(base, name))
      backups.push({ id, name })
    }
  } finally {
    await records.close()
  }
  renameSync(app, moved)
  const beforeMove = read(catalog)
  await assert.rejects(open(other), /쓰던 작업실/)
  assert.deepEqual(read(catalog), beforeMove)
  const snapshot = await open(relocated)
  checkDesk(snapshot, relocated, ids)
  assert.match(snapshot.roomNotice.text, /옮긴 한글 폴더/)
  const registered = new Map(roomFolders.map((row) => [row.id, row]))
  registerRoomFiles(
    {
      getFolderWorkspace: (id) => registered.get(id),
      updateFolderWorkspace: (id, updates) => Object.assign(registered.get(id), updates)
    },
    profile,
    { homes: [], known: [], reserved: [] },
    snapshot
  )
  assert.deepEqual(
    roomFolders.map((row) => row.folderPath),
    [join(relocated, inbox), join(relocated, subject)]
  )
  assert.ok(!existsSync(app))
  assert.deepEqual(read(relocated, subject, doc), saved)
  assert.equal((await desk('hwpxState', { id: edited.undoId })).hwpx, 'kept')
  for (const { id, name } of backups) {
    await desk('undo', { id })
    assert.equal(read(relocated, subject, name).toString(), name)
    assert.equal(read(base, name).toString(), name)
  }
  assert.equal((await desk('report')).sorting.id, sorting.id)
  close()
  // Simulate a stop after moving the records, just before replacing the catalog.
  writeFileSync(catalog, beforeMove)
  checkDesk(await open(relocated), relocated, ids)
  close()
  checkDesk(await open(other), relocated, ids)
  const undone = await desk('undo', { id: sorting.id })
  assert.ok(undone.sorting.files[0].restored)
  assert.equal(read(relocated, inbox, paper).toString(), '독서 활동 계획서')
  await desk('undo', { id: edited.undoId })
  assert.deepEqual(read(relocated, subject, doc), Buffer.from(sample))
  assert.equal((await askBot('독서 지난 대화', 'school_hwpx_find', { word: '4월 6일' })).total, 1)
  writeFileSync(join(relocated, subject, paper), '먼저 있던 자료')
  await askBot('비서 지난 대화', 'school_sort')
  const latest = (await desk('report')).sorting
  assert.equal(read(relocated, subject, paper).toString(), '먼저 있던 자료')
  assert.equal(read(relocated, subject, latest.files[0].savedAs).toString(), '독서 활동 계획서')
  await desk('undo', { id: latest.id })
  assert.equal(read(relocated, inbox, paper).toString(), '독서 활동 계획서')
  assert.equal(read(other, subject, doc).toString(), '다른 작업실 자료')
  assert.equal(read(other, inbox, paper).toString(), '다른 작업실 정리')
  close()
  console.log('통째로 이동, 다시 켜기, 한글 원본 복원과 정리 되돌리기, 같은 이름 보존 통과')
  const current = JSON.parse(read(catalog))
  const drives = createRequire(import.meta.url)('@orca/windows-security')
  const letters = 'ZYXWVUTSRQPONMLKJIHGFEDCBA'
  const missing = letters[(await drives.driveConnectionsAsync(letters)).indexOf('')]
  assert.ok(missing)
  const removed = join(base, '비운 앞 판', '작업실')
  create(removed)
  rmdirSync(removed)
  let count = 0
  for (const path of [
    removed,
    join(windows, '작업실'),
    join(settings, '작업실'),
    base.slice(0, 3),
    '\\\\가상서버\\자료\\작업실',
    `${missing}:\\이전\\작업실`
  ]) {
    const entry = {
      ...current,
      workroom: { ...current.workroom, root: path },
      intake: join(path, inbox)
    }
    const previous = JSON.stringify(entry)
    const owner = join(base, `복구 시험 ${++count}`)
    const fresh = join(owner, '새 자리', '작업실')
    const store = join(owner, '사용자')
    create(store)
    create(fresh)
    const state = join(store, 'school-catalog.json')
    writeFileSync(state, previous)
    const before = contents(owner)
    const blocked = path !== removed && !path.startsWith(`${missing}:`)
    await assert.rejects(
      open(
        fresh,
        async (problem) => {
          assert.equal(problem.from, path)
          assert.equal(problem.blocked, blocked)
          return { action: 'close' }
        },
        store
      ),
      /연결하지 않았습니다/
    )
    assert.deepEqual(contents(owner), before)
    const reset = await open(
      fresh,
      async (problem) => {
        assert.equal(problem.blocked, blocked)
        return { action: 'new' }
      },
      store
    )
    assert.equal(reset.intake, join(fresh, inbox))
    assert.deepEqual(
      reset.rows.map((r) => r.role),
      ['assistant']
    )
    close()
    assert.equal((await open(fresh, unexpected, store)).roomNotice, undefined)
    close()
    assert.equal(read(state).toString(), previous)
    assert.equal(read(other, subject, doc).toString(), '다른 작업실 자료')
    assert.deepEqual(read(relocated, subject, doc), Buffer.from(sample))
  }
  checkDesk(await open(other), relocated, ids)
  console.log('가상 Windows·AppData·드라이브 전체·네트워크·빠진 드라이브 보류와 재연결 통과')
  const lastEdit = await askBot('독서 지난 대화', 'school_hwpx_edit', {
    name: doc,
    before: '4월 6일',
    after: '4월 7일'
  })
  close()
  const last = join(base, '식별표 없는 옛 판')
  delete current.workroom
  writeFileSync(catalog, JSON.stringify(current))
  renameSync(join(relocated, '.전북AI-작업실'), join(base, '옮기기 전 식별표'))
  renameSync(moved, last)
  await assert.rejects(
    open(other, async (problem) => {
      assert.equal(problem.blocked, false)
      assert.match(problem.issue, /직접 고르거나 새로 시작/)
      return { action: 'close' }
    }),
    /연결하지 않았습니다/
  )
  assert.equal(read(other, subject, doc).toString(), '다른 작업실 자료')
  const found = join(last, '작업실')
  checkDesk(await open(found), found, ids)
  await desk('undo', { id: lastEdit.undoId })
  assert.deepEqual(read(found, subject, doc), Buffer.from(sample))
  console.log('기록만 옮긴 뒤 재시작, 식별표 없는 옛 판의 문서 대조와 복원 통과')
  await desk('askChanges', { enabled: true })
  const restored = await askBot('독서 지난 대화', 'school_hwpx_edit', {
    name: doc,
    before: '4월 6일',
    after: '4월 9일'
  })
  close()
  const away = join(base, '다시 찾은 앞 판')
  renameSync(last, away)
  const selected = join(away, '작업실')
  const picks = [other, selected]
  const picked = await open(other, async (problem) => {
    assert.equal(problem.from, found)
    assert.equal(problem.blocked, false)
    assert.ok(picks.length)
    return { action: 'pick', path: picks.shift() }
  })
  assert.equal(picks.length, 0)
  checkDesk(picked, selected, ids)
  assert.equal(read(other, subject, doc).toString(), '다른 작업실 자료')
  close()
  console.log('직접 고른 폴더도 식별표 대조 후에만 연결 통과')
  const pending = join(base, '분리 보관')
  const fresh = join(base, '새로 시작한 판', '작업실')
  create(fresh)
  renameSync(away, pending)
  const beforeClose = contents(base)
  await assert.rejects(
    open(fresh, async (problem) => {
      assert.equal(problem.from, selected)
      return { action: 'close' }
    }),
    /연결하지 않았습니다/
  )
  assert.deepEqual(contents(base), beforeClose)
  const oldCatalog = read(catalog)
  assert.equal(botOfAddress(bots, subject).id, 'books')
  assert.throws(() => freeBotName(bots, subject), /bot_name_taken/)
  const oldRecords = contents(join(profile, 'school-originals'))
  const key = join(profile, '모의 인증 자료')
  writeFileSync(key, '지어낸 사용자 설정')
  const reset = await open(fresh, async () => ({ action: 'new' }))
  assert.equal(reset.roomNotice, undefined)
  assert.equal(reset.askChanges, true)
  assert.equal(reset.intake, join(fresh, inbox))
  assert.deepEqual(
    reset.rows.map((row) => row.botId),
    ['lead']
  )
  assert.equal((await desk('report')).sorting, undefined)
  assert.deepEqual((await desk('history')).history, [])
  assert.notEqual(bridge.rooms.catalog.profile, profile)
  assert.deepEqual(read(catalog), oldCatalog)
  assert.deepEqual(contents(join(profile, 'school-originals')), oldRecords)
  assert.equal(read(key).toString(), '지어낸 사용자 설정')
  await checks.checkCancelledCreation(desk, fresh)
  const newFolder = await desk('createFolder', { name: subject })
  bots.push({ id: 'newbooks', name: freeBotName(bots, subject), agent: 'opencode' })
  await desk('attach', { root: newFolder.candidate.root, botId: 'newbooks' })
  await desk('cancelFolder', newFolder.candidate)
  assert.equal(existsSync(newFolder.candidate.root), true)
  await assert.rejects(
    desk('createFolder', { name: subject }),
    /같은 이름의 폴더봇이 있습니다. 다른 이름을 적어 주세요./
  )
  await checkBots('newbooks', 'books')
  assert.equal((await askBot('새 독서 대화', 'school_hwpx_find', { word: '4월 9일' })).total, 0)
  writeFileSync(join(fresh, inbox, paper), '독서 활동 새 자료')
  await askBot('비서 지난 대화', 'school_sort')
  const newSort = (await desk('report')).sorting
  assert.equal(read(fresh, subject, paper).toString(), '독서 활동 새 자료')
  close()
  const again = await open(fresh, unexpected)
  assert.equal(again.roomNotice, undefined)
  assert.equal(again.rows[1].botId, 'newbooks')
  assert.equal((await desk('report')).sorting.id, newSort.id)
  close()
  renameSync(pending, away)
  interruptRename = true
  await assert.rejects(open(selected, unexpected), /이름 보관 직후 종료/)
  checkDesk(await open(selected, unexpected), selected, ids)
  await checkBots('books', 'newbooks')
  assert.equal((await askBot('독서 지난 대화', 'school_hwpx_find', { word: '4월 9일' })).total, 1)
  assert.equal((await desk('hwpxState', { id: restored.undoId })).hwpx, 'kept')
  await desk('undo', { id: restored.undoId })
  assert.deepEqual(read(selected, subject, doc), Buffer.from(sample))
  assert.equal(read(fresh, subject, paper).toString(), '독서 활동 새 자료')
  close()
  assert.equal((await open(fresh, unexpected)).rows[1].botId, 'newbooks')
  await desk('undo', { id: newSort.id })
  assert.equal(read(fresh, inbox, paper).toString(), '독서 활동 새 자료')
  assert.equal(read(selected, subject, paper).toString(), '먼저 있던 자료')
  close()
  checkDesk(await open(selected, unexpected), selected, ids)
  const priorEdit = await askBot('독서 지난 대화', 'school_hwpx_edit', {
    name: doc,
    before: '4월 6일',
    after: '4월 10일'
  })
  close()
  await open(fresh, unexpected)
  await checkBots('newbooks', 'books')
  close()
  const copy = join(base, '복사한 앞 판', '작업실')
  create(copy, inbox)
  create(copy, subject)
  const mark = '.전북AI-작업실'
  copyFileSync(join(selected, mark), join(copy, mark))
  copyFileSync(join(selected, subject, doc), join(copy, subject, doc))
  assert.equal((await open(copy, unexpected)).rows[1].botId, 'newbooks')
  assert.equal(schoolWorkroom(), fresh)
  close()
  const destination = join(base, '옮겨 온 앞 판')
  renameSync(away, destination)
  const returned = join(destination, '작업실')
  const back = await open(returned, unexpected)
  checkDesk(back, returned, ids)
  await checkBots('books', 'newbooks')
  await desk('undo', { id: priorEdit.undoId })
  assert.deepEqual(read(returned, subject, doc), Buffer.from(sample))
  assert.notDeepEqual(read(copy, subject, doc), Buffer.from(sample))
  close()
  checkDesk(await open(copy, unexpected), returned, ids)
  close()
  assert.equal((await open(fresh, unexpected)).rows[1].botId, 'newbooks')
  await checkBots('newbooks', 'books')
  console.log(
    '이름 중복과 전환 중단 복구, 비서 탭, 쪽지, 숨긴 대화 차단, 옮긴 작업실 복원과 복사본 분리 통과'
  )
  console.log('닫기 전후 바이트 일치, 새로 시작과 재실행, 앞 작업실 복귀 및 양쪽 독립 복원 통과')
  close()
  await checks.checkRestoredBots(bots, fresh, returned, inbox, close, (path, service) =>
    open(path, unexpected, profile, [], service)
  )
} finally {
  close()
}
