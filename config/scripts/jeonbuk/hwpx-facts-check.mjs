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
// 지워도 짚지 못하는 구절: 바로 뒤에서 같은 말을 또 하거나, 앞 구절에 기대는 짧은 말
const unseen = ['짝 점검을 하지 않고', '그것을 가려낼 방법은 없었다', '지도에 넣지 못하였다']
// 시험에서 잘못 막혔던 말
const reworded = [
  ['한 번에 두 번 걸린 것은 한 번으로 쳤다.', '한꺼번에 두 번 걸리면 한 번으로 보았다.'],
  [
    '온도를 재는 기구와 연결하여 실제 값을 보여 주는 방식은 아니며 실제 물을 가열하거나 냉각하지도 않았고 미리 정한 장면으로 관찰을 대신하였다.',
    '온도를 재는 기구와 연결하여 실제 값을 보여 주는 방식은 아니다. 실제 물을 가열하거나 냉각하지도 않았고 미리 정한 장면으로 관찰을 대신하였다.'
  ]
]
for (const [original, now] of reworded) {
  assert.deepEqual(lostFacts([original], blocks([now])), [], `말만 바꿈: ${now}`)
}
let checked = 0
for (const [name, { original, polished }] of Object.entries(reports)) {
  assert.deepEqual(texts(lostFacts(original, blocks(original))), [], `${name}: 원문 그대로`)
  assert.deepEqual(texts(lostFacts(original, blocks(polished))), [], `${name}: 말만 바꾼 글`)
  for (const { text } of factClauses(original)) {
    const cut = (lines) => blocks(lines.map((line) => line.replace(text, '')))
    const lost = lostFacts(original, cut(original)).map((item) => item.text)
    assert.equal(lost.includes(text), !unseen.includes(text), `${name}: 지움 ‘${text}’`)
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
  ],
  ['다른 학교에서도 같은 결과가 나올지는 모른다.', '다른 학교에서도 같은 결과가 나올 것이다.']
]
for (const [original, now] of turned) {
  assert.equal(lostFacts([original], blocks([now])).length, 1, `뜻이 달라짐: ${now}`)
}
// 이어 주는 말마다 한 문장을 둘로 나눠 적은 글은 지나가고, 앞이나 뒤를 지우면 그쪽만 짚는다.
const joined = {
  '방식은 아니다': `아니고 아니며 아니지만 아니나 아닌데 아니어서 아니라서 아니므로 아니니까 아니니 아니라
    아니거니와 아니기 때문에 아니었고 아니었으며 아니었지만 아니었으나 아니었는데 아니었으므로 아니었기 때문에 아니었기에`,
  '기록은 없다': `없고 없으며 없지만 없으나 없는데 없어서 없으므로 없으니까 없으니 없거니와 없기 때문에 없기에
    없을뿐더러 없었고 없었으며 없었지만 없었으나 없었는데 없었으므로 없었기 때문에 없었기에`,
  '묻지 않다': `않고 않으며 않지만 않으나 않는데 않아서 않으므로 않으니까 않으니 않거니와 않기 때문에
    않았고 않았으며 않았지만 않았으나 않았는데 않았으므로 않았기 때문에 않았기에 않았거니와`,
  '재지 못하다': `못하고 못하며 못하지만 못하나 못하는데 못해서 못하여서 못하므로 못하니까 못하니
    못했고 못했으며 못했지만 못했으나 못했는데 못했으므로 못했기 때문에 못하였기에 못하였고 못하였으나 못하였는데`,
  '반만 대상이다': `대상이고 대상이며 대상이지만 대상인데 대상이라서 대상이므로 대상이니까 대상이니
    대상이었고 대상이었으며 대상이었지만 대상이었으나 대상이었는데 대상이었으므로 대상이었기 때문에`,
  '한 번으로 세다': `세고 세며 세지만 세는데 세어서 세므로 세니까 세되 세었고 세었으며 세었지만 세었으나
    세었는데 세었으므로 세었기 때문에 세었으니 셌고 셌으며 셌지만 셌는데`
}
const before = {
  '방식은 아니다': ['온도를 재는 기구와 이어 실제 값을 보여 주는 방식은', '아니다'],
  '기록은 없다': ['줄넘기를 하지 않은 반의 기록은', '없다'],
  '묻지 않다': ['집에서 따로 연습했는지는 묻지', '않았다'],
  '재지 못하다': ['비가 온 날에는 물의 깊이를 재지', '못했다'],
  '반만 대상이다': ['이번 활동은 4학년 두 반만', '대상이다'],
  '한 번으로 세다': ['같은 책을 다시 빌린 때는 한 번으로', '세었다']
}
const after = '결석한 학생의 답은 평균에 넣지 않았다.'
const third = '다른 학교에서도 같은 결과가 나올지는 모른다.'
let joints = 0
for (const [name, list] of Object.entries(joined)) {
  const [start, end] = before[name]
  for (const join of list.split(/\s+(?!때문에)/)) {
    const own = `${start} ${join}`
    const original = [`${own} ${after.replace('않았다.', `않았고 ${third}`)}`]
    const now = [`${start} ${end}.`, after, third]
    assert.deepEqual(lostFacts(original, blocks(now)), [], `나눠 적음: ${join}`)
    assert.deepEqual(lostFacts(original, blocks([now.join(' ')])), [], `한 문단에: ${join}`)
    for (const [i, part] of [own, '결석한', '다른 학교'].entries()) {
      const lost = lostFacts(original, blocks(now.toSpliced(i, 1)))
      assert.equal(lost.length, 1, `${join}: 지움 ‘${now[i]}’ ${JSON.stringify(lost)}`)
      assert.ok(lost[0].text.startsWith(part), `${join}: ${lost[0].text}`)
    }
    joints++
  }
}
// 이름씨나 한 덩어리인 말은 이어 주는 말이 아니다.
for (const word of [
  '교과서 문장을 옮긴 글은',
  '안전사고 기록은',
  '광고 글은',
  '사서 선생님의 답은',
  '가운데 모둠의 답은',
  '어머니 말씀은',
  '따라서 그 답은'
]) {
  const [clause, ...rest] = factClauses([`${word} 세지 않았다.`])
  assert.deepEqual([clause.text, rest], [`${word} 세지 않았다`, []])
}
console.log(
  `이어 주는 말 ${joints}가지: 나눠 적은 글은 지나가고, 앞뒤 어느 쪽을 지워도 그쪽만 짚음`
)
console.log(
  `보고서 ${Object.keys(reports).length}편: 말만 바꾼 글은 모두 지나가고, 지운 구절 ${checked}개 가운데 ${checked - unseen.length}개와 뜻이 달라진 글 ${turned.length}개를 가려냄`
)
