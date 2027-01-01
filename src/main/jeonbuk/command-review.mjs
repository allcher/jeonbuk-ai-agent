import { lstat, open, readdir } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { codeWrites } from './command-code-writes.mjs'
import { reviewCode } from './command-language.mjs'
import { schoolCommandCopy } from './command-copy.mjs'
import { emptiesFile, nativePaths, outsideFolder, protectedPlace } from './command-scope.mjs'
import { harmlessGit, knownValues, simplify } from './command-shell-known.mjs'
import { followShell } from './command-shell-values.mjs'
import { shellWrites } from './command-shell-writes.mjs'

const remove =
  /\b(?:Remove-Item|Clear-Content|del|erase|rd|rmdir|rm|ri|clc|rmtree|rmSync|rmdirSync|unlinkSync|unlink|Delete|DeleteFile|DeleteFolder)\b|\brobocopy\b[^\r\n]*\/(?:MIR|PURGE)\b/i
const system =
  /\b(?:(?<!-)format(?:-volume)?(?!-)|diskpart|(?:clear|initialize|set)-disk|(?:new|remove|resize|set)-partition|bcdedit|shutdown|stop-computer|restart-computer|poweroff|reboot|reg(?:edit|svr32)?|hkey_\w+|hk(?:lm|cu|cr|u|cc)|registry)\b/i
const install =
  /\b(?:msiexec|winget|choco|scoop|install-(?:module|package|script)|add-appxpackage|setup\.exe|installer\.exe)\b|\b(?:pip\d*|npm|pnpm|yarn|bun|dotnet|uv|cargo|conda|apt|brew)\b[^\r\n;|]*\b(?:install|i|add|ci|update|upgrade)\b/i
const transfer =
  /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|ftp|sftp|scp|ssh|rsync|Start-BitsTransfer|WebClient|HttpClient|fetch|requests|urllib|socket)\b|\bgit\b[^\r\n;|]*\bpush\b|(?:https?|ftp):\/\//i
const dynamic =
  /\[(?!math\])[\w.]+\]\s*::|\b(?:New-Object\s+-ComObject|Invoke-Expression|iex|Join-Path|Resolve-Path|Start-Process|eval|exec|spawn|subprocess|os\.system|os\.path\.join|path\.join|path\.resolve|getenv|environ)\b|-(?:EncodedCommand|enc)\b|\$\{[^}]*:|(?:^|[\s"'=(])~(?:[\\/]|$)|\$(?:HOME\b|env:)|%[^%\s]+%/i
const shellWords = /"[^"]*"|'[^']*'|[;|&(){}\r\n]|[^\s"';&|(){}]+/g
const localCommand =
  /^(?:orca|orca\.cmd|chcp|group-object|compare-object|compress-archive|expand-archive|cd|chdir|sl|pushd|popd|pwd|ls|dir|gci|cat|type|gc|sc|echo|findstr|more|sort|where|select|sls|copy|cp|move|mv|mkdir|md|ren|robocopy|tree|rg|grep|head|tail|wc|git|node|python\d*(?:\.\d+)?|py|pwsh|powershell|cmd|(?:Get|Set|New|Copy|Move|Rename|Test|Push|Pop|Add|Out|Write|Select|Sort|Measure|Format|ConvertTo|ConvertFrom|ForEach|Where|Export|Import)-(?:ChildItem|Item|ItemProperty|Content|Location|Path|File|FileHash|Output|Host|Object|String|Date|Command|Table|List|Json|Csv|Clixml))$/i
const script = /\.(?:[mc]?js|pyw?|ps1|bat|cmd|sh)$/i
const fileTools = new Set([
  'read',
  'edit',
  'write',
  'multiedit',
  'lsp',
  'list',
  'glob',
  'grep',
  'apply_patch'
])
const shorten = (value) =>
  String(value)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .slice(0, 150)

async function readScript(path) {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 256 * 1024 || stat.nlink !== 1) {
      return
    }
    const bytes = await file.readFile()
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8'
    const code = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    if (!code.includes('\0')) {
      return code
    }
  } finally {
    await file.close()
  }
}

