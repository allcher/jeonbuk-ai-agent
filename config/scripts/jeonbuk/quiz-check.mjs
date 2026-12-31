import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { locations } from '../../../src/main/jeonbuk/locations.mjs'
import { createWorkspaces } from '../../../src/main/jeonbuk/workspaces.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { makeQuiz, readQuiz } from '../../../src/main/jeonbuk/quiz.mjs'

assert.equal(process.env.ORCA_BACKGROUND_LAUNCH, '1')
const base = mkdtempSync(join(resolve(process.argv[2]), 'quiz-'))
console.log(base)
const folder = join(base, '수업'),
  profile = join(base, '앱')
mkdirSync(folder)
mkdirSync(profile)
const question = (expression, answer, wrong, reason) => ({
  question: `${expression}의 값은 얼마일까요?`,
  expression,
  answer,
  wrong,
  reason
})
const common = [
  question('1/3 + 1/6', '1/2', ['2/9', '1/3', '2/3'], '1/3을 2/6로 바꾸면 3/6, 즉 1/2입니다.'),
  question('3/4 + 1/2', '1 1/4', ['1', '1 1/2', '3/8'], '3/4에 2/4를 더하면 5/4입니다.'),
  question('2/5 + 1/5', '3/5', ['3/10', '2/5', '4/5'], '분모는 그대로 두고 분자끼리 더합니다.'),
  question('1/4 + 1/8', '3/8', ['2/12', '1/8', '3/4'], '1/4은 2/8이므로 2/8과 1/8을 더합니다.'),
  question('1 1/3 + 2/3', '2', ['1 2/3', '1 3/4', '3'], '1/3과 2/3은 합해서 1이 됩니다.'),
  question('2/3 + 1/2', '1 1/6', ['3/5', '1 1/5', '5/6'], '4/6과 3/6을 더하면 7/6입니다.'),
  question('1/2 + 2/5', '9/10', ['3/7', '4/5', '7/10'], '분모를 10으로 맞추면 5/10과 4/10입니다.'),
  question('3/8 + 3/8', '3/4', ['3/16', '1/2', '7/8'], '6/8을 2로 약분하면 3/4입니다.'),
  question(
    '1 1/4 + 1 1/4',
    '2 1/2',
    ['2', '2 1/4', '3 1/2'],
    '자연수끼리 더한 2와 분수끼리 더한 1/2을 합칩니다.'
  )
]
const quiz = {
  name: '분수 덧셈 퀴즈.html',
  title: '분수의 덧셈',
  mode: 'quiz',
  items: common.slice(0, 5),
  count: 5
}
const board = {
  ...quiz,
  name: '모둠 분수 빙고.html',
  mode: 'board',
  teams: 3,
  size: 3,
  items: common,
  count: 9
}
const one = { ...quiz, count: 1, items: [common[0]] }
for (const bad of [
  { count: 2 },
  { items: [common[0], common[0]], count: 2 },
  { teams: 5, mode: 'board' },
  ...[
    { answer: '2/5' },
    { expression: '1÷0' },
    { expression: '1 + 글' },
    { wrong: ['2/4', '1/5'] },
    { wrong: ['0.5', '2'] },
    { wrong: ['가', '가 '] },
    { reason: ' ' },
    { wrong: ['1'] },
    { question: '가'.repeat(67) },
    { answer: '나'.repeat(31) }
  ].map((patch) => ({ items: [{ ...common[0], ...patch }] }))
]) {
  assert.throws(() => makeQuiz({ ...one, ...bad }), /수업틀/)
}
const literal = {
  question: '</script><b>글</b>',
  answer: '<보기>',
  wrong: ['하나', '둘'],
  reason: '<풀이>'
}
const escaped = makeQuiz({ ...one, items: [literal] }).html
assert.ok(!escaped.includes(literal.question))
assert.deepEqual(readQuiz(escaped).items[0], literal)
const long = {
  question: '가'.repeat(66),
  answer: '가'.repeat(30),
  wrong: ['나'.repeat(30), '다'.repeat(30), '라'.repeat(30)],
  reason: '마'.repeat(74)
}
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QUIZ_CHROMIUM || undefined,
  args: ['--disable-background-networking', '--renderer-process-limit=2']
})
const page = await browser.newPage({ offline: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') {
    errors.push(m.text())
  }
})
page.on('request', (r) => {
  if (r.url().startsWith('http')) {
    errors.push(r.url())
  }
})
const dimensions = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 }
]
async function inspectLesson(html) {
  for (const viewport of dimensions) {
    await page.setViewportSize(viewport)
    await page.setContent(html)
    const result = await page.evaluate(() => window.checkQuizLayout())
    if (result) {
      return `수업틀 ${result} 길이 오류입니다.`
    }
  }
  return 'ok'
}
let yes = false,
  asks = 0
