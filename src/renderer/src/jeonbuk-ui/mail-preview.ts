import { agentMessageDisplayText } from '#shared/agent-session/view/messages/agent-message-display-text'
import { agentMessagePreviewLine } from '#shared/agent-session/view/messages/agent-message-preview-line'
import {
  foldedMailCard,
  type FoldedMailCardModel
} from '#shared/agent-session/view/messages/folded-mail-card'
import type { NativeChatMessage } from '#shared/native-chat/native-chat-types'
import { sliceAtGraphemeCodeUnitLimit } from '#shared/text/surrogate-safe-text-slice'
import { isPlainRecord } from '#shared/validation/plain-record'
import { jeonbukUI } from './mode'
import { schoolBotName } from './bot-name'

// Only the receiving chat derives a title. Keep the neutral subject on the wire and in storage.
export const fixedSubject = '수업자료'

function requestView(raw: string) {
  const [message, evidence] = raw.split(/\r?\n이번 부탁에만 쓸 근거입니다\./, 2)
  const body = message.split(/\n\n`{3,}\n\{"schoolMail":/, 1)[0].trim()
  let line = body.split(/[\r\n\u2028\u2029]/, 1)[0]
  if (evidence !== undefined) {
    try {
      const entries: unknown = JSON.parse(evidence.split('\n')[1])
      if (!Array.isArray(entries)) {
        throw new Error('쪽지의 근거 목록을 확인하지 못했습니다.')
      }
      for (const entry of entries) {
        if (isPlainRecord(entry)) {
          for (const value of [entry.source, entry.value]) {
            if (typeof value === 'string' && value.trim()) {
              line = line.replaceAll(value.trim(), '…')
            }
          }
        }
      }
    } catch {
      // A shortened message can end halfway through its evidence.
      line = ''
    }
  }
  const clean = line
    .replace(/\b(?:sources?|value|schoolMail|receipt|messageId|botId|sessionId|callId)\b.*/i, '')
    .replace(
      /(?:orca_session_id|bot|session|run|dispatch):[\w-]+|(?:msg|task|bot|run|ctx|call|ses|row)_[\w-]+|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi,
      '…'
    )
    .replace(/["'‘“`][^"'’”`]*[\\/][^"'’”`]*["'’”`]/g, '…')
    .replace(/\S*[\\/].*$/, '…')
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
  const title = agentMessagePreviewLine(clean).line || '맡긴 일'
  const subject =
    title.length > 40 ? `${sliceAtGraphemeCodeUnitLimit(title, 39).trimEnd()}…` : title
  return { body, subject }
}

export function schoolMailView(message: NativeChatMessage, from = message.from) {
  const notice = from?.orchestration
  if (!jeonbukUI || notice?.message !== 'mail-notice' || notice.messages.length !== 1) {
    return
  }
  const text = agentMessageDisplayText(message.blocks, from, message.shortened)
  return text?.startsWith(`${fixedSubject}\n`)
    ? requestView(text.slice(fixedSubject.length))
    : undefined
}

export function schoolFoldedMail(card: FoldedMailCardModel | null) {
  if (!jeonbukUI || !card) {
    return card
  }
  const items = card.items.map((item) =>
    item.subject === fixedSubject ? { ...item, ...requestView(item.body) } : item
  )
  const shownSenders = card.shownSenders.map((sender) =>
    sender.bot && sender.name ? { ...sender, name: schoolBotName(sender.name) } : sender
  )
  return { ...card, items, shownSenders, firstSubject: items[0]?.subject ?? '' }
}

export function schoolMailLine(message: NativeChatMessage, original: string) {
  const { from, blocks, shortened } = message
  if (!jeonbukUI || !from || original !== fixedSubject) {
    return original
  }
  return (
    schoolMailView(message)?.subject ??
    schoolFoldedMail(foldedMailCard(blocks, from, shortened))?.firstSubject ??
    original
  )
}
