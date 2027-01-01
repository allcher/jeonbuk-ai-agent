import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { loadReader } from '../../../src/main/jeonbuk/documents.mjs'
import { makeHwpx, renderHangul } from '../../../src/main/jeonbuk/hwpx.mjs'
import { editHwpx, findHwpx } from '../../../src/main/jeonbuk/hwpx-edit.mjs'
import { checkEditTurns, fakeModel } from './hwpx-edit-turns.mjs'

const section = 'Contents/section0.xml'
const preview = 'Preview/PrvText.txt'
const before = '1월 12일'
const after = '1월 15일'
const original = '회의 날짜 2027년 1월 12일(화)'
const heading = { type: 'title', text: '모임 안내' }
const para = (text) => ({ type: 'paragraph', text })
const key = (bytes) => createHash('sha256').update(bytes).digest('hex')
const content = (files, name = section) => Buffer.from(files[name]).toString()
const cache =
  '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="48188" flags="393216"/></hp:linesegarray>'

function sample(kind) {
  const body =
    kind === '표'
      ? { type: 'table', headers: ['이름', '날짜'], rows: [['자료 연구', original]] }
      : para(kind === '머리말' ? '준비물은 색종이입니다.' : original)
  let bytes = makeHwpx([heading, body, para('장소 음악실')])
  if (kind === '머리말' || kind === '그림') {
    const Reader = loadReader()
    const doc = new Reader(bytes)
    try {
      if (kind === '머리말') {
        doc.createHeaderFooter(0, true, 0)
        doc.insertTextInHeaderFooter(0, true, 0, 0, 0, original)
      } else {
        doc.insertPicture(
          0,
          1,
          0,
          '[]',
          unzipSync(bytes)['Preview/PrvImage.png'],
          3200,
          2400,
          40,
          30,
          'png',
          '연습 그림'
        )
      }
      bytes = doc.exportHwpx()
    } finally {
      doc.free()
    }
  }
  const files = unzipSync(bytes)
  let xml = content(files)
  const last = xml.lastIndexOf('</hp:p>')
  xml = xml.slice(0, last) + cache + xml.slice(last)
  const at = xml.indexOf(original)
  assert.ok(at !== -1)
  const end = xml.indexOf('</hp:p>', at)
  if (!xml.slice(at, end).includes('<hp:linesegarray>')) {
    xml = xml.slice(0, end) + cache + xml.slice(end)
  }
  if (kind === '조각') {
    xml = xml.replace(before, '1월</hp:t><hp:t> 1</hp:t></hp:run><hp:run charPrIDRef="7"><hp:t>2일')
  }
  files[section] = Buffer.from(xml)
  files[preview] = Buffer.from(`${original}\r\n`)
  return Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, data]) => [
          name,
          [data, { level: name === 'mimetype' ? 0 : 1 }]
        ])
      )
    )
  )
}

// Check packed records independently so a full unzip/recompress cannot pass.
function originalRecords(bytes) {
  const records = new Map()
  let at = 0
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const nameEnd = at + 30 + bytes.readUInt16LE(at + 26)
    const name = bytes.toString('utf8', at + 30, nameEnd)
    const end = nameEnd + bytes.readUInt16LE(at + 28) + bytes.readUInt32LE(at + 18)
    records.set(name, bytes.subarray(at, end))
    at = end
  }
  return records
}

