import { loadReader } from './documents.mjs'
import { accent, drawLead, drawNumbers, drawPhoto } from './hwpx-cards.mjs'
import { columnFloors, emptyCell, pageLayout, prepareDraft } from './hwpx-draft.mjs'
import { defaultFont } from './hwpx-fonts.mjs'
const kinds = new Set(['title', 'heading', 'paragraph', 'number', 'check', 'signature'])
function requireBlock(ok, message) {
  if (!ok) {
    throw new Error(message)
  }
}
const textIn =
  (fontName) =>
  (fontSize, bold = false, textColor = '#000000') =>
    JSON.stringify({ fontName, fontSize, bold, textColor })
const boxed = new Set(['table', 'lead', 'numbers'])
const para = (
  alignment,
  pageBreakBefore = false,
  spacingBefore = 0,
  spacingAfter = 0,
  marginRight = 0,
  keepWithNext = false,
  lineSpacing = 160
) =>
  JSON.stringify({
    alignment,
    lineSpacing,
    pageBreakBefore,
    spacingBefore,
    spacingAfter,
    marginRight,
    keepWithNext,
    keepLines: keepWithNext,
    // Lines end between words, so 17명 never becomes 17 and 명.
    koreanBreakUnit: 0
  })
const unitsPerPixel = 75
// Millimetres of the border widths 0 to 15 in a Hangul file.
const lineWidths = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5]
const fraction = /(?<![\d/])(\d{1,3})\/([1-9]\d{0,2})(?![\d/])/g

function fractionText(value, equations, para, cell) {
  let removed = 0
  return value.replace(fraction, (text, top, bottom, offset) => {
    equations.push({ para, cell, offset: offset - removed, script: `{${top}} over {${bottom}}` })
    removed += text.length
    return ''
  })
}

function insertFractions(doc, equations) {
  const last = doc.getParagraphCount(0) - 1
  for (const { para, cell, offset, script } of equations.toReversed()) {
    if (!cell) {
      doc.insertEquation(0, para, offset, script, 1150, 0)
      continue
    }
    // rhwp inserts equations in body paragraphs only. Its internal clipboard also supports cells.
    const { controlIdx } = JSON.parse(doc.insertEquation(0, last, 0, script, 1100, 0))
    doc.copyControl(0, last, '[]', controlIdx)
    doc.deleteEquationControl(0, last, controlIdx)
    doc.pasteInternalInCell(0, para, ...cell, offset)
    doc.clearClipboard()
  }
  requireBlock(
    JSON.parse(doc.getControlCodes('["수식"]')).length === equations.length,
    '분수를 모두 넣지 못해 문서를 저장하지 않았습니다.'
  )
}

function bodyBox(doc) {
  const page = JSON.parse(doc.getPageDef(0))
  return {
    left: page.marginLeft + page.marginGutter,
    right: page.width - page.marginRight,
    height: page.height - page.marginTop - page.marginBottom - page.marginHeader - page.marginFooter
  }
}

