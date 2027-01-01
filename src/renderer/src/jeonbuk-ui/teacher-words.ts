import type { Translate } from '@/i18n/use-translate'
import { agentStateLabel } from '@/lib/agent-status/presentation/agent-state-label'
import { defaultAgentChatLabel } from '#shared/agent-session/conversation-naming/agent-session-chat-label'
import { agentVerdictDisplayMark } from '#shared/agent-status/lifecycle/agent-main-agent-verdict'
import type { CompactAgentStatusEntry } from '#shared/agent-status/presentation/agent-compact-status'
import type { AgentRowState } from '#shared/agent-status/presentation/agent-row-decay-state'
import { formatAgentToolPreview } from '#shared/agent-status/presentation/agent-row-tool-preview'
import { agentVerdictStatusLine } from '#shared/agent-status/presentation/agent-verdict-status-line'
import { HOME_CHAT_TITLE } from '#shared/bots/chat-tree/bot-chat-tree-homes'
import { isPlainRecord } from '#shared/validation/plain-record'
import { jeonbukUI } from './mode'
import { toolActivityWords } from './tool-words'

// 선생님 화면에서만 쓴다. 원본 모드에서는 받은 말을 그대로 돌려준다.

/** 번역을 거치지 않고 영어로 붙는 대화 제목 둘. 선생님이 지은 제목은 그대로 둔다. */
export function teacherChatTitle(title: string): string {
  if (!jeonbukUI) {
    return title
  }
  if (title === HOME_CHAT_TITLE) {
    return '기본 대화'
  }
  return title === defaultAgentChatLabel('opencode') ? '새 채팅' : title
}

/** 선생님은 안에서 도는 프로그램 이름을 알 필요가 없다. */
export function teacherAgentName(agent: string, label: string): string {
  return jeonbukUI && agent === 'opencode' ? '봇' : label
}

/** 왼쪽 목록의 둘째 줄. 실패와 멈춤, 쓰는 도구가 영어로 오는 것을 바꾼다. */
export function teacherStatusLine(
  line: string | null,
  entry: CompactAgentStatusEntry,
  state: AgentRowState,
  t: Translate
): string | null {
  if (!jeonbukUI || !line) {
    return line
  }
  const mark = agentVerdictDisplayMark(entry)
  if (mark && line === agentVerdictStatusLine(entry)) {
    return agentStateLabel(mark, t)
  }
  return entry.toolName && line === formatAgentToolPreview(entry, state)
    ? toolActivityWords(entry.toolName, true)
    : line
}

function readsKorean(text: string): boolean {
  const korean = text.match(/[가-힣]/gu)?.length ?? 0
  return korean > 0 && korean >= (text.match(/[A-Za-z]/g)?.length ?? 0)
}

/** 명령 줄의 말. 봇이 우리말로 적은 설명은 그대로 두고, 영어 설명이나 명령 글은 하는 일로 바꾼다. */
export function teacherCommandWords(text: string, running: boolean): string {
  return !jeonbukUI || readsKorean(text) ? text : toolActivityWords('bash', running)
}

/** 학교 도구 줄. 도구 이름과 넣은 값 대신 하는 일과 파일 이름만 보인다. */
export function teacherToolLine(
  tool: string,
  input: unknown
): { verb: string; target: string; title: string } | null {
  if (!jeonbukUI || !/\bschool_/.test(tool)) {
    return null
  }
  const file = isPlainRecord(input) && typeof input.name === 'string' ? input.name : ''
  return { verb: toolActivityWords(tool, false), target: file, title: file }
}
