import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험할 임시 폴더를 지정해 주세요.')
const parent = resolve(process.argv[2])
const base = mkdtempSync(join(parent, 'files-changed-'))
const profile = join(base, 'profile')
const home = join(base, 'home')
const room = join(base, '작업실')
const root = join(room, '모임')
for (const dir of [profile, home, root]) {
  mkdirSync(dir, { recursive: true })
}
process.env.JBAI_WORKROOM = room
const places = { homes: [], known: [], reserved: [] }
const bot = { id: 'sample', name: '모임', folder: 'sample', agent: 'opencode' }
let told = 0
const confirmations = []
const bridge = await startBridge({
  repo: resolve('.'),
  profile,
  home,
  places,
  models: [{ id: 'claude-haiku-5-5', label: '모의' }],
  sessionBot: () => bot.id,
  lookup: () => bot,
  approve: async (change) => change.action === 'delete',
  requireKey() {},
  inspectLesson: async () => 'ok',
  filesChanged() {
    told++
  },
  forward() {
    throw new Error('외부 요청은 허용하지 않습니다.')
  }
})
let plain
try {
  bridge.rooms.catalog.attach(root, bot)
  const ticket = bridge.tickets.issue('sample', root)
  bridge.tickets.started(ticket, {
    onExit() {},
    schoolCommands: {
      signal: new AbortController().signal,
      async ask(_call, title) {
        confirmations.push(title)
        return false
      },
      reviewed() {},
      refuse() {},
      fileSaved() {},
      fileGone() {}
    }
  })
  const call = (tool, args) => bridge.rooms.operate(ticket, tool, args, () => true)
  async function tells(label, work, expected = true) {
    const before = told
    const result = await work()
    assert.equal(told > before, expected, `${label} 알림`)
    console.log(label, expected ? '바로 알림' : '알리지 않음')
    return result
  }
  await tells('빈 폴더의 첫 파일', () => call('school_create', { name: '하나.txt', text: '하나' }))
  await tells('폴더 만들기', () => call('school_mkdir', { name: '모음' }))
  await tells('고치기', () => call('school_replace', { name: '하나.txt', text: '둘' }))
  const { change } = await bridge.desk.status()
  await tells('고치기 되돌리기', () => bridge.desk.restore(change.id))
  assert.equal(readFileSync(join(root, '하나.txt'), 'utf8'), '하나')
  await tells('옮기기', () => call('school_move', { name: '하나.txt', destination: ['모음'] }))
  assert.ok(existsSync(join(root, '모음', '하나.txt')))
  await tells('지우기', () => call('school_delete', { folders: ['모음'], name: '하나.txt' }))
  writeFileSync(
    join(root, '모임.hwpx'),
    makeHwpx([{ type: 'paragraph', text: '회의 날짜 2027년 1월 12일(화)' }])
  )
  const edit = await tells('한글 고치기', () =>
    call('school_hwpx_edit', { name: '모임.hwpx', before: '1월 12일', after: '1월 15일' })
  )
  await tells('한글 되돌리기', () => bridge.desk.handle({ action: 'undo', id: edit.undoId }))
  await tells('목록 보기', () => call('school_list', {}), false)

  const post = async (path, body) => {
    const response = await fetch(`${bridge.environment.JBAI_BRIDGE}${path}`, {
      method: 'POST',
      headers: { 'x-jbai': ticket },
      body: JSON.stringify(body)
    })
    assert.equal(response.status, 200, await response.text())
  }
  const engine = (tool, args) => post('/check', { tool, callID: tool, args })
  const idle = () => post('/idle', { turn: '1' })
  await tells(
    '엔진 읽기',
    () => engine('read', { filePath: join(root, '모임.hwpx') }).then(idle),
    false
  )
  await engine('write', { filePath: join(root, '새 글.txt') })
  await tells('엔진이 직접 쓴 파일', idle)
  await tells('다음 쉼', idle, false)

  process.env.JBAI_BRIDGE = bridge.environment.JBAI_BRIDGE
  process.env.JBAI_TICKET = ticket
  process.env.JBAI_NATIVE_FILES = 'teacher'
  const { Classroom } = await import('../../../src/main/jeonbuk/plugin.mjs')
  const before = (await Classroom())['tool.execute.before']
  const check = (tool, args) => before({ tool, callID: tool }, { args })
  const filePath = join(root, '원래 글.txt')
  writeFileSync(filePath, '가나다')
  await check('read', { filePath })
  await check('write', { filePath: join(root, '처음.txt'), content: '' })
  await check('write', { filePath, content: '바뀐 글' })
  await check('edit', { filePath, oldString: '다', newString: '' })
  assert.equal(confirmations.length, 0)
  await assert.rejects(check('edit', { filePath, oldString: '가나다', newString: ' ' }), /허락/)
  await assert.rejects(check('write', { filePath, content: '\n' }), /허락/)
  await assert.rejects(check('read', { filePath: join(base, '밖.txt') }), /허락/)
  await assert.rejects(check('bash', { command: 'npm install sample' }), /허락/)
  await assert.rejects(check('bash', { command: 'curl https://example.invalid' }), /허락/)
  const patch = (line) =>
    check('apply_patch', {
      patchText: `*** Begin Patch\n*** Update File: ${filePath}\n@@\n-${line}\n*** End Patch`
    })
  await assert.rejects(patch('가나다'), /허락/)
  assert.equal(confirmations.length, 6)
  assert.equal(readFileSync(filePath, 'utf8'), '가나다')
  console.log('플러그인과 가짜 중계에서 기존 글 비우기·바깥 읽기·설치·전송은 먼저 확인')

  // Original Orca mode passes no listener, so nothing there changes.
  plain = openWorkspaceService(resolve('.'), profile, places)
  await plain.run(root, 'create', [[], '셋.txt', '셋'])
  console.log('알림 없는 원본 모드 저장 확인')
} finally {
  await plain?.close()
  bridge.close()
  if (dirname(base) === parent) {
    rmSync(base, { recursive: true, force: true })
  }
}
