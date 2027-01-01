import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import scenes from '../../../shared/jeonbuk-scenes.json'
import type { SchoolFeature } from '#shared/jeonbuk-visibility'
import type { KeybindingActionId } from '#shared/keybindings/types'
import { hideSchoolFeature, schoolDesktop, jeonbukUI } from './mode'

export const simpleSettings = jeonbukUI && scenes.simpleSettings
export const schoolSettingsDescriptions = {
  appearance: '밝게와 어둡게, 글자 크기를 바꿉니다.',
  notifications: '봇이 일을 마치거나 허락을 기다릴 때 알려 줍니다.'
}
const teacherPages = new Map([
  ['general', ['전북AI 키', '키 바꾸기', '연결 끊기', '키 받는 법', '전북AI 연결하기']],
  ['appearance', ['화면 모양과 글씨', '밝게', '어둡게', '컴퓨터 설정', '확대', '축소', '글꼴']],
  [
    'notifications',
    ['알림', '일이 끝났을 때', '허락이나 답이 필요할 때', '보고 있는 대화 알림 끄기', '알림 시험']
  ],
  ['bots', ['봇별 설정', '이름', '모델', '대신 승인', '알림']]
])

const sections = new Map<string, SchoolFeature>([
  ['accounts', 'providerAccounts'],
  ['stats', 'providerAccounts'],
  ['orca-account', 'orcaAccount'],
  ['setup-guide', 'onboarding'],
  ['ssh', 'remote'],
  ['servers', 'remote'],
  ['mobile', 'mobile'],
  ['update-available', 'updates'],
  ['shared-links', 'sharing'],
  ['share-skills', 'sharing'],
  ['artifacts', 'sharing'],
  ['integrations', 'connectors'],
  ['linear', 'connectors']
])

// 받아쓰기(voice)는 고르기에 따라 소리나 글이 바깥 회사로 나갈 수 있어 선생님 화면에서 뺀다.
const teacherHiddenPanes = new Set([
  'mobile-emulator',
  'tasks',
  'git',
  'git-review',
  'session-history',
  'plugins',
  'computer-use',
  'voice'
])

export function hiddenSettingsPane(id: string): boolean {
  if (
    simpleSettings &&
    id &&
    !id.startsWith('bot-') &&
    !teacherPages.has(id) &&
    id !== 'update-available'
  ) {
    return true
  }
  if (jeonbukUI && teacherHiddenPanes.has(id)) {
    return true
  }
  const feature = sections.get(id)
  return !!feature && hideSchoolFeature(feature)
}

export function hiddenShortcut(id: KeybindingActionId): boolean {
  return (
    (id === 'view.plugins' && hiddenSettingsPane('plugins')) ||
    (id === 'voice.dictation' && hiddenSettingsPane('voice'))
  )
}

// Settings search and the jump palette both index entries outside the rendered pane.
const settingsTerms: [SchoolFeature, RegExp][] = [
  ['remote', /\bssh\b|remote (hosts?|servers?)|원격 (호스트|서버)/i],
  ['wsl', /\bwsl\b|리눅스용 Windows 하위/i],
  ['mobile', /Orca Mobile|모바일 페어링|휴대폰 (연결|페어링|제거)|remove phone/i],
  ['updates', /Orca (?:updates?|version)|업데이트 (?:채널|확인|지연)|업데이트 자동|자동 업데이트/i],
  ['agentUpdates', /(?:cli|에이전트).*(?:update|업데이트)/i],
  ['otherAgents', /\b(?:Claude|Codex|Antigravity)\b|클로드|코덱스/i],
  ['cloud', /Orca Cloud|클라우드 (?:VM|가상)/i],
  [
    'connectors',
    /Composio|슬랙|텔레그램|디스코드|웹훅|\b(?:Slack|Telegram|Discord|Feishu|iMessage|Webhooks?)\b/i
  ],
  ['sharing', /share as artifact|share skills|스킬 공유|아티팩트 (공유|삭제)|delete artifact/i]
]

export function schoolSettingsNavigation(rows: SettingsNavSection[]): SettingsNavSection[] {
  if (!schoolDesktop) {
    return rows
  }
  if (simpleSettings) {
    return rows
      .filter((row) => !hiddenSettingsPane(row.id))
      .map((row) => {
        const labels = teacherPages.get(row.id)
        if (!labels && !row.id.startsWith('bot-')) {
          return row
        }
        return {
          ...row,
          description:
            row.id === 'appearance' || row.id === 'notifications'
              ? schoolSettingsDescriptions[row.id]
              : (labels?.[0] ?? '이름, 모델, 허락과 알림'),
          searchKeywords: [],
          searchEntries: (labels ?? [row.title]).map((title) => ({ title }))
        }
      })
  }
  return rows
    .filter((row) => !hiddenSettingsPane(row.id))
    .map((row) => ({
      ...row,
      searchEntries: row.searchEntries.filter(
        (entry) =>
          !hiddenSettingsPane(entry.targetSectionId ?? '') &&
          !settingsTerms.some(
            ([key, pattern]) => hideSchoolFeature(key) && pattern.test(entry.title)
          )
      )
    }))
}
