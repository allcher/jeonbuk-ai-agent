import sax from 'sax'
import { hwpxArchive } from './hwpx-zip.mjs'

const preview = 'Preview/PrvText.txt'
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

function readSection(bytes, name) {
  const xml = bytes.toString('utf8')
  if (!Buffer.from(xml).equals(bytes) || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error(badXml)
  }
  const parser = sax.parser(true, { xmlns: true, strictEntities: true })
  const stack = []
  const groups = []
  let group
  function fragment(start, end, para) {
    if (end <= start) {
      return
    }
    const raw = xml.slice(start, end)
    if (raw.includes('<')) {
      throw new Error(badXml)
    }
    const text = plain(raw)
    if (!group || group.para !== para) {
      group = { para, line: para.line, text: '', pieces: [] }
      groups.push(group)
    }
    group.pieces.push({ raw, start, at: group.text.length, end: group.text.length + text.length })
    group.text += text
  }
  parser.onopentag = (tag) => {
    const parent = stack.at(-1)
    const start = parser.startTagPosition - 1
    if (parent?.textAt !== undefined) {
      fragment(parent.textAt, start, parent.para)
    }
    const local = tag.local
    const frame = {
      local,
      start,
      para: parent?.para,
      table: parent?.table ?? false,
      row: local === 'tr' ? start : parent?.row,
      header: parent?.header ?? false
    }
    if (local === 'tbl') {
      frame.table = true
    }
    if (local === 'header') {
      frame.header = true
    }
    if (local === 'p') {
      frame.para = { name, line: start, inTable: frame.table, row: frame.row, header: frame.header }
    } else if (local === 'lineBreak' && frame.para) {
      frame.para.line = start
    }
    if (local === 't' && parent?.local === 'run' && frame.para && !tag.isSelfClosing) {
      frame.textAt = parser.position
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
    if (frame.textAt !== undefined) {
      fragment(frame.textAt, parser.startTagPosition - 1, frame.para)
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
  return { xml, groups }
}

function validText(value, empty = false) {
  if (
    typeof value !== 'string' ||
    (!empty && !value.trim()) ||
    value.length > 2000 ||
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
    ...(neighbor(left) && (row || at < 45) ? { previousLine: left.text.slice(-32) } : {}),
    ...(neighbor(right) && (row || text.length - end < 45)
      ? { nextLine: right.text.slice(0, 32) }
      : {})
  }
}

function find(archive, word, requested) {
  validText(word)
  const matches = []
  let total = 0
  let lineCount = 0
  for (const name of archive.sections) {
    const section = readSection(archive.read(name), name)
    const foundLines = new Set()
    const first = matches.length
    for (const [index, group] of section.groups.entries()) {
      let from = 0
      while (from < group.text.length) {
        const at = group.text.indexOf(word, from)
        if (at === -1) {
          break
        }
        total++
        foundLines.add(group.line)
        if (matches.length < 100 || total === requested) {
          const { inTable, header } = group.para
          matches.push({
            group,
            at,
            section,
            index,
            info: { occurrence: total, inTable, header }
          })
        }
        from = at + word.length
      }
    }
    for (const { index, at, info } of matches.slice(first)) {
      Object.assign(info, nearby(section.groups, index, at, word.length, foundLines))
    }
    lineCount += foundLines.size
  }
  return { matches, total, lineCount }
}

export function findHwpx(input, word) {
  const { matches, total, lineCount } = find(hwpxArchive(input), word)
  return { total, lineCount, matches: matches.map((match) => match.info) }
}

function replaceText({ group, at, section }, before, after) {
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
  // Hangul recalculates line positions only when this paragraph's cached layout is absent.
  if (group.para.lines) {
    edits.push({ ...group.para.lines, value: '' })
  }
  let body = section.xml
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    body = body.slice(0, edit.start) + edit.value + body.slice(edit.end)
  }
  return Buffer.from(body)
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
function updatePreview(archive, changes, before, after, occurrence, total) {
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
    const lines = []
    for (const name of archive.sections) {
      const groups = readSection(changes.get(name) ?? archive.read(name), name).groups
      for (const { text, para } of groups) {
        if (!para.header) {
          lines.push(text)
        }
      }
    }
    const bom = text.startsWith('\ufeff') ? '\ufeff' : ''
    changes.set(
      preview,
      Buffer.from(bom + Array.from(lines.join('\r\n')).slice(0, 1023).join(''), encoding)
    )
    return
  }
  parts.splice(occurrence - 1, 2, parts[occurrence - 1] + after + parts[occurrence])
  changes.set(preview, Buffer.from(parts.join(before), encoding))
}

export function editHwpx(input, { before, after, occurrence }) {
  validText(before)
  validText(after, true)
  if (before === after) {
    throw new Error('고치기 전과 후의 글이 같습니다.')
  }
  const archive = hwpxArchive(input)
  const { matches, total, lineCount } = find(archive, before, occurrence)
  if (!total) {
    return {
      status: 'missing',
      total,
      lineCount,
      notice: '같은 글을 찾지 못했습니다. 원본은 그대로 두었습니다.'
    }
  }
  if (
    (total > 1 && occurrence === undefined) ||
    (occurrence !== undefined &&
      (!Number.isInteger(occurrence) || occurrence < 1 || occurrence > total))
  ) {
    return {
      status: 'choose',
      total,
      lineCount,
      matches: matches.map((m) => m.info),
      notice: '고칠 곳을 골라 주세요. 원본은 그대로 두었습니다.'
    }
  }
  const selected = matches.find((match) => match.info.occurrence === (occurrence ?? 1))
  const { at, group, info } = selected
  const next = group.text.slice(0, at) + after + group.text.slice(at + before.length)
  const notice = weekdayNotice(next, at, at + after.length)
  const name = group.para.name
  const nextSection = replaceText(selected, before, after)
  const checked = readSection(nextSection, name)
  const expected = selected.section.groups.map((g) => (g === group ? next : g.text)).join('')
  if (checked.groups.map((g) => g.text).join('') !== expected) {
    throw new Error(badXml)
  }
  const changes = new Map([[name, nextSection]])
  updatePreview(archive, changes, before, after, info.occurrence, total)
  return { status: 'changed', before, after, ...info, notice, bytes: archive.replace(changes) }
}
