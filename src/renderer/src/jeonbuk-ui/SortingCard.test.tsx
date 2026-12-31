// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SortingCard } from './SortingCard'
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
vi.mock('./use-school-folders', () => ({
  school: async () => desk,
  messageOf: (error: Error) => error.message
}))

afterEach(cleanup)

it('names the submit button after what was picked', async () => {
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
