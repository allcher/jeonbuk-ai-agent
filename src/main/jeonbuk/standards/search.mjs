import math56 from './math-56.json' with { type: 'json' }
import books56 from './books-56.json' with { type: 'json' }
import books34 from './books-34.json' with { type: 'json' }
import books12 from './books-12.json' with { type: 'json' }

const tables = [math56, ...books56, ...books34, ...books12]
const rows = tables.flatMap(({ subject, grades, source, areas }) =>
  areas.flatMap(({ area, standards }) =>
    standards.map((item) => ({
      ...item,
      area,
      subject,
      grades,
      book: source.book,
      notice: source.amendment ? `${source.notice} · ${source.amendment} 일부개정` : source.notice
    }))
  )
)
const normalized = (code) => code.replace(/[‐‑‒–—−﹣]/gu, '-')
const index = new Map(rows.map((s) => [normalized(s.code), s]))
const explanations = new Map()
for (const book of tables) {
  for (const area of book.areas) {
    for (const note of area.explanations) {
      const code = note.text.match(/^\[[246][가-힣]+\d\d[-–]\d\d\]/u)?.[0]
      if (code && standard(code)) {
        explanations.set(normalized(code), note)
      }
    }
  }
}

export function standard(code) {
  return typeof code === 'string' ? index.get(normalized(code)) : undefined
}

export function printedPages(items) {
  const pages = items.flatMap(({ page, endPage }) => (endPage ? [page, endPage] : [page]))
  return `고시 별책에 인쇄된 ${[...new Set(pages)].sort((a, b) => a - b).join(', ')}쪽`
}

export function guidanceFor(items) {
  const codes = items.map((s) => normalized(s.code))
  const notes = codes.map((code) => explanations.get(code)).filter(Boolean)
  const considerations = codes.includes('[6수01-08]')
    ? math56.areas
        .find((a) => a.area === items[0].area)
        ?.considerations.filter((note) => /^(분수의 사칙계산|분수를 통분할 때)/u.test(note.text))
    : undefined
  return {
    ...(notes.length ? { explanations: notes } : {}),
    ...(considerations ? { considerations } : {})
  }
}

// 날짜와 학급 표기는 번호로 보지 않는다. 괄호 없는 번호도 교과 기호가 있을 때 찾는다.
export function standardCodes(text) {
  const value = normalized(text.normalize('NFKC').replace(/[\s\p{Cf}]/gu, ''))
  const matches = value.matchAll(
    /\[(\d{1,2})([가-힣]{1,8})(\d{1,3}-\d{1,3})\]|(\d)([국도사수과실체음미영바슬즐건역정통])(\d{2}-\d{2})/gu
  )
  const codes = []
  for (const m of matches) {
    const subject = m[2] ?? m[5]
    if (!/^(년|월|일|반|학년|학기|교시)$/u.test(subject)) {
      codes.push(`[${m[1] ?? m[4]}${subject}${m[3] ?? m[6]}]`)
    }
  }
  return codes
}

const words = (text) => text.normalize('NFC').replace(/[^가-힣a-z0-9]/giu, '')
const mathWords =
  /자연수|분수|소수|혼합계산|덧셈|뺄셈|곱셈구구|곱셈|나눗셈|어림값|이상|이하|미만|초과|반올림|올림|버림|최대공약수|최소공배수|공약수|공배수|약수|배수|통분|약분|분모|크기|비교|대응관계|비례배분|비례식|백분율|비율|합동|선대칭|점대칭|대칭|직육면체|정육면체|각기둥|각뿔|원기둥|원뿔|전개도|겨냥도|쌓기나무|개수|옆에서|모양|평면도형|직사각형|정사각형|평행사변형|(?:이등변|직각|예각|둔각|정)?삼각형|사다리꼴|마름모|둘레|넓이|단위|원주율|원주|지름|겉넓이|부피|평균|띠그래프|원그래프|막대그래프|꺾은선그래프|그래프|가능성|예상|판단|선분|반직선|직선|각도기|각도|무게|들이|시각|시계|시간|길이|세자리|두자리|세수|100까지|등호|대분수|가분수|진분수/gu
const operation = /덧셈|뺄셈|곱셈|나눗셈/u

