import { getSystemLanguageDetection } from './system-language'
import product from '../../shared/jeonbuk-product.json'
import type { i18n as I18nInstance } from 'i18next'

import { createOrcaI18n } from '../../shared/i18n/orca-i18n-instance'
import {
  DEFAULT_UI_LOCALE,
  resolveUiLocale,
  type SupportedUiLocale
} from '../../shared/i18n/ui-locale'
import { UI_LANGUAGE_SYSTEM, type UiLanguage } from '../../shared/i18n/ui-language'

let languageGeneration = 0

// English uses caller fallbacks; load only the selected non-English catalog after startup.
const LAZY_LOCALE_LOADERS: Record<
  Exclude<SupportedUiLocale, 'en'>,
  () => Promise<{ default: Record<string, unknown> }>
> = {
  de: () => import('../../renderer/src/i18n/locales/de.json'),
  es: () => import('../../renderer/src/i18n/locales/es.json'),
  fr: () => import('../../renderer/src/i18n/locales/fr.json'),
  ja: () => import('../../renderer/src/i18n/locales/ja.json'),
  ko: () => import('../../renderer/src/i18n/locales/ko.json'),
  pt: () => import('../../renderer/src/i18n/locales/pt.json'),
  ru: () => import('../../renderer/src/i18n/locales/ru.json'),
  tr: () => import('../../renderer/src/i18n/locales/tr.json'),
  zh: () => import('../../renderer/src/i18n/locales/zh.json'),
  'zh-Hant': () => import('../../renderer/src/i18n/locales/zh-Hant.json')
}
const LAZY_LOCALE_LOADER_MAP = new Map<string, () => Promise<{ default: Record<string, unknown> }>>(
  Object.entries(LAZY_LOCALE_LOADERS)
)

export const desktopAppName = process.env.JEONBUK_DESKTOP === '1' ? product.name : 'Orca'

// Rename built-in templates before interpolation so paths, window titles and history stay verbatim.
const desktopCopy =
  /^(menu|tray|notifications|rendererRecovery|startupFailure|installedBundleReplaced|quitAndStopAllSessions|profileState)(\.|$)/
function appText(text: string): string {
  return text.replace(/\bOrca\b(?! Mobile| Cloud| 모바일| 클라우드)/g, desktopAppName)
}
function localizeDesktop(catalog: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const copy = { ...catalog }
  for (const [key, value] of Object.entries(catalog)) {
    if (!prefix && !desktopCopy.test(key)) {
      continue
    }
    if (typeof value === 'string') {
      copy[key] = appText(value)
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      copy[key] = localizeDesktop(value as Record<string, unknown>, key)
    }
  }
  return copy
}

// Initializes synchronously, so startup dialogs can translate before settings load.
const orcaI18n = createOrcaI18n({
  loadCatalog: (language) =>
    LAZY_LOCALE_LOADER_MAP.get(language)?.().then((mod) =>
      desktopAppName === 'Orca' ? mod.default : localizeDesktop(mod.default)
    ),
  englishResources: {}
})

export const mainI18n: I18nInstance = orcaI18n.i18n
export const translateMain: typeof orcaI18n.translate =
  desktopAppName === 'Orca'
    ? orcaI18n.translate
    : (key, fallback, options) =>
        orcaI18n.translate(key, desktopCopy.test(key) ? appText(fallback) : fallback, options)
export const setMainPluginLanguagePacks = orcaI18n.setPluginLanguagePacks

export function getMainSystemLocale(): string {
  return getSystemLanguageDetection()?.locale ?? DEFAULT_UI_LOCALE
}

export async function setMainUiLanguage(language: UiLanguage): Promise<string> {
  const request = ++languageGeneration
  const locale = orcaI18n.resolveResourceLanguage(
    resolveUiLocale(
      language,
      language === UI_LANGUAGE_SYSTEM ? getMainSystemLocale() : DEFAULT_UI_LOCALE
    )
  )
  if (mainI18n.language !== locale) {
    await mainI18n.loadLanguages(locale)
    if (request !== languageGeneration) {
      return mainI18n.language
    }
    await mainI18n.changeLanguage(locale)
  }
  return locale
}

/** Startup failures can show dialogs before settings load; use the system language until then. */
export async function prepareEarlyMainUiLanguage(): Promise<void> {
  if (languageGeneration > 0) {
    return
  }
  try {
    await setMainUiLanguage(UI_LANGUAGE_SYSTEM)
  } catch (error) {
    console.warn('[i18n] Could not localize early startup dialogs:', error)
  }
}
