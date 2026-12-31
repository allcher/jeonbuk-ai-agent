import { schoolBrand } from '../jeonbuk/desktop-brand'
import { translateMain } from '../i18n/main-i18n'

export function labeledAppMenuRole(
  role: Electron.MenuItemConstructorOptions['role'],
  key: string,
  fallback: string
): Electron.MenuItemConstructorOptions {
  const label = translateMain(key, fallback)
  return { role, label: schoolBrand ? label.replace(/\bOrca\b/g, schoolBrand.name) : label }
}
