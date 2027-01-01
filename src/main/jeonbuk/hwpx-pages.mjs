/** Where pages turn: headings, tables and sentences that belong together stay on one page. */
export const unitsPerPixel = 75
export const standardRow = 2900

export function bodyBox(doc) {
  const page = JSON.parse(doc.getPageDef(0))
  return {
    left: page.marginLeft + page.marginGutter,
    right: page.width - page.marginRight,
    height: page.height - page.marginTop - page.marginBottom - page.marginHeader - page.marginFooter
  }
}
// A header repeated on the next page comes back twice; keep each cell once.
export function tableCells(doc, args) {
  const cells = new Map()
  for (const cell of JSON.parse(doc.getTableCellBboxes(...args))) {
    if (!cells.has(cell.cellIdx)) {
      cells.set(cell.cellIdx, cell)
    }
  }
  return [...cells.values()]
}

const maxGap = 0.25
const minGap = 0.04
const fits = (layout) => !layout.left && !layout.excess && !layout.shortfall

/** Keep a section whole when possible. Only then try a page turn immediately before its table. */
export function keepTogether(Reader, bytes, pairs, polished = false) {
  if (!polished) {
    return pairs.length ? settle(Reader, bytes, pairs).bytes : bytes
  }
  const sections = pairs.filter((pair) => pair.section)
  const tables = pairs.filter((pair) => pair.table)
  let best
  const possible = []
  for (const spacing of [160, 150, 145, 140, 135]) {
    const prepared = spacing === 160 ? bytes : closerLines(Reader, bytes, spacing, tables)
    const found = settle(Reader, prepared, pairs, sections, spacing)
    if (found.canSeparate) {
      possible.push({ prepared, spacing })
    }
    if (!best || prefer(found, best)) {
      best = found
    }
    if (fits(best)) {
      break
    }
  }
  // A wider setting that left a large gap can still fit by moving just the table.
  for (const { prepared, spacing } of possible) {
    if (fits(best) && best.spacing === 160) {
      break
    }
    const found = settle(Reader, prepared, pairs, sections, spacing, true)
    if (prefer(found, best)) {
      best = found
    }
    if (fits(found) && found.pages <= best.pages) {
      break
    }
  }
  return best.bytes
}

function prefer(found, best) {
  if (found.left !== best.left) {
    return found.left < best.left
  }
  if (!!found.shortfall !== !!best.shortfall) {
    return !found.shortfall
  }
  if (found.pages !== best.pages) {
    return found.pages < best.pages
  }
  const difference = found.shortfall + found.excess - (best.shortfall + best.excess)
  if (fits(found) && fits(best) && found.spacing !== best.spacing) {
    return found.spacing > best.spacing
  }
  return difference ? difference < 0 : found.moves < best.moves
}

