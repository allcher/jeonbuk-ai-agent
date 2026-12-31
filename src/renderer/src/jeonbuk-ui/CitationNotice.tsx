import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { citesPages } from './citation-text'
import { jeonbukUI } from './mode'

export function CitationNotice({ text }: { text: string }) {
  if (!jeonbukUI || !citesPages(text)) {
    return null
  }
  return <Verification key={text} text={text} />
}

function Verification({ text }: { text: string }) {
  const [ok, done] = useState<boolean>()
  useEffect(() => {
    let active = true
    const req = window.api.app.schoolDesk?.({ action: 'verifyCitations', text })
    void req
      ?.then((value) => {
        if (active) {
          done(value.verified === true)
        }
      })
      .catch(() => {
        if (active) {
          done(false)
        }
      })
    return () => {
      active = false
    }
  }, [text])
  if (ok) {
    return null
  }
  return (
    <p role="status" className="jb-warning mt-2 flex items-center gap-2 text-sm">
      <TriangleAlert aria-hidden className="size-4 shrink-0" />
      {ok === false
        ? '쪽을 확인하지 못했어요. 파일에서 해당 쪽과 숫자를 다시 확인해 주세요.'
        : '인용한 쪽을 대조하고 있습니다.'}
    </p>
  )
}
