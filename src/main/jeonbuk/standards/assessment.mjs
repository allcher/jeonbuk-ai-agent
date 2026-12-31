import { quizSet } from '../quiz.mjs'
import { guidanceFor, standard, standardCodes } from './search.mjs'

const heading = (text) => ({ type: 'heading', text })
const paragraph = (text) => ({ type: 'paragraph', text })
const mathParagraph = (text) => ({ ...paragraph(text), fractions: true })
const blank = (lines) => ({ type: 'blank', lines })
const table = (headers, rows) => ({ type: 'table', headers, rows })
const title = (text) => ({ type: 'title', text })

// 고시에 없는 번호나 봇이 옮긴 원문은 어느 칸에서도 인쇄하지 않는다.
export function checkDraft(input) {
  const pending = [input]
  const codes = new Set()
  while (pending.length) {
    const value = pending.pop()
    if (typeof value === 'string') {
      for (const code of standardCodes(value)) {
        codes.add(code)
      }
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) {
        pending.push(item)
      }
    }
  }
  if ([...codes].some((code) => !standard(code))) {
    throw new Error(
      '확인한 고시에 없는 성취기준 번호가 있어 저장하지 않았어요. 번호를 빼고 다시 작성해 주세요.'
    )
  }
  if (codes.size) {
    throw new Error('성취기준 번호와 글은 고른 표에서 넣어요. 초안에서는 번호와 원문을 빼 주세요.')
  }
}

function draftText(value, label, max) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\p{Cc}\p{Cf}\p{Cs}\ufffe\uffff]/u.test(value)
  ) {
    throw new Error(`${label}을 한 줄로 ${max}자 안에 써 주세요.`)
  }
  return value.trim()
}

function gcd(a, b) {
  return b ? gcd(b, a % b) : a
}

function fraction([a, b, op, c, d]) {
  const common = (b * d) / gcd(b, d)
  const left = a * (common / b)
  const right = c * (common / d)
  const n = op === '+' ? left + right : left - right
  const divisor = gcd(n, common)
  const answer = common === divisor ? String(n / divisor) : `${n / divisor}/${common / divisor}`
  const first = `${a}/${b}`
  const second = `${c}/${d}`
  const expression = `${first} ${op} ${second}`
  const rawAnswer = `${n}/${common}`
  const solution = `${left}/${common} ${op} ${right}/${common} = ${rawAnswer}`
  return { expression, solution, answer, rawAnswer, first, second }
}

function problems(same) {
  const operands = same
    ? [
        [2, 9, '+', 4, 9],
        [7, 8, '-', 3, 8],
        [3, 10, '+', 2, 10],
        [9, 12, '-', 4, 12]
      ]
    : [
        [1, 3, '+', 1, 4],
        [5, 6, '-', 1, 3],
        [3, 8, '+', 1, 6],
        [7, 10, '-', 1, 4]
      ]
  const questions = operands.map(fraction)
  // 통분한 풀이와 별도로 기존 퀴즈의 정수 분수 계산기로 식과 답을 대조한다.
  quizSet({
    title: '분수의 덧셈과 뺄셈',
    mode: 'quiz',
    count: questions.length,
    items: questions.map(({ expression, solution, answer }) => ({
      question: expression,
      expression,
      answer,
      wrong: ['0', '1'],
      reason: solution
    }))
  })
  return questions
}

const fractionWorksheet = (codes) => codes.includes('[6수01-08]') || codes.includes('[4수01-15]')

export function assessmentPlan(items) {
  const codes = items.map((s) => s.code)
  if (!fractionWorksheet(codes)) {
    return {
      ...guidanceFor(items),
      worksheet:
        '학생 스스로 관찰하거나 표현하고 까닭을 설명하는 활동을 activity에 쓰세요. 한 가지 정답을 요구하는 문제는 내지 마세요.'
    }
  }
  const same = codes.includes('[4수01-15]')
  const steps = [
    '길이를 더하는 두 문제와 빼는 두 문제를 풉니다. 끈과 리본의 길이를 구하고 식이나 그림으로 풀이를 보입니다.',
    same
      ? '분모가 같을 때 분자끼리 계산하는 까닭을 설명합니다.'
      : '분모가 다른 분수를 통분하는 까닭을 설명합니다.'
  ]
  if (codes.includes('[6수01-07]')) {
    steps.push('두 분수의 크기를 비교합니다.')
  }
  if (codes.includes('[6수01-06]')) {
    steps.push('두 번째 식의 답을 약분하고 크기가 같은 이유를 설명합니다.')
  }
  return { ...guidanceFor(items), worksheet: steps.join(' ') }
}

