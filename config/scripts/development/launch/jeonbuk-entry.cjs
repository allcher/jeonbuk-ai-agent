const { app } = require('electron')
const { homedir } = require('node:os')
const { join, resolve } = require('node:path')
const repo = resolve(__dirname, '../../../..')
const profile = process.env.ORCA_DEV_USER_DATA_PATH
if (
  app.isPackaged ||
  !profile ||
  process.env.JEONBUK_DESKTOP !== '1' ||
  homedir() !== join(profile, '..', 'home') ||
  !profile.endsWith('orca-dev-jeonbuk')
) {
  throw new Error('전용 개발 프로필을 확인하세요.')
}
app.setAppPath(repo)
app.setVersion(require(join(repo, 'package.json')).version)
app.setName(process.env.ORCA_DEV_DOCK_TITLE)
app.setPath('home', homedir())
app.setPath('appData', process.env.APPDATA)
app.setPath('userData', profile)
app.setPath('sessionData', profile)
const { readSchoolMode, configureSchoolNetwork } = require(
  join(repo, 'src/main/jeonbuk/desktop-mode.mjs')
)
const mode = readSchoolMode(profile)
process.env.JBAI_STARTUP_MODE = mode
configureSchoolNetwork(app, mode)
require(join(repo, 'out', 'main', 'index.js'))