function compare(kind, input, output) {
  const packed = originalRecords(output)
  assert.equal([...packed.keys()][0], 'mimetype')
  assert.equal(output.readUInt16LE(8), 0)
  const files = unzipSync(input)
  assert.equal(packed.size, Object.keys(files).length)
  for (const [name, record] of originalRecords(input)) {
    if (name !== section && name !== preview) {
      assert.deepEqual(packed.get(name), record, name)
    }
  }
  if (kind === '그림') {
    assert.ok([...packed.keys()].some((k) => k.startsWith('BinData/')))
  }
  const xml = content(files)
  const end = xml.indexOf('</hp:p>', xml.indexOf('회의 날짜'))
  const cacheStart = xml.lastIndexOf('<hp:linesegarray>', end)
  const cacheEnd = xml.indexOf('</hp:linesegarray>', cacheStart) + '</hp:linesegarray>'.length
  const withoutCache = xml.slice(0, cacheStart) + xml.slice(cacheEnd)
  const expected =
    kind === '조각'
      ? withoutCache.replace('>2일(화)', '>5일(화)')
      : withoutCache.replace(before, after)
  const changed = unzipSync(output)
  assert.equal(content(changed), expected)
  assert.equal(content(changed, preview), `${original.replace(before, after)}\r\n`)
  assert.equal(renderHangul(input, 0).count, renderHangul(output, 0).count)
}

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험할 임시 폴더를 지정해 주세요.')
const parent = resolve(process.argv[2])
const base = mkdtempSync(join(parent, 'hwpx-edit-'))
const profile = join(base, 'profile')
const home = join(base, 'home')
const room = join(base, '작업실')
const root = join(room, '모임')
for (const dir of [profile, home, root]) {
  mkdirSync(dir, { recursive: true })
}
process.env.JBAI_WORKROOM = room
const bot = { id: 'sample', name: '모임', folder: 'sample', agent: 'opencode' }
const open = () =>
  startBridge({
    repo: resolve('.'),
    profile,
    home,
    places: { homes: [], known: [], reserved: [] },
    models: [{ id: 'claude-haiku-5-5', label: '모의' }],
    sessionBot: () => bot.id,
    lookup: () => bot,
    requireKey() {},
    forward: fakeModel
  })
