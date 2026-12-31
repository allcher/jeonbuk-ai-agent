import { useState } from 'react'
import { Button } from '@/components/ui/button'

export function LessonButtons({ category, name }: { category: string; name: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function show(large: boolean) {
    if (busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      if (!window.api.app.openSchoolHtml) {
        throw new Error('수업 화면 기능을 사용할 수 없습니다.')
      }
      await window.api.app.openSchoolHtml(category, name, large)
    } catch {
      setError('선택한 작업 폴더 안에 이 HTML 파일이 있는지 확인해 주세요.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      <Button size="xs" variant="outline" disabled={busy} onClick={() => void show(false)}>
        미리보기
      </Button>
      <Button
        size="xs"
        variant="outline"
        disabled={busy}
        title="인쇄하려면 기본 브라우저에서 여세요. 기존 문서는 앱 미리보기의 보호가 적용되지 않습니다."
        onClick={() => void show(true)}
      >
        브라우저로 크게 열기
      </Button>
      {error && <span role="status">{error}</span>}
    </span>
  )
}
