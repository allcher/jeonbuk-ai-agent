import { quizPage } from './quiz-view.mjs'

function check(ok, message) {
  if (!ok) {
    throw new Error(`수업틀 ${message}.`)
  }
}

function label(value, field, length) {
  check(typeof value === 'string' && value.trim(), `${field} 부분을 채워 주세요`)
  const text = value.normalize('NFC').replace(/\s+/gu, ' ').trim()
  check(text.length <= length, `${field}이 너무 깁니다. ${length}자 안으로 줄여 주세요`)
  check(
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Extended_Pictographic}]/u.test(text),
    `${field}에 이모지나 제어 문자를 쓰지 마세요`
  )
  check(!/\d+\s*\/\s*0+(?!\d)/.test(text), `${field}의 분모는 0일 수 없습니다`)
  return text.replace(/(\d)\s*\/\s*(?=\d)/g, '$1/')
}

// Keep exact numerator and denominator even for decimal and mixed-number answers.
function numeric(text, field) {
  const mixed = /^([+-]?)(?:(\d+) )?(\d+)\/(\d+)$/.exec(text)
  if (mixed) {
    const bottom = BigInt(mixed[4])
    const top = BigInt(mixed[3])
    check(bottom && (!mixed[2] || top < bottom), `${field}의 대분수나 분모를 확인하세요`)
    return [(mixed[1] === '-' ? -1n : 1n) * (BigInt(mixed[2] || 0) * bottom + top), bottom]
  }
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) {
    return null
  }
  return [BigInt(text.replace('.', '')), 10n ** BigInt(text.split('.')[1]?.length ?? 0)]
}

function calculate(raw, field) {
  const expression = label(raw, `${field} 계산식`, 96).replaceAll('−', '-')
  const parts = expression.match(/(?:\d+ )?\d+\/\d+|\d+(?:\.\d+)?|[()+*×÷/-]/g)
  const error = `${field} 계산식에는 수와 사칙연산, 괄호만 넣어 주세요`
  check(parts?.join('').replaceAll(' ', '') === expression.replaceAll(' ', ''), error)
  let pos = 0
  function term() {
    const token = parts[pos++]
    if (token === '(') {
      const result = sum()
      check(parts[pos++] === ')', error)
      return result
    }
    if (token === '-' || token === '+') {
      const [a, b] = term()
      return [token === '-' ? -a : a, b]
    }
    const n = numeric(token ?? '', field)
    check(n, error)
    return n
  }
  function product() {
    let [a, b] = term()
    while (['*', '×', '÷', '/'].includes(parts[pos])) {
      const multiply = ['*', '×'].includes(parts[pos++])
      const [c, d] = term()
      check(multiply || c !== 0n, `${field}에서 0으로 나눌 수 없습니다`)
      a *= multiply ? c : d
      b *= multiply ? d : c
    }
    return [a, b]
  }
  function sum() {
    let [a, b] = product()
    while (['+', '-'].includes(parts[pos])) {
      const sign = parts[pos++] === '+' ? 1n : -1n
      const [c, d] = product()
      a = a * d + sign * b * c
      b *= d
    }
    return [a, b]
  }
  const result = sum()
  check(pos === parts.length, error)
  return result
}
const same = (a, b) => a && b && a[0] * b[1] === a[1] * b[0]
const key = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s?!.。]+$/gu, '')
    .replace(/\s+/g, '')

