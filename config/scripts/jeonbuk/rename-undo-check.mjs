// 폴더 이름을 바꾼 뒤에도 되돌리기가 제 폴더에서만 되는지, 도중에 끊겨도 기록이 남는지 확인한다.
import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { editHistory } from '../../../src/main/jeonbuk/folder.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험할 임시 폴더를 지정해 주세요.')
const parent = resolve(process.argv[2])
// 넷째 칸이 있으면 이름을 바꾸는 도중 스스로 꺼지는 쪽이다.
const [, , , only, dying] = process.argv
const all = dying ? parent : mkdtempSync(join(parent, 'rename-undo-'))
const doc = '안내.hwpx'
const sample = (extra = '') =>
  Buffer.from(makeHwpx([{ type: 'paragraph', text: `모임 날짜 1월 12일${extra}` }]))
const read = (...path) => readFileSync(join(...path))
const same = (a, b) => Buffer.compare(a, b) === 0

async function workroom(label) {
  const base = join(all, label)
  const profile = join(base, 'profile')
  const room = join(base, '작업실')
  for (const dir of [profile, join(base, 'home'), room]) {
    mkdirSync(dir, { recursive: true })
  }
  process.env.JBAI_WORKROOM = room
  const bots = new Map([['leader', { id: 'leader', name: '비서', agent: 'opencode' }]])
  const it = { label, profile, room }
  it.open = async () => {
    it.bridge = await startBridge({
      repo: resolve('.'),
      profile,
      home: join(base, 'home'),
      places: { homes: [], known: [], reserved: [] },
      models: [{ id: 'claude-haiku-5-5', label: '모의' }],
      sessionBot: (session) => session,
      lookup: (id) => bots.get(id),
      approve: async (change) => change.action === 'delete',
      requireKey() {},
      inspectLesson: async () => 'ok',
      forward() {
        throw new Error('외부 요청은 허용하지 않습니다.')
      }
    })
    // 켤 때 시작한 기록 잇기는 폴더 작업 줄에 먼저 서므로 폴더를 한 번 읽으면 끝나 있다.
    for (let i = 0; i < 3; i++) {
      await it.desk({ action: 'workroom' })
    }
  }
  it.desk = (input) => it.bridge.desk.handle(input)
  it.reopen = async () => {
    it.bridge.close()
    await it.open()
  }
  it.row = (id) => it.bridge.rooms.catalog.byBot(id)
  it.make = async (id, name) => {
    const { candidate } = await it.desk({ action: 'createFolder', name })
    bots.set(id, { id, name, agent: 'opencode' })
    await it.desk({ action: 'attach', root: candidate.root, botId: id })
    return candidate.root
  }
  it.rename = (id, name) => it.desk({ action: 'renameFolder', id: it.row(id).id, name })
  it.use = async (id, tool, args = {}) => {
    const ticket = it.bridge.tickets.issue(id, it.row(id).root)
    it.bridge.tickets.started(ticket, { onExit() {} })
    const result = await it.bridge.rooms.operate(ticket, tool, args, () => true)
    it.bridge.tickets.revoke?.(ticket)
    return result
  }
  it.edit = async (id) => {
    const change = { name: doc, before: '1월 12일', after: '1월 15일' }
    return (await it.use(id, 'school_hwpx_edit', change)).undoId
  }
  it.undo = async (id) => (await it.desk({ action: 'undo', id })).sorting
  it.last = async (id) => {
    await it.desk({ action: 'select', id: it.row(id).id })
    return (await it.bridge.desk.status()).change
  }
  // 고치기 전 판이 이름을 바꾸던 모양: 폴더와 목록만 바뀌고 기록은 옛 이름에 남는다.
  it.oldRename = async (id, name) => {
    const { catalog } = it.bridge.rooms
    const row = it.row(id)
    const to = join(room, name)
    renameSync(row.root, to)
    catalog.save({
      ...catalog.data,
      folders: catalog.data.folders.map((r) => (r === row ? { ...r, name, root: to } : r))
    })
  }
  if (dying) {
    bots.set('a', { id: 'a', name: '독서', agent: 'opencode' })
  }
  await it.open()
  if (!dying) {
    it.bridge.rooms.catalog.setAssistant(bots.get('leader'))
  }
  return it
}

