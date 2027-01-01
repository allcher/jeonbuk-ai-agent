// 다듬은 문서가 원문의 사실을 지키고 한눈에 보이는지, 진짜 저장 길로 확인한다. AI만 흉내 낸다.
// node hwpx-polish-check.mjs <시험용 상위 폴더>
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'
import { documentText, loadReader } from '../../../src/main/jeonbuk/documents.mjs'
import { joinScraps, misplacedPointers, resultRow } from '../../../src/main/jeonbuk/hwpx-flow.mjs'
import { documentFonts } from '../../../src/main/jeonbuk/hwpx-fonts.mjs'
import { linesOf } from '../../../src/main/jeonbuk/hwpx-pages.mjs'
import { checkRewrites, groupNotes } from './hwpx-polish-rewrites.mjs'
import { checkFollowUps } from './hwpx-polish-followup.mjs'
import { makeHwpx, tableReport } from '../../../src/main/jeonbuk/hwpx.mjs'
import { explain, locations } from '../../../src/main/jeonbuk/locations.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { createWorkspaces } from '../../../src/main/jeonbuk/workspaces.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'polish-'))
const images = join(base, '쪽그림')
mkdirSync(images)
const drafts = JSON.parse(
  readFileSync(new URL('./hwpx-polish-drafts.json', import.meta.url), 'utf8')
)
// 진짜 봇(소넷)이 2027년 1월 1일에 처음 보낸 요청 그대로. 원문도 지어낸 보고서다.
const request = JSON.parse(
  readFileSync(new URL('./hwpx-polish-request.json', import.meta.url), 'utf8')
)
const Reader = loadReader()
const state = join(base, '상태')
mkdirSync(state)
const service = openWorkspaceService(resolve('.'), state, locations())
const ask = '이 보고서를 심사위원이 한눈에 알아보게 다듬어 줘. 숫자랑 사실은 바꾸지 마.'
const failures = []
let count = 0
async function check(name, run) {
  count++
  try {
    await run()
    console.log('통과', name)
  } catch (error) {
    failures.push(name)
    console.error('실패', name, error.message.slice(0, 900))
  }
}

