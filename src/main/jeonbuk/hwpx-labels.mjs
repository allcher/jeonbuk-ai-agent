import sax from 'sax'

export function headingStyles(archive) {
  const fonts = new Map()
  const titles = new Set()
  const grey = new Set()
  const header = {}
  const file = 'Contents/header.xml'
  if (archive.has(file)) {
    const xml = archive.read(file).toString('utf8')
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      throw new Error('한글 문서의 글자 모양을 확인할 수 없습니다.')
    }
    const parser = sax.parser(true, { xmlns: true, strictEntities: true })
    let font, border
    parser.onopentag = ({ local, attributes: a }) => {
      if (local === 'charPr') {
        font = {
          id: a.id?.value,
          start: parser.startTagPosition - 1,
          height: Number(a.height?.value),
          bold: false
        }
        fonts.set(a.id?.value, font)
      } else if (local === 'charProperties') {
        header.start = parser.startTagPosition - 1
        header.xml = xml
      } else if (local === 'borderFill') {
        border = a.id?.value
      } else if (local === 'winBrush' && border) {
        const colour = a.faceColor?.value ?? ''
        if (/^#([\da-f]{2})\1\1$/i.test(colour) && !/^#(?:ffffff|000000)$/i.test(colour)) {
          grey.add(border)
        }
      } else if (local === 'bold' && font) {
        font.bold = true
      } else if (
        local === 'style' &&
        [a.name?.value, a.engName?.value].some((s) =>
          /^(?:제목|표제|개요|heading|title|outline)\s*\d*$/i.test(s)
        )
      ) {
        titles.add(a.id?.value)
      }
    }
    parser.onclosetag = (name) => {
      const local = name.split(':').at(-1)
      if (local === 'charPr') {
        font.xml = xml.slice(font.start, parser.position)
        font = undefined
      } else if (local === 'charProperties') {
        header.end = parser.startTagPosition - 1
      } else if (local === 'borderFill') {
        border = undefined
      }
    }
    parser.write(xml).close()
  }
  return { fonts, titles, grey, header }
}

export function positionCell(cell, a) {
  cell.row = Number(a.rowAddr?.value)
  cell.col = Number(a.colAddr?.value)
  if (cell.col === 0) {
    cell.table.first.set(cell.row, cell)
  }
  if (cell.row === 0) {
    cell.table.top.set(cell.col, cell)
  }
}

export function tableCell(frame, a, key, cells, styles) {
  const cell = { table: frame.table, text: '', contents: '', key }
  if (cells) {
    cell.blocked = frame.header || /^(1|true)$/.test(a.protect?.value)
    cell.isHeader = /^(1|true)$/.test(a.header?.value)
    cell.grey = styles?.grey.has(a.borderFillIDRef?.value)
    cells.push(cell)
  }
  return cell
}

const marker =
  /^(?:(?:\d{1,3}|[가나다라마바사아자차카타파하])[.)]|\((?:\d{1,3}|[가나다라마바사아자차카타파하])\)|[①-⑳])\s*(?=\S)/

function isHeading(line, bodyHeight) {
  const text = line.text.trim()
  if (!text || text.length > 60 || /[:：]|\d+[./]\s*\d+[./]|\d+월\s*\d+일/.test(text)) {
    return false
  }
  return line.title || line.bold || (bodyHeight && line.height > bodyHeight) || marker.test(text)
}

