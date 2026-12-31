import { loadReader } from './documents.mjs'

import { printable } from './print-fields.mjs'
const kinds = new Set(['title', 'heading', 'paragraph', 'number', 'check', 'signature'])
function requireBlock(ok, message) {
  if (!ok) {
    throw new Error(message)
  }
}
function validate(blocks) {
  requireBlock(
    Array.isArray(blocks) && blocks.length > 0 && blocks.length <= 120,
    '문서 조각은 1개부터 120개까지 넣어 주세요.'
  )
  let total = 0
  let cells = 0
  let tables = 0
  function text(value, cell = false) {
    requireBlock(
      typeof value === 'string' &&
        (cell || value.trim()) &&
        value.isWellFormed() &&
        !/[\p{Cc}\uFFFE\uFFFF]/u.test(cell ? value.replace(/\r?\n/g, '') : value),
      '문단은 한 줄씩 넣고 표 칸에는 줄바꿈 외의 제어 문자를 넣지 마세요.'
    )
    requireBlock(
      value.length <= (cell ? 500 : 3000),
      cell ? '표 한 칸은 500자 이내로 줄여 주세요.' : '문단 하나는 3,000자 이내로 나누어 주세요.'
    )
    if (cell) {
      requireBlock(value.split(/\r?\n/).length <= 12, '표 한 칸은 12줄 이내로 나누어 주세요.')
    }
    total += value.length
    requireBlock(total <= 20000, '문서 전체는 20,000자 이내로 나누어 주세요.')
  }
  for (const [index, block] of blocks.entries()) {
    if (block?.type === 'table') {
      const { headers, rows } = block
      tables++
      requireBlock(
        tables <= 10 &&
          Array.isArray(headers) &&
          headers.length >= 1 &&
          headers.length <= 8 &&
          Array.isArray(rows) &&
          rows.length >= 1 &&
          rows.length <= 50,
        '표는 문서에 10개까지, 표마다 1~8열과 머리 행을 뺀 1~50행으로 넣어 주세요.'
      )
      cells += (rows.length + 1) * headers.length
      requireBlock(cells <= 400, '표의 전체 칸 수는 400개 이내로 줄여 주세요.')
      for (const row of [headers, ...rows]) {
        requireBlock(
          Array.isArray(row) && row.length === headers.length,
          '표의 모든 행을 머리 행과 같은 칸 수로 맞춰 주세요.'
        )
        for (const value of row) {
          text(value, true)
        }
      }
      requireBlock(
        headers.some((value) => value.trim()),
        '표 머리 행의 이름을 넣어 주세요.'
      )
    } else if (block?.type === 'blank') {
      requireBlock(
        Number.isInteger(block.lines) && block.lines >= 1 && block.lines <= 10,
        '빈 줄은 한 번에 1줄부터 10줄까지 넣어 주세요.'
      )
    } else if (block?.type === 'pageBreak') {
      requireBlock(
        index > 0 && index < blocks.length - 1 && blocks[index - 1]?.type !== 'pageBreak',
        '쪽 나눔은 내용과 내용 사이에 하나만 넣어 주세요.'
      )
    } else {
      requireBlock(
        block?.type === 'reply' || kinds.has(block?.type),
        '지원하는 문서 조각인지 확인해 주세요.'
      )
      text(block.text)
    }
  }
  requireBlock(total > 0, '문서 내용을 한 줄 이상 입력해 주세요.')
}
const font = (size, bold = false) => JSON.stringify({ fontName: '맑은 고딕', fontSize: size, bold })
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
    keepLines: keepWithNext
  })
const unitsPerPixel = 75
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

