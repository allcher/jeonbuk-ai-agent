import type { ServerResponse } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { acpStructuredPermissionHandler } from '../acp/requests/acp-structured-permission-handler'
import { SchoolCommandPermission } from './command-permission'
import { commandScope } from './command-scope.mjs'
import { shellPrefix } from './environment.mjs'
import { reviewOperation } from './command-review.mjs'
import { deletionPrompt } from './command-copy.mjs'
import { permitChange } from './command-keeper.mjs'
import {
  commandInventory,
  storeCommandOriginals,
  restoreCommandOriginals
} from './command-backup.mjs'
import type { RequestPermissionRequest } from '../acp/generated/acp-protocol.generated'

const command = "Remove-Item -LiteralPath '수업 초안.txt'"

function directoryRequest(
  toolCallId: string,
  directories: string[],
  text = command
): RequestPermissionRequest {
  return {
    sessionId: '수업',
    toolCall: {
      toolCallId,
      title: text,
      kind: 'other',
      status: 'pending',
      locations: directories.map((path) => ({ path })),
      rawInput: { command: text, directories, patterns: directories.map((dir) => join(dir, '*')) }
    },
    options: [
      { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
      { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
      { optionId: 'reject', kind: 'reject_once', name: 'Reject' }
    ]
  }
}

it.each(['허락', '거절', '다른 위치', '봇 개인 폴더'])(
  '지우기 확인 뒤 엔진이 한 번 더 폴더를 요청할 때 %s',
  async (choice) => {
    const base = mkdtempSync(join(tmpdir(), 'school-approval-'))
    try {
      const profile = join(base, 'profile')
      const workroom = join(base, '작업실')
      const root = join(workroom, '학급 활동')
      mkdirSync(root, { recursive: true })
      mkdirSync(profile)
      const path = join(root, '수업 초안.txt')
      const original = Buffer.from('연습 자료\r\n')
      writeFileSync(path, original)
      const scope = commandScope({
        profile,
        folder: 'bot',
        home: join(base, 'home'),
        program: join(base, 'program'),
        repo: join(base, 'repo'),
        teacher: true,
        workroom,
        workspace: root,
        registered: root
      })
      const prompts: RequestPermissionRequest[] = []
      const permission = new SchoolCommandPermission(async (request) => {
        prompts.push(request)
        return {
          outcome: {
            outcome: 'selected',
            optionId: choice !== '거절' && prompts.length === 1 ? 'once' : 'deny'
          }
        }
      })
      permission.begin('수업')
      const body = { tool: 'bash', callID: '지우기', args: { command, workdir: root } }
      const review = await reviewOperation(body, scope, false, permission)
      expect(review.decision).toBe('ask')
      expect('deletion' in review && review.deletion).toBe(true)
      const files = { profile, root: () => root }
      const stopped = new Int32Array(new SharedArrayBuffer(4))
      const plan = { targets: [path], ...commandInventory(files, [path], stopped) }
      const { title, detail } = deletionPrompt(body, scope, review, plan)
      const approved = await permission.ask(body.callID, title, permission.signal, false, detail)
      expect(prompts[0].options).toEqual([
        { optionId: 'deny', kind: 'reject_once', name: '그만두기' },
        { optionId: 'once', kind: 'allow_once', name: '지우기' }
      ])
      if (approved) {
        const id = storeCommandOriginals(files, plan, stopped)
        const checked: string[] = []
        permission.reviewed(
          body.callID,
          async (value) => {
            checked.push(value)
            return scope.inspect(value)
          },
          true,
          workroom
        )
        const dirs =
          choice === '다른 위치'
            ? [root, join(base, '다른 위치')]
            : choice === '봇 개인 폴더'
              ? [root, join(profile, 'bots', 'bot')]
              : [root]
        const request = directoryRequest(body.callID, dirs)
        const answer = await permission.engineRequest(request, {
          id: 42,
          signal: permission.signal
        })
        expect(checked).toEqual([...dirs, ...dirs.map((dir) => join(dir, '*'))])
        if (answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'once') {
          unlinkSync(path)
        }
        if (choice === '허락') {
          expect(prompts).toHaveLength(1)
          expect(existsSync(path)).toBe(false)
          restoreCommandOriginals(files, id, stopped)
          const replay = await permission.engineRequest(request, {
            id: 43,
            signal: permission.signal
          })
          expect(replay.outcome).not.toEqual({ outcome: 'selected', optionId: 'once' })
        }
      }
      expect(readFileSync(path)).toEqual(original)
      if (choice === '거절') {
        expect(prompts).toHaveLength(1)
      } else {
        const fallback = prompts[1]
        expect(fallback.options.map((option) => option.name)).toEqual(['한 번 허락', '거절'])
        expect(fallback.toolCall.title).toContain('명령을 실행')
        expect(fallback.toolCall.title).not.toContain(root)
        expect(fallback._meta?.['jeonbuk/detail']).toMatchObject({
          text: expect.stringContaining(command)
        })
        expect(permission.refused).toBe(true)
      }
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  }
)

it.each([
  '다른 번호',
  '빈 경로',
  '알 수 없는 경로',
  '일반 명령',
  '허락 없음',
  '보호된 곳',
  'shell'
])('엔진의 폴더 확인은 같은 부름의 한 번에만 적용한다 — %s', async (kind) => {
  const permission = new SchoolCommandPermission(async () => ({
    outcome: { outcome: 'selected', optionId: 'deny' }
  }))
  permission.begin('수업')
  const dir = tmpdir()
  permission.reviewed(
    'a',
    async (path) => ({ path, deny: kind === '보호된 곳' }),
    kind === '허락 없음',
    dir
  )
  const req = directoryRequest(kind === '다른 번호' ? 'b' : 'a', kind === '빈 경로' ? [] : [dir])
  req.toolCall.title = 'shell'
  if (kind === '일반 명령') {
    req.toolCall.kind = 'execute'
  }
  if (kind === '알 수 없는 경로') {
    req.toolCall.rawInput = { command, directories: [dir], patterns: ['*'] }
  }
  const reply = await permission.engineRequest(req, { id: 7, signal: permission.signal })
  expect(reply.outcome.outcome === 'selected' && reply.outcome.optionId === 'once').toBe(
    kind === 'shell'
  )
})

it.each(['그대로', '다른 명령', '다른 폴더 추가', '다른 부름'])(
  '작업실 밖에서 허락한 명령은 같은 부름과 경로에 한 번만 적용한다 — %s',
  async (kind) => {
    const base = mkdtempSync(join(tmpdir(), 'school-outside-'))
    try {
      const workroom = join(base, '작업실')
      const folder = join(base, '추가 자료')
      mkdirSync(workroom)
      mkdirSync(folder)
      const file = join(folder, '문장.txt')
      writeFileSync(file, '시험 문장')
      const scope = commandScope({
        profile: join(base, 'profile'),
        folder: 'bot',
        home: join(base, 'home'),
        program: join(base, 'program'),
        repo: join(base, 'repo'),
        teacher: true,
        workroom,
        workspace: workroom,
        registered: workroom
      })
      let prompts = 0
      const permission = new SchoolCommandPermission(async () => ({
        outcome: { outcome: 'selected', optionId: ++prompts === 1 ? 'once' : 'deny' }
      }))
      permission.begin('수업')
      const args = { command: `Get-Content -LiteralPath '${file}'`, workdir: workroom }
      const review = await reviewOperation(
        { tool: 'bash', callID: 'a', args },
        scope,
        false,
        permission
      )
      if (!('shell' in review) || !review.shell) {
        throw new Error('작업실 밖 명령 확인이 빠졌습니다.')
      }
      expect(
        await permission.ask(
          'a',
          review.title,
          permission.signal,
          review.outside,
          review.detail,
          review.shell
        )
      ).toBe(true)
      permission.reviewed('a', scope.inspect, true, workroom)
      const dirs = [folder, workroom]
      if (kind === '다른 폴더 추가') {
        dirs.push(join(base, '다른 곳'))
      }
      const request = directoryRequest(
        kind === '다른 부름' ? 'b' : 'a',
        dirs,
        shellPrefix + args.command + (kind === '다른 명령' ? ' -Raw' : '')
      )
      const respond = (id: number) =>
        permission.engineRequest(request, { id, signal: permission.signal })
      const answer = await respond(7)
      if (kind === '그대로') {
        expect(answer.outcome).toEqual({ outcome: 'selected', optionId: 'once' })
        expect(prompts).toBe(1)
        expect((await respond(8)).outcome).toEqual({ outcome: 'selected', optionId: 'reject' })
      } else {
        expect(answer.outcome).toEqual({ outcome: 'selected', optionId: 'reject' })
      }
      expect(prompts).toBe(2)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  }
)

function answer(permission: SchoolCommandPermission): string {
  let body = ''
  const res = {
    writeHead: vi.fn().mockReturnThis(),
    end: (text: string) => (body = text)
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the reply body matters here
  expect(permission.finishRefusal(res as unknown as ServerResponse, '모델', false, false)).toBe(
    true
  )
  return JSON.parse(body).content[0].text
}

async function refused(outside: boolean, files: string[]): Promise<string> {
  const permission = new SchoolCommandPermission(async () => ({
    outcome: { outcome: 'selected', optionId: 'deny' }
  }))
  permission.begin('대화')
  files.forEach((file) => permission.fileSaved(file))
  expect(await permission.ask('1', '명령 실행', permission.signal, outside)).toBe(false)
  expect(permission.refused).toBe(true)
  return answer(permission)
}

it('names the files saved in the turn instead of asking for files', async () => {
  const text = await refused(true, ['체험학습 계획서.hwpx', '자료 / 활동지.hwpx'])
  expect(text).toContain('체험학습 계획서.hwpx, 자료 / 활동지.hwpx')
  expect(text).toContain('허락을 받지 못해')
  expect(text).not.toContain('넣어 주세요')
})

it('asks for files only when a refused outside request left none', async () => {
  expect(await refused(true, [])).toContain('필요한 파일을 이 폴더에 넣어 주세요')
  expect(await refused(false, [])).toBe('허락을 받지 못해 이 작업을 멈췄습니다.')
})

it('forgets deleted files and files from an earlier turn', () => {
  const permission = new SchoolCommandPermission()
  permission.begin('대화')
  permission.fileSaved('지난 차례.hwpx')
  permission.begin('대화')
  permission.fileSaved('지운 글.txt')
  permission.fileGone('지운 글.txt')
  permission.refuse()
  expect(answer(permission)).toBe('허락을 받지 못해 이 작업을 멈췄습니다.')
})

it.each(['ask', 'full-access'] as const)('keeps the school prompt under %s', async (mode) => {
  vi.stubEnv('JEONBUK_DESKTOP', '1')
  try {
    const spec = { agent: 'opencode', dialect: {} }
    const child = {
      spec,
      permission: mode,
      lane: {},
      turns: { acceptsRequests: true },
      options: { configOptions: [], modeConfigId: () => undefined }
    }
    const prompts = {
      handle: async () => ({ outcome: { outcome: 'selected', optionId: 'deny' } })
    }
    // Only the ready chat and its answer are simulated; the real handler decides on auto-approval.
    const handler = acpStructuredPermissionHandler(
      () => child as unknown as ReturnType<Parameters<typeof acpStructuredPermissionHandler>[0]>,
      spec as unknown as Parameters<typeof acpStructuredPermissionHandler>[1],
      prompts as unknown as Parameters<typeof acpStructuredPermissionHandler>[2]
    )
    const permission = new SchoolCommandPermission(handler)
    permission.begin('대화')
    expect(await permission.ask('1', '글 지우기', permission.signal)).toBe(false)
    expect(permission.refused).toBe(true)
  } finally {
    vi.unstubAllEnvs()
  }
})

it('checks the sixth distinct existing file once across tools and waits for consent', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'school-check-'))
  try {
    const scope = commandScope({
      profile: join(folder, 'profile'),
      folder: '연습',
      home: join(folder, 'home'),
      program: join(folder, 'program'),
      repo: join(folder, 'repo'),
      workroom: folder,
      teacher: true,
      workspace: folder,
      registered: folder
    })
    const approval = Promise.withResolvers<boolean>()
    let asks = 0
    const permission = new SchoolCommandPermission(async () => {
      asks++
      return {
        outcome: { outcome: 'selected', optionId: (await approval.promise) ? 'once' : 'deny' }
      }
    })
    permission.begin('대화')
    const path = (i: number) => join(folder, `자료 ${i}.txt`)
    const review = (i: number, tool = 'write', args = {}, always = false) =>
      reviewOperation(
        { tool, callID: `test-${i}`, args: { filePath: path(i), ...args } },
        scope,
        false,
        permission,
        always
      )
    for (let i = 1; i <= 8; i++) {
      writeFileSync(path(i), '가\r\n가')
    }
    expect((await review(9, 'write', { empty: true }, true)).decision).toBe('allow')
    expect((await review(1, 'write', { empty: true })).decision).toBe('ask')
    expect(
      (await review(1, 'edit', { empty: true, oldString: '가', replaceAll: true })).decision
    ).toBe('ask')
    expect((await review(1, 'edit', { empty: true, oldString: '가\n가' })).decision).toBe('ask')
    expect((await review(1, 'edit', { empty: true, oldString: '가' })).decision).toBe('allow')
    expect((await review(1, 'edit', {}, true)).decision).toBe('ask')
    const schoolEdit = (i: number) =>
      permitChange(
        {
          teacher: true,
          catalog: { data: {} },
          commands: permission,
          approve: async () => false,
          signal: permission.signal
        },
        { action: 'replace' },
        { root: folder, category: [], name: `자료 ${i}.txt`, after: '나' },
        () => true
      )
    for (const i of [2, 2, 3, 4]) {
      expect(await schoolEdit(i)).toBe(true)
    }
    expect((await review(5)).decision).toBe('allow')
    expect(asks).toBe(0)
    const sixth = review(6, 'edit')
    await vi.waitFor(() => expect(asks).toBe(1))
    const seventh = schoolEdit(7)
    approval.resolve(true)
    expect((await sixth).decision).toBe('allow')
    expect(await seventh).toBe(true)
    expect((await review(8, 'write', { empty: true })).decision).toBe('ask')
    expect(asks).toBe(1)
    permission.begin('다음 부탁')
    expect(await permission.checkOverwrites([path(6)], false)).toBe('continue')
    expect(asks).toBe(1)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it('stops concurrent later writes too when a batch is refused', async () => {
  const permission = new SchoolCommandPermission(async () => ({
    outcome: { outcome: 'selected', optionId: 'deny' }
  }))
  permission.begin('부탁')
  expect(
    await Promise.all([
      permission.checkOverwrites(['1', '2', '3', '4', '5', '6'], false),
      permission.checkOverwrites(['7'], false)
    ])
  ).toEqual(['deny', 'deny'])
})
