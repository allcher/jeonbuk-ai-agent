import { useId, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { botPreviewFacts, summarizeBotPreview } from '#shared/bots/sidebar/bot-collapsed-preview'
import type { BotHomeWorkersEntry } from '@/components/bots/sidebar/ordering/use-bot-sidebar-arrangement'
import { Button } from '@/components/ui/button'
import { CollapsePresence } from '@/components/ui/collapse'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'

// The saved toggle represents opting in to an open list, so old profiles start folded too.
const openKey = 'jeonbuk:folder-bots-open'

type Entry = {
  unread: boolean
  paused: boolean
  activity: Pick<BotHomeWorkersEntry, 'own' | 'workerStatuses' | 'asks'>
}

export function FolderBotGroup({ entries, children }: { entries: Entry[]; children: ReactNode }) {
  const id = useId()
  const expanded = useAppStoreKey('collapsedGroups', (keys) => keys.has(openKey))
  const summary = summarizeBotPreview(
    entries.map(({ unread, paused, activity }) =>
      botPreviewFacts({
        own: activity.own,
        workspaces: activity.workerStatuses,
        homeUnread: unread,
        paused
      })
    )
  )
  const waiting = entries.filter(({ activity }) => activity.asks.length).length
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="mt-1 h-auto w-full justify-start py-2 text-left whitespace-normal"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => appStoreActions.toggleCollapsedGroup(openKey)}
      >
        <ChevronRight aria-hidden className={expanded ? 'size-4 rotate-90' : 'size-4'} />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 break-keep">
          <span>폴더봇 {summary.total}개</span>
          {waiting > 0 && <span className="text-xs">허락 대기 {waiting}</span>}
          {summary.unread > 0 && <span className="text-xs">안 읽은 답 {summary.unread}</span>}
          {summary.working > 0 && <span className="text-xs">작업 중 {summary.working}</span>}
        </span>
      </Button>
      <CollapsePresence id={id} value={expanded ? children : null}>
        {(rows) => rows}
      </CollapsePresence>
    </>
  )
}
