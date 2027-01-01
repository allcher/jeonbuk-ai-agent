import { isBeforeAfter, numberTexts } from './hwpx-cards.mjs'
import { lostFacts } from './hwpx-facts.mjs'
import { misplacedPointers, pointerProblem } from './hwpx-flow.mjs'
import { leadProblem } from './hwpx-lead.mjs'
import { rewrites } from './hwpx-rewrite.mjs'

/** Compares a polished document with the one it came from, so facts cannot quietly go missing. */
const units =
  '학년도|차시|학년|학급|교시|시간|가지|모둠|문항|문제|학기|명|개|번|회|반|점|권|쪽|분|초|시|일|월|년|주|%|℃|도|cm|mm|km|kg|mL|m|g|L|원|건|팀|곳|차|위|배|세|살|대|장|호'
const amounts = new RegExp(`(?<![\\d.,])(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${units})?`, 'gu')
const mark = /^\s*[（(]\s*(예시|가상|추정|잠정|모의|예정)\s*[)）]/u
const listNumber = /^\s*(?:\d{1,3}[.)](?!\d)|[①-⑳])\s*/u

function amountsIn(text) {
  const line = text.replace(listNumber, (found) => ' '.repeat(found.length))
  return [...line.matchAll(amounts)].map((found) => ({
    key: found[1].replaceAll(',', '') + (found[2] ?? ''),
    text: found[0].trim(),
    end: found.index + found[0].trimEnd().length
  }))
}
const amountKeys = (text) => new Set(amountsIn(text).map((item) => item.key))

const squeeze = (text) => text.replace(/[^\p{L}\p{N}%℃]/gu, '')
function pairsOf(text) {
  const pairs = new Set()
  for (const word of text.match(/[\p{L}\p{N}%℃]+/gu) ?? []) {
    for (let i = 0; i < Math.max(1, word.length - 1); i++) {
      pairs.add(word.slice(i, i + 2))
    }
  }
  return pairs
}
function covered(text, within) {
  const pairs = pairsOf(text)
  const found = [...pairs].filter((pair) => within.has(pair)).length
  return pairs.size ? found / pairs.size : 1
}
const short = (text) => (text.length > 60 ? `${text.slice(0, 60)}…` : text)

/** Splits the text our reader gives back into its lines and its tables. */
export function readOriginal(text) {
  const lines = []
  const tables = []
  const order = []
  let rows
  for (const line of text.split(/\r?\n/)) {
    if (/^\| .* \|$/.test(line)) {
      if (!rows) {
        rows = []
        tables.push(rows)
        order.push({ rows })
      }
      rows.push(
        line
          .slice(2, -2)
          .split(' | ')
          .map((cell) => cell.trim())
      )
      continue
    }
    rows = undefined
    if (line.trim()) {
      lines.push(line.trim())
      order.push({ line: line.trim() })
    }
  }
  const lead = order[1]?.rows
  const polished = lead?.length === 1 && lead[0].length === 2 && !lead[0][0] && !!lead[0][1]
  return { lines, tables, order, polished }
}

// drawNumbers writes one or two merged heading rows, then a blank spacer before each bar.
export function barTable(rows) {
  const width = rows[0].length
  const head = rows.length % 2 ? 1 : 2
  return (
    width >= 3 &&
    rows.length >= 3 &&
    rows.every((row, i) => {
      if (row.length !== width || row.slice(1, -1).some(Boolean)) {
        return false
      }
      if (i < head) {
        return row[0] && !row.at(-1)
      }
      return (i - head) % 2 ? row[0] && /^\d/u.test(row.at(-1)) : !row[0] && !row.at(-1)
    })
  )
}

function blockTable(block) {
  if (block.type === 'table') {
    return [block.headers, ...block.rows]
  }
  const { label, big, under, bars } = numberTexts(block)
  return [
    [label],
    [big.flat().join(' '), under],
    ...bars.map((bar) => [label, bar.name, bar.amount.join('')])
  ]
}

const isNumbers = (block) => block.type === 'numbers' && Array.isArray(block.bars)

function wordsOf(blocks) {
  return blocks.flatMap((block) => {
    if (block.type === 'table' || isNumbers(block)) {
      return blockTable(block).map((row) => row.join(' '))
    }
    return typeof block.text === 'string' ? [block.text] : []
  })
}

/**
 * How much of a cell another cell of its own size still says, from 0 to 1. A summary sentence that
 * happens to hold the number is too long to be that cell.
 */