export function quizSet(input, previous) {
  const { title, mode, size = 3, teams = 2, large = false } = { ...previous, ...input }
  check(['quiz', 'board'].includes(mode), 'quiz 또는 board를 골라 주세요')
  check(typeof large === 'boolean', '큰 글씨 여부를 확인하세요')
  check(
    mode !== 'board' || ([3, 4, 5].includes(size) && [2, 3, 4].includes(teams)),
    '판은 한 변 3~5칸, 모둠은 2~4개로 정해 주세요'
  )
  check(
    Array.isArray(input.items) && input.items.length === input.count,
    '요청한 문제 수와 items의 개수가 다릅니다. count와 실제 개수를 맞춰 주세요'
  )
  const items = previous && input.append ? [...previous.items, ...input.items] : input.items
  check(items.length >= 1 && items.length <= 60, '문제는 모두 1~60개로 넣어 주세요')
  const used = new Set()
  const questions = items.map((q, index) => {
    const field = `${index + 1}번`
    const question = label(q?.question, `${field} 물음`, 66)
    check(!used.has(key(question)), `${field} 물음이 앞 문제와 같습니다. 새 문제를 써 주세요`)
    used.add(key(question))
    check(
      Array.isArray(q.wrong) && [2, 3].includes(q.wrong.length),
      `${field} 오답은 두 개나 세 개가 필요합니다`
    )
    const options = [q.answer, ...q.wrong].map((v) => label(v, `${field} 보기 내용`, 30))
    const values = options.map((v) => numeric(v, field))
    for (let i = 1; i < options.length; i++) {
      check(
        !options
          .slice(0, i)
          .some((o, j) =>
            values[i] && values[j] ? same(values[i], values[j]) : key(o) === key(options[i])
          ),
        `${field}에 글이나 값이 같은 보기가 있습니다. 약분한 값도 확인해 주세요`
      )
    }
    const item = {
      question,
      answer: options[0],
      wrong: options.slice(1),
      reason: label(q.reason, `${field} 풀이 내용`, 74)
    }
    if (q.expression !== undefined) {
      const expected = calculate(q.expression, field)
      check(values.every(Boolean), `${field} 계산 문제의 보기는 단위 없이 수로 써 주세요`)
      check(
        same(expected, values[0]),
        `${field} 계산식과 정답이 다릅니다. 정답은 단위 없이 수로 쓰세요`
      )
      item.expression = q.expression.trim()
    }
    return item
  })
  return {
    mode,
    title: label(title, '제목', 24),
    ...(mode === 'board' ? { size, teams } : {}),
    large,
    enlarged:
      large &&
      (input.enlarged === true ||
        (previous?.large === true && input.large === true) ||
        previous?.enlarged === true),
    count: items.length,
    items: questions
  }
}

const marker = '<script type="application/json" id="school-quiz">'
export function readQuiz(html) {
  const start = html.indexOf(marker)
  if (start === -1) {
    return null
  }
  const end = html.indexOf('</script>', start)
  try {
    return quizSet(JSON.parse(html.slice(start + marker.length, end)))
  } catch {
    throw new Error('문제 묶음을 읽을 수 없습니다. 원본 파일을 확인해 주세요.')
  }
}

export function quizSummary(html) {
  const { title, mode, size, teams, large, enlarged, items } = readQuiz(html)
  const kind = mode === 'board' ? `${size}×${size} 빙고 · ${teams}모둠` : '퀴즈'
  return [
    `${title} · ${kind} · ${items.length}문제 · ${enlarged ? '더 큰 글씨' : large ? '큰 글씨' : '보통 글씨'}`,
    ...items.map(
      (q, i) =>
        `${i + 1}. ${q.question}\n정답 ${q.answer} · 오답 ${q.wrong.join(' / ')}\n${q.reason}`
    )
  ].join('\n\n')
}

export function makeQuiz(input, oldText) {
  check(
    typeof input.name === 'string' && /\.html$/i.test(input.name),
    '이름 끝에 .html을 붙여 주세요'
  )
  const prior = oldText === undefined ? null : readQuiz(oldText)
  check(!input.append || prior, '문제를 더하려면 기존 수업틀 파일과 append를 지정해 주세요')
  check(oldText === undefined || prior, '이 파일은 수업틀로 만든 자료가 아닙니다. 새 이름을 쓰세요')
  const data = quizSet(input, prior)
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  return { data, html: quizPage(`${marker}${json}</script>`) }
}
