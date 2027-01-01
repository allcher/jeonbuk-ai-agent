const sentences = (line) => line.trim().split(/(?<=[다요음임][.!?])\s+/u)
const plain = (text) => text.replace(/[^\p{L}\p{N}]/gu, '')
function brief(text) {
  if (text.length <= 12) {
    return text
  }
  const space = text.lastIndexOf(' ', 11)
  return `${text.slice(0, space < 7 ? 11 : space)}…`
}
const complete = /[다요음임][.!?]?$/u
const joint = /[가-힣](?<!라|다|보|리|려)(?:고|며|는데|지만),?\s/gu
const cause = /(?:기 때문에|므로|어서|아서|해서|라서|워서|여서|져서|[았었였했]기에),?\s/u
const long = (text) =>
  text.length >= 110 || (text.length >= 80 && (text.match(joint)?.length ?? 0) >= 3)

// Compare a connecting verb with the closing one, including contractions like 기다리 → 기다려.
function repeated(text) {
  const sequence =
    /(?:^|\s)(?:그)?(다음|이후|먼저|다시|통해|위해|통하여|위하여)(?:에는|에|은|는)?(?=[,\s]).*?\s\1(?=[,\s])/u.exec(
      text
    )
  if (sequence) {
    return sequence[1]
  }
  const end = text.split(/\s+/u).at(-1)
  for (const [, stem] of text.matchAll(
    /(?:^|\s)([가-힣]{2,}?)(?:하|했|하였|었|았)?(?:고|며|면서|는데),?\s/gu
  )) {
    const last = stem.charCodeAt(stem.length - 1) - 0xac00
    const contracted =
      last % (21 * 28) === 20 * 28
        ? stem.slice(0, -1) + String.fromCharCode(0xac00 + last - 14 * 28)
        : stem
    if (
      [stem, contracted].some(
        (part) =>
          end.startsWith(part) &&
          /^(?:하|해|했|한|되|됐|어|아|었|았|보|봤|다|[습입]니다)/u.test(end.slice(part.length))
      )
    ) {
      return stem
    }
  }
}

function actorsChange(text) {
  const caused = /(?:게|도록)\s*(?:하였|했|한|하[는였]|지도했|지도하였|시켰)/u.exec(text)
  if (!caused) {
    return false
  }
  const before = text.slice(0, caused.index)
  const actions = [...before.matchAll(/([가-힣])(?:고|으며|는데),?\s/gu)]
  for (const match of actions.toReversed()) {
    // A past-tense ending (final ㅆ) before the causative, without a new subject.
    if ((match[1].charCodeAt(0) - 0xac00) % 28 !== 20) {
      continue
    }
    const rest = before.slice(match.index + match[0].length)
    return !/^[가-힣]{2,}(?<!에|로|서|오|하|있|받|보|읽|쓰)(?:은|는|이|가)\s/u.test(rest)
  }
  return false
}

function reasons(text, detached, reading, previous) {
  const why = []
  const also = /[가-힣]+지도(?=\s*(?:않|못))/u.exec(text)
  const link =
    /^(?:이렇게|그렇게|이로써|그러므로|그 때문에|따라서|그래서|이에 따라|그 결과)(?=[,\s])/u.exec(
      text
    )
  const split = reading && long(text)
  if (
    also &&
    (split || detached || !/않|못|아니|없/u.test(previous)) &&
    !/지도\s*(?:않|못).*지도\s*(?:않|못)/u.test(text)
  ) {
    why.push(`‘${also[0]}’ 앞말 의존`)
  } else if (link && (detached || split)) {
    why.push(`‘${link[0]}’ 앞말 의존`)
  }
  const repeat = repeated(text)
  if (repeat) {
    why.push(`‘${repeat}’ 겹침`)
  }
  if (actorsChange(text)) {
    why.push('행동한 이와 시킨 이 구분')
  }
  const because = cause.exec(text)
  const first = text.search(joint)
  if (
    because &&
    first >= 0 &&
    first < because.index &&
    /어렵|어려|힘들|수 없|판단|단정|결론|알 수/u.test(text)
  ) {
    why.push('까닭과 판단을 두세 문장으로')
  } else if (long(text)) {
    why.push('길어서 나누기')
  }
  return why
}

/** At save time check the sentences in their new surroundings, only where the draft survives. */
export function rewrites(original, blocks) {
  const reading = !blocks
  const rows =
    blocks ??
    original.order.map(({ line }) =>
      line ? { type: complete.test(line) ? 'paragraph' : 'heading', text: line } : { type: 'table' }
    )
  const source = reading ? '' : original.lines.map(plain).join('\n')
  const findings = []
  for (const [i, block] of rows.entries()) {
    if (!['paragraph', 'bullet', 'number'].includes(block.type)) {
      continue
    }
    const before = rows[i - 1]?.type
    const summary = /\d.*(?:늘|줄|증가|감소|높|낮|차이|많|적었|같았)/u.test(block.text)
    const alone =
      before === 'table' &&
      block.type === 'paragraph' &&
      !summary &&
      (!rows[i + 1] || rows[i + 1].type === 'heading') &&
      block.text.length <= 38 &&
      !/^(?:※|주[:.)]|출처|자료[: ])/u.test(block.text)
    const parts = sentences(block.text)
    for (const [at, text] of parts.entries()) {
      if (!reading && !source.includes(plain(text).slice(0, -2))) {
        continue
      }
      const detached = at === 0 && (block.type !== 'paragraph' || before !== 'paragraph')
      const why = reasons(text, detached, reading, parts[at - 1] ?? rows[i - 1]?.text ?? '')
      if (alone && parts.length === 1) {
        why.push('표 밑 한 줄은 앞 설명에 합치기')
      }
      if (why.length) {
        findings.push({ block, text, why, hint: `‘${brief(text)}’ ${why.join('·')}` })
      }
    }
  }
  return findings
}
