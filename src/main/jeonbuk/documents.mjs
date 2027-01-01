import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import iconv from 'iconv-lite'
import { unzipSync, strFromU8 } from 'fflate'

let HwpDocument
export function loadReader() {
  if (!HwpDocument) {
    const load = createRequire(import.meta.url)
    const parser = load('@rhwp/core')
    const wasm = join(dirname(load.resolve('@rhwp/core')), 'rhwp_bg.wasm')
    parser.initSync({ module: readFileSync(wasm) })
    HwpDocument = parser.HwpDocument
  }
  return HwpDocument
}

function tableText(doc, table) {
  const args = [table.section, table.para, table.control]
  const { rowCount, colCount, cellCount } = JSON.parse(doc.getTableDimensions(...args))
  if (rowCount * colCount > 100000 || cellCount > 100000) {
    throw new Error('표가 너무 큽니다. 문서를 나누어 주세요.')
  }
  const rows = Array.from({ length: rowCount }, () => Array(colCount).fill(''))
  let hasText = false
  for (let cell = 0; cell < cellCount; cell++) {
    const { row, col } = JSON.parse(doc.getCellInfo(...args, cell))
    const count = doc.getCellParagraphCount(...args, cell)
    const paragraphs = []
    for (let p = 0; p < count; p++) {
      const length = doc.getCellParagraphLength(...args, cell, p)
      paragraphs.push(doc.getTextInCell(...args, cell, p, 0, length))
    }
    const text = paragraphs.join(' ').replace(/\s+/g, ' ').trim()
    rows[row][col] = text
    if (text) {
      hasText = true
    }
  }
  return hasText ? rows.map((row) => `| ${row.join(' | ')} |`).join('\n') : ''
}

function hangulText(bytes) {
  let doc
  try {
    const Reader = loadReader()
    doc = new Reader(bytes)
    const raw = JSON.parse(doc.getTextFileUnicode())
      .replace(/\uFFFC/g, '')
      .trim()
    if (!raw) {
      return ''
    }
    const tables = JSON.parse(doc.getControlCodes('["표"]'))
    if (!tables.length) {
      return raw
    }
    const output = []
    const index = new Map()
    for (const t of tables) {
      if (t.path.length) {
        continue
      }
      const key = [t.section, t.para].join('/')
      if (!index.has(key)) {
        index.set(key, [])
      }
      index.get(key).push(t)
    }
    for (let s = 0; s < doc.getSectionCount(); s++) {
      const count = doc.getParagraphCount(s)
      for (let p = 0; p < count; p++) {
        const length = doc.getParagraphLength(s, p)
        output.push(doc.getTextRange(s, p, 0, length).replace(/\uFFFC/g, ''))
        for (const t of index.get([s, p].join('/')) ?? []) {
          output.push(tableText(doc, t))
        }
      }
    }
    return output.join('\n').trim() || raw
  } catch (error) {
    if (/password|encrypted|암호|비밀번호/i.test(String(error))) {
      throw new Error('암호가 걸린 한글 문서입니다. 암호 없는 사본을 넣어 주세요.')
    }
    if (error?.message?.startsWith('표가 너무')) {
      throw error
    }
    throw new Error(
      '한글 문서가 손상되었거나 지원하지 않는 형식입니다. 원본이나 다른 사본을 확인해 주세요.'
    )
  } finally {
    doc?.free()
  }
}

