import { expect, it } from 'vitest'
import { auditCitations, checkCitations } from './citations.mjs'
import { formAnswer, rememberEvidence } from './form-evidence.mjs'
import { pageAnswer as answerPage, shortName } from './page-reader.mjs'

type Page = { page: number; paper?: number; section: string; text: string }
type Reply = { top: string; text: string; next?: number; hits: object[] }
it('저장한 양식의 근거를 한 번씩 보이고 기존 안내가 있던 자리에 빈 줄 하나만 남긴다', () => {
  const turn: { formEvidence?: Map<string, string[]> } = {}
  rememberEvidence(turn, '독서 기록.hwpx', [
    { files: ['대출 기록.txt', '학급별 집계.xlsx'] },
    { files: ['대출 기록.txt'] }
  ])
  const draft =
    '기록을 저장했습니다.\n\n근거: 임의.txt\n\n“확인 못 한 칸”은 지난 표시입니다.\n\n남은 빈칸: 서평'
  expect(formAnswer(draft, turn.formEvidence)).toBe(
    '기록을 저장했습니다.\n\n남은 빈칸: 서평\n\n독서 기록.hwpx\n근거: 대출 기록.txt, 학급별 집계.xlsx'
  )
  expect(formAnswer(draft, undefined)).toBe(draft)
})

const pageAnswer = answerPage as unknown as (
  name: string,
  pages: Page[],
  ask: { page?: number; terms?: string[]; offset?: number },
  others?: string[]
) => Reply
function book(name: string, gap: number, texts: Record<number, string>) {
  const pages: Page[] = Array.from({ length: 12 }, (_, i) => ({
    page: i + 1,
    paper: i + 1 > gap ? i + 1 - gap : undefined,
    section: '공통',
    text: texts[i + 1] ?? `빈 자리 글 ${'가나다라마바사아자차카타'[i]}`
  }))
  return { name, pages }
}
const plan = book('제3회 솔바람 글짓기 대회 운영계획.pdf', 2, {
  5: '보고서 6부를 냅니다.\n마감은 5월 14일입니다.',
  6: '감점 네 가지: 분량 초과, 지정 글꼴 미준수',
  7: '심사는 세 번 합니다.',
  9: '본문은 바탕체로 씁니다. 10쪽 이내입니다.'
})
const rule = book('제3회 솔바람 글짓기 대회 요강.hwp', 0, {
  4: '참가 신청서 1부를 냅니다.',
  5: '시상은 11월에 합니다.'
})
const both = [plan, rule]
const top = `근거: ${plan.name} (쪽은 파일을 열었을 때의 순서입니다. 종이에 찍힌 쪽 번호는 이보다 2 작습니다.)`

it('읽은 쪽이 어느 쪽인지 도구의 글에 적힌다', () => {
  const read = pageAnswer(plan.name, plan.pages, { page: 6 }, [plan.name, rule.name])
  expect(read).toMatchObject({
    page: 6,
    top,
    cite: '(6쪽)',
    citeWithName: '(운영계획 6쪽)',
    text: '[6쪽 시작]\n감점 네 가지: 분량 초과, 지정 글꼴 미준수\n[6쪽 끝]'
  })
  const found = pageAnswer(plan.name, plan.pages, { terms: ['바탕체'] })
  expect(found.top).toBe(top)
  expect(found.hits.map((x) => Object.keys(x))).toEqual([['page', 'section', 'words', 'excerpt']])
  expect(pageAnswer(rule.name, rule.pages, { page: 4 }).top).toBe(`근거: ${rule.name}`)
})

it('긴 쪽을 나누어 읽어도 이어 읽는 자리가 어긋나지 않는다', () => {
  const pages = [{ page: 1, section: '공통', text: '가'.repeat(6000) + '나'.repeat(10) }]
  const first = pageAnswer('긴 글.pdf', pages, { page: 1 })
  expect(first.next).toBe(6000)
  expect(first.text.endsWith('[1쪽 다음에 이어짐]')).toBe(true)
  const second = pageAnswer('긴 글.pdf', pages, { page: 1, offset: first.next })
  expect(second.text).toBe(`[1쪽 시작]\n${'나'.repeat(10)}\n[1쪽 끝]`)
})

