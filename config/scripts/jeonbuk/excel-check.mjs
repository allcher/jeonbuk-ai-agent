import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, statSync, utimesSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { FolderFiles, excerpt } from '../../../src/main/jeonbuk/folder.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { createDocumentTools } from '../../../src/main/jeonbuk/workspace-documents.mjs'
import { scanFiles } from '../../../src/main/jeonbuk/arrange.mjs'
import { sortingDetails } from '../../../src/main/jeonbuk/intake.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), '엑셀 읽기 '))
const profile = join(base, '가상 사용자')
const root = join(base, '수업 자료')
mkdirSync(profile)
mkdirSync(root)
const places = { known: [], homes: [], reserved: [] }
const files = new FolderFiles(profile, root, places)
const name = '낱말 표.xlsx'
const file = join(root, name)
const put = (data) => writeFileSync(file, data)
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const firstSheet = '<sheet name="수업 &amp; 활동" sheetId="17" r:id="rId9"/>'

function book(rows, options = {}) {
  const { second, epoch = false, tail = '', strings = '', styles = '', level = 6 } = options
  const data = {
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet xmlns="${main}"><sheetData>${second || ''}</sheetData></worksheet>`
    ),
    'xl/worksheets/sheet7.xml': strToU8(
      `<worksheet xmlns="${main}"><dimension ref="A1:XFD1048576"/><sheetData>${rows}</sheetData>${tail}</worksheet>`
    ),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}">
      <workbookPr date1904="${epoch ? 'true' : '0'}"/><sheets>${firstSheet}
      ${second ? '<sheet name="참고" sheetId="2" state="veryHidden" r:id="rId2"/>' : ''}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels':
      strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId2" Type="${rel}/worksheet" Target="/xl/worksheets/sheet1.xml"/>
      <Relationship Id="rId9" Type="${rel}/worksheet" Target="worksheets/sheet7.xml"/>
      <Relationship Id="rId3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/>
      <Relationship Id="rId4" Type="${rel}/styles" Target="styles.xml"/>
      </Relationships>`),
    'xl/sharedStrings.xml': strToU8(`<sst xmlns="${main}">${strings}</sst>`),
    'xl/styles.xml': strToU8(`<styleSheet xmlns="${main}">${styles}</styleSheet>`)
  }
  return zipSync(data, { level })
}

const inline = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
const first = book(
  `
  <row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c>${inline('C1', '보기')}${inline('D1', '정답')}</row>
  <row r="3" hidden="1"><c r="A3"><v>4</v></c><c r="B3" t="s"><v>2</v></c><c r="D3"><v>12</v></c></row>
  <row r="4"><c r="A4" t="inlineStr"><is><r><t>한</t></r><rPh sb="0" eb="1"><t>발음</t></rPh><r><t>글</t></r></is></c>
    ${inline('B4', '사라질 값')}${inline('D4', '&lt;나&gt;&#10;둘&#9;셋 &amp;lt;')}</row>
  <row r="5">${inline('C5', '앞_x000D_뒤')}</row>`,
  {
    strings:
      '<si><t>문제</t></si><si><t>번호</t></si><si><r><t xml:space="preserve">세 </t></r><rPh sb="0" eb="1"><t>발음</t></rPh><r><t>묶음</t></r></si><si><t>안 쓴 글</t></si>',
    tail: '<mergeCells count="1"><mergeCell ref="A4:B4"/></mergeCells>',
    second:
      '<row r="8"><c t="b"><v>1</v></c><c t="b"><v>0</v></c><c t="e"><v>#DIV/0!</v></c><c><v>-3.75</v></c></row>'
  }
)
put(first)
const expected = [
  '시트 "수업 & 활동" · 1행\t번호\t문제\t보기\t정답',
  '시트 "수업 & 활동" · 3행 (숨김)\t4\t세 묶음\t\t12',
  '시트 "수업 & 활동" · 4행\t한글\t\t\t<나>\\n둘\\t셋 &lt;',
  '시트 "수업 & 활동" · 5행\t\t\t앞\\n뒤\t',
  '시트 "참고" (숨김) · 8행\tTRUE\tFALSE\t#DIV/0!\t-3.75'
].join('\n')
assert.equal(files.read([], name), expected)
assert.equal(excerpt(file, true), expected)
assert.equal(files.inspect()[0].text, expected)
assert.equal(scanFiles(files).files[0].text, expected)
assert.deepEqual(readFileSync(file), Buffer.from(first))
console.log('표시 순서, 숨긴 시트와 행, 문자열과 글 조각, 빈 칸과 병합, 특수 글자와 자료형 통과')

