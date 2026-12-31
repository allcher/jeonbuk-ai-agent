import { useState } from 'react'
import {
  Check,
  Pencil,
  CircleDashed,
  Pause,
  Plus,
  Minus,
  Search,
  TriangleAlert
} from 'lucide-react'
import { toast } from 'sonner'
import type { Bot } from '#shared/bot-types'
import type { FolderWorkspace } from '#shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { useBotRowLine } from '@/components/bots/sidebar/rows/BotRowActivityLine'
import { useTerminalTabActivity } from '@/components/tab-bar/terminal-tabs/use-terminal-tab-activity'
import { chatPaneAddressTabId } from '#shared/agent-session/view/structured-agent-session-projection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useBotHomeWorkspaces, openBotWorkspace } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { FolderIntroduction } from './FolderIntroduction'
import { AssistantName } from './AssistantName'
import { DesktopSetup } from './DesktopSetup'
import { Intake } from './Intake'
import { SharedHistory } from './SharedHistory'
import type { useSchoolFolders } from './use-school-folders'

const groups: never[] = []
const states = {
  working: [CircleDashed, '하는 중'],
  permission: [TriangleAlert, '허락 필요'],
  active: [Check, '대기 중'],
  inactive: [Pause, '일시 정지'],
  attention: [TriangleAlert, '확인 필요'],
  failed: [TriangleAlert, '실패']
} as const

export async function selectBot(bot: Bot, tabId?: string) {
  try {
    if (await openBotWorkspace(bot)) {
      if (tabId) {
        activateStructuredAgentSessionTab({
          worktreeId: folderWorkspaceKey(bot.folderWorkspaceId),
          tabId
        })
      }
    } else {
      toast.error('봇의 폴더를 열 수 없습니다.')
    }
  } catch {
    toast.error('대화를 열지 못했습니다. 연결 상태를 확인해 주세요.')
  }
}

function BotState({ bot, home }: { bot: Bot; home: FolderWorkspace }) {
  const { status, attentionCount, limit } = useBotRowLine(bot, home)
  const { activityStatus } = useTerminalTabActivity({
    id: bot.chatSessionId ? chatPaneAddressTabId(bot.chatSessionId) : folderWorkspaceKey(home.id),
    title: bot.name
  })
  const state =
    status === 'permission' || status === 'working' || status === 'inactive'
      ? status
      : activityStatus === 'failed'
        ? 'failed'
        : attentionCount || limit
          ? 'attention'
          : status
  const [Icon, label] = states[state]
  return (
    <span className="jb-state" data-warning={Icon === TriangleAlert || undefined}>
      <Icon />
      {label}
    </span>
  )
}

function BotEntry({
  bot,
  home,
  active,
  tools,
  onPick,
  query
}: {
  bot: Bot
  home?: FolderWorkspace
  active: boolean
  tools: boolean
  onPick: (tab?: string) => void
  query: string
}) {
  const id = folderWorkspaceKey(bot.folderWorkspaceId)
  const tabs = useAppStoreEntry('unifiedTabsByWorktree', id)
  const selected = useAppStoreEntry('activeGroupIdByWorktree', id)
  const current = useAppStoreEntry(
    'groupsByWorktree',
    id,
    (items) => items?.find((item) => item.id === selected)?.activeTabId
  )
  const chats =
    tabs?.filter(
      (tab) =>
        tab.contentType === 'agent-session' &&
        (!tab.executionHostId || tab.executionHostId === bot.hostId)
    ) ?? []
  const matches = bot.name.toLowerCase().includes(query)
  const rows = chats.filter(
    (tab) =>
      matches || (tab.customLabel || tab.generatedLabel || tab.label).toLowerCase().includes(query)
  )
  if (!matches && !rows.length) {
    return null
  }
  return (
    <div className="jb-bot pr-12">
      <Button
        variant="ghost-inset"
        data-current={active && (tools || !rows.length)}
        onClick={() => onPick()}
      >
        <span className="jb-initial">{Array.from(bot.name)[0]}</span>
        <span className="truncate font-semibold">{bot.name}</span>
        {!tools && home && <BotState bot={bot} home={home} />}
      </Button>
      {!tools &&
        rows.map((tab) => (
          <Button
            variant="ghost-inset"
            key={tab.id}
            data-current={active && current === tab.id}
            onClick={() => onPick(tab.id)}
          >
            <span className="truncate">
              {tab.customLabel ||
                tab.generatedLabel ||
                (bot.chatSessionId === tab.entityId ? '기본 대화' : tab.label)}
            </span>
          </Button>
        ))}
    </div>
  )
}

