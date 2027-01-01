import { isAbsolute, join } from 'node:path'
import product from '../../shared/jeonbuk-product.json'
import { lstatSync, mkdirSync } from 'node:fs'
import { buildUnixCliLauncher } from '../cli/launchers/cli-dev-launcher'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'

let launcher: string | null = null

// cmd reads batch files in the current console code page. Keep paths out of the file.
const windowsLauncher = [
  '@echo off',
  'setlocal DisableDelayedExpansion',
  'if not defined JBAI_NODE exit /b 2',
  'if not defined JBAI_CLI exit /b 2',
  'for %%I in ("%~dp0..\\..") do set "ORCA_USER_DATA_PATH=%%~fI"',
  'setlocal EnableDelayedExpansion',
  'set "ORCA_NODE_OPTIONS=!NODE_OPTIONS!"',
  'set "ORCA_NODE_REPL_EXTERNAL_MODULE=!NODE_REPL_EXTERNAL_MODULE!"',
  'setlocal DisableDelayedExpansion',
  'set NODE_OPTIONS=',
  'set NODE_REPL_EXTERNAL_MODULE=',
  'set ELECTRON_RUN_AS_NODE=1',
  '"%JBAI_NODE%" "%JBAI_CLI%\\index.js" %*',
  ''
].join('\r\n')

export function schoolCliLauncher(): string | null {
  return launcher
}

export function prepareSchoolCli(profile: string): void {
  if (process.platform !== 'win32' || process.env.JEONBUK_DESKTOP !== '1') {
    return
  }
  const { JBAI_NODE: node, JBAI_CLI: cli } = process.env
  if (!node || !cli || !isAbsolute(node) || !isAbsolute(cli)) {
    throw new Error(`${product.name} 명령줄 위치를 확인해 주세요.`)
  }
  const entry = join(cli, 'index.js')
  const bin = join(profile, 'cli', 'bin')
  for (const folder of [join(profile, 'cli'), bin]) {
    mkdirSync(folder, { recursive: true })
    if (!lstatSync(folder).isDirectory()) {
      throw new Error(`${product.name} 명령줄 폴더를 확인해 주세요.`)
    }
  }
  const command = join(bin, 'orca.cmd')
  writeFileAtomically(command, windowsLauncher, { mode: 0o700 })
  writeFileAtomically(
    join(bin, 'orca'),
    buildUnixCliLauncher(node.replaceAll('\\', '/'), entry.replaceAll('\\', '/'), profile, 'node'),
    { mode: 0o700 }
  )
  process.env.ORCA_APP_EXECUTABLE = process.execPath
  process.env.ORCA_USER_DATA_PATH = profile
  process.env.ORCA_CLI_COMMAND = command
  process.env.PATH = [bin, process.env.PATH].filter(Boolean).join(';')
  launcher = command
}