export function cellSlot(text) {
  const start = text.search(/[:：]/u) + 1
  const label = start ? text.slice(0, start - 1).trim() : undefined
  const suffix = text.slice(start)
  const token = suffix.trim()
  if (!token) {
    return { label, at: start, before: suffix }
  }
  if (!/^(?:[_＿]{2,}|[（(][\s_＿]*[)）])$/u.test(token)) {
    return
  }
  const bracket = /^[（(]/u.test(token)
  return {
    label,
    at: text.lastIndexOf(token) + Number(bracket),
    before: bracket ? token.slice(1, -1) : token
  }
}

const normalized = (text) => text.normalize('NFC').trim().replace(/\s+/gu, ' ')
const quotes = new Map(['“”', '‘’', '""', "''", '「」', '『』'].map((pair) => [pair[0], pair[1]]))

function namesChange(asked, before, after) {
  const from = normalized(before)
  const to = normalized(after)
  if (!from || !to) {
    return false
  }
  for (let at = asked.indexOf(from); at >= 0; at = asked.indexOf(from, at + 1)) {
    const end = at + from.length
    const quote = quotes.get(asked[at - 1])
    if (quote ? asked[end] !== quote : /[\p{L}\p{N}]/u.test(asked[at - 1] ?? '')) {
      continue
    }
    const rest = asked.slice(end + Number(Boolean(quote))).trimStart()
    const connector = /^(?:(?:이?라는|이?란)?\s*(?:제목|글|말)\s*)?[을를]\s*/u.exec(rest)
    if (!connector && !quote) {
      continue
    }
    const next = rest.slice(connector?.[0].length ?? 0)
    const close = quotes.get(next[0])
    const target = close ? `${next[0]}${to}${close}` : to
    if (next.startsWith(target) && /^\s*으?로(?=$|[\s,.!?。])/u.test(next.slice(target.length))) {
      return true
    }
  }
  return false
}

export function protectedLabel(selected, labels, request, before, after) {
  if (!labels?.size) {
    return false
  }
  const targets = selected.filter(({ group }) => labels.has(group.para.cell?.key))
  const asked = normalized(request)
  if (!targets.length || namesChange(asked, before, after)) {
    return false
  }
  // A short replacement may implement an explicitly requested change to the whole label.
  for (const [cell, edits] of Map.groupBy(targets, (item) => item.group.para.cell)) {
    let changed = cell.contents
    for (const { group, at } of edits.toReversed()) {
      const start = group.cellOffset + at
      changed = changed.slice(0, start) + after + changed.slice(start + before.length)
    }
    if (!namesChange(asked, cell.contents, changed)) {
      return true
    }
  }
  return false
}

export function labelLines(groups) {
  const heights = new Map()
  for (const group of groups) {
    const { para, line, text } = group
    if (para.cell) {
      group.cellOffset = para.cell.contents.length
      if (text.trim()) {
        para.cell.font ??= group.pieces.find((piece) => piece.raw.trim())?.run?.font
      }
      para.cell.contents += text
      para.cell.text = para.cell.contents.slice(0, 60)
    } else if (!para.header && !line.title && !line.bold && line.height) {
      heights.set(line.height, (heights.get(line.height) ?? 0) + text.length)
    }
  }
  const bodyHeight = [...heights].sort((a, b) => b[1] - a[1])[0]?.[0]
  let heading
  let previous
  for (const { para, line } of groups) {
    if (para.header || line === previous) {
      continue
    }
    previous = line
    if (!para.inTable && isHeading(line, bodyHeight)) {
      heading = line.text.trim()
    } else {
      line.heading = heading
    }
  }
}

export function location({ info, order }) {
  const { heading, rowLabel, columnLabel, header, inTable } = info
  const area = header ? '머리말' : inTable ? '표' : '본문'
  return [`${order}번 ${area}`, heading, rowLabel, columnLabel].filter(Boolean).join(' · ')
}

export function labelsFor({ para, line }) {
  const labels = {}
  if (line.heading) {
    labels.heading = line.heading
  }
  const cell = para.cell
  if (cell) {
    const { table, row, col } = cell
    const first = table.first.get(row)
    const top = table.top.get(col)
    if (first && first !== cell && first.text.trim()) {
      labels.rowLabel = first.text.trim()
    }
    if (top && top !== cell && top.text.trim()) {
      labels.columnLabel = top.text.trim()
    }
  }
  return labels
}