function decode(bytes) {
  if (bytes.length >= 2 && (bytes.readUInt16LE(0) === 0xfeff || bytes.readUInt16BE(0) === 0xfeff)) {
    return new TextDecoder(bytes[0] === 255 ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(
      bytes
    )
  }
  const sample = bytes.subarray(0, 2048)
  if (sample.includes(0) && bytes.length % 2 === 0) {
    let le = 0
    let be = 0
    for (let i = 0; i < sample.length; i += 2) {
      if (sample[i] === 0 && sample[i + 1] !== 0) {
        be++
      }
      if (sample[i + 1] === 0 && sample[i] !== 0) {
        le++
      }
    }
    if (le !== be) {
      return new TextDecoder(le > be ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(bytes)
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const text = iconv.decode(bytes, 'cp949')
    if (text.includes('\uFFFD')) {
      throw new Error('문자 방식을 읽지 못했습니다. UTF-8로 저장해 주세요.')
    }
    return text
  }
}
export function documentText(file, bytes) {
  const text = /\.hwpx?$/i.test(file) ? hangulText(bytes) : decode(bytes)
  if (!text.trim()) {
    throw new Error('문서에 글이 없습니다. 글이 있는 문서를 골라 주세요.')
  }
  return text
}
export function docxText(bytes, requireSafe) {
  let size = 0
  const xml = unzipSync(bytes, {
    filter: (entry) => {
      if (!/^(word\/document|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(entry.name)) {
        return false
      }
      size += entry.originalSize
      requireSafe(size <= 4 * 1024 * 1024)
      return true
    }
  })
  return Object.values(xml)
    .map((v) =>
      strFromU8(v)
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#(x[\da-f]+|\d+);/gi, (_, code) =>
          String.fromCodePoint(Number.parseInt(code.replace(/^x/i, ''), /^x/i.test(code) ? 16 : 10))
        )
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
        .replace(/\s+/g, ' ')
    )
    .join(' ')
    .trim()
}

const pageSize = 2400
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' })
const badPosition = '이어 읽을 위치가 올바르지 않습니다. 앞에서 알려 준 위치를 사용해 주세요.'

function sheetPage(text, offset, word) {
  const found = word ? text.indexOf(word) : -1
  const at = found < 0 ? offset : found
  const start = at ? text.lastIndexOf('\n', at - 1) + 1 : 0
  const newline = text.indexOf('\n', start)
  const rowEnd = newline === -1 ? text.length : newline
  if (rowEnd - start <= pageSize) {
    if (found < 0 && offset !== start) {
      throw new Error(badPosition)
    }
    const limit = start + pageSize
    const end = limit >= text.length ? text.length : text.lastIndexOf('\n', limit - 1) + 1
    return end > start
      ? { text: text.slice(start, end), end }
      : { text: text.slice(start, limit), end: limit + 1 }
  }

  // Continuation labels are display-only. Offsets and search still refer to the unsplit text.
  const row = text.slice(start, rowEnd)
  const tab = row.indexOf('\t')
  const label = tab === -1 ? '엑셀' : row.slice(0, tab)
  const segments = graphemes.segment(row)
  if (found >= 0) {
    const firstEnd = start + segments.containing(pageSize).index
    offset =
      found + word.length <= firstEnd ? start : start + segments.containing(found - start).index
  }
  if (
    offset > start &&
    (offset <= start + tab || segments.containing(offset - start)?.index !== offset - start)
  ) {
    throw new Error(badPosition)
  }
  const prefix = offset === start ? '' : `${label} (이어짐)\t`
  const limit = offset + pageSize - prefix.length
  const nextRow = newline === -1 ? rowEnd : rowEnd + 1
  if (limit >= nextRow) {
    return { text: prefix + text.slice(offset, nextRow), end: nextRow }
  }
  // Leave the last character with its row separator if they cannot both fit.
  const end = start + segments.containing(Math.min(limit, rowEnd - 1) - start).index
  if (end <= offset) {
    throw new Error('한 글자가 너무 길어 엑셀을 나눠 읽을 수 없습니다.')
  }
  return { text: prefix + text.slice(offset, end), end }
}

export function page(text, offset = 0, name = '', word = '') {
  const rows = /\.xlsx$/i.test(name)
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= text.length ||
    /[\uDC00-\uDFFF]/.test(text[offset])
  ) {
    throw new Error(badPosition)
  }
  let end = Math.min(text.length, offset + pageSize)
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) {
    end--
  }
  const part = rows ? sheetPage(text, offset, word) : { text: text.slice(offset, end), end }
  if (part.end === text.length) {
    return { text: part.text }
  }
  return {
    text: part.text,
    next: part.end,
    total: text.length,
    notice: '글이 더 있습니다. school_read에서 offset에 next 값을 넣어 이어 읽으세요.'
  }
}
