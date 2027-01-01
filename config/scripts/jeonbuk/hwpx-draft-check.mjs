// Replays requests the bot really sent (made-up school trip), then checks what a refusal says.
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { documentText } from '../../../src/main/jeonbuk/documents.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { explain, locations } from '../../../src/main/jeonbuk/locations.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { createWorkspaces } from '../../../src/main/jeonbuk/workspaces.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'hwpx-draft-'))
const root = join(base, '문서')
const profile = join(base, '상태')
mkdirSync(root)
mkdirSync(profile)
const service = openWorkspaceService(resolve('.'), profile, locations())
const workspace = createWorkspaces({
  profile,
  folders: service,
  sessionBot: () => 'class',
  lookup: () => null,
  approve: async () => true,
  requireKey() {}
})
const requests = JSON.parse(
  readFileSync(new URL('./hwpx-draft-requests.json', import.meta.url), 'utf8')
)
const failures = []
async function check(name, run) {
  try {
    await run()
    console.log(name, '통과')
  } catch (error) {
    failures.push(name)
    console.error(name, '실패:', error.message)
  }
}
try {
  workspace.catalog.attach(root, { name: '문서', id: 'class' })
  const ticket = workspace.tickets.issue('대화')
  workspace.tickets.started(ticket, { onExit() {} })
  const save = (args) => workspace.operate(ticket, 'school_hwpx', args, () => true)
  const refusal = async (args) => {
    const before = readdirSync(root).length
    try {
      await save(args)
    } catch (error) {
      assert.equal(readdirSync(root).length, before)
      return explain(error)
    }
    throw new Error('틀린 문서를 저장했습니다.')
  }
  const lines = (args) =>
    documentText(args.name, readFileSync(join(root, args.name)))
      .split(/\r?\n/)
      .filter(Boolean)
  const title = { type: 'title', text: '숲 활동 안내' }

  const paragraph = (text) => ({ type: 'paragraph', text })
  const bullet = (text) => ({ type: 'bullet', text })
  const trip = '현장체험학습 계획서.hwpx'
  const plan = [
    '우리 학교 현장체험학습 계획',
    '관련: 배움지원과-0017(2027. 3. 2., “체험학습 운영”)호',
    '일시: 2027년 4월 9일(금) 오전 9시~오후 3시 20분',
    '장소: 달구름 체험관',
    '인원: 학생 26명, 인솔 교사 2명',
    '금액: 113,560원'
  ]
  writeFileSync(join(root, trip), makeHwpx(plan.map(paragraph)))
  const fieldTrip = {
    name: '체험학습 기안.hwpx',
    approval: { plan: trip, attachments: [{ name: trip }] },
    blocks: [
      { type: 'title', text: '우리 학교 현장체험학습 실시' },
      paragraph('다음과 같이 현장체험학습을 실시하고자 합니다.'),
      bullet('일시: 2027-04-09(금) 09:00~15:20'),
      bullet(plan[3]),
      bullet(plan[4]),
      bullet('소요 금액: 113560원')
    ]
  }
  await check('계획서와 대조한 체험학습 기안 및 붙여넣기', async () => {
    const { tell } = await save(fieldTrip)
    const text = lines(fieldTrip).join('\n')
    for (const line of [
      '수신  내부결재',
      '제목  우리 학교 현장체험학습 실시',
      '1. 관련: 배움지원과-0017(2027. 3. 2., “체험학습 운영”)호',
      '2. 다음과 같이 현장체험학습을 실시하고자 합니다.',
      '  가. 일시: 2027. 4. 9.(금) 09:00~15:20',
      '  나. 장소: 달구름 체험관',
      '  다. 인원: 학생 26명, 인솔 교사 2명',
      '  라. 소요 금액: 금113,560원(금일십일만삼천오백육십원)',
      '붙임  현장체험학습 계획서 1부.  끝.'
    ]) {
      assert.ok(text.includes(line), text)
      assert.ok(tell.includes(line), tell)
    }
    assert.match(text, /결재선 +_{5,}\n문서 번호 +_{5,} +시행일 +_{5,}/)
    assert.match(tell, /문서 번호.*시행일.*업무 시스템/)
    assert.doesNotMatch(tell, /결재선|관련 공문이 있으면|\?/)
  })
  await check('학부모 상담 주간 기안과 없는 붙임 확인', async () => {
    const name = '상담 주간 계획.txt'
    const dates = '2027. 3. 15.(월)~2027. 3. 19.(금)'
    writeFileSync(
      join(root, name),
      ['우리 학교 학부모 상담 주간', dates, '장소: 각 교실', '대상: 학부모 21명'].join('\n')
    )
    const args = {
      name: '상담 주간 기안.hwpx',
      approval: { plan: name, attachments: [{ name: '없는 신청서.hwpx' }] },
      blocks: [
        { type: 'title', text: '학부모 상담 주간 운영' },
        paragraph('우리 학교 학부모 상담 주간을 다음과 같이 운영하고자 합니다.'),
        bullet('기간: 2027년 3월 15일~2027년 3월 19일'),
        bullet('장소: 각 교실'),
        bullet('대상: 학부모 21명')
      ]
    }
    const { tell } = await save(args)
    const text = lines(args).join('\n')
    assert.ok(text.includes(dates), text)
    assert.match(text, /학부모 21명  끝\./)
    assert.doesNotMatch(text, /없는 신청서|붙임/)
    assert.match(tell, /붙임.*확인.*없는 신청서/)
    assert.match(text, /1\. 관련: 상담 주간 계획\n/)
    assert.match(tell, /관련 공문이 있으면 번호/)
  })
  await check('물품 구입 금액, 하위 항목과 붙임 두 건', async () => {
    const name = '물품 구입 계획.txt'
    writeFileSync(
      join(root, name),
      '우리 학교 수업 물품 구입\n품목: 종이, 연필\n총액: 12만원\n시행일: 2027-01-07\n결재선: 한여울 → 구름솔'
    )
    writeFileSync(join(root, '산출표.csv'), '품목,금액\n종이와 연필,120000')
    const args = {
      name: '물품 구입 기안.hwpx',
      approval: { plan: name, attachments: [{ name }, { name: '산출표.csv', copies: 2 }] },
      blocks: [
        { type: 'title', text: '수업 물품 구입' },
        paragraph('수업에 필요한 물품을 구입하고자 합니다.'),
        bullet('품목'),
        { ...bullet('종이'), level: 3 },
        { ...bullet('연필'), level: 3 },
        bullet('총액: 120,000원')
      ]
    }
    await save(args)
    const text = lines(args).join('\n')
    assert.match(
      text,
      /  가\. 품목\n    1\) 종이\n    2\) 연필\n  나\. 총액: 금120,000원\(금일십이만원\)/
    )
    assert.match(text, /붙임  1\. 물품 구입 계획 1부\.\n      2\. 산출표 2부\.  끝\./)
    assert.doesNotMatch(text, /한여울|구름솔|2027\. 1\. 7\./)
    assert.match(text, /결재선 +_{5,}\n문서 번호 +_{5,} +시행일 +_{5,}/)
  })
  await check('기안의 지어낸 번호, 누락, 요일, 끝과 붙임을 저장 전에 함께 짚음', async () => {
    const bad = { ...fieldTrip, name: '잘못된 기안.hwpx' }
    const edited = (from, to) =>
      fieldTrip.blocks.map((b) => ({ ...b, text: b.text.replace(from, to) }))
    for (const [blocks, expected] of [
      [edited('다음과', '배움지원과-00170에 따라 다음과'), /문서 번호.*배움지원과-00170/],
      [fieldTrip.blocks.slice(0, -1), /금액.*113,560/],
      [edited('금)', '목)'), /금요일/],
      [edited('26명', '25명'), /인원.*26명/],
      [edited('26명, 인솔 교사 2명', '2명, 인솔 교사 26명'), /학생 인원.*26명/],
      [edited('달구름', '해구름'), /장소.*달구름/],
      [[...fieldTrip.blocks, paragraph('끝.')], /끝\./],
      [[...fieldTrip.blocks, paragraph('붙임  잘못된 파일 1부.')], /붙임/]
    ]) {
      assert.match(await refusal({ ...bad, blocks }), expected)
    }
    const errors = await refusal({
      ...bad,
      blocks: [
        ...edited('금)', '목)').slice(0, -1),
        paragraph('교무부-999'),
        paragraph('붙임  허구 1부.  끝.')
      ]
    })
    for (const expected of [/교무부-999/, /금액/, /요일/, /붙임/, /끝\./]) {
      assert.match(errors, expected)
    }
  })

  await check('표의 단위, 날짜 범위, 시각과 소요 시간, 긴 본문', async () => {
    const name = '상담 일정.hwpx'
    writeFileSync(
      join(root, name),
      makeHwpx([
        paragraph('기간:2027-03-15(월)~3. 19.(금) 오전 9시~11시(2시간)'),
        {
          type: 'table',
          headers: ['대상', '인원(명)', '금액(원)'],
          rows: [['학부모', '21', '85,000']]
        }
      ])
    )
    const args = {
      name: '상담 세부안.hwpx',
      approval: { plan: name },
      blocks: [
        { type: 'title', text: '학부모 상담 주간 운영' },
        paragraph('학부모 상담을 실시하고자 합니다.'),
        bullet('기간: 2027. 3. 15.~2027. 3. 19. 9시~11시(2시간)'),
        bullet('대상: 학부모 21명'),
        bullet('예산: 8만 5천원'),
        bullet('상담 내용 '.repeat(180))
      ]
    }
    assert.match(await refusal({ ...args, blocks: args.blocks.slice(0, 4) }), /금액.*85,000/)
    const { tell } = await save(args)
    assert.doesNotMatch(tell, /붙여넣을 글/)
    const text = lines(args).join('\n')
    assert.match(text, /2027\. 3\. 19\.\(금\) 09:00~11:00\(2시간\)/)
    assert.match(text, /금85,000원\(금팔만오천원\)/)
  })

  const table = (headers, rows) => ({ type: 'table', headers, rows })
  const schedule = (rows) => table(['시간', '진행 내용'], rows)
  const budget = (rows) => table(['품목', '단가(원)', '수량', '금액(원)'], rows)
  function summary(name, source, titleText, details) {
    const file = `${name} 계획.hwpx`
    writeFileSync(
      join(root, file),
      makeHwpx(source.map((line) => (typeof line === 'string' ? paragraph(line) : line)))
    )
    return {
      name: `${name} 기안.hwpx`,
      approval: { plan: file, attachments: [{ name: file }] },
      blocks: [
        { type: 'title', text: titleText },
        paragraph(details[0]),
        ...details.slice(1).map(bullet)
      ]
    }
  }
  await check('체험학습 시간표와 예산표를 요약하고 잘못된 곳은 한 번에 알림', async () => {
    const args = summary(
      '봄 현장체험학습',
      [
        '우리 학교 봄 현장체험학습 계획',
        '지난해 조사에서 학생 91명 중 72명이 숲 체험을 선택했다.',
        '1. 일시: 2027년 5월 14일(금) 08:40~15:30',
        '2. 장소: 새별 숲 배움터',
        '3. 대상: 학생 104명, 인솔 교사 6명',
        schedule([
          ['08:40', '학교 출발'],
          ['09:50', '안전 교육'],
          ['11:30', '나무 관찰'],
          ['12:00', '점심'],
          ['14:30', '정리'],
          ['15:30', '귀교']
        ]),
        table(
          ['항목', '단가(원)', '인원(명)', '금액(원)'],
          [
            ['차량', '450,000', '', '1,800,000'],
            ['입장료', '5,000', '104', '520,000'],
            ['보험료', '1,200', '110', '132,000'],
            ['합계', '', '', '2,452,000']
          ]
        ),
        '참가 동의서와 신청서는 2027. 4. 30.(금)까지 받는다.',
        '사전 답사는 교사 2명이 2027. 4. 16.(금)에 한다.'
      ],
      '현장체험학습 실시 및 참가 동의서·신청서 수합',
      [
        '봄 현장체험학습을 다음과 같이 실시하고자 합니다.',
        '일시: 2027. 5. 14.',
        '장소: 새별 숲 배움터',
        '대상: 학생 104명, 인솔 교사 6명',
        '소요 예산: 2,452,000원',
        '동의서와 신청서 제출 기한: 2027. 4. 30.'
      ]
    )
    args.name = '봄 현장체험학습 동의서·신청서 기안.hwpx'
    const bad = await refusal({
      ...args,
      blocks: [
        ...args.blocks.slice(0, 2),
        bullet('대상: 학생 91명'),
        bullet('총액: 520,000원'),
        bullet('교무부-1234')
      ]
    })
    for (const expected of [
      /5\. 14\./,
      /새별 숲 배움터/,
      /104명/,
      /6명/,
      /2,452,000원/,
      /교무부-1234/
    ]) {
      assert.match(bad, expected)
    }
    assert.doesNotMatch(bad, /09:50|450,000원|110명|72명|회신란/)
    const changed = (i, text) => args.blocks.with(i, bullet(text))
    for (const [blocks, expected] of [
      [changed(2, '일시: 2027. 5. 14. 09:50~14:30'), /시각.*08:40/],
      [changed(3, '장소: 새별 수목원'), /장소.*새별 수목원/],
      [changed(5, '소요 예산: 520,000원'), /합계 금액 2,452,000/],
      [[...args.blocks, bullet('보험료: 520,000원')], /보험료.*132,000원/],
      [changed(6, '신청서 제출 기한: 2027. 5. 3.'), /자료에 없는 날짜/]
    ]) {
      assert.match(await refusal({ ...args, blocks }), expected)
    }
    const { tell } = await save(args)
    const text = lines(args).join('\n')
    assert.match(text, /2027\. 5\. 14\.\(금\)/)
    assert.match(text, /동의서와 신청서 제출 기한: 2027\. 4\. 30\.\(금\)/)
    assert.doesNotMatch(text + tell, /09:50|450,000원|110명|72명|회신란|보호자 서명/)
  })
  await check('방과후 강사 채용 기간과 인원은 지키고 면접 시각과 전년도 인원은 생략', async () => {
    const args = summary(
      '방과후 강사 채용',
      [
        '우리 학교 방과후 강사 채용 계획',
        '관련: 배움지원과-0028(2027. 1. 7., “방과후학교 운영”)호',
        '전년도 강사 4명, 지원자 12명',
        table(
          ['구분', '내용'],
          [
            ['계약 기간', '2027. 3. 2.(화)~2027. 12. 24.(금)'],
            ['근무 장소', '우리 학교 음악실'],
            ['채용 인원', '강사 2명']
          ]
        ),
        '접수 마감: 2027. 2. 3.(수) 16:00',
        '면접 일시: 2027. 2. 5.(금)',
        schedule([
          ['09:30', '등록'],
          ['10:10', '면접'],
          ['11:40', '시연']
        ]),
        budget([
          ['음악 강사료', '40,000', '60', '2,400,000'],
          ['연극 강사료', '40,000', '40', '1,600,000'],
          ['총계', '', '', '4,000,000']
        ])
      ],
      '방과후학교 강사 채용',
      [
        '방과후학교 강사를 다음과 같이 채용하고자 합니다.',
        '계약 기간: 2027년 3월 2일~2027년 12월 24일',
        '근무 장소: 우리 학교 음악실',
        '채용 인원: 강사 2명',
        '총액: 400만원'
      ]
    )
    const missing = await refusal({ ...args, blocks: args.blocks.slice(0, 2) })
    for (const expected of [/3\. 2\./, /12\. 24\./, /음악실/, /인원.*2명/, /4,000,000/]) {
      assert.match(missing, expected)
    }
    assert.doesNotMatch(missing, /10:10|2\. 3\.|2\. 5\.|40,000원|12명/)
    const cost = (text) => ({ ...args, blocks: [...args.blocks, bullet(text)] })
    const swapped = await refusal(cost('내역: 음악 강사료 160만원, 연극 강사료 240만원'))
    assert.match(swapped, /음악강사료.*2,400,000원/)
    assert.match(swapped, /연극강사료.*1,600,000원/)
    await save({ ...cost('음악 강사비 240만원, 연극 강사료 160만원'), name: '강사비 내역.hwpx' })
    const { tell } = await save(args)
    assert.doesNotMatch(tell, /관련 공문이 있으면|확인 부탁드립니다/)
    assert.match(lines(args).join('\n'), /금4,000,000원\(금사백만원\)/)
  })
  await check('물품 구입 계획의 계산 오류를 고치지 않고 알리며 단가와 합계를 구분', async () => {
    const args = summary(
      '수업 물품 구입',
      [
        '우리 학교 수업 물품 구입 계획',
        '구입일: 2027. 3. 19.(금)',
        '납품 장소: 우리 학교 과학실',
        '지난해 학생 33명이 실험에 참여했다.',
        schedule([
          ['09:10', '발주'],
          ['13:20', '납품'],
          ['14:50', '검수']
        ]),
        budget([
          ['비커', '3,000', '20', '60,000'],
          ['시험관', '2,000', '10', '20,000'],
          ['합계', '', '', '85,000']
        ]),
        '검수 결과 제출 기한: 2027. 3. 22.(월)'
      ],
      '과학 수업 물품 구입',
      [
        '과학 실험에 필요한 비커와 시험관을 구입하고자 합니다.',
        '구입일: 2027. 3. 19.',
        '납품 장소: 우리 학교 과학실',
        '구입 금액: 85,000원'
      ]
    )
    for (const wrong of ['구입 금액: 60,000원', '총액: 80,000원', '합계: 3,000원']) {
      assert.match(
        await refusal({ ...args, blocks: [...args.blocks.slice(0, -1), bullet(wrong)] }),
        /합계 금액 85,000원/
      )
    }
    const { tell } = await save(args)
    assert.match(tell, /80,000원.*85,000원.*어느 금액이 맞나요/)
    const text = lines(args).join('\n')
    assert.match(text, /금85,000원/)
    assert.doesNotMatch(text, /80,000원|13:20|33명/)
  })

  await check('장소가 불분명하면 확인하고 자료의 두 항목으로 증명한 합계만 허용', async () => {
    const name = '교실 수리.txt'
    writeFileSync(
      join(root, name),
      '5학년 2반 커튼 두 장을 바꾼다. 한 장에 48,500원, 두 장 97,000원이다. 배송비 3,000원은 따로다.'
    )
    const repair = (cost) => ({
      name: '교실 수리 기안.hwpx',
      approval: { plan: name, attachments: [{ name }] },
      blocks: [
        { ...title, text: '교실 커튼 교체' },
        paragraph('교실 커튼을 교체하고자 합니다.'),
        bullet('장소: 5학년 2반 교실'),
        bullet(cost)
      ]
    })
    for (const cost of [
      '소요 금액: 100,000원',
      '소요 금액: 101,000원(커튼 97,000원, 배송비 3,000원)',
      '합계: 100,000원(커튼 96,000원, 배송비 4,000원)',
      '합계: 103,000원(커튼 97,000원, 배송비 3,000원, 추가비 3,000원)'
    ]) {
      assert.match(await refusal(repair(cost)), /금액|합계/)
    }
    const args = repair('소요 금액: 100,000원(커튼 97,000원, 배송비 3,000원)')
    const { tell } = await save(args)
    assert.match(tell, /장소를 .*5학년 2반 교실.*맞는지/)
    assert.match(
      lines(args).join('\n'),
      /1\. 관련: 교실 수리\n[\s\S]*금100,000원[\s\S]*붙임  교실 수리 1부\./
    )
    const separate = {
      ...repair('소요 금액: 97,000원, 배송비 3,000원 별도'),
      name: '배송비 별도 기안.hwpx'
    }
    await save(separate)
    assert.match(lines(separate).join('\n'), /97,000원.*3,000원.*별도/)
  })

  await check('지난 기록에만 있는 날짜·인원·금액은 거절하고 올해에도 나온 값은 유지', async () => {
    const args = summary(
      '독서 주간',
      [
        '지난해에는 280명이 참가했다. 올해 참여: 전교생 312명, 도서 도우미 8명',
        '작년에는 2026. 9. 7.에 시작했다. 전년도 예산은 300,000원이었다.',
        '예전 조사에서 312명 가운데 85명이 응답했다. 올해도 312명이 참여한다.',
        '장소: 도서관',
        '참여: 전교생 312명, 도서 도우미 8명'
      ],
      '독서 주간 운영',
      ['독서 주간을 운영하고자 합니다.', '대상: 전교생 312명', '장소: 도서관']
    )
    const extra = (...lines) => ({ ...args, blocks: [...args.blocks, ...lines.map(bullet)] })
    const errors = await refusal(
      extra('일시: 2026. 9. 7.', '대상: 280명', '인원: 85명', '총액: 300,000원')
    )
    for (const value of ['2026. 9. 7.', '280명', '85명', '300,000원']) {
      assert.ok(
        errors.split('\n').some((line) => line.includes(value) && line.includes('지난 기록')),
        errors
      )
    }
    assert.match(await refusal(extra('행사 장소: 새별공원')), /자료에 없는 장소.*새별공원/)
    const { tell } = await save(args)
    assert.doesNotMatch(tell, /맞는지|분명하지|대상 인원|\.hwpx/)
    assert.match(lines(args).join('\n'), /1\. 관련: 독서 주간 계획\n/)
  })

  await check(
    '대상이 모호하면 기안에 쓴 인원만 확인하고 근거가 없으면 관련 칸을 비움',
    async () => {
      const args = summary(
        '학교 행사',
        ['행사에 27명 또는 32명이 참여할 수 있다.'],
        '학교 행사 운영',
        ['행사를 운영하고자 합니다.', '대상: 학생 27명']
      )
      assert.match((await save(args)).tell, /대상 인원은 학생 27명으로 적었습니다.*맞는지/)
      const bare = {
        ...args,
        name: '자료 없는 기안.hwpx',
        approval: { plan: '' },
        blocks: args.blocks.slice(0, 2)
      }
      await save(bare)
      assert.match(lines(bare).join('\n'), /1\. 관련: _+\n/)
    }
  )

  for (const [index, [name, request]] of Object.entries(requests).entries()) {
    await check(`보냈던 요청: ${name}`, async () => {
      const args = { ...request, name: `요청 ${index + 1}.hwpx` }
      const { result } = await save(args)
      assert.match(result, /본문과 좌우 끝 맞음/)
      const saved = lines(args)
      const bare = saved.join('').replace(/[\s_()|□]/g, '')
      for (const block of request.blocks) {
        for (const text of [
          block.text ?? '',
          ...(block.headers ?? []),
          ...(block.rows ?? []).flat()
        ]) {
          for (const line of text.split('\n')) {
            assert.ok(bare.includes(line.replace(/[\s_()|□]/g, '')), line)
          }
        }
      }
      for (const line of request.blocks[1].text.split('\n')) {
        assert.ok(saved.includes(line), `한 문단이어야 합니다: ${line}`)
      }
    })
  }
  await check('문단 속 빈 줄을 빈 줄로 남김', async () => {
    const args = {
      name: '빈 줄.hwpx',
      blocks: [title, { type: 'paragraph', text: '첫째\r\n\n\n둘째\n' }]
    }
    await save(args)
    const { loadReader } = await import('../../../src/main/jeonbuk/documents.mjs')
    const doc = new (loadReader())(readFileSync(join(root, args.name)))
    const lengths = Array.from({ length: doc.getParagraphCount(0) }, (_, p) =>
      doc.getParagraphLength(0, p)
    )
    doc.free()
    assert.deepEqual(lengths.slice(1), [2, 0, 0, 2])
  })
  await check('틀린 곳을 자리와 함께 한 번에 모두 알림', async () => {
    const text = await refusal({
      name: '가정통신문.hwp',
      blocks: [
        { type: 'title', text: '가정통신문\n둘째 줄' },
        { type: 'paragraph', text: '참가비의 1/2과 도시락을 준비해 주세요.' },
        { type: 'memo', text: '모르는 조각' },
        { type: 'table', headers: ['항목', '내용'], rows: [['하나'], ['장소', '장소 확인 필요']] },
        { type: 'check', text: '탭\t글자' },
        { type: 'number', text: ' ' },
        { type: 'blank', lines: 11 },
        { type: 'paragraph', text: '참가 동의서를 내 주세요.' }
      ]
    })
    for (const expected of [
      /고칠 곳 10군데/,
      /\.hwpx로 끝나야/,
      /blocks 1번째\(title\).*줄바꿈/,
      /blocks 2번째\(paragraph\).*도시락/,
      /blocks 3번째\(memo\).*type은/,
      /blocks 4번째\(table\): rows 1번째 행이 1칸/,
      /blocks 4번째\(table\): rows 2번째 행 2번째 칸의 “장소 확인 필요”/,
      /blocks 5번째\(check\).*탭/,
      /blocks 6번째\(number\).*비었습니다/,
      /blocks 7번째\(blank\).*10까지/,
      /회신란이 필요/
    ]) {
      assert.match(text, expected)
    }
  })
  await check('사선이 든 글을 옮겨 적어도 안내가 그대로 감', async () => {
    const text = await refusal({
      name: '분수.hwpx',
      blocks: [{ type: 'heading', text: '1/2과\n1/3' }]
    })
    assert.match(text, /“1\/2과 1\/3”에 줄바꿈/)
  })
  await check('하는 일과 작성용 안내를 가림', async () => {
    const plain = ['인원 확인 후 돌아오기', '인원 확인 후 출발', '날짜 확인 후 신청하세요.']
    await save({
      name: '하는 일.hwpx',
      blocks: [title, ...plain.map((text) => ({ type: 'check', text }))]
    })
    for (const text of [
      '인원 확인 후 기입',
      '장소 확인 후 안내',
      '(시각 확인 후)',
      '인원 확인 후',
      '일정 확인 후 추후 공지',
      '인솔자 확인 필요'
    ]) {
      assert.match(
        await refusal({ name: '남긴 말.hwpx', blocks: [title, { type: 'paragraph', text }] }),
        /blocks 2번째\(paragraph\): “.*확인.*작성용/
      )
    }
  })
} finally {
  workspace.tickets.close()
  await service.close()
}
assert.deepEqual(failures, [])
