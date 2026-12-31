import './looks.css'
import { SchoolModeSetting } from './SchoolModeSetting'
import { Delegations } from './Delegations'
import TodoPage, { TodoLink } from './todos/TodoPage'
import { TodoAnswerBar } from './todos/TodoAnswerBar'
import { ToolSettings, ToolFeedback } from './teacher-tools'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { MessagesSquare, PanelLeft, Plug, Settings } from 'lucide-react'
import { jeonbuk } from '#shared/jeonbuk'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { useWorkspaceAgent } from '@/lib/bots/workspaces/bot-workspace'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useSchoolFolders } from './use-school-folders'
import type { Bot } from '#shared/bot-types'
import { AssistantName } from './AssistantName'
import { SchoolFiles } from './SchoolFiles'
import { CartPanel } from './CartPanel'
import { PicturePanel } from './PicturePanel'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { withTerminalWebglPrime } from '@/lib/pane-manager/terminal-rendering/terminal-webgl-chunk-prime'
import { TerminalWorkbenchContainer } from '@/components/terminal/workbench/TerminalWorkbenchContainer'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { JeonbukAccount, schoolWarning } from '@/components/status-bar/JeonbukAccount'
import { BotList, selectBot } from './BotList'
import { ChatTools } from './WorkspaceActions'
import { Brightness } from './Brightness'
import './workspace.css'

const Terminal = lazy(
  withTerminalWebglPrime(() => import('@/components/terminal/workbench/Terminal'))
)
const Tools = lazy(() => import('./Tools'))
const ToolCatalog = lazy(() => import('./ToolCatalog'))
const pages = [
  ['chat', '대화', MessagesSquare],
  ['tools', '도구 연결', Plug],
  ['settings', '설정', Settings]
] as const

type Page = (typeof pages)[number][0] | 'todos'

function Preferences({
  folders,
  bot
}: {
  folders: ReturnType<typeof useSchoolFolders>
  bot?: Bot
}) {
  return (
    <section className="jb-content">
      <h1>설정</h1>
      <SchoolModeSetting />
      <div className="my-5 grid gap-3 rounded-md border bg-card p-4">
        <h2 className="font-semibold">전북AI 키</h2>
        <p>이 컴퓨터에서 키를 지워도 대화와 폴더는 남습니다.</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => window.dispatchEvent(new Event('school-key-edit'))}
          >
            키 바꾸기
          </Button>
          <Button
            variant="outline"
            onClick={() => window.dispatchEvent(new Event('school-key-forget'))}
          >
            이 컴퓨터에서 키 지우기
          </Button>
        </div>
      </div>
      <div className="my-5 flex items-center justify-between gap-4 rounded-md border bg-card p-4">
        <div>
          <label className="font-semibold" htmlFor="ask-changes">
            하나씩 묻기
          </label>
          <p>
            파일을 고치거나 지우거나 옮기기 전에 확인합니다. 여러 파일을 정리할 때는 한 번에
            묻습니다.
          </p>
          <p>
            원본은 이 컴퓨터에 30일 동안 최대 2GB까지 보관합니다. 보관할 수 없으면 파일을 그대로
            둡니다.
          </p>
          {folders.warning && (
            <p role="alert" className="jb-warning">
              {folders.warning}
            </p>
          )}
        </div>
        <Switch
          id="ask-changes"
          disabled={folders.busy}
          checked={!!folders.desk.askChanges}
          onCheckedChange={(value) => void folders.askChanges(value)}
        />
      </div>
      {bot && (
        <div className="my-5 rounded-md border bg-card p-4">
          <AssistantName key={bot.name} folders={folders} bot={bot} />
        </div>
      )}
      <div className="my-5 flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-4">
        <div>
          <h2 className="font-semibold">화면 밝기</h2>
          <p>다음에 열 때도 선택한 밝기로 시작합니다.</p>
        </div>
        <Brightness settingsRow />
      </div>
      <ToolSettings />
      <h2 className="font-semibold">프로그램 정보</h2>
      <p>
        {jeonbuk.name} {jeonbuk.version}
      </p>
      <p>Orca를 바탕으로 만든 프로그램입니다. 원본은 MIT 라이선스를 따릅니다.</p>
    </section>
  )
}

