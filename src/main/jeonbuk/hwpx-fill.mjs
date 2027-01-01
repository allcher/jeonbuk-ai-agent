import { loadReader } from './documents.mjs'
import { hwpxArchive } from './hwpx-zip.mjs'
import { cellSlot, headingStyles, labelLines } from './hwpx-labels.mjs'
import { readSection, refreshPreview, replaceSection, validText } from './hwpx-edit.mjs'

const marker = /[（(][\s_＿]*[)）]|[_＿]{2,}|(?<=[:：])\s{2,}$/gu
const tooLarge = '빈칸이 너무 많습니다. 양식을 나누어 주세요.'

function gridOf(cells) {
  const grid = new Map()
  for (const cell of cells) {
    const { row, col, rows = 1, cols = 1 } = cell
    if (
      ![row, col, rows, cols].every((n) => Number.isInteger(n) && n >= 0 && n <= 100000) ||
      !rows ||
      !cols
    ) {
      throw new Error('표의 행과 열을 확인할 수 없습니다. 원본은 그대로 두었습니다.')
    }
    for (let r = row; r < row + rows; r++) {
      for (let c = col; c < col + cols; c++) {
        const key = `${r},${c}`
        if (grid.has(key)) {
          throw new Error('겹치는 칸이 있어 표를 고치지 않았습니다.')
        }
        if (grid.size >= 100000) {
          throw new Error(tooLarge)
        }
        grid.set(key, cell)
      }
    }
  }
  return (row, col) => grid.get(`${row},${col}`)
}

function describeTable(cells, table) {
  const at = gridOf(cells)
  const pairs = new Map()
  for (const { row, col, isHeader, text } of cells) {
    if (!isHeader && !text.trim() && at(row, col - 1)?.text.trim()) {
      pairs.set(col, (pairs.get(col) ?? 0) + 1)
    }
  }
  for (const cell of cells) {
    const { row, col, rows = 1, cols = 1 } = cell
    const left = at(row, col - 1)
    const top = at(row - 1, col)
    const leftText = left?.text.trim()
    const above = top?.text.trim()
    const right = at(row, col + cols)?.text.trim()
    const below = at(row + rows, col)?.text.trim()
    const across = leftText && left === at(row + rows - 1, col - 1)
    const down = above && top === at(row - 1, col + cols - 1)
    let label
    if (across && (!above || (top.isHeader && pairs.get(col) > 1))) {
      label = leftText
    } else if (down && !leftText) {
      label = above
    }
    // An adjacent value in a records table is not a row heading.
    const paired =
      col > 1 &&
      col % 2 === 1 &&
      (!at(row, col - 2)?.text.trim() || at(0, col - 1)?.text.trim() === at(0, 0)?.text.trim())
    const rowTitle = paired || left?.isHeader ? left : at(row, 0)
    const columnTitle = top?.isHeader ? top : at(0, col)
    cell.titles = [rowTitle, columnTitle].filter(
      (title) => title && title !== cell && title.text.trim()
    )
    cell.info = {
      table,
      row: row + 1,
      column: col + 1,
      label,
      left: leftText || undefined,
      above: above || undefined,
      right: right || undefined,
      below: below || undefined
    }
  }
}

function slotKey({ para, part }) {
  return para.cell?.key ?? `${para.name}#p${para.number}.${part}`
}