function table(doc, p, block, worksheet, equations) {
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
  const empty = (value) => /^[\s_()]*$/.test(value)
  const answer = block.headers.map((_, i) => worksheet && block.rows.some((r) => empty(r[i])))
  const floor = answer.map((a) => (a ? 14200 : 3500))
  const body = bodyBox(doc)
  const width = body.right - body.left
  const available = width - floor.reduce((a, b) => a + b, 0)
  requireBlock(
    available >= 0,
    '표에 손으로 쓸 자리가 부족합니다. 답칸을 세 열 이하로 나누거나 질문을 표 밖에 두세요.'
  )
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
            i && worksheet && row.some(empty) ? 6804 : 2900,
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
    for (const { start, next, small } of pairs) {
      if (small) {
        // pageBreak: 0 would do this in Hangul, but rhwp then draws the table past the page edge.
        const cells = tableCells(preview, [0, next.paraIdx, next.controlIdx])
        const rows = cells.filter((cell) => cell.col === 0)
        const tall = rows.reduce((sum, cell) => sum + cell.h, 0) * unitsPerPixel
        const split = rows.some((cell) => cell.pageIndex !== rows[0].pageIndex)
        if (split && tall <= height / 3) {
          const count = preview.pageCount()
          breakBefore(start, true)
          if (preview.pageCount() > count) {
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
function compose(doc, blocks, worksheet) {
  doc.createBlankDocument()
  const equations = []
  const compact = worksheet && !blocks.some((b) => b.type === 'pageBreak')
  doc.setPageDef(
    0,
    JSON.stringify({
      width: 59528,
      height: 84186,
      marginLeft: compact ? 4252 : 5669,
      marginRight: compact ? 4252 : 5669,
      marginTop: compact ? 3402 : 5669,
      marginBottom: compact ? 3402 : 4252,
      marginHeader: compact ? 0 : 2835,
      marginFooter: compact ? 0 : 2835
    })
  )
  let p = 0
  let number = 0
  let nextPage = false
  const pairs = []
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
    const align = title ? 'center' : type === 'signature' ? 'right' : 'left'
    const signature = type === 'signature'
    const previous = blocks[index - 1]?.type
    const separated = previous === 'blank' || previous === 'table' || nextPage
    const answer =
      worksheet && type === 'paragraph' && blocks[index + 1]?.type === 'blank'
        ? blocks[index + 1].lines
        : 0
    if (previous === 'table' && kinds.has(type)) {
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
        title || heading || answer > 0,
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
    const next = type === 'table' ? table(doc, p, block, worksheet, equations) : p + answer
    if (type === 'table' && (start ?? p) > 0) {
      pairs.push({ start: start ?? p, next, small: true })
    }
    if (start !== undefined && !title && !heading) {
      if (start > 0) {
        pairs.push({ start, next })
      }
      start = undefined
    }
    if (type === 'table') {
      p = doc.getParagraphCount(0) - 1
      continue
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
        font(title ? 1800 : heading ? 1350 : 1150, title || heading)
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
export function makeHwpx(blocks, worksheet = false, name = '') {
  validate(blocks)
  const sheet =
    worksheet || blocks.some((b) => b.type === 'title' && /활동지|학습지|문제지/.test(b.text))
  const formatted = printable(blocks, sheet, name)
  validate(formatted)
  const Reader = loadReader()
  const doc = Reader.createEmpty()
  try {
    const pairs = compose(doc, formatted, sheet)
    const bytes = keepTogether(Reader, doc.exportHwpx(), pairs)
    if (bytes.length <= 4 * 1024 * 1024) {
      return Buffer.from(bytes)
    }
  } catch (error) {
    if (error?.message?.startsWith('표에 손으로') || error?.message?.startsWith('분수를 모두')) {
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
    const near = (pixels, units) => Math.abs(pixels - units / unitsPerPixel) < 0.15
    const wrong = tables.filter(({ section, para, control }) => {
      const args = [section, para, control]
      const cells = tableCells(doc, args)
      const { tableWidth } = JSON.parse(doc.getTableProperties(...args))
      const { rowCount } = JSON.parse(doc.getTableDimensions(...args))
      const rows = Array(rowCount).fill(0)
      for (const { cellIdx, row } of cells) {
        rows[row] += JSON.parse(doc.getCellProperties(...args, cellIdx)).width
      }
      return !(
        near(Math.min(...cells.map((cell) => cell.x)), left) &&
        near(Math.max(...cells.map((cell) => cell.x + cell.w)), right) &&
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