function cellKept(cell, written) {
  const numbers = [...amountKeys(cell)]
  const words = cell.replace(amounts, ' ')
  const near = written.filter(
    (other) =>
      other.text.length <= cell.length * 2 + 12 && numbers.every((key) => other.numbers.has(key))
  )
  return Math.max(0, ...near.map((other) => covered(words, other.pairs)))
}
function rowKept(row, written) {
  const kept = row.map((cell) => cellKept(cell, written))
  return Math.min(...kept) >= 0.25 && kept.reduce((sum, part) => sum + part, 0) >= row.length * 0.5
}

export function singleMentions(request, original, blocks) {
  const once = new Set()
  for (const { key, end } of amountsIn(request)) {
    if (
      !/^(?:\(예시\))?[’”'"]?[은는을를]?\s*(?:딱\s*)?(?:한|1)\s*번만(?![^.\n]{0,10}지\s*마)/u.test(
        request.slice(end)
      )
    ) {
      continue
    }
    const count = (lines) => lines.flatMap(amountsIn).filter((item) => item.key === key).length
    if (
      count([...original.lines, ...original.tables.flat(2)]) > 1 &&
      count(wordsOf(blocks)) === 1
    ) {
      once.add(key)
    }
  }
  return once
}

// Only an emptied cell can be a removed repetition. Its row still has to be there.
function omittedRepeat(row, cells, once) {
  if (!once.size || cells.length !== 2 * row.length) {
    return false
  }
  const written = cells.slice(row.length)
  const rest = row.filter((cell, i) => {
    const [value] = amountsIn(cell)
    const numberOnly =
      value && cell.startsWith(value.text) && /^(?:\(예시\))?$/u.test(cell.slice(value.end).trim())
    return written[i].text || !numberOnly || !once.has(value.key)
  })
  return rest.length > 0 && rest.length < row.length && rowKept(rest, written)
}

function missingRows(original, blocks, request) {
  const once = singleMentions(request, original, blocks)
  const describe = (text) => ({ text, numbers: amountKeys(text), pairs: pairsOf(text) })
  // The bars repeat a table's numbers; they do not stand in for the table.
  const tables = blocks
    .filter((block) => block.type === 'table')
    .map((block) => {
      const headers = block.headers.map(describe)
      return block.rows.map((row) => [...headers, ...row.map(describe)])
    })
  const missing = []
  const bars = blocks.filter(isNumbers).map((block) =>
    blockTable(block)
      .slice(2)
      .map((row) => row.map(describe))
  )
  for (const table of original.tables) {
    const [headers, ...rows] = table
    const full = rows.map((row) => row.filter(Boolean)).filter((row) => row.length > 1)
    const lostIn = (written) =>
      full.filter(
        (row) => !written.some((cells) => rowKept(row, cells) || omittedRepeat(row, cells, once))
      )
    const candidates = barTable(table) ? [...tables, ...bars] : tables
    const [lost] = [full, ...candidates.map(lostIn)].sort((x, y) => x.length - y.length)
    if (lost.length > 1 && lost.length === full.length) {
      const text = headers.filter(Boolean).join(', ')
      missing.push({ kind: '표', text, detail: `${lost.length}줄짜리 표가 통째로 빠졌습니다.` })
    } else {
      missing.push(
        ...lost.map((row) => ({ kind: '표의 줄', text: row.join(', '), detail: '빠졌습니다.' }))
      )
    }
  }
  return missing
}

// A quoted correction is evidence only for the exact words replaced in this turn.
export function requestedLines(lines, request, blocks) {
  const changes =
    /[‘“"']([^’”"'\n]+)[’”"']\s*(?:[은는을를]|대신|에서|이?라는\s*(?:문장|말|부분)[은는을를]?)?\s*[‘“"']([^’”"'\n]+)[’”"']\s*(?:으?로\s*)?(?:바꿔|바꾸어|고쳐|수정해|교체해|써|적어)(?![^.\n]{0,8}지\s*마)/gu
  for (const [, old, replacement] of request.matchAll(changes)) {
    if (
      lines.filter((line) => line.includes(old)).length === 1 &&
      wordsOf(blocks).some((text) => text.includes(replacement))
    ) {
      lines = lines.map((line) => line.replace(old, () => replacement))
    }
  }
  return lines
}

const missingRules = (original, blocks, request) =>
  lostFacts(requestedLines(original.lines, request, blocks), blocks).map(({ kind, text }) => ({
    kind,
    text,
    detail: '이 뜻을 담은 문장이 새 글에 없습니다.'
  }))

