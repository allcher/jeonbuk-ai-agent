import { documentFonts } from './hwpx-fonts.mjs'
import { joinScraps, scraps, scrapsProblem } from './hwpx-flow.mjs'
import { droppedLines, leadProblem, nameNumbers } from './hwpx-lead.mjs'
import { isPicture } from './hwpx-photo.mjs'
import { arrange, comparePolished, readOriginal, restoreMarks } from './hwpx-polish.mjs'
import { partialChanges, polishing } from './hwpx-partial.mjs'
import { printable, sourceIssues } from './print-fields.mjs'

const lineKinds = new Set([
  'title',
  'heading',
  'paragraph',
  'number',
  'bullet',
  'check',
  'signature',
  'reply',
  'lead'
])
const maxIssues = 20

/** Every problem in the draft at once: each retry costs the teacher another model call. */
export class DraftError extends Error {}

export function pageLayout(blocks, worksheet) {
  const compact = worksheet && !blocks.some((b) => b?.type === 'pageBreak')
  const side = compact ? 4252 : 5669
  return {
    compact,
    page: {
      width: 59528,
      height: 84186,
      marginLeft: side,
      marginRight: side,
      marginTop: compact ? 3402 : 5669,
      marginBottom: compact ? 3402 : 4252,
      marginHeader: compact ? 0 : 2835,
      marginFooter: compact ? 0 : 2835
    }
  }
}

export const emptyCell = (value) => /^[\s_()]*$/.test(value)

export function columnFloors({ headers, rows }, worksheet) {
  return headers.map((_, col) =>
    worksheet && rows.some((row) => emptyCell(row[col])) ? 14200 : 3500
  )
}

const isSheet = (blocks, worksheet) =>
  worksheet || blocks.some((b) => b?.type === 'title' && /활동지|학습지|문제지/.test(b.text))

function quote(value) {
  const line = value.replace(/\s+/g, ' ').trim()
  return `“${line.length > 40 ? `${line.slice(0, 40)}…` : line}”`
}

// Line breaks in a paragraph can only mean separate lines; an empty line stays an empty line.
function splitParagraphs(blocks) {
  return blocks.flatMap((block, index) => {
    if (block === null || typeof block !== 'object') {
      return [{ at: index }]
    }
    const at = index
    if (block.type !== 'paragraph' || typeof block.text !== 'string' || !block.text.trim()) {
      return [{ ...block, at }]
    }
    const lines = block.text.replace(/\r?\n$/, '').split(/\r?\n/)
    const result = []
    for (const line of lines) {
      if (line.trim()) {
        result.push({ ...block, text: line, at })
      } else if (result.at(-1)?.type === 'blank') {
        result.at(-1).lines++
      } else {
        result.push({ type: 'blank', lines: 1, at })
      }
    }
    return result
  })
}

function badCharacter(value) {
  if (!value.isWellFormed() || /[\uFFFE\uFFFF]/u.test(value)) {
    return '깨진 글자가 있습니다. 그 글자를 다시 써 주세요.'
  }
  return /\p{Cc}/u.test(value) ? '탭 같은 제어 문자가 있습니다. 띄어쓰기로 바꿔 주세요.' : undefined
}

function checkTable(block, report) {
  const { headers, rows } = block
  if (!Array.isArray(headers) || !headers.length || !Array.isArray(rows) || !rows.length) {
    report(block, '표는 headers에 머리 행 한 줄, rows에 그 아래 행을 한 줄 이상 넣어 주세요.')
    return false
  }
  if (headers.length > 8 || rows.length > 50) {
    report(
      block,
      `표가 ${headers.length}열 ${rows.length}행입니다. 머리 행을 뺀 50행과 8열 이내로 나누어 주세요.`
    )
  }
  let ok = true
  for (const [index, row] of [headers, ...rows].entries()) {
    const place = index ? `rows ${index}번째 행` : 'headers'
    if (!Array.isArray(row)) {
      report(block, `${place}은 칸의 목록으로 넣어 주세요.`)
      ok = false
      continue
    }
    if (row.length !== headers.length) {
      report(
        block,
        `${place}이 ${row.length}칸입니다. headers와 같은 칸 수인 ${headers.length}칸으로 맞춰 주세요.`
      )
    }
    for (const [col, value] of row.entries()) {
      const cell = `${place} ${col + 1}번째 칸`
      if (typeof value !== 'string') {
        report(block, `${cell}은 글자로 넣어 주세요. 비울 칸은 빈 글자로 둡니다.`)
        ok = false
        continue
      }
      const bad = badCharacter(value.replace(/\r?\n/g, ''))
      if (bad) {
        report(block, `${cell} ${quote(value)}에 ${bad}`)
      }
      if (value.length > 500) {
        report(block, `${cell}이 ${value.length}자입니다. 한 칸은 500자 이내로 줄여 주세요.`)
      }
      const lines = value.split(/\r?\n/).length
      if (lines > 12) {
        report(block, `${cell}이 ${lines}줄입니다. 한 칸은 12줄 이내로 나누어 주세요.`)
      }
    }
  }
  if (ok && !headers.some((value) => value.trim())) {
    report(block, '표 머리 행의 이름을 넣어 주세요.')
  }
  return ok
}