/** 문서 하나가 든 폴더와 새 대화를 연다. */
let opened = 0
function open(key, { font, said = ask, original = (drafts[key] ?? request).original } = {}) {
  const root = join(base, `${++opened} ${key}`)
  const profile = join(state, `${opened}`)
  mkdirSync(root)
  mkdirSync(profile)
  writeFileSync(join(root, '초안.hwpx'), makeHwpx(original, false, '', { font }))
  const id = `bot${opened}`
  const workspace = createWorkspaces({
    profile,
    folders: service,
    sessionBot: () => id,
    lookup: () => null,
    approve: async () => true,
    filesChanged() {},
    requireKey() {}
  })
  workspace.catalog.attach(root, { name: basename(root), id })
  const ticket = workspace.tickets.issue('대화')
  workspace.tickets.started(ticket, { onExit() {} })
  const { signal } = workspace.tickets.require(ticket)
  // 여러 쪽 문서를 처음 읽으면 맛보기 글만 온다. 원문은 도구가 스스로 끝까지 읽어야 한다.
  workspace.sources.set(signal, `${said} {"name":"초안.hwpx","excerpt":"교육용 소프트웨어"}`)
  const save = (args) =>
    workspace.operate(
      ticket,
      'school_hwpx',
      {
        name: '다듬은 글.hwpx',
        original: '초안.hwpx',
        scope: said === ask ? 'full' : undefined,
        blocks: drafts[key]?.polished,
        ...args
      },
      () => true
    )
  return {
    root,
    save,
    read: (page) =>
      workspace.operate(ticket, 'school_read', { name: '초안.hwpx', page }, () => true),
    async refusal(args) {
      const before = readdirSync(root).length
      try {
        await save(args)
      } catch (error) {
        assert.equal(readdirSync(root).length, before)
        return explain(error)
      }
      throw new Error('저장하지 않아야 할 문서를 저장했습니다.')
    },
    bytes: (name = '다듬은 글.hwpx') => readFileSync(join(root, name)),
    text: (name = '다듬은 글.hwpx') => documentText(name, readFileSync(join(root, name)))
  }
}
/** 그려진 줄과 색칠한 칸의 왼쪽과 오른쪽 끝. 줄은 두께의 반이 양옆으로 나간다. */
function drawn(svg) {
  const shapes = []
  for (const [, tag, rest] of svg
    .replace(/<defs>[\s\S]*?<\/defs>/g, '')
    .matchAll(/<(line|rect)\b([^>]*)>/g)) {
    const at = (name) => Number(new RegExp(` ${name}="([^"]+)"`).exec(rest)?.[1] ?? 0)
    if (tag === 'line') {
      const half = at('x1') === at('x2') ? at('stroke-width') / 2 : 0
      shapes.push({
        from: Math.min(at('x1'), at('x2')) - half,
        to: Math.max(at('x1'), at('x2')) + half
      })
    } else if (!/fill="(?:#ffffff|white|none)"/.test(rest) && at('width') < 700) {
      shapes.push({ from: at('x'), to: at('x') + at('width') })
    }
  }
  return shapes
}
function pages(bytes, label) {
  const doc = new Reader(bytes)
  try {
    const tables = JSON.parse(doc.getControlCodes('["표"]')).map(({ section, para, control }) => {
      const args = [section, para, control]
      const cells = JSON.parse(doc.getTableCellBboxes(...args))
      const heading = para ? JSON.parse(doc.getPageOfPosition(0, para - 1)).page : 0
      return { args, cells, heading, pages: [...new Set(cells.map((cell) => cell.pageIndex))] }
    })
    // 저장한 파일을 막 열면 getLineInfo는 늘 한 줄이라고 답한다. 글자의 자리로 진짜 줄을 센다.
    const lines = []
    const alone = []
    const at = []
    for (let p = 0; p < doc.getParagraphCount(0); p++) {
      const text = doc.getTextRange(0, p, 0, doc.getParagraphLength(0, p))
      const found = linesOf(doc, p)
      for (const { end, from } of found) {
        lines.push([text.slice(from, end), text.slice(end)])
      }
      const on = found.map(({ page }) => page)
      at.push({ text, on, heading: JSON.parse(doc.getParaPropertiesAt(0, p)).keepWithNext })
      const over = on.filter((page) => page > on[0]).length
      if (over === 1 || (over && on.length - over === 1)) {
        alone.push(text)
      }
    }
    // 표를 설명하는 글이 표와 다른 쪽에 있으면 적어 둔다.
    const apart = tables.flatMap(({ args: [, para], pages: [page] }) => {
      const words = []
      for (let p = para - 1; p > 0 && at[p].text; p--) {
        words.push(at[p])
        if (at[p].heading) {
          break
        }
      }
      return words.filter(({ on }) => on.some((other) => other !== page)).map(({ text }) => text)
    })
    const lists = []
    for (let p = 0; p < doc.getParagraphCount(0); p++) {
      const number = /^(\d+)\. /.exec(doc.getTextRange(0, p, 0, doc.getParagraphLength(0, p)))?.[1]
      if (number === '1') {
        lists.push([])
      }
      if (number) {
        lists.at(-1).push(JSON.parse(doc.getPageOfPosition(0, p)).page)
      }
    }
    const { width, marginLeft, marginGutter, marginRight } = JSON.parse(doc.getPageDef(0))
    const [left, right] = [marginLeft + marginGutter, width - marginRight].map((at) => at / 75)
    const edges = { from: Infinity, to: -Infinity }
    for (let i = 0; i < doc.pageCount(); i++) {
      const svg = doc.renderPageSvg(i)
      for (const { from, to } of drawn(svg)) {
        edges.from = Math.min(edges.from, from - left)
        edges.to = Math.max(edges.to, to - right)
      }
      if (label) {
        writeFileSync(join(images, `${label}-${i + 1}쪽.svg`), svg)
      }
    }
    return { count: doc.pageCount(), tables, lines, edges, lists, alone, apart }
  } finally {
    doc.free()
  }
}
const change = (blocks, find, edit) =>
  blocks.flatMap((block) => (find(block) ? (edit ? [edit(structuredClone(block))] : []) : [block]))
const isTable = (header) => (block) => block.type === 'table' && block.headers.includes(header)
const says = (words) => (block) => block.text?.includes(words)