const service = openWorkspaceService(process.cwd(), profile, locations())
const workspace = createWorkspaces({
  profile,
  folders: service,
  sessionBot: () => 'class',
  lookup: () => null,
  approve: async () => {
    asks++
    return yes
  },
  requireKey() {},
  inspectLesson
})
try {
  const subtract = question('3/4 - 1/2', '1/4', ['3/8', '1/2'], '통분하여 빼면 1/4입니다.')
  subtract.question = '3/4 − 1/2의 값은?'
  await page.setContent(makeQuiz({ ...one, items: [subtract] }).html)
  assert.equal(await page.locator('h2 .frac').count(), 2)
  workspace.catalog.attach(folder, { name: '수업', id: 'class' })
  workspace.catalog.save({ ...workspace.catalog.data, askChanges: true })
  const ticket = workspace.tickets.issue('대화')
  workspace.tickets.started(ticket, { onExit() {} })
  const save = (args) => workspace.operate(ticket, 'school_quiz', args, () => true)
  await save(quiz)
  await save(board)
  const read = (name) => readFileSync(join(folder, name), 'utf8')
  const before = read(board.name)
  const added = Array.from({ length: 5 }, (_, i) =>
    question(`${i + 2} + 1/2`, `${i + 2} 1/2`, ['1/2', '1/4'], '자연수 옆에 1/2을 씁니다.')
  )
  const patch = { name: board.name, append: true, large: true, items: added, count: 5 }
  assert.match(await save(patch), /승인이 없어/)
  assert.equal(before, read(board.name))
  yes = true
  assert.equal((await save(patch)).count, 14)
  assert.equal(asks, 2)
  const edited = read(board.name)
  const data = readQuiz(edited)
  assert.equal(data.large, true)
  assert.equal(makeQuiz({ ...patch, count: 0, items: [] }, edited).data.enlarged, true)
  assert.deepEqual(data.items.slice(0, 9), common)
  const change = (await service.run(folder, 'status', [[]])).change
  await service.run(folder, 'restore', [change.id])
  assert.equal(read(board.name), before)
  const tooTall = long
  const report = []
  const cases = [
    ['quiz', read(quiz.name)],
    ['board', before],
    ['extra', edited],
    ['max', makeQuiz({ ...board, teams: 4, size: 5, large: true }).html],
    ['four', makeQuiz({ ...board, size: 4, teams: 2 }).html],
    ...[3, 4, 5].flatMap((size) =>
      [2, 3, 4]
        .filter(
          (teams) =>
            ![
              [3, 3],
              [4, 2],
              [5, 4]
            ].some(([s, t]) => size === s && teams === t)
        )
        .map((teams) => [`fair-${size}-${teams}`, makeQuiz({ ...board, size, teams }).html])
    ),
    ['long', makeQuiz({ ...one, items: [long] }).html],
    ['text', escaped]
  ]
  for (const [label, html] of cases) {
    for (const viewport of dimensions) {
      await page.setViewportSize(viewport)
      await page.setContent(html)
      if (viewport.width === 1366) {
        await page.screenshot({ path: join(base, `${label}.png`) })
      }
      const result = await page.evaluate(playThrough)
      report.push({ label, ...viewport, ...result })
      console.log(label, viewport.width, result)
      if (viewport.width === 1366) {
        await page.screenshot({ path: join(base, `${label}-end.png`) })
      }
    }
  }
  await assert.rejects(
    save({ ...one, large: true, name: '너무긴.html', items: [tooTall] }),
    /1번 문제/
  )
  assert.throws(() => read('너무긴.html'), /ENOENT/)
  assert.deepEqual(errors, [])
  writeFileSync(join(base, '확인.json'), JSON.stringify(report, null, 2))
} finally {
  workspace.tickets.close()
  await service.close()
  await browser.close()
}

