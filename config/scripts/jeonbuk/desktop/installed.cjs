const { app, dialog } = require('electron')
const { basename, dirname, isAbsolute, join, relative, resolve, sep } = require('node:path')
const { mkdirSync, realpathSync } = require('node:fs')
const resources = process.resourcesPath
const root = dirname(process.execPath)
const background = process.env.ORCA_BACKGROUND_LAUNCH === '1'
const { shortName } = require('./package.json')
if (process.platform !== 'win32' || basename(process.execPath) !== `${shortName}App.exe`) {
  throw new Error('설치한 프로그램에서 열어 주세요.')
}

function chooseRoom() {
  const profile = app.getPath('userData')
  const { workroomProfiles } = require(join(resources, 'src/main/jeonbuk/workroom-profiles.mjs'))
  const { data } = workroomProfiles(profile).current
  const last = data.workroom?.root ?? (data.intake && dirname(data.intake))
  if (last && isAbsolute(last) && basename(last) === '작업실') {
    return last
  }
  if (background) {
    return
  }
  const folders = dialog.showOpenDialogSync({
    title: '작업실을 둘 폴더를 골라 주세요',
    buttonLabel: '여기에 작업실 만들기',
    properties: ['openDirectory', 'createDirectory']
  })
  if (!folders?.length) {
    return
  }
  const parent = realpathSync.native(folders[0])
  const room = basename(parent) === '작업실' ? parent : join(parent, '작업실')
  const contains = (dir, path) => {
    const part = relative(dir, path)
    return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`))
  }
  if (
    !/^[a-z]:\\/i.test(room) ||
    [root, dirname(profile)].some((dir) => contains(dir, room) || contains(room, dir))
  ) {
    throw new Error('프로그램과 설정 폴더 밖에 작업실을 만들어 주세요.')
  }
  mkdirSync(room, { recursive: true })
  if (realpathSync.native(room) !== resolve(room)) {
    throw new Error('다른 폴더로 연결된 곳은 쓸 수 없습니다.')
  }
  return room
}

delete process.env.JBAI_WORKROOM
delete process.env.JBAI_PORTABLE
if (!background && require(join(resources, 'src/shared/jeonbuk-scenes.json')).installedUpdate) {
  const { installedUpdate } = require(join(resources, 'src/main/updater/jeonbuk/installed.cjs'))
  app.schoolUpdate = installedUpdate(root)
}
// The common entry sets the profile and acquires the same lock as the portable edition before ready.
app.once('ready', () => {
  try {
    if (mode !== 'teacher') {
      return
    }
    const room = chooseRoom()
    if (room) {
      process.env.JBAI_WORKROOM = room
      return
    }
  } catch {
    if (!background) {
      dialog.showErrorBox(
        '작업실',
        '작업실을 열 수 없습니다. 프로그램과 설정 폴더 밖에서 다시 골라 주세요.'
      )
    }
  }
  app.exit(0)
})
// Preflight consumes JBAI_STARTUP_MODE before the ready event.
const { mode } = require('./entry.cjs')