export function BotList({
  folders,
  bots,
  tools,
  todo,
  selected,
  onPick
}: {
  folders: ReturnType<typeof useSchoolFolders>
  bots: readonly Bot[]
  tools: boolean
  selected?: Bot
  todo: React.ReactNode
  onPick: (bot: Bot, tab?: string) => void
}) {
  const homes = useBotHomeWorkspaces(bots, groups)
  const [removing, setRemoving] = useState<string>()
  const [name, setName] = useState<string>()
  const [query, setQuery] = useState('')
  return (
    <aside className="jb-list jb-panel">
      {!tools && (
        <label className="relative mx-1 my-2 block">
          <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
          <Input
            className="h-8 pl-7"
            type="search"
            aria-label="봇과 대화 찾기"
            placeholder="봇과 대화 찾기"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {!tools && (
        <Button
          variant="outline"
          size="sm"
          disabled={folders.busy}
          onClick={async () => {
            const bot = await folders.add()
            if (bot) {
              setQuery('')
              onPick(bot)
            }
          }}
        >
          <Plus />
          작업할 폴더 추가
        </Button>
      )}
      {!tools &&
        bots[0] &&
        (folders.desk.needsName ? (
          <AssistantName folders={folders} bot={bots[0]} first />
        ) : (
          <DesktopSetup folders={folders} onPick={onPick} />
        ))}
      {!tools && bots.length > 0 && <SharedHistory />}
      {!tools &&
        bots[0] &&
        folders.desk.rows[0]?.role === 'assistant' &&
        folders.desk.rows[0].botId === bots[0].id && <Intake bot={bots[0]} folders={folders} />}
      {folders.warning && (
        <p role="status" className="jb-warning p-2 text-xs">
          {folders.warning}
        </p>
      )}
      {!tools && !bots.length && todo}
      {bots.map((bot) => (
        <div key={botRefKey(bot)} className="relative">
          <BotEntry
            bot={bot}
            tools={tools}
            active={selected === bot}
            home={homes.find(
              (home) =>
                home.id === bot.folderWorkspaceId &&
                (home.executionHostId ?? 'local') === bot.hostId
            )}
            query={tools ? '' : query.trim().toLowerCase()}
            onPick={(tab) => onPick(bot, tab)}
          />
          {!tools &&
            !query &&
            folders.desk.rows.some((r) => r.botId === bot.id && r.role === 'assistant') &&
            todo}
          {!tools &&
            !query &&
            folders.desk.rows.some((row) => row.botId === bot.id && row.role === 'assistant') &&
            (name === undefined ? (
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute right-0 top-1"
                title="비서 이름 바꾸기"
                aria-label="비서 이름 바꾸기"
                onClick={() => setName(bot.name)}
              >
                <Pencil />
              </Button>
            ) : (
              <form
                className="grid gap-2 rounded-md border p-2"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (await folders.rename(bot, name.trim())) {
                    setName(undefined)
                  }
                }}
              >
                <Input
                  aria-label="비서 이름"
                  maxLength={20}
                  onPaste={(event) => {
                    if (/[\r\n\u2028\u2029]/.test(event.clipboardData.getData('text'))) {
                      event.preventDefault()
                      toast.error('한 줄로 적어 주세요.')
                    }
                  }}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setName(undefined)}
                  >
                    취소
                  </Button>
                  <Button type="submit" size="sm" disabled={folders.busy || !name.trim()}>
                    저장
                  </Button>
                </div>
              </form>
            ))}
          {!tools && !query && removing !== bot.id && (
            <FolderIntroduction
              row={folders.desk.rows.find((row) => row.botId === bot.id && row.role === 'folder')}
            />
          )}
          {!tools &&
            !query &&
            folders.desk.rows.some((row) => row.botId === bot.id && row.role === 'folder') &&
            (removing === bot.id ? (
              <div className="grid gap-1 rounded-md border p-2 text-xs">
                <p>{bot.name} 봇을 목록에서 뺄까요? 폴더와 파일은 그대로 남습니다.</p>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setRemoving(undefined)}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    disabled={folders.busy}
                    onClick={async () => {
                      await folders.remove(bot)
                      setRemoving(undefined)
                    }}
                  >
                    목록에서 빼기
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                className="absolute right-0 top-1"
                size="icon-xs"
                variant="ghost"
                aria-label={`${bot.name} 목록에서 빼기`}
                title="목록에서 빼기"
                onClick={() => setRemoving(bot.id)}
              >
                <Minus />
              </Button>
            ))}
        </div>
      ))}
    </aside>
  )
}
