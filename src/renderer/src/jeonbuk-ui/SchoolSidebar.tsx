import { appStoreActions } from '@/store/actions'
import scenes from '../../../shared/jeonbuk-scenes.json'
import { StandardsCard } from './StandardsCard'
import { SortingCard } from './SortingCard'
import { roomActionEvent } from './room-actions'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FolderPlus, Pencil, TriangleAlert } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import type { SchoolRow } from '#shared/jeonbuk-folders'
import type { FolderWorkspace } from '#shared/folder-workspaces/folder-workspace-types'
import { BotSidebarRow } from '@/components/bots/sidebar/rows/BotSidebarRow'
import { BotRowLineView } from '@/components/bots/sidebar/rows/BotRowActivityLine'
import { BotHoverDetails, useBotRowDetails } from '@/components/bots/sidebar/rows/BotHoverDetails'
import { openBotFromSidebar } from '@/components/bots/sidebar/rows/BotRow'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useBots, useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useSchoolFolders, matchListNames, school, messageOf } from './use-school-folders'

const groups: never[] = []
type SchoolFolders = ReturnType<typeof useSchoolFolders>

function openRoom(bot: Bot, assistant: boolean, onOpen: () => void) {
  openBotFromSidebar(bot, () => {
    onOpen()
    if (!assistant) {
      appStoreActions.setRightSidebarTab('explorer')
    }
    appStoreActions.setRightSidebarOpen(!assistant)
  })
}
function RoomRow({
  bot,
  row,
  home,
  folders,
  onOpen
}: {
  bot: Bot
  row: SchoolRow
  home: FolderWorkspace
  folders: SchoolFolders
  onOpen: () => void
}) {
  const details = useBotRowDetails(bot, home)
  const { workspaceId, line, now, status } = details
  const active = useAppStoreKey('activeWorktreeId')
  const [rename, setRename] = useState(false)
  const assistant = row.role === 'assistant'
  function open() {
    if (!row.outside) {
      openRoom(bot, assistant, onOpen)
    }
  }
  return (
    <BotSidebarRow
      entryKey={botRefKey(bot)}
      avatar={<BotAvatar bot={bot} className="size-8 rounded-md text-sm" />}
      name={row.name}
      nameMark={row.outside ? <TriangleAlert className="size-4" aria-label="작업실 밖" /> : null}
      workspaceId={workspaceId}
      hostId={bot.hostId}
      status={status}
      isUnread={home.isUnread}
      isActive={active === workspaceId}
      actionsDisabled={folders.busy || row.outside}
      dimmed={row.outside}
      onOpen={(e) => {
        if (e.detail <= 1 && !e.repeat) {
          open()
        }
      }}
      onRename={async (name) => {
        if (name === row.name) {
          return
        }
        if (assistant) {
          if (!(await folders.rename(bot, name))) {
            throw new Error('비서 이름을 바꾸지 못했습니다.')
          }
        } else {
          await folders.renameRoom(bot, row, name)
        }
      }}
      beginRename={rename}
      onBeginRenameConsumed={() => setRename(false)}
      age={
        row.outside ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`${row.name} 이름 바꾸기`}
            disabled={folders.busy}
            onClick={(event) => {
              event.stopPropagation()
              setRename(true)
            }}
          >
            <Pencil className="size-3.5" />
          </Button>
        )
      }
      line={
        row.outside ? (
          <span className="text-xs text-muted-foreground">작업실 밖</span>
        ) : (
          <BotRowLineView
            line={line}
            unread={home.isUnread}
            now={now}
            fallback={assistant && row.name !== '비서' ? '비서' : null}
          />
        )
      }
      hoverDetails={(focus) => (
        <BotHoverDetails bot={bot} details={details} showHostOnFocus={focus} onOpenHome={open} />
      )}
      menuItems={null}
      menuFooter={null}
    />
  )
}