async function held(share, work) {
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; $f=[IO.File]::Open($env:BOOK,'Open','Read',$env:SHARE); [Console]::WriteLine('ready'); [Console]::ReadLine(); $f.Dispose()"
    ],
    { env: { ...process.env, BOOK: file, SHARE: share }, windowsHide: true, timeout: 30000 }
  )
  const exit = once(child, 'exit')
  try {
    const [ready] = await Promise.race([once(child.stdout, 'data'), exit])
    assert.equal(String(ready).trim(), 'ready')
    await work()
  } finally {
    child.stdin.end('\n')
    await exit
  }
}
if (process.platform === 'win32') {
  await held('ReadWrite', () => assert.equal(files.read([], name), expected))
  await held('None', () => {
    assert.throws(() => files.read([], name), /엑셀.*닫고.*권한/)
    assert.match(scanFiles(files).files[0].reason, /엑셀.*닫고.*권한/)
  })
  assert.deepEqual(readFileSync(file), Buffer.from(first))
  console.log('공유 읽기와 잠금 안내, 원본 보존 통과')
}

const styles = `<numFmts count="2">
 <numFmt numFmtId="164" formatCode='yyyy"년" m"월" d"일" hh:mm'/>
 <numFmt numFmtId="165" formatCode='0.00"days"'/>
 </numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>
 <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="20"/>
 <xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="46"/></cellXfs>`
put(
  book(
    `<row r="1"><c s="1"><v>1</v></c><c s="1"><v>60</v></c><c s="1"><v>61</v></c>
 <c s="2"><v>0.375</v></c><c s="3"><f>TODAY()</f><v>45292.5</v></c>
 <c s="4"><v>3.5</v></c><c s="5"><v>1.5</v></c></row>
 <row r="2"><c><f>1+2</f><v>3</v></c><c><f>SUM(B5:B9)</f><v/></c>
 <c t="str"><f>TEXT(1,"0")</f><v>01</v></c><c t="e"><f>1/0</f><v>#DIV/0!</v></c>
 <c t="d"><v>2026-03-04T12:00:00</v></c></row>`,
    { styles }
  )
)
assert.equal(
  files.read([], name),
  '시트 "수업 & 활동" · 1행\t1900-01-01\t1900-02-29\t1900-03-01\t09:00:00\t2024-01-01 12:00:00\t3.5\t36:00:00\n' +
    '시트 "수업 & 활동" · 2행\t3\t[수식 =SUM(B5:B9) · 저장된 값 없음]\t01\t#DIV/0!\t2026-03-04 12:00:00\t\t'
)
put(book('<row><c s="1"><v>0</v></c><c s="3"><v>1.75</v></c></row>', { styles, epoch: true }))
assert.equal(files.read([], name), '시트 "수업 & 활동" · 1행\t1904-01-01\t1904-01-02 18:00:00')
console.log('저장된 셈값과 값 없는 수식, 날짜·시각·경과 시간, 1900과 1904 달력 통과')

put(
  book(
    `<row><c><v>0.40999999999999998</v></c><c t="n"><v>-3.7000000000000002</v></c>
      <c><f>20/3</f><v>6.6666666666666661</v></c><c><v>0</v></c>
      <c><v>9876543210123456789</v></c><c><v>7E-4</v></c><c><v>4.7999999999999998E-3</v></c>
      <c t="str"><f>TEXT(A1,"0.00")</f><v>00.41</v></c>
      ${inline('I1', '0.40999999999999998')}<c t="s"><v>0</v></c></row>`,
    { strings: '<si><t>00012345678901234567</t></si>' }
  )
)
assert.equal(
  files.read([], name),
  '시트 "수업 & 활동" · 1행\t0.41\t-3.7\t6.66666666666667\t0\t9876543210123456789\t7E-4\t0.0048\t00.41\t0.40999999999999998\t00012345678901234567'
)
console.log('소수와 계산 결과의 유효 숫자 15자리, 음수, 큰 정수, 지수, 숫자로 보이는 글 보존 통과')

