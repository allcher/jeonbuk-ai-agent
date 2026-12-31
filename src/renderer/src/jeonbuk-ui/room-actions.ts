import { appStoreActions } from '@/store/actions'

export type RoomAction = 'assistant' | 'create'
export const roomActionEvent = 'school-room-action'

export function requestRoomAction(action: RoomAction) {
  appStoreActions.setSidebarOpen(true)
  window.requestAnimationFrame(() =>
    window.dispatchEvent(new CustomEvent(roomActionEvent, { detail: action }))
  )
}
