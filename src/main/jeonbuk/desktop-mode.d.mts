import type { App } from 'electron'
import type { SchoolMode } from '#shared/jeonbuk'

export function readSchoolMode(profile: string): SchoolMode
export function desktopPath(
  first: Iterable<string>,
  inherited: string | undefined,
  mode: SchoolMode
): string
export function configureSchoolNetwork(app: App, mode: SchoolMode): void