function table(doc, p, block, worksheet, equations, font) {
  const data = [block.headers, ...block.rows]
  const columns = block.headers.length
  const narrow = block.headers.map(
    (label, col) =>
      /^(순번|수량|시각|번호|수|시간|차시|단위|연번|날짜)$/.test(label.trim()) &&
      block.rows.every((row) => row[col].length <= 8)
  )
  const weights = block.headers.map((_, col) =>
    narrow[col] ? 4 : Math.min(24, Math.max(9, ...data.map((row) => row[col].length)))
  )
  const floor = columnFloors(block, worksheet)
  const body = bodyBox(doc)
  const width = body.right - body.left
  const available = width - floor.reduce((a, b) => a + b, 0)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const colWidths = weights.map((w, i) => Math.floor(floor[i] + (available * w) / total))
  colWidths[columns - 1] += width - colWidths.reduce((sum, w) => sum + w, 0)
  const { paraIdx, controlIdx } = JSON.parse(
    doc.createTableEx(
      JSON.stringify({
        sectionIdx: 0,
        paraIdx: p,
        charOffset: 0,
        rowCount: data.length,
        colCount: columns,
        treatAsChar: false,
        colWidths,
        rowHeights: data.map((row, i) =>
          Math.max(
            i && worksheet && row.some(emptyCell) ? 6804 : 2900,
            ...row.map((value) =>
              value
                .split(/\r?\n/)
                .reduce(
                  (height, line) =>
                    height + (block.fractions === true && fraction.test(line) ? 4050 : 1750),
                  950
                )
            )
          )
        )
      })
    )
  )
  const args = [0, paraIdx, controlIdx]
  doc.setTableProperties(
    ...args,
    // The border sits inside the outer margin, so any side margin pulls it off the text edges.
    JSON.stringify({
      pageBreak: 1,
      repeatHeader: true,
      paddingTop: 460,
      paddingBottom: 460,
      outerLeft: 0,
      outerRight: 0
    })
  )
  for (const [row, values] of data.entries()) {
    for (const [col, value] of values.entries()) {
      const cell = row * columns + col
      if (!row) {
        doc.setCellProperties(
          ...args,
          cell,
          JSON.stringify({ fillType: 'solid', fillColor: '#e8e8e8', isHeader: true })
        )
      }
      const lines = value.split(/\r?\n/)
      for (const [line, source] of lines.entries()) {
        const content =
          block.fractions === true
            ? fractionText(source, equations, paraIdx, [controlIdx, cell, line])
            : source
        if (content) {
          doc.insertTextInCell(...args, cell, line, 0, content)
        }
        const length = doc.getCellParagraphLength(...args, cell, line)
        if (length) {
          doc.applyCharFormatInCell(...args, cell, line, 0, length, font(1100, !row))
        }
        doc.applyParaFormatInCell(
          ...args,
          cell,
          line,
          para(!row || narrow[col] ? 'center' : 'left')
        )
        if (line + 1 < lines.length) {
          doc.splitParagraphInCell(...args, cell, line, length)
        }
      }
    }
  }
  return { paraIdx, controlIdx, firstBodyCell: columns }
}
// A header repeated on the next page comes back twice; keep each cell once.
function tableCells(doc, args) {
  const cells = new Map()
  for (const cell of JSON.parse(doc.getTableCellBboxes(...args))) {
    if (!cells.has(cell.cellIdx)) {
      cells.set(cell.cellIdx, cell)
    }
  }
  return [...cells.values()]
}
function keepTogether(Reader, bytes, pairs) {
  if (!pairs.length) {
    return bytes
  }
  // The saved HWPX can paginate differently in rhwp even with keepWithNext.
  const preview = new Reader(bytes)
  try {
    const page = (p) => JSON.parse(preview.getPageOfPosition(0, p)).page
    const breakBefore = (p, pageBreakBefore) =>
      preview.applyParaFormat(0, p, JSON.stringify({ pageBreakBefore }))
    const { height } = bodyBox(preview)
    let changed = false
    for (const { start, next, small, whole, list } of pairs) {
      if (list) {
        // Worth a gap at the foot of the page, but not another page.
        const count = preview.pageCount()
        if (page(start) < page(next)) {
          breakBefore(start, true)
          if (preview.pageCount() > count) {
            breakBefore(start, false)
          } else {
            changed = true
          }
        }
        continue
      }
      if (small) {
        // pageBreak: 0 would do this in Hangul, but rhwp then draws the table past the page edge.
        const cells = tableCells(preview, [0, next.paraIdx, next.controlIdx])
        const rows = cells.filter((cell) => cell.col === 0)
        const tall = rows.reduce((sum, cell) => sum + cell.h, 0) * unitsPerPixel
        const split = rows.some((cell) => cell.pageIndex !== rows[0].pageIndex)
        if (split && tall <= height * (whole ? 0.6 : 1 / 3)) {
          const count = preview.pageCount()
          breakBefore(start, true)
          if (!whole && preview.pageCount() > count) {
            breakBefore(start, false)
          } else {
            changed = true
          }
        }
        continue
      }
      const contentPage =
        typeof next === 'number'
          ? page(next)
          : JSON.parse(
              preview.getCursorRectInCell(
                0,
                next.paraIdx,
                next.controlIdx,
                next.firstBodyCell,
                0,
                0
              )
            ).pageIndex
      if (page(start) < contentPage) {
        breakBefore(start, true)
        changed = true
      }
    }
    return changed ? preview.exportHwpx() : bytes
  } finally {
    preview.free()
  }
}
function compose(doc, blocks, worksheet, { font: name = defaultFont, photo } = {}) {
  doc.createBlankDocument()
  const equations = []
  const { compact, page } = pageLayout(blocks, worksheet)
  doc.setPageDef(0, JSON.stringify(page))
  let p = 0
  let number = 0
  let nextPage = false
  const pairs = []
  const heads = []
  let listStart = 0
  const font = textIn(name)
  const polished = blocks.some((block) => block.type === 'lead')
  const colour = polished ? accent : undefined
  let start
  for (const [index, block] of blocks.entries()) {
    const { type } = block
    if (type === 'pageBreak') {
      nextPage = true
      start = undefined
      continue
    }
    if (type !== 'number') {
      number = 0
    }
    const title = type === 'title'
    const heading = type === 'heading'
    const align = title || type === 'photo' ? 'center' : type === 'signature' ? 'right' : 'left'
    const signature = type === 'signature'
    const previous = blocks[index - 1]?.type
    const separated = previous === 'blank' || boxed.has(previous) || nextPage
    const answer =
      worksheet && type === 'paragraph' && blocks[index + 1]?.type === 'blank'
        ? blocks[index + 1].lines
        : 0
    if (boxed.has(previous) && (kinds.has(type) || type === 'photo')) {
      doc.applyParaFormat(0, p, para('left'))
      p = JSON.parse(doc.splitParagraph(0, p, 0)).paraIdx
    }
    doc.applyParaFormat(
      0,
      p,
      para(
        align,
        nextPage,
        separated ? 0 : signature ? 3800 : heading ? (compact ? 1000 : 1700) : 0,
        title ? (compact ? 1100 : 1800) : 0,
        signature ? 850 : 0,
        title || heading || type === 'photo' || answer > 0,
        compact ? 140 : 160
      )
    )
    nextPage = false
    if (type === 'blank') {
      for (let n = 0; n < block.lines; n++) {
        const writing = worksheet && previous === 'paragraph'
        doc.applyParaFormat(
          0,
          p,
          writing
            ? para('left', false, 0, 0, 0, n + 1 < block.lines, compact ? 130 : 145)
            : para('left')
        )
        if (n + 1 < block.lines || index < blocks.length - 1) {
          p = JSON.parse(doc.splitParagraph(0, p, 0)).paraIdx
        }
      }
      continue
    }
    if (block.replyStart) {
      pairs.push({ start: p, next: p + 5 })
    }
    if (title || heading || answer) {
      start ??= p
    }
    if (polished && type === 'number') {
      // A short list stays whole, together with the heading or the one line that opens it.
      if (previous !== 'number') {
        const opener = blocks[index - 1]
        const near = heads.at(-1)
        listStart =
          near === p - 1 || (near === p - 2 && previous === 'paragraph' && opener.text.length < 60)
            ? near
            : p
      }
      if (blocks[index + 1]?.type !== 'number' && number > 0 && number < 5 && listStart > 0) {
        pairs.push({ start: listStart, next: p, list: true })
      }
    }
    if (heading) {
      heads.push(p)
    }
    const { left, right } = bodyBox(doc)
    const draw = {
      table: () => table(doc, p, block, worksheet, equations, font),
      lead: () => drawLead(doc, p, block.text, right - left, font),
      numbers: () => drawNumbers(doc, p, block, right - left, font)
    }[type]
    const next = draw ? draw() : type === 'photo' ? p + 1 : p + answer
    if (draw && (start ?? p) > 0) {
      pairs.push({ start: start ?? p, next, small: true, whole: polished })
    }
    if (type === 'photo' && start === undefined && p > 0) {
      pairs.push({ start: p, next })
    }
    if (start !== undefined && !title && !heading) {
      if (start > 0) {
        pairs.push({ start, next })
      }
      start = undefined
    }
    if (draw) {
      p = doc.getParagraphCount(0) - 1
      continue
    }
    if (type === 'photo') {
      // A picture counts as no text, so the line for its caption has to be there first.
      const caption = JSON.parse(doc.splitParagraph(0, p, 0)).paraIdx
      drawPhoto(doc, p, photo(block.name), block.text, bodyBox(doc))
      p = caption
      doc.applyParaFormat(0, p, para('center', false, 0, 800))
    }
    const prefix = type === 'number' ? `${String(++number)}. ` : type === 'check' ? '□ ' : ''
    const suffix = type === 'signature' ? '  __________________ (서명)' : ''
    const text = prefix + block.text + suffix
    const content = block.fractions === true ? fractionText(text, equations, p) : text
    if (content) {
      doc.insertText(0, p, 0, content)
    }
    const length = doc.getParagraphLength(0, p)
    if (length) {
      doc.applyCharFormat(
        0,
        p,
        0,
        length,
        type === 'photo'
          ? font(1000)
          : font(
              title ? (polished ? 2000 : 1800) : heading ? 1350 : 1150,
              title || heading,
              title || heading ? colour : undefined
            )
      )
    }
    if (index < blocks.length - 1) {
      p = JSON.parse(doc.splitParagraph(0, p, length)).paraIdx
    }
  }
  if (equations.length) {
    insertFractions(doc, equations)
  }
  return pairs
}
/** `options.font` names one of the document fonts; `options.photo` reads a picture by its name. */
export function makeHwpx(blocks, worksheet = false, name = '', options = {}) {
  const { blocks: formatted, sheet } = prepareDraft(blocks, worksheet, name)
  const Reader = loadReader()
  const doc = Reader.createEmpty()
  try {
    const pairs = compose(doc, formatted, sheet, options)
    const bytes = keepTogether(Reader, doc.exportHwpx(), pairs)
    if (bytes.length <= 4 * 1024 * 1024) {
      return Buffer.from(bytes)
    }
  } catch (error) {
    if (/^(?:분수를 모두|옆으로|사진을 읽)|폴더에 없습니다\.$/.test(error?.message ?? '')) {
      throw error
    }
    throw new Error('한글 문서를 만들지 못했습니다. 문단이나 표를 나누어 주세요.')
  } finally {
    doc.free()
  }
  throw new Error('한글 문서가 4MB를 넘습니다. 여러 파일로 나누어 주세요.')
}
// Reports only what was measured in the saved file, so the bot has no reason to measure it again.
export function tableReport(bytes) {
  let doc
  try {
    const Reader = loadReader()
    doc = new Reader(bytes)
    const { left, right } = bodyBox(doc)
    const tables = JSON.parse(doc.getControlCodes('["표"]'))
    // Half of a border lies outside its cell. The thinnest one in use puts 0.06mm there.
    const outside = ({ type, width }) => (type ? ((lineWidths[width] ?? 5) / 2) * (96 / 25.4) : 0)
    const near = (pixels, units) => Math.abs(pixels - units / unitsPerPixel) < 0.4
    const wrong = tables.filter(({ section, para, control }) => {
      const args = [section, para, control]
      const cells = tableCells(doc, args)
      const { tableWidth } = JSON.parse(doc.getTableProperties(...args))
      const { rowCount } = JSON.parse(doc.getTableDimensions(...args))
      const rows = Array(rowCount).fill(0)
      const edges = { left: [], right: [] }
      for (const { cellIdx, row, x, w } of cells) {
        const { width, borderLeft, borderRight } = JSON.parse(
          doc.getCellProperties(...args, cellIdx)
        )
        rows[row] += width
        edges.left.push(x - outside(borderLeft))
        edges.right.push(x + w + outside(borderRight))
      }
      return !(
        near(Math.min(...edges.left), left) &&
        near(Math.max(...edges.right), right) &&
        rows.every((sum) => sum === tableWidth)
      )
    }).length
    if (!tables.length) {
      return ''
    }
    return wrong
      ? ` 표 ${tables.length}개 가운데 ${wrong}개는 본문과 좌우 끝이 다름(프로그램이 확인).`
      : ` 표 ${tables.length}개, 본문과 좌우 끝 맞음(프로그램이 확인).`
  } catch {
    return ' 표의 좌우 끝은 재지 못했습니다.'
  } finally {
    doc?.free()
  }
}
export function renderHangul(bytes, index) {
  let doc
  try {
    const Reader = loadReader()
    doc = new Reader(bytes)
    const count = doc.pageCount()
    requireBlock(Number.isInteger(index) && index >= 0 && index < count, '쪽 번호를 확인해 주세요.')
    // rhwp emits private glyphs 1…9, 0 that a browser without the Hangul equation font cannot show.
    const svg = doc
      .renderPageSvg(index)
      .replace(
        /font-family="HyhwpEQ">([\ue034-\ue03d])<\/text>/g,
        (_, digit) => `font-family="serif">${(digit.charCodeAt(0) - 0xe033) % 10}</text>`
      )
    requireBlock(svg.length < 8 * 1024 * 1024, '쪽 그림이 너무 큽니다. 문서를 나누어 주세요.')
    return {
      index,
      count,
      image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
    }
  } catch (error) {
    if (error?.message?.startsWith('쪽 ')) {
      throw error
    }
    throw new Error('한글 문서를 열 수 없습니다. 암호나 손상 여부를 확인해 주세요.')
  } finally {
    doc?.free()
  }
}