/** Move from the top down, since every move shifts what comes after it. */
function settle(Reader, bytes, pairs, sections, spacing, separate = false) {
  const preview = new Reader(bytes)
  try {
    const page = (p) => JSON.parse(preview.getPageOfPosition(0, p)).page
    const breakBefore = (p, pageBreakBefore) =>
      preview.applyParaFormat(0, p, JSON.stringify({ pageBreakBefore }))
    const { height } = bodyBox(preview)
    let changed = false
    let moves = 0
    let apart = 0
    let canSeparate = false
    let done = 1
    const lines = (end) => {
      if (!sections || end <= done) {
        return
      }
      const { moved, left } = keepLines(preview, breakBefore, sections, done, end)
      done = end
      moves += moved
      apart += left
      changed ||= moved > 0
    }
    for (const { start, next, small, whole, list, section } of pairs) {
      lines(start)
      if (section) {
        const last = lastPageOf(preview, next)
        if (placeOf(preview, start).pageIndex === last) {
          continue
        }
        if (roomForExplanation(preview, start, next)) {
          canSeparate = true
          if (separate) {
            breakBefore(next.paraIdx, true)
            changed = true
            moves++
            continue
          }
        }
        const { moved, left } = keepSection(
          preview,
          start,
          () => lastPageOf(preview, next),
          breakBefore
        )
        moves += moved
        apart += left
        changed ||= moved > 0
        continue
      }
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
        if (split && tall <= height * (whole ? 1 : 1 / 3)) {
          const count = preview.pageCount()
          breakBefore(start, true)
          if (!whole && preview.pageCount() > count) {
            breakBefore(start, false)
          } else {
            changed = true
          }
        } else if (split && whole) {
          apart++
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
    lines(preview.getParagraphCount(0))
    let output = changed ? preview.exportHwpx() : bytes
    const pages = preview.pageCount()
    const printed = sections ? printedPages(preview) : []
    let gaps = printed.map((page) => page.gap)
    if (!apart && (gaps.some((gap) => gap < minGap) || gaps.length > 1)) {
      const adjusted = fitSpacing(Reader, preview, printed, spacing)
      if (adjusted) {
        output = adjusted.bytes
        gaps = adjusted.gaps
        spacing = adjusted.spacing
      }
    }
    const excess = gaps.reduce((sum, gap, i) => {
      const limit = i === gaps.length - 1 ? 2 / 3 : maxGap
      return sum + Math.max(0, gap - limit)
    }, 0)
    return {
      bytes: output,
      moves,
      left: apart,
      pages,
      spacing,
      canSeparate,
      shortfall: gaps.reduce((sum, gap) => sum + Math.max(0, minGap - gap), 0),
      excess: gaps.length > 1 ? excess : 0
    }
  } finally {
    preview.free()
  }
}

// Use a single spacing throughout. The fullest page limits how far all the lines can open up.
function fitSpacing(Reader, doc, pages, current) {
  const height = bodyBox(doc).height / unitsPerPixel
  let spacing = 160
  for (const [i, { start, lines, gap }] of pages.entries()) {
    if (start === undefined || pages[i - 1]?.paras.has(start)) {
      return
    }
    if (!lines.size) {
      continue
    }
    const total = [...lines.values()].reduce((sum, h) => sum + h, 0)
    spacing = Math.min(spacing, current + Math.floor(((gap - minGap) * height * 100) / total))
  }
  spacing = Math.max(135, spacing)
  if (spacing === current) {
    return
  }
  doc.beginBatch()
  for (const [i, { start, paras }] of pages.entries()) {
    if (i) {
      doc.applyParaFormat(0, start, JSON.stringify({ pageBreakBefore: true }))
    }
    for (const p of paras) {
      doc.applyParaFormat(0, p, JSON.stringify({ lineSpacing: spacing }))
    }
  }
  doc.endBatch()
  const bytes = doc.exportHwpx()
  const saved = new Reader(bytes)
  try {
    if (saved.pageCount() === pages.length) {
      const after = printedPages(saved)
      if (
        after.every(
          ({ start, gap }, i) => start === pages[i].start && gap >= Math.min(minGap, pages[i].gap)
        )
      ) {
        return { bytes, spacing, gaps: after.map((page) => page.gap) }
      }
    }
  } finally {
    saved.free()
  }
}

const lengthOf = (doc, p) => doc.getParagraphLength(0, p)
const placeOf = (doc, p, at = 0) => JSON.parse(doc.getCursorRect(0, p, at))

const lastPageOf = (doc, { paraIdx, controlIdx }) =>
  Math.max(...JSON.parse(doc.getTableCellBboxes(0, paraIdx, controlIdx)).map((c) => c.pageIndex))

// Reopen before deciding page breaks. The saved HWPX can paginate differently in rhwp.
function closerLines(Reader, bytes, spacing, tables) {
  const doc = new Reader(bytes)
  try {
    setSpacing(doc, spacing, tables)
    return doc.exportHwpx()
  } finally {
    doc.free()
  }
}

function setSpacing(doc, lineSpacing, tables) {
  // Otherwise every paragraph lays the whole document out again.
  doc.beginBatch()
  for (let p = 0; p < doc.getParagraphCount(0); p++) {
    const text = lengthOf(doc, p)
    let spacingBefore
    if (lineSpacing <= 140) {
      const props = JSON.parse(doc.getParaPropertiesAt(0, p))
      if (!text && props.lineSpacing === 70) {
        doc.applyParaFormat(0, p, JSON.stringify({ lineSpacing: 40 }))
      }
      if (text && props.keepWithNext && props.spacingBefore > 0) {
        spacingBefore = 700
      }
    }
    if (text) {
      doc.applyParaFormat(0, p, JSON.stringify({ lineSpacing, spacingBefore }))
    }
  }
  if (lineSpacing <= 140) {
    for (const { next } of tables) {
      const args = [0, next.paraIdx, next.controlIdx]
      doc.setTableProperties(...args, JSON.stringify({ paddingTop: 240, paddingBottom: 240 }))
      for (const { cellIdx } of tableCells(doc, args)) {
        const { height } = JSON.parse(doc.getCellProperties(...args, cellIdx))
        if (height === standardRow) {
          doc.setCellProperties(...args, cellIdx, JSON.stringify({ height: 2000 }))
        }
      }
    }
  }
  doc.endBatch()
}

function roomForExplanation(doc, start, next) {
  const from = placeOf(doc, start)
  const { marginTop, marginHeader } = JSON.parse(doc.getPageDef(0))
  const used = from.y * unitsPerPixel - marginTop - marginHeader
  if (used >= bodyBox(doc).height * (1 - maxGap)) {
    return false
  }
  let lines = 0
  for (let p = start; p < next.paraIdx; p++) {
    const length = lengthOf(doc, p)
    if (!length || placeOf(doc, p, length).pageIndex !== from.pageIndex) {
      return false
    }
    if (!JSON.parse(doc.getParaPropertiesAt(0, p)).keepWithNext) {
      lines += placeOf(doc, p, 1).y === placeOf(doc, p, length).y ? 1 : 2
    }
  }
  return lines >= 2
}

/**
 * Takes the words that explain a table to the next page with it, and a last line after the table.
 * Tells whether that was needed, and whether it still stands apart because too much would be empty.
 */
function keepSection(doc, start, lastPage, breakBefore) {
  const from = placeOf(doc, start)
  if (from.pageIndex === lastPage()) {
    return { moved: 0, left: 0 }
  }
  const { marginTop, marginHeader } = JSON.parse(doc.getPageDef(0))
  const used = from.y * unitsPerPixel - marginTop - marginHeader
  // A large gap is preferable to leaving a heading with just one line. Never empty a page.
  if (used > bodyBox(doc).height * 0.02) {
    breakBefore(start, true)
    if (placeOf(doc, start).pageIndex === lastPage()) {
      return { moved: 1, left: 0 }
    }
    breakBefore(start, false)
  }
  return { moved: 0, left: 1 }
}

/**
 * The lines of a paragraph as they are drawn, with their page and the letter they end at. A file
 * that was just opened answers getLineInfo with one line, so the letters' places are used.
 */
export function linesOf(doc, p) {
  const length = lengthOf(doc, p)
  // Where a line turns, the place before its first letter is still the end of the line above.
  const after = (letter) => placeOf(doc, p, letter + 1)
  const lines = []
  for (let from = 0; from < length;) {
    const { pageIndex, y } = after(from)
    let [low, high] = [from, length - 1]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      const place = after(middle)
      if (place.pageIndex === pageIndex && place.y === y) {
        low = middle
      } else {
        high = middle - 1
      }
    }
    lines.push({ page: pageIndex, from, end: low + 1 })
    from = low + 1
  }
  return lines
}
const linePages = (doc, p) => linesOf(doc, p).map(({ page }) => page)

function printedPages(doc, first = 0) {
  const { marginTop, marginHeader } = JSON.parse(doc.getPageDef(0))
  const { height } = bodyBox(doc)
  const pages = Array.from({ length: doc.pageCount() - first }, () => ({
    bottom: 0,
    lines: new Map(),
    paras: new Set()
  }))
  for (const [i, page] of pages.entries()) {
    for (const { text, y, h, parentParaIdx, paraIdx } of JSON.parse(
      doc.getPageTextLayout(first + i)
    ).runs) {
      if (text.trim()) {
        page.bottom = Math.max(page.bottom, y + h)
        page.start ??= parentParaIdx ?? paraIdx
        if (parentParaIdx === undefined) {
          page.lines.set(y, h)
          page.paras.add(paraIdx)
        }
      }
    }
  }
  for (const { section, para, control } of JSON.parse(doc.getControlCodes('["표"]'))) {
    for (const { pageIndex, y, h } of JSON.parse(doc.getTableCellBboxes(section, para, control))) {
      if (pageIndex >= first) {
        const page = pages[pageIndex - first]
        page.bottom = Math.max(page.bottom, y + h)
      }
    }
  }
  for (const page of pages) {
    page.gap = Math.min(
      1,
      Math.max(0, 1 - (page.bottom * unitsPerPixel - marginTop - marginHeader) / height)
    )
  }
  return pages
}

/** Fraction of each printable page below its last visible line or table edge. */
export function bottomGaps(doc, first = 0) {
  return printedPages(doc, first).map((page) => page.gap)
}

export function shortLastPage(doc) {
  const last = doc.pageCount() - 1
  return last > 0 && bottomGaps(doc, last)[0] >= 2 / 3
}

/** No page begins or ends with one line of a paragraph, or holds only the last line of a section. */
function keepLines(doc, breakBefore, sections, from, end) {
  const props = (p) => JSON.parse(doc.getParaPropertiesAt(0, p))
  const isText = (p) => p > 0 && p < doc.getParagraphCount(0) && lengthOf(doc, p) > 0
  const isHeading = (p) => props(p).keepWithNext
  const total = { moved: 0, left: 0 }
  const moved = new Set()
  const move = (p) => {
    const start = isText(p - 1) && isHeading(p - 1) ? p - 1 : p
    const ok = start > 0 && !moved.has(start) && linesOf(doc, p).length <= 8
    if (ok) {
      moved.add(start)
      breakBefore(start, true)
    }
    total[ok ? 'moved' : 'left']++
  }
  for (let p = from; p < end; p++) {
    if (!isText(p) || isHeading(p)) {
      continue
    }
    const first = placeOf(doc, p, 1)
    const endOfParagraph = placeOf(doc, p, lengthOf(doc, p))
    if (first.pageIndex === endOfParagraph.pageIndex && first.y !== endOfParagraph.y) {
      continue
    }
    const pages =
      first.pageIndex === endOfParagraph.pageIndex ? [first.pageIndex] : linePages(doc, p)
    const over = pages.filter((page) => page > pages[0]).length
    // Keep short paragraphs intact when fixing page boundaries.
    if (over && (pages.length <= 8 || over === 1 || pages.length - over === 1)) {
      move(p)
      continue
    }
    const last = !isText(p + 1) || isHeading(p + 1)
    if (pages.length > 1 || !last) {
      continue
    }
    if (isText(p - 1)) {
      if (!isHeading(p - 1) && placeOf(doc, p - 1, lengthOf(doc, p - 1)).pageIndex < pages[0]) {
        move(p - 1)
      }
      continue
    }
    const above = sections.findLast(({ next }) => next.paraIdx < p)
    if (above && p - above.next.paraIdx <= 2 && lastPageOf(doc, above.next) < pages[0]) {
      const kept = keepSection(doc, above.start, () => linePages(doc, p)[0], breakBefore)
      total.moved += kept.moved
      total.left += kept.left
    }
  }
  return total
}
