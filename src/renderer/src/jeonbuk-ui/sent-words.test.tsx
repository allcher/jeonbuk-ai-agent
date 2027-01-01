// @vitest-environment happy-dom
// 선생님이 보낸 말은 어떤 말이든 대화에 남고 봇에게 가야 한다.
// 할 일을 적는 말로 보고 화면이 가로채 답 없이 사라지던 일이 다시 생기면 여기서 떨어진다.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => {
  vi.stubEnv('RENDERER_VITE_JEONBUK', '1')
  return vi.fn((_target: unknown, _method: string, _params: unknown) => new Promise(() => {}))
})
vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: call
}))
vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-support', () => ({
  structuredAgentSessionHostSupports: vi.fn(async () => true),
  structuredAgentSessionHostCapabilityState: vi.fn(async () => 'supported')
}))

import { useStructuredAgentSessionSends } from '@/components/native-chat/session/structured/delivery/use-structured-agent-session-sends'
import { resetStructuredAgentSessionSendsForTests } from '@/lib/agent-session/messaging/structured-delivery/structured-agent-session-message-sender'
import { noteStructuredAgentSessionFence } from '@/lib/agent-session/messaging/structured-agent-session-send-attempt'
import { jeonbukUI } from './mode'

const session = 'teacher-chat'

beforeEach(() => {
  call.mockClear()
  noteStructuredAgentSessionFence(session, 1)
})
afterEach(() => {
  cleanup()
  resetStructuredAgentSessionSendsForTests()
})

it.each([
  '오늘 할 일 알려 줘',
  '내 할 일 보여 줘',
  '할 일 목록 만들어 줘',
  '다음 주 할 일을 표로 정리해 줘',
  '내일까지 낼 계획서에 안전 대책 넣어 줘',
  '1월 5일까지 낼 보고서에 표 추가해 줘',
  '그거 지워 줘',
  '그 일 끝',
  '도구 뭐 쓸 수 있어?',
  '학교 도구로 뭐 할 수 있어?',
  '학교 할 일을 표로 정리해 줘',
  '안녕하세요'
])('교사용에서 보낸 "%s"가 대화에 남고 봇에게 간다', async (words) => {
  expect(jeonbukUI).toBe(true)
  const { result } = renderHook(() =>
    useStructuredAgentSessionSends({
      sessionId: session,
      target: { kind: 'local' },
      activeAgent: 'opencode',
      fence: 1,
      submissions: [],
      queuedMessageIds: [],
      queue: {
        capability: 'supported',
        followUpsQueue: false,
        isWorking: false,
        stopping: false,
        session: { queuedMessages: null },
        prompts: []
      },
      historyLoaded: true
    })
  )
  await act(async () => {
    expect(result.current.send(words)).toBeTruthy()
    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve()
    }
  })
  expect(result.current.pending.map((entry) => entry.body.blocks)).toEqual([
    [{ type: 'text', text: words }]
  ])
  const sent = call.mock.calls.filter(([, method]) => method === 'agentSession.send')
  expect(sent.map(([, , params]) => params)).toMatchObject([
    { body: { blocks: [{ type: 'text', text: words }] } }
  ])
})