it('짧은 파일 이름은 다른 파일과 겹치지 않는다', () => {
  expect(shortName('대회 요강.hwp', ['대회 운영계획.pdf'])).toBe('요강')
  expect(shortName('봄 대회 요강.hwp', ['가을 대회 요강.hwp'])).toBe('봄 대회 요강')
  expect(shortName('요강 (1).hwp', ['계획 (1).hwp'])).toBe('요강 (1)')
})

it.each([
  ['한 파일', `${top}\n- 보고서 6부 (5쪽)\n- 심사 세 번 (7쪽)`],
  ['굵은 글씨 첫머리', `**${top}**\n- 보고서 6부 **(5쪽)**`],
  ['표', `${top}\n\n| 낼 것 | 부수 |\n| --- | --- |\n| 보고서 | 6부 (5쪽) |`],
  ['두 쪽을 모은 줄', `${top}\n- 지정 글꼴(바탕체) 미준수는 감점 (6쪽, 9쪽)`],
  ['줄인 두 쪽', `${top}\n- 지정 글꼴(바탕체) 미준수는 감점 (6, 9쪽)`],
  ['이어진 쪽', `${top}\n- 보고서 6부, 심사 세 번 (5~7쪽)`],
  ['문장 속 분량', `${top}\n- 본문(10쪽)은 바탕체 (9쪽)`],
  ['두 파일', `${top}\n근거: ${rule.name}\n- 보고서 6부 (운영계획 5쪽)\n- 신청서 1부 (요강 4쪽)`],
  [
    '두 파일을 모은 줄',
    `${top}\n근거: ${rule.name}\n- 보고서 6부, 신청서 1부 (운영계획 5쪽, 요강 4쪽)`
  ],
  ['예전 대화', `- 보고서 6부 (${plan.name} 파일 5쪽, 종이 3쪽)`]
])('맞는 답: %s', (_, answer) => {
  expect(auditCitations(answer, both).problems).toEqual([])
  expect(checkCitations(answer, both)).toBe(true)
})

it.each([
  ['다른 쪽', `${top}\n- 보고서 6부 (7쪽)`],
  ['종이 번호를 적음', `${top}\n- 보고서 6부 (3쪽)`],
  ['없는 쪽', `${top}\n- 보고서 (13쪽)`],
  ['두 쪽을 섞고 하나만 적음', `${top}\n- 지정 글꼴(바탕체) 미준수는 감점 (6쪽)`],
  ['첫머리에 파일 이름이 없음', '- 보고서 6부 (5쪽)'],
  ['첫머리의 다른 파일', '근거: 없는 문서.pdf\n- 보고서 6부 (5쪽)'],
  ['숫자 없는 줄에 종이 번호를 적음', `${top}\n- 분량 초과, 지정 글꼴 미준수는 감점 (4쪽)`],
  ['찍힌 번호 차이가 틀림', `${top.replace('2 작', '4 작')}\n- 보고서 6부 (5쪽)`],
  ['찍힌 번호 방향이 틀림', `${top.replace('2 작습', '2 큽')}\n- 보고서 6부 (5쪽)`],
  ['두 파일인데 이름이 없음', `${top}\n근거: ${rule.name}\n- 보고서 6부 (5쪽)`],
  ['두 파일을 바꿔 적음', `${top}\n근거: ${rule.name}\n- 보고서 6부 (요강 5쪽)`],
  ['두 쪽 가운데 하나가 없음', `${top}\n- 보고서 6부 (5쪽, 40쪽)`],
  ['붙여 쓴 두 쪽', `${top}\n근거: ${rule.name}\n- 보고서 6부 (요강 4쪽,5쪽)`],
  ['예전 대화의 틀린 종이 번호', `- 보고서 6부 (${plan.name} 파일 5쪽, 종이 5쪽)`],
  ['쪽이 하나도 없음', `${top}\n- 보고서 6부`]
])('틀린 답: %s', (_, answer) => {
  expect(checkCitations(answer, both)).toBe(false)
})
