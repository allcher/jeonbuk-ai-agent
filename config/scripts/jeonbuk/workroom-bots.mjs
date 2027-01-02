import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'
import { scanFiles } from '../../../src/main/jeonbuk/arrange.mjs'
import { roomLabel } from '../../../src/main/jeonbuk/workroom-root.mjs'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
require('tsx/cjs')
const { folderWorkspaceKey } = require('../../../src/shared/workspace/identity/workspace-scope.ts')
const { botOfAddress } = require('../../../src/shared/bot-roster.ts')
const {
  hiddenRoomBot,
  restoreRoomSession
} = require('../../../src/main/jeonbuk/workroom-session.ts')

export async function checkRoomMarker(base, open, close, unexpected) {
  const owner = join(base, '표식 사용자')
  const known = ['Desktop', 'Documents', 'Downloads'].map((name) => join(base, '가짜 홈', name))
  for (const [i, label] of ['바탕 화면', '문서', '다운로드'].entries()) {
    assert.equal(
      roomLabel(join(known[i], '이번 학기', '작업실'), known),
      `${label} > 이번 학기 > 작업실`
    )
  }
  assert.equal(roomLabel(base, known), base)
  const sibling = join(base, '가짜 홈', 'Desktop2', '작업실')
  assert.equal(roomLabel(sibling, known), sibling)
  const room = join(known[0], '첫 판', '작업실')
  const next = join(known[2], '다음 판', '작업실')
  for (const dir of [room, next, owner]) {
    mkdirSync(dir, { recursive: true })
  }
  const marker = join(room, '.전북AI-작업실')
  const attrib = (...args) =>
    execFileSync(join(process.env.SystemRoot, 'System32', 'attrib.exe'), [...args, marker], {
      windowsHide: true,
      timeout: 5000,
      encoding: 'utf8'
    })
  const hidden = () => attrib().split(':')[0].includes('H')
  await open(room, unexpected, owner, known)
  close()
  const original = readFileSync(marker)
  assert.ok(hidden())
  assert.equal((await open(room, unexpected, owner, known)).roomNotice, undefined)
  close()
  assert.ok(hidden())
  assert.deepEqual(readFileSync(marker), original)
  attrib('-H')
  assert.ok(!hidden())
  const files = new FolderFiles(owner, room, { homes: [], known, reserved: [] })
  assert.deepEqual(
    files.status().files.map((row) => row.name),
    ['정리할 파일']
  )
  assert.deepEqual(scanFiles(files).files, [])
  const again = await open(next, unexpected, owner, known)
  close()
  assert.equal(again.roomNotice.path, '바탕 화면 > 첫 판 > 작업실')
  assert.equal(again.intake, join(room, '정리할 파일'))
  assert.ok(hidden())
  assert.deepEqual(readFileSync(marker), original)
  renameSync(room, join(known[0], '첫 판', '보관'))
  await assert.rejects(
    open(
      next,
      async (problem) => {
        assert.equal(problem.from, '바탕 화면 > 첫 판 > 작업실')
        return { action: 'close' }
      },
      owner,
      known
    ),
    /연결하지 않았습니다/
  )
  console.log(
    '새 표식과 앞 판 표식 숨김, 두 번째 열기, 목록·정리 제외, 물음과 알림 경로 줄이기 통과'
  )
}

