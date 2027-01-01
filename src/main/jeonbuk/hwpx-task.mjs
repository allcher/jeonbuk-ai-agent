import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { workerData, parentPort } from 'node:worker_threads'
import {
  check,
  contents,
  documentPath,
  excerpt,
  folder,
  movablePath,
  segment,
  withFile
} from './folder.mjs'
import { documentText, loadReader } from './documents.mjs'
import { findHwpx, editHwpx } from './hwpx-edit.mjs'
import { formHwpx } from './hwpx-fill.mjs'
import { explain } from './locations.mjs'
import { scenes } from './scenes.mjs'

const legacy =
  '옛 한글 문서는 읽을 수만 있습니다. 한글에서 새 형식(.hwpx)으로 저장한 뒤 다시 부탁해 주세요.'
const readBytes = (file) => withFile(file, 200 * 1024 * 1024, (fd) => readFileSync(fd))

function legacyMatches(file, bytes, word) {
  // Inspect styles and cells in memory only. Older documents remain read-only.
  const Reader = loadReader()
  let doc
  try {
    doc = new Reader(bytes)
    return findHwpx(doc.exportHwpx(), word)
  } catch {
    // Some legacy controls can be read as text but cannot be converted.
  } finally {
    doc?.free()
  }
  const text = documentText(file, bytes)
  const matches = []
  let from = 0
  let lineCount = 0
  let index
  while ((index = text.indexOf(word, from)) >= 0 && matches.length < 100) {
    const start = Math.max(text.lastIndexOf('\n', index), text.lastIndexOf('\r', index)) + 1
    if (!matches.length || start > from) {
      lineCount++
    }
    matches.push({
      occurrence: matches.length + 1,
      context: text.slice(Math.max(start, index - 45), index + word.length + 45).split(/[\r\n]/)[0],
      inTable: text.slice(start, index).includes('|')
    })
    from = index + word.length
  }
  return { matches, total: matches.length, lineCount }
}

function findFiles(root, parts, word) {
  if (typeof word !== 'string' || !word.trim() || word.length > 120 || /[\p{Cc}]/u.test(word)) {
    throw new Error('찾을 말을 한 줄로 짧게 적어 주세요.')
  }
  const matches = []
  const skipped = []
  let checked = 0
  let lineCount = 0
  let total = 0
  let directories = 0
  let more = false
  function visit(category) {
    const dir = folder(root, category)
    directories++
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (matches.length >= 40 || checked >= 200 || directories > 300) {
        more = true
        break
      }
      const name = entry.name
      if (name.startsWith('.') || entry.isSymbolicLink()) {
        continue
      }
      if (entry.isDirectory()) {
        if (category.length >= 32) {
          more = true
          continue
        }
        try {
          segment(name)
          visit([...category, name])
        } catch {
          skipped.push({ folders: category, name, notice: '하위 폴더를 열지 못했습니다.' })
        }
        continue
      }
      if (!entry.isFile() || !/\.hwpx?$/i.test(name)) {
        continue
      }
      checked++
      try {
        const file = documentPath(root, category, name)
        const bytes = readBytes(file)
        const old = /\.hwp$/i.test(name)
        const result = old ? legacyMatches(file, bytes, word) : findHwpx(bytes, word, file)
        lineCount += result.lineCount
        total += result.total
        for (const hit of result.matches) {
          if (matches.length >= 40) {
            more = true
            break
          }
          matches.push({
            name,
            folders: category,
            ...hit,
            ...(old ? { readOnly: true, notice: legacy } : { revision: result.revision })
          })
        }
      } catch (error) {
        skipped.push({ name, folders: category, notice: explain(error) })
      }
    }
  }
  visit(parts)
  return {
    status: matches.length ? 'found' : 'missing',
    checked,
    total,
    lineCount,
    matches,
    ...(more ? { notice: '일부만 확인했습니다. 폴더나 찾을 말을 더 좁혀 주세요.' } : {}),
    ...(skipped.length ? { skipped: skipped.slice(0, 10) } : {})
  }
}

