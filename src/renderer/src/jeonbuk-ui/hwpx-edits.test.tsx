// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '#shared/native-chat/native-chat-types'
import {
  buildNativeChatTranscriptSlots,
  type NativeChatMessageSlot
} from '@/components/native-chat/conversation/slots/native-chat-transcript-slots'
import { createNativeChatStreamedTranscript } from '@/components/native-chat/conversation/slots/native-chat-transcript-streamed-slots'
import type { NativeChatTranscriptSlotsInput } from '@/components/native-chat/conversation/slots/native-chat-transcript-input'
import { HwpxEditCard } from './HwpxEditCard'

const mode = vi.hoisted(() => ({ jeonbukUI: true }))
vi.mock('./mode', () => ({
  get jeonbukUI() {
    return mode.jeonbukUI
  },
  schoolDesktop: true,
  schoolOrca: false,
  hideSchoolFeature: () => false
}))
const school = vi.hoisted(() => vi.fn())
vi.mock('./use-school-folders', () => ({
  school,
  messageOf: (error: Error) => error.message
}))

// The preload's own calls; the card listens there for changed files.
Object.assign(window, { api: { app: {} } })
const undoId = (n: number) => `hwpx:00000000-0000-4000-8000-00000000000${n}`
const at = Date.parse('2027-01-01T00:00:00Z')
let count = 0
const text = (value: string): NativeChatBlock => ({ type: 'text', text: value })
function row(id: string, role: NativeChatMessage['role'], blocks: NativeChatBlock[]) {
  const message: NativeChatMessage = {
    id,
    role,
    blocks,
    timestamp: at + 1000 * count++,
    source: 'transcript'
  }
  return message
}
function edit(id: string, n: number, extra: object = {}) {
  return row(id, 'assistant', [
    { type: 'tool-call', name: 'school_hwpx_edit', input: {}, callId: id },
    {
      type: 'tool-result',
      callId: id,
      output: JSON.stringify({
        kind: 'hwpx-edit',
        status: 'changed',
        name: '모임.hwpx',
        before: '12일(화)',
        after: '15일(금)',
        undoId: undoId(n),
        ...extra
      })
    }
  ])
}
function input(
  messages: NativeChatMessage[],
  { live = false, ...rest }: { live?: boolean } & Partial<NativeChatTranscriptSlotsInput> = {}
): NativeChatTranscriptSlotsInput {
  const status = { startedAt: at, thinking: false }
  return {
    messages,
    turnKeys: messages.map(() => 'ask'),
    liveTurnKey: live ? 'ask' : undefined,
    receipts: new Map(),
    turnStatuses: live
      ? { active: { ...status, workedSeconds: null }, completedByTurn: {} }
      : { active: null, completedByTurn: { ask: { ...status, workedSeconds: 7 } } },
    turnDiffs: new Map(),
    expandedTurnKeys: new Set(),
    isWorking: live,
    lifecycleWorking: live,
    ...rest
  }
}
const slotsOf = (built: NativeChatTranscriptSlotsInput) =>
  buildNativeChatTranscriptSlots(built).filter(
    (slot): slot is NativeChatMessageSlot => slot.kind === 'message'
  )
const held = (slots: NativeChatMessageSlot[]) =>
  slots.flatMap((slot) => slot.hwpxEdits?.map((item) => [slot.message.id, item.undoId]) ?? [])
const ask = () => row('ask', 'user', [text('금요일로 바꿔 줘')])
const answer = () => row('answer', 'assistant', [text('15일로 고쳤습니다.')])

// Every card the transcript's rows would draw, in order.
const show = (built: NativeChatTranscriptSlotsInput) =>
  render(
    <>
      {slotsOf(built)
        .flatMap((slot) => slot.hwpxEdits ?? [])
        .map((change) => (
          <HwpxEditCard key={change.undoId} change={change} />
        ))}
    </>
  )

beforeEach(() => {
  mode.jeonbukUI = true
  localStorage.clear()
  school.mockReset()
})
afterEach(cleanup)

it('holds one card with the answer whether the work is folded or open', () => {
  const messages = [ask(), edit('fix', 1), answer()]
  const closed = slotsOf(input(messages))
  expect(closed.some((slot) => slot.message.id === 'fix' && slot.drawsMessage)).toBe(false)
  expect(held(closed)).toEqual([['answer', undoId(1)]])
  const open = slotsOf(input(messages, { expandedTurnKeys: new Set(['ask']) }))
  expect(open.some((slot) => slot.message.id === 'fix' && slot.drawsMessage)).toBe(true)
  expect(held(open)).toEqual([['answer', undoId(1)]])
})