for (const key of Object.keys(drafts)) {
  await check(`${key}: 한 번에 저장되고 표와 줄이 갈라지지 않음`, async () => {
    const it = open(key)
    const { result, tell } = await it.save()
    assert.match(result, /좌우 끝 맞음/)
    assert.equal(/사진을 이 폴더에/.test(tell ?? ''), key === '물')
    pages(it.bytes('초안.hwpx'), `${key} 앞`)
    const { tables, lines, edges, lists, alone, apart } = pages(it.bytes(), `${key} 뒤`)
    assert.ok(
      lines.some(([, rest]) => rest),
      '줄을 세지 못함'
    )
    assert.deepEqual([alone, apart], [[], []], '한 줄만 넘어가거나 설명과 표가 갈라짐')
    // 셀 너비만이 아니라 그려진 테두리와 색의 끝까지 본문 안에 든다(가장 가는 줄의 반, 0.06mm만 걸침).
    assert.ok(edges.from > -0.3 && edges.to < 0.3, `본문 밖으로 나옴 ${JSON.stringify(edges)}`)
    assert.ok(
      lists.every((on) => new Set(on).size === 1),
      '짧은 번호 목록이 두 쪽으로 갈라짐'
    )
    for (const table of tables) {
      assert.equal(table.pages.length, 1, '표가 두 쪽으로 갈라짐')
      assert.equal(table.heading, table.pages[0], '제목과 표가 다른 쪽에 있음')
    }
    for (const [line, rest] of lines) {
      assert.ok(!rest || /\s$/.test(line) || /^\s/.test(rest), `낱말이 갈라짐: ${line}`)
    }
    const text = it.text()
    assert.equal(text.includes('→'), key !== '규칙')
    assert.doesNotMatch(text, /사진|\[그림/)
    assert.equal(tables.length, { 물: 5, 책: 3, 규칙: 2 }[key])
  })
}
const introduced = (blocks, lead) =>
  change(blocks, says('적용 기록 ·'), (b) => ({ ...b, text: lead }))
groupNotes(request)
for (const key of ['first', 'second']) {
  request[key] = joinScraps(
    request[key].flatMap((b) =>
      b.type === 'paragraph'
        ? b.text
            .replace('뒤에 결과를', '앞의 결과를')
            .split('\n')
            .map((text) => ({ ...b, text }))
        : [b]
    )
  )
}
const good =
  '초등학교 4학년이 온도 막대를 움직이며 물의 상태를 살피고 그 근거를 찾아 적는 과학 프로그램'
await check('진짜 봇의 첫 요청: 첫 줄 하나만 짚고, 그것만 고치면 저장됨', async () => {
  const it = open('진짜 요청')
  const refused = await it.refusal({ blocks: request.first })
  assert.match(refused, /고칠 곳 1군데[^]*lead[^]*부제를 옮긴 줄[^]*무엇을 배우는 프로그램/)
  for (const word of ['초등학교 4학년', '온도 조절 막대 움직이기', '근거를 직접 찾아 적을 수']) {
    assert.ok(refused.includes(word), word)
  }
  assert.doesNotMatch(refused, /앞뒤의 수|하지 않은 것|moved/)
  const { result } = await it.save({ blocks: introduced(request.first, good) })
  assert.match(result, /좌우 끝 맞음/)
  const text = it.text()
  assert.ok(text.indexOf(good) < text.indexOf('수업과 수치는 모두 예시입니다'), '부제가 사라짐')
  assert.match(text, /상태와 근거를 모두 씀[^]*9명\(예시\)[^]*17명\(예시\)/)
  pages(it.bytes(), '진짜 요청 뒤')
})
await check('첫 줄과 무엇의 수인지를 바르게 넣은 같은 요청은 한 번에 저장됨', async () => {
  const it = open('진짜 요청')
  await it.save({ blocks: introduced(request.second, good) })
  assert.match(it.text(), /상태와 근거를 모두 쓴 학생 수/)
})
await check('무엇의 수인지 알 수 없으면 그것만 묻고 앞뒤의 수를 또 말하지 않음', async () => {
  const it = open('진짜 요청')
  const blocks = change(introduced(request.first, good), isTable('학생 수'), (b) => b).map((b) =>
    b.type === 'numbers' ? { ...b, bars: [{ name: '보기 전', value: 9 }, b.bars[1]] } : b
  )
  const refused = await it.refusal({ blocks })
  assert.match(refused, /고칠 곳 1군데[^]*무엇의 수인지/)
})
await check('첫 줄이 제목이나 부제와 거의 같거나 만든 것이 없으면 막음', async () => {
  for (const [key, lead] of [
    ['진짜 요청', '온도에 따른 물의 상태 관찰 프로그램'],
    ['진짜 요청', '4학년 학생 24명(예시)이 물의 상태를 살핀 수업'],
    ['규칙', '우리 반 약속 만들기 이야기']
  ]) {
    const blocks = drafts[key]?.polished ?? request.first
    const sent = blocks.map((b) => (b.type === 'lead' ? { ...b, text: lead } : b))
    const refused = await open(key).refusal({ blocks: sent })
    assert.match(refused, /고칠 곳 1군데[^]*80자 이내 한 문장/, lead)
    assert.equal(/프로그램’인지/.test(refused), key !== '규칙')
  }
})
await check('첫 줄이 조금 길거나 낯선 물건 이름으로 끝나도 막지 않고 본문 안에 그림', async () => {
  for (const lead of [
    '초등학교 4학년 학생들이 과학 시간에 온도 조절 막대를 움직이며 얼음과 물의 모습을 살펴보고 그렇게 생각한 근거를 직접 찾아 적는 법을 배우는 교육용 소프트웨어',
    '4학년이 온도를 바꾸며 얼음과 물의 모습을 살피고 근거를 적는 온도 무대'
  ]) {
    const it = open('진짜 요청')
    const { result } = await it.save({ blocks: introduced(request.first, lead) })
    assert.match(result, /좌우 끝 맞음/)
    const { edges } = pages(it.bytes(), '긴 첫 줄')
    assert.ok(edges.from > -0.3 && edges.to < 0.3, JSON.stringify(edges))
  }
})
await check('막대의 길이가 수의 비율과 같음', async () => {
  const it = open('물')
  await it.save()
  const [, numbers] = pages(it.bytes()).tables
  const row = (n) => numbers.cells.filter((cell) => cell.row === n && cell.col > 0)
  for (const [n, value] of [
    [3, 9],
    [5, 17]
  ]) {
    const bars = row(n).sort((a, b) => a.x - b.x)
    const area = bars.slice(0, -1).reduce((sum, cell) => sum + cell.w, 0)
    assert.ok(Math.abs(bars[0].w / area - value / 24) < 0.003, `${bars[0].w} / ${area}`)
  }
})
await check('원문에 늘 붙던 (예시)가 빠지면 도구가 다시 붙임', async () => {
  const it = open('물')
  const { tell } = await it.save()
  assert.match(tell, /표시를 2곳에 다시/)
  assert.match(it.text(), /24명\(예시\), 과학 2차시\(예시\)/)
  assert.match(it.text(), /8명\(예시\) 늘었다/)
  assert.doesNotMatch(it.text(), /\d명(?!\(예시\))/)
})
await check('진짜 봇의 둘째 요청: 토막과 가리키는 말, 문장과 자리를 함께 짚음', async () => {
  const it = open('진짜 요청')
  const refused = await it.refusal({ blocks: request.third })
  assert.match(refused, /고칠 곳 4군데[^]*‘뒤에 결과’: 가리키는 결과가 이제 이 문장보다 앞에/)
  assert.match(refused, /표 밑 한 줄[^]*겹침/)
  assert.match(refused, /토막으로 읽히는 곳: ‘[^]*’부터 \d개, ‘[^]*bullet/)
  // 그대로 다시 보내면 또 막지 않고 도구가 이어 붙인다.
  const { tell } = await it.save({ blocks: request.third })
  assert.match(tell, /‘뒤에 결과’라는 말이 맞는 자리를/)
  assert.match(it.text(), /예상부터 [^\n]*다\. [^\n]*다\. /)
  const fresh = open('진짜 요청')
  await fresh.save({ blocks: request.thirdFixed })
  assert.match(fresh.text(), /• 따로 가입할 필요가 없다/)
  for (const [bytes, label] of [
    [it.bytes(), '둘째 요청 그대로'],
    [fresh.bytes(), '둘째 요청 고침']
  ]) {
    const { tables, alone, apart, edges } = pages(bytes, label)
    assert.deepEqual([alone, apart], [[], []], label)
    assert.ok(tables.every((table) => table.pages.length === 1, label))
    assert.ok(edges.from > -0.3 && edges.to < 0.3, label)
  }
})
await check('글의 길이를 바꿔 가며 저장해도 한 줄이나 표가 홀로 남지 않음', async () => {
  const filler = '아이들이 화면을 보며 생각을 적었다. '
  for (let more = 1; more <= 12; more++) {
    const at = request.thirdFixed.findIndex(says('이것이 이 프로그램을'))
    const blocks = request.thirdFixed.with(at, {
      type: 'paragraph',
      text: `${request.thirdFixed[at].text} ${filler.repeat(more).trim()}`
    })
    const { tables, alone, apart } = pages(makeHwpx(blocks))
    assert.ok(tables.every((table) => table.pages.length === 1, `${more}: 표가 갈라짐`))
    assert.deepEqual([alone, apart], [[], []], `${more}문장 더함`)
  }
})
await check('가리키는 말은 자리가 뒤바뀐 것이 틀림없을 때만 짚음', async () => {
  const line = (text) => ({ type: 'paragraph', text })
  const rows = [
    ['언제', '학생 수'],
    ['수업 뒤', '17명']
  ]
  const grid = { type: 'table', headers: rows[0], rows: rows.slice(1) }
  const later = '자세한 것은 아래 표에 적었다.'
  const before = { order: [{ line: later }, { rows }] }
  const wrong = (order, ...blocks) => misplacedPointers(order, blocks).length
  assert.equal(wrong(before, grid, line(later)), 1)
  assert.equal(wrong(before, line(later), grid), 0)
  const sayings = [
    '수업 뒤의 결과를 적었다.',
    '책을 읽은 뒤에 기록을 남겼다.',
    '다음에는 다른 방법을 쓰려고 한다.',
    '수업 앞의 계획을 바꾸었다.'
  ]
  for (const text of sayings) {
    assert.equal(wrong({ order: [{ line: text }, { rows }] }, grid, line(text)), 0, text)
  }
})
await check('큰 숫자의 뒤와 맞는 표의 줄이 하나일 때만 옅게 칠함', async () => {
  const bars = [
    { name: '수업 전', value: 9 },
    { name: '수업 뒤', value: 17 }
  ]
  const numbers = { type: 'numbers', text: '쓴 학생 수', unit: '명', bars }
  const grid = (...rows) => ({ type: 'table', headers: ['언제', '학생 수'], rows })
  const [early, late] = [
    ['수업 전', '9명(예시)'],
    ['수업 뒤', '17명(예시)']
  ]
  assert.equal(resultRow([numbers, grid(early, late)]).row, 2)
  assert.equal(resultRow([numbers, grid(late, early, late)]), undefined)
  assert.equal(resultRow([numbers, grid(early, ['수업 뒤', '5명'])]), undefined)
  assert.equal(resultRow([grid(early, late)]), undefined)
  const it = open('진짜 요청')
  await it.save({ blocks: request.thirdFixed })
  const svg = new Reader(it.bytes())
  const drawnPages = Array.from({ length: svg.pageCount() }, (_, i) => svg.renderPageSvg(i)).join()
  svg.free()
  // 한 줄의 세 칸에만 칠한다.
  assert.equal(drawnPages.match(/<rect[^>]*fill="#e6edf8"/g)?.length, 3)
})
const lost = [
  ['물', '결과 표', isTable('학생 수'), undefined, /\[표\] ‘살펴본 내용, 언제, 학생 수’: 3줄/],
  [
    '물',
    '표의 한 줄',
    isTable('학생 수'),
    (b) => ({ ...b, rows: b.rows.slice(0, 2) }),
    /\[표의 줄\] ‘0℃에서 얼음만/
  ],
  [
    '물',
    '표의 수',
    isTable('학생 수'),
    (b) => ({ ...b, rows: b.rows.map((r) => r.map((c) => c.replace('5명', '6명'))) }),
    /\[원문에 없는 수\] ‘6명’/
  ],
  ['물', '세는 방법', says('세지 않았다'), undefined, /\[세는 방법\] ‘상태 이름만 적거나/],
  ['물', '한계', says('일반화하거나'), undefined, /\[한계\]/],
  ['물', '앞뒤의 수', (b) => b.type === 'numbers', undefined, /\[앞뒤의 수\] ‘수업 전 9명/],
  ['물', '한 줄 소개', (b) => b.type === 'lead', undefined, /lead를 한 줄/],
  ['책', '세는 방법', says('한 번으로 세었다'), undefined, /\[세는 방법\]/],
  [
    '책',
    '표의 한 줄',
    isTable('1학기'),
    (b) => ({ ...b, rows: b.rows.slice(1) }),
    /\[표의 줄\] ‘1반, 96권, 171권’/
  ],
  ['규칙', '표', isTable('약속'), undefined, /\[표\] ‘언제, 약속’/]
]
for (const [key, name, find, edit, expected] of lost) {
  await check(`${key}: ${name}이(가) 빠지면 무엇인지 알려 주고 저장하지 않음`, async () => {
    const it = open(key)
    const blocks = change(drafts[key].polished, find, edit)
    assert.match(await it.refusal({ blocks }), expected)
    await it.save()
  })
}
await check('숫자가 없는 글에는 숫자 칸을 만들지 않음', async () => {
  const [head, lead, ...rest] = drafts.규칙.polished
  const numbers = { type: 'numbers', text: '지킨 학생', bars: [{ name: '뒤', value: 20 }] }
  const refused = await open('규칙').refusal({ blocks: [head, lead, numbers, ...rest] })
  assert.match(refused, /원문이나 부탁에 없는 수 20/)
})
await check('옮겼다고 적으면 지나가고 선생님께 드릴 말로 남음', async () => {
  const it = open('물')
  const blocks = change(drafts.물.polished, isTable('화면에서 하는 일'))
  const refused = await it.refusal({ blocks })
  assert.match(refused, /moved/)
  const { tell } = await it.save({
    blocks,
    moved: [{ original: '화면에서 하는 일, 보이는 변화', note: '무엇을 할 수 있나 문단에 합침' }]
  })
  assert.match(
    tell,
    /그대로 넣으세요[^]*화면에서 하는 일, 보이는 변화’: 무엇을 할 수 있나 문단에 합침/
  )
})
await check('같은 까닭으로 끝없이 막지 않고 확인할 말로 남김', async () => {
  const it = open('물')
  const blocks = change(drafts.물.polished, isTable('화면에서 하는 일'))
  await it.refusal({ blocks })
  await it.refusal({ blocks })
  const { tell } = await it.save({ blocks })
  assert.match(tell, /없을 수 있으니 확인해 주세요: ‘화면에서 하는 일, 보이는 변화’/)
})
await check('원문 이름을 빠뜨리면 한 번 묻고, 새 글이라면 그대로 만듦', async () => {
  const it = open('물')
  assert.match(await it.refusal({ original: undefined }), /original/)
  await it.save({ original: '', blocks: [{ type: 'title', text: '다른 글' }] })
  const plain = open('물', { said: '새 안내문을 써 줘' })
  await plain.save({ original: undefined, blocks: [{ type: 'title', text: '다른 글' }] })
})
await check('한 번 다듬은 글은 이어 고칠 때도 같은 원문과 견줌', async () => {
  const it = open('물')
  await it.save()
  const blocks = change(drafts.물.polished, isTable('학생 수'))
  assert.match(
    await it.refusal({ original: undefined, name: '두 쪽.hwpx', blocks }),
    /\[표\] ‘살펴본/
  )
})
await check('다듬은 문서를 다시 다듬어도 숫자 칸 때문에 막히지 않음', async () => {
  const it = open('물')
  await it.save()
  await it.save({ original: '다듬은 글.hwpx', name: '셋째.hwpx' })
})

// 눈으로 가려볼 수 있게 네 색으로 나눈 작은 PNG
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const rows = Array.from({ length: height }, (_, y) => {
    const row = Buffer.alloc(1 + width * 3)
    for (let x = 0; x < width; x++) {
      row.set(
        y < height / 6 ? [31, 78, 158] : x < width / 2 ? [214, 222, 234] : [240, 241, 243],
        1 + x * 3
      )
    }
    return row
  })
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ])
}
await check('화면 사진이 있으면 넣게 하고, 넣으면 사진을 묻지 않음', async () => {
  const it = open('물')
  writeFileSync(join(it.root, '프로그램 화면.png'), png(960, 540))
  assert.match(await it.refusal(), /\[사진\] ‘프로그램 화면\.png’/)
  const photo = { type: 'photo', name: '프로그램 화면.png', text: '온도를 고르는 화면' }
  const at = drafts.물.polished.findIndex(says('무엇을 할 수 있나'))
  const { tell } = await it.save({ blocks: drafts.물.polished.toSpliced(at + 1, 0, photo) })
  assert.doesNotMatch(tell, /사진/)
  const doc = new Reader(it.bytes())
  assert.equal(JSON.parse(doc.getControlCodes('["그림"]')).length, 1)
  doc.free()
  assert.match(it.text(), /온도를 고르는 화면/)
  // 제목, 사진, 설명 줄이 이 순서로 한 쪽에 있고 사진은 가운데에 놓인다.
  const { tables } = pages(it.bytes(), '물 사진')
  assert.ok(tables.every((table) => table.pages.length === 1))
  const saved = new Reader(it.bytes())
  const [{ para }] = JSON.parse(saved.getControlCodes('["그림"]'))
  const line = (p) => saved.getTextRange(0, p, 0, saved.getParagraphLength(0, p))
  assert.deepEqual([line(para - 1), line(para + 1)], ['무엇을 할 수 있나', photo.text])
  const place = (p) => JSON.parse(saved.getPageOfPosition(0, p)).page
  assert.deepEqual([place(para - 1), place(para)], [place(para + 1), place(para + 1)])
  assert.equal(JSON.parse(saved.getParaPropertiesAt(0, para)).alignment, 'center')
  saved.free()
})
await check('없는 사진과 빈 사진 자리는 저장하지 않음', async () => {
  const photo = { type: 'photo', name: '없는 화면.png', text: '화면' }
  const holder = { type: 'paragraph', text: '[프로그램 화면 사진을 넣을 자리]' }
  assert.match(
    await open('물').refusal({ blocks: [...drafts.물.polished, photo] }),
    /폴더에 없습니다/
  )
  assert.match(await open('물').refusal({ blocks: [...drafts.물.polished, holder] }), /안내 글은/)
})
for (const font of documentFonts) {
  await check(`${font}: 문서 전체가 그 글꼴이고 표 끝과 쪽 나눔이 맞음`, async () => {
    const it = open('물')
    const { result } = await it.save({ font })
    assert.match(result, /좌우 끝 맞음/)
    assert.equal(result.includes('글꼴은'), font !== '맑은 고딕')
    const { tables } = pages(it.bytes(), font === '바탕체' ? '물 바탕체' : '')
    assert.ok(tables.every((table) => table.pages.length === 1 && table.heading === table.pages[0]))
    const doc = new Reader(it.bytes())
    for (let p = 0; p < doc.getParagraphCount(0); p++) {
      if (doc.getParagraphLength(0, p)) {
        assert.equal(JSON.parse(doc.getCharPropertiesAt(0, p, 0)).fontFamily, font)
      }
    }
    for (const { args, cells } of tables) {
      for (const cell of cells) {
        if (doc.getCellParagraphLength(...args, cell.cellIdx, 0)) {
          const { fontFamily } = JSON.parse(
            doc.getCellCharPropertiesAt(...args, cell.cellIdx, 0, 0)
          )
          assert.equal(fontFamily, font)
        }
      }
    }
    doc.free()
  })
}
await check('글꼴을 말하지 않으면 원문의 글꼴, 새 글이면 맑은 고딕', async () => {
  const family = (it) => {
    const doc = new Reader(it.bytes())
    const { fontFamily } = JSON.parse(doc.getCharPropertiesAt(0, 0, 0))
    doc.free()
    return fontFamily
  }
  const old = open('책', { font: '바탕' })
  await old.save()
  assert.equal(family(old), '바탕')
  const fresh = open('책', { said: '새 글을 써 줘' })
  await fresh.save({ original: undefined, blocks: [{ type: 'title', text: '새 글' }] })
  assert.equal(family(fresh), '맑은 고딕')
  assert.match(await fresh.refusal({ font: '궁금체' }), /font는/)
})
await check('앞에서 보던 문서의 모양은 그대로임', async () => {
  const doc = new Reader(makeHwpx([{ type: 'title', text: '통신문' }]))
  const { textColor, fontSize } = JSON.parse(doc.getCharPropertiesAt(0, 0, 0))
  doc.free()
  assert.deepEqual([textColor, fontSize], ['#000000', 1800])
  assert.equal(tableReport(makeHwpx([{ type: 'title', text: '통신문' }])), '')
})
await checkRewrites({ check, open, pages, images, base, change, says })
await checkFollowUps({ base, service, check, original: request.original })
service.close?.()
console.log(`${count - failures.length}/${count} 통과. 쪽 그림 ${images}`)
process.exit(failures.length ? 1 : 0)
