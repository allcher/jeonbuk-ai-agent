/** The top of a polished document: what was made, the subtitle below it, and what the numbers count. */
const things =
  '프로그램|소프트웨어|시뮬레이션|누리집|사이트|웹|앱|게임|놀이|교구|도구|장치|기구|모형|카드|보드|꾸러미|자료|교재|학습지|활동지|활동|수업안|영상|지도|그림책|안내서|화면'
const thing = new RegExp(`(?:${things})`, 'u')
const making = new RegExp(
  `(?<![가-힣])[가-힣]*(${things})[을를]? (?:[가-힣]+ )?(?:만들|만든|개발|제작|꾸며|꾸민)|(?:만든|개발한|제작한) ([가-힣]*(?:${things}))`,
  'u'
)
const program = /(?<![가-힣])(?:교육용 )?(프로그램|소프트웨어|시뮬레이션)/u
// "…를 배우는 프로그램" says what somebody does with it; "수치는" does not.
const doing = new RegExp(
  `(?:[하되보쓰적찾읽풀듣짓]|[가-힣][이리기우르치키누피])(?:는|며|면서|고) (?:[^.·]{0,24})(?:${things})`,
  'u'
)

// A line that ends in one of these tells of a lesson or a paper, not of the thing that was made.
const account =
  /(?:수업|기록|보고|보고서|이야기|사례|결과|과정|관찰|연구|글)(?:이다|입니다|임)?\.?\s*(?:\([^)]*\))?$/u

const wordsOf = (text) => (text.match(/[\p{L}\p{N}]{2,}/gu) ?? []).map((word) => word.slice(0, 2))
const isShort = (line) => line !== undefined && line.length <= 80
const isHeading = (line) => isShort(line) && line.length <= 40 && !/[.다]$/u.test(line)

/** The line between the title and the first heading, when there is one. */
function subtitleOf([, line, next]) {
  const plain = isShort(line) && !/^\s*(?:\d+[.)]|[가-하][.)]|[①-⑳ⅠⅡⅢ□○◦■●-])/u.test(line)
  return plain && (isHeading(next) || next === undefined) ? line : undefined
}
/** What the original says was made, or nothing for rules, minutes and the like. */
function madeIn({ lines }) {
  const done = lines
    .flatMap((line) => line.split(/(?<=[다.])\s/u))
    .filter((line) => !/아직|못|보려/u.test(line))
  const found = done.map((line) => making.exec(line)).find(Boolean)
  const name = found?.[1] ?? found?.[2]
  return name ?? (lines.some((line) => /만든 것|개발/u.test(line)) ? '자료' : undefined)
}

/** Words of the original that answer who, does what, and learns what. */
function hintsFrom({ lines, tables }) {
  const text = lines.join('\n')
  const who = /(?:(?:초등|중|고등)학교 )?\d학년(?: 학생)?|학생들?|어린이|아이들/u.exec(text)?.[0]
  const acts = tables
    .filter(([headers]) => /하는 일|기능|활동|할 수 있는/u.test(headers[0] ?? ''))
    .flatMap(([, ...rows]) => rows.map(([cell]) => cell))
  const aim = lines
    .flatMap((line) => line.split(/(?<=[가-힣](?:고|며|면서|는데|하면|지만|니다|다\.)),?\s/u))
    .find(
      (part) =>
        /수 있(?:도록|게)|하도록|위해|위하여|배우|익히/u.test(part) &&
        /배우|익히|이해|설명|까닭|근거|생각|연습|찾/u.test(part)
    )
  return [
    who,
    acts[0],
    /^.{8,60}?(?:도록|있게|위해|위하여)/u.exec(aim ?? '')?.[0] ?? aim?.slice(0, 60)
  ]
    .filter(Boolean)
    .map((part) => `‘${part.trim()}’`)
}

const repeats = (lead, subtitle) => {
  const own = wordsOf(subtitle)
  return own.filter((word) => wordsOf(lead).includes(word)).length * 2 >= own.length
}

