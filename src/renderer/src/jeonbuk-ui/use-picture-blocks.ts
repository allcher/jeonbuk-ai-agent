import { useEffect, useState } from 'react'
import type { NativeChatBlock } from '#shared/native-chat/native-chat-types'
import { useNativeChatVisualOwner } from '@/lib/agent-session/tab-identity/native-chat-visual-owner'

type Picture = { sessionId: string; name: string; id: string; url: string }

export function usePictureBlocks(prose: NativeChatBlock[], words: string): NativeChatBlock[] {
  const sessionId = useNativeChatVisualOwner()?.sessionId
  const name =
    import.meta.env.RENDERER_VITE_JEONBUK === '1'
      ? / 폴더에 (수업 그림 \d\d-\d\d \d{4}(?: \([1-9]\d{0,3}\))?\.png)을 저장했어요\.$/.exec(
          words.trim()
        )?.[1]
      : undefined
  const [picture, setPicture] = useState<Picture>()
  useEffect(() => {
    if (!name || !sessionId) {
      return
    }
    let live = true
    let current: string | undefined
    let revision = 0
    const api = window.api.app
    const load = async () => {
      const requested = ++revision
      const result = await api
        .schoolPicture?.({ action: 'inline', sessionId, name })
        .catch(() => undefined)
      if (!live || requested !== revision) {
        return
      }
      const id = result?.showing
      const url = result?.image
      current = url ? id : undefined
      setPicture(
        id && url?.startsWith('data:image/png;base64,') ? { sessionId, name, id, url } : undefined
      )
    }
    const account = api.onSchoolAccount?.((state) => {
      if (!current && state.status === 'ready') {
        void load()
      }
    })
    const off = api.onSchoolPicture?.((next) => {
      if (current && !next.records.some((item) => item.id === current)) {
        void load()
      }
    })
    void load()
    return () => {
      live = false
      account?.()
      off?.()
    }
  }, [sessionId, name])
  if (!picture || picture.sessionId !== sessionId || picture.name !== name) {
    return prose
  }
  return [...prose, { type: 'image-ref', url: picture.url, alt: picture.name }]
}
