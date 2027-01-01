import { createRequire, registerHooks } from 'node:module'
import { isMainThread } from 'node:worker_threads'
import { dirname, join } from 'node:path'
import { loadReader } from './documents.mjs'
import { createHash } from 'node:crypto'

const large = '쪽이나 글자가 많습니다. 필요한 부분만 나누어 넣어 주세요.'
const noText = '글자가 없는 쪽입니다. 스캔한 그림이면 글자를 인식한 문서로 저장해 주세요.'
const locked = '암호가 걸린 문서입니다. 암호 없는 사본을 넣어 주세요.'
const cached = new Map()

function number(text) {
  const n = text.trim().match(/^[−–—-]?\s*(\d{1,4})\s*[−–—-]?$/)
  return n && Number(n[1]) > 0 ? Number(n[1]) : undefined
}
function count(n) {
  if (!n || n > 200) {
    throw new Error(large)
  }
}
function hangul(bytes, first) {
  let doc
  try {
    const Reader = loadReader()
    doc = new Reader(bytes)
    const size = doc.pageCount()
    count(size)
    const pages = []
    let total = 0
    for (let i = 0; i < (first ? 1 : size); i++) {
      const { height, width } = JSON.parse(doc.getPageInfo(i))
      const { runs } = JSON.parse(doc.getPageTextLayout(i))
      const lines = []
      let current
      for (const run of runs) {
        const raw = (run.displayText ?? run.text).replace(/\uFFFC/g, ' ')
        if (!raw.trim()) {
          continue
        }
        if (!current || Math.abs(current.y - run.y) > 3 || run.x < current.x - 3) {
          current = { text: '', x: run.x, y: run.y, end: run.x }
          lines.push(current)
        }
        if (current.text && run.x - current.end > 2) {
          current.text += ' '
        }
        current.text += raw
        current.end = run.x + run.w
      }
      const foot = lines.filter(
        (l) =>
          l.y >= height * 0.9 &&
          number(l.text) &&
          (/^[−–—-]/.test(l.text.trim()) || Math.abs(l.x + l.end - width) < width * 0.24)
      )
      const paper = foot.length === 1 ? number(foot[0].text) : undefined
      const text = lines
        .filter((l) => !foot.includes(l))
        .map((l) => l.text.trim())
        .join('\n')
      total += text.length
      if (total > 500000) {
        throw new Error(large)
      }
      pages.push({ page: i + 1, paper, text })
    }
    return pages
  } catch (e) {
    if (e.message === large) {
      throw e
    }
    if (/password|encrypted|암호|비밀번호/i.test(String(e))) {
      throw new Error(locked)
    }
    throw new Error('한글 문서를 열 수 없습니다. 손상 여부나 암호를 확인해 주세요.')
  } finally {
    doc?.free()
  }
}
function readPdfLines(items, box) {
  const lines = []
  let line
  for (const part of items) {
    if (!('str' in part)) {
      continue
    }
    const x = part.transform[4],
      y = part.transform[5]
    if (!line || Math.abs(line.y - y) > Math.max(2, part.height * 0.38) || x < line.x - 2) {
      line = { x, y, end: x, text: '' }
      lines.push(line)
    }
    if (line.text && x > line.end + Math.max(1, part.height / 4)) {
      line.text += ' '
    }
    line.text += part.str
    line.end = x + part.width
    if (part.hasEOL) {
      line = undefined
    }
  }
  const [left, bottom, right, top] = box
  const footer = lines.filter(
    (l) =>
      l.y <= bottom + (top - bottom) * 0.1 &&
      number(l.text) &&
      (/^[−–—-]/.test(l.text.trim()) ||
        Math.abs(l.x + l.end - left - right) < (right - left) * 0.24)
  )
  return {
    text: lines
      .filter((l) => !footer.includes(l))
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join('\n'),
    paper: footer.length === 1 ? number(footer[0].text) : undefined
  }
}

