import { readFileSync, readdirSync } from 'node:fs'
import { check, folder, movablePath, requireSafe, withFile } from './folder.mjs'

const pictures = /\.(?:png|jpe?g)$/i
export const isPicture = (name) => typeof name === 'string' && pictures.test(name)

export function listPictures(root, parts) {
  return readdirSync(folder(root, parts), { withFileTypes: true })
    .filter((entry) => entry.isFile() && isPicture(entry.name))
    .map((entry) => entry.name)
    .slice(0, 40)
}

const unreadable = '사진을 읽을 수 없습니다. PNG나 JPG로 다시 저장한 사진을 폴더에 넣어 주세요.'

/** Size of a JPEG, and its bytes without the camera's notes, which can hold the place it was taken. */
function jpeg(bytes) {
  const kept = [bytes.subarray(0, 2)]
  let at = 2
  let size
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const kind = bytes[at + 1]
    if (kind === 0xda) {
      kept.push(bytes.subarray(at))
      break
    }
    const end = at + 2 + bytes.readUInt16BE(at + 2)
    const part = bytes.subarray(at, end)
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      size = { height: part.readUInt16BE(5), width: part.readUInt16BE(7) }
    }
    if (kind === 0xe1) {
      requireSafe(
        !turned(part),
        '옆으로 돌아간 사진입니다. 사진을 열어 바로 세워 다시 저장한 뒤 폴더에 넣어 주세요.'
      )
    } else if (kind !== 0xed && kind !== 0xfe) {
      kept.push(part)
    }
    at = end
  }
  return { ...size, bytes: Buffer.concat(kept), extension: 'jpg' }
}

function turned(part) {
  if (part.subarray(4, 10).toString('latin1') !== 'Exif\0\0') {
    return false
  }
  const tiff = part.subarray(10)
  const little = tiff.subarray(0, 2).toString('latin1') === 'II'
  const short = (at) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
  const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)
  for (let i = 0; i < short(start); i++) {
    const at = start + 2 + i * 12
    if (short(at) === 0x0112) {
      return short(at + 8) !== 1
    }
  }
  return false
}

export function readPicture(root, parts, name) {
  const file = movablePath(root, parts, name)
  requireSafe(isPicture(name) && check(file, false, true), `${name} 사진이 폴더에 없습니다.`)
  const bytes = withFile(file, 3 * 1024 * 1024, (fd) => readFileSync(fd))
  let picture
  try {
    if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
      const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
      picture = { width, height, bytes, extension: 'png' }
    } else if (bytes.readUInt16BE(0) === 0xffd8) {
      picture = jpeg(bytes)
    }
  } catch (error) {
    if (error?.message?.startsWith('옆으로')) {
      throw error
    }
  }
  requireSafe(picture?.width > 0 && picture.height > 0, unreadable)
  return picture
}
