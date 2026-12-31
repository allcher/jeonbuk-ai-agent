import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import iconv from 'iconv-lite'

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
export function page(text, offset = 0) {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= text.length ||
    /[\uDC00-\uDFFF]/.test(text[offset])
  ) {
    throw new Error('이어 읽을 위치가 올바르지 않습니다. 앞에서 알려 준 위치를 사용해 주세요.')
  }
  let end = Math.min(text.length, offset + 2400)
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) {
    end--
  }
  const part = text.slice(offset, end)
  if (end === text.length) {
    return { text: part }
  }
  return {
    text: part,
    next: end,
    total: text.length,
    notice: '글이 더 있습니다. school_read에서 offset에 next 값을 넣어 이어 읽으세요.'
  }
}
