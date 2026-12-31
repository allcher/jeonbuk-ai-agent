import { printedGap } from './page-reader.mjs'

const norm = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s*·․‧•ㆍ._-]/g, '')
const title = (text) => norm(text.replace(/\.(pdf|hwpx?)$/i, ''))
function calendar(text) {
  const expanded = text.replace(/[’'‘](\d{2})\s*년/g, '20$1년')
  let year
  return expanded.replace(
    /((?:19|20)\d\d)\s*(?:년|[./-](?=\s*\d))|(?<![\d.])(\d{1,2})\.\s*(\d{1,2})\.(?=\s*\([월화수목금토일]\))/g,
    (all, explicit, month, day, offset) => {
      if (explicit) {
        year = explicit
        return all
      }
      return !year || /\d{4}\.\s*$/.test(expanded.slice(0, offset))
        ? all
        : `${year}.${month}.${day}.`
    }
  )
}
function dates(text) {
  return [
    ...text.matchAll(
      /(?<!\d)(?:(\d{4})\s*(?:년|[./-])\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})(?!\d)/g
    )
  ].filter((d) => d[1] || d[0].includes('월') || d[0].includes('/'))
}
function supported(line, source) {
  const body = source.normalize('NFKC').replace(/(\d),(?=\d{3})/g, '$1')
  const numbers = body.match(/\d+/g) ?? []
  const claim = line.replace(/^\s*(?:#{1,6}\s*|\d+[.)]\s+)/, '').replace(/(\d),(?=\d{3})/g, '$1')
  for (const number of claim.match(/\d+/g) ?? []) {
    if (!numbers.some((n) => Number(n) === Number(number))) {
      return false
    }
  }
  const compact = norm(body)
  const dated = body.replace(
    /(\d{4})\s*(?:년|[./-])\s*(\d{1,2})\s*(?:월|[./-])\s*\d{1,2}[일.]?\s*(?:\([월화수목금토일]\))?\s*[~∼～]\s*(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})(?!\d)/g,
    (range, year, start, month, day) =>
      Number(start) <= Number(month) ? `${range} ${year}.${month}.${day}` : range
  )
  for (const match of dates(claim)) {
    if (
      !dates(dated).some(
        (d) => (!match[1] || d[1] === match[1]) && +d[2] === +match[2] && +d[3] === +match[3]
      )
    ) {
      return false
    }
  }
  for (const match of claim.matchAll(
    /[가-힣A-Za-z]{1,24}(?:계획서|보고서|신청서|동의서|확인서|요약서|서약서|추천서|명세서|증명서|공문|목록표|제출서|명부|체크리스트|작품집|분과)/gu
  )) {
    if (!compact.includes(norm(match[0]))) {
      return false
    }
  }
  return true
}

const pagesText =
  '(?:파일\\s*)?(\\d{1,4}(?:(?:\\s*쪽)?\\s*[,·~∼～–-]\\s*\\d{1,4})*)\\s*쪽(?:\\s*[,·/]\\s*종이\\s*(\\d{1,4}(?:\\s*[~∼～–-]\\s*\\d{1,4})?)\\s*쪽)?$'
const pagesOnly = new RegExp(`^()${pagesText}`)
const pagesNamed = new RegExp(`^(.+?)\\s+${pagesText}`)
const bareList = /^\d{1,4}\s*(?:쪽)?(?:\s*[,/;·~∼～–-]\s*\d{1,4}\s*(?:쪽)?)*$/
const heading = /^[\s>#*_-]*근거\s*[*_]*\s*[:：]/
function named(file, documents) {
  const matches = documents.filter((doc) => title(file) && title(doc.name).includes(title(file)))
  return matches.length === 1 ? matches[0] : undefined
}
// '9~10', '16, 41' and '9쪽~10쪽' all name every page they cover.
function numbersOf(text) {
  const found = []
  for (const one of text.replace(/쪽/g, '').split(/[,·]/)) {
    const [from, to = from] = one.split(/[~∼～–-]/).map(Number)
    if (!(from > 0) || to < from || to - from > 9) {
      return
    }
    for (let n = from; n <= to; n++) {
      found.push(n)
    }
  }
  return found
}
function readGroup(group, documents, fallback) {
  const cites = []
  let last = fallback
  for (const text of group.split(/(?<=쪽)\s*[,/;·]\s*(?!\s*종이)/)) {
    const match = pagesOnly.exec(text.trim()) ?? pagesNamed.exec(text.trim())
    const pages = match && numbersOf(match[2])
    if (!pages) {
      return
    }
    const file = match[1] ? named(match[1], documents) : last
    if (!file || pages.some((n) => !file.pages[n - 1]?.text)) {
      return
    }
    const paper = match[3] && numbersOf(match[3])
    if (
      match[3] &&
      (paper?.length !== pages.length || pages.some((n, i) => file.pages[n - 1].paper !== paper[i]))
    ) {
      return
    }
    last = file
    cites.push({ file, pages })
  }
  return cites
}
// A word added in brackets that the cited pages lack but another page has: two pages were merged.
function borrowed(claim, source, cites) {
  const plain = norm(source)
  for (const [, inside] of claim.matchAll(/[（(]([^()（）\n]{2,20})[)）]/g)) {
    const word = norm(inside)
    if (!/^[가-힣a-z\d]{2,}$/.test(word) || plain.includes(word)) {
      continue
    }
    const pages = cites.flatMap(({ file }) =>
      file.pages.filter((p) => norm(p.text).includes(word)).map((p) => p.page)
    )
    if (pages.length) {
      return { word: inside, pages: [...new Set(pages)] }
    }
  }
}
const ending =
  /(?:에서|에게|으로|까지|부터|이나|이며|합니다|됩니다|입니다|은|는|이|가|을|를|의|에|로|와|과|도|만)$/
// The words of a line sit together on its page. A page with far more of them is the likely source,
// as when the printed number was written instead of the file's.
function elsewhere(claim, cites) {
  const words = [...new Set((claim.match(/[가-힣]{2,}/g) ?? []).map((w) => w.replace(ending, '')))]
    .filter((w) => w.length > 1)
    .map(norm)
  const held = (text) => words.filter((word) => text.includes(word)).length
  const own = held(
    cites.flatMap((x) => x.pages.map((n) => norm(x.file.pages[n - 1].text))).join(' ')
  )
  let best
  for (const file of new Set(cites.map((x) => x.file))) {
    for (const page of file.pages) {
      const count = held(norm(page.text))
      if (count > (best?.count ?? own * 2 + 1)) {
        best = { page: page.page, count }
      }
    }
  }
  return best?.page
}
function readHeading(line, documents) {
  const files = []
  let rest = line
  for (const doc of documents.toSorted((a, b) => b.name.length - a.name.length)) {
    if (rest.includes(doc.name)) {
      files.push(doc)
      rest = rest.replaceAll(doc.name, '')
    }
  }
  const gaps = files.map((doc) => printedGap(doc.pages))
  const wrongGap = Array.from(rest.matchAll(/(\d+)(?:\s*쪽)?\s*(작|적|큽|크|큰)?/g)).some(
    ([, n, way]) =>
      !gaps.some(
        (gap) =>
          gap !== undefined &&
          Math.abs(gap) === Number(n) &&
          (!way || /[작적]/.test(way) === gap > 0)
      )
  )
  return { files, wrong: wrongGap || /\.(?:pdf|hwpx?)(?![a-z])/i.test(rest) }
}

export function auditCitations(answer, documents) {
  const cited = []
  const problems = []
  const lines = answer.split('\n')
  const declared = new Set()
  for (const [index, line] of lines.entries()) {
    if (heading.test(line)) {
      const { files, wrong } = readHeading(line, documents)
      files.forEach((file) => declared.add(file))
      if (wrong || !files.length) {
        problems.push({ line: index + 1, why: '첫머리의 파일 이름이나 찍힌 번호 안내가 다릅니다' })
      }
    }
  }
  const candidates = declared.size ? [...declared] : documents
  let previous
  for (const [index, raw] of lines.entries()) {
    if (heading.test(raw)) {
      continue
    }
    const cites = []
    let invalid = false
    function verify(group) {
      const usual = declared.size ? (declared.size === 1 ? candidates[0] : undefined) : previous
      const found = readGroup(group, candidates, cites.at(-1)?.file ?? usual)
      if (found) {
        cites.push(...found)
      }
      return found
    }
    let claim = raw.replace(/[（(]([^()（）\n]{1,650}쪽)[)）]/g, (original, group, at) => {
      const alone = bareList.test(group.trim())
      const last = /^[\s.。*_|]*$/.test(raw.slice(at + original.length))
      if (
        alone
          ? !last && !/[\s.。*]/.test(raw[at - 1] ?? ' ')
          : !/(?:\s|파일|종이)\d{1,4}[\d\s쪽종이,/;·~∼～–-]*$/.test(group)
      ) {
        return original
      }
      if (verify(group)) {
        return ''
      }
      // With the file named at the top, '(본문 10쪽)' inside a sentence is a length, not a source.
      if (!alone && !last && declared.size && !/(?:파일|종이)\s*\d/.test(group)) {
        return original
      }
      invalid = true
      return ''
    })
    for (const doc of documents) {
      const at = claim.indexOf(doc.name)
      const suffix =
        at !== -1 &&
        claim
          .slice(at + doc.name.length)
          .match(/^\s+파일\s*\d{1,4}\s*쪽(?:\s*[,·/]\s*종이\s*\d{1,4}\s*쪽)?/)
      if (suffix) {
        invalid ||= !verify(doc.name + suffix[0])
        claim = claim.replace(doc.name + suffix[0], '')
      }
    }
    if (invalid || /(?:파일|종이)\s*\d+\s*쪽/.test(claim)) {
      problems.push({ line: index + 1, why: '적힌 쪽을 파일에서 찾을 수 없습니다' })
    }
    if (!cites.length) {
      continue
    }
    const numbers = new Set(cites.flatMap((x) => x.pages))
    const files = new Set(cites.map((x) => x.file))
    previous = files.size === 1 ? cites[0].file : undefined
    claim = claim.replace(/같은 (?:문서|파일)\s*(\d+)쪽/g, (text, n) =>
      numbers.has(Number(n)) ? '' : text
    )
    const source = cites
      .flatMap(({ file, pages }) => pages.map((n) => file.pages[n - 1]))
      .map((page) => calendar([page.section, page.text].join('\n').normalize('NFKC')))
      .join('\n')
    cited.push({ line: index + 1, claim: claim.trim(), source, cites })
    const extra = borrowed(claim, source, cites)
    const better = elsewhere(claim, cites)
    if (!supported(claim, source)) {
      problems.push({ line: index + 1, why: '숫자, 날짜나 서류 이름이 적힌 쪽에 없습니다' })
    } else if (extra) {
      problems.push({
        line: index + 1,
        why: `‘${extra.word}’은(는) 적힌 쪽이 아니라 ${extra.pages.join(', ')}쪽에 있습니다`
      })
    } else if (better) {
      problems.push({ line: index + 1, why: `적힌 쪽보다 ${better}쪽의 글과 훨씬 많이 맞습니다` })
    }
  }
  return { cited, problems }
}

export function checkCitations(answer, documents) {
  if (typeof answer !== 'string' || answer.length > 65536) {
    return false
  }
  const { cited, problems } = auditCitations(answer, documents)
  return cited.length > 0 && !problems.length
}
