import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { z } from 'zod'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { loadReader, documentText } from '../../../src/main/jeonbuk/documents.mjs'
import { makeHwpx, renderHangul } from '../../../src/main/jeonbuk/hwpx.mjs'
import { hwpxArchive } from '../../../src/main/jeonbuk/hwpx-zip.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'

assert.ok(process.argv[2], '시험용 임시 폴더를 지정해 주세요.')
const parent = resolve(process.argv[2])
const base = mkdtempSync(join(parent, 'fill-'))
const profile = join(base, '기록')
const home = join(base, '연습')
const room = join(base, '작업실')
const root = join(room, '자료')
for (const path of [profile, home, root]) {
  mkdirSync(path, { recursive: true })
}
process.env.JBAI_WORKROOM = room
const bot = { id: 'fill', name: '자료', folder: 'fill', agent: 'opencode' }
const source = '탐구~메모.txt'
writeFileSync(join(root, source), '기록 3개, 기록 4개, 합해서 7개')
const section = 'Contents/section0.xml'
const table = (headers, rows) => ({ type: 'table', headers, rows })
const para = (text) => ({ type: 'paragraph', text })
const make = (...blocks) => makeHwpx([{ type: 'title', text: '자료 확인' }, ...blocks])
function modify(bytes, change) {
  const archive = hwpxArchive(bytes)
  const xml = archive.read(section).toString()
  const next = change(xml)
  assert.notEqual(next, xml)
  return archive.replace(new Map([[section, Buffer.from(next)]]))
}
function merged() {
  const Reader = loadReader()
  const doc = new Reader(
    make(
      table(
        ['항목', '기록', '덧붙임'],
        [
          ['동아리', '', ''],
          ['교실', '과학실', '유지']
        ]
      )
    )
  )
  try {
    const [t] = JSON.parse(doc.getControlCodes('["표"]'))
    doc.mergeTableCells(t.section, t.para, t.control, 1, 1, 1, 2)
    return Buffer.from(doc.exportHwpx())
  } finally {
    doc.free()
  }
}
function verify(input, output, expected) {
  const old = unzipSync(input)
  const next = unzipSync(output)
  assert.deepEqual(Object.keys(next), Object.keys(old))
  for (const name of Object.keys(old)) {
    if (name !== section && name !== 'Preview/PrvText.txt') {
      assert.deepEqual(next[name], old[name], name)
    }
  }
  const xml = (files) => Buffer.from(files[section]).toString()
  const layout = (text) =>
    text
      .replace(/<hp:linesegarray>.*?<\/hp:linesegarray>/gs, '')
      .replace(/<hp:t\b[^>]*\/>|<hp:t\b[^>]*>.*?<\/hp:t>/gs, '')
  assert.equal(layout(xml(next)), layout(xml(old)), '글꼴, 표 너비, 합친 칸, 문단 모양')
  const Reader = loadReader()
  const doc = new Reader(output)
  try {
    const tables = JSON.parse(doc.getControlCodes('["표"]'))
    for (const [i, r, c, text] of expected) {
      const t = tables[i]
      const args = [t.section, t.para, t.control]
      const { cellCount } = JSON.parse(doc.getTableDimensions(...args))
      let actual
      for (let k = 0; k < cellCount; k++) {
        const p = JSON.parse(doc.getCellInfo(...args, k))
        if (p.row !== r || p.col !== c) {
          continue
        }
        actual = doc.getTextInCell(...args, k, 0, 0, doc.getCellParagraphLength(...args, k, 0))
      }
      assert.equal(actual, text, [i, r, c].join('/'))
    }
  } finally {
    doc.free()
  }
  const { count } = renderHangul(output, 0)
  for (let index = 0; index < count; index++) {
    const { image } = renderHangul(output, index)
    assert.match(Buffer.from(image.split(',')[1], 'base64').toString(), /<svg\b/)
  }
  return count
}