const blankRows = Array.from(
  { length: 30000 },
  (_, i) => `<row r="${i + 1}" s="1"><c r="XFD${i + 1}" s="2"/></row>`
).join('')
put(book(`${blankRows}<row r="30001">${inline('C30001', '마지막')}</row>`))
assert.equal(files.read([], name), '시트 "수업 & 활동" · 30001행\t\t\t마지막')
put(book(`<row r="2">${inline('A2', '첫 칸')}${inline('XFD2', '먼 칸')}</row>`))
assert.equal(files.read([], name), '시트 "수업 & 활동" · 2행\tA=첫 칸\tXFD=먼 칸')
console.log('서식만 있는 3만 행, 큰 사용 범위와 먼 열 통과')

const rows = Array.from(
  { length: 125 },
  (_, i) => `<row r="${i + 1}">${inline(`B${i + 1}`, `연습할 낱말 ${i + 1}`)}</row>`
).join('')
const late = (word) => book(rows, { second: `<row r="11">${inline('A11', word)}</row>`, level: 0 })
const original = late('소나무')
put(original)
const all = excerpt(file)
const service = openWorkspaceService(resolve('.'), profile, places)
const run = (method, ...args) => service.run(root, method, args)
const tools = createDocumentTools({ folders: service }, { teacher: true })
const read = (offset) => tools.read({}, { name, offset }, [], run)
try {
  const shown = await run('inspect', [])
  assert.ok(shown[0].next > 0)
  assert.equal((await read()).text, shown[0].text)
  const scanned = (await run('scan')).files[0]
  assert.equal(scanned.text, shown[0].text)
  assert.equal((await sortingDetails(files, scanned)).text, all)
  let pos = 0,
    combined = ''
  for (;;) {
    const part = await read(pos)
    const chunk = typeof part === 'string' ? part : part.text
    assert.ok(chunk.length > 0 && chunk.length <= 2400)
    assert.match(chunk, /^시트 "[^"]+"( \(숨김\))? · \d+행\t/)
    combined += chunk
    if (!part.next) {
      break
    }
    assert.ok(chunk.endsWith('\n'))
    assert.equal(part.next, combined.length)
    pos = part.next
  }
  assert.equal(combined, all)
  assert.equal(combined.split('\n').length, 126)
  await assert.rejects(read(2), /이어 읽을 위치/)
  assert.equal((await tools.search(run, [], '소나무'))[0].text, '시트 "참고" (숨김) · 11행\t소나무')
  assert.deepEqual(readFileSync(file), Buffer.from(original))
  const prev = statSync(file)
  put(late('느티목'))
  utimesSync(file, prev.atime, prev.mtime)
  assert.equal(statSync(file).size, prev.size)
  assert.deepEqual(await tools.search(run, [], '소나무'), [])
  const fresh = await sortingDetails(files, (await run('scan')).files[0])
  assert.doesNotMatch(fresh.text, /소나무/)
  assert.match(fresh.text, /느티목/)
  assert.match((await tools.search(run, [], '느티목'))[0].text, /느티목/)
  assert.match(await read(pos), /느티목/)
  console.log('미리 보기, 정리, 나눠 읽기와 뒤쪽 시트 찾기, 같은 크기·시각 교체 후 다시 읽기 통과')

  const label = '시트 "수업 & 활동" · 6행 (숨김)'
  const continuation = `${label} (이어짐)\t`
  const opening = `${label}\t\t`
  const beforeEmoji = '숲'.repeat(2399 - opening.length)
  const notes = `${beforeEmoji}🌿${'바람'.repeat(1600)}다음 관찰`
  const after = '시트 "수업 & 활동" · 9행\t뒷내용\t\t\n시트 "참고" (숨김) · 2행\t다른 시트'
  const observation = book(
    `<row r="2">${inline('A2', '앞내용')}</row>
    <row r="6" hidden="1">${inline('B6', notes)}${inline('C6', '확인')}</row>
    <row r="9">${inline('A9', '뒷내용')}</row>`,
    { second: `<row r="2">${inline('A2', '다른 시트')}</row>` }
  )
  put(observation)
  const intro = '시트 "수업 & 활동" · 2행\t앞내용\t\t\n'
  const full = `${intro + opening + notes}\t확인\n${after}`
  const preview = await read()
  assert.equal(preview.text, intro)
  let cursor = preview.next
  let restored = intro
  for (let i = 0; i < 3; i++) {
    const chunk = await read(cursor)
    assert.ok(chunk.next > cursor && chunk.text.length <= 2400)
    assert.ok(chunk.text.isWellFormed())
    assert.ok(chunk.text.startsWith(i === 0 ? opening : continuation))
    const content = i === 0 ? chunk.text : chunk.text.slice(continuation.length)
    restored += content
    assert.equal(chunk.next, restored.length)
    cursor = chunk.next
  }
  assert.equal(await read(cursor), after)
  assert.equal(restored + after, full)
  const entry = (await run('scan')).files[0]
  assert.equal((await sortingDetails(files, entry)).text, full)
  for (const word of ['숲🌿바람', '다음 관찰', '다른 시트']) {
    const [hit] = await tools.search(run, [], word)
    assert.ok(hit.text.includes(word))
    assert.ok(hit.text.length <= 2400)
  }
  assert.deepEqual(readFileSync(file), Buffer.from(observation))

  const joined = '🏃🏽‍♀️'
  const header = '시트 "수업 & 활동" · 1행\t'
  const prefix = '연'.repeat(2398 - header.length)
  put(book(`<row>${inline('A1', `${prefix + joined}끝`)}</row>`))
  const start = await read()
  assert.equal(start.text, header + prefix)
  assert.equal(await read(start.next), `시트 "수업 & 활동" · 1행 (이어짐)\t${joined}끝`)

  const tailHeader = '시트 "수업 & 활동" · 1행 (이어짐)\t'
  const exact = '겨'.repeat(4800 - header.length - tailHeader.length)
  put(book(`<row>${inline('A1', exact)}</row><row>${inline('A2', '다음')}</row>`))
  let joinedRows = ''
  for (let next = 0; ;) {
    const part = await read(next)
    const chunk = part.text ?? part
    joinedRows += chunk.startsWith(tailHeader) ? chunk.slice(tailHeader.length) : chunk
    if (!part.next) {
      break
    }
    assert.equal(part.next, joinedRows.length)
    next = part.next
  }
  assert.equal(joinedRows, `${header}${exact}\n시트 "수업 & 활동" · 2행\t다음`)

  put(book(`<row>${inline('A1', `${'구름'.repeat(12800)}먼 끝`)}</row>`))
  const large = (await run('scan')).files[0]
  const detail = await sortingDetails(files, large)
  assert.ok(detail.partial && !detail.unreadable && detail.text.includes('구름'))
  assert.match((await tools.search(run, [], '먼 끝'))[0].text, /먼 끝/)
  console.log('긴 행과 이모지 이어 읽기, 다음 행과 시트, 쪽 경계와 끝 찾기, 정리와 원본 보존 통과')
} finally {
  await service.close()
}

put(book(' '.repeat(4 * 1024 * 1024)))
assert.throws(() => files.read([], name), /4MB/)
put(Buffer.alloc(4 * 1024 * 1024 + 1))
assert.throws(() => files.read([], name), /4MB/)
assert.equal(scanFiles(files).files[0].nameOnly, true)
put(book('<row><c t="s"><v>2048</v></c></row>'))
assert.throws(() => files.read([], name), /엑셀/)
assert.equal(files.inspect()[0].blocked, true)
put('열리지 않는 문서')
assert.throws(() => files.read([], name), /엑셀/)
writeFileSync(
  join(root, '글.docx'),
  zipSync({
    'word/document.xml': strToU8('<w:document><w:t>연못 &amp; 강</w:t><w:t>관찰</w:t></w:document>')
  })
)
assert.equal(files.read([], '글.docx'), '연못 & 강 관찰')
console.log('압축 전후 한도, 잘못된 문자열 번호, 손상 문서 안내 통과')