function fractionActivity(codes) {
  const same = codes.includes('[4수01-15]')
  const questions = problems(same)
  const [add, subtract, sum, difference] = questions
  const lines = codes.length > 2 ? 3 : 4
  const teacher = [
    paragraph(
      same
        ? '풀이와 정답 · 한 조각의 크기가 무엇을 뜻하는지 살펴보세요.'
        : '풀이와 정답 · 크기가 같은 분수도 맞아요. 공통분모를 다르게 정해도 됩니다.'
    ),
    {
      ...table(
        ['번호', same ? '풀이' : '통분한 풀이', '정답'],
        questions.map((q, i) => [String(i + 1), q.solution, `${same ? q.rawAnswer : q.answer} m`])
      ),
      fractions: true
    }
  ]
  const student = [
    paragraph('네 문제를 풀고 어떻게 계산했는지 식이나 그림으로 보여 주세요.'),
    heading('1. 두 끈을 이으면'),
    mathParagraph(
      `빨간 끈 ${add.first} m와 파란 끈 ${add.second} m를 겹치지 않게 이었어요. 전체 길이는 몇 m인가요?`
    ),
    mathParagraph(`${add.expression}  =  __________ m`),
    blank(lines),
    heading('2. 남은 리본은'),
    mathParagraph(
      `리본 ${subtract.first} m에서 ${subtract.second} m를 잘라 썼어요. 남은 리본은 몇 m인가요?`
    ),
    mathParagraph(`${subtract.expression}  =  __________ m`),
    blank(lines),
    heading('3. 두 색 테이프의 길이를 더해 보세요'),
    mathParagraph(`${sum.expression}  =  __________ m`),
    blank(lines),
    heading('4. 두 나무 막대의 길이 차를 구해 보세요'),
    mathParagraph(`${difference.expression}  =  __________ m`),
    blank(lines),
    heading('5. 친구에게 설명해 보세요'),
    table(
      [
        same
          ? '분모가 같을 때 분자끼리만 더하거나 빼는 까닭은 무엇인가요?'
          : '분수를 더하거나 빼기 전에 분모를 같게 하는 까닭은 무엇인가요?'
      ],
      [['']]
    )
  ]
  const notes = []
  if (codes.includes('[6수01-07]')) {
    student.push(
      paragraph('두 번째 식에서 어느 분수가 더 큰가요? 그렇게 생각한 까닭을 써 보세요.'),
      blank(2)
    )
    notes.push('통분하면 5가 2보다 커서 앞의 분수가 더 큽니다.')
  }
  if (codes.includes('[6수01-06]')) {
    student.push(
      paragraph('두 번째 식의 답을 약분하고 처음 답과 크기가 같은 까닭을 말해 보세요.'),
      blank(2)
    )
    notes.push('차는 3으로 약분합니다.')
  }
  if (notes.length) {
    teacher.push(paragraph(`2번 · ${notes.join(' ')}`))
  }
  teacher.push(paragraph('설명 예 · 한 조각의 크기가 같으면 조각의 수를 더하거나 뺄 수 있습니다.'))
  return { teacher, student }
}

function openActivity(activity) {
  const instruction = draftText(activity, '학생이 할 일', 140)
  if (
    /정답|해답|모범\s*답|예시\s*답|풀이\s*예|답은|(?:답|풀이)\s*[:：]|[=+÷×]|\d\s*[/−-]\s*\d/u.test(
      instruction.normalize('NFKC')
    )
  ) {
    throw new Error('학생이 직접 탐구할 활동만 적어 주세요. 계산 문제나 정답은 넣지 마세요.')
  }
  return {
    teacher: [heading('학생 활동'), paragraph(instruction)],
    student: [
      heading('해 보기'),
      paragraph(instruction),
      blank(6),
      heading('설명하기'),
      paragraph('내가 한 일과 그렇게 생각한 까닭을 글이나 그림으로 나타내세요.'),
      blank(5)
    ]
  }
}

export function assessment(codes, input) {
  const selected = codes.map(standard)
  const first = selected[0]
  if (
    !first ||
    selected.some(
      (s) => !s || s.grades !== first.grades || s.area !== first.area || s.topic !== first.topic
    )
  ) {
    throw new Error('확인한 표에서 이번에 평가할 성취기준을 골라 주세요.')
  }
  checkDraft(input)
  const task = draftText(input.task, '평가 과제', 140)
  const levels = ['high', 'middle', 'low'].map((key, i) => [
    ['상', '중', '하'][i],
    draftText(input[key], '평가 기준', 90)
  ])
  if (new Set(levels.map((row) => row[1])).size !== 3) {
    throw new Error('상·중·하에서 관찰할 수 있는 차이를 나누어 써 주세요.')
  }
  const { teacher, student } = fractionWorksheet(codes)
    ? fractionActivity(codes)
    : openActivity(input.activity)
  const headingText = first.topic
  return [
    {
      blocks: [
        title(`${headingText} · 교사용 평가`),
        paragraph(`성취기준 · ${first.subject} ${first.grades.join('~')}학년군 · ${first.area}`),
        ...selected.map((s) => paragraph(`${s.code} ${s.text}`)),
        paragraph(
          `${first.notice} ${first.book} · ${[...new Set(selected.flatMap((s) => (s.endPage ? [s.page, s.endPage] : [s.page])))].join(', ')}쪽`
        ),
        paragraph(`평가 과제 · ${task}`),
        table(['수준', '상·중·하 기준표 · 선생님이 고칠 초안'], levels),
        ...teacher
      ]
    },
    {
      worksheet: true,
      blocks: [title(`${headingText} · 활동지`), ...student]
    }
  ]
}
