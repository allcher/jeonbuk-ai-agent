/** The coloured parts at the top of a polished document: one line, one big number, and bars. */
export const accent = '#1f4e9e'
export const paleAccent = '#e6edf8'
const pale = '#f1f2f4'
const before = '#b4bac2'
const edge = '#8a929c'
const width = { name: 9000, value: 9000 }
const gap = 900
// Differences are only shown for units that can be subtracted; "3위 → 1위" cannot.
const countable =
  /^(?:명|개|번|회|차시|점|권|쪽|분|초|시간|일|주|%|℃|도|cm|mm|m|km|kg|g|mL|L|원|건|팀|곳|가지|모둠|문항|문제|장|대)$/

const say = (value) => value.toLocaleString('ko-KR', { maximumFractionDigits: 6 })
const none = { type: 0, width: 0, color: '#000000' }
const noBorders = { borderLeft: none, borderRight: none, borderTop: none, borderBottom: none }
const flat = { applyInnerMargin: true, paddingLeft: 0, paddingRight: 0, paddingTop: 0 }

/** 1학기 and 2학기, 3월 and 7월 or 2025년 and 2026년: the same count of time, one later. */
const inOrder = ([a, b]) => {
  const moment = /(\d+)\s*(학년도|학기|차시|주차|차|월|년|주|회)(?!\S)/u
  const [from, to] = [moment.exec(a.name), moment.exec(b.name)]
  return Boolean(
    from &&
    to &&
    a.name.replace(from[1], '') === b.name.replace(to[1], '') &&
    Number(from[1]) < Number(to[1])
  )
}
/** Two moments that say themselves which came first, such as 수업 전 and 수업 뒤. */
export const isBeforeAfter = ([a, b]) =>
  /전$|처음|사전|^앞|지난|작년/.test(a.name) && /[뒤후]$|나중|사후|이번|지금|올해/.test(b.name)
/** Only two moments in time read as one number turning into the other. */
export const isChange = (bars) => bars.length === 2 && (isBeforeAfter(bars) || inOrder(bars))

/** The words a number block puts on the page, for reading and for comparing with the original. */
export function numberTexts({ text, bars, unit = '', total, note }) {
  const mark = note ? `(${note})` : ''
  const amount = (value) => [`${say(value)}${unit}`, mark]
  const parts = []
  if (isChange(bars)) {
    const difference = Number((bars[1].value - bars[0].value).toPrecision(12))
    if (countable.test(unit)) {
      parts.push(
        difference
          ? `${say(Math.abs(difference))}${unit === '%' ? '%p' : unit}${mark} ${difference > 0 ? '늘어남' : '줄어듦'}`
          : '그대로임'
      )
    }
  }
  if (total !== undefined) {
    parts.push(`전체 ${say(total)}${unit}${mark}`)
  }
  return {
    label: text,
    big: isChange(bars) ? bars.map((bar) => amount(bar.value)) : [],
    under: parts.join(' · '),
    bars: bars.map((bar) => ({ name: bar.name, amount: amount(bar.value) }))
  }
}

function fillCell(doc, args, cell, paragraphs, alignment) {
  for (const [line, { runs, spacing = 130 }] of paragraphs.entries()) {
    let at = 0
    for (const [text, format] of runs) {
      if (text) {
        doc.insertTextInCell(...args, cell, line, at, text)
        doc.applyCharFormatInCell(...args, cell, line, at, at + text.length, format)
        at += text.length
      }
    }
    doc.applyParaFormatInCell(
      ...args,
      cell,
      line,
      JSON.stringify({ alignment, lineSpacing: spacing, koreanBreakUnit: 0 })
    )
    if (line + 1 < paragraphs.length) {
      doc.splitParagraphInCell(...args, cell, line, at)
    }
  }
}

function create(doc, p, rowHeights, colWidths) {
  const { paraIdx, controlIdx } = JSON.parse(
    doc.createTableEx(
      JSON.stringify({
        sectionIdx: 0,
        paraIdx: p,
        charOffset: 0,
        rowCount: rowHeights.length,
        colCount: colWidths.length,
        treatAsChar: false,
        colWidths,
        rowHeights
      })
    )
  )
  const args = [0, paraIdx, controlIdx]
  doc.setTableProperties(
    ...args,
    JSON.stringify({ pageBreak: 1, repeatHeader: false, outerLeft: 0, outerRight: 0 })
  )
  return args
}

const cellAt = (doc, args, row, col) => {
  const { cellCount } = JSON.parse(doc.getTableDimensions(...args))
  for (let cell = 0; cell < cellCount; cell++) {
    const info = JSON.parse(doc.getCellInfo(...args, cell))
    if (info.row === row && info.col === col) {
      return cell
    }
  }
}

export function drawLead(doc, p, text, total, char) {
  // The bar is a cell of its own: a thick border would stand half outside the text edge.
  const bar = 560
  const args = create(doc, p, [3400], [bar, total - bar])
  doc.setCellProperties(
    ...args,
    0,
    JSON.stringify({
      ...noBorders,
      ...flat,
      paddingBottom: 0,
      fillType: 'solid',
      fillColor: accent
    })
  )
  fillCell(doc, args, 0, [{ runs: [[' ', char(100, false)]], spacing: 100 }], 'left')
  doc.setCellProperties(
    ...args,
    1,
    JSON.stringify({
      ...noBorders,
      fillType: 'solid',
      fillColor: pale,
      applyInnerMargin: true,
      paddingLeft: 820,
      paddingRight: 700,
      paddingTop: 600,
      paddingBottom: 600
    })
  )
  fillCell(doc, args, 1, [{ runs: [[text, char(1300, true)]], spacing: 140 }], 'left')
  return { paraIdx: args[1], controlIdx: args[2], firstBodyCell: 1 }
}

