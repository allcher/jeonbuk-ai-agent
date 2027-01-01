import { posix } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import sax from 'sax'

const limit = 4 * 1024 * 1024
const tooLarge = '엑셀의 표와 글은 압축을 풀었을 때 4MB까지 읽을 수 있습니다. 문서를 나누어 주세요.'
class ExcelError extends Error {}

function expect(ok) {
  if (!ok) {
    throw new ExcelError('엑셀의 시트나 칸 정보를 읽지 못했습니다. 파일을 확인해 주세요.')
  }
}

function xml(data, open, close = () => {}, text = () => {}) {
  expect(data)
  const parser = sax.parser(true, { strictEntities: true })
  const local = (name) => name.slice(name.lastIndexOf(':') + 1)
  parser.onopentag = (tag) => open(local(tag.name), tag.attributes)
  parser.onclosetag = (name) => close(local(name))
  parser.ontext = parser.oncdata = text
  parser.ondoctype = () => expect(false)
  parser.write(strFromU8(data)).close()
}

const yes = (v) => v === '1' || v === 'true'
const flat = (value) =>
  value
    .replace(/_x([\da-f]{4})_/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    .replaceAll('\\', '\\\\')
    .replaceAll('\t', '\\t')
    .replace(/\r\n?|\n|\u2028|\u2029/g, '\\n')

function workbook(bytes) {
  let size = 0
  function extract(wanted) {
    return unzipSync(bytes, {
      filter({ name, originalSize }) {
        if (!wanted(name)) {
          return false
        }
        size += originalSize
        if (size > limit) {
          throw new ExcelError(tooLarge)
        }
        return true
      }
    })
  }
  const meta = extract(
    (name) => name === 'xl/workbook.xml' || name === 'xl/_rels/workbook.xml.rels'
  )
  const rels = new Map()
  let strings = 'xl/sharedStrings.xml'
  let styles = 'xl/styles.xml'
  if (meta['xl/_rels/workbook.xml.rels']) {
    xml(meta['xl/_rels/workbook.xml.rels'], (tag, a) => {
      if (tag !== 'Relationship' || a.TargetMode === 'External') {
        return
      }
      const file = posix.resolve('/xl', a.Target).slice(1)
      const type = a.Type?.split('/').at(-1)
      if (type === 'sharedStrings') {
        strings = file
      } else if (type === 'styles') {
        styles = file
      } else if (!type || type === 'worksheet') {
        rels.set(a.Id, file)
      } else if (type === 'chartsheet') {
        rels.set(a.Id, null)
      }
    })
  }
  const sheets = []
  let epoch1904 = false
  const book = meta['xl/workbook.xml']
  if (book) {
    xml(book, (tag, a) => {
      if (tag === 'workbookPr') {
        epoch1904 = yes(a.date1904)
      }
      if (tag !== 'sheet') {
        return
      }
      const id = a['r:id'] ?? Object.entries(a).find(([k]) => k.endsWith(':id'))?.[1]
      const file = rels.get(id)
      if (file === null) {
        return
      }
      expect(file && a.name)
      sheets.push({ file, name: flat(a.name), hidden: ['hidden', 'veryHidden'].includes(a.state) })
    })
  }
  const names = new Set([strings, styles, ...sheets.map((sheet) => sheet.file)])
  const entries = extract(
    (name) => names.has(name) || (!book && /^xl\/worksheets\/[^/]+\.xml$/.test(name))
  )
  if (!book) {
    for (const file of Object.keys(entries)) {
      if (file.startsWith('xl/worksheets/')) {
        sheets.push({ file, name: posix.basename(file, '.xml') })
      }
    }
  }
  expect(sheets.length)
  return {
    sheets,
    entries,
    strings: entries[strings],
    styles: entries[styles],
    epoch1904,
    legacy: !book
  }
}

// Both shared and inline strings can contain several rich-text runs and phonetic annotations.
function richText() {
  let phonetic = false
  let reading = false
  let value = ''
  return {
    open(tag) {
      if (tag === 'rPh') {
        phonetic = true
      }
      if (tag === 't') {
        reading = !phonetic
      }
    },
    close(tag) {
      if (tag === 'rPh') {
        phonetic = false
      }
      if (tag === 't') {
        reading = false
      }
    },
    append(text) {
      if (reading) {
        value += text
      }
    },
    take() {
      const result = flat(value)
      value = ''
      return result
    }
  }
}

function sharedStrings(data) {
  const values = []
  if (!data) {
    return values
  }
  const rich = richText()
  xml(
    data,
    rich.open,
    (tag) => {
      rich.close(tag)
      if (tag === 'si') {
        values.push(rich.take())
      }
    },
    rich.append
  )
  return values
}

function dateFormat(id, custom) {
  if (custom !== undefined) {
    const code = custom
      .toLowerCase()
      .replace(/"[^"]*"|\\.|[_*].|\[(?![hms]+\])[^\]]*\]/g, '')
      .split(';')[0]
    const time = /[hs]|am\/pm/.test(code)
    const date = /[yd]/.test(code) || (!time && /m/.test(code))
    if (date || time) {
      return { date, time, elapsed: code.match(/\[([hms])\1?\]/)?.[1] }
    }
    return
  }
  if (id === 22) {
    return { date: true, time: true }
  }
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47) || [32, 33, 55, 56].includes(id)) {
    return { time: true, elapsed: id === 46 ? 'h' : undefined }
  }
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) {
    return { date: true }
  }
}

