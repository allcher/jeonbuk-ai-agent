import scenes from '../../../../../shared/jeonbuk-scenes.json'
import { schoolFolderGreeting } from '#shared/bot-soul'
import { schoolAssistant } from '#shared/jeonbuk'
import { useRoomAssistant, useRoomFolderName } from '@/jeonbuk-ui/workroom-files'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { useBotHome } from '../../settings/bots/use-bot-home-file'
import type { NativeChatPersona } from '../../native-chat/host-access/NativeChatEmptyState'
import { useBotForChat, type BotChatHome } from '@/lib/bots/workspaces/bot-workspace'
import { BotAvatar } from '../avatars/BotAvatar'
import { useBotSoulDescription } from '../settings-view/bot-soul-description'

/** The first paragraph of the bot's SOUL.md; null until it has one of its own. */
export function useBotDescription(bot: Bot | null): string | null {
  return useBotSoulDescription(useBotHome(bot))
}

/** A chat in a bot's home greets as the bot: its picture, its name and its SOUL.md description. */
export function useBotChatPersona(home: BotChatHome | null): NativeChatPersona | null {
  const t = useTranslate()
  const bot = useBotForChat(home)
  const description = useBotDescription(bot)
  const localId = bot?.hostId === 'local' ? bot.id : undefined
  const folder = useRoomFolderName(localId)
  const assistant = useRoomAssistant(localId)
  if (!bot) {
    return null
  }
  const greeting = folder ? schoolFolderGreeting(folder) : null
  const autoDescription = greeting && description === `${greeting.title} ${greeting.subtitle}`
  const welcome = assistant
    ? {
        title: bot.name === schoolAssistant.name ? schoolAssistant.title : bot.name,
        subtitle: description ?? schoolAssistant.hint
      }
    : scenes.greeting
      ? greeting
      : null
  return {
    icon: <BotAvatar bot={bot} size="large" className="size-14 rounded-xl text-xl" />,
    name: bot.name,
    title: welcome?.title,
    subtitle:
      welcome?.subtitle ??
      (autoDescription ? null : description) ??
      t(
        'bots.chat.emptySubtitle',
        'Ask {{name}} anything. It remembers what matters across chats.',
        { name: bot.name }
      )
  }
}
