import { jeonbukUI } from '@/jeonbuk-ui/mode'
const fallback = '요청을 마치지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.'

export function teacherNotice(text: string, problem: boolean): string {
  if (!jeonbukUI || !problem) {
    return text
  }
  const message = text.trim().replace(/^(?:[A-Za-z0-9][A-Za-z0-9_. /()[\]#-]{0,120}[:：]\s*)+/u, '')
  if (!/[가-힣]/u.test(message) || /https?:\/\/|[A-Za-z]:[\\/]|[{}]|Bearer\s/i.test(message)) {
    return fallback
  }
  return message.split(/\r?\n\s*(?=at\s|[A-Za-z ]+:)/u)[0].trim() || fallback
}
