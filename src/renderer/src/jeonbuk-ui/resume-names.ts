import { useMemo } from 'react'
import { useBots } from '@/lib/bot-catalog'
import { findBotByWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import type { ResumeToastRow } from '@/components/native-chat-recovery/toast/native-chat-resume-toast-view'
import { jeonbukUI } from './mode'
import { schoolBotName } from './bot-name'
import { useListNames } from './workroom-files'

/** The chat title can be Home, and a prompt is private. Use the current bot's name instead. */
export function useSchoolResumeNames(rows: readonly ResumeToastRow[] | undefined) {
  const bots = useBots(jeonbukUI && !!rows)
  const names = useListNames()
  return useMemo(() => {
    if (!jeonbukUI || !rows) {
      return undefined
    }
    const result = new Map<string, string>()
    for (const { candidate } of rows) {
      const { sessionId, workspaceId, executionHostId } = candidate
      if (executionHostId && executionHostId !== 'local') {
        continue
      }
      const bot =
        findBotByWorkspace(bots, workspaceId, 'local') ??
        bots.find((entry) => entry.hostId === 'local' && entry.chatSessionId === sessionId)
      result.set(sessionId, bot ? schoolBotName(names.get(bot.id) ?? bot.name) : '봇')
    }
    return result
  }, [bots, names, rows])
}
