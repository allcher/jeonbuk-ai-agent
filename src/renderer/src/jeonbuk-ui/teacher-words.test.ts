// @vitest-environment happy-dom
// 선생님 화면의 목록 둘째 줄, 대화 제목, 도구 줄에 영어가 남지 않고 원본 모드는 그대로인지 본다.
import { afterEach, expect, it, vi } from 'vitest'
import { compactAgentStatusLine } from '#shared/agent-status/presentation/agent-compact-status'

async function open(mode: 'teacher' | 'orca') {
  vi.resetModules()
  vi.stubEnv('RENDERER_VITE_JEONBUK', '1')
  vi.stubGlobal('api', { app: { schoolMode: mode } })
  const words = await import('./teacher-words')
  const { nativeChatRunCallWords } =
    await import('@/components/native-chat/tools/runs/native-chat-tool-run-label')
  const korean: Record<string, string> = {
    'auto.components.AgentStateDot.failed': '실패',
    'auto.components.AgentStateDot.interrupted': '중단됨',
    'auto.components.AgentStateDot.unconfirmed': '확인할 수 없음'
  }
  const t = ((key: string, fallback: string) => korean[key] ?? fallback) as never
  // 목록이 부르는 차례 그대로: 공용 함수가 만든 줄을 선생님 말로 바꾼다.
  const line = (fields: object, state: 'done' | 'working' = 'done') => {
    const entry = { state, prompt: '', updatedAt: 1, ...fields }
    const labels = { stopping: '', monitoring: '' }
    const shared = compactAgentStatusLine({ entry, state, presentation: {}, now: 2, labels })
    return words.teacherStatusLine(shared, entry, state, t)
  }
  return { ...words, line, nativeChatRunCallWords, t }
}

const ended = (outcome: string) => ({ mainAgent: { outcome, state: 'done' } })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('목록 둘째 줄의 상태와 쓰는 도구를 우리말로 보인다', async () => {
  const teacher = await open('teacher')
  const orca = await open('orca')
  const ends = ['failure', 'interruption', 'cancellation', 'unconfirmed']
  expect(ends.map((outcome) => teacher.line(ended(outcome)))).toEqual([
    '실패',
    '실패',
    '중단됨',
    '확인할 수 없음'
  ])
  expect(ends.map((outcome) => orca.line(ended(outcome)))).toEqual([
    'Failed',
    'Failed',
    'Interrupted by user',
    'Couldn’t confirm'
  ])
  const tool = { toolName: 'school_list', toolInput: '{"folders":[]}' }
  expect(teacher.line(tool, 'working')).toBe('파일 목록을 보고 있어요')
  expect(orca.line(tool, 'working')).toBe('school_list: {"folders":[]}')
  const command = { toolName: 'bash', toolInput: 'ls -la' }
  expect(teacher.line(command, 'working')).toBe('명령을 실행하고 있어요')
})

it('영어로 붙는 제목과 프로그램 이름만 바꾼다', async () => {
  const teacher = await open('teacher')
  expect(['Home Chat', 'OpenCode Chat', 'Home Chat 정리'].map(teacher.teacherChatTitle)).toEqual([
    '기본 대화',
    '새 채팅',
    'Home Chat 정리'
  ])
  expect(teacher.teacherAgentName('opencode', 'OpenCode')).toBe('봇')
  const orca = await open('orca')
  expect(orca.teacherChatTitle('Home Chat')).toBe('Home Chat')
  expect(orca.teacherAgentName('opencode', 'OpenCode')).toBe('OpenCode')
})

it('명령의 영어 설명은 하는 일로, 우리말 설명은 그대로 보인다', async () => {
  const header = { callCount: 1, latestCallLabel: null, latestCallCommand: null }
  const teacher = await open('teacher')
  const say = (text: string) =>
    teacher.nativeChatRunCallWords(header, { text }, undefined, teacher.t).ownWords
  expect(say('Delete the notice file')).toBe('명령 실행')
  expect(say('Remove-Item 안내문.txt')).toBe('명령 실행')
  expect(say('안내문 지우기')).toBe('안내문 지우기')
  const running = {
    type: 'tool-call',
    toolCallId: '1',
    name: 'bash',
    input: { command: 'ls -la', description: 'List files' }
  }
  expect(teacher.nativeChatRunCallWords(header, null, running as never, teacher.t).ownWords).toBe(
    '명령을 실행하고 있어요'
  )
  expect(teacher.teacherToolLine('school_hwpx', { name: '계획서.hwpx' })).toMatchObject({
    verb: '한글 문서 쓰기',
    target: '계획서.hwpx'
  })
  const orca = await open('orca')
  expect(
    orca.nativeChatRunCallWords(header, { text: 'Delete the notice file' }, undefined, orca.t)
      .ownWords
  ).toBe('Delete the notice file')
  expect(orca.teacherToolLine('school_hwpx', {})).toBeNull()
})
