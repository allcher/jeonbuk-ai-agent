import { BrowserWindow, dialog, ipcMain } from 'electron'
import { isFullTrustUIRendererMainFrame } from '../ipc/ui'
import { saveNextSchoolMode, schoolMode } from './mode'

export function registerSchoolMode(): void {
  let choosing = false
  ipcMain.on('app:school-mode', (event) => {
    event.returnValue = schoolMode()
  })
  ipcMain.handle('app:school-mode-change', async (event, value: unknown) => {
    if (
      choosing ||
      !isFullTrustUIRendererMainFrame(event) ||
      (value !== 'teacher' && value !== 'orca')
    ) {
      return false
    }
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || !owner.isVisible() || !owner.isFocused()) {
      return false
    }
    choosing = true
    try {
      if (value === 'orca') {
        const confirmation = await dialog.showMessageBox(owner, {
          type: 'warning',
          title: '사용 방식 바꾸기',
          message:
            '봇이 이 컴퓨터에서 명령을 실행하고 폴더 밖 파일도 다룰 수 있습니다. 원본 오르카와 같습니다.',
          detail: '앱을 다시 열면 바뀐 방식으로 시작합니다.',
          buttons: ['취소', '오르카 그대로 사용'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (
          confirmation.response !== 1 ||
          owner.isDestroyed() ||
          !isFullTrustUIRendererMainFrame(event)
        ) {
          return false
        }
      }
      saveNextSchoolMode(value)
      return true
    } finally {
      choosing = false
    }
  })
}