let bridge = await open()
try {
  bridge.rooms.catalog.attach(root, bot)
  await checkEditTurns(bridge, root)
  const ticket = bridge.tickets.issue('sample', root)
  bridge.tickets.started(ticket, { onExit() {} })
  const call = (tool, args) => bridge.rooms.operate(ticket, tool, args, () => true)
  const trip = makeHwpx([
    { type: 'title', text: '탐방 계획' },
    para('탐방 날짜 4월 8일'),
    para('출발은 정문에서 합니다.'),
    { type: 'table', headers: ['활동', '일시'], rows: [['관찰', '4월 8일']] }
  ])
  writeFileSync(join(root, '탐방.hwpx'), trip, { flag: 'wx' })
  const search = await call('school_hwpx_find', { word: '탐방' })
  assert.equal(search.lineCount, 2)
  assert.deepEqual(
    search.matches.map((m) => m.context),
    ['탐방 계획', '탐방 날짜 4월 8일']
  )
  assert.equal(search.matches[0].nextLine, undefined)
  assert.equal(search.matches[1].previousLine, undefined)
  assert.equal(search.matches[1].nextLine, '출발은 정문에서 합니다.')
  const mixed = await call('school_hwpx_find', { word: '4월 8일' })
  assert.equal(mixed.lineCount, 2)
  assert.deepEqual(
    mixed.matches.map((m) => m.inTable),
    [false, true]
  )
  assert.notEqual(mixed.matches[0].occurrence, mixed.matches[1].occurrence)
  const edited = editHwpx(trip, {
    before: '4월 8일',
    after: '4월 9일',
    occurrence: mixed.matches[1].occurrence,
    revision: mixed.matches[1].revision
  })
  assert.equal(findHwpx(edited.bytes, '4월 8일').matches[0].inTable, false)
  assert.equal(findHwpx(edited.bytes, '4월 9일').matches[0].inTable, true)
  const dateLine = '일시: 2027년 1월 12일(화) 오전 10시'
  const day = { name: '학교 일정.hwpx', before: '1월 12일(화)', after: '1월 15일(금)' }
  const event = (text) => ({ type: 'heading', text })
  const three = makeHwpx([
    { ...heading, text: '학교 일정' },
    event('회의'),
    para(dateLine),
    para(`다시 알림 · ${dateLine}`),
    event('연수'),
    para(dateLine)
  ])
  const path = join(root, day.name)
  writeFileSync(path, three, { flag: 'wx' })
  const lookup = await call('school_hwpx_find', { word: day.before })
  assert.deepEqual(
    lookup.matches.map((m) => m.heading),
    ['회의', '회의', '연수']
  )
  const revision = lookup.matches[0].revision
  const [first, secondPlace] = lookup.matches.map((m) => m.occurrence)
  const begin = () => bridge.rooms.turn(bridge.tickets.require(ticket).signal, Symbol())
  const apply = (args) => call('school_hwpx_edit', { ...day, revision, ...args })
  for (const occurrences of [[first, 4], [first, first], [], [secondPlace, 0]]) {
    begin()
    assert.notEqual((await apply({ occurrences })).status, 'changed')
    assert.equal(key(readFileSync(path)), key(three))
  }
  begin()
  assert.equal((await apply({ occurrence: first, revision: undefined })).status, 'choose')
  const shorter = await apply({ occurrence: first, before: '12일', after: '15일' })
  assert.equal(shorter.status, 'changed')
  await bridge.desk.handle({ action: 'undo', id: shorter.undoId })
  const revised = makeHwpx([event('다른 행사'), para(dateLine), para(dateLine), para(dateLine)])
  writeFileSync(path, revised)
  const stale = await apply({ occurrences: [first, secondPlace] })
  assert.equal(stale.status, 'stale')
  assert.notEqual(stale.revision, revision)
  assert.equal(stale.matches.length, 3)
  assert.equal(stale.matches[0].heading, '다른 행사')
  assert.equal(key(readFileSync(path)), key(revised))
  writeFileSync(path, three)
  const once = await apply({ occurrence: first })
  assert.equal(once.status, 'changed')
  const held = key(readFileSync(path))
  assert.equal((await apply({ occurrence: secondPlace })).status, 'stale')
  assert.equal(key(readFileSync(path)), held)
  await bridge.desk.handle({ action: 'undo', id: once.undoId })
  const both = await apply({ occurrences: [secondPlace, first] })
  assert.equal(both.changedCount, 2)
  assert.equal(both.unchangedCount, 1)
  assert.deepEqual(both.changedLocations, ['1번 본문 · 회의', '2번 본문 · 회의'])
  assert.deepEqual(both.unchangedLocations, ['3번 본문 · 연수'])
  const updated = readFileSync(path)
  assert.deepEqual(
    findHwpx(updated, day.after).matches.map((m) => m.heading),
    ['회의', '회의']
  )
  assert.deepEqual(
    findHwpx(updated, day.before).matches.map((m) => m.heading),
    ['연수']
  )
  await bridge.desk.handle({ action: 'undo', id: both.undoId })
  assert.equal(key(readFileSync(path)), key(three))
  const numbered = makeHwpx([
    para('1. 회의'),
    para(`가. ${dateLine}`),
    para('2. 연수'),
    para(`가. ${dateLine}`)
  ])
  assert.deepEqual(
    findHwpx(numbered, day.before).matches.map((m) => m.heading),
    ['1. 회의', '2. 연수']
  )
  const uncertain = editHwpx(makeHwpx([para(dateLine), para(dateLine)]), day)
  assert.equal(uncertain.status, 'choose')
  assert.equal(uncertain.bytes, undefined)
  assert.deepEqual(
    uncertain.matches.map((m) => m.heading),
    [undefined, undefined]
  )
  const agenda = makeHwpx([
    event('봄 일정'),
    {
      type: 'table',
      headers: ['종류', '장소', '일시'],
      rows: [
        ['회의', '도서관', dateLine],
        ['연수', '도서관', dateLine]
      ]
    }
  ])
  const inCells = findHwpx(agenda, day.before)
  assert.deepEqual(
    inCells.matches.map((m) => [m.heading, m.rowLabel, m.columnLabel]),
    [
      ['봄 일정', '회의', '일시'],
      ['봄 일정', '연수', '일시']
    ]
  )
  const firstRow = editHwpx(agenda, {
    ...day,
    revision: inCells.revision,
    occurrences: [inCells.matches[0].occurrence]
  })
  assert.equal(findHwpx(firstRow.bytes, day.after).matches[0].rowLabel, '회의')
  assert.equal(findHwpx(firstRow.bytes, day.before).matches[0].rowLabel, '연수')
  const LegacyReader = loadReader()
  const copy = new LegacyReader(agenda)
  try {
    writeFileSync(join(root, '예전 일정.hwp'), copy.exportHwp(), { flag: 'wx' })
  } finally {
    copy.free()
  }
  const legacy = await call('school_hwpx_find', { word: day.before })
  assert.deepEqual(
    legacy.matches.filter((m) => m.readOnly).map((m) => [m.heading, m.rowLabel, m.columnLabel]),
    [
      ['봄 일정', '회의', '일시'],
      ['봄 일정', '연수', '일시']
    ]
  )
  assert.equal((await apply({ name: '예전 일정.hwp', occurrence: 1 })).status, 'readOnly')
  const oneLine = makeHwpx([para('배구 배구 배구')])
  const positions = findHwpx(oneLine, '배구')
  const two = editHwpx(oneLine, {
    before: '배구',
    after: '탁구 연습',
    revision: positions.revision,
    occurrences: [positions.matches[0].occurrence, positions.matches[2].occurrence]
  })
  assert.equal(findHwpx(two.bytes, '배구').matches[0].context, '탁구 연습 배구 탁구 연습')
  console.log('제목과 표, 번호 이동 방지, 여러 곳을 한 번에 고치고 원본 복원 확인')
  for (const kind of ['본문', '표', '조각', '머리말', '그림']) {
    const name = `${kind}.hwpx`
    const file = join(root, name)
    const input = sample(kind)
    writeFileSync(file, input, { flag: 'wx' })
    const found = await call('school_hwpx_find', { word: before })
    const hit = found.matches.find((item) => item.name === name)
    assert.equal(hit.inTable, kind === '표')
    if (kind === '표') {
      assert.equal(hit.previousLine, '자료 연구')
      assert.equal(hit.context, original)
    }
    assert.equal(hit.header, kind === '머리말')
    const change = await call('school_hwpx_edit', { name, before, after })
    assert.equal(change.status, 'changed')
    assert.match(change.notice, /금요일/)
    compare(kind, input, readFileSync(file))
    await bridge.desk.handle({ action: 'undo', id: change.undoId })
    assert.equal(key(readFileSync(file)), key(input))
    console.log(kind, '고친 곳과 원본 복원 확인')
  }
  // 되돌린 카드는 앱을 다시 켜도, 어느 단계에서 끊겨도, 그 뒤 문서를 또 고쳐도 되돌린 채여야 한다.
  const state = async (id) => (await bridge.desk.handle({ action: 'hwpxState', id })).hwpx
  const name = '되돌림.hwpx'
  const file = join(root, name)
  const input = sample('본문')
  const list = join(profile, 'school-restored.json')
  const saved = () => {
    const history = join(
      profile,
      readdirSync(profile).find((item) => item.endsWith('.edits'))
    )
    return [history, list]
  }
  async function reopen() {
    bridge.close()
    bridge = await open()
  }
  writeFileSync(file, input, { flag: 'wx' })
  for (const stop of ['다 마친 뒤', '문서만 되돌린 뒤', '번호까지 적은 뒤']) {
    const token = bridge.tickets.issue('sample', root)
    bridge.tickets.started(token, { onExit() {} })
    const edit = () =>
      bridge.rooms.operate(token, 'school_hwpx_edit', { name, before, after }, () => true)
    const { undoId } = await edit()
    const id = undoId.slice('hwpx:'.length)
    assert.equal(await state(undoId), 'kept')
    const [history] = saved()
    const backup = join(profile, 'school-originals', `${id}.bak`)
    const keep = [history, list, backup].map((path, index) => [path, `${base}/${index}`])
    keep.forEach(([path, copy]) => copyFileSync(path, copy))
    await bridge.desk.handle({ action: 'undo', id: undoId })
    assert.equal(key(readFileSync(file)), key(input))
    if (stop !== '다 마친 뒤') {
      const back = stop === '문서만 되돌린 뒤' ? keep : [keep[0], keep[2]]
      back.forEach(([path, copy]) => copyFileSync(copy, path))
    }
    await reopen()
    if (stop === '번호까지 적은 뒤') {
      writeFileSync(file, sample('표'))
    }
    assert.equal(await state(undoId), 'restored', stop)
    assert.deepEqual(JSON.parse(readFileSync(history, 'utf8')), [])
    writeFileSync(file, input)
    const next = bridge.tickets.issue('sample', root)
    bridge.tickets.started(next, { onExit() {} })
    const again = await bridge.rooms.operate(
      next,
      'school_hwpx_edit',
      { name, before, after },
      () => true
    )
    assert.equal(await state(undoId), 'restored', `${stop} 또 고침`)
    assert.equal(await state(again.undoId), 'kept')
    await bridge.desk.handle({ action: 'undo', id: again.undoId })
    console.log(`되돌림: ${stop} 끊겨도 다시 켠 뒤 맞음`)
  }
  assert.equal(await state('hwpx:00000000-0000-4000-8000-000000000000'), 'gone')
  await assert.rejects(state('hwpx:../x'), /확인/)
  const sheet = makeHwpx([
    heading,
    {
      type: 'table',
      headers: ['이름', '일시'],
      rows: [
        ['모임', before],
        ['발표', before]
      ]
    }
  ])
  const choose = editHwpx(sheet, { before, after })
  assert.equal(choose.status, 'choose')
  assert.equal(choose.matches.length, 2)
  assert.equal(choose.matches[0].previousLine, '모임')
  assert.equal(choose.matches[1].previousLine, '발표')
  const cells = makeHwpx([{ type: 'table', headers: ['A', 'B'], rows: [['행사', '행사 일정']] }])
  const adjacent = findHwpx(cells, '행사')
  assert.equal(adjacent.lineCount, 2)
  assert.equal(adjacent.matches[0].nextLine, undefined)
  assert.equal(adjacent.matches[1].previousLine, undefined)
  const repeated = makeHwpx([para('과학, 과학')])
  const same = editHwpx(repeated, { before: '과학', after: '국어' })
  assert.equal(same.total, 2)
  assert.equal(same.lineCount, 1)
  const picked = editHwpx(repeated, {
    before: '과학',
    after: '국어',
    occurrence: same.matches[1].occurrence,
    revision: same.revision
  })
  assert.equal(findHwpx(picked.bytes, '국어').matches[0].context, '과학, 국어')
  const lines = makeHwpx([para('연구 회의'), para(original), para('연구 발표'), para(original)])
  assert.equal(findHwpx(lines, '연구 회의').matches[0].nextLine, original)
  const dates = editHwpx(lines, { before, after })
  assert.equal(dates.status, 'choose')
  assert.equal(dates.bytes, undefined)
  assert.equal(dates.matches[0].previousLine, '연구 회의')
  assert.equal(dates.matches[1].previousLine, '연구 발표')
  const second = editHwpx(lines, {
    before,
    after,
    occurrence: dates.matches[1].occurrence,
    revision: dates.revision
  })
  assert.equal(findHwpx(second.bytes, before).matches[0].previousLine, '연구 회의')
  assert.equal(findHwpx(second.bytes, after).matches[0].previousLine, '연구 발표')
  const pair = makeHwpx([heading, para('모임 1월 12일'), para('발표 1월 12일(화)')])
  const options = editHwpx(pair, { before, after })
  assert.equal(options.status, 'choose')
  assert.equal(options.matches.length, 2)
  assert.equal(options.bytes, undefined)
  const choice = editHwpx(pair, {
    before,
    after,
    occurrence: options.matches[1].occurrence,
    revision: options.revision
  })
  assert.match(choice.notice, /연도/)
  assert.match(findHwpx(choice.bytes, before).matches[0].context, /모임/)
  assert.match(findHwpx(choice.bytes, after).matches[0].context, /발표/)

  const sums = makeHwpx([
    para('제출일 1/3'),
    { ...para('1/3 + 5/10'), fractions: true },
    { type: 'table', headers: ['풀이'], rows: [['2/6 + 3/6 = 5/6']], fractions: true }
  ])
  const math = editHwpx(sums, { before: '제출일 1/3', after: '제출일 1/5' })
  const xml = content(unzipSync(math.bytes))
  assert.ok(xml.includes('제출일 1/5'))
  assert.deepEqual(
    Array.from(xml.matchAll(/<hp:script>(.*?)<\/hp:script>/g), (m) => m[1]),
    ['{1} over {3}', '{5} over {10}', '{2} over {6}', '{3} over {6}', '{5} over {6}']
  )
  const Reader = loadReader()
  const reopened = new Reader(math.bytes)
  try {
    const equations = JSON.parse(reopened.getControlCodes('["수식"]'))
    assert.equal(equations.length, 5)
    assert.equal(equations.filter((eq) => eq.path[0]?.area === 'cell').length, 3)
  } finally {
    reopened.free()
  }
} finally {
  bridge.close()
  if (dirname(base) === parent) {
    rmSync(base, { recursive: true, force: true })
  }
}
