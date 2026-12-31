import { isPlainRecord } from '#shared/validation/plain-record'

// Only edit the outbound copy. Anthropic requires a matching result for every tool use.
export function omitDisconnectedCalls(messages: unknown, hidden: (name: string) => boolean) {
  if (!Array.isArray(messages)) {
    return
  }
  const ids = new Set<string>()
  for (const message of messages) {
    if (!isPlainRecord(message) || !Array.isArray(message.content)) {
      continue
    }
    const content = message.content.filter((part: unknown) => {
      if (!isPlainRecord(part)) {
        return true
      }
      if (
        part.type === 'tool_use' &&
        typeof part.name === 'string' &&
        typeof part.id === 'string' &&
        hidden(part.name)
      ) {
        ids.add(part.id)
        return false
      }
      return !(
        part.type === 'tool_result' &&
        typeof part.tool_use_id === 'string' &&
        ids.has(part.tool_use_id)
      )
    })
    if (content.length === message.content.length) {
      continue
    }
    if (content.every((part) => part?.type === 'thinking' || part?.type === 'redacted_thinking')) {
      content.push({ type: 'text', text: '연결을 끊은 도구의 이전 기록을 생략했습니다.' })
    }
    message.content = content
  }
}
