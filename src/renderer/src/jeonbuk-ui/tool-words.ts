const activities: Record<string, [string, string]> = {
  image: ['그림을 만들 준비를 하고 있어요', '그림 만들기'],
  read: ['자료를 읽고 있어요', '자료 읽기'],
  list: ['파일 목록을 보고 있어요', '파일 목록 보기'],
  inbox: ['정리할 파일을 살펴보고 있어요', '정리할 파일 확인'],
  search: ['자료를 찾고 있어요', '자료 찾기'],
  create: ['새 자료를 쓰고 있어요', '자료 쓰기'],
  replace: ['자료를 고치고 있어요', '자료 고치기'],
  hwpx: ['한글 문서를 쓰고 있어요', '한글 문서 쓰기'],
  quiz: ['퀴즈를 만들고 있어요', '퀴즈 만들기'],
  slides: ['발표 자료를 만들고 있어요', '발표 자료 만들기'],
  mkdir: ['폴더를 만들고 있어요', '새 폴더 생성'],
  move: ['파일을 정리하고 있어요', '파일 정리'],
  delete: ['파일을 지우고 있어요', '파일 지우기'],
  team: ['함께 일할 봇을 찾고 있어요', '봇 찾기'],
  history: ['함께 한 일을 확인하고 있어요', '작업 기록 확인'],
  mail: ['다른 봇에게 부탁하고 있어요', '봇끼리 쪽지 주고받기'],
  sort: ['파일을 어디에 둘지 고르고 있어요', '파일 정리'],
  standards: ['성취기준을 찾고 있어요', '성취기준 찾기'],
  assessment: ['평가 자료를 만들고 있어요', '평가 자료 만들기'],
  hwpx_edit: ['한글 문서를 고치고 있어요', '한글 문서 고치기'],
  hwpx_find: ['한글 문서에서 찾고 있어요', '한글 문서에서 찾기'],
  bash: ['명령을 실행하고 있어요', '명령 실행'],
  edit: ['자료를 고치고 있어요', '자료 고치기'],
  write: ['새 자료를 쓰고 있어요', '자료 쓰기'],
  glob: ['파일을 찾고 있어요', '파일 찾기'],
  grep: ['자료를 찾고 있어요', '자료 찾기']
}

/** 도구 이름을 하는 일로 말한다. */
export function toolActivityWords(tool: string, running: boolean): string {
  const name = tool.replace(/^.*\bschool_/, '').toLowerCase()
  const pair = Object.hasOwn(activities, name)
    ? activities[name]
    : ['자료를 살펴보고 있어요', '자료 확인']
  return pair[running ? 0 : 1]
}

export function schoolToolWords(running?: string, latest?: string | null) {
  if (import.meta.env.RENDERER_VITE_JEONBUK !== '1') {
    return
  }
  const name = /\bschool_(\w+)/.exec(running ?? latest ?? '')?.[1]
  if (!name) {
    return
  }
  return {
    ownWords: toolActivityWords(name, Boolean(running)),
    callLabel: null,
    callCommand: null,
    clock: false
  }
}
