import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { registerRoomFiles, restoreRoomBotHome } from './workroom-workspaces'
import { bindRoomSession } from './workroom-session'
import { migrateSchoolPermissions } from './school-permissions'
import { inspectLesson, openInBrowser, previewLesson } from './lesson'
import { setService } from './runtime'
import { isTeacherMode } from './mode'
import { clearSavedCopy, keyConnection } from './key-connection'
import { publishClipboardText } from '../window/clipboard/clipboard-text-publisher'
import { scenes } from './scenes.mjs'
import { schoolWorkspaceRoot } from './native-workspace'
import { registerSchoolMode } from './mode-ipc'
import { normalizePicture } from './picture-codec'
import { registerTodos } from './todos/register'
import { registerTeacherTools } from './tools/register'
import { publishDesktopOwner } from './desktop-owner'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  session,
  WebContentsView,
  type WebContents
} from 'electron'
import { mockShopping } from './cart-session.mjs'
import { dirname, join } from 'node:path'
import { userInfo } from 'node:os'
import { loadWindowsNativeRegistry } from '../windows/windows-native-registry'
import { jeonbuk, schoolAssistant, type SchoolChange } from '#shared/jeonbuk'
import type { Bot } from '#shared/bot-types'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { TUI_AGENT_CONFIG } from '#shared/agent-launch/catalog/tui-agent-config'
import { listedAgentIds } from '#shared/agent-launch/picker/agent-launch-picker-listing'
import { guardedSafeStorage } from '../host/safe-storage-availability'
import { isFullTrustUIRendererMainFrame } from '../ipc/ui'
import { agentModelCatalogStore } from '../native-chat/agent-model-catalog/agent-model-catalog-store'
import type { Store } from '../persistence/loading-store/store'
import {
  bindJeonbukStorage,
  jeonbukCredits,
  requireJeonbukKey,
  forwardMessage,
  schoolMeter,
  schoolModels,
  schoolSession,
  schoolGateway,
  forgetSchoolKey
} from '../jeonbuk'
import { locations } from './locations.mjs'
import { startBridge } from './bridge.mjs'
import { botOfSession } from '../bots/chats/bot-session-tabs'
import type { BotController } from '../bots/core/bot-controller'
import { mascotAvatar, PICKABLE_BOT_MASCOT_IDS } from '#shared/bot-avatar'

let roomBots: Pick<BotController, 'create' | 'delete'> | undefined
export function bindRoomBots(records: NonNullable<typeof roomBots>): void {
  if (isTeacherMode()) {
    roomBots = records
  }
}

