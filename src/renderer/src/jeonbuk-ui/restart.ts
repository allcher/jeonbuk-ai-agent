import type { NativeChatRestartStore } from '@/components/native-chat-recovery/offers/native-chat-restart-runtime-store'

/** Claim only this chat through the toast's own gate. A busy offer must not fall through to another send. */
export function resumeOfferedSchoolChat(store: NativeChatRestartStore, sessionId: string): boolean {
  if (store.getNativeChatRestartResuming().includes(sessionId)) {
    return true
  }
  const { candidates } = store.getNativeChatRestartOffer()
  if (!candidates.some((row) => row.sessionId === sessionId && row.surface !== 'terminal')) {
    return false
  }
  store.startNativeChatRestartContinue([sessionId])
  return true
}
