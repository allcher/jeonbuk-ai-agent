import { dirname, join } from 'node:path'
import { app, dialog, ipcMain, type WebContents } from 'electron'
import { isFullTrustUIRenderer, isFullTrustUIRendererMainFrame } from '../../ipc/ui'
import { forwardTool, requireJeonbukKey } from '../../jeonbuk'
import type { ToolNotice, ToolRequest } from '#shared/jeonbuk-tools'
import { ToolHub } from './hub'
import { SchoolProgram } from './school-program'
import { explainTool, ToolProblem, unavailable } from './protocol'

type Catalogue = { byBot(id: string): { id: string } | undefined }

export function registerTeacherTools(profile: string, catalogue: () => Promise<Catalogue>) {
  let owner: WebContents | undefined
  let pending: { id: string; sender: WebContents; answer: (ok: boolean) => void } | undefined
  function notify(notice: ToolNotice) {
    if (owner && isFullTrustUIRenderer(owner)) {
      owner.send('app:teacher-tool-notice', notice)
    }
  }
  // The installed launcher places the profile under LocalAppData/JeonbukClassroom02.
  const local = app.isPackaged ? dirname(dirname(profile)) : process.env.LOCALAPPDATA
  const hub = new ToolHub(profile, {
    school:
      process.platform === 'win32' && local
        ? new SchoolProgram({
            node: app.isPackaged
              ? join(process.resourcesPath, 'school-bin', 'node.exe')
              : process.env.JBAI_NODE,
            home: join(local, 'SchoolPractice2'),
            temp: app.getPath('temp'),
            pick: async () => {
              const result = await dialog.showOpenDialog({
                title: '학교 도구가 든 폴더 고르기',
                properties: ['openDirectory']
              })
              return result.canceled ? undefined : result.filePaths[0]
            }
          })
        : undefined,
    requireKey: requireJeonbukKey,
    gateway: forwardTool,
    notify,
    // Replace this step with the privacy relay when it is available.
    protect: async (material) => material,
    approve: (prompt, signal) =>
      new Promise((resolve) => {
        const sender = owner
        if (!sender || !isFullTrustUIRenderer(sender) || pending || signal.aborted) {
          resolve(false)
          return
        }
        const cancel = () => answer(false)
        const timer = setTimeout(cancel, 45000)
        function answer(ok: boolean) {
          if (pending?.id !== prompt.id) {
            return
          }
          pending = undefined
          clearTimeout(timer)
          signal.removeEventListener('abort', cancel)
          sender?.removeListener('destroyed', cancel)
          sender?.removeListener('did-start-loading', cancel)
          resolve(
            ok && !signal.aborted && sender === owner && !!sender && isFullTrustUIRenderer(sender)
          )
          if (sender && isFullTrustUIRenderer(sender)) {
            sender.send('app:teacher-tool-notice', { type: 'prompt', prompt: null })
          }
        }
        pending = { id: prompt.id, sender, answer }
        signal.addEventListener('abort', cancel, { once: true })
        sender.once('destroyed', cancel)
        sender.once('did-start-loading', cancel)
        notify({ type: 'prompt', prompt })
      })
  })
  ipcMain.handle('app:teacher-tools', async (event, input: ToolRequest) => {
    if (!isFullTrustUIRendererMainFrame(event)) {
      throw new Error(unavailable)
    }
    owner = event.sender
    try {
      const botId = 'botId' in input ? input.botId : undefined
      const row = botId ? (await catalogue()).byBot(botId) : undefined
      if (botId && !row) {
        throw new ToolProblem(unavailable)
      }
      if (input.action === 'discover' || input.action === 'list') {
        requireJeonbukKey()
      }
      return await hub.choices.handle(input, row?.id)
    } catch (error) {
      throw new Error(explainTool(error))
    }
  })
  ipcMain.handle('app:teacher-tool-answer', (event, id: unknown, answer: unknown) => {
    if (
      !isFullTrustUIRendererMainFrame(event) ||
      !pending ||
      event.sender !== pending.sender ||
      pending.id !== id
    ) {
      throw new Error('확인이 끝났습니다. 필요한 경우 다시 요청해 주세요.')
    }
    pending.answer(answer === true)
  })
  return hub
}