type Bridge = Awaited<ReturnType<typeof startBridge>>
let ready: Promise<Bridge>
function schoolLocations(): string[] {
  const known = {
    desktop: 'Desktop',
    documents: 'Personal',
    downloads: '{374DE290-123F-4565-9164-39C4925E467B}'
  } as const
  return (Object.keys(known) as (keyof typeof known)[]).map((key) => {
    try {
      return app.getPath(key)
    } catch {
      try {
        const registry = loadWindowsNativeRegistry()
        const folders = registry.getRegistryKey(
          registry.HK.CU,
          'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders'
        )
        const value = folders?.[known[key]]?.value
        if (typeof value === 'string' && value) {
          return value
        }
      } catch {
        console.warn('Windows 사용자 폴더 위치를 확인할 수 없어 기본 위치를 사용합니다.', key)
      }
      return join(userInfo().homedir, key)
    }
  })
}
export function registerSchool(
  store: Store,
  renameRoomBot?: (id: string, name: string) => Promise<unknown>
): void {
  registerSchoolMode()
  const teacher = isTeacherMode()
  publishDesktopOwner()
  const profile = app.getPath('userData')
  if (teacher) {
    void migrateSchoolPermissions(profile, store).catch(() =>
      console.warn('이전 대화의 허락을 모두 바꾸지 못해 다음에 다시 확인합니다.')
    )
  }
  let screen: WebContents | undefined
  let pending: { id: string; owner: WebContents; answer: (yes: boolean) => void } | undefined
  function approve(change: SchoolChange, signal: AbortSignal): Promise<boolean> {
    const owner = screen
    if (!owner || owner.isDestroyed() || pending || signal.aborted) {
      return Promise.resolve(false)
    }
    return new Promise((resolve) => {
      const cancel = () => answer(false)
      signal.addEventListener('abort', cancel, { once: true })
      owner.once('destroyed', cancel)
      function answer(yes: boolean) {
        if (pending?.id !== change.id) {
          return
        }
        owner?.removeListener('destroyed', cancel)
        signal.removeEventListener('abort', cancel)
        pending = undefined
        resolve(yes && !signal.aborted && !!owner && !owner.isDestroyed())
        if (!owner?.isDestroyed()) {
          owner?.send('app:school-change', null)
        }
      }
      pending = { id: change.id, owner, answer }
      const { id, name, category, action, before, after, hwpxScope } = change
      owner.send('app:school-change', { id, name, category, action, before, after, hwpxScope })
    })
  }
  bindJeonbukStorage(profile, guardedSafeStorage, {
    meter(reading) {
      if (screen && !screen.isDestroyed()) {
        screen.send('app:school-meter', reading)
      }
    },
    notify(state) {
      if (screen && !screen.isDestroyed()) {
        screen.send('app:school-account', state)
      }
    },
    async stop() {
      pending?.answer(false)
      const bridge = await ready
      await bridge.tickets.stopEngines()
    }
  })
  const known = schoolLocations()
  const background = process.env.ORCA_BACKGROUND_LAUNCH === '1'
  const isolated =
    known[0] === join(dirname(profile), 'home', 'Desktop') &&
    dirname(known[0]).toLowerCase() !== userInfo().homedir.toLowerCase()
  const places = locations(known, [
    app.getAppPath(),
    dirname(app.getPath('exe')),
    app.getPath('sessionData'),
    join(app.getPath('home'), 'school')
  ])
  const records = roomBots
  ready = startBridge({
    teacher,
    botService:
      teacher && records
        ? {
            list: () => store.getBotsIncludingPending(),
            ensureHome: (bot: Bot) => restoreRoomBotHome(store, profile, bot),
            create(name: string, assistant = false) {
              const used = new Set(store.getBots().map((bot) => bot.avatar))
              const available = PICKABLE_BOT_MASCOT_IDS.filter((id) => !used.has(mascotAvatar(id)))
              const pool = available.length ? available : PICKABLE_BOT_MASCOT_IDS
              return records.create({
                name,
                agent: 'opencode',
                takingOver: true,
                launch: {
                  model: `jbai/${assistant ? schoolAssistant.model : jeonbuk.models[0].id}`
                },
                avatar: mascotAvatar(pool[Math.floor(Math.random() * pool.length)] ?? 'A1')
              })
            },
            hasChat(id: string, rowId: string, mailOnly = false) {
              const host = getStructuredAgentSessionHost()
              const bot = store.getBots().find((bot) => bot.id === id)
              if (!bot || !host) {
                return true
              }
              const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
              const roomId = folderWorkspaceKey(`school-room-${rowId}`)
              return host.deps.store
                .listConversations()
                .some(
                  ({ location }) =>
                    (!mailOnly && location.workspaceId === workspaceId) ||
                    location.workspaceId === roomId
                )
            },
            forget(id: string) {
              store.removeFolderWorkspace(`school-room-${id}`)
            },
            remove(botId: string) {
              return records.delete({ botId })
            },
            changed(desk: Pick<SchoolDesk, 'rows' | 'intake'>) {
              registerRoomFiles(store, profile, places, desk)
            }
          }
        : undefined,
    renameRoomBot,
    roomFolders: teacher
      ? store
          .getFolderWorkspaces()
          .filter((row) => row.id.startsWith('school-room-'))
          .map(({ id, folderPath }) => ({ id, folderPath }))
      : [],
    async chooseRoom({ from, blocked, issue }) {
      if (background) {
        return { action: 'close' }
      }
      const buttons = blocked
        ? ['새로 시작하기', '닫기']
        : ['앞 작업실 폴더 고르기', '새로 시작하기', '닫기']
      const answer = await dialog.showMessageBox({
        type: 'question',
        message: '앞에서 쓰던 작업실을 찾지 못했습니다.',
        detail: `앞 자리 · ${from}\n${issue}\n\n새로 시작해도 키와 설정, 만능봇과 나눈 대화는 그대로입니다. 앞 폴더봇과 그 대화는 따로 보관합니다. 앞 작업실로 돌아가려면 그 폴더 옆에서 프로그램을 켜세요.`,
        buttons,
        defaultId: buttons.length - 1,
        cancelId: buttons.length - 1
      })
      if (buttons[answer.response] === '새로 시작하기') {
        return { action: 'new' }
      }
      if (!blocked && answer.response === 0) {
        const { filePaths } = await dialog.showOpenDialog({
          title: '앞에서 쓰던 작업실 폴더 고르기',
          properties: ['openDirectory']
        })
        if (filePaths[0]) {
          return { action: 'pick', path: filePaths[0] }
        }
      }
      app.quit()
      return { action: 'close' }
    },
    nativeWorkspace: teacher
      ? undefined
      : (root: string) => schoolWorkspaceRoot(store, profile, root),
    connections: teacher
      ? registerTeacherTools(profile, async () => (await ready).rooms.catalog)
      : undefined,
    openShop:
      teacher && !app.isPackaged && process.env.JEONBUK_MOCK_SHOP === '1'
        ? () => mockShopping({ session, WebContentsView }, app.getAppPath(), profile)
        : undefined,
    desktop: !background || isolated ? known[0] : undefined,
    profile,
    approve,
    inspectLesson,
    lookup: (id: string) => store.getBots().find((bot) => bot.id === id),
    sessionBot: (id: string) => botOfSession({ list: () => store.getBots() }, id)?.id,
    places,
    home: join(app.getPath('home'), 'school'),
    repo: app.isPackaged ? process.resourcesPath : app.getAppPath(),
    models: jeonbuk.models,
    requireKey: requireJeonbukKey,
    meter: schoolMeter,
    filesChanged() {
      if (screen && !screen.isDestroyed()) {
        screen.send('app:school-files-changed')
      }
    },
    media: {
      session: schoolSession,
      call: schoolGateway,
      models: schoolModels,
      normalize: normalizePicture,
      balance: jeonbukCredits,
      meter: schoolMeter,
      publish: (state: unknown) => {
        if (screen && !screen.isDestroyed()) {
          screen.send('app:school-picture-state', state)
        }
      }
    },
    forward: forwardMessage
  })
  if (teacher) {
    bindRoomSession({
      bots: () => store.getBots(),
      rows: async () => (await ready).desk.snapshot().rows
    })
    registerTodos(profile, ready)
  }
  setService(ready)

  const firstSidebar = store.getSettings().showThreadsSection === undefined
  store.updateSettings({
    ...(firstSidebar
      ? {
          experimentalUnifiedSidebar: false,
          showThreadsSection: false,
          sidebarSectionsIntro: 'dismissed' as const
        }
      : {}),
    defaultTuiAgent: 'opencode',
    agentDefaultSurface: 'chat',
    disabledTuiAgents: listedAgentIds({
      detected: Object.keys(TUI_AGENT_CONFIG),
      disabled: ['opencode']
    }),
    checkAgentCliUpdates: false,
    agentCliUpdateMode: 'off'
  })
  const copies = new WeakMap<WebContents, ReturnType<typeof keyConnection>>()
  const readCopy = () => clipboard.readText()
  const clearCopy = (unchanged: () => Promise<boolean>) =>
    publishClipboardText('', 'ordinary', unchanged)
  if (teacher && scenes.connect) {
    ipcMain.handle('app:school-key-copy', (event, action: unknown) => {
      if (!isFullTrustUIRendererMainFrame(event)) {
        throw new Error('Untrusted window')
      }
      const owner = event.sender
      const current = copies.get(owner)
      if (action === 'preview') {
        return current?.preview()
      }
      current?.close()
      if (action === 'start') {
        const connection = keyConnection(readCopy, jeonbukCredits, clearCopy)
        const close = () => {
          connection.close()
          copies.delete(owner)
          owner.removeListener('did-navigate', close)
          owner.removeListener('render-process-gone', close)
          owner.removeListener('destroyed', close)
        }
        owner.once('did-navigate', close)
        owner.once('render-process-gone', close)
        owner.once('destroyed', close)
        copies.set(owner, { ...connection, close })
      }
      return undefined
    })
  }
  ipcMain.handle('app:jeonbuk-credits', async (event, key: unknown, copyId?: string) => {
    if (!isFullTrustUIRendererMainFrame(event)) {
      throw new Error('Untrusted window')
    }
    screen = event.sender
    const state =
      copyId === undefined
        ? await jeonbukCredits(key)
        : await copies.get(event.sender)?.confirm(copyId)
    if (!state) {
      return { status: 'invalid' }
    }
    if (state.status === 'ready') {
      if (teacher && copyId === undefined && typeof key === 'string') {
        await clearSavedCopy(state, key, readCopy, clearCopy)
      }
      await schoolModels.models().catch(() => undefined)
      if (typeof key === 'string' || copyId !== undefined) {
        agentModelCatalogStore.expireAgent('opencode')
      }
    }
    return state
  })
  ipcMain.handle('app:school-forget-key', async (event) => {
    if (!isFullTrustUIRendererMainFrame(event)) {
      throw new Error('Untrusted window')
    }
    copies.get(event.sender)?.close()
    return forgetSchoolKey()
  })
  ipcMain.handle('app:school-models', (event, request) => {
    if (!isFullTrustUIRendererMainFrame(event)) {
      throw new Error('Untrusted window')
    }
    return schoolModels.menu(request)
  })
  ipcMain.handle('app:school-picture', async (event, request) => {
    if (!isFullTrustUIRendererMainFrame(event) || event.sender !== screen) {
      throw new Error('Untrusted window')
    }
    requireJeonbukKey()
    return (await ready).rooms.pictures?.control(request)
  })
  ipcMain.handle('app:school-folder', async (event, mode: unknown, input: unknown) => {
    if (!isFullTrustUIRendererMainFrame(event)) {
      throw new Error('Untrusted window')
    }
    requireJeonbukKey()
    const { desk: folder } = await ready
    if (mode === 'desk' && input && typeof input === 'object' && 'action' in input) {
      screen = event.sender
      if (input.action === 'openResult' && 'id' in input && typeof input.id === 'string') {
        const { html, name } = await folder.result(input.id)
        await previewLesson(event.sender, name, html)
        return folder.snapshot()
      }
      if (teacher && input.action === 'pick') {
        throw new Error('왼쪽의 폴더 만들기를 이용해 주세요.')
      }
      if (input.action === 'pick' && !('root' in input)) {
        const root = (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0]
        return root ? folder.handle({ action: 'pick', root }) : folder.snapshot()
      }
      const result = await folder.handle(input, BrowserWindow.fromWebContents(event.sender))
      if (
        teacher &&
        (input.action === 'workroom' ||
          input.action === 'attach' ||
          input.action === 'renameFolder')
      ) {
        registerRoomFiles(store, profile, places, result)
      }
      return result
    }
    if (mode === 'status') {
      screen = event.sender
    }
    if (mode === 'allow' || mode === 'deny') {
      if (!pending || pending.id !== input || pending.owner !== event.sender) {
        throw new Error('확인 시간이 끝났습니다. 변경을 다시 요청해 주세요.')
      }
      pending.answer(mode === 'allow')
    }
    if (mode === 'restore' && typeof input === 'string') {
      return folder.restore(input)
    }
    if ((mode === 'lesson' || mode === 'browser') && Array.isArray(input) && input.length === 2) {
      const [category, name] = input
      if (mode === 'browser') {
        return openInBrowser(await folder.preview(category, name, true))
      }
      return previewLesson(event.sender, name, await folder.preview(category, name))
    }
    if (mode === 'preview' && Array.isArray(input) && input.length === 2) {
      return folder.preview(input[0], input[1])
    }
    return folder.status()
  })
}
