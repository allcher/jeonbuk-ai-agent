/** Where pages turn: headings, tables and sentences that belong together stay on one page. */
export const unitsPerPixel = 75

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

/**
 * Keeps together what belongs together. A polished report first tries slightly closer lines:
 * that shows less than a gap at the foot of a page or one line left over on the next.
 */
export function keepTogether(Reader, bytes, pairs, polished = false) {
  if (!polished) {
    return pairs.length ? settle(Reader, bytes, pairs).bytes : bytes
  }
  let best
  for (const spacing of [160, 150, 145]) {
    const found = settle(Reader, bytes, pairs, spacing)
    if (!best || found.moves < best.moves) {
      best = found
    }
    if (!best.moves) {
      break
    }
  }
  return best.bytes
}

/**
 * Moves what has to stay together, from the top down, since every move shifts what comes after it.
 * Counts what it cost: a move leaves a gap, and what still stands apart weighs twice as much.
 */
function settle(Reader, bytes, pairs, spacing) {
  // The saved HWPX can paginate differently in rhwp even with keepWithNext.
  const preview = new Reader(bytes)
  try {
    const page = (p) => JSON.parse(preview.getPageOfPosition(0, p)).page
    const breakBefore = (p, pageBreakBefore) =>
      preview.applyParaFormat(0, p, JSON.stringify({ pageBreakBefore }))
    const { height } = bodyBox(preview)
    let changed = spacing !== undefined && spacing !== 160
    let moves = 0
    if (changed) {
      setSpacing(preview, spacing)
    }
    const sections = pairs.filter((pair) => pair.section)
    let done = 1
    const lines = (end) => {
      if (spacing === undefined || end <= done) {
        return
      }
      const { moved, left } = keepLines(preview, breakBefore, sections, done, end)
      done = end
      moves += moved + left * 2
      changed ||= moved > 0
    }
    for (const { start, next, small, whole, list, section } of pairs) {
      lines(start)
      if (section) {
        const { moved, left } = keepSection(
          preview,
          start,
          () => lastPageOf(preview, next),
          breakBefore
        )
        moves += moved + left * 2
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
    lines(preview.getParagraphCount(0))
    moves += spacing !== undefined && endsInScraps(preview) ? 1 : 0
    return { bytes: changed ? preview.exportHwpx() : bytes, moves }
  } finally {
    preview.free()
  }
}

const lengthOf = (doc, p) => doc.getParagraphLength(0, p)
const placeOf = (doc, p, at = 0) => JSON.parse(doc.getCursorRect(0, p, at))

const lastPageOf = (doc, { paraIdx, controlIdx }) =>
  Math.max(...JSON.parse(doc.getTableCellBboxes(0, paraIdx, controlIdx)).map((c) => c.pageIndex))

function setSpacing(doc, lineSpacing) {
  // Otherwise every paragraph lays the whole document out again.
  doc.beginBatch()
  for (let p = 0; p < doc.getParagraphCount(0); p++) {
    if (lengthOf(doc, p)) {
      doc.applyParaFormat(0, p, JSON.stringify({ lineSpacing }))
    }
  }
  doc.endBatch()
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
  if (used >= bodyBox(doc).height * 0.4) {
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

const fewLines = 5
/** Whether the last page holds only a few lines, such as a heading and three lines. */
function endsInScraps(doc) {
  const last = doc.pageCount() - 1
  let lines = 0
  for (let p = doc.getParagraphCount(0) - 1; last > 0 && p > 0 && lines <= fewLines; p--) {
    if (!lengthOf(doc, p)) {
      // A table or picture, or the empty line under it.
      return false
    }
    const pages = linePages(doc, p)
    lines += pages.filter((page) => page === last).length
    if (pages[0] < last) {
      return lines > 0 && lines <= fewLines
    }
  }
  return false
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
    const pages = linePages(doc, p)
    const over = pages.filter((page) => page > pages[0]).length
    if (over && (over === 1 || pages.length - over === 1)) {
      move(p)
      continue
    }
    const last = !isText(p + 1) || isHeading(p + 1)
    if (pages.length > 1 || !last) {
      continue
    }
    if (isText(p - 1)) {
      if (!isHeading(p - 1) && linePages(doc, p - 1).at(-1) < pages[0]) {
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
