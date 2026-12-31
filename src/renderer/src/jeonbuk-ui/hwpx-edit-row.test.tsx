// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { NativeChatMessage } from '#shared/native-chat/native-chat-types'
import { TooltipProvider } from '@/components/ui/tooltip'
import { buildNativeChatTranscriptSlots } from '@/components/native-chat/conversation/slots/native-chat-transcript-slots'
import { NativeChatTranscriptRow } from '@/components/native-chat/messages/rows/NativeChatTranscriptRow'

const mode = vi.hoisted(() => ({ jeonbukUI: true }))
vi.mock('./mode', () => ({
  get jeonbukUI() {
    return mode.jeonbukUI
  },
  schoolDesktop: true,
  schoolOrca: false,
  hideSchoolFeature: () => false
}))

// The preload's own calls; the card asks there how the document stands.
Object.assign(window, { api: { app: {} } })
afterEach(cleanup)

const at = Date.parse('2027-01-01T00:00:00Z')
const base = { timestamp: at, source: 'transcript' as const }
const messages: NativeChatMessage[] = [
  { ...base, id: 'ask', role: 'user', blocks: [{ type: 'text', text: '금요일로 바꿔 줘' }] },
  {
    ...base,
    id: 'fix',
    role: 'assistant',
    blocks: [
      { type: 'tool-call', name: 'school_hwpx_edit', input: {}, callId: 'fix' },
      {
        type: 'tool-result',
        callId: 'fix',
        output: JSON.stringify({
          kind: 'hwpx-edit',
          status: 'changed',
          name: '모임.hwpx',
          before: '12일(화)',
          after: '15일(금)',
          undoId: 'hwpx:00000000-0000-4000-8000-000000000001'
        })
      }
    ]
  },
  { ...base, id: 'answer', role: 'assistant', blocks: [{ type: 'text', text: '고쳤습니다.' }] }
]

function show(open: boolean) {
  const expandedTurnIds = new Set(open ? ['ask'] : [])
  const slots = buildNativeChatTranscriptSlots({
    messages,
    turnKeys: messages.map(() => 'ask'),
    liveTurnKey: undefined,
    receipts: new Map(),
    turnStatuses: {
      active: null,
      completedByTurn: { ask: { startedAt: at, thinking: false, workedSeconds: 7 } }
    },
    turnDiffs: new Map(),
    expandedTurnKeys: expandedTurnIds,
    isWorking: false,
    lifecycleWorking: false
  })
  render(
    <TooltipProvider>
      {slots.map((slot, index) => (
        <NativeChatTranscriptRow
          key={index}
          slot={slot}
          context={{
            expandSignal: false,
            revealedDiff: null,
            taskListPredecessors: new Map(),
            expandedTurnIds,
            onToggleExpandedTurn: () => {},
            onScrollMessageToTop: () => {},
            onRevealDiff: () => {}
          }}
        />
      ))}
    </TooltipProvider>
  )
}

it('draws the edit and its undo under a folded turn, and only once when it is opened', () => {
  show(false)
  expect(screen.getAllByLabelText('한글 문서 고친 곳')).toHaveLength(1)
  expect(screen.getByText('되돌리기')).toBeTruthy()
  cleanup()
  show(true)
  expect(screen.getAllByLabelText('한글 문서 고친 곳')).toHaveLength(1)
})

it('draws no card in the original Orca app', () => {
  mode.jeonbukUI = false
  show(true)
  expect(screen.getByText('고쳤습니다.')).toBeTruthy()
  expect(screen.queryByLabelText('한글 문서 고친 곳')).toBeNull()
})
