import { appStoreActions } from '@/store/actions'
import scenes from '../../../shared/jeonbuk-scenes.json'
import { StandardsCard } from './StandardsCard'
import { SortingCard } from './SortingCard'
import { roomActionEvent } from './room-actions'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FolderPlus, Pencil, TriangleAlert } from 'lucide-react'
import { schoolAssistant } from '#shared/jeonbuk'
import { useBotHomeWorkers } from '@/components/bots/sidebar/ordering/use-bot-sidebar-arrangement'
import { FolderBotGroup } from './FolderBotGroup'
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
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useWindowWidth } from '@/components/right-sidebar/layout/use-window-width'
import {
  RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA,
  RIGHT_SIDEBAR_MIN_WIDTH,
  selectRightSidebarOccupiedWidth
} from '@/components/right-sidebar/layout/right-sidebar-width'
import { useSchoolFolders, matchListNames, school, messageOf } from './use-school-folders'

const groups: never[] = []
type SchoolFolders = ReturnType<typeof useSchoolFolders>

function useSchoolSidebarFit() {
  const width = useWindowWidth()
  const occupied = useAppStoreFields(
    [
      'settings',
      'appRailIntroStage',
      'appRailPreview',
      'activeView',
      'sidebarOpen',
      'sidebarWidth',
      'activityBarPosition'
    ],
    selectRightSidebarOccupiedWidth
  )
  const left = useAppStoreKey('sidebarOpen')
  const right = useAppStoreKey('rightSidebarOpen')
  const wasRightOpen = useRef(right)
  useLayoutEffect(() => {
    const openedRight = !wasRightOpen.current && right
    wasRightOpen.current = right
    if (
      left &&
      right &&
      width !== null &&
      width - occupied < RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA + RIGHT_SIDEBAR_MIN_WIDTH
    ) {
      if (openedRight) {
        appStoreActions.setSidebarOpen(false)
      } else {
        appStoreActions.setRightSidebarOpen(false)
      }
    }
  }, [left, right, width, occupied])
}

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
      displayTitle={
        assistant
          ? row.name === schoolAssistant.name
            ? schoolAssistant.title
            : row.name
          : undefined
      }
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
            throw new Error('만능봇 이름을 바꾸지 못했습니다.')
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
        ) : assistant && !home.isUnread && status !== 'working' && status !== 'permission' ? (
          <span className="text-xs leading-4 text-muted-foreground">{schoolAssistant.hint}</span>
        ) : (
          <BotRowLineView
            line={line}
            unread={home.isUnread}
            now={now}
            fallback={assistant ? schoolAssistant.hint : null}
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
  useSchoolSidebarFit()
  const ready = useAppStoreKey('persistedUIReady')
  const sessionReady = useAppStoreKey('workspaceSessionReady')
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
  const listed = useMemo(
    () =>
      desk.rows.flatMap((row) => {
        const bot = bots.find((entry) => entry.id === row.botId)
        const home =
          bot &&
          homes.find(
            (h) => h.id === bot.folderWorkspaceId && (h.executionHostId ?? 'local') === bot.hostId
          )
        return bot && home ? [{ row, bot, home }] : []
      }),
    [bots, desk.rows, homes]
  )
  const folderRows = useMemo(() => listed.filter(({ row }) => row.role === 'folder'), [listed])
  const workers = useBotHomeWorkers(folderRows)
  const [name, setName] = useState<string>()
  const [notice, setNotice] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (!ready) {
      return
    }
    void refresh()
  }, [ready, refresh])
  const assistant = bots.find((bot) =>
    desk.rows.some((row) => row.botId === bot.id && row.role === 'assistant')
  )
  const assistantReady = !!assistant && homes.some((h) => h.id === assistant.folderWorkspaceId)
  useEffect(() => {
    if (!assistant || !assistantReady || !sessionReady || started.current) {
      return
    }
    started.current = true
    void matchListNames(bots, desk.rows).catch((err) => setNotice(messageOf(err)))
    void school({ action: 'workroom' }).catch((err) => setNotice(messageOf(err)))
    if (!active || !bots.some((bot) => folderWorkspaceKey(bot.folderWorkspaceId) === active)) {
      openRoom(assistant, true, onOpen)
    }
  }, [active, assistant, assistantReady, bots, desk.rows, onOpen, sessionReady])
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
  const room = ({ row, bot, home }: (typeof listed)[number]) => (
    <RoomRow key={row.id} bot={bot} home={home} row={row} folders={folders} onOpen={onOpen} />
  )
  return (
    <div className="min-h-0 flex-1 overflow-auto px-2 py-3 scrollbar-sleek">
      {listed.filter(({ row }) => row.role === 'assistant').map(room)}
      {desk.roomNotice && (
        <p
          className="mb-2 truncate px-2 text-xs text-muted-foreground"
          title={desk.roomNotice.path}
        >
          {desk.roomNotice.text}
        </p>
      )}
      {scenes.standards && <StandardsCard />}
      {scenes.sort && <SortingCard folders={folders} />}
      {name === undefined ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="mt-1 h-auto w-full justify-start py-2 text-left whitespace-normal break-keep"
          disabled={folders.busy || !assistant}
          onClick={() => {
            setNotice('')
            setName('')
          }}
        >
          <FolderPlus className="size-4" />
          <span>
            할일 추가하기
            <wbr />
            (프로젝트 만들기)
          </span>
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
            aria-label="무슨 일인가요?"
            placeholder="무슨 일인가요?"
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
          <p className="text-xs break-keep text-muted-foreground">
            만능봇에게 말해도 알아서 만들어요
          </p>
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
              할일 추가하기
            </Button>
          </div>
        </form>
      )}
      {(folders.warning || notice) && (
        <p role="status" className="mt-2 px-2 text-xs text-muted-foreground">
          {folders.warning || notice}
        </p>
      )}
      <FolderBotGroup
        entries={folderRows.map(({ home, bot }, i) => ({
          unread: home.isUnread,
          paused: bot.paused,
          activity: workers[i]!
        }))}
      >
        {folderRows.map(room)}
      </FolderBotGroup>
    </div>
  )
}