const cases = {
  async '고치기 → 이름 바꾸기 → 되돌리기'(it) {
    const input = sample()
    writeFileSync(join(await it.make('a', '5학년 수학'), doc), input)
    const id = await it.edit('a')
    await it.rename('a', '6학년 수학')
    await it.reopen()
    assert.equal((await it.desk({ action: 'hwpxState', id })).hwpx, 'kept')
    await it.undo(id)
    assert.ok(same(read(it.room, '6학년 수학', doc), input))
    assert.ok(!existsSync(join(it.room, '5학년 수학')))
  },
  async '고치기, 지우기, 옮기기 → 이름 두 번 바꾸기 → 차례로 되돌리기'(it) {
    const root = await it.make('a', '하나')
    mkdirSync(join(root, '모음'))
    for (const name of ['글.txt', '지움.txt', '옮김.txt']) {
      writeFileSync(join(root, name), name)
    }
    await it.use('a', 'school_replace', { name: '글.txt', text: '바뀜' })
    await it.rename('a', '둘')
    await it.use('a', 'school_delete', { name: '지움.txt' })
    await it.use('a', 'school_move', { name: '옮김.txt', destination: ['모음'] })
    await it.rename('a', '셋')
    for (let i = 0; i < 3; i++) {
      await it.bridge.desk.restore((await it.last('a')).id)
    }
    for (const name of ['글.txt', '지움.txt', '옮김.txt']) {
      assert.equal(read(it.room, '셋', name).toString(), name)
    }
    assert.equal(await it.last('a'), undefined)
  },
  async '정리 → 이름 바꾸기 → 정리 되돌리기'(it) {
    await it.make('a', '독서')
    const intake = join(it.room, '정리할 파일')
    writeFileSync(join(intake, '독서 활동지.txt'), '독서 활동지입니다.')
    await it.use('leader', 'school_sort')
    assert.ok(existsSync(join(it.room, '독서', '독서 활동지.txt')))
    await it.rename('a', '책 읽기')
    const { sorting } = await it.desk({ action: 'report' })
    assert.equal(sorting.files[0].location, '책 읽기')
    const undone = await it.undo(sorting.id)
    assert.equal(undone.files[0].issue, undefined)
    assert.equal(read(intake, '독서 활동지.txt').toString(), '독서 활동지입니다.')
  },
  async '명령으로 지우기 → 이름 바꾸기 → 되돌리기'(it) {
    const root = await it.make('a', '하나')
    const run = (place, ...paths) =>
      it.store(
        place,
        paths.map((name) => join(place, name))
      )
    writeFileSync(join(root, '가.txt'), '가')
    writeFileSync(join(root, '나.txt'), '나')
    const own = await run(root, '가.txt')
    const whole = await run(it.room, '하나\\나.txt')
    await it.rename('a', '둘')
    await it.undo(own)
    await it.undo(whole)
    assert.equal(read(it.room, '둘', '가.txt').toString(), '가')
    assert.equal(read(it.room, '둘', '나.txt').toString(), '나')
    assert.ok(!existsSync(root))
  },
  async '옛 이름으로 새 폴더를 만들어도 새 폴더는 그대로'(it) {
    const input = sample()
    writeFileSync(join(await it.make('a', '모임'), doc), input)
    const id = await it.edit('a')
    const edited = read(it.room, '모임', doc)
    await it.rename('a', '옛 모임')
    const fresh = await it.make('b', '모임')
    assert.equal(await it.last('b'), undefined)
    copyFileSync(join(it.room, '옛 모임', doc), join(fresh, doc))
    await it.undo(id)
    assert.ok(same(read(it.room, '옛 모임', doc), input))
    assert.ok(same(read(fresh, doc), edited))
  },
  async '새 이름 자리에 남은 다른 기록은 덮지 않고 섞지도 않음'(it) {
    const other = await it.make('x', '자리')
    writeFileSync(join(other, '남.txt'), '남')
    await it.use('x', 'school_replace', { name: '남.txt', text: '남의 글' })
    const strange = await it.last('x')
    // 목록에서 뺀 뒤 탐색기로 폴더를 없앤 경우.
    await it.desk({ action: 'remove', id: it.row('x').id })
    renameSync(other, join(all, `없앤 폴더 ${Date.now()}`))
    writeFileSync(join(await it.make('a', '내 폴더'), '글.txt'), '처음')
    await it.use('a', 'school_replace', { name: '글.txt', text: '바뀜' })
    const mine = await it.last('a')
    await it.rename('a', '자리')
    assert.equal((await it.last('a')).id, mine.id)
    await it.bridge.desk.restore(mine.id)
    assert.equal(await it.last('a'), undefined)
    assert.equal(read(it.room, '자리', '글.txt').toString(), '처음')
    assert.ok(existsSync(join(it.profile, 'school-originals', `${strange.id}.bak`)))
  }
}