export async function checkRoomBots(bridge, bots, askBot, subject, active, hidden) {
  const here = folderWorkspaceKey(active)
  const there = folderWorkspaceKey(hidden)
  const leader = folderWorkspaceKey('lead')
  const session = {
    activeWorktreeId: there,
    activeWorkspaceKey: there,
    activeTabId: '앞 탭',
    activeTabIdByWorktree: { [there]: '앞 탭', [leader]: '비서 탭' }
  }
  const restored = await restoreRoomSession(session)
  assert.equal(restored.activeWorkspaceKey, leader)
  assert.equal(restored.activeWorktreeId, leader)
  assert.equal(restored.activeTabId, '비서 탭')
  assert.equal(restored.activeTabIdByWorktree[there], '앞 탭')
  assert.equal(await hiddenRoomBot(there), true)
  assert.equal(await hiddenRoomBot(here), false)
  assert.equal(await hiddenRoomBot(leader), false)
  const own = { ...session, activeWorkspaceKey: here, activeWorktreeId: here }
  assert.equal(await restoreRoomSession(own), own)
  const inactive = hidden === 'books' ? '독서 지난 대화' : '새 독서 대화'
  assert.throws(() => bridge.tickets.issue(inactive), /연결된 봇/)
  assert.equal(botOfAddress(bots, subject).id, active)
  const team = JSON.parse(await askBot('비서 지난 대화', 'school_team'))
  assert.deepEqual(
    team.map((row) => row.name),
    ['비서', subject]
  )
  const ticket = bridge.tickets.issue('비서 지난 대화')
  bridge.tickets.started(ticket, { onExit() {} })
  try {
    const post = (args) => bridge.rooms.operate(ticket, 'school_mail', args, () => true)
    const letter = await post({
      recipient: subject,
      action: 'handoff',
      message: '자료를 확인해 주세요.'
    })
    assert.equal(letter.recipient, active)
    assert.equal(letter.local, true)
    await post({ receipt: letter.receipt, failed: true })
  } finally {
    bridge.tickets.revoke(ticket)
  }
}

export async function checkCancelledCreation(desk, path) {
  const name = '미완성'
  const make = async () => (await desk('createFolder', { name })).candidate
  const cancel = ({ root, creation }) => desk('cancelFolder', { root, creation })
  const empty = await make()
  await cancel(empty)
  assert.equal(existsSync(empty.root), false)
  const replaced = await make()
  renameSync(replaced.root, join(path, '원래 폴더'))
  mkdirSync(replaced.root)
  await cancel(replaced)
  assert.equal(existsSync(replaced.root), true)
  await assert.rejects(make(), /같은 이름/)
  assert.equal(existsSync(replaced.root), true)
  renameSync(replaced.root, join(path, '다른 폴더'))
  const filled = await make()
  writeFileSync(join(filled.root, '자료.txt'), '보관할 글')
  await cancel(filled)
  assert.equal(readFileSync(join(filled.root, '자료.txt'), 'utf8'), '보관할 글')
  console.log(
    '폴더봇 생성 취소 시 방금 만든 빈 폴더만 제거하고 기존 폴더, 바꿔 놓은 폴더, 새 자료 보존 통과'
  )
}

export async function checkRestoredBots(bots, fresh, returned, inbox, close, start) {
  const { freeBotName } = require('../../../src/main/bots/create/bot-free-name.ts')
  const service = {
    list: () => [...bots],
    ensureHome: async () => false,
    async create(name) {
      const bot = {
        id: `복구-${bots.length}`,
        name: freeBotName(bots, name),
        agent: 'opencode'
      }
      bots.push(bot)
      return bot
    }
  }
  const open = (path) => start(path, service)
  assert.equal(bots.length, 3)
  bots.length = 0
  const expectedFolders = readdirSync(fresh, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== inbox && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()
  const repaired = (await open(fresh)).rows
  assert.deepEqual(
    repaired
      .slice(1)
      .map((item) => item.name)
      .sort(),
    expectedFolders
  )
  assert.equal(bots.length, repaired.length)
  const lead = repaired[0].botId
  assert.equal(repaired[0].role, 'assistant')
  for (const row of repaired) {
    assert.ok(bots.some((bot) => bot.id === row.botId && bot.name === row.name))
  }
  close()
  const earlier = (await open(returned)).rows
  assert.equal(earlier[0].botId, lead)
  const total = repaired.length + earlier.length - 1
  assert.equal(bots.length, total)
  close()
  assert.deepEqual((await open(fresh)).rows, repaired)
  assert.equal(bots.length, total)
  assert.equal(readFileSync(join(fresh, '미완성', '자료.txt'), 'utf8'), '보관할 글')
  console.log('빈 봇 목록에서 폴더봇과 만능봇 복구, 작업실 전환 후에도 중복 없음')
}
