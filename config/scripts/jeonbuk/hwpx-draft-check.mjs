// Replays requests the bot really sent (made-up school trip), then checks what a refusal says.
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { documentText } from '../../../src/main/jeonbuk/documents.mjs'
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
