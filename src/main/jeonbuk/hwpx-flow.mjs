/** Whether a polished report still reads on: sentences that belong together, and words such as "the table below". */
import { isChange } from './hwpx-cards.mjs'

const sentencesIn = (text) => text.split(/(?<=[다요음임]\.)\s+/u).filter(Boolean)
const isSentence = (text) => /[다요음임]\.?$/u.test(text.trim())
const most = 3
const short = (text) => (text.length > 24 ? `${text.slice(0, 24)}…` : text)

/** Runs of paragraphs that each hold a single sentence; more than three read as scraps. */
export function scraps(blocks) {
  const runs = [[]]
  for (const block of blocks) {
    const alone =
      block.type === 'paragraph' &&
      typeof block.text === 'string' &&
      isSentence(block.text) &&
      sentencesIn(block.text).length === 1
    if (alone) {
      runs.at(-1).push(block)
    } else if (runs.at(-1).length) {
      runs.push([])
    }
  }
  return runs.filter((run) => run.length > most)
}
export const scrapsProblem = (runs) =>
  `한 문장짜리 문단이 넷 이상 이어져 토막으로 읽히는 곳: ${runs
    .map((run) => `‘${short(run[0].text)}’부터 ${run.length}개`)
    .join(
      ', '
    )}. 이어지는 이야기는 줄을 바꾸지 말고 한 paragraph에 이어 쓰고, 나란한 것은 하나씩 bullet으로 쓰세요.`

/** Asked once already, so the sentences are joined rather than refused again. */
export function joinScraps(blocks) {
  // The line put back from the original stays by itself.
  const runs = scraps(blocks).map((run) => run.filter((block) => !block.kept))
  const joined = new Map(
    runs.map((run) => [run[0], { ...run[0], text: run.map((b) => b.text).join(' ') }])
  )
  const gone = new Set(runs.flatMap((run) => run.slice(1)))
  return blocks.filter((block) => !gone.has(block)).map((block) => joined.get(block) ?? block)
}

const noun = '표|결과|기록|한계|방법|기준|까닭|계획'
const between = '(?:(?:있는|나오는|나온|실은|적은|말한|밝힌|본|설명한|정리한) )?'
// "읽은 뒤에" and "수업 뒤의" tell a time, so 뒤 and 앞 only count after a particle that ends a phrase.
const pointer = new RegExp(
  `(?:(?<=^|[.,] ?|[을를이가도] )(?<place>뒤|앞)(?:의|에|에서)|(?<=^|[.,] ?|[은는을를이가도] )(?<side>아래|위)(?:의|에|에서)?|(?<=^|[.,] ?|[은는을를이가도] )(?<next>다음)(?= 표)) ${between}(?<noun>${noun})(?=[을를은는이가에의와과로도처]|\\s|$)`,
  'u'
)
function pointerIn(text) {
  const found = pointer.exec(text)
  if (!found) {
    return undefined
  }
  const { place, side, next, noun } = found.groups
  const word = place ?? side ?? next
  return { word, noun, later: /뒤|아래|다음/u.test(word), said: found[0] }
}

const pairs = (text) => {
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '')
  return new Set(
    Array.from({ length: Math.max(0, letters.length - 1) }, (_, i) => letters.slice(i, i + 2))
  )
}
function alike(a, b) {
  const [own, other] = [pairs(a), pairs(b)]
  return own.size ? [...own].filter((pair) => other.has(pair)).length / own.size : 0
}
const split = (text) => sentencesIn(text).map((sentence) => ({ text: sentence }))
const tableItem = (rows) => ({ table: rows.flat().join(' ') })

/**
 * Sentences that point forward or back to something that now stands on the other side. Only what
 * the order of the original proves is told; anything doubtful is left to the writer.
 */
export function misplacedPointers({ order }, blocks) {
  const original = order.flatMap((item) => (item.rows ? [tableItem(item.rows)] : split(item.line)))
  const written = blocks.flatMap((block) => {
    if (block.type === 'table') {
      return [tableItem([block.headers, ...block.rows])]
    }
    if (block.type === 'numbers') {
      return [{ numbers: true }]
    }
    return typeof block.text === 'string'
      ? split(block.text).map((item) => ({ ...item, block }))
      : []
  })
  const sides = (items, at, later) => {
    const [before, after] = [items.slice(0, at).toReversed(), items.slice(at + 1)]
    return later ? [after, before] : [before, after]
  }
  return written.flatMap((item, at) => {
    const found = item.text && pointerIn(item.text)
    if (!found) {
      return []
    }
    const [near, far] = sides(written, at, found.later)
    const says = (other) => other.text?.includes(found.noun)
    const from = original
      .map((other, index) => ({
        index,
        pointed: other.text && pointerIn(other.text),
        text: other.text
      }))
      .filter(({ pointed }) => pointed?.word === found.word && pointed.noun === found.noun)
      .map((other) => ({ ...other, share: alike(other.text, item.text) }))
      .filter(({ text, share }) => share >= 0.5 || alike(item.text, text) >= 0.6)
      .sort((a, b) => b.share - a.share)[0]
    const wrong = { block: item.block, sentence: item.text, ...found }
    if (!from) {
      // A pointer of the writer's own: wrong only when there is nothing at all on that side.
      const nothing = !near.some((other) => other.table || other.numbers)
      return found.noun === '표' && nothing && far.some((other) => other.table) ? [wrong] : []
    }
    const [wasNear, wasFar] = sides(original, from.index, found.later)
    const moved = (table) => {
      const twins = written.filter((other) => other.table && alike(table.table, other.table) > 0.7)
      return twins.length === 1 && far.includes(twins[0])
    }
    const tables = wasNear.filter((other) => other.table)
    if (found.noun === '표') {
      return tables.length && moved(tables[0]) ? [wrong] : []
    }
    if (near.some(says)) {
      return []
    }
    const told = wasNear.some(says) && !wasFar.some(says) && far.some(says)
    const shown = /결과|기록/u.test(found.noun) && tables.length > 0 && tables.every(moved)
    return told || shown ? [wrong] : []
  })
}
const subject = (word) => `${word}${(word.at(-1).charCodeAt(0) - 0xac00) % 28 ? '이' : '가'}`
export const pointerProblem = ({ sentence, said, noun, later }) =>
  `‘${short(sentence)}’의 ‘${said}’: 가리키는 ${subject(noun)} 이제 이 문장보다 ${later ? '앞' : '뒤'}에 있습니다. 차례에 맞게 고치거나 자리를 가리키는 말을 빼세요.`

/** The one table row that says what the big number turned into, such as 수업 뒤, 17명. */
export function resultRow(blocks) {
  const shown = blocks.find((block) => block.type === 'numbers')
  if (!shown || !isChange(shown.bars)) {
    return undefined
  }
  const [, last] = shown.bars
  const bare = (text) => text.replace(/\s|[(（][^)）]*[)）]|(?<=\d),(?=\d{3})/gu, '')
  const amounts = [`${last.value}${shown.unit ?? ''}`, `${last.value}`]
  const rows = blocks
    .filter((block) => block.type === 'table')
    .flatMap((block) =>
      block.rows.flatMap((row, index) => {
        const when = row.findIndex((cell) => bare(cell) === bare(last.name))
        const fits =
          when !== -1 && row.some((cell, col) => col !== when && amounts.includes(bare(cell)))
        return fits ? [{ block, row: index + 1 }] : []
      })
    )
  return rows.length === 1 ? rows[0] : undefined
}
