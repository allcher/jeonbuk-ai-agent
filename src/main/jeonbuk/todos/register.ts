import { app, ipcMain, type WebContents } from 'electron'
import type { TodoRef, TodoRequest, TodoSnapshot } from '#shared/jeonbuk-todos'
import { guardedSafeStorage } from '../../host/safe-storage-availability'
import { isFullTrustUIRenderer, isFullTrustUIRendererMainFrame } from '../../ipc/ui'
import { forwardMessage, requireJeonbukKey } from '../../jeonbuk'
import type { startBridge } from '../bridge.mjs'
import { TodoWindow } from './mini'
import { TodoStore } from './store'
import { previewTodos } from './preview'
import { askTodos } from './conversation'

export function registerTodos(profile: string, ready: ReturnType<typeof startBridge>) {
  const windows = new Set<WebContents>()
  const mini = new TodoWindow(profile)
  function publish(snapshot: TodoSnapshot) {
    for (const view of windows) {
      if (!view.isDestroyed() && (mini.owns(view) || isFullTrustUIRenderer(view))) {
        view.send('app:todos-changed', snapshot)
      }
    }
  }
  const store = new TodoStore(profile, guardedSafeStorage, publish)
  const sweep = setInterval(() => {
    void store.run().catch(() => console.warn('지운 일의 보관 기간을 확인하지 못했습니다.'))
  }, 3600000)
  sweep.unref()
  app.once('will-quit', () => clearInterval(sweep))
  ipcMain.handle('app:todos', async (event, request: TodoRequest) => {
    const sender = event.sender
    const small = mini.owns(sender) && event.senderFrame === sender.mainFrame
    if (!isFullTrustUIRendererMainFrame(event) && !small) {
      throw new Error('허용된 창에서 열어 주세요.')
    }
    if (process.platform !== 'win32') {
      throw new Error('내 할 일은 Windows에서만 저장할 수 있습니다.')
    }
    if (!windows.has(sender)) {
      windows.add(sender)
      sender.once('destroyed', () => windows.delete(sender))
    }
    if (request.action === 'mini') {
      if (small) {
        throw new Error('큰 창에서 열어 주세요.')
      }
      await mini.open(sender, request.dark)
      return store.run()
    }
    if (small && request.action === 'save') {
      throw new Error('큰 창에서 고쳐 주세요.')
    }
    return store.run(request.action === 'read' ? undefined : request)
  })
  ipcMain.handle('app:todos-preview', async (event, text: string, role: string) => {
    if (!isFullTrustUIRendererMainFrame(event) || process.platform !== 'win32') {
      throw new Error('내 할 일 화면에서 다시 열어 주세요.')
    }
    const { items } = await store.run()
    return previewTodos(text, role, items, (bytes, signal) => {
      requireJeonbukKey()
      return forwardMessage(bytes, signal)
    })
  })
  ipcMain.handle(
    'app:todos-ask',
    async (event, session: string, text: string, choice?: TodoRef) => {
      if (!isFullTrustUIRendererMainFrame(event) || process.platform !== 'win32') {
        throw new Error('만능봇과 대화할 때만 쓸 수 있습니다.')
      }
      const { tickets } = await ready
      const botId = tickets.sessionBot(session)
      if (!botId || tickets.catalog.byBot(botId)?.role !== 'assistant') {
        throw new Error('내 할 일은 만능봇에게만 부탁할 수 있습니다.')
      }
      return askTodos(store, text, choice)
    }
  )
}
