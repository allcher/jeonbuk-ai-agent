import { basename, isAbsolute, relative, resolve } from 'node:path'
import { inside } from './locations.mjs'
import { deletionTargets } from './command-backup.mjs'

const clean = (s) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
const objectParticle = (name) => {
  const end = name.charCodeAt(name.length - 1) - 0xac00
  return end >= 0 && end < 11172 && end % 28 !== 0 ? '을' : '를'
}

export function deletionPrompt(body, scope, review, plan) {
  const { title, detail } = review
  if (!scope.teacher || /^\s*(?:Clear-Content|clc)\b/i.test(body.args.command ?? '')) {
    const message =
      plan.warning ?? `${plan.label}에서 파일 ${plan.paths.length}개를 먼저 보관합니다.`
    return { title: title.replace('허락할까요?', `${message} 허락할까요?`), detail }
  }
  const targets = [...new Set(deletionTargets(body, resolve(scope.cwd, body.args.workdir ?? '.')))]
  const files = plan.paths ?? []
  const folders = plan.folderTargets ?? []
  const known =
    targets.length &&
    !review.outside &&
    targets.every((path) => path !== plan.root && (files.includes(path) || folders.includes(path)))
  const name = targets.length === 1 && clean(basename(targets[0]))
  let question
  if (!targets.length) {
    question = '파일이나 폴더를 지울 수 있는 명령입니다. 실행할까요?'
  } else if (folders.length && name) {
    question = plan.warning
      ? `'${name}' 폴더를 지울까요?`
      : `'${name}' 폴더와 그 안의 파일 ${files.length}개를 지울까요?`
  } else if (folders.length) {
    question = plan.warning
      ? '선택한 폴더와 파일을 지울까요?'
      : `폴더 ${folders.length}개와 파일 ${files.length}개를 지울까요?`
  } else {
    question = name
      ? `'${name}'${objectParticle(name)} 지울까요?`
      : `파일 ${targets.length}개를 지울까요?`
  }
  // The undo journal stores file contents and recreates their parents, not empty folders.
  const note =
    plan.warning ??
    (known && files.length && !plan.emptyFolder
      ? '따로 보관해 두니 되돌릴 수 있습니다.'
      : plan.emptyFolder
        ? '빈 폴더는 되돌릴 수 없습니다.'
        : '지울 대상을 모두 확인하지 못해 되돌릴 수 없습니다.')
  const text = folders.length
    ? files.map((path) => clean(relative(scope.root ?? scope.cwd, path))).join('\n')
    : ''
  return {
    title: `${question} ${note}`,
    detail: { ...detail, deletion: true, text: [text, detail.text].filter(Boolean).join('\n\n') }
  }
}

const operations = {
  read: ['읽기', '읽으려고 합니다'],
  list: ['목록 보기', '열어 목록을 보려고 합니다'],
  grep: ['내용 찾기', '열어 내용을 찾으려고 합니다'],
  glob: ['파일 찾기', '열어 파일을 찾으려고 합니다'],
  write: ['쓰기', '쓰려고 합니다'],
  edit: ['고치기', '고치려고 합니다'],
  multiedit: ['고치기', '고치려고 합니다'],
  apply_patch: ['변경', '변경하려고 합니다'],
  remove: ['지우기', '지우려고 합니다'],
  overwrite: ['내용 바꾸기', '비우거나 새 내용으로 덮어쓰려고 합니다']
}

function simpleShell(command) {
  const match =
    /^\s*(Get-Content|cat|type|Get-ChildItem|dir|ls)\s+(?:-(?:LiteralPath|Path)\s+)?(?:"([^"]+)"|'([^']+)'|([^\s"'\x60]+))\s*$/i.exec(
      command
    )
  if (!match || /[\r\n;&|<>$%\x60*?]/.test(command)) {
    return
  }
  const path = match[2] ?? match[3] ?? match[4]
  if (path.startsWith('-')) {
    return
  }
  return { tool: /^(?:Get-Content|cat|type)$/i.test(match[1]) ? 'read' : 'list', path }
}