function playThrough() {
  const $ = (s) => document.querySelector(s)
  const all = (s) => [...document.querySelectorAll(s)]
  const { mode, items, size, teams } = JSON.parse($('#school-quiz').textContent)
  const board = mode === 'board'
  const seen = new Set()
  const slots = [0, 0, 0, 0]
  let answers = 0
  function check(ok, m) {
    if (!ok) {
      throw new Error(m)
    }
  }
  function fits() {
    check(
      document.documentElement.scrollHeight <= innerHeight + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1,
      `화면 넘침 ${document.documentElement.scrollHeight}`
    )
    for (const node of all('.choice,.feedback,.cell,.math,h2,.frac,.primary')) {
      check(
        node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1,
        `영역 초과 ${node.className}`
      )
    }
  }
  function text(el) {
    const copy = el.cloneNode(true)
    for (const f of copy.querySelectorAll('.frac')) {
      f.replaceWith(` ${f.firstChild.textContent}/${f.lastChild.textContent}`)
    }
    return copy.textContent.replace(/\s+/g, '')
  }
  function answer(ok) {
    fits()
    check(
      Number.parseFloat(getComputedStyle($('h2')).fontSize) >= 28 &&
        Number.parseFloat(getComputedStyle($('.choice')).fontSize) >= 24,
      '글씨'
    )
    const q = items.find((i) => text($('h2')).endsWith(i.question.replace(/\s+/g, '')))
    check(q, '물음')
    if (q.expression) {
      const content = text($('h2')).replaceAll('−', '-')
      const formula = q.expression.replace(/\s+/g, '').replaceAll('−', '-')
      check(content.includes(formula), '식 빠짐')
    }
    if (answers < items.length) {
      check(!seen.has(q), '묶음 안 반복')
    }
    seen.add(q)
    const list = all('.choice')
    const index = list.findIndex((el) => text(el.lastChild) === q.answer.replace(/\s+/g, ''))
    check(index !== -1, '답 없음')
    slots[index]++
    list[ok ? index : (index + 1) % list.length].click()
    check(
      $('.feedback').textContent.includes(ok ? '○ 정답' : '✕') &&
        $('.feedback').textContent.includes(`${index + 1}번`),
      '피드백'
    )
    check(list.every((b) => b.disabled) && list[index].classList.contains('good'), '정답 표시')
    fits()
    answers++
    $('.primary').click()
  }
  if (board) {
    const quota = Math.floor((size * size) / teams)
    const total = quota * teams
    for (let target = 0; target < teams; target++) {
      if (target) {
        $('.again').click()
        seen.clear()
      }
      for (let step = 0; step < Math.min(size, quota) * teams; step++) {
        const right = step % teams === target
        const el = right
          ? all('.cell')[Math.floor(step / teams)]
          : all('.cell').find((x, k) => k >= Math.min(size, quota) && !x.disabled)
        check(
          el && !el.disabled && $('.current').textContent.includes(`${(step % teams) + 1}모둠`),
          '차례'
        )
        const at = all('.cell').indexOf(el)
        el.click()
        answer(right)
        check(all('.cell')[at].disabled, '답 공개 뒤 닫힘')
      }
      check(
        $('h2').textContent.includes(`${target + 1}모둠 승리`) &&
          all('.line').length === (quota >= size ? size : 0),
        '모든 모둠 승리 가능'
      )
    }
    fits()
    do {
      $('.primary').click()
      for (let i = 0; i < total; i++) {
        all('.cell')[i].click()
        answer(false)
      }
      check($('h2').textContent.includes('무승부'), '무승부')
      fits()
    } while (seen.size < items.length && answers < items.length * 8)
    $('.again').click()
    check(all('.cell:enabled').length === size * size, '초기화')
    for (let i = 0; i < total; i++) {
      all('.cell')[i].click()
      answer(i === 0)
    }
    check($('h2').textContent.includes('1모둠 승리') && !$('.line'), '칸 수로 승리')
    fits()
  } else {
    for (const ok of [true, false]) {
      for (let i = 0; i < items.length; i++) {
        answer(ok)
      }
      check(
        $('.result strong').textContent === `${ok ? items.length : 0} / ${items.length}`,
        '점수'
      )
      fits()
      if (ok) {
        const counts = slots.slice(0, items[0].wrong.length + 1)
        check(Math.max(...counts) - Math.min(...counts) <= 1, '정답 위치')
        $('.primary').click()
      }
    }
  }
  check(seen.size === items.length, '빠진 문제')
  return { answers, unique: seen.size, slots }
}
