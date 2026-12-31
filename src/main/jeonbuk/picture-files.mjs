import { createHash } from 'node:crypto'
import { writeFileSync, unlinkSync, statSync, readSync } from 'node:fs'
import { check, requireSafe, digest, movablePath, withFile } from './folder.mjs'

const namePattern = /^수업 그림 \d\d-\d\d \d{4}(?: \([1-9]\d{0,3}\))?\.png$/
function picturePath(files, name) {
  requireSafe(typeof name === 'string' && namePattern.test(name))
  return movablePath(files.root(), [], name)
}

function stamp(file) {
  const stat = statSync(file, { bigint: true })
  return [stat.dev, stat.ino, stat.birthtimeNs, stat.mtimeNs].join('-')
}

export function writePicture(files, data, previous = []) {
  const bytes = Buffer.from(data)
  requireSafe(
    bytes.length <= 16 * 1024 * 1024 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    '그림을 읽을 수 없습니다. 전북AI의 결과를 확인해 주세요.'
  )
  const date = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const base = `수업 그림 ${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`
  const hash = createHash('sha256').update(bytes).digest('hex')
  for (let i = 1; i <= 1000; i++) {
    const name = i > 1 ? `${base} (${i}).png` : `${base}.png`
    if (previous.includes(name)) {
      continue
    }
    const file = picturePath(files, name)
    if (check(file, false, true)) {
      continue
    }
    try {
      writeFileSync(file, bytes, { flag: 'wx', flush: true })
    } catch (e) {
      if (e.code === 'EEXIST') {
        continue
      }
      throw e
    }
    requireSafe(
      digest(file) === hash,
      '그림을 저장하는 동안 파일이 달라졌습니다. 폴더를 확인해 주세요.'
    )
    return { name, hash, stamp: stamp(file) }
  }
  throw new Error('같은 이름의 그림이 너무 많습니다. 폴더를 확인해 주세요.')
}

export function usePicture(files, record, undo = false) {
  const file = picturePath(files, record.name)
  const warning = '그림이 바뀌었거나 옮겨져 그대로 두었습니다. 폴더에서 확인해 주세요.'
  requireSafe(check(file, false, true) && stamp(file) === record.stamp, warning)
  if (undo) {
    requireSafe(digest(file) === record.hash && stamp(file) === record.stamp, warning)
    unlinkSync(file)
    return
  }
  return withFile(file, 16 * 1024 * 1024, (fd, size) => {
    const bytes = Buffer.alloc(size)
    let at = 0
    while (at < size) {
      const length = readSync(fd, bytes, at, size - at, at)
      requireSafe(length > 0, warning)
      at += length
    }
    requireSafe(createHash('sha256').update(bytes).digest('hex') === record.hash, warning)
    return `data:image/png;base64,${bytes.toString('base64')}`
  })
}