function missingAmounts(original, blocks, known) {
  const written = amountKeys(wordsOf(blocks).join('\n'))
  for (const line of wordsOf(blocks)) {
    amountsIn(line).forEach((item) => written.add(item.key))
  }
  const all = [...original.lines, ...original.tables.flat(2)].flatMap(amountsIn)
  const lost = new Map(all.filter(({ key }) => !written.has(key)).map((item) => [item.key, item]))
  const missing = [...lost.values()].map(({ text }) => ({
    kind: '수',
    text,
    detail: '새 글 어디에도 없습니다.'
  }))
  const allowed = new Set([...all.map((item) => item.key), ...known])
  const invented = new Set()
  for (const block of blocks) {
    for (const line of isNumbers(block) ? [] : wordsOf([block])) {
      for (const { key, text } of amountsIn(line)) {
        if (!allowed.has(key) && !invented.has(key)) {
          invented.add(key)
          missing.push({
            kind: '원문에 없는 수',
            text,
            detail: '새로 적었습니다. 지우거나 원문대로 고쳐 주세요.',
            block
          })
        }
      }
    }
  }
  return missing
}

/** Two moments with a number each. */
export function findChange(original) {
  const same = (a, b) => a && b && a.replace(/[\d.]+/, '') === b.replace(/[\d.]+/, '')
  for (const [, ...rows] of original.tables) {
    for (const [i, row] of rows.entries()) {
      const next = rows[i + 1]
      const when = row.findIndex(
        (cell, col) => next && isBeforeAfter([{ name: cell }, { name: next[col] ?? '' }])
      )
      if (when === -1) {
        continue
      }
      const [a, b] = [row, next].map((cells) =>
        amountsIn(cells.filter((_, c) => c !== when).join(' '))
      )
      if (same(a.at(-1)?.key, b.at(-1)?.key)) {
        return `${row[when]} ${a.at(-1).text}, ${next[when]} ${b.at(-1).text}`
      }
    }
  }
  for (const line of original.lines) {
    const found =
      /([가-힣]{1,6} ?(?:전|처음))[^.\d]{0,12}(\d[^\s(（]*)[^.\d]{0,20}([가-힣]{1,6} ?(?:뒤|후))[^.\d]{0,12}(\d[^\s(（]*)/u.exec(
        line
      )
    const [a, b] = [found?.[2], found?.[4]].map((text) => amountsIn(text ?? '')[0])
    if (found && same(a?.key, b?.key)) {
      return `${found[1]} ${a.text}, ${found[3]} ${b.text}`
    }
  }
  return undefined
}

/** Puts back marks such as (예시) that the original has on every use of a number. */
export function restoreMarks(blocks, original) {
  const marks = new Map()
  for (const line of [...original.lines, ...original.tables.flat(2)]) {
    for (const { key, end } of amountsIn(line)) {
      const found = mark.exec(line.slice(end))?.[1]
      marks.set(key, marks.has(key) && marks.get(key) !== found ? undefined : found)
    }
  }
  let count = 0
  const restore = (text) => {
    if (typeof text !== 'string') {
      return text
    }
    return amountsIn(text).reduceRight((line, { key, end }) => {
      const wanted = marks.get(key)
      if (!wanted || mark.test(line.slice(end))) {
        return line
      }
      count++
      return `${line.slice(0, end)}(${wanted})${line.slice(end)}`
    }, text)
  }
  const result = blocks.map((block) => {
    if (block?.type === 'table' && Array.isArray(block.headers) && Array.isArray(block.rows)) {
      const said = block.headers.map((header) =>
        /예시|가상|추정|잠정|모의|예정/.test(String(header))
      )
      return {
        ...block,
        rows: block.rows.map((row) =>
          Array.isArray(row) ? row.map((cell, col) => (said[col] ? cell : restore(cell))) : row
        )
      }
    }
    if (block?.type === 'numbers' && Array.isArray(block.bars) && !block.note) {
      const note = block.bars
        .map((bar) => marks.get(`${bar?.value}${block.unit ?? ''}`))
        .find(Boolean)
      return note ? { ...block, note } : block
    }
    return typeof block?.text === 'string' ? { ...block, text: restore(block.text) } : block
  })
  return { blocks: result, count }
}

const holder =
  /(?:사진|그림|화면|캡처)[^.\n]{0,12}(?:넣을|넣는|붙일|들어갈|삽입|자리)|[[［【]\s*(?:사진|그림|화면)[^\]］】]*[\]］】]/u
const screens = /화면|프로그램|실행|캡처|캡쳐|스크린|screen|capture/i
const program = /프로그램|소프트웨어|웹\s?앱|누리집|게임을 만/u

/**
 * Everything the polished document lost or made up. A problem the bot explains in `moved` passes
 * and becomes a line for the teacher; so does one it could not solve after two refusals.
 */
export function comparePolished(
  blocks,
  { text, pictures },
  { moved, asked, refused, report, followUp, partial, request = '', unread = [] }
) {
  const original = readOriginal(text)
  const first = !followUp && !refused.has('style')
  // A number block that was refused for its shape still shows its numbers.
  const unnamed = unread.filter((block) => block.type === 'numbers')
  const shownAnyway = unnamed.flatMap(({ bars, unit = '', total }) =>
    [total, ...(Array.isArray(bars) ? bars.map((bar) => bar?.value) : [])].map(
      (value) => `${value}${unit}`
    )
  )
  const known = amountKeys(asked)
  const instruction = followUp ? request : ''
  const found = [
    ...missingRows(original, blocks, instruction),
    ...missingRules(original, blocks, instruction),
    ...missingAmounts(original, blocks, known).filter(
      (item) => item.kind !== '수' || !shownAnyway.includes(squeeze(item.text))
    )
  ]
  const change = findChange(original)
  if (first && change && !blocks.some(isNumbers) && !unnamed.length) {
    found.push({
      kind: '앞뒤의 수',
      text: change,
      detail: '원문에 있습니다. lead 다음에 numbers 조각으로 넣어 주세요.'
    })
  }
  const shown = pictures.filter((name) => screens.test(name))
  if (first && shown.length && !blocks.some((block) => block.type === 'photo')) {
    found.push({
      kind: '사진',
      text: shown.join(', '),
      detail: '폴더에 있습니다. photo 조각으로 넣어 주세요.'
    })
  }
  const notes = []
  const lead = blocks.find((block) => block.type === 'lead')
  const unclear = !followUp && lead && leadProblem(lead.text, original)
  if (unclear && first) {
    report(lead, unclear)
  } else if (unclear) {
    notes.push('첫 줄에 무엇을 만들었는지 잘 드러나는지 확인해 주세요.')
  }
  for (const wrong of followUp ? [] : misplacedPointers(original, blocks)) {
    if (!first) {
      notes.push(
        `‘${short(wrong.sentence)}’에서 ‘${wrong.said}’라는 말이 맞는 자리를 가리키는지 봐 주세요.`
      )
    } else {
      report(wrong.block, pointerProblem(wrong))
    }
  }
  for (const item of found) {
    const name = squeeze(item.text)
    const why = moved.find((entry) => {
      const said = squeeze(entry.original)
      return (
        said === name ||
        (said.length >= name.length * 0.4 && name.includes(said)) ||
        said.includes(name)
      )
    })
    if (why) {
      notes.push(`원문의 ‘${short(item.text)}’: ${why.note}`)
      continue
    }
    const times = refused.get(name) ?? 0
    if (times >= 2) {
      notes.push(
        item.kind === '원문에 없는 수'
          ? `원문에 없는 수가 들어 있으니 확인해 주세요: ‘${item.text}’`
          : `원문의 이 말이 새 글에 없을 수 있으니 확인해 주세요: ‘${short(item.text)}’`
      )
      continue
    }
    refused.set(name, times + 1)
    report(item.block, `[${item.kind}] ‘${item.text}’: ${item.detail}`)
  }
  if (first) {
    for (const { block, hint } of rewrites(original, blocks)) {
      report(block, hint)
    }
  }
  for (const block of blocks) {
    if (!partial && typeof block.text === 'string' && holder.test(block.text)) {
      report(
        block,
        '사진 자리나 안내 글은 문서에 남기지 마세요. 사진이 없으면 그 조각을 빼 주세요.'
      )
    }
  }
  if (
    !followUp &&
    !blocks.some((block) => block.type === 'photo') &&
    program.test(text) &&
    !shown.length
  ) {
    notes.push('프로그램 화면 사진을 이 폴더에 넣어 주시면 보고서에 넣겠습니다.')
  }
  return notes
}

/**
 * The line about what was made and its number belong right under the title, and below them the
 * subtitle and remarks of the original that were left out.
 */
export function arrange(blocks, kept = []) {
  const top = ['title', 'lead', 'numbers'].map((type) => blocks.findIndex((b) => b.type === type))
  const picked = new Set(top.filter((index) => index >= 0))
  return [
    ...[...picked].map((index) => blocks[index]),
    ...kept.map((text) => ({ type: 'paragraph', text, kept: true })),
    ...blocks.filter((_, i) => !picked.has(i))
  ]
}