export default function TeacherWorkspace() {
  const [page, setPage] = useState<Page>('chat')
  const [collapsed, setCollapsed] = useState(false)
  const [toolId, setToolId] = useState<string>()
  const activeId = useAppStoreKey('activeWorktreeId')
  const ready = useAppStoreKey('persistedUIReady')
  const activeBot = useWorkspaceAgent(activeId)?.agent
  const catalog = useBots(ready)
  const folders = useSchoolFolders()
  const bots = useMemo(
    () =>
      folders.desk.rows.flatMap((row) =>
        catalog.filter((bot) => bot.id === row.botId && bot.agent === 'opencode')
      ),
    [catalog, folders.desk.rows]
  )
  const current = bots.find((bot) => activeBot && botRefKey(bot) === botRefKey(activeBot))
  const tools = page === 'tools'
  const selected = tools
    ? (bots.find((bot) => botRefKey(bot) === toolId) ?? current ?? bots[0])
    : current
  const showChat = Boolean(activeId && current)
  const chat = page === 'chat'
  useEffect(() => {
    document.title = jeonbuk.name
    function navigate(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[role=dialog]')) {
        return
      }
      if (event.key === 'Escape') {
        setPage('chat')
      }
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        setPage('settings')
      }
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [])
  return (
    <>
      <div className="jb-shell" data-collapsed={collapsed || undefined}>
        <header className="jb-header">
          <Button
            variant="ghost"
            size="sm"
            aria-label={collapsed ? '목록 열기' : '목록 접기'}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft />
          </Button>
          {!collapsed && jeonbuk.name}
        </header>
        <nav className="jb-nav" aria-label="화면">
          {pages.map(([id, label, Icon]) => (
            <Button
              key={id}
              size="icon"
              variant="ghost"
              aria-label={label}
              title={label}
              data-current={id === page}
              onClick={() => {
                setPage(id)
                if (id !== 'settings') {
                  setCollapsed(false)
                }
              }}
            >
              <Icon />
            </Button>
          ))}
        </nav>
        {!collapsed &&
          (page === 'settings' ? (
            <aside className="jb-list jb-panel">
              <div className="m-2 rounded-md bg-accent px-3 py-2 font-medium text-accent-foreground">
                일반
              </div>
            </aside>
          ) : (
            <BotList
              folders={folders}
              bots={bots}
              tools={tools}
              selected={chat || tools ? selected : undefined}
              todo={<TodoLink active={page === 'todos'} open={() => setPage('todos')} />}
              onPick={(bot, tab) => {
                if (tools) {
                  setToolId(botRefKey(bot))
                } else {
                  setPage('chat')
                  void selectBot(bot, tab)
                }
              }}
            />
          ))}
        <main
          className="jb-main jb-panel"
          onContextMenuCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest('[data-tab-group-strip-id]')
            ) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
        >
          <Suspense fallback={null}>
            {showChat && (
              <TerminalWorkbenchContainer isVisible={chat}>
                <Terminal />
              </TerminalWorkbenchContainer>
            )}
            {(!chat || !showChat) && (
              <div className="jb-page">
                <div className="jb-page-title">
                  {page === 'todos' ? '내 할 일' : pages.find(([id]) => id === page)?.[1]}
                </div>
                {page === 'todos' ? (
                  <TodoPage />
                ) : page === 'settings' ? (
                  <Preferences
                    folders={folders}
                    bot={bots.find(
                      (b) => b.id === folders.desk.rows.find((r) => r.role === 'assistant')?.botId
                    )}
                  />
                ) : tools && selected ? (
                  <Tools
                    key={botRefKey(selected)}
                    bot={selected}
                    settings={() => setPage('settings')}
                  />
                ) : (
                  <section className="jb-content">
                    <h1>
                      {bots.length ? '대화할 봇을 선택하세요' : '전북AI 키를 넣으면 시작합니다.'}
                    </h1>
                    <p>
                      {bots.length
                        ? '왼쪽 목록에서 봇을 선택하면 이전 대화를 이어갈 수 있습니다.'
                        : '키를 확인한 뒤 비서 이름과 작업 폴더를 정할 수 있습니다.'}
                    </p>
                  </section>
                )}
              </div>
            )}
          </Suspense>
          {chat &&
            current &&
            folders.desk.rows.some(
              (row) => row.role === 'assistant' && row.botId === current.id
            ) && (
              <>
                <Delegations />
                <TodoAnswerBar open={() => setPage('todos')} />
              </>
            )}
          <ToolFeedback activeId={chat ? current?.id : undefined} />
          <p className="jb-classroom-warning shrink-0 border-t bg-muted px-3 py-1 text-center text-sm font-semibold text-foreground">
            {schoolWarning}
          </p>
        </main>
        <div className="jb-top" data-window-controls-inset="">
          {chat && current && activeId && <ChatTools bot={current} workspaceId={activeId} />}
          <Brightness />
        </div>
        <aside className="jb-files jb-panel" aria-label={tools ? '도구 더하기' : '파일'}>
          {chat ? (
            <SchoolFiles
              row={
                folders.desk.rows.find((row) => row.botId === current?.id) ?? folders.desk.rows[0]
              }
            />
          ) : tools && selected ? (
            <Suspense fallback={null}>
              <ToolCatalog key={botRefKey(selected)} bot={selected} />
            </Suspense>
          ) : null}
        </aside>
      </div>
      {folders.desk.shopping && (
        <CartPanel row={folders.desk.rows.find((item) => item.botId === current?.id)} />
      )}
      <footer className="jb-bar">
        <JeonbukAccount />
        <PicturePanel />
      </footer>
    </>
  )
}
