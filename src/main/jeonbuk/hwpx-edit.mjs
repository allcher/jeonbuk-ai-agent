import sax from 'sax'
import { createHash } from 'node:crypto'
import { hwpxArchive } from './hwpx-zip.mjs'
import { headingStyles, labelLines, labelsFor, protectedLabel, location } from './hwpx-labels.mjs'
import { maxText, moveTokens, placeToken, uniqueOverlap } from './hwpx-positions.mjs'

const preview = 'Preview/PrvText.txt'
// An occurrence carries a 1-based document offset and four digits for the matched length.
const positionScale = 10000
const symbols = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' }
const entity = /&(amp|lt|gt|apos|quot|#x[\da-fA-F]+|#\d+);/g
const badXml = '한글 문서의 글자 위치를 확인할 수 없습니다. 원본은 그대로 두었습니다.'

function plain(raw) {
  return raw.replace(
    entity,
    (_, name) =>
      symbols[name] ??
      String.fromCodePoint(
        name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      )
  )
}
function escaped(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
function offset(raw, index) {
  let pos = index
  for (const match of raw.matchAll(entity)) {
    if (match.index >= pos) {
      break
    }
    pos += match[0].length - plain(match[0]).length
  }
  return pos
}

export function readSection(bytes, name, styles, cells) {
  const xml = bytes.toString('utf8')
  if (!Buffer.from(xml).equals(bytes) || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error(badXml)
  }
  const parser = sax.parser(true, { xmlns: true, strictEntities: true })
  const stack = []
  const groups = []
  let cellNumber = 0
  let paragraphs = 0
  let group
  function fragment(start, end, { para, font }, insert) {
    if (end <= start && !insert) {
      return
    }
    const raw = xml.slice(start, end)
    if (raw.includes('<')) {
      throw new Error(badXml)
    }
    const text = plain(raw)
    if (styles) {
      const line = para.line
      line.text = (line.text + text).slice(0, 61)
      if (text.trim()) {
        line.bold &&= Boolean(font?.bold)
        line.height = Math.min(line.height, font?.height || 0)
      }
    }
    if (!group || group.para !== para) {
      group = { para, part: para.parts++, line: para.line, text: '', pieces: [] }
      groups.push(group)
    }
    const at = group.text.length
    group.pieces.push({ raw, start, at, end: at + text.length, insert })
    group.text += text
  }
  parser.onopentag = (tag) => {
    const parent = stack.at(-1)
    const start = parser.startTagPosition - 1
    if (parent?.textAt !== undefined) {
      fragment(parent.textAt, start, parent)
    }
    const local = tag.local
    if (
      cells &&
      parent?.cell &&
      !/^(subList|p|run|t|linesegarray|lineseg|cellAddr|cellSpan|cellSz|cellMargin)$/.test(local)
    ) {
      parent.cell.blocked = true
    }
    const frame = {
      local,
      start,
      para: parent?.para,
      table: parent?.table ?? false,
      cell: parent?.cell,
      font: parent?.font,
      row: local === 'tr' ? start : parent?.row,
      header: parent?.header ?? false
    }
    if (local === 'tbl') {
      frame.table = { first: new Map(), top: new Map() }
      frame.cell = undefined
    } else if (local === 'tc' && frame.table) {
      frame.cell = { table: frame.table, text: '', contents: '', key: `${name}#${++cellNumber}` }
      if (cells) {
        frame.cell.blocked = frame.header || /^(1|true)$/.test(tag.attributes.protect?.value)
        frame.cell.isHeader = /^(1|true)$/.test(tag.attributes.header?.value)
        cells.push(frame.cell)
      }
    } else if (cells && local === 'cellSpan' && frame.cell) {
      frame.cell.rows = Number(tag.attributes.rowSpan?.value ?? 1)
      frame.cell.cols = Number(tag.attributes.colSpan?.value ?? 1)
    } else if (local === 'cellAddr' && frame.cell) {
      const row = Number(tag.attributes.rowAddr?.value)
      const col = Number(tag.attributes.colAddr?.value)
      Object.assign(frame.cell, { row, col })
      if (col === 0) {
        frame.table.first.set(row, frame.cell)
      }
      if (row === 0) {
        frame.table.top.set(col, frame.cell)
      }
    } else if (local === 'run') {
      frame.font = styles?.fonts.get(tag.attributes.charPrIDRef?.value)
    }
    if (
      local === 'header' ||
      (cells && /^(footer|footNote|endNote|drawText|caption)$/.test(local))
    ) {
      frame.header = true
    }
    if (local === 'p') {
      frame.para = {
        name,
        number: ++paragraphs,
        id: tag.attributes.id?.value,
        parts: 0,
        line: {
          text: '',
          bold: true,
          height: Infinity,
          title: styles?.titles.has(tag.attributes.styleIDRef?.value)
        },
        inTable: Boolean(frame.table),
        cell: frame.cell,
        row: frame.row,
        header: frame.header
      }
    } else if (local === 'lineBreak' && frame.para) {
      frame.para.line = { text: '', bold: true, height: Infinity }
    }
    if (local === 't' && parent?.local === 'run' && frame.para && !tag.isSelfClosing) {
      frame.textAt = parser.position
    }
    if (
      cells &&
      frame.cell &&
      frame.para &&
      (local === 'run' || (local === 't' && parent?.local === 'run'))
    ) {
      frame.emptyAt = parser.position
      frame.tag = tag.name
      frame.closed = tag.isSelfClosing
    }
    if (local !== 't' && local !== 'run') {
      group = undefined
    }
    if (stack.length >= 256) {
      throw new Error(badXml)
    }
    stack.push(frame)
  }
  parser.onclosetag = () => {
    const frame = stack.pop()
    const parent = stack.at(-1)
    if (
      frame.emptyAt !== undefined &&
      (frame.closed || frame.emptyAt === parser.startTagPosition - 1)
    ) {
      const at = frame.emptyAt - (frame.closed ? 2 : 0)
      const textTag = frame.tag.replace(/run$/, 't')
      const wrap = frame.local === 'run'
      fragment(at, at, frame, {
        end: frame.emptyAt,
        prefix: (frame.closed ? '>' : '') + (wrap ? `<${textTag}>` : ''),
        suffix: (wrap ? `</${textTag}>` : '') + (frame.closed ? `</${frame.tag}>` : '')
      })
    } else if (frame.textAt !== undefined) {
      fragment(frame.textAt, parser.startTagPosition - 1, frame)
    }
    if (parent?.textAt !== undefined) {
      parent.textAt = parser.position
    }
    if (frame.local === 'linesegarray' && parent?.local === 'p') {
      frame.para.lines = { start: frame.start, end: parser.position }
    }
    if (frame.local !== 'run' && frame.local !== 't') {
      group = undefined
    }
  }
  try {
    parser.write(xml).close()
  } catch {
    throw new Error(badXml)
  }
  return { xml, groups, paragraphs }
}

export function validText(value, empty = false) {
  if (
    typeof value !== 'string' ||
    (!empty && !value.trim()) ||
    value.length > maxText ||
    !value.isWellFormed() ||
    /[\p{Cc}\uFFFE\uFFFF]/u.test(value)
  ) {
    throw new Error('고칠 글은 줄바꿈 없이 2,000자 이내로 적어 주세요.')
  }
}

function nearby(groups, index, at, length, foundLines) {
  const { text, para } = groups[index]
  const end = at + length
  const here = text.slice(Math.max(0, at - 45), end + 45)
  const left = groups[index - 1]
  const right = groups[index + 1]
  const neighbor = (other) =>
    other &&
    !foundLines.has(other.line) &&
    other.para.row === para.row &&
    other.para.header === para.header &&
    other.para.inTable === para.inTable
  const row = para.row !== undefined
  return {
    context: here,
    startInContext: Math.min(at, 45),
    ...(neighbor(left) && (row || at < 45) ? { previousLine: left.text.slice(-32) } : {}),
    ...(neighbor(right) && (row || text.length - end < 45)
      ? { nextLine: right.text.slice(0, 32) }
      : {})
  }
}

function find(archive, word, document, numbers = [], tokens = []) {
  validText(word)
  const styles = headingStyles(archive)
  const pending = numbers.toSorted((a, b) => b - a)
  const byParagraph = Map.groupBy(tokens, (token) => Number(token.split('.', 1)[0]))
  let verified = 0
  const matches = []
  let offset = 1
  let total = 0
  let lineCount = 0
  for (const name of archive.sections) {
    const section = readSection(archive.read(name), name, styles)
    section.document = document
    labelLines(section.groups)
    const foundLines = new Set()
    const first = matches.length
    for (const [index, group] of section.groups.entries()) {
      const base = offset
      offset += group.text.length + 1
      const targets = new Set()
      for (const token of byParagraph.get(group.para.number) ?? []) {
        const [, part, start, length] = token.split('.').map(Number)
        if (part !== group.part || placeToken(section, group, start, length) !== token) {
          continue
        }
        verified++
        const at = uniqueOverlap(group.text, word, start, start + length)
        if (at !== undefined) {
          targets.add(at)
        }
      }
      while (pending.length && Math.floor(pending.at(-1) / positionScale) < offset) {
        const position = pending.pop()
        const start = Math.floor(position / positionScale) - base
        const at = uniqueOverlap(group.text, word, start, start + (position % positionScale))
        if (at !== undefined) {
          targets.add(at)
        }
      }
      let from = 0
      while (from < group.text.length) {
        const at = group.text.indexOf(word, from)
        if (at === -1) {
          break
        }
        total++
        foundLines.add(group.line)
        const selected = targets.has(at)
        if (matches.length < 100 || selected) {
          const { inTable, header } = group.para
          matches.push({
            group,
            at,
            section,
            index,
            selected,
            order: total,
            info: {
              occurrence: (base + at) * positionScale + word.length,
              token: placeToken(section, group, at, word.length),
              inTable,
              header,
              ...labelsFor(group)
            }
          })
        }
        from = at + 1
      }
    }
    for (const { index, at, info } of matches.slice(first)) {
      Object.assign(info, nearby(section.groups, index, at, word.length, foundLines))
    }
    lineCount += foundLines.size
  }
  return { matches, total, lineCount, verified }
}

function searchRevision(input) {
  return createHash('sha256').update(input).digest('hex').slice(0, 24)
}

export function findHwpx(input, word, document = '') {
  const { matches, total, lineCount } = find(hwpxArchive(input), word, document)
  return {
    total,
    lineCount,
    revision: searchRevision(input),
    matches: matches.map((match) => match.info)
  }
}

function textEdits({ group, at }, before, after) {
  if (!before) {
    const piece = group.pieces.find((piece) => piece.end >= at)
    const { insert } = piece
    const start = piece.start + offset(piece.raw, at - piece.at)
    return insert
      ? [{ start, end: insert.end, value: insert.prefix + escaped(after) + insert.suffix }]
      : [{ start, end: start, value: escaped(after) }]
  }
  const edits = []
  const source = Array.from(before)
  const chars = Array.from(after)
  let first = 0
  let last = source.length
  let limit = chars.length
  // Preserve unchanged suffixes in their original runs even if the replacement is shorter.
  while (first + 1 < last && source[first] === chars[first]) {
    first++
  }
  while (last > first + 1 && limit > first && source[last - 1] === chars[limit - 1]) {
    last--
    limit--
  }
  const startAt = at + source.slice(0, first).join('').length
  const finish = at + source.slice(0, last).join('').length
  const replacement = chars.slice(first, limit)
  let used = 0
  for (const piece of group.pieces) {
    const left = Math.max(startAt, piece.at)
    const right = Math.min(finish, piece.end)
    if (right <= left) {
      continue
    }
    const start = offset(piece.raw, left - piece.at)
    const end = offset(piece.raw, right - piece.at)
    const count = Array.from(group.text.slice(left, right)).length
    const until = right === finish ? replacement.length : Math.min(replacement.length, used + count)
    const next = replacement.slice(used, until).join('')
    used = until
    if (group.text.slice(left, right) !== next) {
      edits.push({ start: piece.start + start, end: piece.start + end, value: escaped(next) })
    }
  }
  return edits
}

// All offsets belong to the original XML, including the cache shared by runs in one paragraph.
export function replaceSection(section, selected, notices, { before, after, issued } = {}) {
  const changes = []
  const caches = new Set()
  const expected = new Map()
  for (const match of selected) {
    const { group, at, before: from = before, after: to = after } = match
    const line = expected.get(group) ?? group.text
    const start = at + (line.length - group.text.length)
    if (line.slice(start, start + from.length) !== from) {
      throw new Error(badXml)
    }
    const next = line.slice(0, start) + to + line.slice(start + from.length)
    expected.set(group, next)
    const notice = weekdayNotice(next, start, start + to.length)
    if (notice) {
      notices.add(notice)
    }
    changes.push(...textEdits(match, from, to))
    if (group.para.lines) {
      caches.add(group.para.lines)
    }
  }
  for (const lines of caches) {
    changes.push({ ...lines, value: '' })
  }
  let offset = 0
  const body = []
  for (const { start, end, value } of changes.sort((a, b) => a.start - b.start)) {
    if (start < offset) {
      throw new Error(badXml)
    }
    body.push(section.xml.slice(offset, start), value)
    offset = end
  }
  const bytes = Buffer.from(body.join('') + section.xml.slice(offset))
  const checked = readSection(bytes, selected[0].group.para.name)
  const text = section.groups.map((g) => expected.get(g) ?? g.text).join('')
  if (checked.groups.map((g) => g.text).join('') !== text) {
    throw new Error(badXml)
  }
  moveTokens(issued, selected, expected, before, after)
  return bytes
}

const calendar =
  /(?:(\d{4})\s*(?:년|[./-])\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})\s*(?:일|\.)?\s*(?:[(（]\s*([일월화수목금토])(?:요일)?\s*[)）]|([일월화수목금토])요일)?/g
export function weekdayNotice(line, start, end) {
  for (const match of line.matchAll(calendar)) {
    if (match.index >= end || match.index + match[0].length <= start) {
      continue
    }
    const [, year, m, d, short, long] = match
    const month = Number(m),
      day = Number(d)
    if (!year && !short && !long && !match[0].includes('월')) {
      continue
    }
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
    ) {
      throw new Error('달력에 없는 날짜입니다. 바꿀 날짜를 확인해 주세요.')
    }
    if (!year) {
      if (short || long) {
        return '연도가 없어 요일을 확인하지 못했습니다. 몇 년인지 알려 주세요.'
      }
      continue
    }
    const date = new Date(0)
    date.setUTCFullYear(Number(year), month - 1, day)
    if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) {
      throw new Error('달력에 없는 날짜입니다. 바꿀 날짜를 확인해 주세요.')
    }
    if (!short && !long) {
      continue
    }
    const actual = '일월화수목금토'[date.getUTCDay()]
    if (actual !== (short ?? long)) {
      return `${year}년 ${month}월 ${day}일은 ${actual}요일입니다. 적힌 ${short ?? long}요일과 다릅니다.`
    }
  }
}

