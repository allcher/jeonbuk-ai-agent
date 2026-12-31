import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import type { SchoolRow } from '#shared/jeonbuk-folders'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { school, messageOf } from './use-school-folders'

export function FolderIntroduction({ row }: { row?: SchoolRow }) {
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  if (!row) {
    return null
  }
  const { id, name } = row
  async function edit(value?: string) {
    setBusy(true)
    try {
      const result = await school({ action: 'introduction', id, value })
      setDraft(result.introduction)
    } catch (error) {
      toast.error(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  if (draft === undefined) {
    return (
      <Button
        type="button"
        className="absolute right-6 top-1"
        size="icon-xs"
        variant="ghost"
        title="맡은 일 고치기"
        aria-label={`${name}봇 소개 고치기`}
        disabled={busy}
        onClick={() => void edit()}
      >
        <Pencil />
      </Button>
    )
  }
  return (
    <div className="grid gap-2 rounded-md border p-2 text-xs">
      <label>
        {name}봇 소개 · {Array.from(draft).length}/300
        <Textarea
          value={draft}
          rows={4}
          disabled={busy}
          onChange={(event) => setDraft(Array.from(event.target.value).slice(0, 300).join(''))}
        />
      </label>
      <p>비서와 이 봇이 읽습니다. 학생 정보는 적지 마세요.</p>
      <div className="flex flex-wrap gap-1">
        <Button size="xs" variant="outline" disabled={busy} onClick={() => void edit('')}>
          자동 소개로
        </Button>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => setDraft(undefined)}>
          취소
        </Button>
        <Button size="xs" disabled={busy || !draft.trim()} onClick={() => void edit(draft)}>
          저장
        </Button>
      </div>
    </div>
  )
}
