import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, truncateSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sax from 'sax'
import { unzipSync, strFromU8 } from 'fflate'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'
import { loadReader } from '../../../src/main/jeonbuk/documents.mjs'
import { makeHwpx, tableReport } from '../../../src/main/jeonbuk/hwpx.mjs'
import { formHwpx } from '../../../src/main/jeonbuk/hwpx-fill.mjs'
import { checkDraft } from '../../../src/main/jeonbuk/hwpx-draft.mjs'
import { sourceText } from '../../../src/main/jeonbuk/print-fields.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { createWorkspaces } from '../../../src/main/jeonbuk/workspaces.mjs'
import { locations } from '../../../src/main/jeonbuk/locations.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'hwpx-'))
const root = join(base, '문서')
const profile = join(base, '상태')
const images = join(base, '쪽그림')
for (const dir of [root, profile, images]) {
  mkdirSync(dir)
}
console.log(base)
const fs = new FolderFiles(profile, root)
const title = (text) => ({ type: 'title', text })
const text = (value) => ({ type: 'paragraph', text: value })
const table = (headers, rows) => ({ type: 'table', headers, rows })
function checkBlankStyles() {
  const bytes = makeHwpx([
    title('작품 기록'),
    table(
      ['항목', '기록'],
      [
        ['무늬', ''],
        ['종류', '사진'],
        ['크기', ''],
        ['구성', ''],
        ['형태', '']
      ]
    )
  ])
  const Reader = loadReader()
  const doc = new Reader(bytes)
  const [t] = JSON.parse(doc.getControlCodes('["표"]'))
  const args = [t.section, t.para, t.control]
  function format(d, cell) {
    const { fontFamily, fontSize, bold, textColor } = JSON.parse(
      d.getCellCharPropertiesAt(...args, cell, 0, 0)
    )
    const { alignment } = JSON.parse(d.getCellParaPropertiesAt(...args, cell, 0))
    return { fontFamily, fontSize, bold, textColor, alignment }
  }
  try {
    assert.deepEqual(format(doc, 3), format(doc, 2))
    assert.equal(format(doc, 3).bold, false)
    assert.equal(format(doc, 3).fontSize, 1100)
    doc.setCellProperties(...args, 2, JSON.stringify({ fillType: 'solid', fillColor: '#e8e8e8' }))
    for (const [i, fontSize, bold] of [
      [2, 1500, true],
      [3, 1700, true],
      [7, 900, false],
      [9, 1100, true],
      [11, 1600, false]
    ]) {
      doc.applyCharFormatInCell(
        ...args,
        i,
        0,
        0,
        doc.getCellParagraphLength(...args, i, 0),
        JSON.stringify({ fontName: '바탕', fontSize, bold, textColor: '#2266AA' })
      )
      doc.applyParaFormatInCell(...args, i, 0, JSON.stringify({ alignment: 'center' }))
    }
    const foreign = Buffer.from(doc.exportHwpx())
    const fills = [1, 2, 3, 4].map((id) => ({ id, value: '기록' }))
    const output = formHwpx(foreign, '', fills, () => ({ linked: [], source: '근거.txt' }))
    const saved = new Reader(output.bytes)
    try {
      for (const i of [2, 5, 7]) {
        assert.deepEqual(format(saved, i), format(doc, i))
      }
      for (const i of [3, 9, 11]) {
        assert.deepEqual(format(saved, i), { ...format(doc, i), fontSize: 1100, bold: false })
      }
    } finally {
      saved.free()
    }
  } finally {
    doc.free()
  }
}
checkBlankStyles()
console.log(
  '새 표의 빈칸 글씨, 외부 표의 크기·굵기 조정, 회색 제목 제외와 글꼴·색·줄 맞춤 보존 통과'
)
fs.hwpx(
  [],
  '인물의 마음.hwpx',
  [title('마음'), text('이름:'), text('인물 이름을 써 보세요.')],
  false,
  true
)
assert.deepEqual(fs.read([], '인물의 마음.hwpx').split(/\r?\n/).filter(Boolean), [
  '마음',
  '학년 ______    반 ______    번호 ______    이름 __________________',
  '인물 이름을 써 보세요.'
])
for (const hint of [
  '확정 후 입력하세요',
  '(확정 후 안내)',
  '※ 표시가 없는 내용은 확정',
  '[확정]',
  '인원 확인 필요'
]) {
  assert.throws(() => makeHwpx([table(['대상'], [[hint]])]), /작성용/)
}
const notice = [
  title('가정통신문'),
  text('참가 동의서를 회신해 주세요.'),
  text('시간 : ~ : 학교 (    )')
]
assert.throws(() => makeHwpx(notice), /회신란/)
fs.hwpx([], '회신.hwpx', [...notice, { type: 'reply', text: '____월 ____일' }])
assert.match(
  fs.read([], '회신.hwpx'),
  /____:____ ~ ____:____.*__________[^]*자르는 선[^]*학생[^]*이름 ___[^]*참가하지 않습니다[^]*회신 기한[^]*보호자/
)
const proposed = {
  name: '통신문.hwpx',
  blocks: [text('도시락과 물병을 준비해 주세요.'), text('보험료 포함')]
}
assert.throws(() => checkDraft(proposed, '박물관 견학'), /준비물/)
checkDraft(
  proposed,
  sourceText([
    { role: 'user', content: '도시락과 물병' },
    { role: 'assistant', content: [{ type: 'tool_use', name: 'school_read', id: 'a' }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: '보험료 포함' }] }
  ])
)
const docs = [
  [
    title('체험학습 계획서'),
    { type: 'heading', text: '1. 배움의 목적' },
    text('우리 고장의 문화유산을 둘러보고 역사 자료의 쓰임을 설명한다.'),
    { type: 'heading', text: '2. 하루 일정' },
    table(
      ['시각', '활동', '담당'],
      [
        ['09:00', '출발 및 안전 약속', '담임'],
        ['10:30', '박물관 관람', '모둠장'],
        ['13:40', '학교 도착', '담임']
      ]
    ),
    { type: 'signature', text: '인솔 책임자' }
  ],
  [
    title('가정통신문'),
    text('학부모님께'),
    text('다음 주 목요일에 학교 숲 체험학습을 진행합니다. 아래 두 가지를 확인해 주세요.'),
    { type: 'number', text: '운동화와 모자를 준비해 주세요.' },
    { type: 'number', text: '금요일까지 알려 주세요.' },
    { type: 'check', text: '체험학습에 참여합니다.' },
    { type: 'check', text: '다른 교육 활동을 신청합니다.' },
    { type: 'signature', text: '보호자' }
  ],
  [
    title('활동지'),
    text('① x < 10 & y > 2, "약수"와 ‘배수’를 구별해 봅시다.'),
    table(
      ['수', '약수', '발견한 점'],
      [
        ['12', '1, 2, 3, 4, 6, 12', ''],
        ['18', '\n\n', '\n\n']
      ]
    ),
    { type: 'pageBreak' },
    { type: 'heading', text: '② 내 방법을 설명해 봅시다.' },
    text('두 수의 공약수를 찾는 방법을 친구에게 설명해 보세요.'),
    { type: 'blank', lines: 5 },
    text('친구의 방법과 어떤 점이 다른가요?'),
    { type: 'blank', lines: 3 }
  ],
  [
    title('회의록'),
    text('독서 모임 회의  |  장소 學校 도서관  |  2:30 시작'),
    table(
      ['안건', '함께 정한 일'],
      [
        ['도서 구입', '학년별 희망 도서를 모아 다음 달에 함께 살펴봅니다. '.repeat(11).trim()],
        ['다음 모임', '금요일 오후\n도서관에서 만납니다.']
      ]
    ),
    { type: 'signature', text: '기록자' }
  ],
  [
    title('물품 표'),
    text('과학실 수업 준비물 현황'),
    table(
      ['순번', '물품명', '수량', '비고'],
      Array.from({ length: 30 }, (_, i) => [
        String(i + 1),
        ['눈금자', '돋보기', '거름종이'][i % 3],
        String(10 + i),
        i % 2 === 0 ? '보충' : '보관'
      ])
    )
  ]
]
function expected(blocks) {
  let number = 0
  return blocks.flatMap((b) => {
    if (b.type === 'table') {
      return [b.headers, ...b.rows].map(
        (row) => `| ${row.map((cell) => cell.replace(/\s+/g, ' ').trim()).join(' | ')} |`
      )
    }
    if (b.type === 'pageBreak' || b.type === 'blank') {
      return []
    }
    const prefix = b.type === 'check' ? '□ ' : b.type === 'number' ? `${String(++number)}. ` : ''
    return [prefix + b.text + (b.type === 'signature' ? '  __________________ (서명)' : '')]
  })
}
for (const blocks of docs) {
  const name = `${blocks[0].text}.hwpx`
  fs.hwpx([], name, blocks)
  const bytes = readFileSync(join(root, name))
  assert.equal(bytes.subarray(30, 38).toString(), 'mimetype')
  assert.equal(bytes.readUInt16LE(8), 0)
  const entries = unzipSync(bytes)
  for (const k of [
    'mimetype',
    'Contents/content.hpf',
    'Contents/header.xml',
    'Contents/section0.xml',
    'Preview/PrvText.txt'
  ]) {
    assert.ok(entries[k].length > 0, k)
  }
  for (const [k, v] of Object.entries(entries)) {
    if (/\.(xml|hpf|rdf)$/.test(k)) {
      sax.parser(true, { xmlns: true }).write(strFromU8(v)).close()
    }
  }
  const lines = expected(blocks)
  if (name === '활동지.hwpx') {
    lines.splice(1, 0, '학년 ______    반 ______    번호 ______    이름 __________________')
  }
  assert.deepEqual(fs.read([], name).split(/\r?\n/).filter(Boolean), lines)
  const Reader = loadReader()
  const doc = new Reader(bytes)
  try {
    if (name === '활동지.hwpx') {
      assert.ok(doc.getParagraphCount(0) > 10)
    }
    const { width, height } = JSON.parse(doc.getPageDef(0))
    assert.ok(Math.abs(width - 59528) < 5 && Math.abs(height - 84186) < 5)
    for (const t of JSON.parse(doc.getControlCodes('["표"]'))) {
      const head = JSON.parse(doc.getCellProperties(t.section, t.para, t.control, 0))
      const args = [t.section, t.para, t.control]
      if (name === '활동지.hwpx') {
        assert.equal(doc.getCellParagraphCount(...args, 7), 3)
      }
      if (name === '회의록.hwpx') {
        assert.equal(doc.getCellParagraphCount(...args, 5), 2)
      }
      assert.ok(head.isHeader)
      assert.equal(head.fillColor, '#e8e8e8')
    }
    if (name === '물품 표.hwpx' || name === '활동지.hwpx') {
      assert.ok(doc.pageCount() > 1)
    }
    for (let i = 0; i < doc.pageCount(); i++) {
      const svg = doc.renderPageSvg(i)
      sax.parser(true).write(svg).close()
      writeFileSync(join(images, `${blocks[0].text}-${i + 1}.svg`), svg)
    }
    console.log(name, bytes.length, '바이트', doc.pageCount(), '쪽, XML 및 전체 문단·표 대조 통과')
  } finally {
    doc.free()
  }
}
const Reader = loadReader()
const flow = new Reader(
  makeHwpx([
    ...Array.from({ length: 35 }, (_, i) => text(`활동 ${i}`)),
    { type: 'heading', text: '관찰 활동 계획' },
    table(
      ['순번', '활동'],
      Array.from({ length: 32 }, (_, i) => [
        String(i + 1),
        `활동 ${i + 1} 시작\n기록 ${i + 1}\n활동 ${i + 1} 마침`
      ])
    )
  ])
)
try {
  const [entry] = JSON.parse(flow.getControlCodes('["표"]'))
  const heading = entry.para - 1
  assert.equal(JSON.parse(flow.getParaPropertiesAt(0, heading)).keepWithNext, true)
  const position = (cell, line) =>
    JSON.parse(flow.getCursorRectInCell(0, entry.para, entry.control, cell, line, 0))
  assert.equal(JSON.parse(flow.getPageOfPosition(0, heading)).page, position(2, 0).pageIndex)
  assert.ok(position(64, 0).pageIndex > position(2, 0).pageIndex)
  for (let row = 1; row <= 32; row++) {
    const page = position(row * 2, 0).pageIndex
    for (let line = 0; line < 3; line++) {
      const pos = position(row * 2 + 1, line)
      assert.equal(pos.pageIndex, page)
      assert.equal(pos.cellOverflowed, false)
    }
  }
} finally {
  flow.free()
}
const sheet = new Reader(
  makeHwpx([
    title('수학 활동지'),
    ...Array.from({ length: 12 }, (_, i) => [
      text(`문제 ${i + 1}의 풀이를 써 보세요.`),
      { type: 'blank', lines: 3 }
    ]).flat()
  ])
)
try {
  const pageAt = (p) => JSON.parse(sheet.getPageOfPosition(0, p)).page
  assert.ok(sheet.pageCount() > 1)
  for (let p = 2; p < sheet.getParagraphCount(0); p += 4) {
    assert.equal(pageAt(p), pageAt(p + 3))
  }
} finally {
  sheet.free()
}
const gapTypes = ['title', 'heading', 'paragraph', 'number', 'check', 'signature', 'blank']
const gaps = new Reader(
  makeHwpx(
    gapTypes.flatMap((type) => [
      table(['항목'], [['확인']]),
      ...(type === 'blank' ? [{ type, lines: 1 }] : []),
      { type: type === 'blank' ? 'heading' : type, text: '표 다음 글' }
    ])
  )
)
try {
  const tables = JSON.parse(gaps.getControlCodes('["표"]'))
  assert.equal(tables.length, gapTypes.length)
  for (const entry of tables) {
    assert.equal(gaps.getParagraphLength(0, entry.para + 1), 0)
    assert.match(
      gaps.getTextRange(0, entry.para + 2, 0, gaps.getParagraphLength(0, entry.para + 2)),
      /표 다음 글/
    )
  }
} finally {
  gaps.free()
}
console.log('제목과 표 같은 쪽, 세 줄짜리 32행의 쪽 경계, 표 뒤 간격 7가지 통과')
function layout(bytes) {
  const doc = new Reader(bytes)
  try {
    const page = JSON.parse(doc.getPageDef(0))
    const tables = JSON.parse(doc.getControlCodes('["표"]')).map((entry) => {
      const args = [entry.section, entry.para, entry.control]
      const cells = JSON.parse(doc.getTableCellBboxes(...args))
      const { colCount, cellCount } = JSON.parse(doc.getTableDimensions(...args))
      const widths = Array.from(
        { length: cellCount },
        (_, cell) => JSON.parse(doc.getCellProperties(...args, cell)).width
      )
      return {
        width: JSON.parse(doc.getTableProperties(...args)).tableWidth,
        rows: cells
          .filter((cell) => cell.col === 0)
          .map(({ cellIdx }) =>
            widths.slice(cellIdx, cellIdx + colCount).reduce((sum, width) => sum + width, 0)
          ),
        left: Math.min(...cells.map((cell) => cell.x)),
        right: Math.max(...cells.map((cell) => cell.x + cell.w)),
        pages: new Set(cells.map((cell) => cell.pageIndex)).size
      }
    })
    const right = page.width - page.marginRight
    return {
      width: right - page.marginLeft,
      left: page.marginLeft / 75,
      right: right / 75,
      count: doc.pageCount(),
      tables
    }
  } finally {
    doc.free()
  }
}
const blankRows = (count, columns) => Array.from({ length: count }, () => Array(columns).fill(''))
const planBlocks = (before) => [
  title('숲 체험학습 계획서'),
  ...Array.from({ length: before }, (_, i) => text(`알릴 일 ${i + 1}`)),
  { type: 'heading', text: '4. 안전 대책' },
  table(['구분', '대책', '담당'], [['이동할 때', '', ''], ...blankRows(2, 3)]),
  { type: 'heading', text: '5. 예산' },
  table(['항목', '단가(원)', '수량', '금액(원)'], blankRows(4, 4))
]
for (const [blocks, sheet, width] of [
  [planBlocks(3), false, 48190],
  [[title('관찰 활동지'), table(['본 것', '모습', '까닭'], blankRows(2, 3))], true, 51024],
  [
    [title('단원 문제지'), table(['①', '②', '③', '④', '⑤'], [['가', '나', '다', '라', '마']])],
    true,
    51024
  ],
  [
    [
      title('문항정보표'),
      table(['번호', '내용', '영역', '난이도', '배점', '정답', '비고'], blankRows(40, 7))
    ],
    false,
    48190
  ]
]) {
  const bytes = makeHwpx(blocks, sheet)
  const { tables, ...body } = layout(bytes)
  assert.equal(body.width, width)
  for (const entry of tables) {
    assert.equal(entry.width, body.width)
    assert.ok(entry.rows.every((sum) => sum === body.width))
    assert.ok(Math.abs(entry.left - body.left) < 0.15 && Math.abs(entry.right - body.right) < 0.15)
  }
  assert.equal(tableReport(bytes), ` 표 ${tables.length}개, 본문과 좌우 끝 맞음(프로그램이 확인).`)
}
assert.equal(tableReport(makeHwpx([text('표 없는 글')])), '')
assert.equal(tableReport(Buffer.from('손상')), ' 표의 좌우 끝은 재지 못했습니다.')
{
  const doc = new Reader(makeHwpx(planBlocks(3)))
  const [entry] = JSON.parse(doc.getControlCodes('["표"]'))
  doc.setTableProperties(0, entry.para, entry.control, JSON.stringify({ outerLeft: 283 }))
  assert.match(tableReport(doc.exportHwpx()), /표 2개 가운데 1개는 본문과 좌우 끝이 다름/)
  doc.free()
}
// Whatever the lines above it, a small table stays on one page and a long one still splits.
for (const before of [18, 21, 27, 30, 36]) {
  const { count, tables } = layout(makeHwpx(planBlocks(before)))
  assert.equal(count, 2)
  assert.deepEqual(
    tables.map((entry) => entry.pages),
    [1, 1]
  )
}
assert.equal(
  layout(makeHwpx([text('긴 표'), table(['번호'], blankRows(30, 1))])).tables[0].pages,
  2
)
console.log('표 좌우 끝과 칸 합, 잰 값 안내, 작은 표가 갈라지지 않음 통과')
assert.throws(() => makeHwpx([{ type: 'blank', lines: 11 }]), /빈 줄/)
const name = '회의록.hwpx'
const before = readFileSync(join(root, name))
assert.throws(() => fs.hwpx([], name, docs[1]), /같은 이름/)
assert.throws(() => fs.hwpx([], '잘못.hwp', docs[1]), /hwpx/)
assert.throws(() => makeHwpx(Array(121).fill(text('글'))), /120개/)
assert.throws(() => makeHwpx(Array(8).fill(text('글'.repeat(2800)))), /20,000자/)
assert.throws(() => makeHwpx([table(['첫', '둘'], [['하나']])]), /같은 칸/)
assert.throws(() => makeHwpx([table(['첫'], [['가'.repeat(501)]])]), /500자/)
assert.throws(
  () =>
    makeHwpx([
      table(
        ['첫'],
        Array.from({ length: 51 }, () => ['글'])
      )
    ]),
  /50행/
)
assert.throws(() => makeHwpx([{ type: 'pageBreak' }]), /쪽 나눔/)
assert.throws(() => fs.showHangul([], name, 99), /쪽 번호/)
const service = openWorkspaceService(resolve('.'), profile, locations())
let allow = false
const workspace = createWorkspaces({
  profile,
  folders: service,
  sessionBot: () => 'class',
  lookup: () => null,
  approve: async (change) => {
    assert.match(change.before, /회의록/)
    assert.match(change.after, /계획서/)
    return allow
  },
  requireKey() {}
})
try {
  workspace.catalog.attach(root, { name: '문서', id: 'class' })
  workspace.catalog.save({ ...workspace.catalog.data, askChanges: true })
  const ticket = workspace.tickets.issue('대화')
  const saved = []
  workspace.tickets.started(ticket, {
    onExit() {},
    schoolCommands: { fileSaved: (file) => saved.push(file) }
  })
  const save = () =>
    workspace.operate(ticket, 'school_hwpx', { name, blocks: docs[0], replace: true }, () => true)
  assert.match(await save(), /승인이 없어/)
  assert.deepEqual(readFileSync(join(root, name)), before)
  assert.deepEqual(saved, [])
  allow = true
  assert.match(await save(), /표 1개, 본문과 좌우 끝 맞음\(프로그램이 확인\)/)
  const made = await workspace.operate(
    ticket,
    'school_hwpx',
    { name: '새 계획서.hwpx', blocks: planBlocks(3) },
    () => true
  )
  assert.match(made.result, /저장했습니다\. 표 2개, 본문과 좌우 끝 맞음/)
  assert.deepEqual(saved, [name, '새 계획서.hwpx'])
  assert.match(fs.read([], name), /계획서/)
  fs.restore(fs.status().change.id)
  assert.deepEqual(readFileSync(join(root, name)), before)
  const preview = await service.run(root, 'showHangul', [[], name, 0])
  assert.ok(preview.image.startsWith('data:image/svg+xml;base64,'))
  console.log('제한과 잘못된 입력 10건, 수정 거절·승인·원본 복원과 쪽 그림 확인 통과')
} finally {
  workspace.tickets.close()
  await service.close()
}
const large = ['hwp', 'hwpx', 'docx', 'xlsx', 'jpeg', 'gif', 'heic'].map((ext) => `가상.${ext}`)
const spare = join(base, '분류')
mkdirSync(spare)
for (const file of large) {
  const p = join(spare, file)
  writeFileSync(p, '가상')
  truncateSync(p, 4 * 1024 * 1024 + 1)
}
const sample = new FolderFiles(profile, spare)
assert.equal(sample.inspect([], true).files.filter((f) => f.nameOnly).length, 7)
for (const file of large.slice(0, 4)) {
  assert.throws(() => sample.read([], file), /4MB/)
}
console.log('큰 문서 4개와 사진 3개 이름 분류, 큰 문서 읽기 크기 안내 통과')