// For repeated text only change a preview occurrence when it can be paired unambiguously.
function updatePreview(archive, changes, before, after, selected, total) {
  if (!archive.has(preview)) {
    return
  }
  const bytes = archive.read(preview)
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8'
  const text = bytes.toString(encoding)
  if (!Buffer.from(text, encoding).equals(bytes)) {
    throw new Error('미리보기 글을 읽지 못해 원본을 그대로 두었습니다.')
  }
  if (!text.includes(before)) {
    return
  }
  const parts = text.split(before)
  if (parts.length - 1 !== total) {
    refreshPreview(archive, changes)
    return
  }
  const updated = parts.map((part, i) => (i ? (selected.has(i) ? after : before) + part : part))
  changes.set(preview, Buffer.from(updated.join(''), encoding))
}

export function refreshPreview(archive, changes) {
  if (archive.has(preview)) {
    const bytes = archive.read(preview)
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8'
    const lines = []
    for (const name of archive.sections) {
      const groups = readSection(changes.get(name) ?? archive.read(name), name).groups
      for (const { text, para } of groups) {
        if (!para.header) {
          lines.push(text)
        }
      }
    }
    const bom = bytes.toString(encoding).startsWith('\ufeff') ? '\ufeff' : ''
    changes.set(
      preview,
      Buffer.from(bom + Array.from(lines.join('\r\n')).slice(0, 1023).join(''), encoding)
    )
  }
}

