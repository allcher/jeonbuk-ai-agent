import { scenes } from './scenes.mjs'
const shell =
  process.platform === 'win32'
    ? "Windows PowerShell 5.1입니다. 전체 명령 이름을 쓰고 && 대신 ; if ($?) { ... }를 쓰세요. 값은 작은따옴표로 감싸고 안의 '는 ''로 씁니다. 공백이 든 실행 경로 앞에는 &를 씁니다."
    : '경로와 값을 셸에 맞게 안전하게 인용하세요.'

const descriptions = {
  bash: `작업 폴더에서 필요한 명령만 실행합니다. ${shell} 이동은 cd 대신 workdir, 파일 생성 전 부모 폴더와 경로를 확인하세요. 여러 줄 인수는 --text-file 또는 --body-file로 전합니다. 결과를 확인하세요. 시간 제한은 ms, 기본 120000입니다. 파일 읽기·검색·편집·생성은 전용 도구를 먼저 쓰세요. 명시적 요청 없이 커밋·수정·푸시·PR·설정 변경·훅 생략·강제 작업을 하지 마세요. 변경 전 상태·차이·이력을 확인하고 해당 파일만 담으며 비밀은 제외하세요. 실패하면 원인을 고치고 새 커밋을 만드세요.`,
  read: '절대 경로로 파일·폴더·이미지를 읽습니다. 텍스트는 줄 번호가 붙고 긴 줄은 잘립니다. offset은 첫 줄 번호(1부터), limit은 줄 수(기본 2000)입니다. 경로는 glob, 긴 글은 grep으로 찾으세요.',
  edit: '먼저 read로 읽으세요. 줄 번호와 뒤의 공백 한 칸을 빼고 들여쓰기를 그대로 살려 oldString을 newString으로 바꿉니다. 일치가 한 곳이 되도록 문맥을 넣고 전체 변경 요청에만 replaceAll을 쓰세요.',
  write:
    '파일 전체를 씁니다. 기존 파일은 덮어쓰므로 반드시 먼저 read로 읽고 부분 수정은 edit을 쓰세요. 필요한 파일만 만들고 요청 없는 문서나 이모지는 추가하지 마세요.',
  glob: '파일 이름 패턴(예: **/*.txt)으로 경로를 찾습니다. 기본은 현재 폴더입니다.',
  grep: '파일 내용을 정규식으로 찾아 경로와 줄 번호를 돌려줍니다. include는 파일 이름 패턴입니다.'
}

const sharedSchoolTools = new Set([
  'school_list',
  'school_search',
  'school_read',
  'school_inbox',
  'school_team',
  'school_history',
  'school_mail',
  'school_sort'
])

function folderOnly(name, workroom) {
  return (
    name.startsWith('school_') &&
    !sharedSchoolTools.has(name) &&
    (name !== 'school_move' || workroom)
  )
}

function group(name, workroom) {
  if (name.startsWith('jbtools_')) {
    return 2
  }
  return folderOnly(name, workroom) ? 1 : 0
}

// Only edit the advertised definitions. The bridge and workspace still check every call.
export function teacherTools(tools, chat, assistant, workroom) {
  const result = []
  const get = (tool) => (chat ? tool.function : tool)
  for (const tool of tools) {
    const definition = get(tool)
    const { name } = definition
    if (
      name === 'school_folder'
        ? !assistant || !workroom
        : assistant &&
          !(name === 'school_move' && scenes.sort && scenes.sortFolders) &&
          folderOnly(name, workroom)
    ) {
      continue
    }
    if (Object.hasOwn(descriptions, name)) {
      definition.description = descriptions[name]
    }
    if (name === 'school_mail' && !assistant) {
      const schema = chat ? definition.parameters : definition.input_schema
      if (schema?.properties) delete schema.properties.sources
    }
    if (name === 'school_mail' && (!assistant || !scenes.mailModels)) {
      const schema = chat ? definition.parameters : definition.input_schema
      if (schema?.properties) {
        delete schema.properties.model
        delete schema.properties.reason
      }
    }
    if (workroom && !assistant && name === 'school_move') {
      definition.description =
        '폴더봇은 name, folders(현재), destination(옮길 하위 폴더 이름 목록)을 사용하세요. 기존 파일은 덮지 않습니다.'
      const schema = chat ? definition.parameters : definition.input_schema
      if (schema?.properties) {
        delete schema.properties.choices
      }
    }
    result.push(tool)
  }
  return result.sort((a, b) => {
    const left = get(a).name
    const right = get(b).name
    return (
      group(left, workroom) - group(right, workroom) || (left < right ? -1 : left > right ? 1 : 0)
    )
  })
}

// The SDK may already mark two conversation blocks. Never move them or exceed four in total.
export function markTeacherPrefix(body, workroom) {
  let free = body.cache_control ? 3 : 4
  for (const message of body.messages) {
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.cache_control) {
          free--
        }
      }
    }
  }
  const tools = body.tools ?? []
  for (const tool of tools) {
    delete tool.cache_control
  }
  for (const block of body.system) {
    delete block.cache_control
  }
  const shared = tools.findLast((tool) => group(tool.name, workroom) === 0)
  for (const end of [body.system[1], body.system.at(-1), shared ?? body.system[0]]) {
    if (free > 0) {
      end.cache_control = { type: 'ephemeral' }
      free--
    }
  }
}