// 서로 다른 계산을 같은 소재만으로 추천하지 않는다.
function mathScore(row, query, terms) {
  const text = words(row.text)
  const topic = words(row.topic)
  const operations = terms.filter((s) => operation.test(s))
  if (
    terms.some(
      (s) =>
        ['분수', '소수', '무게', '들이', '길이'].includes(s) &&
        !text.includes(s) &&
        !topic.includes(s)
    )
  ) {
    return 0
  }
  if (
    operations.length &&
    !operations.some((s) => (operation.test(text) ? text : topic).includes(s))
  ) {
    return 0
  }
  if (query.includes('원의넓이') && !text.includes('원의넓이')) {
    return 0
  }
  if (
    (query.includes('분모가같은') && row.grades[1] === 6) ||
    (query.includes('분모가다른') && row.grades[1] !== 6)
  ) {
    return 0
  }
  let score = 0
  for (const term of terms) {
    if (text.includes(term)) {
      score += term.length * 4
    }
    if (topic.includes(term)) {
      score += term.length
    }
  }
  if (terms.length && terms.every((s) => text.includes(s))) {
    score += 10
  }
  if (query.includes(topic)) {
    score += 5
  }
  if (query.includes('비의개념') || query.includes('비와비율') || query === '비') {
    score += text.includes('비의개념') ? 24 : 0
  }
  if (text.includes('몫을') && !query.includes('몫') && !query.includes('자연수')) {
    score -= 5
  }
  if (score > 0 && text.includes('가능성')) {
    for (const form of ['말로', '수로', '예상', '판단']) {
      if (query.includes(form) && text.includes(form)) {
        score += 12
      }
    }
  }
  if (row.grades[1] !== 6 && score > 0) {
    score += related(row, query)
  }
  return score
}

function related(row, query) {
  const body = words(row.text)
  const topic = words(row.topic)
  let score = query.includes(topic) ? 8 : 0
  for (let i = 0; i + 1 < query.length; i++) {
    const pair = query.slice(i, i + 2)
    if (body.includes(pair)) {
      score += 6
      if (i + 2 < query.length && body.includes(query.slice(i, i + 3))) {
        score += 4
      }
    }
    if (topic.includes(pair)) {
      score += 3
    }
  }
  return score
}

const unavailable = { items: [], notice: '아직 없음. 이 학년군과 과목은 확인을 마치지 않았어요.' }
const more = {
  items: [],
  notice: '맞는 성취기준을 찾지 못했어요. 단원에서 배우는 내용을 더 적어 주세요.'
}
const subjectName =
  /국어|도덕|사회|수학|과학|실과|체육|음악|미술|영어|바른\s*생활|슬기로운\s*생활|즐거운\s*생활|건강한\s*생활|창의적\s*체험\s*활동|창체|학교\s*자율\s*시간|보건|진로와\s*직업|정보(?=\s*(?:과목|교과|수업|시간|단원|프로그래밍|성취기준|$))|한국어|일본어|중국어|한문|프랑스어|독일어|스페인어/u

function gradeOf(text) {
  const match = text.match(/(\d+)\s*학년|초(?:등)?\s*([1-6])|(?:^|\s)([1-6])-[12](?:학기|\s|$)/u)
  return match ? Number(match.slice(1).find(Boolean)) : undefined
}

function requestedTopic(input) {
  const parts = input.replace(/더하고\s*빼고/gu, '덧셈과 뺄셈').split(/말고|대신|빼고|아니라/u)
  if (parts.length === 1) {
    return parts[0]
  }
  const target = parts.at(-1).trim()
  if (!target || /분수|소수/u.test(target)) {
    return target
  }
  const kind = parts
    .at(-2)
    .match(/분수|소수/gu)
    ?.at(-1)
  return kind && /덧셈|뺄셈|곱셈|나눗셈|더하기|빼기|곱하기|나누기/u.test(target)
    ? `${kind}${target}`
    : target
}

