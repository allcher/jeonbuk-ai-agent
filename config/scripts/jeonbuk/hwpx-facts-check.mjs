// 고쳐 쓴 보고서에서 세는 방법과 한계가 빠지면 짚고, 말만 바꾼 문장은 막지 않는지 본다. AI를 부르지 않는다.
// node hwpx-facts-check.mjs
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { factClauses, lostFacts } from '../../../src/main/jeonbuk/hwpx-facts.mjs'

const reports = JSON.parse(
  readFileSync(new URL('./hwpx-facts-reports.json', import.meta.url), 'utf8')
)
const blocks = (lines) => lines.map((text) => ({ type: 'paragraph', text }))
const texts = (lost) => lost.map(({ kind, text }) => `[${kind}] ${text}`)
// 바로 뒤 구절이 같은 말을 한 번 더 하므로 지워도 뜻이 남는 곳
const repeated = ['짝 점검을 하지 않고']
let checked = 0
for (const [name, { original, polished }] of Object.entries(reports)) {
  assert.deepEqual(texts(lostFacts(original, blocks(original))), [], `${name}: 원문 그대로`)
  assert.deepEqual(texts(lostFacts(original, blocks(polished))), [], `${name}: 말만 바꾼 글`)
  for (const { text } of factClauses(original)) {
    const cut = (lines) => blocks(lines.map((line) => line.replace(text, '')))
    const lost = lostFacts(original, cut(original)).map((item) => item.text)
    assert.equal(lost.includes(text), !repeated.includes(text), `${name}: 지움 ‘${text}’`)
    checked++
  }
}
// 같은 낱말을 쓰고도 뜻이 뒤집히거나, 결과만 남거나, 앞으로 할 일로 바뀐 글
const turned = [
  ['결석한 학생은 평균을 낼 때 빼고 계산하였다.', '결석한 학생도 평균을 낼 때 넣어 계산하였다.'],
  ['모둠에서 나눈 말은 세지 않았다.', '모둠에서 나눈 말도 세었다.'],
  ['비교할 다른 반은 없었다.', '비교할 다른 반이 있었다.'],
  ['이 방법은 아직 해 보지 않았다.', '이 방법을 해 보았다.'],
  [
    '같은 학생의 공책에서 답을 썼는지와 까닭도 썼는지를 살폈다.',
    '답과 까닭을 함께 쓴 학생이 9명에서 17명으로 늘었다.'
  ],
  [
    '그림을 보고 얼음만 있다고 답한 경우도 확인하였다.',
    '다음에는 그림을 보고 얼음만 있다고 답하는지 확인할 계획이다.'
  ],
  [
    '이름만 적거나 빈칸으로 둔 답은 쓴 것으로 세지 않았다.',
    '빈칸으로 둔 답은 쓴 것으로 세지 않았다.'
  ]
]
for (const [original, now] of turned) {
  assert.equal(lostFacts([original], blocks([now])).length, 1, `뜻이 달라짐: ${now}`)
}
console.log(
  `보고서 ${Object.keys(reports).length}편: 말만 바꾼 글은 모두 지나가고, 지운 구절 ${checked}개와 뜻이 달라진 글 ${turned.length}개를 가려냄`
)
