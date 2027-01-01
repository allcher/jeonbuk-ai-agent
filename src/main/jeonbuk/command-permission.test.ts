import type { ServerResponse } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { acpStructuredPermissionHandler } from '../acp/requests/acp-structured-permission-handler'
import { SchoolCommandPermission } from './command-permission'
import { commandScope } from './command-scope.mjs'
import { reviewOperation } from './command-review.mjs'
import { permitChange } from './command-keeper.mjs'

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
