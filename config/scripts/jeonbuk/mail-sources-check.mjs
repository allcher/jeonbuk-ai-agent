import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { hwpxArchive } from '../../../src/main/jeonbuk/hwpx-zip.mjs'
import { documentText } from '../../../src/main/jeonbuk/documents.mjs'
import { sourceMatch } from '../../../src/main/jeonbuk/approval-facts.mjs'
import { replyCalls } from '../../../src/main/jeonbuk/reply-calls.mjs'
for (const date of ['5월 7일', '5/7', '05/07(월)']) {
  assert.equal(sourceMatch('2029. 5. 7.(월)', date), true)
  assert.equal(sourceMatch(date, '2029. 5. 7.(월)'), true)
}
assert.equal(sourceMatch('5월 7일(금)', '2029. 5. 7.'), false)
assert.equal(sourceMatch('5월 7일(금)', '5/7(목)'), false)
assert.equal(sourceMatch('5월 7일(금)', '5/7'), 'partial')
assert.equal(sourceMatch('2028. 5. 7.', '2029. 5. 7.'), false)
assert.equal(sourceMatch('5/8', '5월 7일'), false)
assert.equal(sourceMatch('18,900원', '18900원'), true)
assert.equal(sourceMatch('18900원', '18,900원'), true)
assert.equal(sourceMatch('18900원', '8,900원'), false)
const base = mkdtempSync(join(resolve(process.argv[2]), 'mail-sources-'))
const room = join(base, '작업실'),
  profile = join(base, 'profile'),
  home = join(base, 'home')
