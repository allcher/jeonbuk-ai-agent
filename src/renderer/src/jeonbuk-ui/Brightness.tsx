import { Moon, Sun } from 'lucide-react'
import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { resolvePaintedTheme } from '@/app-shell/appearance/terminal-app-theme'
import { AppearanceThemeControl } from '@/components/settings/appearance/themes/AppearanceThemeControl'
import { Button } from '@/components/ui/button'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export function Brightness({ settingsRow = false }: { settingsRow?: boolean }) {
  const settings = useAppStoreKey('settings')
  const dark = useDocumentDarkTheme()
  if (!settings) {
    return null
  }

  const applyTheme = (theme: typeof settings.theme) => {
    applyDocumentTheme(resolvePaintedTheme(settings, theme))
  }

  return settingsRow ? (
    <AppearanceThemeControl
      label="화면 밝기"
      settings={settings}
      updateSettings={appStoreActions.updateSettings}
      applyTheme={applyTheme}
    />
  ) : (
    <Button
      className="jb-brightness"
      size="sm"
      variant="ghost"
      onClick={() => {
        const theme = dark ? 'light' : 'dark'
        void appStoreActions.updateSettings({ theme })
        applyTheme(theme)
      }}
    >
      {dark ? <Sun /> : <Moon />}
      {dark ? '밝게' : '어둡게'}
    </Button>
  )
}
