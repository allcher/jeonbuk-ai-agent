import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { originalParagraphs } from './verify.mjs'

const sha = (data) => createHash('sha256').update(data).digest('hex')

function verify(table, folder) {
  const { source, subject, areas, grades } = table
  const base = subject === '수학' ? folder : join(folder, '교과별')
  const bytes = readFileSync(join(base, source.file))
  assert.equal(sha(bytes), source.sha256)
  assert.equal(
    sha(readFileSync(join(base, source.file.replace(/\.hwp$/, '.pdf')))),
    source.pdfSha256
  )
  const lines = originalParagraphs(bytes)
  const prefix = `[${grades[1]}${subject[0]}`
  const raw = lines.filter((p) => p.inTable && p.text.startsWith(prefix))
  const items = areas.flatMap((area) => area.standards)
  assert.ok(raw.length > 0)
  assert.equal(items.length, raw.length, subject)
  const codes = raw.map(({ text }) => text.slice(0, text.indexOf(']') + 1))
  assert.equal(new Set(codes).size, codes.length)
  assert.deepEqual(
    items.map((s) => s.code),
    codes
  )
  for (const [i, line] of raw.entries()) {
    assert.equal(`${items[i].code} ${items[i].text}`, line.text)
  }
  const first = lines.indexOf(raw[0])
  const begin = lines.slice(0, first).findLastIndex((p) => p.text.startsWith('[초등학교'))
  const end = lines.findIndex(
    (p, i) => i > first && /^(?:\[초등학교|\[중학교|<표 |3\. 교수)/u.test(p.text)
  )
  assert.ok(begin !== -1 && end > first)
  const scope = lines
    .slice(begin + 1, end)
    .map(({ text }) => text.replace(/^\p{Co}\s*/u, ''))
    .filter((s) => !(subject === '도덕' && /^\[[46]도/u.test(s) && !s.startsWith(prefix)))
  const check = []
  let inspected = 0
  for (const [i, area] of areas.entries()) {
    check.push(`(${i + 1}) ${area.area}`)
    let topic = area.area
    for (const s of area.standards) {
      if (topic !== s.topic) {
        topic = s.topic
        check.push(topic)
      }
      check.push(`${s.code} ${s.text}`)
    }
    if (area.activities) {
      check.push('<탐구 활동>', ...area.activities.map((s) => s.text))
    }
    check.push('(가) 성취기준 해설', ...area.explanations.map((s) => s.text))
    check.push(
      subject === '영어' ? '(나) 성취기준 적용 시 고려사항' : '(나) 성취기준 적용 시 고려 사항',
      ...area.considerations.map((s) => s.text)
    )
    for (const s of [
      ...area.standards,
      ...area.explanations,
      ...area.considerations,
      ...(area.activities ?? [])
    ]) {
      assert.ok(
        Number.isInteger(s.page) &&
          s.page >= source.pages[0] &&
          (s.endPage ?? s.page) <= source.pages[1]
      )
      inspected++
    }
  }
  assert.equal(check.length, scope.length, subject)
  for (const [i, line] of scope.entries()) {
    assert.equal(check[i], line)
  }
  return {
    subject,
    grades,
    original: raw.length,
    rows: items.length,
    paragraphs: scope.length,
    explanations: areas.flatMap((a) => a.explanations).length,
    considerations: areas.flatMap((a) => a.considerations).length,
    pages: source.pages,
    pagesAssigned: inspected,
    sha256: source.sha256,
    differences: { count: 0, code: 0, text: 0, allParagraphs: 0 }
  }
}

const band = process.argv[3]
assert.ok(['56', '34', '12'].includes(band))
const tables = JSON.parse(readFileSync(new URL(`./books-${band}.json`, import.meta.url), 'utf8'))
const reports = tables.map((book) => verify(book, process.argv[2]))
console.log(JSON.stringify(reports, null, 2))
