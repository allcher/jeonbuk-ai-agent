import type { ServerResponse } from 'node:http'
import { expect, it, vi } from 'vitest'
import { SchoolCommandPermission } from './command-permission'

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
