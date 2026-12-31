import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { hiddenInOrca, type SchoolFeature } from '#shared/jeonbuk-visibility'

export const schoolDesktop = import.meta.env.RENDERER_VITE_JEONBUK === '1' && !isWebClientLocation()
export const schoolOrca = schoolDesktop && window.api?.app?.schoolMode === 'orca'
export const jeonbukUI = schoolDesktop && !schoolOrca

export function hideSchoolFeature(feature: SchoolFeature): boolean {
  return schoolDesktop && hiddenInOrca(feature)
}
