import { mkdirSync, readFileSync, readSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import sax from 'sax'
import { intakeName } from './catalog.mjs'
import { report, sortingRoot } from './arrange.mjs'
import { roomMember } from './workroom.mjs'
import { safeRoot } from './locations.mjs'
import { digest, excerpt, movablePath, requireSafe, withFile } from './folder.mjs'

const maxText = 4 * 1024 * 1024
const photo = /\.(jpe?g|png|gif|heic)$/i

// 발표 자료는 기존 문서 읽기에서 이름만 나오므로 슬라이드 본문만 읽는다.
function slideText(path) {
  const bytes = withFile(path, maxText, (fd) => readFileSync(fd))
  let size = 0
  const slides = unzipSync(bytes, {
    filter(entry) {
      if (!/^ppt\/slides\/slide\d+\.xml$/.test(entry.name)) {
        return false
      }
      size += entry.originalSize
      requireSafe(size <= maxText)
      return true
    }
  })
  const lines = []
  for (const xml of Object.values(slides)) {
    const parser = sax.parser(true, { xmlns: true })
    let reading = false
    parser.onopentag = (node) => {
      reading = node.local === 't' && node.uri.endsWith('/drawingml/2006/main')
    }
    parser.ontext = parser.oncdata = (text) => {
      if (reading) {
        lines.push(text)
      }
    }
    parser.onclosetag = () => {
      reading = false
    }
    parser.write(strFromU8(xml)).close()
  }
  return lines.join(' ').trim()
}

function day(year, month, date) {
  const stamp = new Date(Date.UTC(+year, +month - 1, +date))
  return stamp.getUTCMonth() + 1 === +month && stamp.getUTCDate() === +date
    ? stamp.toISOString().slice(0, 10)
    : undefined
}

// 사진 자체를 해석하지 않고 촬영 날짜(DateTimeOriginal)만 읽는다.
function takenOn(path) {
  const header = withFile(path, 200 * 1024 * 1024, (fd, size) => {
    const bytes = Buffer.alloc(Math.min(size, 128 * 1024))
    return bytes.subarray(0, readSync(fd, bytes))
  })
  const start = header.indexOf('Exif\0\0')
  const png = header.indexOf('eXIf')
  if (start === -1 && png === -1) {
    return
  }
  const data = header.subarray(start !== -1 ? start + 6 : png + 4)
  const little = data.toString('ascii', 0, 2) === 'II'
  const number = (offset, length) =>
    little ? data.readUIntLE(offset, length) : data.readUIntBE(offset, length)
  if (number(2, 2) !== 42) {
    return
  }
  function field(offset, tag) {
    const end = offset + 2 + number(offset, 2) * 12
    requireSafe(end <= data.length)
    for (let i = offset + 2; i < end; i += 12) {
      if (number(i, 2) === tag) {
        return number(i + 8, 4)
      }
    }
  }
  const main = number(4, 4)
  const date = field(field(main, 0x8769) ?? main, 0x9003)
  if (date) {
    const match = /^(\d{4}):(\d\d):(\d\d) /.exec(data.toString('ascii', date, date + 19))
    if (match) {
      return day(match[1], match[2], match[3])
    }
  }
}

export async function sortingDetails(files, entry) {
  const { name } = entry
  const title = name.slice(0, -extname(name).length)
  const image = photo.test(name)
  let text = entry.text
  try {
    const path = movablePath(files.root(), [], name)
    if (!entry.hash) {
      // 내용이 손상돼도 원본 확인이 되는 문서라면 직접 고를 수 있다.
      entry.hash = digest(path)
      return { title, unreadable: true }
    }
    if (image) {
      return { title, image, date: takenOn(path) }
    }
    if (/\.pptx$/i.test(name)) {
      text = slideText(path)
    } else if (/\.pdf$/i.test(name)) {
      text = (await files.pages([], name)).map((page) => page.text).join('\n')
    } else if (/\.xlsx$/i.test(name) && !entry.nameOnly) {
      // A single read avoids reparsing every sheet for each page or mixing two versions.
      text = excerpt(path)
      if (text.length > 24000) {
        return { title, text: entry.text, partial: true }
      }
    } else if (entry.next) {
      let next = entry.next
      while (next && next < 24000) {
        const part = files.read([], name, next)
        text += typeof part === 'string' ? part : part.text
        next = part.next
      }
      if (next) {
        return { title, unreadable: true }
      }
    }
    if (text?.trim()) {
      return { title, text }
    }
  } catch {
    if (image && entry.hash) {
      return { title, image }
    }
  }
  return { title, unreadable: true }
}

function summary(report) {
  const moved = report.files.filter((item) => item.location && !item.restored)
  const places = new Set(moved.map((item) => item.location)).size
  const outcome = moved.length
    ? `파일 ${report.files.length}개 중 ${moved.length}개를 폴더 ${places}곳에 옮겼어요.`
    : `파일 ${report.files.length}개를 그대로 뒀어요.`
  const waiting = report.files.filter((item) => item.uncertain).length
  const notice = waiting ? ` ${waiting}개는 정리 결과에서 자리를 골라 주세요.` : ''
  const more = report.remaining
    ? ` ${report.remaining}개가 더 있어요. 한 번 더 정리를 부탁해 주세요.`
    : ''
  return {
    summary: report.files.length
      ? `${outcome}${notice}${more}`
      : '작업실의 ‘정리할 파일’에 자료를 넣어 주세요.'
  }
}

// 두 봇이 같은 정리 기록을 쓰며, 고른 답은 대화로 보내지 않는다.
export function createSorting(catalog, folders, activity, filesChanged, membership) {
  let working = false
  async function run(actor, signal, reply) {
    const root = catalog.data.intake
    requireSafe(
      roomMember(root) && basename(root) === intakeName,
      '작업실 안의 정리할 파일 폴더를 확인해 주세요.'
    )
    requireSafe(!working, '정리 중이에요. 잠시만 기다려 주세요.')
    working = true
    try {
      const targets = catalog.data.folders.filter((row) => roomMember(row.root))
      const runFolder = (method, args) => folders.run(root, method, args, signal)
      const previous = report(catalog.profile)
      const waiting = previous?.workroom && previous.files.some((item) => item.uncertain)
      if (!reply && waiting && sortingRoot(catalog.profile, previous.id) === root) {
        filesChanged()
        return previous
      }
      let scan
      let choices = []
      if (reply) {
        requireSafe(
          waiting &&
            previous.id === reply.id &&
            Array.isArray(reply.answers) &&
            reply.answers.length > 0 &&
            reply.answers.length <= 40,
          '정리 결과가 바뀌었어요. 다시 확인해 주세요.'
        )
        choices = reply.answers.map((answer) => {
          const file = previous.files.find((item) => item.uncertain && item.name === answer?.name)
          requireSafe(file, '답을 기다리는 파일만 골라 주세요.')
          const row = targets.find((target) => target.id === answer.folderId)
          requireSafe(answer.folderId === undefined || row, '작업실 안에서 폴더를 골라 주세요.')
          return {
            name: file.name,
            recipient: row?.name,
            reason: row ? '선생님이 고른 폴더예요' : file.reason
          }
        })
        scan = { workroom: true, answer: true, previous: reply.id }
      } else {
        scan = { ...(await runFolder('scan', [])), workroom: true }
        if (!scan.files.length && previous?.workroom && previous.undoable && !previous.remaining) {
          return { files: [] }
        }
      }
      const result = await runFolder('arrange', [scan, choices, targets])
      filesChanged()
      for (const file of result.files) {
        if (
          !file.location ||
          file.restored ||
          (reply && !choices.some((choice) => choice.name === file.name))
        ) {
          continue
        }
        if (
          !reply &&
          previous?.remaining &&
          previous.files.some((item) => item.name === file.name)
        ) {
          continue
        }
        const destination = [file.location, file.savedAs].filter(Boolean).join(' / ')
        activity.record(actor, '옮김', `${file.name} → ${destination}`)
      }
      return result
    } finally {
      working = false
    }
  }
  return {
    async start(row, signal, turn) {
      requireSafe(
        row.role === 'assistant' || roomMember(row.root),
        '작업실 안의 봇에게 부탁해 주세요.'
      )
      if (turn?.sortResult) {
        return turn.sortResult
      }
      const result = await run(row.name, AbortSignal.any([membership(), signal]))
      const message = summary(result)
      if (turn) {
        turn.sortResult = message
        if (result.undoable) {
          turn.changed = true
        }
      }
      return message
    },
    answer: (input) => run('선생님', membership(), input)
  }
}

export function connectSorting(desk, rooms) {
  if (!rooms.sorting) {
    return
  }
  const handle = desk.handle
  desk.handle = async (input, window) => {
    if (input?.action !== 'sortAnswer') {
      return handle(input, window)
    }
    const sorting = await rooms.sorting.answer(input)
    return { ...desk.snapshot(), sorting }
  }
}

export function prepareIntake(desktop, profile, places, mode) {
  requireSafe(desktop && desktop === places.known[0], '바탕 화면의 위치를 확인해 주세요.')
  const stem = join(desktop, intakeName)
  if (mode === 'existing') {
    return { root: safeRoot(stem, profile, places) }
  }
  for (let n = mode === 'another' ? 2 : 1; n <= 100; n++) {
    const path = n === 1 ? stem : `${stem} (${n})`
    const candidate = safeRoot(path, profile, places, { allowMissingLeaf: true })
    try {
      mkdirSync(candidate)
      return { root: safeRoot(candidate, profile, places) }
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error
      }
      if (mode !== 'another') {
        return { existing: true }
      }
    }
  }
  throw new Error('같은 이름의 폴더가 많습니다. 바탕 화면에서 이름을 바꿔 주세요.')
}
