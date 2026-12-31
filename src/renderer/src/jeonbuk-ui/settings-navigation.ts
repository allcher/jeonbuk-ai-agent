import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import type { SchoolFeature } from '#shared/jeonbuk-visibility'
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

export function hiddenSettingsPane(id: string): boolean {
  if (jeonbukUI && ['mobile-emulator', 'tasks', 'git', 'git-review'].includes(id)) {
    return true
  }
  const feature = sections.get(id)
  return !!feature && hideSchoolFeature(feature)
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
