// Compares the page numbers in a bot's answer with the documents and with what the tool returned.
// node citation-audit.mjs <answer.md> <folder with the documents> [opencode.db]
import { strict as assert } from 'node:assert'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { auditCitations } from '../../../src/main/jeonbuk/citations.mjs'
import { isPaged, readPages } from '../../../src/main/jeonbuk/page-reader.mjs'

const [answerFile, folder, database] = process.argv.slice(2)
assert.ok(answerFile && folder, '답 파일과 문서 폴더를 지정해 주세요. 도구 기록은 세 번째입니다.')
const plain = (text) =>
  text
    .normalize('NFKC')
    .replace(/[^가-힣a-z\d]/gi, '')
    .toLowerCase()

const documents = []
for (const name of readdirSync(folder).filter(isPaged)) {
  documents.push({ name, pages: await readPages(name, readFileSync(join(folder, name))) })
}

// Only a copy is opened, so a running engine is never touched.
function toolRecords(path) {
  const dir = mkdtempSync(join(tmpdir(), 'citation-audit-'))
  try {
    for (const tail of ['', '-wal']) {
      if (existsSync(path + tail)) {
        copyFileSync(path + tail, join(dir, `copy.db${tail}`))
      }
    }
    const db = new DatabaseSync(join(dir, 'copy.db'))
    const rows = db.prepare('select data from part order by time_created, id').all()
    db.close()
    return rows
      .map((row) => JSON.parse(row.data))
      .filter((x) => x.type === 'tool' && x.tool === 'school_read' && x.state?.input?.page)
      .flatMap(({ state }) => {
        try {
          return [
            { name: state.input.name, page: state.input.page, reply: JSON.parse(state.output) }
          ]
        } catch {
          return []
        }
      })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const records = database ? toolRecords(database) : undefined
const read = new Set(records?.map((x) => `${x.name}\n${x.page}`))
const toolErrors = (records ?? []).filter(({ name, page, reply }) => {
  const original = documents.find((doc) => doc.name === name)?.pages[page - 1]
  const text = (reply.text ?? '').replace(
    /^\[\d+쪽 시작\]\n|\n\[\d+쪽 (?:끝|다음에 이어짐)\]$/g,
    ''
  )
  const said = reply.cite ?? reply.source ?? ''
  return (
    original &&
    (!plain(original.text).includes(plain(text)) || !new RegExp(`(?<!\\d)${page}쪽`).test(said))
  )
})

// Words the cited pages lack but a few other pages have. A person decides; these are only hints.
function hints({ claim, source, cites }) {
  const body = plain(source)
  const found = []
  for (const word of new Set(claim.match(/[가-힣]{2,}|[a-z][a-z\d]+/gi))) {
    const stem = word.replace(
      /(?:에서|에게|으로|까지|부터|이나|이며|은|는|이|가|을|를|의|에|로|와|과|도|만)$/,
      ''
    )
    const key = plain(stem.length > 1 ? stem : word)
    if (body.includes(key)) {
      continue
    }
    const files = new Set(cites.map((x) => x.file))
    const pages = [...files].flatMap((f) =>
      f.pages.filter((p) => plain(p.text).includes(key)).map((p) => p.page)
    )
    if (pages.length && pages.length <= 8) {
      found.push(`${word}→${pages.join(',')}쪽`)
    }
  }
  return found
}

const answer = readFileSync(answerFile, 'utf8')
const { cited, problems } = auditCitations(answer, documents)
const pageCount = cited.reduce((n, x) => n + x.cites.reduce((m, y) => m + y.pages.length, 0), 0)
const unread = []
for (const item of cited) {
  const where = item.cites.map((x) => `${x.file.name} ${x.pages.join(', ')}쪽`).join(' / ')
  if (records) {
    for (const { file, pages } of item.cites) {
      for (const page of pages) {
        if (!read.has(`${file.name}\n${page}`)) {
          unread.push({ line: item.line, why: `${page}쪽은 도구로 읽은 기록이 없습니다` })
        }
      }
    }
  }
  const wrong = [...problems, ...unread].filter((x) => x.line === item.line)
  console.log(`${wrong.length ? '틀림' : '통과'} | ${item.line}줄 | ${where}`)
  wrong.forEach((x) => console.log(`   까닭: ${x.why}`))
  const words = hints(item)
  if (words.length) {
    console.log(`   사람이 볼 낱말: ${words.join(' · ')}`)
  }
}
const lines = new Set(cited.map((x) => x.line))
const other = problems.filter((x) => !lines.has(x.line))
other.forEach((x) => console.log(`틀림 | ${x.line || '-'}줄 | ${x.why}`))
toolErrors.forEach((x) =>
  console.log(`도구가 틀림 | ${x.name} ${x.page}쪽의 글이나 번호가 원본과 다름`)
)
const wrongLines = new Set([...problems, ...unread].map((x) => x.line)).size
console.log(
  `쪽을 적은 줄 ${cited.length}개, 쪽 번호 ${pageCount}개, 틀린 줄 ${wrongLines}개, 도구 기록 ${records ? `${records.length}개 가운데 틀린 것 ${toolErrors.length}개` : '보지 않음'}`
)
process.exitCode = !cited.length || wrongLines || toolErrors.length ? 1 : 0
