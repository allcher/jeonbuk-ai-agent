import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

const mime = 'application/hwp+zip'
const maxXml = 32 * 1024 * 1024
const localHeader = 0x04034b50
const directoryHeader = 0x02014b50
const trailer = 0x06054b50
const descriptor = 0x08074b50
const invalid = '문서가 손상됐거나 지원하지 않는 한글 파일입니다. 원본은 그대로 두었습니다.'

function check(condition) {
  if (!condition) {
    throw new Error(invalid)
  }
}

function endOfDirectory(bytes) {
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === trailer && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) {
      return i
    }
  }
  throw new Error(invalid)
}

function readEntries(bytes, end) {
  const count = bytes.readUInt16LE(end + 10)
  const directory = bytes.readUInt32LE(end + 16)
  check(
    count > 0 &&
      count <= 10000 &&
      bytes.readUInt32LE(end + 4) === 0 &&
      bytes.readUInt16LE(end + 8) === count
  )
  check(directory + bytes.readUInt32LE(end + 12) === end)
  const entries = new Map()
  let at = directory
  let total = 0
  for (let i = 0; i < count; i++) {
    check(at + 46 <= end && bytes.readUInt32LE(at) === directoryHeader)
    const length = bytes.readUInt16LE(at + 28)
    const next = at + 46 + length + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)
    check(next <= end && bytes.readUInt16LE(at + 34) === 0)
    const record = bytes.subarray(at, next)
    const local = record.readUInt32LE(42)
    const nameBytes = record.subarray(46, 46 + length)
    const name = nameBytes.toString('utf8')
    const flags = record.readUInt16LE(8)
    const method = record.readUInt16LE(10)
    const packed = record.readUInt32LE(20)
    const size = record.readUInt32LE(24)
    total += size
    check(total <= 512 * 1024 * 1024 && !entries.has(name) && !/[\0\ufffd]/.test(name))
    check(local + 30 <= directory && bytes.readUInt32LE(local) === localHeader)
    check(bytes.readUInt16LE(local + 6) === flags && bytes.readUInt16LE(local + 8) === method)
    check(
      bytes.readUInt16LE(local + 26) === length &&
        nameBytes.equals(bytes.subarray(local + 30, local + 30 + length))
    )
    if (flags & 0x41 || /^META-INF\/.*signatures?.*\.xml$/i.test(name)) {
      throw new Error('암호나 전자 서명이 있는 문서는 고치지 않습니다.')
    }
    const start = local + 30 + length + bytes.readUInt16LE(local + 28)
    check(start + packed <= directory)
    entries.set(name, { name, record, local, start, packed, size, method, flags })
    at = next
  }
  check(at === end)
  const order = [...entries.values()].sort((a, b) => a.local - b.local)
  for (const [index, item] of order.entries()) {
    item.end = order[index + 1]?.local ?? directory
    let next = item.start + item.packed
    check(next <= item.end)
    const streamed = (item.flags & 8) !== 0
    if (streamed && next + 4 <= item.end && bytes.readUInt32LE(next) === descriptor) {
      next += 4
    }
    const stats = streamed ? next : item.local + 14
    check(
      stats + 12 <= item.end &&
        bytes.subarray(stats, stats + 12).equals(item.record.subarray(16, 28))
    )
    item.tail = streamed ? next + 12 : next
    item.descriptor = streamed ? next : undefined
  }
  check(order[0].local === 0 && order[0].name === 'mimetype' && order[0].method === 0)
  return { entries, order }
}

// Rewriting a whole ZIP through zipSync also recompresses pictures and untouched sections.
export function hwpxArchive(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const end = endOfDirectory(bytes)
  const { entries, order } = readEntries(bytes, end)
  function read(name) {
    const item = entries.get(name)
    check(item && item.size <= maxXml && [0, 8].includes(item.method))
    const packed = bytes.subarray(item.start, item.start + item.packed)
    let raw
    try {
      raw =
        item.method === 0
          ? packed
          : inflateRawSync(packed, { maxOutputLength: Math.max(1, item.size) })
    } catch {
      throw new Error(invalid)
    }
    check(raw.length === item.size && crc32(raw) === item.record.readUInt32LE(16))
    return raw
  }
  check(read('mimetype').toString() === mime)
  const sections = [...entries.keys()]
    .filter((name) => /^Contents\/section\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  check(
    sections.length > 0 && sections.reduce((n, name) => n + entries.get(name).size, 0) <= maxXml
  )

  function replace(changes) {
    const pieces = []
    const records = new Map()
    let offset = 0
    function append(part) {
      pieces.push(part)
      offset += part.length
    }
    for (const item of order) {
      const record = Buffer.from(item.record)
      records.set(item.name, record)
      record.writeUInt32LE(offset, 42)
      const next = changes.get(item.name)
      if (!next || read(item.name).equals(next)) {
        append(bytes.subarray(item.local, item.end))
        continue
      }
      check(
        (sections.includes(item.name) ||
          item.name === 'Preview/PrvText.txt' ||
          item.name === 'Contents/header.xml') &&
          next.length <= maxXml
      )
      const packed = item.method === 0 ? next : deflateRawSync(next)
      const header = Buffer.from(bytes.subarray(item.local, item.start))
      record.writeUInt32LE(crc32(next), 16)
      record.writeUInt32LE(packed.length, 20)
      record.writeUInt32LE(next.length, 24)
      if (item.descriptor === undefined || header.readUInt32LE(18) !== 0) {
        record.copy(header, 14, 16, 28)
      }
      append(header)
      append(packed)
      if (item.descriptor !== undefined) {
        append(bytes.subarray(item.start + item.packed, item.descriptor))
        append(record.subarray(16, 28))
      }
      append(bytes.subarray(item.tail, item.end))
    }
    const footer = Buffer.from(bytes.subarray(end))
    footer.writeUInt32LE(offset, 16)
    for (const name of entries.keys()) {
      append(records.get(name))
    }
    append(footer)
    return Buffer.concat(pieces, offset)
  }
  return { sections, read, replace, has: (name) => entries.has(name) }
}
