import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { hiddenInOrca, type SchoolFeature } from '#shared/jeonbuk-visibility'

export const schoolDesktop = import.meta.env.RENDERER_VITE_JEONBUK === '1' && !isWebClientLocation()
export const schoolOrca = schoolDesktop && window.api?.app?.schoolMode === 'orca'
export const jeonbukUI = schoolDesktop && !schoolOrca

// 원본 모드의 화면은 그대로 두고, 선생님 화면에서만 바깥 연결이 드는 선택지를 뺀다.
export function hideTeacherConnectors(): boolean {
  return jeonbukUI && hiddenInOrca('connectors')
}

export function hideSchoolFeature(feature: SchoolFeature): boolean {
  return schoolDesktop && hiddenInOrca(feature)
}