export function SchoolSidebar({ onOpen }: { onOpen: () => void }) {
  const ready = useAppStoreKey('persistedUIReady')
  const active = useAppStoreKey('activeWorktreeId')
  const catalog = useBots(ready)
  const folders = useSchoolFolders()
  const { desk, refresh } = folders
  const bots = useMemo(
    () =>
      desk.rows.flatMap((row) =>
        catalog.filter(
          (bot) => bot.id === row.botId && bot.agent === 'opencode' && bot.hostId === 'local'
        )
      ),
    [desk.rows, catalog]
  )
  const homes = useBotHomeWorkspaces(bots, groups)
  const [name, setName] = useState<string>()
  const [notice, setNotice] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (!ready) {
      return
    }
    let live = true
    void school({ action: 'list' }).then(
      () => {
        if (live) {
          void refresh()
        }
      },
      () => {}
    )
    return () => {
      live = false
    }
  }, [ready, refresh])
  const assistant = bots.find((bot) =>
    desk.rows.some((row) => row.botId === bot.id && row.role === 'assistant')
  )
  const assistantReady = !!assistant && homes.some((h) => h.id === assistant.folderWorkspaceId)
  useEffect(() => {
    if (!assistant || !assistantReady || started.current) {
      return
    }
    started.current = true
    void matchListNames(bots, desk.rows).catch((err) => setNotice(messageOf(err)))
    void school({ action: 'workroom' }).catch((err) => setNotice(messageOf(err)))
    if (!active || !bots.some((bot) => folderWorkspaceKey(bot.folderWorkspaceId) === active)) {
      openRoom(assistant, true, onOpen)
    }
  }, [active, assistant, assistantReady, bots, desk.rows, onOpen])
  useEffect(() => {
    const handle = (event: Event) => {
      if ((event as CustomEvent).detail === 'create') {
        setNotice('')
        setName('')
      } else if (assistant && assistantReady) {
        openRoom(assistant, true, onOpen)
      }
    }
    window.addEventListener(roomActionEvent, handle)
    return () => window.removeEventListener(roomActionEvent, handle)
  }, [assistant, assistantReady, onOpen])
  return (
    <div className="min-h-0 flex-1 overflow-auto px-2 py-3 scrollbar-sleek">
      {scenes.standards && <StandardsCard />}
      {scenes.sort && <SortingCard folders={folders} />}
      {desk.rows.map((row) => {
        const bot = bots.find((b) => b.id === row.botId)
        const home =
          bot &&
          homes.find(
            (h) => h.id === bot.folderWorkspaceId && (h.executionHostId ?? 'local') === bot.hostId
          )
        return bot && home ? (
          <RoomRow key={row.id} bot={bot} home={home} row={row} folders={folders} onOpen={onOpen} />
        ) : null
      })}
      {name === undefined ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="mt-1 w-full justify-start"
          disabled={folders.busy || !assistant}
          onClick={() => {
            setNotice('')
            setName('')
          }}
        >
          <FolderPlus className="size-4" />
          폴더 만들기
        </Button>
      ) : (
        <form
          className="mt-1 space-y-2"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!name.trim() || folders.busy) {
              return
            }
            const bot = await folders.add({ action: 'createFolder', name: name.trim() })
            if (bot) {
              setName(undefined)
              setNotice('')
              openRoom(bot, false, onOpen)
            }
          }}
        >
          <Input
            autoFocus
            aria-label="폴더 이름"
            placeholder="폴더 이름"
            maxLength={60}
            value={name}
            disabled={folders.busy}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.stopPropagation()
                setName(undefined)
              }
            }}
          />
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={folders.busy}
              onClick={() => setName(undefined)}
            >
              취소
            </Button>
            <Button type="submit" size="sm" disabled={!name.trim() || folders.busy}>
              만들기
            </Button>
          </div>
        </form>
      )}
      {(folders.warning || notice) && (
        <p role="status" className="mt-2 px-2 text-xs text-muted-foreground">
          {folders.warning || notice}
        </p>
      )}
    </div>
  )
}
