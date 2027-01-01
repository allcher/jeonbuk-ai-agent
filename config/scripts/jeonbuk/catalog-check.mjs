import { report } from '../../../src/main/jeonbuk/arrange.mjs'
import { Activity } from '../../../src/main/jeonbuk/activity.mjs'
import { MailLimit, createPost } from '../../../src/main/jeonbuk/post.mjs'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  renameSync,
  truncateSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { FolderCatalog } from '../../../src/main/jeonbuk/catalog.mjs'
import { EngineTickets } from '../../../src/main/jeonbuk/tickets.mjs'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'
import { createWorkspaces } from '../../../src/main/jeonbuk/workspaces.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { locations } from '../../../src/main/jeonbuk/locations.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'catalog-'))
const profile = join(base, 'profile')
const root = join(base, '6학년 (봄)')
const desk = join(base, '정리할 파일')
for (const p of [profile, root, desk]) {
  mkdirSync(p)
}
try {
  const catalog = new FolderCatalog(profile)
  const bot = { id: 'bot1', name: '6학년 (봄)' }
  const row = catalog.attach(root, bot)
  assert.deepEqual(readdirSync(root), [])
  catalog.setIntake(desk)
  assert.throws(() => catalog.candidate(join(root, '모둠')), /겹칩니다/)
  assert.throws(() => catalog.candidate(base), /겹칩니다/)
  assert.throws(() => catalog.candidate(desk), /겹칩니다/)
  assert.throws(() => catalog.candidate(join(base, '자료', bot.name)), /같은 이름/)
  assert.deepEqual(new FolderCatalog(profile).rows(), [row])
  const seats = new EngineTickets(catalog, () => bot.id)
  const first = seats.issue('chat1')
  const second = seats.issue('chat2')
  assert.notEqual(first, second)
  let stop
  seats.started(first, {
    onExit(fn) {
      stop = fn
    }
  })
  seats.started(second, { onExit() {} })
  assert.equal(seats.require(first).row.id, row.id)
  const signal = seats.require(first).signal
  stop()
  assert.ok(signal.aborted)
  assert.throws(() => seats.require(first), /종료/)
  assert.equal(seats.require(second).row.id, row.id)
  const files = new FolderFiles(profile, root)
  files.mkdir([], '모둠')
  files.mkdir(['모둠'], '활동 1')
  const parts = ['모둠', '활동 1']
  files.create(parts, '안내.txt', '처음')
  assert.equal(files.read(parts, '안내.txt'), '처음')
  assert.throws(() => files.read('모둠', '안내.txt'), /목록/)
  const edit = files.prepare('replace', parts, '안내.txt', '고침')
  files.apply(edit)
  catalog.remove(row.id)
  seats.remove(row.botId)
  assert.throws(() => seats.require(second), /종료/)
  assert.deepEqual(readdirSync(root), ['모둠'])
  assert.equal(readdirSync(join(profile, 'school-originals')).length, 1)
  assert.equal(readFileSync(join(root, ...parts, '안내.txt'), 'utf8'), '고침')
  const reopened = new FolderCatalog(profile)
  reopened.attach(root, { ...bot, id: 'bot2' })
  const restored = new FolderFiles(profile, root)
  restored.restore(edit.id)
  restored.create(['모둠'], '옛 글.txt', '처음 글')
  const legacy = restored.prepare('delete', ['모둠'], '옛 글.txt')
  restored.apply(legacy)
  const legacyDir = join(root, '.전북AI 보관함')
  mkdirSync(legacyDir)
  const data = join(
    profile,
    readdirSync(profile).find((name) => name.endsWith('.edits'))
  )
  const history = JSON.parse(readFileSync(data, 'utf8'))
  history[0].category = '모둠'
  writeFileSync(data, JSON.stringify(history))
  const saved = `${legacy.id}.bak`
  renameSync(join(profile, 'school-originals', saved), join(legacyDir, saved))
  writeFileSync(join(legacyDir, '개인 자료.txt'), '남아야 함')
  restored.adoptOriginals()
  assert.deepEqual(readdirSync(legacyDir), ['개인 자료.txt'])
  restored.restore(legacy.id)
  assert.equal(restored.read(['모둠'], '옛 글.txt'), '처음 글')
  console.log('기존 보관함에서 기록된 원본만 이관, 개인 자료 보존과 복원 통과')
  assert.equal(restored.read(parts, '안내.txt'), '처음')
  const folders = openWorkspaceService(resolve('.'), profile, locations())
  const workspace = createWorkspaces({
    profile,
    folders,
    sessionBot: (id) => (id === '비서 대화' ? 'leader' : 'bot2'),
    lookup: () => null,
    approve: async () => false,
    requireKey() {}
  })
  try {
    const token = workspace.tickets.issue('첫 대화')
    workspace.tickets.started(token, { onExit() {} })
    const run = (tool, args) => workspace.operate(token, tool, args, () => true)
    const request = { folders: parts, name: '안내.txt' }
    assert.equal(await run('school_read', request), '처음')
    workspace.catalog.save({ ...workspace.catalog.data, askChanges: true })
    assert.match(await run('school_delete', request), /승인이 없어/)
    assert.match(await run('school_move', { ...request, destination: [] }), /승인이 없어/)
    workspace.catalog.save({ ...workspace.catalog.data, askChanges: false })
    await run('school_move', { ...request, destination: [] })
    const movedChange = new FolderFiles(profile, root).status().change
    writeFileSync(join(root, request.name), '선생님이 바꾼 글')
    await assert.rejects(folders.run(root, 'restore', [movedChange.id]), /달라/)
    assert.equal(readFileSync(join(root, request.name), 'utf8'), '선생님이 바꾼 글')
    writeFileSync(join(root, request.name), '처음')
    await folders.run(root, 'restore', [movedChange.id])
    assert.equal(await run('school_read', request), '처음')
    await assert.rejects(run('school_search', { word: '' }), /낱말/)
    workspace.catalog.setAssistant({ id: 'leader', name: '비서' })
    assert.throws(
      () => workspace.catalog.setAssistant({ id: 'leader', name: bot.name }),
      /같은 이름/
    )
    workspace.catalog.setAssistant({ id: 'leader', name: '담임 비서' })
    const team = await run('school_team', {})
    assert.equal(team[0].name, '담임 비서')
    assert.equal(team[1].me, true)
    const row = workspace.catalog.byBot('bot2')
    const leader = workspace.catalog.byBot('leader')
    const id = 'msg_123456789012'
    const text = '2:30 회의\n3/4'
    await run('school_create', { name: '학교.txt', text })
    const post = createPost(workspace.catalog, workspace.activity, workspace.mailLimit)
    const mail = async (from, action, recipient, message = text) => {
      const lease = { row: from, signal: new AbortController().signal }
      const { receipt } = post(lease, { recipient, action, message })
      post(lease, { receipt, id })
    }
    await mail(leader, 'question', row.name)
    await mail(row, 'reply', id)
    await assert.rejects(mail(row, 'reply', 'msg_123456789013'), /답장/)
    await assert.rejects(mail(leader, 'question', '없는 봇'), /받을 봇/)
    const events = await run('school_history', {})
    assert.deepEqual(
      events.map((e) => e.action),
      ['답', '부탁', '만듦', '옮김']
    )
    assert.equal(events[0].detail, leader.name)
    assert.equal(events[1].actor, leader.name)
    assert.equal(events[2].folder, row.name)
    assert.deepEqual(new Activity(profile).recent(), events)
    assert.ok(!JSON.stringify(events.map(({ at: _at, ...event }) => event)).includes('2:30'))
    console.log(
      '비서 이름 변경과 중복 거절, 대화와 파일 기록 4개 재시작 후 보존, 잘못된 답장과 수신자 거절 통과'
    )
    await assert.rejects(mail(leader, 'question', row.name, '가'.repeat(2001)), /2000자/)
    await mail(leader, 'question', row.name, '가'.repeat(2000))
    for (let i = 0; i < 17; i++) {
      await mail(i % 2 ? leader : row, 'question', i % 2 ? row.name : leader.name)
    }
    await assert.rejects(mail(leader, 'question', row.name), /쪽지가 많아/)
    const reopenedLimit = new MailLimit(profile)
    assert.throws(() => reopenedLimit.reserve(), /쪽지가 많아/)
    reopenedLimit.reset()
    reopenedLimit.reserve()()
    assert.equal(reopenedLimit.count, 0)
    reopenedLimit.reserve()
    assert.equal(reopenedLimit.count, 1)
    console.log(
      '쪽지 2000자 허용, 2001자 거절, 합계 20통 이후와 재시작 후 중단, 새 요청 및 보내기 실패 처리 통과'
    )
    const primary = workspace.tickets.issue('비서 대화')
    workspace.tickets.started(primary, { onExit() {} })
    const dispatch = (tool, args = {}) => workspace.operate(primary, tool, args, () => true)
    for (const name of ['관찰.txt', '미정.txt', '학교.txt', '달라짐.txt']) {
      writeFileSync(join(desk, name), '생활 기록')
    }
    await assert.rejects(dispatch('school_move', { choices: [] }), /먼저/)
    const inspected = await dispatch('school_inbox')
    assert.ok(inspected.every((item) => item.text === '생활 기록' && !item.hash))
    await assert.rejects(
      dispatch('school_move', { choices: [{ name: '잘못.txt', reason: '기타' }] }),
      /파일 이름/
    )
    await dispatch('school_inbox')
    writeFileSync(join(desk, '달라짐.txt'), '새 글')
    const result = await dispatch('school_move', {
      choices: inspected.map(({ name }) => ({
        name,
        recipient: name === '미정.txt' ? '' : row.name,
        reason: '생활 기록'
      }))
    })
    assert.equal(result.filter((item) => item.location).length, 1)
    assert.match(result.find((item) => item.name === '학교.txt').reason, /같은 이름/)
    assert.match(result.find((item) => item.name === '달라짐.txt').reason, /달라/)
    assert.equal(readFileSync(join(root, '관찰.txt'), 'utf8'), '생활 기록')
    await run('school_move', { name: '관찰.txt', destination: parts })
    const logFile = join(profile, 'school-sorting.json')
    const logs = JSON.parse(readFileSync(logFile, 'utf8'))
    const current = logs.at(-1)
    const moved = current.files.find((f) => f.location)
    delete moved.location
    delete current.complete
    writeFileSync(logFile, JSON.stringify(logs))
    const recovered = await folders.run(desk, 'recover', [workspace.catalog.data.folders])
    assert.equal(recovered.length, 1)
    assert.equal(recovered[0].name, '관찰.txt')
    console.log('중간 기록 복구 후 최종 위치와 파일 해시 확인 통과')
    const last = report(profile)
    assert.equal(
      last.files.find((item) => item.name === '관찰.txt').location,
      '6학년 (봄) / 모둠 / 활동 1'
    )
    writeFileSync(join(desk, '관찰.txt'), '선생님 파일')
    const conflict = await workspace.undo(last.id)
    assert.match(conflict.files.find((item) => item.name === '관찰.txt').issue, /같은 이름/)
    assert.equal(readFileSync(join(desk, '관찰.txt'), 'utf8'), '선생님 파일')
    renameSync(join(desk, '관찰.txt'), join(desk, '다른 이름.txt'))
    const undone = await workspace.undo(last.id)
    assert.equal(undone.undoable, false)
    assert.equal(readFileSync(join(desk, '관찰.txt'), 'utf8'), '생활 기록')
    assert.equal((await run('school_history', {})).filter((e) => e.action === '옮김').length, 3)
    assert.equal(new FolderFiles(profile, root).status().change, undefined)
    console.log(
      '정리 4개 중 1개 전달 후 하위 폴더 이동, 미정·동명·변경 보존 3개, 복구 충돌과 한 번에 복원 통과'
    )
    for (let i = 0; i < 41; i++) {
      writeFileSync(join(desk, `학급${i}.txt`), '시험')
    }
    const page1 = await dispatch('school_inbox')
    assert.equal(page1.length, 40)
    const left = await dispatch('school_move', { choices: [] })
    assert.equal(left.remaining, 6)
    const page2 = await dispatch('school_inbox')
    assert.equal(page2.length, 6)
    assert.equal(new Set([...page1, ...page2].map((item) => item.name)).size, 46)
    await dispatch('school_move', { choices: [] })
    assert.equal(report(profile).files.length, 46)
    assert.equal(report(profile).remaining, 0)
    console.log('46개 중 40개 모두 남겨도 나머지 6개부터 이어 읽기와 누적 결과표 통과')
    const extensions = ['jpeg', 'pptx', 'ppt', 'doc', 'xls', 'jpg', 'png', 'pdf']
    const names = extensions.map((ext) => `수업자료.${ext}`)
    for (const name of [...names, '보류.zip', '보류.exe', '보류.lnk', '초과.pdf', '보류.pdf']) {
      writeFileSync(join(desk, name), '합성 시험 파일')
    }
    truncateSync(join(desk, '초과.pdf'), 200 * 1024 * 1024 + 1)
    const moveBase = join(base, '별도 시험')
    mkdirSync(moveBase)
    for (const name of readdirSync(desk)) {
      if (!names.includes(name) && !name.startsWith('보류') && !name.startsWith('초과')) {
        renameSync(join(desk, name), join(moveBase, name))
      }
    }
    const media = await dispatch('school_inbox')
    assert.equal(media.filter((f) => f.nameOnly && !f.text).length, 9)
    assert.equal(media.filter((f) => f.blocked).length, 4)
    assert.equal(media.find((f) => f.name === '보류.pdf').nameOnly, true)
    assert.match(media.find((f) => f.name === '초과.pdf').reason, /200MB/)
    const movedFiles = await dispatch('school_move', {
      choices: names.map((name) => ({ name, recipient: row.name, reason: '수업 자료' }))
    })
    assert.equal(movedFiles.filter((item) => item.location).length, 8)
    assert.match(movedFiles.find((item) => item.name === '수업자료.pdf').reason, /이름으로/)
    assert.equal(readFileSync(join(desk, '보류.pdf'), 'utf8'), '합성 시험 파일')
    for (const name of names) {
      await assert.rejects(run('school_read', { name }))
      await assert.rejects(run('school_create', { name, text: '새 파일' }))
      await assert.rejects(run('school_replace', { name, text: '바뀜' }))
    }
    await workspace.undo(report(profile).id)
    for (const name of names) {
      assert.equal(readFileSync(join(desk, name), 'utf8'), '합성 시험 파일')
    }
    console.log(
      '이름만 보는 8개 형식 이동과 복원, 읽지 못한 PDF 분류와 보류, 실행·압축·바로가기·200MB 초과 보존 통과'
    )
    const desktop = join(base, 'Desktop')
    mkdirSync(desktop)
    const service = openWorkspaceService(resolve('.'), profile, locations([desktop]))
    try {
      const start = (mode) => service.run(desktop, 'intake', [mode])
      const created = await start('start')
      assert.equal(created.root, join(desktop, '정리할 파일'))
      writeFileSync(join(created.root, '원본.txt'), '남김')
      assert.ok((await start('start')).existing)
      assert.equal((await start('existing')).root, created.root)
      assert.equal((await start('another')).root, join(desktop, '정리할 파일 (2)'))
      assert.equal(readFileSync(join(created.root, '원본.txt'), 'utf8'), '남김')
      renameSync(created.root, join(desktop, '이름 변경'))
      assert.ok(await service.run(created.root, 'missing'))
      await service.run(created.root, 'recreate')
      assert.equal(await service.run(created.root, 'missing'), false)
      assert.deepEqual(readdirSync(created.root), [])
      console.log('이름을 바꾼 정리 폴더 감지와 빈 폴더 다시 만들기 통과')
      console.log(
        '가상 바탕 화면에서 처음 만들기, 기존 폴더 확인, 다른 이름 만들기, 원본 보존 통과'
      )
    } finally {
      await service.close()
    }
    workspace.remove(workspace.catalog.byBot('bot2').id)
    await assert.rejects(run('school_list', {}), /종료/)
    console.log(
      '별도 파일 스레드에서 문서 읽기, 삭제 거절, 검색어 오류, 목록 제거로 발급 종료 통과'
    )
  } finally {
    workspace.tickets.close()
    await folders.close()
  }
  console.log(
    '겹침과 이름 중복 4건, 대화별 발급·종료·분리, 두 단계 하위 폴더, 제거 후 파일 보존 및 재등록 복원 통과'
  )
} finally {
  rmSync(base, { recursive: true, force: true })
}
