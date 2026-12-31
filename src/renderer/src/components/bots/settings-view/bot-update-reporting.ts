import { toast } from 'sonner'
import { jeonbukUI } from '@/jeonbuk-ui/mode'
import { messageOf, renameListed } from '@/jeonbuk-ui/use-school-folders'
import { readHostBots, updateBot } from '@/lib/bot-catalog'
import type { BotRef } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import { botErrorMessage } from '../core/bot-presentation'

/** Saves a bot change; a refusal is reported in a toast and resolves to null. */
export function updateBotReporting(
  bot: BotRef,
  updates: Parameters<typeof updateBot>[1]
): Promise<Bot | null> {
  const listed = jeonbukUI && bot.hostId === 'local' && updates.name !== undefined
  const named = listed ? readHostBots('local').find((entry) => entry.id === bot.id) : undefined
  if (named && updates.name !== undefined) {
    const { name, ...rest } = updates
    return renameListed(named, name)
      .then((renamed) =>
        renamed && !Object.keys(rest).length
          ? { ...named, name }
          : updateBot(bot, renamed ? rest : updates)
      )
      .catch((error: unknown) => {
        toast.error(messageOf(error))
        return null
      })
  }
  return updateBot(bot, updates).catch((error: unknown) => {
    toast.error(botErrorMessage(error))
    return null
  })
}