function explicitStandards(numbers, pool) {
  const chosen = [...new Set(numbers)].map(standard)
  if (chosen.some((row) => !row)) {
    return { items: [], notice: '확인한 고시에 없는 번호가 있어요. 번호를 확인해 주세요.' }
  }
  if (chosen.some((row) => !pool.includes(row))) {
    return { items: [], notice: '적어 주신 번호와 학년군이나 과목이 달라요. 함께 확인해 주세요.' }
  }
  const first = chosen[0]
  if (
    chosen.some(
      (s) => s.grades !== first.grades || s.area !== first.area || s.topic !== first.topic
    )
  ) {
    return {
      items: [],
      notice: '서로 다른 주제의 기준이에요. 이번에 평가할 주제 하나를 골라 주세요.'
    }
  }
  return result(chosen.map((row) => ({ ...row, score: 100 })))
}

export function searchStandards(input, folder = '') {
  if (typeof input !== 'string' || !input.trim() || input.length > 400) {
    return { items: [], notice: '학년과 과목, 단원 이름을 짧게 적어 주세요.' }
  }
  const numbers = standardCodes(input)
  const grade = gradeOf(input) ?? (numbers.length ? undefined : gradeOf(folder))
  const subject = input.match(subjectName)?.[0]
  if (/중학교|고등학교|중등|고등|(?:^|\s)[중고]\s*[1-3](?!\d)/u.test(input)) {
    return unavailable
  }
  let pool = rows.filter(
    (s) =>
      (grade === undefined || s.grades.includes(grade)) &&
      (!subject || words(s.subject) === words(subject))
  )
  if (!pool.length) {
    return unavailable
  }
  if (numbers.length) {
    return explicitStandards(numbers, pool)
  }
  const query = words(
    requestedTopic(input)
      .replace(subjectName, '')
      .replace(
        /초등학교|초등|[0-9]+\s*학년군?|이번에|가르쳐|단원|평가|성취기준|알려줘|만들어|수업|찾아줘/gu,
        ''
      )
  )
    .replace(/더하기|더하고/gu, '덧셈')
    .replace(/빼기|빼는/gu, '뺄셈')
    .replaceAll('곱하기', '곱셈')
    .replaceAll('나누기', '나눗셈')
  const terms = [...new Set(query.match(mathWords))]
  if (
    !subject &&
    /분수|소수|곱셈|나눗셈|덧셈|뺄셈|약분|통분|공약수|공배수|비례식|원주율|그래프|평균|삼각형|사각형|기둥|쌓기나무|직육면체|정육면체|비례배분|약수|배수|반올림|백분율|각도기/u.test(
      query
    )
  ) {
    pool = pool.filter((s) => s.subject === '수학')
  }
  const exact = pool.find((s) => words(s.text) === query)
  if (exact) {
    return result([{ ...exact, score: 100 }])
  }
  const scores = pool
    .map((s) => ({
      ...s,
      score:
        s.subject === '수학' && (terms.length || query === '비')
          ? mathScore(s, query, terms)
          : related(s, query)
    }))
    // ‘태양계’에 ‘태양’만 겹치는 기준을 고르지 않는다. 해설의 온전한 낱말은 아래에서 찾는다.
    .filter(
      (s) => s.score >= 6 && (query.length < 3 || s.score >= 10 || words(s.topic).includes(query))
    )
    .sort((a, b) => b.score - a.score)
  if (!scores.length && query.length >= 3) {
    for (const row of pool) {
      if (words(explanations.get(normalized(row.code))?.text ?? '').includes(query)) {
        scores.push({ ...row, score: 6 })
      }
    }
  }
  const best = scores[0]
  if (!best || (query.length < 2 && query !== '비')) {
    return more
  }
  if (
    !grade &&
    scores.some(
      (s) => s.grades !== best.grades && s.topic === best.topic && s.subject === best.subject
    )
  ) {
    return { items: [], notice: '여러 학년군에 있는 내용이에요. 몇 학년인지 알려 주세요.' }
  }
  return result(
    scores
      .filter(
        (s) =>
          s.grades === best.grades &&
          s.subject === best.subject &&
          s.topic === best.topic &&
          s.area === best.area
      )
      .slice(0, 4)
  )
}

function result(items) {
  const { grades, subject, code } = items[0]
  return {
    items: items.map((item) => ({ ...item, printedPages: printedPages([item]) })),
    recommended: code,
    subject,
    band: `${grades.join('~')}학년군`,
    notice: '고시는 학년군으로 묶어요. 단원과 학년 배치는 교재에서 확인해 주세요.'
  }
}
