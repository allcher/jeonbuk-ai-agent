import { execFile } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const checks = new Map()
const localFile = (path) => {
  try {
    return isAbsolute(path) && lstatSync(path).isFile()
  } catch {
    return false
  }
}
export function pythonDirectory(path = '') {
  return path
    .split(';')
    .map((item) => item.trim().replace(/^"|"$/g, ''))
    .find(
      (dir) =>
        /^[A-Z]:[\\/]/i.test(dir) &&
        !/[\\/](?:WindowsApps|orca|orca-dev)(?:[\\/]|$)/i.test(dir) &&
        localFile(join(dir, 'python.exe'))
    )
}

async function supported(language, exe) {
  if (!exe || !localFile(exe)) {
    return false
  }
  if (!checks.has(exe)) {
    const probe =
      language === 'node'
        ? ['--permission', '-p', 'Boolean(process.permission && !process.permission.has("child"))']
        : ['--version']
    const env = {
      ...process.env,
      NODE_OPTIONS: '',
      PYTHONNOUSERSITE: '1',
      PYTHONPATH: '',
      PYTHONDONTWRITEBYTECODE: '1',
      JBAI_TICKET: ''
    }
    const result = execute(exe, probe, {
      shell: false,
      windowsHide: true,
      timeout: 4000,
      maxBuffer: 1024,
      env
    })
      .then(({ stdout, stderr }) =>
        language === 'node'
          ? stdout.trim() === 'true'
          : /Python 3\.(?:[89]|[1-9]\d+)\./.test(stdout + stderr)
      )
      .catch(() => false)
    checks.set(exe, result)
  }
  return checks.get(exe)
}

export async function scriptRuntime(command, scope, repo) {
  if (process.platform !== 'win32' || typeof command !== 'string') {
    return
  }
  const match = /^\s*(node|python)(?:\.exe)?\s+(.+)$/i.exec(command)
  if (!match || /^(?:--version|-v)$/i.test(match[2])) {
    return
  }
  const language = match[1].toLowerCase()
  const shell = match[2].replace(/"[^"]*"|'[^']*'/g, '')
  if (
    /[;&|<>\r\n`$(){}]/.test(shell) ||
    /(?:NODE_OPTIONS|PYTHONPATH|--(?:no-)?(?:experimental-)?permission|--allow-|--import|--require|(?:^|\s)-[ISE]\b)/.test(
      command
    )
  ) {
    return
  }
  const roots = [...new Set([scope.root, scope.botHome].filter(Boolean))]
  if (!roots.length) {
    return
  }
  for (const root of roots) {
    const info = await scope.inspect(root)
    if (
      info.reason ||
      info.deny ||
      info.path !== root ||
      !/^[a-z]:[\\/]/i.test(root) ||
      /["*?\r\n]/.test(root)
    ) {
      return
    }
  }
  const dir = join(repo, 'src', 'main', 'jeonbuk')
  if (language === 'node') {
    const exe = process.env.JBAI_NODE
    const preload = join(dir, 'node-limits.cjs')
    if (!localFile(preload) || !(await supported(language, exe))) {
      return { unavailable: '노드' }
    }
    const flag = (key, path) => `--${key}="${path.replaceAll('\\', '/')}"`
    const options = ['--permission', flag('allow-fs-read', preload), flag('require', preload)]
    for (const root of roots) {
      options.push(flag('allow-fs-read', join(root, '*')), flag('allow-fs-write', join(root, '*')))
    }
    return { exe, env: { NODE_OPTIONS: options.join(' ') } }
  }
  const python = pythonDirectory(process.env.PATH)
  const exe = python && join(python, 'python.exe')
  if (!localFile(join(dir, 'sitecustomize.py')) || !(await supported(language, exe))) {
    return { unavailable: '파이썬' }
  }
  return {
    exe,
    env: {
      PYTHONPATH: dir,
      PYTHONNOUSERSITE: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONSAFEPATH: '1',
      PYTHONUTF8: '1',
      JBAI_SCRIPT_ROOTS: JSON.stringify(roots),
      JBAI_SCRIPT_TEACHER: scope.teacher ? '1' : '0'
    }
  }
}