function checkNumbers(block, source, report) {
  const { text, bars, unit = '', total, note } = block
  const amount = (value) => Number.isFinite(value) && value >= 0
  if (typeof text !== 'string' || !text.trim() || text.length > 40 || /[\r\n]/.test(text)) {
    report(block, 'text에는 무엇의 수인지 40자 이내 한 줄로 써 주세요.')
    return false
  }
  if (
    !Array.isArray(bars) ||
    !bars.length ||
    bars.length > 6 ||
    bars.some((bar) => !bar?.name?.trim?.() || bar.name.length > 12 || !amount(bar.value))
  ) {
    report(block, 'bars에는 이름(12자 이내)과 0 이상의 수를 1개부터 6개까지 넣어 주세요.')
    return false
  }
  if (typeof unit !== 'string' || unit.length > 6 || (note && String(note).length > 10)) {
    report(block, 'unit은 명, 점, %처럼 6자 이내, note는 예시처럼 10자 이내로 써 주세요.')
    return false
  }
  if (total !== undefined && !(amount(total) && total >= Math.max(...bars.map((b) => b.value)))) {
    report(
      block,
      'total은 전체 수입니다. bars의 가장 큰 수보다 작을 수 없습니다. 없으면 빼 주세요.'
    )
    return false
  }
  if (source !== undefined) {
    const known = new Set(source.replace(/(?<=\d),(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/g))
    const made = [...bars.map((bar) => bar.value), ...(total === undefined ? [] : [total])]
    const missing = made.filter((value) => !known.has(String(value)))
    if (missing.length) {
      report(
        block,
        `원문이나 부탁에 없는 수 ${missing.join(', ')}이 있습니다. 문서에 적힌 수만 넣고, 보여 줄 수가 없으면 이 조각을 빼 주세요.`
      )
    }
  }
  return true
}

// Returns the blocks the content checks can read, so one bad shape does not hide other problems.
function checkBlocks(blocks, report, source) {
  const readable = []
  let total = 0
  let cells = 0
  let tables = 0
  if (blocks.length > 120) {
    report(
      undefined,
      `문서 조각이 문단 속 줄바꿈까지 나누어 ${blocks.length}개입니다. 120개 이내로 줄여 주세요.`
    )
  }
  for (const [index, block] of blocks.entries()) {
    const { type, text } = block
    if (type === 'table') {
      tables++
      if (checkTable(block, report)) {
        const values = [block.headers, ...block.rows].flat()
        cells += values.length
        total += values.reduce((sum, value) => sum + value.length, 0)
        readable.push(block)
      }
    } else if (type === 'blank') {
      if (!Number.isInteger(block.lines) || block.lines < 1 || block.lines > 10) {
        report(block, '빈 줄은 lines에 1부터 10까지 넣어 주세요.')
      }
      readable.push(block)
    } else if (type === 'pageBreak') {
      if (index === 0 || index === blocks.length - 1 || blocks[index - 1].type === 'pageBreak') {
        report(block, '쪽 나눔은 내용과 내용 사이에 하나만 넣어 주세요.')
      }
      readable.push(block)
    } else if (type === 'numbers') {
      if (checkNumbers(block, source, report)) {
        total += block.text.length
        readable.push(block)
      }
    } else if (type === 'photo') {
      if (!isPicture(block.name) || typeof text !== 'string' || !text.trim() || text.length > 60) {
        report(
          block,
          'name에는 폴더에 있는 PNG나 JPG 이름, text에는 사진 설명 60자 이내를 써 주세요.'
        )
      } else {
        total += text.length
        readable.push(block)
      }
    } else if (!lineKinds.has(type)) {
      report(
        block,
        'type은 title, lead, numbers, heading, paragraph, number, bullet, check, signature, reply, pageBreak, blank, table, photo 가운데 하나로 써 주세요.'
      )
    } else if (typeof text !== 'string' || !text.trim()) {
      report(block, 'text가 비었습니다. 글을 넣거나, 빈 줄이면 blank로 바꿔 주세요.')
      readable.push({ ...block, text: '____' })
    } else {
      total += text.length
      readable.push(block)
      if (/[\r\n]/.test(text)) {
        report(
          block,
          `${quote(text)}에 줄바꿈이 있습니다. ${type}은 한 줄이니 줄마다 조각을 따로 만들어 주세요.`
        )
      }
      const bad = badCharacter(text.replace(/[\r\n]/g, ''))
      if (bad) {
        report(block, `${quote(text)}에 ${bad}`)
      }
      // The bot is asked for 80; a little more still fits and is not worth another call.
      if (type === 'lead' && text.length > 100) {
        report(block, `lead가 ${text.length}자입니다. 무엇인지 한 줄 80자 이내로 줄여 주세요.`)
      }
      if (text.length > 3000) {
        report(block, `글이 ${text.length}자입니다. 문단 하나는 3,000자 이내로 나누어 주세요.`)
      }
    }
  }
  for (const [type, most] of [
    ['lead', 1],
    ['numbers', 3],
    ['photo', 6]
  ]) {
    const count = blocks.filter((block) => block.type === type).length
    if (count > most) {
      report(undefined, `${type} 조각이 ${count}개입니다. ${most}개까지만 넣어 주세요.`)
    }
  }
  if (tables > 10) {
    report(undefined, `표가 ${tables}개입니다. 표는 문서에 10개까지 넣을 수 있습니다.`)
  }
  if (cells > 400) {
    report(undefined, `표의 전체 칸이 ${cells}개입니다. 400개 이내로 줄여 주세요.`)
  }
  if (total > 20000) {
    report(undefined, `글이 모두 ${total}자입니다. 문서 전체는 20,000자 이내로 나누어 주세요.`)
  }
  if (readable.length === blocks.length && !total) {
    report(undefined, '문서 내용을 한 줄 이상 입력해 주세요.')
  }
  return readable
}

function inspect(input, worksheet, name, source, options = {}) {
  if (!Array.isArray(input) || !input.length) {
    throw new DraftError('문서 조각은 1개부터 120개까지 넣어 주세요.')
  }
  const issues = options.issues ?? []
  const report = (block, message) => {
    const line =
      block?.at === undefined
        ? message
        : `blocks ${block.at + 1}번째${block.type ? `(${block.type})` : ''}: ${message}`
    if (!issues.includes(line)) {
      issues.push(line)
    }
  }
  if (source !== undefined && !/\.hwpx$/i.test(name)) {
    report(undefined, 'name은 계획서.hwpx처럼 .hwpx로 끝나야 합니다.')
  }
  if (options.font !== undefined && !documentFonts.includes(options.font)) {
    report(undefined, `font는 ${documentFonts.join(', ')} 가운데 하나로 써 주세요.`)
  }
  const blocks = splitParagraphs(input)
  const sheet = isSheet(blocks, worksheet)
  const readable = checkBlocks(blocks, report, source)
  const invalid = issues.length
  let notes = []
  if (options.polish) {
    const first = !options.followUp && !options.refused.has('style')
    if (first && !blocks.some((block) => block.type === 'lead')) {
      report(undefined, leadProblem(undefined, readOriginal(options.polish.text)))
    }
    const unread = blocks.filter((block) => !readable.some(({ at }) => at === block.at))
    notes = comparePolished(readable, options.polish, { ...options, report, unread })
    // Once is enough: after that the sentences are joined when the document is saved.
    const runs = first ? scraps(arrange(blocks, options.kept)) : []
    if (runs.length) {
      report(
        runs[0].find(({ at }) => at !== undefined),
        scrapsProblem(runs)
      )
    }
    options.refused.set('style', 1)
  }
  const reviewed = issues.length
  for (const { name: photo, type, at } of blocks) {
    if (type === 'photo' && options.pictures && !options.pictures.includes(photo)) {
      report({ type, at }, `“${photo}” 사진이 폴더에 없습니다. 이 조각을 빼 주세요.`)
    }
  }
  const formatted = printable(readable, sheet, name, report)
  const { page } = pageLayout(blocks, sheet)
  const width = page.width - page.marginLeft - page.marginRight
  for (const block of formatted) {
    if (
      block.type === 'table' &&
      columnFloors(block, sheet).reduce((sum, floor) => sum + floor, 0) > width
    ) {
      report(
        block,
        '표에 손으로 쓸 자리가 부족합니다. 답칸을 세 열 이하로 나누거나 질문을 표 밖에 두세요.'
      )
    }
  }
  if (source !== undefined) {
    sourceIssues(readable, name, source, report, sheet, options.polish?.text)
  }
  if (options.pending && !invalid && issues.length === reviewed) {
    options.pending.push(...issues)
  } else {
    requireReady(issues, options.polish || options.issues ? issues.length : maxIssues)
  }
  return { blocks: formatted, sheet, notes }
}

export function requireReady(issues, limit = issues.length) {
  if (issues.length) {
    const rest = issues.length - limit
    throw new DraftError(
      [
        `문서를 저장하지 않았습니다. 고칠 곳 ${issues.length}군데를 한 번에 고쳐 다시 보내 주세요. 다른 곳은 그대로 두세요.`,
        ...issues.slice(0, limit).map((line, i) => `${i + 1}) ${line}`),
        ...(rest > 0 ? [`그 밖에 ${rest}군데가 더 있습니다.`] : []),
        ...(issues.some((line) => line.startsWith('['))
          ? [
              '[ ]는 원문과 견준 것입니다. 빠진 사실과 부정, 한계, (예시)를 살려 쓰세요. 옮기거나 합쳤으면 moved에 그 말과 옮긴 곳을 적으세요.'
            ]
          : [])
      ].join('\n')
    )
  }
}

export const prepareDraft = (blocks, worksheet, name, options) =>
  inspect(blocks, worksheet, name, undefined, options)

/**
 * Checks what the bot sent and returns what to save. `polish` holds the text and pictures of the
 * document it was made from.
 */
export function checkDraft({ blocks, worksheet, name, font, moved, scope }, source, found = {}) {
  const file = typeof name === 'string' ? name : ''
  const { polish, pictures, refused = new Map() } = found
  let written = blocks
  let restored = 0
  let kept = []
  let changes = []
  const request = found.request ?? found.asked ?? source ?? ''
  const original = polish && readOriginal(polish.text)
  const partial = original && !(found.full ?? polishing(request, scope))
  const followUp = partial || (found.followUp ?? original?.polished)
  if (original && Array.isArray(blocks)) {
    ;({ blocks: written, count: restored } = restoreMarks(nameNumbers(blocks, original), original))
    if (!partial) {
      kept = droppedLines(original, written)
    }
  }
  const { notes } = inspect(
    written,
    worksheet === true || /활동지|학습지|문제지/.test(file),
    file,
    source,
    {
      font,
      polish,
      pictures,
      refused,
      pending: partial ? undefined : found.pending,
      followUp,
      partial,
      request,
      kept,
      asked: found.asked ?? '',
      moved: (Array.isArray(moved) ? moved : []).filter(
        (entry) =>
          typeof entry?.original === 'string' &&
          entry.original.trim().length > 1 &&
          typeof entry.note === 'string' &&
          entry.note.trim().length > 4
      )
    }
  )
  if (polish) {
    const parts = splitParagraphs(written)
    if (partial) {
      ;({ blocks: written, changes } = partialChanges(found.baseline ?? original, parts, request))
    } else if (followUp) {
      written = parts
      const intro = parts.findIndex((b) => b.type === 'lead')
      written.splice(
        intro === -1 ? 1 : intro + 1,
        0,
        ...kept.map((text) => ({ type: 'paragraph', text }))
      )
    } else {
      written = arrange(parts, kept)
      written = joinScraps(written)
    }
  }
  return { blocks: written, notes, restored, kept, changes }
}
