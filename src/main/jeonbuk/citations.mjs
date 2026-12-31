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

const part = /^(?:(.+?)\s+)?(?:파일\s*)?(\d{1,4})\s*쪽(?:\s*[,·/]\s*종이\s*(\d{1,4})\s*쪽)?$/
function named(file, documents) {
  const matches = documents.filter((doc) => title(file) && title(doc.name).includes(title(file)))
  return matches.length === 1 ? matches[0] : undefined
}

export function checkCitations(answer, documents) {
  if (typeof answer !== 'string' || answer.length > 65536) {
    return false
  }
  let previous
  for (const raw of answer.split('\n')) {
    const cited = new Set()
    const sources = []
    const pageNumbers = new Set()
    let invalid = false
    function verify(group) {
      let current = cited.size ? cited : previous
      for (const text of group.split(/\s*[/;](?!\s*종이)\s*/)) {
        const match = part.exec(text.trim().replace(/^(?=\d+\s*쪽)/, '파일 '))
        if (!match) {
          invalid = true
          break
        }
        const [, label, n, paper] = match
        const file =
          label && label !== '파일'
            ? named(label, documents)
            : current?.size === 1
              ? [...current][0]
              : undefined
        const page = file?.pages[Number(n) - 1]
        if (!page?.text || (paper != null && page.paper !== Number(paper))) {
          invalid = true
          break
        }
        pageNumbers.add(Number(n))
        cited.add(file)
        current = cited
        sources.push(calendar([page.section, page.text].join('\n').normalize('NFKC')))
      }
      return ''
    }
    let claim = raw.replace(/[（(]([^()（）\n]{1,650}쪽)[)）]/g, (original, group) =>
      /(?:파일|종이)\s*\d+\s*쪽/.test(group) || /\s+\d+\s*쪽$/.test(group)
        ? verify(group)
        : original
    )
    for (const doc of documents) {
      if (!claim.includes(doc.name)) {
        continue
      }
      const at = claim.indexOf(doc.name)
      const suffix = claim
        .slice(at + doc.name.length)
        .match(/^\s+파일\s*\d{1,4}\s*쪽(?:\s*[,·/]\s*종이\s*\d{1,4}\s*쪽)?/)
      if (suffix) {
        claim = claim.replace(doc.name + suffix[0], verify(doc.name + suffix[0]))
      }
    }
    if (invalid || /(?:파일|종이)\s*\d+\s*쪽/.test(claim)) {
      return false
    }
    if (cited.size) {
      claim = claim.replace(/같은 (?:문서|파일)\s*(\d+)쪽/g, (text, n) =>
        pageNumbers.has(Number(n)) ? '' : text
      )
      if (!supported(claim, sources.join('\n'))) {
        return false
      }
      previous = cited
    }
  }
  return !!previous
}