/** Bars are table cells cut at each value, so their lengths are the numbers and not a guess. */
export function drawNumbers(doc, p, block, total, char) {
  const { bars } = block
  const texts = numberTexts(block)
  const area = total - width.name - width.value
  const most = block.total ?? Math.max(...bars.map((bar) => bar.value))
  const cut = (value) => (most ? Math.round((area * value) / most) : 0)
  const cuts = [...new Set([...bars.map((bar) => cut(bar.value)), area])]
    .filter(Boolean)
    .sort((a, b) => a - b)
  const columns = [width.name, ...cuts.map((at, i) => at - (cuts[i - 1] ?? 0)), width.value]
  const last = columns.length - 1
  const heights = []
  const head = texts.big.length ? 2 : 1
  heights.push(head === 1 && texts.under ? 4200 : 2600)
  if (head === 2) {
    heights.push(6400)
  }
  for (let i = 0; i < bars.length; i++) {
    heights.push(gap, 2300)
  }
  const args = create(doc, p, heights, columns)
  const small = char(100, false)
  for (let row = 0; row < heights.length; row++) {
    const bar = row >= head && (row - head) % 2 ? (row - head - 1) / 2 : undefined
    const spans = []
    if (row < head) {
      spans.push([0, last])
    } else if (bar === undefined) {
      // Whole-width gaps would take the bars' borders across the names and numbers.
      if (last > 2) {
        spans.push([1, last - 1])
      }
    } else {
      const filled = cuts.indexOf(cut(bars[bar].value)) + 1
      if (filled > 1) {
        spans.push([1, filled])
      }
      if (last - 1 > filled + 1) {
        spans.push([filled + 1, last - 1])
      }
    }
    for (const [from, to] of spans) {
      doc.mergeTableCells(...args, row, from, row, to)
    }
  }
  const { cellCount } = JSON.parse(doc.getTableDimensions(...args))
  const place = (row, col, props, paragraphs, alignment) => {
    const cell = cellAt(doc, args, row, col)
    doc.setCellProperties(
      ...args,
      cell,
      JSON.stringify({ ...noBorders, ...flat, paddingBottom: 0, ...props })
    )
    fillCell(doc, args, cell, paragraphs, alignment)
    return cell
  }
  const empty = [{ runs: [[' ', small]], spacing: 100 }]
  const solid = (fillColor) => ({ fillType: 'solid', fillColor })
  place(
    0,
    0,
    { ...solid(pale), paddingTop: 500 },
    [
      { runs: [[texts.label, char(1200, true)]] },
      ...(head === 1 && texts.under ? [{ runs: [[texts.under, char(1050, false)]] }] : [])
    ],
    'center'
  )
  if (head === 2) {
    const [[a, mark], [b]] = texts.big
    const big = char(3000, true, accent)
    const note = char(1200, false)
    place(
      1,
      0,
      { ...solid(pale), paddingBottom: 500 },
      [
        {
          runs: [
            [a, char(3000, true, '#4a5058')],
            [mark, note],
            ['  →  ', big],
            [b, big],
            [mark, note]
          ],
          spacing: 120
        },
        { runs: [[texts.under, char(1200, true)]] }
      ],
      'center'
    )
  }
  const rowOf = (i) => head + i * 2 + 1
  const strong = (i) => !isChange(bars) || i > 0
  for (const [i, bar] of texts.bars.entries()) {
    const row = rowOf(i)
    for (const col of [0, 1, last]) {
      // A new table never starts with rows this low, so the gaps get their height here.
      place(row - 1, col, { height: gap }, empty, 'left')
    }
    place(row, 0, { paddingRight: 700 }, [{ runs: [[bar.name, char(1150, strong(i))]] }], 'right')
    const [amount, mark] = bar.amount
    const runs = [
      [amount, char(1250, true)],
      [mark, char(950, false)]
    ]
    place(row, last, { paddingLeft: 500 }, [{ runs }], 'left')
  }
  // Neighbours share their borders, so the bars come after everything beside them.
  const line = { type: 1, width: 1, color: edge }
  const outline = { borderLeft: line, borderRight: line, borderTop: line, borderBottom: line }
  for (const [i, bar] of bars.entries()) {
    const filled = cuts.indexOf(cut(bar.value)) + 1
    if (filled < last - 1) {
      place(rowOf(i), filled + 1, outline, empty, 'left')
    }
    if (filled) {
      const colour = solid(strong(i) ? accent : before)
      place(rowOf(i), 1, { ...colour, ...outline }, empty, 'left')
    }
  }
  return { paraIdx: args[1], controlIdx: args[2], firstBodyCell: cellCount - 1 }
}

/** A photo keeps its shape and never takes more than a third of the page. */
export function drawPhoto(doc, p, picture, name, body) {
  const most = { width: body.right - body.left, height: body.height / 3 }
  const scale = Math.min(
    (most.width * 0.8) / picture.width,
    most.height / picture.height,
    // 96 dots to the inch, as on the screen it was taken from.
    75
  )
  const [width, height] = [picture.width, picture.height].map((side) => Math.round(side * scale))
  const { paraIdx, controlIdx } = JSON.parse(
    doc.insertPicture(
      0,
      p,
      0,
      '[]',
      picture.bytes,
      width,
      height,
      picture.width,
      picture.height,
      picture.extension,
      name
    )
  )
  // Like a letter in its own line, so it moves with the text around it.
  doc.setPictureProperties(0, paraIdx, controlIdx, JSON.stringify({ treatAsChar: true }))
}
