// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SortingCard, SortingResultButton } from './SortingCard'
import type { SchoolRequest, Sorting } from '#shared/jeonbuk-folders'
// The card loads this late; loading it here keeps a slow first transform out of the wait below.
import '@/components/native-chat/prompts/NativeChatQuestionCard'

const desk = vi.hoisted(() => ({
  rows: [
    { id: 'a', botId: 'a', name: '비서', role: 'assistant' },
    { id: 'b', botId: 'b', name: '학급 일', role: 'folder' }
  ],
  sorting: {
    id: 'one',
    remaining: 0,
    at: '',
    undoable: false,
    workroom: true,
    files: [{ name: '참고.txt', reason: '어느 일인지 모르겠어요', uncertain: true }]
  }
}))
let result: Sorting | undefined
vi.mock('./use-school-folders', () => ({
  school: async (request: SchoolRequest) => {
    if (request.action === 'undo' && result && request.id === result.id) {
      const undone = { ...result, undoable: false }
      result = undefined
      return { ...desk, sorting: undone }
    }
    return { ...desk, sorting: result }
  },
  messageOf: (error: Error) => error.message
}))

afterEach(cleanup)

it('keeps folder creation available for undo without covering the chat, even before a move in the same batch', async () => {
  let changed = () => {}
  Object.assign(window, {
    api: {
      app: {
        onSchoolFilesChanged: (fn: () => void) => {
          changed = fn
        }
      }
    }
  })
  result = undefined
  render(
    <TooltipProvider>
      <SortingCard folders={{ desk, busy: false } as never} />
      <SortingResultButton />
    </TooltipProvider>
  )
  await act(async () => {})
  expect(screen.queryByRole('button')).toBeNull()
  const created = {
    ...desk.sorting,
    foldersOnly: true,
    undoable: true,
    files: [{ name: '학급 일', reason: '담당 봇 생성' }]
  }
  result = created
  await act(async () => changed())
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '새로 만든 폴더 보기' }))
  expect(await screen.findByRole('dialog', { name: '새로 만든 폴더' })).toBeTruthy()
  expect(screen.queryByText('그대로 둠')).toBeNull()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
  })
  expect(result).toBeUndefined()
  expect(screen.queryByText('새로 만든 폴더 보기')).toBeNull()
  fireEvent.click(screen.getByText('닫기'))
  result = { ...created, id: 'next' }
  await act(async () => changed())
  expect(screen.queryByRole('dialog')).toBeNull()
  result = {
    ...desk.sorting,
    id: 'next',
    files: [{ name: '알림.txt', location: '학급 일', reason: '학급 알림' }]
  }
  await act(async () => changed())
  expect(await screen.findByRole('dialog', { name: '파일 정리 결과' })).toBeTruthy()
  expect(screen.getByText('정리 결과 보기')).toBeTruthy()
})

it('names the submit button after what was picked', async () => {
  result = desk.sorting
  Object.assign(window, { api: { app: {} } })
  render(
    <TooltipProvider>
      <SortingCard folders={{ desk, busy: false } as never} />
    </TooltipProvider>
  )
  const move = await screen.findByText('학급 일')
  fireEvent.click(move)
  expect(screen.getByRole('button', { name: /여기로 옮기기/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^(제출|Submit)/ })).toBeNull()
  fireEvent.click(screen.getByText('그대로 두기'))
  expect(screen.queryByRole('button', { name: /여기로 옮기기/ })).toBeNull()
  // The picked option and the submit button.
  expect(screen.getAllByRole('button', { name: /^그대로 두기$/ })).toHaveLength(2)
})