for (const dir of [room, profile, home]) {
  mkdirSync(dir)
}
process.env.JBAI_WORKROOM = room
const bots = ['만능봇', '공연', '대관'].map((name, i) => ({
  id: String(i),
  name,
  agent: 'opencode'
}))
const bridge = await startBridge({
  repo: resolve('.'),
  home,
  profile,
  teacher: true,
  places: { homes: [], known: [], reserved: [] },
  lookup: (id) => bots[+id],
  sessionBot: (id) => id,
  requireKey() {},
  filesChanged() {},
  forward() {
    throw new Error('외부 요청 금지')
  },
  models: [{ id: 'claude-haiku-5-5', label: '모의' }]
})
try {
  const { desk, rooms, tickets } = bridge
  await desk.handle({ action: 'workroom' })
  await desk.handle({ action: 'assistant', botId: '0' })
  for (const bot of bots.slice(1)) {
    const { candidate } = await desk.handle({ action: 'createFolder', name: bot.name })
    await desk.handle({ action: 'attach', root: candidate.root, botId: bot.id })
  }
  let owner
  const [leader, perform] = bots.slice(0, 2).map(({ id }) => {
    const ticket = tickets.issue(id)
    tickets.started(ticket, { onExit() {} })
    rooms.turn(tickets.require(ticket).signal, '1')
    if (id === '0') {
      owner = tickets.require(ticket).signal
    }
    return (tool, args) => rooms.operate(ticket, tool, args, () => true)
  })
  const name = '공연 안내.hwpx',
    file = join(room, '공연', name)
  const bytes = makeHwpx([
    { type: 'title', text: '공연 안내' },
    {
      type: 'table',
      headers: ['항목', '값'],
      rows: ['개최일', '비용', '장소', '확인', '전화', '말로만', '확인자'].map((label) => [
        label,
        ''
      ])
    }
  ])
  writeFileSync(file, bytes)
  const folder = '대관',
    memo = '대관 메모.txt'
  writeFileSync(join(room, folder, memo), '9월 8일, 대관료 4만 원, 작은 극장, 담당 자리')
  writeFileSync(join(base, '밖.txt'), '빈 운동장')
  const request = { action: 'handoff', recipient: '공연', message: '안내장을 채워 주세요.' }
  const source = { folder, name: memo, value: '작은 극장' }
  for (const invalid of [
    { ...source, folder: '..' },
    { ...source, name: '../../밖.txt' },
    { ...source, folder: base }
  ]) {
    await assert.rejects(leader('school_mail', { ...request, sources: [invalid] }))
  }
  await assert.rejects(perform('school_mail', { ...request, recipient: '대관', sources: [source] }))
  await assert.rejects(perform('school_read', { folders: ['..', folder], name: memo }))
  const sources = ['2031. 9. 8.', '40,000원', '작은 극장', '큰 극장', '연락처', '다른 자리'].map(
    (value, index) => ({ folder, name: index === 4 ? '없는 글.txt' : memo, value })
  )
  const send = await leader('school_mail', { ...request, sources })
  const id = 'msg_abcd1234abcd'
  const answer = leader('school_mail', { receipt: send.receipt, id })
  const worker = rooms.catalog.byBot('1')
  const active = tickets.issue('1')
  tickets.started(active, { onExit() {} })
  const current = rooms.turn(tickets.require(active).signal, '1')
  assert.deepEqual(rooms.delegations.started(worker, current, id), [id])
  const run = (tool, args) => rooms.operate(active, tool, args, () => true)
  const { revision } = await run('school_hwpx_find', { name })
  const fills = send.sources.map((item, i) => ({ ...item, id: i + 1 }))
  const local = '무대, 조명.txt'
  writeFileSync(join(room, '공연', local), '작은 극장')
  writeFileSync(join(room, '공연', '배정.txt'), '가을 공연 9월 8일, 40,000원')
  writeFileSync(join(room, '공연', '무대 배치.txt'), '소극장 무대에 의자 두 개')
  writeFileSync(join(room, '공연', '일정.txt'), '가을 무대는 구월 여드레')
  writeFileSync(join(room, '공연', '준비.txt'), '악보대 두 개를 빌리기로 했다.')
  writeFileSync(join(room, '공연', '리허설.txt'), '오후 네 시에 합주 연습을 시작합니다.')
  writeFileSync(join(room, '공연', '손상.docx'), '문서가 아닌 내용')
  const broken = await run('school_hwpx_edit', {
    name,
    revision,
    fills: [{ id: 1, source: '손상.docx', value: '봄' }]
  })
  assert.equal(broken.status, 'unchanged')
  assert.match(broken.notice, /읽지 못했/)
  assert.doesNotMatch(broken.notice, /근거:|확인 못 한 칸/)
  const combined = await perform('school_hwpx_edit', {
    name,
    revision,
    fills: [
      {
        id: 4,
        source: ['준비.txt', '리허설.txt', '준비.txt'],
        value: '16:00 합주 연습 (악보대 2개)'
      }
    ]
  })
  assert.equal(combined.changedCount, 1)
  assert.equal(
    combined.notice.split('\n').find((s) => s.startsWith('근거:')),
    '근거: 준비.txt, 리허설.txt'
  )
  assert.doesNotMatch(combined.notice, /확인 못 한 칸/)
  await desk.handle({ action: 'undo', id: combined.undoId })
  fills[0].source = [fills[0].source, '배정.txt', '일정.txt']
  fills[0].value = '9/8'
  fills[1].value = '40000원'
  fills[1].source += ', 배정.txt'
  fills[2].source = [local, fills[2].source, '무대 배치.txt']
  fills[5].value = '담당 자리'
  fills.push({ id: 7, source: '쪽지.txt', value: '홍길동' })
  const input = { name, revision, fills }
  const unrelated = await perform('school_hwpx_edit', input)
  assert.equal(unrelated.status, 'unchanged')
  const result = await run('school_hwpx_edit', input)
  assert.equal(result.changedCount, 3)
  assert.equal(result.unchangedCount, 4)
  assert.doesNotMatch(result.notice, /표기가 달라/)
  assert.match(result.notice, /값이 맞지 않습니다/)
  assert.match(result.notice, /없는 글.txt.*찾지 못했/)
  assert.match(result.notice, /쪽지.txt.*찾지 못했/)
  assert.doesNotMatch(result.notice, /비워 둔 칸/)
  assert.ok(result.after.includes(local))
  assert.ok(result.after.includes('배정.txt'))
  const line = result.notice.split('\n').find((s) => s.startsWith('근거:'))
  assert.equal(line, `근거: ${fills[0].source[0]}, 배정.txt, 일정.txt, ${local}, 무대 배치.txt`)
  assert.doesNotMatch(result.notice, /확인 못 한 칸/)
  const text = documentText(file, readFileSync(file))
  assert.match(text, /작은 극장/)
  assert.match(text, /40000원/)
  assert.doesNotMatch(text, /큰 극장|홍길동|담당 자리/)
  const saved = readFileSync(file)
  const archive = hwpxArchive(saved)
  const section = archive.sections[0]
  const next = archive
    .read(section)
    .toString()
    .replace('확인자', '검토자')
    .replace('작은 극장', '')
    .replace('>비용<', '>비용: ____<')
  writeFileSync(file, archive.replace(new Map([[section, Buffer.from(next)]])))
  await run('school_mail', {
    action: 'reply',
    recipient: id,
    message: `${name} 모두 채웠습니다.\n근거: 지어낸.txt`
  })
  const delivered = await answer
  assert.match(delivered.message, /대관 메모.txt/)
  assert.match(delivered.message, /근거: .*대관 메모.txt, 배정.txt, 일정.txt/)
  assert.doesNotMatch(
    delivered.message,
    /지어낸.txt|없는 글.txt|무대, 조명.txt|무대 배치.txt|확인 못 한 칸/
  )
  const evidence = rooms.turn(owner, '1').formEvidence
  assert.equal(evidence.size, 1)
  const fromStream = async (items) => {
    const response = new Response(
      items.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''),
      {
        headers: { 'content-type': 'text/event-stream' }
      }
    )
    return (await Array.fromAsync(replyCalls(response, 'test', () => {}, evidence))).map((chunk) =>
      JSON.parse(chunk.toString().trim().slice(6))
    )
  }
  const pieces = ['저장했습니다.\n\n**근', '거:** 지어낸.txt\n\n\n', '계산: 2 + 3 = 5']
  const blocks = pieces.map((text) => ({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'text_delta', text }
  }))
  const chat = pieces.map((content) => ({ choices: [{ index: 0, delta: { content } }] }))
  for (const text of [
    (await fromStream(blocks)).map((b) => b.delta.text).join(''),
    (await fromStream(chat)).map((b) => b.choices[0].delta.content).join('')
  ]) {
    assert.match(text, /공연 \/ 공연 안내.hwpx\n근거: .*대관 메모.txt, 배정.txt, 일정.txt/)
    assert.match(text, /저장했습니다\.\n\n계산:/)
    assert.doesNotMatch(text, /확인 못 한 칸|\n{3,}/)
    assert.match(text, /계산: 2 \+ 3 = 5/)
    assert.doesNotMatch(text, /지어낸|없는 글|무대, 조명/)
    assert.equal(text.match(/근거:/g).length, 1)
  }
  assert.equal(rooms.turn(owner, '2').formEvidence, undefined)
  console.log(
    '같은 폴더와 쪽지의 읽을 수 있는 근거 모으기, 두 대화 형식의 근거 교체와 빈 줄 정리, 새 부탁 분리 통과'
  )
  assert.equal(delivered.confirmed.length, 1)
  assert.match(delivered.confirmed[0], /이번에 채운 칸 2개, 남은 빈칸: .*전화.*검토자/)
  assert.match(delivered.confirmed[0], /비용/)
  assert.ok(delivered.message.includes(delivered.confirmed[0]))
  writeFileSync(file, saved)
  console.log('저장 뒤 바뀐 이름표까지 답장 시점에 다시 읽어 채운 수와 남은 칸을 알림')
  await desk.handle({ action: 'undo', id: result.undoId })
  assert.deepEqual(readFileSync(file), bytes)
  assert.equal((await run('school_hwpx_edit', input)).status, 'unchanged')
  const otherId = 'msg_abcd1234abce'
  writeFileSync(join(room, folder, memo), '2029. 5. 7.(월), 합계 18900')
  const nextMail = await leader('school_mail', {
    ...request,
    sources: [
      { ...source, value: '5월 7일' },
      { ...source, value: '18,900원' }
    ]
  })
  const nextAnswer = leader('school_mail', { receipt: nextMail.receipt, id: otherId })
  const nextTurn = rooms.turn(tickets.require(active).signal, '2')
  rooms.delegations.started(worker, nextTurn, otherId)
  const dateFill = { ...nextMail.sources[0], id: 1, value: '2030. 5. 7.' }
  const mismatch = await run('school_hwpx_edit', { name, revision, fills: [dateFill] })
  assert.match(mismatch.notice, /값이 맞지/)
  const retry = await run('school_hwpx_edit', {
    name,
    revision,
    fills: [
      { ...dateFill, value: '2029. 5. 7.(월)' },
      { ...nextMail.sources[1], id: 2 }
    ]
  })
  assert.equal(retry.changedCount, 2)
  assert.match(retry.notice, /근거: 대관\/대관 메모.txt/)
  assert.doesNotMatch(retry.notice, /확인 못 한 칸|표기가 달라/)
  await run('school_mail', { action: 'reply', recipient: otherId, message: name })
  const reply = await nextAnswer
  assert.match(reply.message, /근거: 대관\/대관 메모.txt/)
  assert.doesNotMatch(reply.message, /확인 못 한 칸|표기가 달라/)
  console.log('날짜와 금액 표기 통일, 다른 연도·요일·금액 차단, 표기가 달라도 근거 파일 전달 통과')
  console.log(
    '다른 폴더의 날짜와 금액 표기·문구 확인, 없는 파일·경로 밖·없는 값·말뿐인 근거 거절, 다른 대화 및 답장 후 차단, 출처 전달과 복원 통과'
  )
} finally {
  await bridge.close()
}