// Display only. The reviewer has already made its decision.
export function schoolCommandCopy(
  { tool, args },
  scope,
  { action, reason, where, deletion, overwrites, checked = [] }
) {
  const shell = tool === 'bash'
  const command = shell ? args.command : ''
  const cwd = shell ? resolve(scope.cwd, args.workdir || '.') : scope.cwd
  const simple = shell && !deletion ? simpleShell(command) : undefined
  const paths = deletion
    ? deletionTargets({ tool, args }, cwd)
    : overwrites
      ? overwrites
      : simple
        ? [resolve(cwd, simple.path)]
        : shell
          ? []
          : checked
  const addresses = [
    ...new Set([
      ...paths,
      ...checked.filter((path) => !shell || path !== cwd),
      ...(where && isAbsolute(where) ? [where] : [])
    ])
  ]
  const area = scope.teacher ? '작업실' : '작업 폴더'
  const root = scope.root
  const target = paths[0]
  const direct = !!target && !/[?*]/.test(target)
  const known =
    direct && root && !/위치를 확인할 수 없|연결된|바로가기|네트워크|여러 폴더/.test(reason)
  const outside = known && paths.some((path) => !inside(root, path))
  const mixed = outside && paths.some((path) => inside(root, path))
  const location = !known ? '' : mixed ? `${area} 안팎의 ` : `${area} ${outside ? '밖' : '안'}의 `
  const name = direct && basename(target)
  const what =
    name && name.trim()
      ? `${location}‘${clean(name)}’${paths.length > 1 ? ` 외 ${paths.length - 1}개` : ''}`
      : ''
  let summary
  let label
  if (what) {
    const [noun, verb] = operations[
      deletion ? 'remove' : overwrites ? 'overwrite' : (simple?.tool ?? tool)
    ] ?? ['작업 실행', '대상으로 작업을 실행하려고 합니다']
    label = `${what} ${noun}`
    summary = `${what}${paths.length > 1 ? '를' : objectParticle(name)} ${verb}.${known ? '' : ` ${area} 안인지 밖인지 확인하지 못했습니다.`}`
  } else if (!shell) {
    const noun = deletion ? '지우기' : action
    label = `파일 ${noun}(대상 미확인)`
    summary = `파일 ${noun} 작업을 하려고 합니다. 어느 파일인지, ${area} 안인지 밖인지 확인하지 못했습니다.`
  } else {
    const operation = deletion
      ? '파일을 지울 수 있는 명령'
      : action === '프로그램 설치'
        ? '설치 명령'
        : action === '컴퓨터 설정 변경'
          ? '컴퓨터 설정을 바꾸는 명령'
          : action === '자료 보내기'
            ? '자료를 보내는 명령'
            : '명령'
    label = `${operation} 실행(대상 미확인)`
    summary = `${operation}을 실행하려고 합니다. 어느 파일에 영향을 줄지 확인하지 못했습니다.${reason === '작업 폴더 밖에 닿습니다' ? '' : ` ${area} 안인지 밖인지 알 수 없습니다.`}`
  }
  const why =
    (reason === '작업 폴더 밖에 닿습니다' && known && outside) ||
    (what &&
      deletion &&
      ['파일이 지워집니다', '파일이나 폴더가 지워질 수 있습니다'].includes(reason)) ||
    (what && overwrites)
      ? ''
      : ` ${clean(reason).replace('작업 폴더 밖에 닿습니다', `${area} 밖에 접근합니다`)}.`
  const detail = [
    command ? `명령\n${command}` : `작업\n${tool}`,
    ...addresses,
    ...(shell ? [`실행 폴더\n${cwd}`] : [])
  ].join('\n')
  if (scope.teacher) {
    const risk = clean(reason).replace('작업 폴더 밖에 닿습니다', '작업실 밖에 접근합니다')
    const title =
      what && !why && known
        ? `${summary} 이번 한 번만 허락할까요?`
        : `${label} — ${risk}. 이번 한 번만 허락할까요?`
    return { title, detail: { label, text: detail } }
  }
  return { title: `${summary}${why} 허락할까요?`, detail: { label, text: detail } }
}