export function editHwpx(
  input,
  { before, after, occurrence, occurrences, revision, tokens },
  document = '',
  { issued, shifted = false, request = '', labels } = {}
) {
  validText(before)
  validText(after, true)
  if (before === after) {
    throw new Error('고치기 전과 후의 글이 같습니다.')
  }
  const current = searchRevision(input)
  const numbered = occurrence !== undefined || occurrences !== undefined
  const numbers = occurrences === undefined ? [occurrence] : occurrences
  const places = tokens === undefined ? numbers : tokens
  const explicit = numbered || tokens !== undefined
  const valid =
    explicit &&
    Array.isArray(places) &&
    places.length > 0 &&
    places.length <= 100 &&
    !(occurrence !== undefined && occurrences !== undefined) &&
    !(numbered && tokens !== undefined) &&
    places.every((n) =>
      numbered ? Number.isSafeInteger(n) && n > 0 : typeof n === 'string' && n.length <= 80
    ) &&
    new Set(places).size === places.length
  const archive = hwpxArchive(input)
  const { matches, total, lineCount, verified } = find(
    archive,
    before,
    document,
    valid && numbered && !shifted && revision === current ? numbers : [],
    valid && !numbered ? tokens.map((t) => issued?.get(t) ?? t) : []
  )
  function retry(status, notice) {
    return {
      status,
      total,
      lineCount,
      revision: current,
      matches: matches.slice(0, 100).map((m) => m.info),
      notice
    }
  }
  if (
    (tokens === undefined && revision !== undefined && revision !== current) ||
    (tokens && valid && verified !== tokens.length)
  ) {
    return retry(
      'stale',
      total
        ? '선택한 자리의 글이나 번호표가 달라 고치지 않았습니다. 아래 목록의 새 번호표로 다시 골라 주세요.'
        : '문서가 바뀌고 고칠 글도 보이지 않아 그대로 두었습니다. 원문을 확인해 주세요.'
    )
  }
  if (!total) {
    return retry('missing', '같은 글을 찾지 못했습니다. 원본은 그대로 두었습니다.')
  }
  if (explicit && !valid) {
    return retry('invalid', '고치지 않았습니다. 목록의 자리 번호를 중복 없이 골라 주세요.')
  }
  if (numbered && (shifted || revision === undefined)) {
    return retry(
      'choose',
      '순서가 바뀌었을 수 있어 고치지 않았습니다. 아래 목록의 새 번호표로 골라 주세요.'
    )
  }
  const selected = explicit ? matches.filter((m) => m.selected) : matches
  const overlap = selected.some(
    ({ group, at }, i) =>
      i > 0 && selected[i - 1].group === group && selected[i - 1].at + before.length > at
  )
  if ((explicit ? selected.length !== places.length : total !== 1) || overlap) {
    return retry(
      'choose',
      '고칠 자리를 하나씩 짚을 수 없어 그대로 두었습니다. 아래 목록에서 같은 일의 번호표를 모두 골라 주세요. 구별이 어려울 때만 물으세요.'
    )
  }
  if (protectedLabel(selected, labels, request, before, after)) {
    return {
      status: 'unchanged',
      notice: '표의 제목 칸이에요. 빈칸은 fills에 칸 번호를 넣어 채워 주세요.'
    }
  }
  const orders = new Set(selected.map((m) => m.order))
  const changes = new Map()
  const notices = new Set()
  for (const [section, items] of Map.groupBy(selected, (m) => m.section)) {
    changes.set(
      items[0].group.para.name,
      replaceSection(section, items, notices, { before, after, issued })
    )
  }
  updatePreview(archive, changes, before, after, orders, total)
  return {
    status: 'changed',
    before,
    after,
    ...(selected.length === 1 ? selected[0].info : {}),
    changedCount: selected.length,
    unchangedCount: total - selected.length,
    changedLocations: selected.map(location),
    unchangedLocations: matches.filter((m) => !orders.has(m.order)).map(location),
    notice: [...notices].join('\n') || undefined,
    bytes: archive.replace(changes)
  }
}
