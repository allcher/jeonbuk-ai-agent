import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { safeIntroduction, mapLine } from '../../../src/main/jeonbuk/team.mjs'

const topics =
  '배정 나들이 안전 연수 정리 조사 이동 성취 방학 체험학습 급식 학습지 안전교육 상담 연구회 수학 국어 영어 음악 사회 학부모 방과후 도서관 동아리 과학 체육 미술 독서 교과서 출결 자료실 시간표 생활지도 교직원 학급 졸업식 입학식 운동회 학년 교육과정'.split(
    ' '
  )
assert.equal(topics.length, 40)
for (const [index, name] of topics.entries()) {
  const task = ['학생 안전', '5학년 수학', '버스 예약과 숙소 배정', '활동 안내', '연수 일정 조사'][
    index % 5
  ]
  const introduction = `${name} ${task}`
  assert.equal(safeIntroduction(name, introduction), introduction)
  assert.ok(mapLine({ name, introduction }).includes(JSON.stringify(name)))
}
const names =
  '김다봄 이하늘 박도윤 최나래 정도담 강이솔 조새봄 윤라온 장다슬 임해솔 한보람 오푸름 서다온 신누리 권가온 황한별 안다솜 송하람 전바다 홍마루'.split(
    ' '
  )
assert.equal(names.length, 20)
for (const name of names) {
  assert.equal(safeIntroduction('공연', `공연 ${name} 준비`), '공연 준비')
  for (const privateText of [
    `${name} 학생`,
    `${name}군`,
    `${name} 양`,
    `${name} 어린이`,
    `3반 ${name}`,
    `1번${name}`
  ]) {
    assert.equal(safeIntroduction('공연', `${privateText} 준비`), undefined)
  }
}
// Contact-shaped samples stay outside the repository. JBAI_PRIVATE_SAMPLES is a JSON list of strings.
const samples = process.env.JBAI_PRIVATE_SAMPLES
  ? JSON.parse(readFileSync(process.env.JBAI_PRIVATE_SAMPLES, 'utf8'))
  : []
for (const value of ['123456', '자료.hwpx를 작성', ...samples]) {
  assert.equal(safeIntroduction('공연', value), undefined)
}
const lost = topics.filter((word) => !safeIntroduction('학사', word))
console.log(
  '폴더명과 소개 40개, 가상 이름 20개, 번호와 파일명 통과. 폴더명 밖에서 빠지는 낱말',
  lost
)
console.log(
  samples.length
    ? `저장소 밖 연락처 꼴 ${samples.length}가지도 막음`
    : '저장소 밖 자료가 없어 연락처 꼴 세 가지는 건너뜀'
)