it('keeps the undone state after the conversation opens again', async () => {
  let hwpx = 'kept'
  school.mockImplementation(async ({ action }) => {
    if (action === 'undo') {
      hwpx = 'restored'
    }
    return { hwpx, sorting: { files: [{ restored: true }] } }
  })
  const messages = [ask(), edit('fix', 2), answer()]
  await act(async () => show(input(messages)))
  await act(async () => {
    fireEvent.click(screen.getByText('되돌리기'))
  })
  expect(school).toHaveBeenCalledWith({ action: 'undo', id: undoId(2) })
  expect(screen.getByText('처음 문서로 되돌렸습니다.')).toBeTruthy()
  cleanup()
  vi.resetModules()
  // A fresh module stands for the app opened again: only the main process still knows.
  const { HwpxEditCard: Reopened } = await import('./HwpxEditCard')
  const [change] = slotsOf(input(messages)).flatMap((slot) => slot.hwpxEdits ?? [])
  await act(async () => {
    render(<Reopened change={change!} />)
  })
  expect(screen.queryByText('되돌리기')).toBeNull()
  expect(screen.getByText('처음 문서로 되돌렸습니다.')).toBeTruthy()
})

it('keeps the undo offer when the undo fails', async () => {
  school.mockRejectedValue(new Error('파일이 열려 있습니다.'))
  await act(async () => show(input([ask(), edit('fix', 3), answer()])))
  await act(async () => {
    fireEvent.click(screen.getByText('되돌리기'))
  })
  expect(screen.getByRole('alert').textContent).toBe('파일이 열려 있습니다.')
  expect(screen.getByText('되돌리기')).toBeTruthy()
})

it('holds the edit before the answer arrives, and in a turn that ends quiet', () => {
  expect(held(slotsOf(input([ask(), edit('fix', 4)], { live: true })))).toHaveLength(1)
  const quiet = [
    { ...row('ask', 'user', [text('고쳐 줘')]), from: { senders: [], messages: [] } as never },
    edit('fix', 5),
    row('done', 'assistant', [text('NO_REPLY')])
  ]
  expect(held(slotsOf(input(quiet, { botChat: true, botAnswers: true })))).toHaveLength(1)
})

it('finds an edit inside a run outside any turn', () => {
  const messages = [edit('one', 6), edit('two', 7)]
  const slots = slotsOf(input(messages, { turnKeys: [undefined, undefined] }))
  expect(held(slots).map(([, id]) => id)).toEqual([undoId(6), undoId(7)])
})

it('passes over old, broken and failed results', () => {
  const broken: NativeChatBlock[] = [
    { type: 'tool-result', output: '{"kind":"hwpx-edit"' },
    { type: 'tool-result', output: '{"kind":"hwpx-edit","status":"choose","matches":[]}' },
    { type: 'tool-result', output: 'null hwpx-edit' }
  ]
  const messages = [ask(), row('old', 'assistant', broken), answer()]
  expect(held(slotsOf(input(messages)))).toEqual([])
  expect(held(slotsOf(input([ask(), edit('fix', 8, { undoId: 'x' }), answer()])))).toEqual([])
})

it('patches a streamed answer without a rebuild and keeps its card', () => {
  const saved = [ask(), edit('fix', 9), answer()]
  const { messages, ...rest } = input(saved, { live: true })
  const transcript = createNativeChatStreamedTranscript()
  const first = transcript(rest, messages, messages)
  const longer = { ...saved[2]!, blocks: [text('15일로 고쳤습니다. 확인해 주세요.')] }
  const grown = [...saved.slice(0, 2), longer]
  const next = transcript(rest, messages, grown)
  // A full build makes every slot anew; a patch keeps the untouched ones.
  expect(next.slots[0]).toBe(first.slots[0])
  expect(held(next.slots as NativeChatMessageSlot[])).toEqual([['answer', undoId(9)]])
})

it('leaves the original Orca transcript as it was', () => {
  const messages = [ask(), edit('fix', 1), answer()]
  mode.jeonbukUI = false
  const slots = slotsOf(input(messages))
  expect(slots.every((slot) => !('hwpxEdits' in slot))).toBe(true)
})
