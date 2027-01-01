import { jeonbukUI } from './mode'
const startFailed =
  '대화를 시작하지 못했습니다. 아래쪽 전북AI 계정에서 키를 확인한 뒤 다시 시도해 주세요.'

export function setupMessage(detail: string): string {
  return jeonbukUI &&
    /^Orca couldn['’]t prepare .+ to start on the computer running this chat\./.test(detail)
    ? startFailed
    : detail
}

export const teacherMessage: Record<string, string> | null = jeonbukUI
  ? {
      'auto.components.settings.AppearancePane.7d26ccabe8': '어둡게',
      'auto.components.settings.AppearancePane.fd89b5487c': '밝게',
      'auto.components.settings.AppearancePane.fb0e0b4453': '컴퓨터 설정',
      'components.native-chat.composer.placeholder':
        '할 일을 적어 주세요. 작업 폴더의 파일 이름을 쓰면 됩니다.',
      'bots.chat.mentionPlaceholder': '할 일을 적어 주세요. 작업 폴더의 파일 이름을 쓰면 됩니다.',
      'bots.chat.emptySubtitle': '맡길 일을 아래 입력 칸에 적어 주세요.',
      'bots.chats.home': '기본 대화',
      'bots.newChatWithAgent': '새 채팅',
      'components.native-chat.status.waitingFor': '답을 준비하고 있어요…',
      'components.native-chat.status.sendingTo': '보내고 있어요…',
      'agentPicker.searchAllModelsAndAgentsEllipsis': '모델 찾기',
      'agentPicker.searchAllModelsAndAgents': '모델 찾기',
      'components.native-chat.agentMessage.row.handedOff': '부탁한 봇',
      'components.native-chat.agentMessage.kind.handedOff': '부탁',
      'components.native-chat.agentMessage.event.handedOff': '부탁했어요',
      'components.native-chat.botRequest.handedTo': '부탁한 봇',
      'components.native-chat.failureWords.launchPreparationFailed': startFailed,
      'auto.components.worktree.creation.WorktreeSetupSteps.startAgent': '대화 준비',
      'bots.firstScreen.failed': '봇을 시작하려면 확인이 필요합니다.',
      'settings.bots.tools.title': '연결한 도구',
      'settings.bots.tools.add': '도구 더하기',
      'settings.bots.tools.hostMcp': '함께 쓰는 MCP 서버',
      'settings.mcpServers.found.moveAll': '모두 가져오기',
      'bots.apps.line.airtable': '표 자료 읽기와 수정',
      'bots.apps.line.zapier': '여러 서비스 연결',
      'bots.apps.line.granola': '회의 기록 찾기',
      'bots.apps.line.clickup': '할 일과 문서 관리',
      'bots.apps.line.notion': '페이지 찾기와 쓰기',
      'bots.apps.line.todoist': '할 일 보기와 추가',
      'settings.bots.tools.details.checkAgain': '다시 확인',
      'settings.bots.tools.details.authHint':
        '로그인이 필요한 도구는 서버 확인 후 로그인 단추가 표시됩니다.',
      'settings.bots.tools.details.commandWarning':
        '이 봇의 폴더에서 명령이 실행됩니다. 저장 시에도 확인을 위해 실행할 수 있으므로 신뢰하는 프로그램만 추가하세요.',
      'settings.bots.tools.details.urlMode': '주소로 연결',
      'settings.bots.tools.details.serverName': '도구 이름',
      'settings.bots.tools.details.url': '서버 주소',
      'settings.bots.tools.details.addArg': '인수 추가',
      'settings.bots.tools.details.editTitle': '도구 고치기'
    }
  : null
