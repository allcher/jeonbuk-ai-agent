export type SchoolFeature =
  | 'otherAgents'
  | 'providerAccounts'
  | 'agentUpdates'
  | 'orcaAccount'
  | 'cloud'
  | 'sharing'
  | 'feedback'
  | 'star'
  | 'mobile'
  | 'remote'
  | 'wsl'
  | 'connectors'
  | 'telemetry'
  | 'updates'
  | 'onboarding'

// 한 항목을 빼면 원본 화면에서 그 기능의 진입점이 다시 보인다.
const hidden = new Set<SchoolFeature>([
  'otherAgents',
  'providerAccounts',
  'agentUpdates',
  'orcaAccount',
  'cloud',
  'sharing',
  'feedback',
  'star',
  'mobile',
  'remote',
  'wsl',
  'connectors',
  'telemetry',
  'updates',
  'onboarding'
])

export function hiddenInOrca(feature: SchoolFeature): boolean {
  return hidden.has(feature)
}
