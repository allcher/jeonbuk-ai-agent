import sax from 'sax'

export function headingStyles(archive) {
  const fonts = new Map()
  const titles = new Set()
  const file = 'Contents/header.xml'
  if (archive.has(file)) {
    const xml = archive.read(file).toString('utf8')
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      throw new Error('한글 문서의 글자 모양을 확인할 수 없습니다.')
    }
    const parser = sax.parser(true, { xmlns: true, strictEntities: true })
    let font
    parser.onopentag = ({ local, attributes: a }) => {
      if (local === 'charPr') {
        font = { height: Number(a.height?.value), bold: false }
        fonts.set(a.id?.value, font)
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
      if (name.split(':').at(-1) === 'charPr') {
        font = undefined
      }
    }
    parser.write(xml).close()
  }
  return { fonts, titles }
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

export function labelLines(groups) {
  const heights = new Map()
  for (const { para, line, text } of groups) {
    if (para.cell) {
      para.cell.text = (para.cell.text + text).slice(0, 60)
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
