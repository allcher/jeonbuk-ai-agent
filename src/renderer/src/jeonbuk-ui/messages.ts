import { jeonbukUI } from './mode'
import type { ResumeToastView } from '@/components/native-chat-recovery/toast/native-chat-resume-toast-view'
import product from '../../../shared/jeonbuk-product.json'
const startFailed =
  '대화를 시작하지 못했습니다. 아래쪽 계정 단추에서 키를 확인한 뒤 다시 시도해 주세요.'

export function setupMessage(detail: string): string {
  return jeonbukUI &&
    /^Orca couldn['’]t prepare .+ to start on the computer running this chat\./.test(detail)
    ? startFailed
    : detail
}

export function schoolResumeHeadline({ phase, counts }: ResumeToastView, name?: string): string {
  const subject = (count: number) =>
    name ? `${name.endsWith('봇') ? name : `${name} 봇`}이` : `봇 ${count}개가`
  if (phase === 'resuming') {
    return `${subject(counts.resuming)} 일을 이어 갈 준비를 하고 있습니다`
  }
  if (counts.failed) {
    return `${subject(counts.failed)} 일을 이어 가지 못했습니다`
  }
  if (counts.needsYou) {
    return counts.waitingApproval === counts.needsYou
      ? `${subject(counts.waitingApproval)} 허락을 기다립니다`
      : `봇 ${counts.needsYou}개의 대화를 확인해 주세요`
  }
  return `${subject(counts.resumed)} 이어서 합니다`
}

export const teacherMessage: Record<string, string> | null = jeonbukUI
  ? {
      'app.recoverableError.rootTitle': `${product.name} 화면에 오류가 발생했습니다.`,
      'app.recoverableError.rootDescription': `화면을 다시 불러오세요. 문제가 계속되면 ${product.name}를 다시 시작하세요.`,
      'statusBar.attention.orca': product.name,
      'auto.components.NativeChatResumeToast.stopped': '봇이 하던 일이 끊겼습니다. 이어서 할까요?',
      'auto.components.NativeChatResumeToast.resume': '이어서 하기',
      'components.native-chat.interruptedContinue.continue': '이어서 하기',
      'auto.components.NativeChatResumeToast.dismissAll': '그만두기',
      'auto.components.NativeChatResumeToast.listLabel': '봇 목록',
      'auto.components.NativeChatResumeToast.retry': '다시 하기',
      'auto.components.NativeChatResumeFailureGuidance.fallbackShort': '일을 이어 가지 못했습니다.',
      'auto.components.NativeChatResumeFailureGuidance.unconfirmedShort':
        '일을 이어 가는지 확인하지 못했습니다.',
      'auto.components.NativeChatResumeFailureGuidance.ownershipUnknownShort':
        '아직 일을 이어 갈 준비가 되지 않았습니다.',
      'auto.components.NativeChatResumeFailureGuidance.dispatchRejectedShort':
        '봇이 이어서 하라는 부탁을 받지 않았습니다.',
      'auto.components.NativeChatResumeFailureGuidance.mayStillRunShort':
        '봇이 아직 일하고 있을 수 있습니다.',
      'auto.components.NativeChatResumeFailureGuidance.notInstalledShort':
        '봇이 설치되어 있지 않습니다.',
      'auto.components.NativeChatResumeFailureGuidance.startFailedShort':
        '봇을 시작하지 못했습니다.',
      'auto.components.NativeChatResumeFailureGuidance.commandNotRunnableShort':
        '설정한 명령으로 봇을 시작하지 못했습니다.',
      'components.native-chat.notices.orcaStopUpdate': '업데이트하느라 프로그램을 다시 켰습니다.',
      'components.native-chat.notices.orcaStopQuit': '봇이 일하는 중에 프로그램이 꺼졌습니다.',
      'components.native-chat.notices.orcaStopCrash':
        '봇이 일하는 중에 프로그램이 갑자기 멈췄습니다.',
      'components.native-chat.notices.orcaStopRemote':
        '봇이 일하는 중에 다른 컴퓨터의 프로그램이 멈췄습니다.',
      'components.native-chat.notices.orcaStopReboot': '봇이 일하는 중에 컴퓨터가 다시 켜졌습니다.',
      'components.native-chat.notices.orcaStopRebootUnnamed':
        '봇이 일하는 중에 다른 컴퓨터가 다시 켜졌습니다.',
      'components.native-chat.notices.restartContinued':
        '프로그램을 다시 켠 뒤 봇에게 이어서 하라고 했습니다.',
      'components.native-chat.notices.restartContinueRefused':
        '프로그램을 다시 켠 뒤 봇이 일을 이어 가지 못했습니다. 이어서 하려면 말을 걸어 주세요.',
      'components.native-chat.notices.restartContinueUnconfirmed':
        '프로그램을 다시 켠 뒤 봇에게 이어서 하라고 했지만 시작했는지 확인하지 못했습니다. 다시 부탁하기 전에 마지막 답을 확인해 주세요.',
      'components.native-chat.notices.restartNotConnected':
        '프로그램을 다시 켠 뒤 대화에 연결하지 못해 봇에게 이어서 하라고 하지 않았습니다.',
      'auto.components.NativeChatResumeFailureGuidance.unsupportedShort':
        '이 봇은 일을 자동으로 이어 갈 수 없습니다.',
      'components.native-chat.failureWords.writeFailed': '봇에게 말을 전하지 못했습니다.',
      'components.native-chat.failureWords.hostRestarted':
        '봇에게 말을 전하기 전에 프로그램이 다시 켜졌습니다.',
      'components.native-chat.failureWords.hostFault':
        '프로그램에 문제가 생겨 일을 끝내지 못했습니다.',
      'components.native-chat.failureWords.hostFaultTryAgain':
        '프로그램에 문제가 생겨 일을 끝내지 못했습니다. 다시 시도해 주세요.',
      'components.native-chat.failureWords.hostStopped':
        '봇이 준비를 마치지 못해 프로그램이 봇을 멈췄습니다.',
      'components.native-chat.writeNotice.hostReconciling':
        '프로그램을 다시 켠 뒤 이 대화를 확인하고 있습니다.',
      'auto.components.settings.AppearancePane.7d26ccabe8': '어둡게',
      'auto.components.settings.AppearancePane.fd89b5487c': '밝게',
      'auto.components.settings.AppearancePane.fb0e0b4453': '컴퓨터 설정',
      'auto.components.settings.AppearancePane.932ff1fbff': '화면 모양',
      'auto.components.settings.AppearancePane.173edfb768': '화면 크기',
      'auto.components.settings.AppearancePane.657a7230a2': '화면 글꼴',
      'auto.components.settings.AppearancePane.ef89200c1f': '단축키로도 크기를 바꿀 수 있습니다.',
      'auto.components.settings.NotificationsPane.0acae1066d': '일이 끝났을 때',
      'auto.components.settings.NotificationsPane.55f901a59b':
        '봇이 부탁한 일을 마치면 알려 줍니다.',
      'auto.components.settings.NotificationsPane.05f5c5ab50': '허락이나 답이 필요할 때',
      'auto.components.settings.NotificationsPane.e1b1724793':
        '봇이 허락이나 답을 기다리면 알려 줍니다.',
      'auto.components.settings.NotificationsPane.badd7ed4cf': '보고 있는 대화 알림 끄기',
      'auto.components.settings.NotificationsPane.2772d2f257':
        '지금 보고 있는 대화에서는 알림을 보내지 않습니다.',
      'auto.components.settings.NotificationsPane.f5b0498e1f': '알림 시험',
      'settings.bots.agent': '모델과 허락',
      'bots.settingsView.agent': '모델',
      'settings.bots.agentModelDescription': '바꾸면 다음에 말을 걸 때부터 적용됩니다.',
      'settings.bots.permissions': '허락',
      'settings.bots.permissionsDescription': '새 대화와 이어 쓰는 대화에 적용됩니다.',
      'components.native-chat.composer.placeholder':
        '할 일을 적어 주세요. 작업 폴더의 파일 이름을 쓰면 됩니다.',
      'components.native-chat.composer.permissionAsk': '대신 승인',
      'components.native-chat.composer.permissionAskSharedDescription':
        '읽기와 새 파일 만들기는 바로 하고, 지우기나 여러 파일 바꾸기, 작업실 밖 접근, 설치와 전송은 먼저 묻습니다.',
      'components.native-chat.composer.permissionFullAccessSharedDescription':
        '일반 요청은 자동으로 허락해도 파일 지우기 등 교사용 확인은 그대로 묻습니다.',
      'bots.chat.mentionPlaceholder': '할 일을 적어 주세요. 작업 폴더의 파일 이름을 쓰면 됩니다.',
      'bots.chat.emptySubtitle': '맡길 일을 아래 입력 칸에 적어 주세요.',
      'bots.chats.home': '기본 대화',
      'bots.templates.category.personal': '만능봇',
      'bots.folders.create': '할일 추가하기',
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