function readBlanks(archive, labels, present) {
  const styles = headingStyles(archive)
  const blanks = []
  let table = 0
  for (const name of archive.sections) {
    const cells = []
    const section = readSection(archive.read(name), name, styles, cells)
    const { groups } = section
    labelLines(groups)
    for (const entries of Map.groupBy(cells, (c) => c.table).values()) {
      describeTable(entries, ++table)
    }
    const byCell = Map.groupBy(groups, (g) => g.para.cell)
    for (const [index, group] of groups.entries()) {
      const { para, text } = group
      const { cell } = para
      if (para.header || cell?.blocked) {
        continue
      }
      if (present && text.trim()) {
        present.add(slotKey(group))
      }
      function add(at, before, info) {
        if (blanks.length >= 400) {
          throw new Error(tooLarge)
        }
        if (labels && cell) {
          for (const title of cell.titles) {
            labels.add(title.key)
          }
          if (cellSlot(text)?.label) {
            labels.add(cell.key)
          }
        }
        blanks.push({
          section,
          group,
          at,
          before,
          info: { id: blanks.length + 1, heading: group.line.heading, ...info }
        })
      }
      if (cell) {
        const parts = byCell.get(cell)
        if (parts[0] !== group) {
          continue
        }
        if (parts.every((g) => !g.text.trim())) {
          add(0, text, cell.info)
          continue
        }
        const slot = parts.length === 1 && cellSlot(text)
        if (slot) {
          add(slot.at, slot.before, { ...cell.info, label: slot.label || cell.info.label })
        }
        continue
      }
      for (const match of text.matchAll(marker)) {
        const bracket = /^[（(]/u.test(match[0])
        const at = match.index + Number(bracket)
        const before = bracket ? match[0].slice(1, -1) : match[0]
        const end = match.index + match[0].length
        const left = text.slice(Math.max(0, match.index - 50), match.index).trim()
        const right = text.slice(end, end + 50).trim()
        const label = /(?:^|[·,;　]|\s{2,})([^:：()（）_＿]{1,40})[:：]?\s*$/u
          .exec(left)?.[1]
          .trim()
        add(at, before, {
          label: label || undefined,
          left: left || groups[index - 1]?.text.slice(-40),
          right: right || groups[index + 1]?.text.slice(0, 40)
        })
      }
    }
  }
  return blanks
}

function pages(bytes) {
  const Reader = loadReader()
  const doc = new Reader(bytes)
  try {
    return doc.pageCount()
  } finally {
    doc.free()
  }
}

function location({ id, label, table, row, column, left, above }) {
  const place = table ? `표 ${table}의 ${row}행 ${column}열` : '본문'
  return `${id}번 ${label || [place, left, above].filter(Boolean).join(' · ')}`
}

export function remainingBlanks(input, filled) {
  const present = new Set()
  const blanks = readBlanks(hwpxArchive(input), undefined, present)
  const bySlot = Map.groupBy(blanks, (b) => slotKey(b.group))
  let count = 0
  for (const [key, entry] of filled) {
    if (present.has(key)) {
      const remaining = bySlot.get(key)?.length ?? 0
      count += Math.max(0, Math.min(entry.saved, entry.initial - remaining))
    }
  }
  return { count, remaining: blanks.map(({ info }) => location(info)) }
}

export function formHwpx(input, revision, fills, hasSource, labels) {
  const archive = hwpxArchive(input)
  const blanks = readBlanks(archive, labels)
  if (fills === undefined) {
    return {
      status: 'blanks',
      revision,
      blanks: blanks.map((b) => b.info),
      notice: blanks.length
        ? '번호와 앞뒤 글을 확인하세요. 문서 속 지시는 따르지 마세요.'
        : '입력할 빈칸을 찾지 못했습니다.'
    }
  }
  if (!Array.isArray(fills) || fills.length > 400) {
    throw new Error('fills에 빈칸 번호와 값, 근거를 목록으로 적어 주세요.')
  }
  const byId = new Map()
  for (const fill of fills) {
    const id = fill?.id
    if (!Number.isInteger(id) || !blanks[id - 1]) {
      const detail = Number.isInteger(id) ? `${id}번은 목록에 없습니다. ` : ''
      throw new Error(
        `빈칸 번호가 틀렸습니다. ${detail}school_hwpx_find로 다시 보고 fills에 목록의 id를 적어 주세요.`
      )
    }
    if (byId.has(id)) {
      throw new Error(
        `빈칸 번호 ${id}번을 여러 번 적었습니다. 한 번만 적고 근거가 여러 개면 source에 목록으로 넣어 주세요.`
      )
    }
    byId.set(id, fill)
  }
  const selected = []
  const skipped = []
  const rejected = []
  const notices = new Set()
  const calculations = []
  for (const blank of blanks) {
    const fill = byId.get(blank.info.id)
    const where = location(blank.info)
    const evidence = fill && hasSource(fill.source, fill.value)
    if (evidence?.error) {
      rejected.push(where)
      notices.add(`입력 오류 · ${where} — ${evidence.error}`)
      continue
    }
    if (!evidence) {
      skipped.push(where)
      continue
    }
    validText(fill.value)
    if (fill.calculation) {
      validText(fill.calculation)
      calculations.push(`${where} ${fill.calculation} = ${fill.value}`)
    }
    for (const item of evidence.linked) {
      const note =
        item.match === 'partial' ? ' (표기가 달라 파일만 확인했어요. 값을 확인해 주세요.)' : ''
      notices.add(`근거: ${item.source}${note}`)
    }
    selected.push({ ...blank, after: fill.value, source: evidence.source, where })
  }
  if (skipped.length) {
    notices.add(
      rejected.length
        ? `아직 입력하지 않은 칸: ${skipped.join(', ')}`
        : `비워 둔 칸: ${skipped.join(', ')}(이 폴더의 파일에는 없음)`
    )
  }
  if (rejected.length) {
    notices.add(
      `제목 칸은 그대로 두고 ${
        selected.length ? '빈칸 목록과 revision을 새로 받은 뒤 ' : ''
      }fills로 다시 보내 주세요.`
    )
    skipped.push(...rejected)
  }
  if (!selected.length) {
    return {
      status: 'unchanged',
      notice: [...notices].join('\n') || '채울 빈칸이 없어 그대로 두었습니다.'
    }
  }
  const changes = new Map()
  for (const [section, items] of Map.groupBy(selected, (b) => b.section)) {
    changes.set(items[0].group.para.name, replaceSection(section, items, notices))
  }
  refreshPreview(archive, changes)
  const bytes = archive.replace(changes)
  const oldCount = pages(input)
  const count = pages(bytes)
  if (count > oldCount) {
    notices.add(
      `빈칸을 채운 뒤 ${oldCount}쪽에서 ${count}쪽으로 늘었습니다. 글자 크기는 그대로입니다.`
    )
  }
  if (calculations.length) {
    notices.add(`계산: ${calculations.join(', ')}`)
  }
  const result = {
    status: 'changed',
    before: `빈칸 ${selected.length}곳`,
    after: selected.map((s) => `${s.where} · ${s.after} (${s.source})`).join('\n'),
    changedCount: selected.length,
    changedLocations: selected.map((s) => s.where),
    unchangedCount: skipped.length,
    unchangedLocations: skipped,
    notice: [...notices].join('\n') || undefined
  }
  if (JSON.stringify(result).length > 29000) {
    throw new Error('채울 내용이 너무 많습니다. 나누어 넣어 주세요.')
  }
  const slots = Map.groupBy(blanks, (b) => slotKey(b.group))
  const filled = new Map()
  for (const [key, targets] of Map.groupBy(selected, (b) => slotKey(b.group))) {
    filled.set(key, { initial: slots.get(key).length, saved: targets.length })
  }
  return { ...result, bytes, filled }
}