function prepare({ root, parts, args, issued, original, tool, shared = [], request, labels }) {
  const { name } = args
  segment(name)
  if (/\.hwp$/i.test(name)) {
    return { result: { name, status: 'readOnly', notice: legacy } }
  }
  if (!/\.hwpx$/i.test(name)) {
    throw new Error('새 한글 형식으로 저장한 파일을 골라 주세요.')
  }
  const file = documentPath(root, parts, name)
  const input = readBytes(file)
  const hash = createHash('sha256').update(input).digest('hex')
  const shifted = original !== undefined && original !== hash
  const listing = tool === 'school_hwpx_find'
  if ((listing || args.fills !== undefined) && !scenes.fill) {
    throw new Error('지금은 양식의 빈칸을 채울 수 없습니다.')
  }
  const revision = createHash('sha256').update(file).update(hash).digest('hex').slice(0, 24)
  if (!listing && args.fills !== undefined && args.revision !== revision) {
    formHwpx(input, revision, undefined, undefined, labels)
    return {
      result: {
        name,
        status: 'stale',
        notice: '읽은 양식과 달라 그대로 두었습니다. 빈칸 목록부터 다시 확인해 주세요.'
      }
    }
  }
  const readable = new Set()
  function lookup(source, value) {
    if (source.length > 1024) {
      return
    }
    const linked = shared.filter((item) => item.source === source || item.name === source)
    if (linked.length) {
      if (linked.every((item) => item.missing)) {
        return
      }
      return (
        linked.find((item) => item.value === value && item.match) ?? {
          error: `‘${source}’의 근거와 값이 맞지 않습니다. 이번 쪽지에 붙은 값과 파일 이름을 함께 확인해 주세요.`
        }
      )
    }
    const folders = source.split('/')
    const sourceName = folders.pop()
    try {
      const path = folders.length ? folders : parts
      const local = movablePath(root, path, sourceName)
      check(local, false)
      return { source: [...path, sourceName].join('/'), local }
    } catch {
      return undefined
    }
  }
  function hasSource(source, value) {
    let names = Array.isArray(source) ? source : [source]
    if (typeof source === 'string' && source.includes(',') && !lookup(source.trim(), value)) {
      names = source.split(',')
    }
    if (!names.length || names.some((n) => typeof n !== 'string' || !n.trim())) {
      return { error: '근거를 적지 않았습니다. source에 근거 파일 이름을 적어 주세요.' }
    }
    if (names.length > 20) {
      return { error: '한 칸의 근거는 파일 스무 개 이내로 적어 주세요.' }
    }
    const found = []
    for (const name of names) {
      const entry = lookup(name.trim(), value)
      if (!entry) {
        return {
          error: `‘${name.trim()}’ 파일을 찾지 못했습니다. 목록에서 이름과 폴더를 확인해 source를 고쳐 주세요.`
        }
      }
      if (entry.error) {
        return entry
      }
      if (entry.local && !readable.has(entry.local)) {
        try {
          // Binary attachments have no plain-text excerpt.
          const read = /\.(pdf|pptx?|doc|xls|jpe?g|png|gif|heic)$/i.test(entry.local)
            ? contents
            : excerpt
          if (!read(entry.local).length) {
            throw new Error('빈 파일입니다.')
          }
          readable.add(entry.local)
        } catch {
          return {
            error: `‘${name.trim()}’ 파일을 읽지 못했습니다. 읽을 수 있는 근거 파일을 적어 주세요.`
          }
        }
      }
      found.push(entry)
    }
    return {
      source: found.map((item) => item.source).join(', '),
      linked: found
    }
  }
  const { bytes, filled, ...result } =
    listing || args.fills !== undefined
      ? formHwpx(input, revision, listing ? undefined : args.fills, hasSource, labels)
      : editHwpx(input, args, file, { issued, shifted, request, labels })
  if (!bytes) {
    return { result: { name, folders: parts, ...result } }
  }
  const id = randomUUID()
  return {
    issued,
    filled,
    result: { kind: 'hwpx-edit', name, folders: parts, ...result, undoId: `hwpx:${id}` },
    change: {
      id,
      root,
      name,
      category: parts,
      action: 'replace',
      hash,
      after: documentText(file, bytes),
      output: bytes
    }
  }
}

const { root, parts, args, tool } = workerData
try {
  const value =
    tool === 'school_hwpx_find' && (args.word !== undefined || args.name === undefined)
      ? { result: findFiles(root, parts, args.word) }
      : prepare(workerData)
  parentPort.postMessage({ ...value, labels: workerData.labels })
} catch (error) {
  parentPort.postMessage({ error: explain(error), labels: workerData.labels })
}
