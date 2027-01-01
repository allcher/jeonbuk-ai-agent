import { useCallback } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import type { NativeChatMessage } from '#shared/native-chat/native-chat-types'
import {
  BOT_REQUEST_CARD_COPY,
  sentRequestHeading
} from '#shared/bots/requests/bot-request-card-view'
import { agentMessagePrimarySender } from '#shared/agent-session/view/messages/agent-message-presentation'
import { nativeChatBotCardOf } from '#shared/native-chat/bot-cards/native-chat-bot-card-kind'
import { nativeChatNoticeBlock } from '#shared/native-chat/transcript/notices/native-chat-notice'
import { nativeChatBotUpdateLine } from '#shared/native-chat/transcript/bot-chat/native-chat-bot-update-line'
import { jeonbukUI } from './mode'
import { schoolBotName } from './bot-name'
import { fixedSubject, schoolMailLine } from './mail-preview'
import { useListNames } from './workroom-files'

/** A request's subject as the teacher should see it: none for the fixed one. */
export function shownSubject(subject: string) {
  return jeonbukUI && subject === fixedSubject ? '' : subject
}

function requestOf(message: NativeChatMessage) {
  const notice = nativeChatNoticeBlock(message.blocks)
  const card = notice && nativeChatBotCardOf(notice)
  return card?.kind === 'botRequest' && !card.value.client ? card.value : undefined
}

/** Words a fold's line with the left list's names, and names every bot the fold asked. */
export function useListedUpdateLine(updates: readonly NativeChatMessage[], t: Translate) {
  const names = useListNames()
  const bots = useBots(jeonbukUI)
  return useCallback(
    (message: NativeChatMessage): { sender: string | null; line: string } => {
      const original = nativeChatBotUpdateLine(message, t)
      if (!jeonbukUI) {
        return original
      }
      const from = message.from && agentMessagePrimarySender(message.from)
      if (message.from) {
        const bot =
          from?.bot &&
          from.party.orcaSessionId &&
          bots.find((item) => item.chatSessionId === from.party.orcaSessionId)
        return {
          sender: from?.bot
            ? schoolBotName((bot && names.get(bot.id)) || original.sender || '', from.name)
            : original.sender,
          line: schoolMailLine(message, original.line)
        }
      }
      const newest = requestOf(message)
      if (!newest) {
        return original
      }
      const asked = newest.messageId
        ? updates
            .slice(0, updates.indexOf(message) + 1)
            .map(requestOf)
            .filter((card) => card?.messageId && card.purpose === newest.purpose)
        : [newest]
      const listed = new Set(
        [...asked, newest].flatMap((card) =>
          card ? [schoolBotName(names.get(card.toBotId) ?? card.toBotName, card.toBotName)] : []
        )
      )
      const heading =
        sentRequestHeading(newest.purpose) === 'asked'
          ? t('components.native-chat.botRequest.asked', BOT_REQUEST_CARD_COPY.asked)
          : t('components.native-chat.botRequest.handedTo', BOT_REQUEST_CARD_COPY.handedTo)
      const subject = listed.size === 1 ? shownSubject(newest.subject) : ''
      return {
        sender: null,
        line: [`${heading} ${[...listed].join(', ')}`, subject].filter(Boolean).join(' · ')
      }
    },
    [bots, names, t, updates]
  )
}