const bridge = await startBridge({
  repo: resolve('.'),
  profile,
  home,
  places: { homes: [], known: [], reserved: [] },
  models: [{ id: 'claude-haiku-5-5', label: '모의' }],
  sessionBot: () => bot.id,
  lookup: () => bot,
  requireKey() {},
  forward() {
    return Response.json({ content: [{ type: 'text', text: '모의 응답' }] })
  },
  approve() {
    throw new Error('한 문서의 빈칸을 채우는 중에 확인 창을 요청했습니다.')
  }
})
try {
  bridge.rooms.catalog.attach(root, bot)
  const ticket = bridge.tickets.issue(bot.id, root)
  const reviewed = []
  bridge.tickets.started(ticket, {
    onExit() {},
    schoolCommands: {
      finishRefusal() {
        return false
      },
      checkOverwrites(paths, empty) {
        reviewed.push({ paths, empty })
        return 'continue'
      },
      fileSaved() {}
    }
  })
  process.env.JBAI_TICKET = ticket
  process.env.JBAI_BRIDGE = bridge.environment.JBAI_BRIDGE
  assert.match(process.env.JBAI_BRIDGE, /^http:\/\/127\.0\.0\.1:\d+$/)
  const { tool } = await Classroom()
  const call = (name, args) => tool[name].execute(z.object(tool[name].args).parse(args))
  const list = async (name) => JSON.parse(await call('school_hwpx_find', { name }))
  const save = (name, revision, fills) => call('school_hwpx_edit', { name, revision, fills })
  const undo = (id) => bridge.desk.handle({ action: 'undo', id })
  const begin = () => bridge.rooms.turn(bridge.tickets.require(ticket).signal, Symbol())
  async function run(name, bytes, values, expected, extra = () => {}) {
    begin()
    const file = join(root, name)
    writeFileSync(file, bytes)
    const { blanks, revision } = await list(name)
    assert.deepEqual(
      blanks.map((b) => b.id),
      values.map((_, i) => i + 1),
      name
    )
    const fills = values.flatMap((value, i) =>
      value === null
        ? []
        : [{ id: i + 1, source, ...(typeof value === 'string' ? { value } : value) }]
    )
    const reply = await save(name, revision, fills.toReversed())
    assert.match(reply, /"kind":"hwpx-edit"/)
    assert.deepEqual(reviewed.splice(0), [{ paths: [file], empty: false }])
    assert.ok(reply.length <= 32000)
    const result = JSON.parse(reply)
    assert.equal(result.status, 'changed')
    assert.match(result.undoId, /^hwpx:[0-9a-f-]{36}$/)
    assert.equal(
      result.changedCount,
      values.filter((v) => v && v.source !== '없는 파일.txt').length
    )
    assert.equal(result.unchangedCount, values.length - result.changedCount)
    assert.ok(result.after.includes(source))
    const output = readFileSync(file)
    const count = verify(bytes, output, expected)
    const again = await list(name)
    assert.equal(again.blanks.length, result.unchangedCount)
    await extra({ blanks, result, count, output, revision, file })
    await undo(result.undoId)
    assert.deepEqual(readFileSync(file), bytes)
    console.log(
      name,
      '채움',
      result.changedCount,
      '유지',
      result.unchangedCount,
      '쪽',
      count,
      '다시 읽기·모양·복원 통과'
    )
  }
  const copies = [
    ['하늘 관찰.hwpx', [12]],
    ['색과 빛 탐구.hwpx', [5, 4, 4, 1]]
  ]
  for (const [name, sizes] of copies) {
    const bytes = make(
      ...sizes.map((size, t) =>
        table(
          ['차례', '관찰한 것'],
          Array.from({ length: size }, (_, r) => [`탐구 ${t + 1}회 ${r + 1}번`, ''])
        )
      )
    )
    const targets = sizes.flatMap((size, t) =>
      Array.from({ length: size }, (_, r) => [t, r + 1, 1])
    )
    const values = targets.map((_, i) => (i === 2 ? null : `입력${i + 1}`))
    await run(
      name,
      bytes,
      values,
      targets.map((p, i) => [...p, values[i] ?? '']),
      ({ blanks, result }) => {
        assert.ok(
          blanks.every(
            (b, i) =>
              b.left &&
              b.table === targets[i][0] + 1 &&
              b.row === targets[i][1] + 1 &&
              b.column === 2
          )
        )
        assert.match(result.notice, /비워 둔 칸: .*이 폴더의 파일에는 없음/)
        assert.ok(result.notice.includes(blanks[2].left))
      }
    )
  }
  const vertical = make(table(['동물', '식물', '도구'], [['', '', '']]))
  await run(
    '위아래.hwpx',
    vertical,
    ['새', '풀', '자'],
    [
      [0, 1, 0, '새'],
      [0, 1, 1, '풀'],
      [0, 1, 2, '자']
    ],
    ({ blanks }) => {
      assert.deepEqual(
        blanks.map((b) => b.label),
        ['동물', '식물', '도구']
      )
    }
  )
  const pairs = make(
    table(
      ['항목', '값', '항목', '값'],
      [
        ['과목', '', '요일', ''],
        ['학년', '', '장소', '본관']
      ]
    )
  )
  await run(
    '한 줄 두 쌍.hwpx',
    pairs,
    ['과학', '금요일', '6'],
    [
      [0, 1, 1, '과학'],
      [0, 1, 3, '금요일'],
      [0, 2, 1, '6'],
      [0, 2, 3, '본관']
    ],
    ({ blanks }) => {
      assert.deepEqual(
        blanks.map((b) => b.left),
        ['과목', '요일', '학년']
      )
    }
  )
  await run(
    '합친 칸.hwpx',
    merged(),
    ['수영'],
    [
      [0, 1, 1, '수영'],
      [0, 2, 1, '과학실'],
      [0, 2, 2, '유지']
    ],
    ({ blanks }) => {
      assert.equal(blanks[0].left, '동아리')
    }
  )
  const line = modify(
    make(para('재료: ____   수량 (____)개'), para('알림: ____'), para('이름(기록됨)')),
    (s) => s.replace('재료: ____', '재료: __</hp:t><hp:t>__').replace('(____)', '(   )')
  )
  await run(
    '본문~빈칸.hwpx',
    line,
    [
      '나무 & <종이>',
      { value: '7', calculation: '3 + 4' },
      { value: '없음', source: '없는 파일.txt' }
    ],
    [],
    ({ result, output }) => {
      const text = documentText('본문.hwpx', output)
      assert.match(text, /재료: 나무 & <종이>\s+수량 \(7\)개/)
      assert.match(text, /알림: ____/)
      assert.match(text, /이름\(기록됨\)/)
      assert.match(result.notice, /3 \+ 4 = 7/)
      assert.ok(!result.after.includes('없는 파일'))
    }
  )
  await run(
    '계산 안내.hwpx',
    make(
      para('합계: ____'),
      para('차이: ____'),
      para('묶음: ____'),
      para('분량: ____'),
      para('재료비: ____')
    ),
    [
      { value: '21,600원', calculation: '2,700×8=21600' },
      { value: '3명', calculation: '14 − 11 = 3' },
      { value: '9개', calculation: '3 × 3 = 9개' },
      { value: '6상자 (남은 낱개 포함)', calculation: '23 ÷ 4 = 5.75 → 6상자' },
      { value: '8400원', calculation: '700 × 12 = 8,400원 (포장 포함)' }
    ],
    [],
    ({ result }) => {
      assert.match(result.notice, /2,700×8 = 21,600원/)
      assert.match(result.notice, /14 − 11 = 3명/)
      assert.match(result.notice, /3 × 3 = 9개/)
      assert.match(result.notice, /5\.75 → 6상자 \(남은 낱개 포함\)/)
      assert.match(result.notice, /700 × 12 = 8,400원 \(포장 포함\)/)
      assert.equal(result.notice.match(/=/g).length, 5)
    }
  )
  const mixed = modify(
    make(
      table(
        ['계절', '봄', '여름'],
        [
          ['색', '', '가을'],
          ['기록', '보존', '']
        ]
      )
    ),
    (s) => s.replace(/(<hp:t>색<\/hp:t>.*?)<hp:t><\/hp:t>/s, '$1<hp:t/>')
  )
  await run(
    '문맥.hwpx',
    mixed,
    ['노랑', null],
    [
      [0, 1, 1, '노랑'],
      [0, 1, 2, '가을'],
      [0, 2, 1, '보존'],
      [0, 2, 2, '']
    ],
    ({ blanks }) => {
      assert.equal(blanks[0].label, undefined)
      assert.deepEqual(
        [blanks[0].left, blanks[0].above, blanks[0].right, blanks[0].below],
        ['색', '봄', '가을', '보존']
      )
    }
  )
  const long = make(
    table(
      ['주제', '활동'],
      Array.from({ length: 12 }, (_, i) => [`주제${i}`, ''])
    )
  )
  const values = Array.from({ length: 12 }, (_, i) => '관찰'.repeat(65) + i)
  await run(
    '긴 글.hwpx',
    long,
    values,
    values.map((v, i) => [0, i + 1, 1, v]),
    ({ result, count }) => {
      assert.ok(count > renderHangul(long, 0).count)
      assert.ok(result.notice.includes(`${count}쪽으로 늘었습니다`))
    }
  )
  begin()
  const name = '바뀐 양식.hwpx'
  const file = join(root, name)
  writeFileSync(file, pairs)
  const { revision } = await list(name)
  const item = { id: 1, value: '새 값', source }
  assert.match(await save(name, revision, []), /비워 둔 칸/)
  await assert.rejects(save(name, revision, [item, item]), /번호/)
  assert.deepEqual(readFileSync(file), pairs)
  writeFileSync(file, vertical)
  assert.match(await save(name, revision, [item]), /그대로/)
  assert.deepEqual(readFileSync(file), vertical)
  begin()
  assert.match((await list('옛 양식.hwp')).notice, /\.hwpx/)
  assert.match(await save('옛 양식.hwp', revision, [item]), /\.hwpx/)
  console.log('근거 없는 전체 보류, 중복 번호, 읽은 뒤 변경, 옛 한글 읽기 전용 안내 통과')
  begin()
  const formName = '철새 관찰.hwpx'
  const form = join(root, formName)
  const bytes = make(
    para('기록 순서'),
    table(
      ['분류', '결과'],
      [
        ['깃털 무늬', ''],
        ['날갯짓', ''],
        ['소리: ____', '둥지:']
      ]
    ),
    table(['확인', '확인자'], [['맑음', '기록자']])
  )
  writeFileSync(form, bytes)
  const first = await list(formName)
  assert.equal(first.blanks.length, 4)
  const comma = '새, 깃털.txt'
  writeFileSync(join(root, comma), '얼룩')
  writeFileSync(join(root, '별도.txt'), '빠름')
  const put = (fills) => save(formName, first.revision, fills)
  const missing = await put([
    { id: 1, value: '얼룩' },
    { id: 2, value: '빠름', source: [source, '빠진 글.txt'] }
  ])
  assert.match(missing, /근거를 적지 않았습니다/)
  assert.match(missing, /빠진 글.txt.*찾지 못했/)
  assert.doesNotMatch(missing, /비워 둔 칸/)
  await assert.rejects(put([{ id: 99, value: '얼룩', source }]), /번호.*99번/)
  assert.deepEqual(readFileSync(form), bytes)
  const written = JSON.parse(
    await put([
      { id: 1, value: '얼룩', source: comma },
      { id: 2, value: '빠름', source: `${source}, 별도.txt` },
      { id: 3, value: '낮음', source: [source, comma] },
      { id: 4, value: '나뭇가지', source }
    ])
  )
  assert.equal(written.changedCount, 4)
  assert.equal((await list(formName)).blanks.length, 0)
  for (const before of ['깃털 무늬', '결과']) {
    assert.match(
      await call('school_hwpx_edit', { name: formName, before, after: '교체' }),
      /표의 제목 칸/
    )
  }
  const actual = documentText(formName, readFileSync(form))
  assert.match(actual, /소리:\s*낮음/)
  assert.match(actual, /둥지:\s*나뭇가지/)
  await undo(written.undoId)
  assert.deepEqual(readFileSync(form), bytes)
  console.log(
    '쉼표 파일명 우선, 여러 출처, 누락·없는 이름·번호 오류 구분, 같은 칸의 이름표 보존 통과'
  )

  async function ask(turn, text) {
    const res = await fetch(`${process.env.JBAI_BRIDGE}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': ticket, 'x-jbai-turn': turn },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        messages: [
          { role: 'user', content: '지난번에는 깃털 무늬를 고쳐 줘' },
          { role: 'assistant', content: '완료' },
          {
            role: 'user',
            content: [
              { type: 'tool_result', content: '깃털 무늬', tool_use_id: 'aaa' },
              { type: 'text', text }
            ]
          }
        ]
      })
    })
    assert.equal(res.status, 200)
    await res.text()
  }
  const replace = (before, after, extra = {}) =>
    call('school_hwpx_edit', { name: formName, before, after, ...extra })
  await ask('guard', '빈칸을 채워 줘')
  await list(formName)
  for (const [before, after] of [
    ['깃털 무늬', '흰색'],
    ['무늬', '색상'],
    ['깃털 무늬', '깃털 무늬 얼룩'],
    ['소리', '크기'],
    ['결과', '새 결과']
  ]) {
    assert.match(await replace(before, after), /표의 제목 칸.*fills/)
  }
  const found = JSON.parse(await call('school_hwpx_find', { word: '무늬' }))
  assert.match(await replace('무늬', '회색', { tokens: [found.matches[0].token] }), /표의 제목 칸/)
  assert.deepEqual(readFileSync(form), bytes)
  assert.equal(JSON.parse(await replace('기록 순서', '관찰 순서')).changedCount, 1)
  assert.equal(JSON.parse(await replace('맑음', '흐림')).changedCount, 1)
  await ask('direct', '깃털 무늬를 깃털 색으로 고쳐 줘')
  await list(formName)
  assert.equal(JSON.parse(await replace('무늬', '색')).changedCount, 1)
  assert.match(documentText(formName, readFileSync(form)), /깃털 색/)
  console.log(
    '전체·일부·덧붙임·번호표로 제목 칸 교체 차단, 본문·일반 표·이번 요청에 적힌 제목 수정 통과'
  )
  const timetable = '관측표.hwpx'
  const schedule = make(
    table(
      ['순서', '시각', '비고'],
      [
        ['첫 관측', '8시', ''],
        ['마무리', '10시', '']
      ]
    )
  )
  writeFileSync(join(root, timetable), schedule)
  const update = (before, after) => call('school_hwpx_edit', { name: timetable, before, after })
  await ask('normal', '첫 순서의 시각을 여덟 시 반으로 고쳐 줘')
  assert.equal(JSON.parse(await update('8시', '여덟 시 반')).changedCount, 1)
  await ask('both', '첫 빈칸을 채우고 마지막 순서의 시각을 열한 시로 고쳐 줘')
  const slots = await list(timetable)
  const inserted = await save(timetable, slots.revision, [{ id: 1, source, value: '관측 시작' }])
  assert.equal(JSON.parse(inserted).changedCount, 1)
  assert.equal(JSON.parse(await update('10시', '열한 시')).changedCount, 1)
  assert.match(await update('마무리', '덮어쓰기'), /표의 제목 칸/)
  assert.match(await update('비고', '덮어쓰기'), /표의 제목 칸/)
  await ask('different', '순서 이름을 고쳐 줘')
  assert.equal(JSON.parse(await update('마무리', '종료')).changedCount, 1)
  await ask('failed', '여기에 내용을 넣어 줘')
  assert.match(await save(timetable, slots.revision, [{ id: 1, source, value: '늦음' }]), /그대로/)
  assert.match(await update('비고', '덮어쓰기'), /표의 제목 칸/)
  console.log(
    '일반 수정과 같은 표의 시각 변경 허용, 왼쪽·위쪽 이름표 보호, 다 채운 뒤·다음 부탁·채우기만 보낸 경우 통과'
  )
  const sheet = '운동회 신청.hwpx'
  const sheetFile = join(root, sheet)
  const original = make(
    table(
      ['안내', '내용'],
      [
        ['장소', ''],
        ['시각', '']
      ]
    )
  )
  writeFileSync(sheetFile, original)
  const edit = (before, after) => call('school_hwpx_edit', { name: sheet, before, after })
  for (const [i, request] of [
    '‘장소’ 칸에 체육관을 써 줘',
    '장소, 시각 칸을 채워 주세요',
    '장소 칸을 체육관으로 채워 줘'
  ].entries()) {
    await ask(`mention${i}`, request)
    const found = await list(sheet)
    assert.match(await edit('장소', '체육관'), /표의 제목 칸/)
    assert.deepEqual(readFileSync(sheetFile), original)
    if (i === 2) {
      const filled = JSON.parse(
        await save(sheet, found.revision, [{ id: 1, value: '체육관', source }])
      )
      assert.equal(filled.changedCount, 1)
      verify(original, readFileSync(sheetFile), [
        [0, 1, 0, '장소'],
        [0, 1, 1, '체육관']
      ])
      await undo(filled.undoId)
    }
  }
  await ask('rename', '‘장소’를 ‘모이는 곳’으로 바꾸고 나머지 빈칸도 채워 줘')
  await list(sheet)
  assert.match(await edit('장소', '체육관'), /표의 제목 칸/)
  assert.match(await edit('장소', '장소 모이는 곳'), /표의 제목 칸/)
  assert.equal(JSON.parse(await edit('장소', '모이는 곳')).changedCount, 1)
  const renamed = await list(sheet)
  const completed = await save(sheet, renamed.revision, [
    { id: 1, value: '체육관', source },
    { id: 2, value: '아침', source }
  ])
  assert.equal(JSON.parse(completed).changedCount, 2)
  assert.equal((await list(sheet)).blanks.length, 0)
  verify(original, readFileSync(sheetFile), [
    [0, 1, 0, '모이는 곳'],
    [0, 1, 1, '체육관'],
    [0, 2, 1, '아침']
  ])
  await ask('part', '‘모이는’이라는 말을 ‘만나는’으로 바꿔 줘')
  await undo(JSON.parse(completed).undoId)
  await list(sheet)
  assert.match(await edit('모이는', '떠나는'), /표의 제목 칸/)
  assert.equal(JSON.parse(await edit('모이는', '만나는')).changedCount, 1)
  console.log('칸 채우기와 제목 바꾸기 구분, 원문·새 글과 부분 수정 일치, 바꾼 뒤 빈칸 채우기 통과')
} finally {
  await bridge.close()
  rmSync(base, { recursive: true, force: true })
}