/** Why the line under the title does not yet say what this is, in words the bot can act on. */
export function leadProblem(lead, original) {
  const made = madeIn(original)
  const subtitle = subtitleOf(original.lines)
  const known = new Set(wordsOf(`${original.lines[0] ?? ''} ${(made && subtitle) ?? ''}`))
  const fresh = new Set(wordsOf(lead ?? '').filter((word) => !known.has(word)))
  const copied = lead !== undefined && fresh.size < (made ? 2 : 1)
  const named = thing.test(lead ?? '') || !account.test(lead ?? '')
  if (lead !== undefined && (made ? named && (doing.test(lead) || !copied) : !copied)) {
    return undefined
  }
  const why =
    lead === undefined
      ? 'title 다음에 lead를 한 줄 넣어 주세요.'
      : copied
        ? '원문의 제목이나 부제를 옮긴 줄입니다.'
        : '무엇을 만들었는지가 없습니다.'
  if (!made) {
    return `${why} 무엇에 관한 글인지 원문에 있는 말로 80자 이내 한 문장을 새로 쓰세요.`
  }
  const [body, top] = [original.lines.slice(2), original.lines.slice(0, 2)].map((lines) =>
    lines.join('\n')
  )
  const name = (program.exec(body) ?? program.exec(top))?.[1] ?? made
  const hints = hintsFrom(original)
  return [
    why,
    `‘누가 무엇을 하며 무엇을 배우는 ${name}’인지 80자 이내 한 문장으로 새로 쓰세요.`,
    hints.length
      ? `원문의 ${hints.join(', ')} 같은 말로 쓰고, 없는 사실은 더하지 마세요.`
      : '원문에 있는 말로만 쓰세요.',
    ...(copied && subtitle && repeats(lead, subtitle)
      ? ['지금 lead에 쓴 부제는 그 아래 paragraph로 옮기세요.']
      : [])
  ].join(' ')
}

const pairs = (text) => {
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '')
  return Array.from({ length: Math.max(0, letters.length - 1) }, (_, i) => letters.slice(i, i + 2))
}
const disclaimer = /(?:모두|전부|수치|내용|이름)[^.]{0,20}(?:예시|가상|지어낸|모의)[^.]{0,8}$/u

// Contests ask for these to be hidden, so leaving them out may be on purpose.
const personal =
  /[가-힣]{2,}(?:초등학교|중학교|고등학교|초|중|고)(?![가-힣])(?!\s*\d)|교사|소속|성명|작성자|이름\s*:/u

/** The subtitle and lines such as "수치는 모두 예시입니다" that the new document no longer holds. */
export function droppedLines({ lines }, blocks) {
  const subtitle = subtitleOf(lines)
  const wanted = lines.filter(
    (line) =>
      (line === subtitle && line.length >= 12 && !personal.test(line)) ||
      (isShort(line) && disclaimer.test(line.replace(/입니다|이다|\./gu, '')))
  )
  const written = blocks
    .filter((block) => typeof block?.text === 'string' && block.type !== 'title')
    .map((block) => new Set(pairs(block.text)))
  return wanted
    .map((line) =>
      line
        .split(/\s*[·|]\s*/u)
        .filter((part) => {
          const own = pairs(part)
          const held = (set) => own.filter((pair) => set.has(pair)).length >= own.length * 0.8
          return own.length && !written.some(held)
        })
        .join(' · ')
    )
    .filter(Boolean)
}

/** The name a table of the original gives to these numbers, when only one name fits. */
function nameOf({ bars, unit = '' }, { tables }) {
  if (!Array.isArray(bars) || !bars.length || !bars.every((bar) => bar?.name?.trim?.())) {
    return undefined
  }
  const bare = (text) => String(text).replace(/\s|[(（][^)）]*[)）]/gu, '')
  const shows = (cell, { value }) =>
    [`${value}${unit}`, `${value}`].includes(bare(cell ?? '').replaceAll(',', ''))
  const names = new Set()
  for (const [headers, ...rows] of tables) {
    // Each bar on a line of its own: 살펴본 내용 | 수업 전 | 9명
    const found = bars.map((bar) =>
      rows.flatMap((row) => {
        const when = row.findIndex((cell) => bare(cell) === bare(bar.name))
        const at = row.findIndex((cell, col) => col !== when && shows(cell, bar))
        const label = row.filter((cell, col) => col !== when && col !== at && /[가-힣]/u.test(cell))
        return when !== -1 && at !== -1 ? [label.join(' ') || headers[at]] : []
      })
    )
    found[0]
      .filter((name) => found.every((list) => list.includes(name)))
      .forEach((name) => names.add(name))
    // Each bar in a column of its own: 까닭을 쓴 학생 | 9명 | 17명
    const columns = bars.map((bar) => headers.findIndex((cell) => bare(cell) === bare(bar.name)))
    if (columns.every((col) => col > 0)) {
      rows
        .filter((row) => bars.every((bar, i) => shows(row[columns[i]], bar)))
        .forEach((row) => names.add(row[0]))
    }
  }
  const [name] = names
  return names.size === 1 && name && name.length <= 40 ? name : undefined
}
export const nameNumbers = (blocks, original) =>
  blocks.map((block) => {
    const unnamed = block?.type === 'numbers' && !String(block.text ?? '').trim()
    const text = unnamed ? nameOf(block, original) : undefined
    return text ? { ...block, text } : block
  })
