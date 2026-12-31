import { MessageSquarePlus } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { useBotNewChatLaunch } from '@/components/bots/chats/use-bot-new-chat-launch'
import { Button } from '@/components/ui/button'

export function ChatTools({ bot, workspaceId }: { bot: Bot; workspaceId: string }) {
  const { startSideChat } = useBotNewChatLaunch(bot, workspaceId)
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label="새 대화"
      title="새 대화"
      onClick={() => startSideChat(bot.agent)}
    >
      <MessageSquarePlus />
    </Button>
  )
}
