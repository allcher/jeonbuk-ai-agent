import { numberTexts } from './hwpx-cards.mjs'
import { barTable, requestedLines, singleMentions } from './hwpx-polish.mjs'

// Only an explicit scope in the teacher's request overrides the tool argument.
export function requestedScope(request) {
  const all = /전체|전반(?!부)|통째로|처음부터\s*끝까지|(?:^|\s)(?:전부|싹(?=\s|$))/u
  const only =
    /(?:쪽|페이지|문단|문장|단락|부분|제목|항목|표|절|장|줄|칸|곳|군데|[’”"'])\s*만(?!큼)/u
  const negative = /지[는도]?\s*(?:마|말|않)|\s안\s|말고|아니|아닌|대신|빼고|제외|그대로|유지/u
  const clauses = request
    .replace(/[^\s"'‘’“”]+\.hwpx?/giu, '')
    .split(/[.!?,\n]|(?<=고|되|면서|아니라|아닌|대신)\s+/u)
  let scope
  for (const clause of clauses) {
    const excluded = negative.test(clause)
    if (!excluded && only.test(clause)) {
      return 'partial'
    }
    if (all.test(clause)) {
      scope = excluded ? 'partial' : 'full'
    }
  }
  return scope
}

export const polishing = (request, scope) => (requestedScope(request) ?? scope) === 'full'

// The file reader sees generated list markers, leads and bar charts as text and tables.
const plain = (line) =>
  line
    .replace(/^(?:[•□]\s*|\d{1,3}[.)]\s+)/u, '')
    .replace(/\s+/gu, ' ')
    .trim()
const rowText = (row) => row.filter(Boolean).join(' ')
const part = (kind, lines) => ({ kind, lines, key: JSON.stringify([kind, ...lines]) })

function originalPart({ line, rows }) {
  if (line) {
    return part('글', [plain(line)])
  }
  if (rows.length === 1 && rows[0].length === 2 && !rows[0][0]) {
    return part('한 줄 소개', [rows[0][1]])
  }
  if (barTable(rows)) {
    return part('큰 숫자', rows.map(rowText).filter(Boolean))
  }
  return part('표', rows.map(rowText))
}

function writtenPart(block) {
  if (block.type === 'table') {
    return part('표', [block.headers, ...block.rows].map(rowText))
  }
  if (block.type === 'numbers') {
    const { label, big, under, bars } = numberTexts(block)
    const summary = [big.map((pair) => pair.join('')).join(' → '), under].filter(Boolean).join(' ')
    return part(
      '큰 숫자',
      [label, summary, ...bars.map((bar) => `${bar.name} ${bar.amount.join('')}`)].filter(Boolean)
    )
  }
  if (block.type === 'lead') {
    return part('한 줄 소개', [block.text])
  }
  if (block.type === 'signature') {
    return part('글', [`${plain(block.text)} __________________ (서명)`])
  }
  return block.text ? part('글', [plain(block.text)]) : undefined
}

// Only reorder unambiguous, unchanged blocks. Leave the named move and new lines in their slots.
function sameOrder(blocks, before, after, request) {
  const moving = /옮[겨기]|이동|순서|차례|위치|자리|맨\s*앞|맨\s*뒤|위로|아래로/u.test(request)
  const named = [
    ...request.matchAll(
      /[‘“"']([^’”"'\n]+)[’”"']|([가-힣A-Za-z0-9]{2,})\s*(?:줄|문장|문단|항목|부분|설명)/gu
    )
  ].map((m) => m[1] ?? m[2])
  const ranks = new Map()
  for (const [i, item] of before.entries()) {
    ranks.set(item.key, ranks.has(item.key) ? undefined : i)
  }
  const fixed = []
  let identified = false
  for (const [i, item] of after.entries()) {
    const rank = ranks.get(item?.key)
    if (rank === undefined) {
      continue
    }
    if (
      moving &&
      (request.includes(item.lines[0].replace(/[.]$/u, '')) ||
        named.some((word) => item.lines[0].includes(word)) ||
        (item.kind === '큰 숫자' &&
          /(?:큰\s*수|숫자|막대|그래프)(?:\s*칸)?[을를은는]/u.test(request)))
    ) {
      identified = true
      continue
    }
    fixed.push({ i, rank })
  }
  if (moving && !identified) {
    return blocks
  }
  const sorted = fixed.toSorted((a, b) => a.rank - b.rank)
  const result = blocks.slice()
  for (const [index, { i }] of fixed.entries()) {
    result[i] = blocks[sorted[index].i]
  }
  return result
}

const sentences = (items) =>
  items.flatMap(({ kind, lines }) =>
    lines.flatMap((line) =>
      (kind === '글' ? line.split(/(?<=[.?!])\s+/u) : [line]).map((text) => ({ kind, text }))
    )
  )

// Match each occurrence once. A moved sentence is neither an addition nor a deletion.
export function partialChanges(original, blocks, request) {
  const before = original.order.map(originalPart)
  const after = blocks.map(writtenPart)
  const ordered = sameOrder(blocks, before, after, request)
  const prior = sentences(before)
  const written = sentences(after.filter(Boolean))
  const corrected = requestedLines(
    prior.map((item) => item.text),
    request,
    blocks
  )
  const once = singleMentions(
    request,
    { lines: before.flatMap((item) => item.lines), tables: [] },
    blocks
  )
  const key = (kind, text) => {
    const value = once.size
      ? text
          .split(/\s+/u)
          .filter((word) => !once.has(word.replace(/\(예시\)$/u, '')))
          .join(' ')
      : text
    return `${kind}\n${value}`
  }
  const matches = new Map()
  for (const item of written) {
    const id = key(item.kind, item.text)
    if (!matches.has(id)) {
      matches.set(id, [])
    }
    matches.get(id).push(item)
  }
  const added = new Set(written)
  const removed = []
  for (const [i, item] of prior.entries()) {
    const match = matches.get(key(item.kind, corrected[i]))?.pop()
    if (match) {
      added.delete(match)
    } else if (![...once].some((value) => item.text.includes(value))) {
      removed.push(item)
    }
  }
  const changes = []
  for (const [action, items] of [
    ['추가', added],
    ['삭제', removed]
  ]) {
    for (const { kind, text } of items) {
      if (text && !(kind === '글' && request.includes(text))) {
        changes.push(`함께 저장한 변경 · ${kind} ${action} — ‘${text}’`)
      }
    }
  }
  return { blocks: ordered, changes }
}
