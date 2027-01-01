import { deepStrictEqual, equal, match, ok, rejects } from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'

ok(process.argv[2])
const dir = mkdtempSync(join(resolve(process.argv[2]), 'confirm-'))
const profile = join(dir, 'profile')
const root = join(dir, '자료')
mkdirSync(profile)
mkdirSync(root)
const name = '평가.csv'
const file = join(root, name)
const original = Buffer.from([0xb0, 0xa1, 44, 49])
const text = '나,2'
let yes = false
let intervening = false
let prompts = 0
const {
  desk: folder,
  tickets,
  environment,
  close
} = await startBridge({
  profile,
  repo: process.cwd(),
  home: join(dir, 'home'),
  sessionBot: () => 'test',
  lookup: () => ({ agent: 'opencode', name: '자료', id: 'test' }),
  models: [{ id: 'offline', label: '가상 문서 검사' }],
  requireKey() {},
  forward() {
    throw new Error('offline')
  },
  approve: async (change) => {
    prompts++
    equal(change.before, '가,1')
    deepStrictEqual(readFileSync(file), original)
    if (intervening) {
      writeFileSync(file, '동시에 고친 글')
    }
    return yes
  }
})
let ticket
async function request(tool, content = text) {
  const res = await fetch(new URL('/tool', environment.JBAI_BRIDGE), {
    method: 'POST',
    headers: { 'x-jbai': ticket },
    body: JSON.stringify({ tool, args: { folders: [], name, text: content, approved: true } }),
    signal: AbortSignal.timeout(10000)
  })
  return res.json()
}
try {
  await folder.handle({ action: 'attach', root, botId: 'test' })
  ticket = tickets.issue('가상 대화')
  tickets.started(ticket, { onExit() {} })
  writeFileSync(file, original)
  await rejects(folder.handle({ action: 'askChanges', enabled: '아니요' }), /설정/)
  match(await request('school_delete'), /그대로/)
  match(await request('school_replace', ' \n\t'), /그대로/)
  equal(prompts, 2)
  deepStrictEqual(readFileSync(file), original)
  yes = true
  const storage = join(profile, 'school-originals')
  writeFileSync(storage, '보관함을 만들 수 없는 상태')
  match((await request('school_delete')).error, /보관/)
  deepStrictEqual(readFileSync(file), original)
  rmSync(storage)
  for (const tool of ['school_replace', 'school_delete']) {
    match(await request(tool), /처리했습니다/)
    const { change } = await folder.status()
    writeFileSync(file, '선생님이 고친 것')
    await rejects(folder.restore(change.id), /다른 파일/)
    equal(readFileSync(file, 'utf8'), '선생님이 고친 것')
    rmSync(file)
    new FolderFiles(profile, root).restore(change.id)
    deepStrictEqual(readFileSync(file), original)
  }
  // A deletion needs consent even when the backup later fails. A normal edit does not.
  equal(prompts, 4)
  prompts = 0
  await folder.handle({ action: 'askChanges', enabled: true })
  for (const tool of ['school_replace', 'school_delete']) {
    yes = false
    match(await request(tool), /그대로/)
    deepStrictEqual(readFileSync(file), original)
    equal((await folder.status()).change, undefined)
    yes = true
    match(await request(tool), /처리했습니다/)
    if (tool === 'school_replace') {
      equal(readFileSync(file, 'utf8'), text)
    } else {
      equal(existsSync(file), false)
    }
    const { change } = await folder.status()
    await rejects(folder.restore('다른 요청'), /항목이 바뀌/)
    const reopened = new FolderFiles(profile, root)
    reopened.restore(change.id)
    deepStrictEqual(readFileSync(file), original)
  }
  intervening = true
  match((await request('school_replace')).error, /바뀌었습니다/)
  equal(readFileSync(file, 'utf8'), '동시에 고친 글')
  equal(prompts, 5)
  console.log(
    '수정·삭제 각각 거절과 승인, 재시작 후 원본 바이트 복원, 오래된 요청과 확인 중 변경 보호 통과'
  )
} finally {
  close()
  rmSync(dir, { recursive: true, force: true })
}
