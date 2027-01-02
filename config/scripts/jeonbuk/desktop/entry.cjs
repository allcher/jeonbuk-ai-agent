const { app } = require('electron')
const { join, isAbsolute, dirname, basename, resolve } = require('node:path')
const { mkdirSync, writeFileSync, lstatSync, realpathSync } = require('node:fs')

if (
  process.platform !== 'win32' ||
  !app.isPackaged ||
  !isAbsolute(process.env.LOCALAPPDATA || '')
) {
  throw new Error('Windows 설치판에서 실행하세요.')
}
const base = join(process.env.LOCALAPPDATA, 'JeonbukClassroom02')
const launch = app.commandLine.getSwitchValue('jbai-launch')
if (/^[a-f0-9]{32}$/.test(launch) && dirname(dirname(process.execPath)) === join(base, 'runtime')) {
  const mainPage = require('node:url').pathToFileURL(
    join(__dirname, 'out', 'renderer', 'index.html')
  ).href
  let sent = false
  app.on('browser-window-created', (_event, win) => {
    win.webContents.once('did-finish-load', () => {
      if (sent || win.webContents.getURL().split(/[?#]/, 1)[0] !== mainPage) {
        return
      }
      sent = true
      try {
        writeFileSync(join(base, 'runtime', `.started-${launch}`), String(process.pid), {
          flag: 'wx'
        })
      } catch {
        // Without a receipt the launcher keeps the older editions.
      }
    })
  })
}
const home = join(base, 'home')
const profile = join(base, 'profile')
const { readSchoolMode, desktopPath, configureSchoolNetwork } = require(
  join(process.resourcesPath, 'src/main/jeonbuk/desktop-mode.mjs')
)
const mode = readSchoolMode(profile)
module.exports = { mode }
const bin = join(process.resourcesPath, 'school-bin')
const system = process.env.SystemRoot
const env = process.env
const workroom = env.JBAI_WORKROOM
const launcher = env.JBAI_PORTABLE
for (const key of Object.keys(env)) {
  if (
    /^(?:ORCA_|JEONBUK_|JBAI_|CLAUDE_|ANTHROPIC_|OPENAI_|CODEX_|OPENCODE_|OTEL_|SENTRY_|NODE_|VITE_|ELECTRON_RENDERER_URL|GIT_|XDG_|RENDERER_VITE_)/i.test(
      key
    ) &&
    key !== 'ORCA_BACKGROUND_LAUNCH'
  ) {
    delete env[key]
  }
}
if (workroom) {
  if (
    !/^[a-z]:\\/i.test(workroom) ||
    resolve(workroom) !== workroom ||
    basename(workroom) !== '작업실' ||
    !lstatSync(workroom).isDirectory() ||
    realpathSync.native(workroom).toLowerCase() !== workroom.toLowerCase()
  ) {
    throw new Error('작업실 위치를 확인하고 실행 파일을 다시 열어 주세요.')
  }
  env.JBAI_WORKROOM = workroom
}
const restartEnv = { ...env }
if (mode === 'teacher') {
  // Electron inherits the isolated LocalAppData on relaunch, which would nest a new profile.
  app.prepareSchoolRecoveryRelaunch = () => {
    env.LOCALAPPDATA = restartEnv.LOCALAPPDATA
    if (launcher) {
      env.JBAI_PORTABLE = launcher
    }
  }
}
const dirs = {
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(home, 'AppData', 'Local'),
  TEMP: join(base, 'tmp'),
  TMP: join(base, 'tmp'),
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  CODEX_HOME: join(home, '.codex'),
  XDG_CONFIG_HOME: join(home, '.config'),
  XDG_DATA_HOME: join(home, '.local', 'share'),
  XDG_STATE_HOME: join(home, '.local', 'state'),
  XDG_CACHE_HOME: join(home, '.cache'),
  ORCA_USER_DATA_PATH: profile
}
for (const dir of Object.values(dirs)) {
  mkdirSync(dir, { recursive: true })
}
Object.assign(env, dirs, {
  PATH: desktopPath(
    [bin, join(system, 'System32'), system, join(system, 'System32', 'WindowsPowerShell', 'v1.0')],
    env.PATH,
    mode
  ),
  JBAI_STARTUP_MODE: mode,
  GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
  HOMEDRIVE: home.slice(0, 2),
  HOMEPATH: home.slice(2),
  JBAI_NODE: join(bin, 'node.exe'),
  JBAI_CLI: join(__dirname, 'out', 'cli'),
  JBAI_DESKTOP_PROFILE: profile,
  JBAI_DESKTOP_EXE: process.execPath,
  JBAI_OWNER_PID: String(process.pid),
  JBAI_OWNER: require('node:crypto').randomUUID(),
  OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
  OPENCODE_DISABLE_AUTOUPDATE: 'true',
  OPENCODE_DISABLE_MODELS_FETCH: 'true',
  OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true',
  OPENCODE_DISABLE_CLAUDE_CODE: 'true',
  OPENCODE_DISABLE_EXTERNAL_SKILLS: 'true',
  NPM_CONFIG_OFFLINE: 'true',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
  ORCA_TELEMETRY_DISABLED: '1',
  ORCA_DIAGNOSTICS_DISABLED: '1',
  ORCA_DISABLE_BUN_AOT_RUNTIME: '1',
  DO_NOT_TRACK: '1',
  RENDERER_VITE_JEONBUK: '1',
  JEONBUK_DESKTOP: '1',
  RAYON_NUM_THREADS: '2'
})
app.setName(require('./package.json').productName)
app.setPath('home', home)
app.setPath('appData', env.APPDATA)
app.setPath('temp', env.TEMP)
// Windows startup preserves an explicit user-data-dir instead of rebuilding it from appData.
app.commandLine.appendSwitch('user-data-dir', profile)
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.setAppLogsPath(join(profile, 'logs'))
if (env.ORCA_BACKGROUND_LAUNCH === '1') {
  for (const [key, name] of Object.entries({
    desktop: 'Desktop',
    documents: 'Documents',
    downloads: 'Downloads'
  })) {
    const dir = join(home, name)
    mkdirSync(dir, { recursive: true })
    app.setPath(key, dir)
  }
}
for (const flag of [
  'disable-background-networking',
  'disable-component-update',
  'disable-domain-reliability',
  'disable-sync',
  'no-first-run'
]) {
  app.commandLine.appendSwitch(flag)
}
const request = configureSchoolNetwork(app, mode)
if (
  launcher &&
  /^[a-f0-9]{32}$/.test(launch) &&
  dirname(dirname(process.execPath)) === join(base, 'runtime') &&
  env.ORCA_BACKGROUND_LAUNCH !== '1' &&
  require(join(process.resourcesPath, 'src/shared/jeonbuk-scenes.json')).portableUpdate
) {
  try {
    const { portableUpdate } = require(
      join(process.resourcesPath, 'src/main/updater/jeonbuk/portable.mjs')
    )
    app.schoolUpdate = portableUpdate({
      app,
      launcher,
      workroom,
      env: restartEnv,
      node: env.JBAI_NODE,
      version: require('./package.json').version,
      request
    })
  } catch {
    // A moved or missing launcher must not prevent the cached application from opening.
  }
}
try {
  require('./out/main/index.js')
} catch (error) {
  if (env.ORCA_BACKGROUND_LAUNCH !== '1') {
    throw error
  }
  console.error(app.name, '시작 실패', error.code ?? error.name)
  app.exit(1)
}
