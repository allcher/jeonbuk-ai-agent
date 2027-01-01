import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { hwpxArchive } from '../../../src/main/jeonbuk/hwpx-zip.mjs'
import { documentText } from '../../../src/main/jeonbuk/documents.mjs'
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
  const [leader, perform] = bots.slice(0, 2).map(({ id }) => {
    const ticket = tickets.issue(id)
    tickets.started(ticket, { onExit() {} })
    rooms.turn(tickets.require(ticket).signal, '1')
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
  writeFileSync(join(room, '공연', '배정.txt'), '가을 공연')
  fills[0].source = [fills[0].source, '배정.txt']
  fills[1].source += ', 배정.txt'
  fills[2].source = [local, fills[2].source]
  fills[5].value = '담당 자리'
  fills.push({ id: 7, source: '쪽지.txt', value: '홍길동' })
  const input = { name, revision, fills }
  const unrelated = await perform('school_hwpx_edit', input)
  assert.equal(unrelated.status, 'unchanged')
  const result = await run('school_hwpx_edit', input)
  assert.equal(result.changedCount, 3)
  assert.equal(result.unchangedCount, 4)
  assert.match(result.notice, /값이 맞지 않습니다/)
  assert.match(result.notice, /없는 글.txt.*찾지 못했/)
  assert.match(result.notice, /쪽지.txt.*찾지 못했/)
  assert.doesNotMatch(result.notice, /비워 둔 칸/)
  assert.ok(result.after.includes(local))
  assert.ok(result.after.includes('배정.txt'))
  const text = documentText(file, readFileSync(file))
  assert.match(text, /작은 극장/)
  assert.match(text, /40,000원/)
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
  await run('school_mail', { action: 'reply', recipient: id, message: `${name} 모두 채웠습니다.` })
  const delivered = await answer
  assert.match(delivered.message, /대관 메모.txt/)
  assert.equal(delivered.confirmed.length, 1)
  assert.match(delivered.confirmed[0], /이번에 채운 칸 2개, 남은 빈칸: .*전화.*검토자/)
  assert.match(delivered.confirmed[0], /비용/)
  assert.ok(delivered.message.includes(delivered.confirmed[0]))
  writeFileSync(file, saved)
  console.log('저장 뒤 바뀐 이름표까지 답장 시점에 다시 읽어 채운 수와 남은 칸을 알림')
  await desk.handle({ action: 'undo', id: result.undoId })
  assert.deepEqual(readFileSync(file), bytes)
  assert.equal((await run('school_hwpx_edit', input)).status, 'unchanged')
  console.log(
    '다른 폴더의 날짜와 금액 표기·문구 확인, 없는 파일·경로 밖·없는 값·말뿐인 근거 거절, 다른 대화 및 답장 후 차단, 출처 전달과 복원 통과'
  )
} finally {
  await bridge.close()
}
