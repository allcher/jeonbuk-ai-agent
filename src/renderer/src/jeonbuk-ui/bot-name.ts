import { jeonbukUI } from './mode'

// Workroom switches reserve a name with a colon, which a folder name cannot contain.
export function archivedSchoolBot(name: string): boolean {
  return jeonbukUI && name.startsWith('보관:')
}

export function schoolBotName(current: string, saved?: string | null): string {
  if (!jeonbukUI) {
    return current
  }
  for (const name of [current, saved]) {
    if (
      name?.trim() &&
      !archivedSchoolBot(name) &&
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(name)
    ) {
      return name
    }
  }
  return '지금은 없는 봇'
}