function formats(data) {
  if (!data) {
    return []
  }
  let inCells = false
  const codes = new Map()
  const styles = []
  xml(
    data,
    (tag, a) => {
      if (tag === 'numFmt') {
        codes.set(a.numFmtId, a.formatCode)
      }
      if (tag === 'cellXfs') {
        inCells = true
      }
      if (inCells && tag === 'xf') {
        styles.push(a.numFmtId)
      }
    },
    (tag) => {
      if (tag === 'cellXfs') {
        inCells = false
      }
    }
  )
  return styles.map((id) => dateFormat(Number(id), codes.get(id)))
}

function dateValue(raw, format, epoch1904) {
  const serial = Number(raw)
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958465) {
    return flat(raw)
  }
  let days = Math.floor(serial)
  let seconds = Math.round((serial - days) * 86400)
  if (seconds === 86400 && format.time) {
    days++
    seconds = 0
  }
  const parts = []
  if (format.date) {
    // Excel's 1900 calendar includes the fictitious 29 February.
    const base = epoch1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31)
    const value = new Date(base + (days - (!epoch1904 && days > 60 ? 1 : 0)) * 86400000)
    parts.push(!epoch1904 && days === 60 ? '1900-02-29' : value.toISOString().split('T')[0])
  }
  if (format.time) {
    const total = days * 86400 + seconds
    const pad = (n) => String(n).padStart(2, '0')
    const clock = [
      pad(Math.floor(seconds / 3600)),
      pad(Math.floor(seconds / 60) % 60),
      pad(seconds % 60)
    ]
    if (format.elapsed) {
      const start = 'hms'.indexOf(format.elapsed)
      clock.splice(0, start + 1, pad(Math.floor(total / [3600, 60, 1][start])))
    }
    parts.push(clock.join(':'))
  }
  return parts.join(' ')
}

function numberValue(raw) {
  // Keep integer digits out of floating-point conversion, even beyond Number.MAX_SAFE_INTEGER.
  if (!raw.includes('.') || /^[+-]?\d+\.0+$/.test(raw)) {
    return flat(raw).replace(/\.0+$/, '')
  }
  const n = Number(raw)
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : flat(raw)
}

function display(cell, book) {
  const value = cell.value
  if (cell.type === 'inlineStr') {
    return cell.inline
  }
  if (!value && cell.formula !== undefined) {
    return cell.formula
      ? `[수식 =${flat(cell.formula)} · 저장된 값 없음]`
      : '[수식 · 저장된 값 없음]'
  }
  if (!value) {
    return ''
  }
  if (cell.type === 's') {
    const index = Number(value)
    expect(Number.isSafeInteger(index) && book.shared[index] !== undefined)
    return book.shared[index]
  }
  if (cell.type === 'b') {
    return yes(value) ? 'TRUE' : 'FALSE'
  }
  if (cell.type === 'd') {
    return flat(value).replace('T', ' ')
  }
  if (!cell.type || cell.type === 'n') {
    const format = book.formats[cell.style]
    return format ? dateValue(value, format, book.epoch1904) : numberValue(value)
  }
  return flat(value)
}

function address(ref) {
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(ref)
  expect(match)
  let col = 0
  for (const c of match[1].toUpperCase()) {
    col = col * 26 + c.charCodeAt(0) - 64
  }
  const row = Number(match[2])
  expect(col <= 16384 && row <= 1048576)
  return { col, row }
}

