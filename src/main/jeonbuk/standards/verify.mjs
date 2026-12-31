import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import sax from 'sax'
import { loadReader } from '../documents.mjs'

// 일반 텍스트 읽기는 표 속 수식을 건너뛰므로 기존 한글 읽기 도구가 만든 문단과 수식을 함께 읽는다.
export function originalParagraphs(bytes) {
  const Reader = loadReader()
  const doc = new Reader(bytes)
  let sections
  try {
    sections = unzipSync(doc.exportHwpx(), {
      filter: (file) => /^Contents\/section\d+\.xml$/.test(file.name)
    })
  } finally {
    doc.free()
  }
  const paragraphs = []
  const parents = []
  let text = ''
  let field
  let inTable = 0
  for (const path of Object.keys(sections).sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true })
  )) {
    const xml = sax.parser(true)
    xml.onopentag = ({ name }) => {
      if (name === 'hp:tbl') {
        inTable++
      }
      if (name === 'hp:p') {
        parents.push(paragraphs.length)
        paragraphs.push({ text: '', inTable: inTable > 0 })
      }
      if (name === 'hp:t' || name === 'hp:script') {
        field = name
        text = ''
      }
    }
    xml.ontext = (value) => {
      if (field) {
        text += value
      }
    }
    xml.onclosetag = (name) => {
      if (name === field) {
        if (field === 'hp:script') {
          text =
            { div: '÷', times: '×', '-': '−' }[text] ??
            text.replace(/^\{(\d+)\} over \{(\d+)\}$/, '$1/$2')
        }
        paragraphs[parents.at(-1)].text += text
        field = undefined
      }
      if (name === 'hp:p') {
        parents.pop()
      }
      if (name === 'hp:tbl') {
        inTable--
      }
    }
    xml.write(strFromU8(sections[path])).close()
  }
  return paragraphs.map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text)
}

function verifyMath(folder, table) {
  const bytes = readFileSync(join(folder, table.source.file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), table.source.sha256)
  const original = originalParagraphs(bytes)
  const start = original.findIndex((p) => p.text === '[초등학교 5∼6학년]')
  const end = original.findIndex((p, i) => i > start && p.text.includes('[중학교 1∼3학년]'))
  assert.ok(start !== -1 && end > start)
  const scope = original.slice(start + 1, end)
  const standards = scope.filter((p) => p.inTable && p.text.startsWith('['))
  const actual = table.areas.flatMap((area) => area.standards)
  const codes = standards.map((p) => p.text.slice(0, p.text.indexOf(']') + 1))
  assert.equal(new Set(codes).size, standards.length)
  assert.equal(standards.length, actual.length)
  assert.deepEqual(
    actual.map((s) => s.code),
    codes
  )
  for (const [i, item] of actual.entries()) {
    assert.equal(`${item.code} ${item.text}`, standards[i].text)
  }
  const reconstructed = []
  for (const [i, area] of table.areas.entries()) {
    reconstructed.push(`(${i + 1}) ${area.area}`)
    let topic
    for (const item of area.standards) {
      if (topic !== item.topic) {
        topic = item.topic
        reconstructed.push(topic)
      }
      reconstructed.push(`${item.code} ${item.text}`)
    }
    reconstructed.push('(가) 성취기준 해설', ...area.explanations.map((p) => p.text))
    reconstructed.push('(나) 성취기준 적용 시 고려 사항', ...area.considerations.map((p) => p.text))
  }
  const paragraphs = scope.map((p) => p.text.replace(/^\p{Co}\s*/u, ''))
  assert.equal(reconstructed.length, paragraphs.length)
  for (const [i, line] of paragraphs.entries()) {
    assert.equal(reconstructed[i], line)
  }
  console.log(
    JSON.stringify(
      {
        subject: table.subject,
        grades: table.grades,
        sha256: table.source.sha256,
        areas: table.areas.map((a) => [a.area, a.standards.length]),
        original: standards.length,
        table: actual.length,
        paragraphs: paragraphs.length,
        explanations: table.areas.flatMap((a) => a.explanations).length,
        considerations: table.areas.flatMap((a) => a.considerations).length,
        differences: { count: 0, code: 0, text: 0, allParagraphs: 0 }
      },
      null,
      2
    )
  )
}

if (import.meta.filename === process.argv[1]) {
  verifyMath(
    process.argv[2],
    JSON.parse(readFileSync(new URL('./math-56.json', import.meta.url), 'utf8'))
  )
}
