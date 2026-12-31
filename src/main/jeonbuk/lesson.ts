import { randomUUID } from 'node:crypto'
import { BrowserWindow, session, shell, type WebContents } from 'electron'
import { lessonHtml } from './lesson-html.mjs'
import { measureLessonSource } from './lesson-measure.mjs'

export async function openInBrowser(file: string) {
  if (process.env.ORCA_BACKGROUND_LAUNCH === '1') {
    return
  }
  if (await shell.openPath(file)) {
    throw new Error('기본 브라우저에서 수업 화면을 열지 못했습니다.')
  }
}

export async function previewLesson(owner: WebContents, name: string, html: string) {
  const parent = BrowserWindow.fromWebContents(owner)
  if (!parent || parent.isDestroyed()) {
    throw new Error('앱 창을 찾을 수 없습니다.')
  }
  const preview = lessonWindow(name, parent)
  try {
    await loadLesson(preview, html)
  } catch {
    if (!preview.isDestroyed()) {
      preview.destroy()
    }
    throw new Error('수업 화면을 열 수 없습니다. 파일을 확인해 주세요.')
  }
}

function lessonWindow(name: string, parent?: BrowserWindow) {
  const isolated = session.fromPartition(`lesson-${randomUUID()}`, { cache: false })
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  isolated.on('will-download', (event) => event.preventDefault())
  isolated.webRequest.onBeforeRequest(({ url }, respond) => {
    respond({ cancel: !url.startsWith('data:') && url !== 'about:srcdoc' })
  })
  isolated.enableNetworkEmulation({ offline: true })
  const preview = new BrowserWindow({
    parent,
    title: name,
    width: 1140,
    height: 760,
    show: !!parent && process.env.ORCA_BACKGROUND_LAUNCH !== '1',
    webPreferences: {
      backgroundThrottling: !!parent,
      session: isolated,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      disableDialogs: true,
      navigateOnDragDrop: false
    }
  })
  preview.removeMenu()
  const contents = preview.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-prevent-unload', (event) => event.preventDefault())
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url !== 'about:srcdoc') {
      event.preventDefault()
    }
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  return preview
}

async function loadLesson(preview: BrowserWindow, html: string, width?: number, height?: number) {
  const contents = preview.webContents
  const wrapper = `<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{display:block;border:0;width:100%;height:100vh}</style><iframe title="수업 화면" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>`
  await preview.loadURL(`data:text/html;base64,${Buffer.from(wrapper).toString('base64')}`)
  const size = width && height ? `frame.style.cssText="width:${width}px;height:${height}px"` : ''
  await contents.executeJavaScriptInIsolatedWorld(1001, [
    {
      code: `new Promise(resolve => {
       const frame=document.querySelector('iframe')
       ${size}
       frame.onload=()=>resolve(true)
       frame.srcdoc=${JSON.stringify(lessonHtml(html))}
    })`
    }
  ])
}

type PageCheck = { outside: boolean; overlap: boolean; small: boolean; button: boolean }

export async function inspectLesson(html: string, quiz = false): Promise<string> {
  const missed = quiz
    ? '수업틀 화면 검사를 마치지 못했습니다. 다시 저장해 주세요.'
    : '저장했습니다. 화면 검사를 마치지 못해 직접 확인이 필요합니다.'
  let preview: BrowserWindow | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  async function check() {
    let errors = false
    const issues: string[] = []
    const counts = new Set<number>()
    preview = lessonWindow('수업 화면 확인')
    preview.webContents.on('console-message', ({ level }) => {
      if (level === 'error') {
        errors = true
      }
    })
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080]
    ]) {
      await loadLesson(preview, html, width, height)
      const frame = preview.webContents.mainFrame.frames.find((f) => f.url === 'about:srcdoc')
      if (!frame) {
        return missed
      }
      if (quiz) {
        const issue = await frame.executeJavaScript('window.checkQuizLayout()')
        if (issue) {
          return `수업틀 ${issue}의 글이 ${width} 화면에 들어가지 않습니다. 내용을 줄여 주세요.`
        }
        continue
      }
      const result = (await frame.executeJavaScript(measureLessonSource)) as {
        pages: PageCheck[]
        width: number
        height: number
      }
      if (
        result.width !== width ||
        result.height !== height ||
        !Array.isArray(result.pages) ||
        !result.pages.length ||
        result.pages.length > 20
      ) {
        return missed
      }
      counts.add(result.pages.length)
      for (const [key, label] of [
        ['button', '단추·보기 테두리 밖 글(높이와 여백 조정)'],
        ['outside', '칸 밖 글'],
        ['overlap', '겹친 글'],
        ['small', '작은 글']
      ] as const) {
        const pages = result.pages.flatMap((page, i) => (page[key] === true ? [i + 1] : []))
        if (pages.length) {
          issues.push(`${width}에서 ${pages.join(',')}쪽 ${label}`)
        }
      }
    }
    if (quiz) {
      return errors ? missed : 'ok'
    }
    if (errors) {
      issues.push('실행 오류')
    }
    const pages = Math.max(...counts)
    const summary =
      pages > 1
        ? ` 방향키로 확인한 화면은 최대 ${pages}장입니다. 요청한 장수와 맞는지 확인하세요.`
        : ''
    return issues.length
      ? `저장했습니다. 화면 검사에서 ${issues.join(' / ')} 확인이 필요합니다.${summary}`
      : `저장했습니다. 두 화면 크기에서 검사한 항목에 문제가 발견되지 않았습니다.${summary}`
  }
  try {
    return await Promise.race([
      new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve(missed), 4800)
      }),
      check()
    ])
  } catch {
    return missed
  } finally {
    clearTimeout(timer)
    if (preview && !preview.isDestroyed()) {
      preview.destroy()
    }
  }
}