// '*' in the last part stands for a value that is only known when the command runs.
async function placeAt(path, wild) {
  const info = await lstat(path).catch((error) =>
    ['ENOENT', 'EINVAL'].includes(error.code) ? undefined : error
  )
  // In the shell '[가]' matches '가', while -LiteralPath takes the name as it is.
  const either = wild && basename(path).includes('[')
  if (info && !either) {
    return { folder: !(info instanceof Error) && info.isDirectory(), paths: [path] }
  }
  const name = wild ? basename(path).replace(/\[[^\]]*\]/g, '?') : basename(path)
  if (!/[*?]/.test(name)) {
    return
  }
  const shape = name
    .replace(/[.+^${}()|\\[\]]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')
  const matches = new RegExp(`^${shape}$`, 'i')
  const parent = dirname(path)
  const names = await readdir(parent).catch((error) => (error.code === 'ENOENT' ? [] : undefined))
  const paths = names
    ?.filter((one) => matches.test(one) || (info && one === basename(path)))
    .map((one) => join(parent, one))
  return !paths || paths.length ? { wide: true, paths } : undefined
}

export async function reviewOperation(
  { tool, args = {}, callID },
  scope,
  restricted = false,
  permission,
  askChanges = false
) {
  if (tool !== 'bash' && !fileTools.has(tool) && !args.filePath) {
    return { decision: 'allow' }
  }
  if (!scope.cwd) {
    return { decision: 'deny', title: '작업 폴더 위치를 확인할 수 없어 멈췄습니다.' }
  }
  let reason
  let outside = false
  let where
  let deny = false
  let deletion = false
  let overwrites
  const overwrite = { targets: new Set(), wide: false, outside: false, loose: false }
  let action =
    {
      read: '읽기',
      edit: '고치기',
      write: '쓰기',
      grep: '찾기',
      glob: '찾기',
      apply_patch: '파일 변경'
    }[tool] ?? '명령 실행'
  let cwd = scope.cwd
  const seen = new Map()
  const scripts = new Set()
  function ask(why, path) {
    overwrite.loose ||=
      /^(?:실행할 (?:때|명령|파일|프로그램|코드)|코드가 쓸|불러올|파일 위치를 계산|변수의 값)/.test(
        why
      )
    reason ??= why
    where ??= path
  }
  async function pathOf(value) {
    if (!value || value.includes('\0')) {
      ask('파일 위치를 알 수 없습니다')
      return
    }
    const path = resolve(cwd, value)
    if (seen.size >= 256 && !seen.has(path)) {
      ask('확인할 경로가 너무 많습니다')
      return
    }
    if (!seen.has(path)) {
      seen.set(path, await scope.inspect(path))
    }
    const check = seen.get(path)
    if (check.deny) {
      deny = true
    }
    if (check.reason) {
      outside ||= !check.deny
      ask(check.reason, check.path)
    }
    if (/\.lnk$/i.test(path)) {
      ask('바로가기의 목적지를 확인해야 합니다', path)
    }
    return check
  }
  function changes(why, paths) {
    if (!reason) {
      action = '파일 내용 바꾸기'
      overwrites = paths && overwrite.targets
    }
    ask(why, paths?.[0])
  }
  const unclearWrite = () => {
    overwrite.loose = true
    changes('어느 파일의 내용을 바꿀지 미리 알 수 없습니다')
  }
  // Making a new file is fine. Replacing what a file already holds needs a yes.
  async function writeTo(text, { from, wild } = {}) {
    // Windows drops spaces and dots at the end of a name.
    const value = text.replace(/(?<=[^\\/. ])[. ]+(?=[\\/]|$)/g, '')
    if (
      (wild ? /[*?[]/ : /[*?]/).test(dirname(value)) ||
      value.replace(/^[a-z]:/i, '').includes(':')
    ) {
      unclearWrite()
      return
    }
    const check = await pathOf(value)
    if (!check || check.reason || check.deny) {
      overwrite.outside ||= !!check?.reason
      return
    }
    let place = await placeAt(check.path, wild)
    if (place?.folder && from) {
      place = await placeAt(join(check.path, from), wild)
      if (place?.folder) {
        place.wide = true
      }
    } else if (place?.folder) {
      place = { wide: true }
    }
    if (place && !place.paths) {
      unclearWrite()
    } else if (place) {
      overwrite.wide ||= !!place.wide
      place.paths.forEach((path) => overwrite.targets.add(path))
      changes('이미 있는 파일의 내용이 없어지거나 바뀔 수 있습니다', place.paths)
    }
  }
  async function reviewScript(name) {
    const target = await pathOf(name)
    if (!target || target.deny || target.reason || scripts.has(target.path)) {
      return
    }
    if (scripts.size >= 8) {
      ask('실행할 파일이 많아 내용을 모두 확인할 수 없습니다', target.path)
      return
    }
    scripts.add(target.path)
    const code = await readScript(target.path).catch(() => undefined)
    if (code === undefined) {
      ask('실행할 파일을 읽을 수 없습니다', target.path)
      return
    }
    const ext = extname(name)
    await scan(code, /\.pyw?$/i.test(ext) ? 'python' : /js$/i.test(ext) ? 'js' : false)
  }
  function makesPlaces(text) {
    // '%Y-%m-%d' is a date shape, not a variable of the computer.
    const undated = text.replace(/\bstrftime\(\s*'[^'"]*'/g, 'strftime(')
    return dynamic.test(restricted ? undated.replace(/\b(?:os\.)?path\.join\b/gi, '') : undated)
  }
  async function scan(text, code = false) {
    if (
      /\b(?:NODE_OPTIONS|PYTHONPATH|PYTHONHOME)\b|--(?:no-)?(?:experimental-)?permission\b|--allow-[\w-]+/.test(
        text
      )
    ) {
      ask('프로그램의 실행 범위를 바꾸려 합니다')
    }
    if (remove.test(text) || /\bgit\s+(?:clean|reset\b[^\r\n;|]*--hard)/i.test(text)) {
      deletion = true
      action = '파일 지우기'
      ask('파일이나 폴더가 지워질 수 있습니다')
    }
    if (
      /\b(?:shutil\.move|os\.(?:rename|replace)|renameSync|rename(?!-Item))\b/i.test(text) ||
      /\b(?:Move-Item|move|mv)\b[^;\r\n|]*\s-force\b/i.test(text)
    ) {
      action = '파일 옮기기'
      ask('파일을 옮기거나 같은 이름의 파일을 바꿀 수 있습니다')
    }
    if (system.test(text)) {
      action = '컴퓨터 설정 변경'
      ask('디스크나 시스템에 영향을 줍니다')
    }
    if (install.test(text)) {
      action = '프로그램 설치'
      ask('컴퓨터에 프로그램이나 꾸러미를 설치합니다')
    }
    if (scope.teacher && transfer.test(text)) {
      action = '자료 보내기'
      ask('자료가 인터넷이나 다른 컴퓨터로 나갈 수 있습니다')
    }
    if (code && makesPlaces(text)) {
      ask('실행할 때 파일 위치나 명령을 만듭니다')
    }
    if (
      /\$env:(?:JBAI_PROFILE|ORCA_USER_DATA_PATH|JBAI_NODE|JBAI_CLI)\b|%(?:JBAI_PROFILE|ORCA_USER_DATA_PATH|JBAI_NODE|JBAI_CLI)%/i.test(
        text
      )
    ) {
      deny = true
    }
    const flow = code ? undefined : followShell(text, cwd)
    // Also inspect literal paths inside expressions and quoted script arguments.
    for (const match of text.matchAll(
      /(?:[a-z]:[\\/]|(?<!:)[\\/]{2}|\.\.[\\/])[^\s"'`;|&<>{}(),]*/gi
    )) {
      const raw = match[0]
      // A followed line already names its own '../' places, seen from the folder it is in then.
      if (flow && !flow.why && raw.startsWith('..')) {
        continue
      }
      await pathOf(raw.startsWith('\\\\') ? raw : raw.replaceAll('\\\\', '\\'))
    }

    if (code) {
      if (
        /\b(?:homedir|userInfo|tmpdir|expanduser|chdir|fromCharCode|child_process|subprocess|ctypes|winreg|os\.exec\w*|process\.env|path\.dirname|\.parent)\b/i.test(
          text
        ) ||
        /(?:from\s+|import\s+|require\s*\(\s*['"])(?:node:)?(?:net|tls|http|https|dgram|ftplib|smtplib|httpx)\b/i.test(
          text
        )
      ) {
        ask('코드가 작업 폴더 밖이나 다른 프로그램에 닿습니다')
      }
      const { targets, unknown } = codeWrites(text, code === 'python')
      if (unknown) {
        unclearWrite()
      }
      for (const target of targets) {
        await writeTo(target)
      }
      await reviewCode(text, { python: code === 'python', pathOf, reviewScript, ask, restricted })
      return
    }
    if (flow.why) {
      ask(flow.why)
      await reviewLine(text)
      await reviewWrites(text)
      return
    }
    const start = cwd
    for (const place of flow.places) {
      cwd = place.cwd
      await pathOf(place.path)
    }
    for (const native of flow.natives) {
      cwd = native.cwd
      await reviewLine(native.text)
    }
    cwd = start
    await reviewWrites(text)
    cwd = flow.cwd
  }
  async function reviewWrites(line) {
    const { vars, shell } = knownValues(simplify(line))
    const start = cwd
    await shellWrites(shell, {
      vars,
      write: (value, more) => writeTo(value, { from: more?.from, wild: true }),
      cd: (value) => {
        if (value) {
          cwd = resolve(cwd, value)
        }
      },
      unclear: (kind) =>
        kind === 'read' ? ask('어느 파일을 열지 미리 알 수 없습니다') : unclearWrite()
    })
    cwd = start
  }
  async function reviewLine(text) {
    if (makesPlaces(text.replace(/\[string\]::Join\s*(?=\()/gi, ''))) {
      ask('실행할 때 파일 위치나 명령을 만듭니다')
    }
    if (/['"][^'"\r\n]*\.\.[^'"\r\n]*['"]\s*\*/.test(text)) {
      ask('상위 폴더 경로를 계산합니다')
    }
    text = simplify(text)
    if (
      /[`^]|\$(?:\(|\{)|\b(?:Env|Variable|Function):|\.(?:Parent|PSDrive|Substring)\b|\bSplit-Path\b|(?:^|\s)-(?:replace|join|f)\b/i.test(
        text
      )
    ) {
      ask('실행할 때 파일 위치나 명령을 만듭니다')
    }
    const { vars, output, shell } = knownValues(text)
    const items =
      /(?:\b\d+\.\.\d+|(?:@\(\s*)?(?:'[^'$\\/.]*'|"[^"$\\/.]*")(?:\s*,\s*(?:'[^'$\\/.]*'|"[^"$\\/.]*"))*\s*\)?)\s*\|\s*(?:ForEach-Object|%)/i.test(
        shell
      )
    for (const match of shell.matchAll(/\$\w+(?:\.\w+)?/g)) {
      const [name, prop] = match[0].toLowerCase().split('.')
      if (items && name === '$_' && prop && /^[\w]{1,10}$/.test(prop)) {
        continue
      }
      if (
        !vars.has(name) ||
        (output.has(name) &&
          !['count', 'length', 'name', 'year', 'month', 'day'].includes(prop) &&
          !/^\s*\|\s*(?:Group-Object|Select-Object|Measure-Object|Sort-Object|Format-Table|ForEach-Object)\b/i.test(
            shell.slice(match.index + match[0].length)
          )) ||
        (prop &&
          !/^(?:name|length|count|extension|basename|fullname|lastwritetime|year|month|day)$/.test(
            prop
          ))
      ) {
        ask('변수의 값이나 위치를 확인할 수 없습니다')
      }
    }
    for (const value of vars.values()) {
      if (value) {
        await pathOf(value)
      }
    }
    let first = true
    let interpreter
    let inline = false
    let preload = false
    let changing = false
    let currentCommand
    const words = shell.replace(/\s2>&1(?=[\s;|)}]|$)/g, '').match(shellWords) ?? []
    for (const [index, raw] of words.entries()) {
      if (/^[;|&(){}\r\n]$/.test(raw)) {
        if (raw === '&' || interpreter) {
          ask('실행할 명령을 확인해야 합니다')
        }
        first = true
        interpreter = undefined
        inline = false
        changing = false
        continue
      }
      const word = raw.replace(/^(["'])([\s\S]*)\1$/, '$2')
      if (first) {
        first = false
        const name = basename(word).replace(/\.exe$/i, '')
        currentCommand = name.toLowerCase()
        if (
          /^(?:if|else|elseif|foreach|%|in|-not|@|Start-Sleep|\[string\]::Join|\d+\.\.\d+|\d+(?:,\d+)+|\.Count|\.Length|\.Name|\.FullName|\.AddDays|\.ToString|\[math\]::(?:Round|Abs|Ceiling|Floor|Sqrt|Max|Min)|\[int\])$/i.test(
            word
          ) ||
          raw !== word ||
          vars.has(word.split('.')[0].toLowerCase()) ||
          /^\d+(?:\.\d+)?[,]?$/.test(word)
        ) {
          continue
        }
        if (script.test(word) && !/^orca\.cmd$/i.test(word)) {
          await reviewScript(word)
        } else if (
          (!localCommand.test(name) &&
            !/^(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|ftp|sftp|scp|ssh|rsync)$/i.test(
              name
            )) ||
          /[\\/]/.test(word)
        ) {
          await pathOf(word)
          if (!reason) {
            ask('실행할 프로그램의 내용을 확인할 수 없습니다', word)
          }
        }
        if (
          name.toLowerCase() === 'git' &&
          !/^(?:--version|init|status|log|show|diff|branch|ls-files|rev-parse|blame|grep|add|commit|push|pull|fetch|tag)$/i.test(
            words[index + 1]
          ) &&
          !harmlessGit(words.slice(index + 1))
        ) {
          ask('저장소나 컴퓨터 설정을 바꿀 수 있습니다')
        }
        if (/^(?:python\d*(?:\.\d+)?|py|node|pwsh|powershell|cmd)$/i.test(name)) {
          interpreter = name
        }
        changing = /^(?:cd|chdir|sl|pushd|push-location|set-location)$/i.test(name)
        continue
      }
      if (currentCommand === 'findstr' && /^\/[nilsrvxoc]+$/i.test(word)) {
        continue
      }
      if (interpreter && /^(?:--version|-v|-version)$/i.test(word)) {
        interpreter = undefined
        continue
      }
      if (
        (interpreter === 'node' && /^(?:-p|--print)$/.test(word)) ||
        (interpreter && /^(?:-[ce]|--eval|-command|\/c)$/i.test(word))
      ) {
        inline = true
        continue
      }
      if (interpreter === 'node' && /^(?:-r|--require|--import)$/.test(word)) {
        preload = true
        continue
      }
      if (preload) {
        await reviewScript(extname(word) ? word : `${word}.js`)
        preload = false
        continue
      }
      if (inline) {
        if (/^(?:python|py|node)/i.test(interpreter)) {
          await scan(word, /^node$/i.test(interpreter) ? 'js' : 'python')
        } else if (word !== text) {
          await scan(word)
        }
        inline = false
        interpreter = undefined
        continue
      }
      if (word.startsWith('-') && !/[:=]/.test(word)) {
        if (
          interpreter &&
          !/^-(?:file|noprofile|noninteractive|u|b)$/i.test(word) &&
          !(currentCommand === 'node' && word === '--check') &&
          !(currentCommand === 'python' && word === '-m' && words[index + 1] === 'py_compile')
        ) {
          ask('실행 옵션을 확인해야 합니다')
        }
        continue
      }
      if (/^(?:https?|ftp):\/\//i.test(word)) {
        continue
      }
      if (interpreter && script.test(word)) {
        await reviewScript(word)
        interpreter = undefined
        continue
      }
      const value = word
        .replace(/^-[\w-]+[:=]|^>{1,2}/, '')
        .replace(/\$\w+/g, (name) => vars.get(name.toLowerCase()) ?? name)
      if (!value) {
        continue
      }
      const check = await pathOf(value)
      if (changing && check) {
        cwd = check.path
        changing = false
      }
    }
    if (interpreter || preload) {
      ask('실행할 코드를 확인할 수 없습니다')
    }
  }
  if (tool === 'bash') {
    if (typeof args.command !== 'string' || !args.command.trim()) {
      return { decision: 'deny', title: '명령이 비어 있습니다.' }
    }
    if (args.workdir) {
      cwd = resolve(cwd, args.workdir)
    }
    const command = /^\s*([\w.-]+)/.exec(args.command)?.[1]
    if (command) {
      action = `명령 실행(${shorten(command)})`
    }
    await pathOf('.')
    await scan(args.command)
  } else {
    const paths = nativePaths(tool, args, cwd)
    const existing = new Set()
    if (!paths.length) {
      ask('변경할 파일을 확인해야 합니다')
    }
    for (const value of paths) {
      const checked = await pathOf(value)
      if (
        scope.teacher &&
        checked &&
        !checked.deny &&
        !checked.reason &&
        ['write', 'edit', 'apply_patch'].includes(tool)
      ) {
        const stat = await lstat(checked.path).catch((error) => {
          if (error.code !== 'ENOENT') {
            ask('기존 파일인지 확인할 수 없습니다', checked.path)
          }
        })
        if (stat?.isFile()) {
          existing.add(checked.path)
        }
      }
    }
    if (tool === 'apply_patch' && /^\*\*\* Delete File:/m.test(args.patchText ?? '')) {
      deletion = true
      action = '파일 지우기'
      ask('파일이 지워집니다')
    } else if (!reason && !deny && existing.size) {
      const files = [...existing]
      const empty = await emptiesFile(tool, args, files, cwd, readScript)
      const batch = !askChanges && (await permission?.checkOverwrites?.(files, empty, callID))
      if (batch === 'deny') {
        return { decision: 'deny', title: '허락을 받지 못해 여러 파일 고치기를 멈췄습니다.' }
      }
      if (batch !== 'confirmed' && (empty || askChanges)) {
        ask(
          empty
            ? '기존 글이 모두 지워질 수 있습니다'
            : '기존 파일을 바꿀 때마다 확인하도록 설정했습니다',
          files[0]
        )
      }
    }
  }
  if (deny) {
    return { decision: 'deny', title: protectedPlace }
  }
  if (!reason) {
    return { decision: 'allow' }
  }
  return {
    decision: 'ask',
    deletion,
    outside,
    shell:
      scope.teacher && outside && tool === 'bash'
        ? {
            command: args.command,
            paths: [...seen]
              .filter(([path, check]) => check.reason === outsideFolder && check.path === path)
              .map(([path]) => path)
          }
        : undefined,
    overwrite: { ...overwrite, targets: [...overwrite.targets] },
    ...schoolCommandCopy({ tool, args }, scope, {
      action,
      reason,
      where,
      deletion,
      overwrites: overwrites && [...overwrites],
      checked: [...seen.keys()]
    })
  }
}
