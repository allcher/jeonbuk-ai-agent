import { createHash } from 'node:crypto'
import { labelsFor } from './hwpx-labels.mjs'

export const maxText = 2000

export function uniqueOverlap(text, word, start, end) {
  if (start < 0 || end > text.length || end <= start || end - start > maxText) {
    return
  }
  const left = Math.max(0, start - word.length + 1)
  const range = text.slice(left, end + word.length - 1)
  const at = range.indexOf(word)
  if (at !== -1 && !range.includes(word, at + 1)) {
    return left + at
  }
}

// Paragraph order includes empty paragraphs. Editing an earlier paragraph can change XML offsets.
export function placeToken(section, group, at, length) {
  const { para, part } = group
  const address = [
    section.document,
    para.name,
    section.paragraphs,
    para.number,
    para.id,
    part,
    para.cell?.row,
    para.cell?.col,
    para.header,
    labelsFor(group)
  ]
  group.stamp ??= createHash('sha256').update(JSON.stringify(address)).update(group.text)
  const span = `${para.number}.${part}.${at}.${length}`
  const stamp = group.stamp.copy().update(`\0${span}`).digest().readUIntBE(0, 6)
  return `${span}.${stamp}`
}

// Only carry untouched ranges through replacements whose old and new text we know.
export function moveTokens(tokens, selected, expected, before, after) {
  if (!tokens?.size) {
    return
  }
  for (const [group, edits] of Map.groupBy(selected, (m) => m.group)) {
    const { section } = edits[0]
    const next = { ...group, text: expected.get(group), stamp: undefined }
    for (const [key, token] of tokens) {
      const [number, part, start, length] = token.split('.').map(Number)
      if (
        number !== group.para.number ||
        part !== group.part ||
        placeToken(section, group, start, length) !== token
      ) {
        continue
      }
      if (edits.some(({ at }) => at < start + length && at + before.length > start)) {
        tokens.delete(key)
        continue
      }
      const count = edits.filter(({ at }) => at < start).length
      const moved = start + count * (after.length - before.length)
      tokens.set(key, placeToken(section, next, moved, length))
    }
  }
}
