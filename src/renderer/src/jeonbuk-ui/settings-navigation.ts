import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import type { SchoolFeature } from '#shared/jeonbuk-visibility'
import type { KeybindingActionId } from '#shared/keybindings/types'
import { hideSchoolFeature, schoolDesktop, jeonbukUI } from './mode'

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