function column(n) {
  let letters = ''
  while (n > 0) {
    n--
    letters = String.fromCharCode(65 + (n % 26)) + letters
    n = Math.floor(n / 26)
  }
  return letters
}

function worksheet(sheet, book, emit) {
  const rows = []
  const merges = []
  const rich = richText()
  let row, cell, field
  let number = 0
  let lastCol = 0
  let width = 0
  let hasCells = false
  const legacy = []
  xml(
    book.entries[sheet.file],
    (tag, a) => {
      if (tag === 'row') {
        number = a.r ? Number(a.r) : number + 1
        expect(Number.isInteger(number) && number > 0 && number <= 1048576)
        row = { number, inferred: !a.r, hidden: yes(a.hidden), cells: [] }
        lastCol = 0
      }
      if (tag === 'c' && row) {
        const pos = a.r ? address(a.r) : { col: lastCol + 1, row: number }
        if (row.inferred && !lastCol) {
          number = row.number = pos.row
        }
        expect(pos.row === number && pos.col <= 16384)
        hasCells = true
        lastCol = pos.col
        cell = { col: lastCol, type: a.t, style: a.s ?? 0, value: '' }
      }
      if (cell && (tag === 'v' || tag === 'f')) {
        field = tag === 'v' ? 'value' : 'formula'
        cell[field] = ''
      }
      if (tag === 'mergeCell') {
        const [start, end] = a.ref.split(':').map(address)
        if (end) {
          merges.push({ start, end })
        }
      }
      rich.open(tag)
    },
    (tag) => {
      rich.close(tag)
      if (tag === 't' && !cell && book.legacy) {
        legacy.push(rich.take())
      }
      if (tag === 'v' || tag === 'f') {
        field = undefined
      }
      if (tag === 'c' && cell) {
        cell.inline = rich.take()
        const value = display(cell, book)
        if (value) {
          row.cells.push({ col: cell.col, value })
          width = Math.max(width, cell.col)
        }
        cell = undefined
      }
      if (tag === 'row' && row) {
        if (row.cells.length) {
          rows.push(row)
        }
        row = undefined
      }
    },
    (text) => {
      if (cell && field) {
        cell[field] += text
      } else {
        rich.append(text)
      }
    }
  )
  if (!hasCells && legacy.length) {
    emit(legacy.join(' ').trim())
    return
  }
  const label = `시트 ${JSON.stringify(sheet.name)}${sheet.hidden ? ' (숨김)' : ''}`
  if (!rows.length) {
    emit(`${label} · 빈 시트`)
    return
  }
  // Never expand a worksheet dimension or a merged rectangle into blank rows.
  merges.sort((a, b) => a.start.row - b.start.row)
  let active = []
  let index = 0
  for (const line of rows) {
    while (index < merges.length && merges[index].start.row <= line.number) {
      active.push(merges[index++])
    }
    active = active.filter((range) => range.end.row >= line.number)
    const cells = line.cells.filter(
      ({ col }) =>
        !active.some(
          ({ start, end }) =>
            start.col <= col && col <= end.col && (line.number !== start.row || col !== start.col)
        )
    )
    if (!cells.length) {
      continue
    }
    if (cells.reduce((n, cell) => n + cell.value.length, 0) > limit) {
      throw new ExcelError(tooLarge)
    }
    const head = `${label} · ${line.number}행${line.hidden ? ' (숨김)' : ''}`
    let values
    if (width <= 256) {
      values = Array(width).fill('')
      for (const { col, value } of cells) {
        values[col - 1] = value
      }
    } else {
      // Explicit coordinates keep very sparse columns readable without thousands of tabs.
      values = cells.map(({ col, value }) => `${column(col)}=${value}`)
    }
    emit(`${head}\t${values.join('\t')}`)
  }
}

export function excelText(bytes) {
  try {
    const book = workbook(bytes)
    book.shared = sharedStrings(book.strings)
    book.formats = formats(book.styles)
    const result = []
    let length = 0
    function emit(line) {
      length += line.length + 1
      if (length > limit) {
        throw new ExcelError('엑셀의 읽을 글이 너무 많습니다. 문서를 나누어 주세요.')
      }
      result.push(line)
    }
    for (const sheet of book.sheets) {
      worksheet(sheet, book, emit)
    }
    return result.join('\n')
  } catch (error) {
    if (error instanceof ExcelError) {
      throw error
    }
    throw new ExcelError('엑셀 파일을 열지 못했습니다. 손상되었거나 암호가 걸렸는지 확인해 주세요.')
  }
}
