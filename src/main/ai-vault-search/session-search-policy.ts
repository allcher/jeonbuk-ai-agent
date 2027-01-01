import {
  DEFAULT_AI_VAULT_SEARCH_SETTINGS,
  resolveAiVaultSearchSettings,
  type AiVaultSearchSettings
} from '#shared/ai-vault/search/ai-vault-search-settings'
import { isTeacherMode } from '../jeonbuk/mode'
import type { GlobalSettings } from '#shared/settings/global-settings-types'

// Read settings at each lazy spawn or respawn so children receive current consent.
let readSettings: (() => AiVaultSearchSettings) | null = null

export function installSessionSearchPolicySource(
  source: (() => Pick<GlobalSettings, 'aiVaultSearch'>) | null
): void {
  readSettings = source ? () => resolveAiVaultSearchSettings(source()) : null
}

export function sessionSearchPolicy(): AiVaultSearchSettings {
  // The index holds every program's conversations, so teacher mode never builds or reads it.
  if (isTeacherMode()) {
    return DEFAULT_AI_VAULT_SEARCH_SETTINGS
  }
  return readSettings?.() ?? DEFAULT_AI_VAULT_SEARCH_SETTINGS
}
