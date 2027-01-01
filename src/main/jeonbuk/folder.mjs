import { folderOverview } from './team.mjs'
import { workroomMarker } from './workroom-root.mjs'
import { isPaged, readPages } from './page-reader.mjs'
import { lessonSource } from './lesson-library.mjs'
import { lessonHtml } from './lesson-html.mjs'
import { readQuiz } from './quiz.mjs'
import { readSlides } from './slides.mjs'
import * as fs from 'node:fs'
import { isMainThread } from 'node:worker_threads'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { excelText } from './excel.mjs'

import { safeRoot, explain } from './locations.mjs'
import { documentText, docxText, page } from './documents.mjs'
import { fontReport } from './hwpx-fonts.mjs'
import { readPicture } from './hwpx-photo.mjs'
import { makeHwpx, renderHangul, tableReport } from './hwpx.mjs'
export { safeRoot } from './locations.mjs'

const blocked = '작업 폴더 안의 일반 문서만 사용할 수 있습니다.'
export function requireSafe(ok, message = blocked) {
  if (!ok) {
    throw new Error(message)
  }
}
export function segment(name) {
  requireSafe(
    typeof name !== 'string' || (!/[\\/:]/.test(name) && name !== '..'),
    '그 폴더를 추가하면 할 수 있습니다.'
  )
  requireSafe(
    typeof name === 'string' &&
      name.length > 0 &&
      name.length <= 150 &&
      !Array.from(name).some((c) => c.charCodeAt(0) < 32) &&
      !/^[.=+\-@ ]|[. ]$|[<>:"/\\|?*]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)
  )
}
export function check(file, directory, missing = false) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat && missing) {
    return false
  }
  requireSafe(stat && !stat.isSymbolicLink() && fs.realpathSync.native(file) === file)
  // Windows may resolve an 8.3 alias even though only the long name is listed.
  const name = path.basename(file)
  if (name.includes('~')) {
    requireSafe(fs.readdirSync(path.dirname(file)).includes(name))
  }
  requireSafe(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)
  return true
}
export function folder(root, parts = []) {
  requireSafe(
    Array.isArray(parts) && parts.length <= 32,
    '하위 폴더는 이름의 목록으로 입력해 주세요.'
  )
  let dir = root
  check(dir, true)
  for (const part of parts) {
    segment(part)
    dir = path.join(dir, part)
    check(dir, true)
  }
  return dir
}
export function documentPath(root, category, name) {
  segment(name)
  requireSafe(
    /\.(txt|md|csv|docx|xlsx|hwpx?|html)$/i.test(name) &&
      !/^(agents|context|claude)\.md$/i.test(name)
  )
  return path.join(folder(root, category), name)
}
const byName = /\.(pdf|pptx?|doc|xls|jpe?g|png|gif|heic)$/i
const largeDocument = /\.(hwpx?|docx|xlsx)$/i
export function movablePath(root, parts, name) {
  segment(name)
  return byName.test(name) ? path.join(folder(root, parts), name) : documentPath(root, parts, name)
}
export function withFile(file, limit, consume) {
  check(file, false)
  let fd
  try {
    fd = fs.openSync(file, 'r')
  } catch (error) {
    if (/\.xlsx$/i.test(file) && ['EBUSY', 'EACCES', 'EPERM', 'ETXTBSY'].includes(error.code)) {
      throw new Error(
        '엑셀 파일을 읽을 수 없습니다. 열어 둔 파일을 닫고 읽기 권한을 확인해 주세요.'
      )
    }
    throw error
  }
  try {
    const st = fs.fstatSync(fd)
    requireSafe(st.isFile() && st.nlink === 1)
    requireSafe(
      st.size <= limit,
      limit > 4 * 1024 * 1024
        ? '파일은 200MB까지 옮길 수 있습니다. 파일 크기를 확인해 주세요.'
        : '문서는 4MB까지 읽을 수 있습니다. 문서를 나누어 주세요.'
    )
    check(file, false)
    const current = fs.statSync(file)
    requireSafe(st.dev === current.dev && st.ino === current.ino)
    return consume(fd, st.size)
  } finally {
    fs.closeSync(fd)
  }
}
export function contents(file) {
  return withFile(file, 4 * 1024 * 1024, (fd) => fs.readFileSync(fd))
}
export function excerpt(file, preview = false) {
  const bytes = contents(file)
  if (/\.xlsx$/i.test(file)) {
    return excelText(bytes)
  }
  if (/\.docx$/i.test(file)) {
    return docxText(bytes, requireSafe)
  }
  const text = documentText(file, bytes)
  return !preview && /\.html$/i.test(file) ? lessonSource(text) : text
}
export function digest(file, original = false) {
  if (original || byName.test(file) || largeDocument.test(file)) {
    return withFile(file, 200 * 1024 * 1024, (fd, size) => {
      const buffer = Buffer.allocUnsafe(Math.min(size, 512 * 1024))
      const hash = createHash('sha256')
      let left = size
      while (left > 0) {
        const n = fs.readSync(fd, buffer, 0, Math.min(left, buffer.length), null)
        requireSafe(n > 0, '파일이 달라졌습니다.')
        hash.update(buffer.subarray(0, n))
        left -= n
      }
      requireSafe(fs.fstatSync(fd).size === size, '파일이 달라졌습니다.')
      return hash.digest('hex')
    })
  }
  return createHash('sha256').update(contents(file)).digest('hex')
}
const opened = '다른 프로그램에서 열려 있어 그대로 두었습니다. 닫고 다시 해 주세요.'
function removeOriginal(file, rollback) {
  try {
    fs.unlinkSync(file)
  } catch (error) {
    rollback()
    if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
      throw new Error(opened)
    }
    throw error
  }
}
export function transfer(src, dst, expected) {
  requireSafe(!check(dst, false, true), '같은 이름이 있어 그대로 두었습니다.')
  requireSafe(digest(src) === expected, '파일이 달라졌습니다.')
  fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL)
  requireSafe(digest(dst) === expected && digest(src) === expected)
  const copy = fs.statSync(dst)
  removeOriginal(src, () => {
    const current = fs.lstatSync(dst)
    requireSafe(
      current.ino === copy.ino &&
        current.dev === copy.dev &&
        digest(dst) === expected &&
        digest(src) === expected,
      '사본이 달라졌습니다. 두 파일을 확인해 주세요.'
    )
    fs.unlinkSync(dst)
  })
}
export function save(file, state) {
  const temp = `${file}.${randomUUID()}`
  fs.writeFileSync(temp, JSON.stringify(state), { flag: 'wx', flush: true })
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(temp, file)
      return
    } catch (error) {
      if (attempt >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
        throw error
      }
      if (!isMainThread) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** attempt)
      }
    }
  }
}
function journal(profile, root) {
  return path.join(profile, `moves-${createHash('sha256').update(root).digest('hex')}.json`)
}
export function read(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}
function validText(name, text) {
  requireSafe(typeof text === 'string' && /\.(txt|csv|md|html)$/i.test(name))
  if (/\.html$/i.test(name)) {
    const html = lessonHtml(text)
    requireSafe(
      text.trim() && lessonSource(html).length <= 524288,
      '수업 화면은 1자 이상 524,288자 안으로 작성해 주세요.'
    )
    return html
  }
  requireSafe(text.length <= 65536)
  return text
}
export function editHistory(profile, root) {
  return `${journal(profile, root)}.edits`
}
export function backupFile(root, id, create = false) {
  requireSafe(/^[0-9a-f-]{36}$/.test(id))
  const dir = path.join(root, 'school-originals')
  if (!check(dir, true, create)) {
    fs.mkdirSync(dir)
  }
  check(dir, true)
  return path.join(dir, `${id}.bak`)
}
const keepFor = 30 * 86400000
const maximum = 2 * 1024 ** 3
export function keepOriginal(profile, id, src, hash) {
  requireSafe(digest(src, true) === hash, '파일이 달라졌습니다. 다시 확인해 주세요.')
  try {
    const backup = backupFile(profile, id, true)
    const dir = path.dirname(backup)
    let bytes = fs.lstatSync(src).size
    for (const name of fs.readdirSync(dir)) {
      if (!/^[a-f0-9-]{36}\.bak$/.test(name)) {
        continue
      }
      const item = path.join(dir, name)
      check(item, false)
      const st = fs.lstatSync(item)
      if (st.birthtimeMs > 0 && Math.max(st.birthtimeMs, st.mtimeMs) < Date.now() - keepFor) {
        fs.unlinkSync(item)
      } else {
        bytes += st.size
      }
    }
    requireSafe(
      bytes <= maximum,
      '되돌리기 보관함이 2GB를 넘어 파일을 그대로 두었습니다. 필요한 작업을 먼저 되돌리거나 30일 보관 기간이 끝난 뒤 다시 해 주세요.'
    )
    fs.copyFileSync(src, backup, fs.constants.COPYFILE_EXCL)
    const now = new Date()
    fs.utimesSync(backup, now, now)
    requireSafe(
      digest(backup, true) === hash && digest(src, true) === hash,
      '보관 중에 파일이 달라져 작업을 멈췄습니다. 파일을 다시 확인해 주세요.'
    )
    return backup
  } catch (error) {
    if (error.code || error.message === blocked) {
      throw new Error(
        '원본을 보관할 수 없어 파일을 그대로 두었습니다. 앱의 저장 공간과 쓰기 권한을 확인해 주세요.'
      )
    }
    throw error
  }
}
export function activeEdits(profile, root) {
  return (read(editHistory(profile, root)) ?? []).filter(
    (entry) => entry.at >= Date.now() - keepFor || fs.existsSync(backupFile(profile, entry.id))
  )
}
// 되돌리면 보관 기록과 원본이 함께 지워져 기간이 끝난 것과 가릴 수 없으므로, 되돌린 번호만 따로 적어 둔다.
function restoredFile(profile) {
  return path.join(profile, 'school-restored.json')
}
export function wasRestored(profile, id) {
  return (read(restoredFile(profile)) ?? []).includes(id)
}
export function restoreOriginal(profile, id, hash, dest) {
  const backup = backupFile(profile, id)
  requireSafe(check(backup, false, true), '보관 기간이 끝났거나 사본이 없어 복원할 수 없습니다.')
  requireSafe(digest(backup, true) === hash, '보관한 파일이 달라져 복원할 수 없습니다.')
  requireSafe(!check(dest, false, true), '같은 이름이 있어 그대로 두었습니다.')
  fs.copyFileSync(backup, dest, fs.constants.COPYFILE_EXCL)
  requireSafe(digest(dest, true) === hash)
}
export class FolderFiles {
  constructor(profile, root, places) {
    this.profile = profile
    this.directory = root
    this.places = places
  }
  root() {
    return safeRoot(this.directory, this.profile, this.places)
  }
  adoptOriginals() {
    const root = this.root()
    const file = editHistory(this.profile, root)
    const entries = read(file) ?? []
    const old = entries.filter((entry) => typeof entry.category === 'string')
    if (!old.length) {
      return
    }
    const dir = path.join(root, '.전북AI 보관함')
    const cleanup = []
    for (const entry of old) {
      segment(entry.category)
      const dst = backupFile(this.profile, entry.id, true)
      const src = path.join(dir, path.basename(dst))
      if (check(dir, true, true) && check(src, false, true)) {
        requireSafe(
          digest(src) === entry.hash,
          '이전 보관함의 파일이 달라졌습니다. 내용을 확인해 주세요.'
        )
        if (!check(dst, false, true)) {
          fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL)
        }
        cleanup.push({ src, hash: entry.hash })
      }
      requireSafe(digest(dst) === entry.hash)
      entry.category = [entry.category]
    }
    for (const { src, hash } of cleanup) {
      check(dir, true)
      requireSafe(digest(src) === hash)
      fs.unlinkSync(src)
    }
    if (cleanup.length && check(dir, true) && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir)
    }
    save(file, entries)
  }
  overview() {
    return folderOverview(this.root())
  }
  status(parts = []) {
    const root = this.root()
    const dir = folder(root, parts)
    const last = activeEdits(this.profile, root).at(-1)
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.name !== workroomMarker)
      .slice(0, 200)
      .map((entry) => ({
        name: entry.name,
        directory: entry.isDirectory() && !entry.isSymbolicLink()
      }))
    return {
      files,
      change: last && { id: last.id, name: last.name, folders: last.category, action: last.action }
    }
  }
  mkdir(parts, name) {
    segment(name)
    const root = this.root()
    const dest = path.join(folder(root, parts), name)
    fs.mkdirSync(dest)
    check(dest, true)
    return '하위 폴더를 만들었습니다.'
  }
  async pages(category, name, first = false) {
    requireSafe(isPaged(name))
    const path = movablePath(this.root(), category, name)
    return readPages(name, contents(path), first)
  }
  read(category, name, offset) {
    const text = excerpt(documentPath(this.root(), category, name))
    const lesson = /\.html$/i.test(name) && (readQuiz(text) ?? readSlides(text))
    const part = page(lesson ? JSON.stringify(lesson) : text, offset, name)
    return part.next ? part : part.text
  }
  preview(category, name) {
    requireSafe(typeof name === 'string' && /\.html$/i.test(name))
    const text = excerpt(documentPath(this.root(), category, name), true)
    requireSafe(
      lessonSource(text).length <= 524288,
      '수업 화면이 너무 큽니다. 524,288자 안으로 줄여 주세요.'
    )
    return text
  }
  browserFile(category, name) {
    this.preview(category, name)
    const file = documentPath(this.root(), category, name)
    check(file, false)
    return file
  }
  create(category, name, text) {
    const result = validText(name, text)
    const dest = documentPath(this.root(), category, name)
    fs.writeFileSync(dest, result, { flag: 'wx' })
    return '새 문서를 만들었습니다.'
  }
  cartReport(name, text, previousHash) {
    const base = /^(장바구니 \d{2}-\d{2} \d{4})(?: \(\d+\))?\.csv$/.exec(name)?.[1]
    requireSafe(base)
    validText(name, text)
    const root = this.root()
    const dest = documentPath(root, [], name)
    const hash = createHash('sha256').update(text).digest('hex')
    if (
      previousHash &&
      check(dest, false, true) &&
      fs.lstatSync(dest).size <= 4 * 1024 * 1024 &&
      digest(dest) === previousHash
    ) {
      if (hash !== previousHash) {
        this.apply({
          id: randomUUID(),
          root,
          category: [],
          name,
          action: 'replace',
          hash: previousHash,
          after: text
        })
      }
      return { name, hash, updated: true }
    }
    for (let number = 1; number <= 1000; number++) {
      const candidate = number === 1 ? `${base}.csv` : `${base} (${number}).csv`
      try {
        this.create([], candidate, text)
        return { name: candidate, hash, updated: false }
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error
        }
      }
    }
    throw new Error('같은 이름의 표가 너무 많습니다. 폴더를 확인해 주세요.')
  }
  showHangul(parts, name, index) {
    requireSafe(typeof name === 'string' && /\.hwpx?$/i.test(name), '한글 파일을 골라 주세요.')
    return renderHangul(contents(documentPath(this.root(), parts, name)), index)
  }
  hwpx(category, name, blocks, replace = false, worksheet = false, font, approval = false) {
    requireSafe(
      typeof name === 'string' && /\.hwpx$/i.test(name),
      '한글 파일 이름은 .hwpx로 끝나야 합니다.'
    )
    const dest = documentPath(this.root(), category, name)
    const sheet = !approval && (worksheet === true || /활동지|학습지|문제지/.test(name))
    const photo = (picture) => readPicture(this.root(), category, picture)
    const make = () => makeHwpx(blocks, sheet, approval ? '' : name, { font, photo, approval })
    if (!replace) {
      requireSafe(
        !check(dest, false, true),
        '이미 같은 이름의 파일이 있습니다. 다른 이름으로 저장해 주세요.'
      )
      const output = make()
      fs.writeFileSync(documentPath(this.root(), category, name), output, {
        flag: 'wx',
        flush: true
      })
      return `한글 문서를 저장했습니다.${tableReport(output)}${fontReport(font)}`
    }
    const output = make()
    return {
      ...this.prepare('replace', category, name, documentText(dest, output), output),
      tables: `${tableReport(output)}${fontReport(font)}`
    }
  }
  prepare(action, category, name, text, output) {
    requireSafe(action === 'delete' || action === 'replace')
    requireSafe(
      typeof name === 'string' &&
        (output ? /\.hwpx$/i.test(name) : /\.(txt|csv|md|html)$/i.test(name)),
      '글, 표 또는 수업용 HTML만 고치거나 지울 수 있습니다.'
    )
    if (action === 'replace' && !output) {
      text = validText(name, text)
    }
    const root = this.root()
    const file = documentPath(root, category, name)
    const bytes = contents(file)
    return {
      id: randomUUID(),
      root,
      category,
      name,
      action,
      output,
      hash: createHash('sha256').update(bytes).digest('hex'),
      before: bytes.length ? documentText(file, bytes) : '',
      after: action === 'replace' ? text : undefined
    }
  }
  prepareMove(category, name, destination) {
    const root = this.root()
    const src = movablePath(root, category, name)
    const dest = movablePath(root, destination, name)
    requireSafe(!check(dest, false, true), '같은 이름이 있어 그대로 두었습니다.')
    return digest(src)
  }
  apply({ id, root, category, name, action, hash, after, output }) {
    requireSafe(this.root() === root, '선택한 작업 폴더가 달라졌습니다. 다시 요청해 주세요.')
    const src = documentPath(root, category, name)
    requireSafe(digest(src) === hash, '확인하는 동안 파일이 바뀌었습니다. 다시 요청해 주세요.')
    if (output) {
      requireSafe(
        action === 'replace' && /\.hwpx$/i.test(name) && documentText(src, output) === after
      )
    } else if (action === 'replace') {
      requireSafe(validText(name, after) === after)
    }
    const history = editHistory(this.profile, root)
    const entries = activeEdits(this.profile, root)
    const written =
      action === 'replace'
        ? createHash('sha256')
            .update(output ?? after)
            .digest('hex')
        : null
    const backup = keepOriginal(this.profile, id, src, hash)
    save(history, [...entries, { id, category, name, hash, action, written, at: Date.now() }])
    requireSafe(digest(src) === hash, '파일이 바뀌어 변경을 중단했습니다. 원본을 확인해 주세요.')
    removeOriginal(src, () => {
      requireSafe(digest(backup) === hash && digest(src) === hash)
      save(history, entries)
      fs.unlinkSync(backup)
    })
    if (written) {
      fs.writeFileSync(src, output ?? after, { flag: 'wx', flush: true })
      requireSafe(digest(src) === written)
    }
    return '처리했습니다. 작업 폴더에서 이전 글을 복원할 수 있습니다.'
  }
  restore(id) {
    const root = this.root()
    const file = editHistory(this.profile, root)
    const entries = activeEdits(this.profile, root)
    const last = entries.at(-1)
    requireSafe(last && last.id === id, '되돌릴 항목이 바뀌었습니다. 새로고침해 주세요.')
    const moved = last.action === 'move'
    const dest = (moved ? movablePath : documentPath)(root, last.category, last.name)
    const backup = backupFile(this.profile, id)
    requireSafe(digest(backup, true) === last.hash, '보관한 파일이 달라져 복원할 수 없습니다.')
    const source = moved && movablePath(root, last.destination, last.name)
    if (source && check(source, false, true)) {
      transfer(source, dest, last.hash)
    } else {
      if (check(dest, false, true)) {
        requireSafe(
          last.written && digest(dest) === last.written,
          '다른 파일이 있어 복원하지 않았습니다. 현재 파일을 먼저 보관해 주세요.'
        )
        fs.unlinkSync(dest)
      }
      restoreOriginal(this.profile, id, last.hash, dest)
    }
    this.closeRestored(file, entries)
    return { ...this.status(last.category), restored: [...last.category, last.name].join(' / ') }
  }
  // The document is back first, so a stop at any step below is finished by the next editState.
  closeRestored(file, entries) {
    const { id, action, name } = entries.at(-1)
    if (action === 'replace' && /\.hwpx$/i.test(name) && !wasRestored(this.profile, id)) {
      const list = restoredFile(this.profile)
      save(list, [...(read(list) ?? []).slice(-999), id])
    }
    save(file, entries.slice(0, -1))
    const backup = backupFile(this.profile, id)
    if (check(backup, false, true)) {
      fs.unlinkSync(backup)
    }
  }
  inspect(parts = [], sorting = false, seen = [], word = '') {
    const root = this.root()
    const skip = new Set([workroomMarker, ...seen])
    const names = fs
      .readdirSync(folder(root, parts), { withFileTypes: true })
      .filter((entry) => !skip.has(entry.name) && (!sorting || !entry.isDirectory()))
      .map((entry) => entry.name)
    const files = names.slice(0, 40).map((name) => {
      try {
        const src = sorting ? movablePath(root, parts, name) : documentPath(root, parts, name)
        if (
          sorting &&
          (byName.test(name) ||
            (largeDocument.test(name) && fs.lstatSync(src).size > 4 * 1024 * 1024))
        ) {
          return {
            name,
            hash: digest(movablePath(root, parts, name)),
            nameOnly: true,
            notice: '이름만 보고 분류하세요. 모호하면 남기세요.'
          }
        }
        const hash = sorting ? digest(src) : undefined
        const text = excerpt(src)
        const part = page(text, 0, name, word)
        if (sorting) {
          requireSafe(hash === digest(src), '읽는 동안 파일이 달라졌습니다. 다시 확인해 주세요.')
        }
        return { name, ...part, ...(hash ? { hash } : {}) }
      } catch (error) {
        return { name, blocked: true, reason: explain(error) }
      }
    })
    return sorting ? { files, remaining: names.length - files.length } : files
  }
}
