import { homedir } from 'node:os'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { pythonDirectory } from '../../../../src/main/jeonbuk/script-runtime.mjs'
import jeonbuk from '../../../../src/shared/jeonbuk-product.json' with { type: 'json' }

if (process.platform !== 'win32') {
  throw new Error('Windows 전용 개발판입니다.')
}
const repo = resolve(import.meta.dirname, '../../../..')
const base = join(process.env.LOCALAPPDATA, 'JeonbukAgent', 'development')
const home = join(base, 'home')
const profile = join(base, 'orca-dev-jeonbuk')
if (home === homedir()) {
  throw new Error('별도 사용자 폴더가 필요합니다.')
}
const env = {}
for (const key of [
  'SYSTEMROOT',
  'WINDIR',
  'PATHEXT',
  'COMSPEC',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'PROCESSOR_ARCHITECTURE',
  'OS',
  'SYSTEMDRIVE',
  'PROGRAMDATA',
  'USERNAME',
  'COMPUTERNAME',
  'PUBLIC',
  'OneDrive',
  'OneDriveCommercial',
  'OneDriveConsumer',
  'PSModulePath',
  'JBAI_WORKROOM',
  'ORCA_BACKGROUND_LAUNCH'
]) {
  if (process.env[key]) {
    env[key] = process.env[key]
  }
}
const git = join(process.env.ProgramFiles, 'Git')
const opencode = join(process.env.APPDATA, 'npm', 'node_modules', 'opencode-ai', 'bin')
for (const [name, directory] of Object.entries({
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
  ORCA_DEV_USER_DATA_PATH: profile
})) {
  mkdirSync(directory, { recursive: true })
  env[name] = directory
}
Object.assign(env, {
  PATH: [
    dirname(process.execPath),
    join(repo, 'out', 'bin'),
    opencode,
    join(git, 'cmd'),
    join(git, 'bin'),
    join(env.SYSTEMROOT, 'System32'),
    env.SYSTEMROOT,
    join(env.SYSTEMROOT, 'System32', 'WindowsPowerShell', 'v1.0'),
    pythonDirectory(process.env.PATH)
  ]
    .filter(Boolean)
    .join(';'),
  HOMEDRIVE: home.slice(0, 2),
  HOMEPATH: home.slice(2),
  GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
  JBAI_NODE: process.execPath,
  JBAI_CLI: join(repo, 'out', 'cli'),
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
  DO_NOT_TRACK: '1',
  ORCA_SKIP_DEV_STORAGE_RECLAIM: '1',
  ORCA_SKIP_DEV_WEB_PREPARE: '1',
  ORCA_DEV_DOCK_TITLE: jeonbuk.name,
  ORCA_DEV_INSTANCE_LABEL: jeonbuk.name,
  ORCA_DEV_INSTANCE_KEY: 'jeonbuk-agent',
  ORCA_DEV_BUNDLE_REUSE: '1',
  RAYON_NUM_THREADS: '2',
  ROLLDOWN_WORKER_THREADS: '2',
  UV_THREADPOOL_SIZE: '2',
  ELECTRON_ENTRY: join(import.meta.dirname, 'jeonbuk-entry.cjs'),
  ELECTRON_CLI_ARGS: JSON.stringify([`--user-data-dir=${profile}`]),
  RENDERER_VITE_JEONBUK: '1',
  JEONBUK_DESKTOP: '1'
})
const child = spawn(process.execPath, [join(import.meta.dirname, 'run-electron-vite-dev.mjs')], {
  cwd: repo,
  env,
  stdio: 'inherit'
})
child.once('exit', (code) => {
  process.exitCode = code ?? 1
})
