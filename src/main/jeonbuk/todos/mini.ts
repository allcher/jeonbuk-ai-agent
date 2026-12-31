import { BrowserWindow, screen, type Rectangle, type WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'
import {
  rememberWindowBounds,
  restorableWindowBounds
} from '../../window/presentation/remembered-window-bounds'
import { showWhenAppActive } from '../../window/activation/foreground-activation-policy'
import { desktopRendererHtmlPath } from '../../window/desktop-bundle-paths'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'

const minimum = { minWidth: 320, minHeight: 280 }
function fit(bounds: Rectangle) {
  const area = screen.getDisplayMatching(bounds).workArea
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height)
  return { x, y, width, height }
}

export class TodoWindow {
  private mini?: BrowserWindow
  private readonly path: string
  constructor(profile: string) {
    this.path = join(profile, 'todo-window.json')
  }

  owns(sender: WebContents) {
    return !!this.mini && !this.mini.isDestroyed() && this.mini.webContents === sender
  }

  private bounds() {
    try {
      const raw: Rectangle = JSON.parse(readFileSync(this.path, 'utf8'))
      const saved = restorableWindowBounds(raw, minimum, '내 할 일')
      if (saved) {
        return fit(saved)
      }
    } catch {
      // The first open has no saved position.
    }
    const area = screen.getPrimaryDisplay().workArea
    return fit({ x: area.x + area.width - 416, y: area.y + 60, width: 392, height: 540 })
  }

  async open(owner: WebContents, dark: boolean) {
    if (this.mini && !this.mini.isDestroyed()) {
      showWhenAppActive(this.mini)
      return
    }
    const win = new BrowserWindow({
      title: '내 할 일',
      show: false,
      alwaysOnTop: false,
      ...minimum,
      ...this.bounds(),
      webPreferences: {
        preload: join(resolveMainBundleDir(__dirname), 'todo-window-preload.js'),
        partition: 'school-todo-window',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        navigateOnDragDrop: false,
        disableDialogs: true
      }
    })
    this.mini = win
    win.removeMenu()
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('will-attach-webview', (event) => event.preventDefault())
    win.webContents.session.setPermissionRequestHandler((_view, _permission, respond) =>
      respond(false)
    )
    const moveInside = () => {
      if (!win.isDestroyed() && !win.isMinimized()) {
        win.setBounds(fit(win.getBounds()))
      }
    }
    const save = (rect: Rectangle) => {
      try {
        writeFileAtomically(this.path, JSON.stringify(rect), { mode: 0o600 })
      } catch {
        console.warn('내 할 일 작은 창 위치를 저장하지 못했습니다.')
      }
    }
    const close = () => {
      if (!win.isDestroyed()) {
        win.close()
      }
    }
    owner.once('destroyed', close)
    screen.on('display-removed', moveInside)
    screen.on('display-metrics-changed', moveInside)
    rememberWindowBounds(win, minimum, save)
    win.on('close', () => save(win.getNormalBounds()))
    win.once('closed', () => {
      this.mini = undefined
      owner.removeListener('destroyed', close)
      screen.off('display-removed', moveInside)
      screen.off('display-metrics-changed', moveInside)
    })
    const hash = dark ? 'dark' : 'light'
    try {
      await (process.env.ELECTRON_RENDERER_URL
        ? win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/todo-window.html#${hash}`)
        : win.loadFile(desktopRendererHtmlPath('todo-window.html'), { hash }))
      showWhenAppActive(win)
    } catch {
      if (!win.isDestroyed()) {
        win.destroy()
      }
      throw new Error('작은 창을 열지 못했습니다. 큰 창에서 목록을 볼 수 있습니다.')
    }
  }
}