// 이름을 바꾸는 동안 목록 저장은 시작, 폴더를 바꾼 뒤, 기록을 옮긴 뒤 세 번이다. 그 앞뒤에서 끈다.
const stops = {
  '시작을 적은 뒤': '1 after',
  '폴더만 바뀐 뒤': '2 before',
  '목록까지 바뀐 뒤': '2 after',
  '기록까지 옮긴 뒤': '3 before',
  '기록 일부만 옮긴 뒤': '2 after'
}
for (const [stop, point] of Object.entries(stops)) {
  cases[`옮기는 도중 끊김: ${stop}`] = async (it) => {
    const input = sample()
    const from = await it.make('a', '독서')
    writeFileSync(join(from, doc), input)
    writeFileSync(join(it.room, '정리할 파일', '독서 활동지.txt'), '독서')
    await it.use('leader', 'school_sort')
    const { sorting } = await it.desk({ action: 'report' })
    const id = await it.edit('a')
    it.bridge.close()
    const child = spawnSync(process.execPath, [process.argv[1], all, it.label, point], {
      windowsHide: true,
      encoding: 'utf8'
    })
    assert.equal(child.status, 9, child.stderr)
    const to = join(it.room, '책')
    const root = stop === '시작을 적은 뒤' ? from : to
    assert.ok(existsSync(root) && !existsSync(root === to ? from : to))
    if (stop === '기록 일부만 옮긴 뒤') {
      renameSync(editHistory(it.profile, from), editHistory(it.profile, to))
    }
    await it.open()
    assert.equal(it.row('a').root, root)
    assert.equal(it.bridge.rooms.catalog.data.moving, undefined)
    await it.undo(id)
    assert.ok(same(read(root, doc), input))
    assert.equal((await it.undo(sorting.id)).files[0].issue, undefined)
    assert.ok(existsSync(join(it.room, '정리할 파일', '독서 활동지.txt')))
  }
}

if (dying) {
  const it = await workroom(only)
  const { catalog } = it.bridge.rooms
  const [turn, side] = dying.split(' ')
  const save = catalog.save.bind(catalog)
  let count = 0
  catalog.save = (next) => {
    const now = ++count === Number(turn)
    if (now && side === 'before') {
      process.exit(9)
    }
    save(next)
    if (now) {
      process.exit(9)
    }
  }
  await it.rename('a', '책')
  process.exit(0)
}