async function loadPdfTextReader() {
  if (process.platform !== 'win32' || isMainThread) {
    return import('pdfjs-dist/legacy/build/pdf.mjs')
  }
  // PDF.js text extraction needs no canvas. Unloading its optional Skia addon can crash Windows workers.
  const reader = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')
  const hook = registerHooks({
    resolve(name, context, next) {
      if (name === '@napi-rs/canvas' && context.parentURL === reader) {
        throw new Error('PDF 글자 읽기에서는 그림 모듈을 사용하지 않습니다.')
      }
      return next(name, context)
    }
  })
  try {
    return await import(reader)
  } finally {
    hook.deregister()
  }
}

let pdfReader
async function pdf(bytes, first) {
  const lib = await (pdfReader ??= loadPdfTextReader())
  const dir = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const task = lib.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    useSystemFonts: false,
    cMapUrl: `${join(dir, 'cmaps')}/`,
    cMapPacked: true,
    standardFontDataUrl: `${join(dir, 'standard_fonts')}/`
  })
  try {
    const doc = await task.promise
    count(doc.numPages)
    const pages = []
    let total = 0
    for (let i = 1; i <= (first ? 1 : doc.numPages); i++) {
      const page = await doc.getPage(i)
      const { items } = await page.getTextContent()
      const data = readPdfLines(items, page.view)
      total += data.text.length
      if (total > 500000) {
        throw new Error(large)
      }
      pages.push({ page: i, ...data })
      page.cleanup()
    }
    return pages
  } catch (e) {
    if (e.message === large) {
      throw e
    }
    if (e.name === 'PasswordException') {
      throw new Error(locked)
    }
    throw new Error('PDF를 읽지 못했습니다. 손상 여부를 확인하고 다시 저장해 주세요.')
  } finally {
    await task.destroy()
  }
}
export const isPaged = (name) => typeof name === 'string' && /\.(pdf|hwpx?)$/i.test(name)
export async function readPages(name, bytes, first = false) {
  const key = createHash('sha256').update(bytes).digest('hex')
  const hit = cached.get(key)
  if (hit) {
    return first ? hit.slice(0, 1) : hit
  }
  const pages = /\.pdf$/i.test(name) ? await pdf(bytes, first) : hangul(bytes, first)
  if (!pages.some((p) => p.text)) {
    throw new Error(noText)
  }
  sections(pages)
  if (!first) {
    if (cached.size >= 3) {
      cached.delete(cached.keys().next().value)
    }
    cached.set(key, pages)
  }
  return pages
}
function compact(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·․‧•ㆍ.,_-]/g, '')
}
function sections(pages) {
  let current = '공통 또는 구분 없음'
  for (const page of pages) {
    const top = page.text.split('\n').slice(0, 8)
    if (/^\s*(?:[Ⅰ-Ⅻ]+[. ]|[【[]\s*서식|(?:붙임|별지|부록)\s*\d+)/.test(top[0] || '')) {
      current = '공통 또는 구분 없음'
    }
    for (const line of top) {
      const t = line.trim()
      const heading = t.match(
        /^(?:\d{1,2}\s*[.)]\s*|[□■◇]\s*)([가-힣A-Za-z·‧․ㆍ\s]{2,32}분과)(?=\s|[（(]|$)/
      )
      if (heading && !/다른|해당/.test(heading[1])) {
        current = heading[1].trim()
        break
      }
      if (t.includes('공통') && t.includes('분과')) {
        current = '공통'
        break
      }
      const form = t.match(/[（(]([^()（）]{2,50}분과)[)）]/)
      if (form && /서식|출품|보고서|레이블|목록/.test(t)) {
        current = form[1]
        break
      }
    }
    page.section = current
  }
  return pages
}
function snippet(text, needle) {
  const body = text.replace(/\s+/g, ' ')
  if (!needle) {
    return body.slice(0, 85)
  }
  const map = []
  let haystack = ''
  for (let i = 0; i < body.length; i++) {
    const letter = compact(body[i])
    for (let j = 0; j < letter.length; j++) {
      map.push(i)
    }
    haystack += letter
  }
  const idx = haystack.indexOf(needle)
  if (idx === -1) {
    return ''
  }
  return body.slice(Math.max(0, map[idx] - 52), map[idx + needle.length - 1] + 80)
}
const bare = (name) => name.replace(/\.(pdf|hwpx?)$/i, '').trim()

// Pages are counted as the file opens. A steady gap to the printed numbers is told once, at the top.
export function printedGap(pages) {
  const gaps = new Set(pages.filter((p) => p.paper).map((p) => p.page - p.paper))
  return gaps.size > 1 ? undefined : ([...gaps][0] ?? 0)
}
export function sourceLine(name, pages) {
  const gap = printedGap(pages)
  const printed =
    gap === undefined
      ? '종이에 찍힌 쪽 번호는 이와 다릅니다.'
      : `종이에 찍힌 쪽 번호는 이보다 ${Math.abs(gap)} ${gap > 0 ? '작습니다' : '큽니다'}.`
  return `근거: ${name}${gap === 0 ? '' : ` (쪽은 파일을 열었을 때의 순서입니다. ${printed})`}`
}
// The fewest last words of the file name that no other file shares.
export function shortName(name, others = []) {
  const parts = bare(name).split(/[\s_]+/)
  const rest = others.filter((other) => other !== name).map((other) => compact(bare(other)))
  for (let n = 1; n < parts.length; n++) {
    const label = parts.slice(-n).join(' ')
    const plain = compact(label)
    if (/[가-힣a-z]{2}/.test(plain) && !rest.some((other) => other.includes(plain))) {
      return label
    }
  }
  return bare(name)
}
export function pageAnswer(name, pages, { page, terms, offset = 0 } = {}, others = []) {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('이어 읽을 위치를 확인해 주세요.')
  }
  if (
    terms !== undefined &&
    (!Array.isArray(terms) ||
      terms.length > 12 ||
      !terms.every((t) => typeof t === 'string' && t.length <= 60))
  ) {
    throw new Error('찾을 낱말을 짧게 적어 주세요.')
  }
  const count = pages.length
  const top = sourceLine(name, pages)
  const uneven = printedGap(pages) === undefined
  if (page == null) {
    const words = (terms ?? []).map(compact).filter(Boolean)
    const hits = []
    for (const p of pages) {
      const plain = compact(p.text)
      const found = words.filter((x) => plain.includes(x)).sort((a, b) => b.length - a.length)
      if (words.length && !found.length) {
        continue
      }
      hits.push({
        page: p.page,
        ...(uneven && p.paper ? { printed: p.paper } : {}),
        section: p.section,
        words: found.length,
        excerpt: snippet(p.text, found[0])
      })
    }
    hits.sort((a, b) => b.words - a.words || a.page - b.page)
    return {
      name,
      count,
      top,
      total: hits.length,
      hits: hits.slice(offset, offset + 12),
      ...(hits.length > offset + 12 ? { next: offset + 12 } : {}),
      notice: hits.length
        ? '관련 분과를 확인한 뒤 page에 필요한 쪽 번호 하나를 넣어 읽으세요. 여기 보인 앞뒤 글만으로 답하지 않습니다.'
        : '해당 낱말이 없습니다. 다른 낱말도 확인하세요.'
    }
  }
  if (!Number.isInteger(page) || page < 1 || page > count) {
    throw new Error('파일의 쪽 번호를 다시 확인해 주세요.')
  }
  const { text, section } = pages[page - 1]
  if (!text) {
    throw new Error(noText)
  }
  if (offset >= text.length) {
    throw new Error('이어 읽을 위치를 확인해 주세요.')
  }
  let end = Math.min(text.length, offset + 6000)
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) {
    end--
  }
  return {
    name,
    count,
    page,
    section,
    top,
    cite: `(${page}쪽)`,
    citeWithName: `(${shortName(name, others)} ${page}쪽)`,
    text: `[${page}쪽 시작]\n${text.slice(offset, end)}\n[${page}쪽 ${end < text.length ? '다음에 이어짐' : '끝'}]`,
    ...(end < text.length ? { next: end } : {})
  }
}