Object.assign(cases, {
  async '앞 판에서 이름을 바꿔 남은 기록을 제 폴더에 이음'(it) {
    const input = sample()
    writeFileSync(join(await it.make('a', '옛 이름'), doc), input)
    const other = await it.make('b', '다른 폴더')
    const id = await it.edit('a')
    await it.oldRename('a', '새 이름')
    // 뒤에 베낀 같은 문서가 있어도 원래 폴더를 가려야 한다.
    await new Promise((done) => setTimeout(done, 11_000))
    copyFileSync(join(it.room, '새 이름', doc), join(other, doc))
    const copy = read(other, doc)
    await it.reopen()
    await it.undo(id)
    assert.ok(same(read(it.room, '새 이름', doc), input))
    assert.ok(same(read(other, doc), copy))
  },
  async '어느 폴더인지 확실하지 않으면 잇지 않고 사실대로 말함'(it) {
    writeFileSync(join(await it.make('a', '옛 이름'), doc), sample())
    const id = await it.edit('a')
    await it.oldRename('a', '새 이름')
    writeFileSync(join(it.room, '새 이름', doc), sample(' 선생님이 고침'))
    const now = read(it.room, '새 이름', doc)
    await it.reopen()
    assert.equal(await it.last('a'), undefined)
    await assert.rejects(it.undo(id), /찾지 못해 되돌리지 못했습니다. 고치기 전 문서는 보관/)
    assert.ok(same(read(it.room, '새 이름', doc), now))
  },
  async '앞 판에서 옛 이름으로 새 폴더까지 만든 경우도 제 폴더에 이음'(it) {
    const input = sample()
    writeFileSync(join(await it.make('a', '모임'), doc), input)
    const id = await it.edit('a')
    await it.oldRename('a', '옛 모임')
    await new Promise((done) => setTimeout(done, 11_000))
    const { catalog } = it.bridge.rooms
    const fresh = join(it.room, '모임')
    mkdirSync(fresh)
    catalog.save({
      ...catalog.data,
      folders: [
        ...catalog.data.folders,
        { id: 'n', botId: 'b', role: 'folder', name: '모임', root: fresh }
      ]
    })
    await it.reopen()
    await it.undo(id)
    assert.ok(!existsSync(join(fresh, doc)))
    assert.ok(same(read(it.room, '옛 모임', doc), input))
  },
  async '탐색기에서 바꾼 폴더는 알아보지 못하고, 말은 사실임'(it) {
    writeFileSync(join(await it.make('a', '모임'), doc), sample())
    const id = await it.edit('a')
    it.bridge.close()
    renameSync(join(it.room, '모임'), join(it.room, '모임 2'))
    await it.open()
    await assert.rejects(it.undo(id), /폴더를 찾지 못했습니다/)
    // 이름을 다시 돌려놓으면 이어서 쓸 수 있다.
    renameSync(join(it.room, '모임 2'), join(it.room, '모임'))
    await it.undo(id)
  }
})

let failed = 0
let index = 0
try {
  for (const [name, run] of Object.entries(cases)) {
    index++
    if (only && !name.includes(only)) {
      continue
    }
    const it = await workroom(String(index))
    it.store = async (root, targets) => {
      const { openWorkspaceService } =
        await import('../../../src/main/jeonbuk/workspace-service.mjs')
      const service = openWorkspaceService(resolve('.'), it.profile, {
        homes: [],
        known: [],
        reserved: []
      })
      try {
        const id = await service.run(root, 'commandStore', [{ targets, paths: targets }])
        targets.forEach((path) => rmSync(path))
        return id
      } finally {
        await service.close()
      }
    }
    try {
      await run(it)
      console.log('통과', name)
    } catch (error) {
      failed++
      console.log('실패', name, '-', String(error.message).split('\n')[0])
    } finally {
      it.bridge.close()
    }
  }
} finally {
  if (dirname(all) === parent) {
    rmSync(all, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
assert.equal(failed, 0, `${failed}가지가 실패했습니다.`)
