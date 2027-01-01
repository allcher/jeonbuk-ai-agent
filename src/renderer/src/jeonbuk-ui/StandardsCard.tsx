import { useEffect, useRef, useState } from 'react'
import scenes from '../../../shared/jeonbuk-scenes.json'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { SchoolQuestionCard } from './SchoolQuestionCard'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { jeonbukUI } from './mode'
import { messageOf } from './use-school-folders'

type Choice = {
  id: string
  folder: string
  subject: string
  band: string
  recommended: string
  items: { code: string; text: string; area: string; printedPages: string; notice: string }[]
}

function Choose({ choice, refresh }: { choice: Choice; refresh: () => void }) {
  const [count, setCount] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)
  const first = choice.items[0]
  async function answer(indices: number[]) {
    if (sending.current) {
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const reply = await window.api.app.schoolDesk?.({
        action: 'standardAnswer',
        id: choice.id,
        codes: indices.map((i) => choice.items[i].code)
      })
      if (!reply) {
        throw new Error('선택을 보내지 못했어요. 다시 골라 주세요.')
      }
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      sending.current = false
      setBusy(false)
      refresh()
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          void answer([])
        }
      }}
    >
      <DialogContent
        scrollable
        className="[&_[data-native-chat-question-recommended]]:bg-blue-500/15 [&_[data-native-chat-question-recommended]]:text-blue-800 dark:[&_[data-native-chat-question-recommended]]:text-blue-200"
        showCloseButton={false}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>평가할 성취기준을 골라 주세요</DialogTitle>
          <DialogDescription>
            {choice.subject} {choice.band} · {first.area} · {first.notice}
            <br />
            고시는 학년군으로 묶어요. 단원과 학년 배치는 교재에서 확인해 주세요.
          </DialogDescription>
        </DialogHeader>
        <SchoolQuestionCard
          submitLabel="평가 자료 만들기"
          prompt={{
            questions: [
              {
                question: '하나만 골라도 돼요. 필요하면 더 고르세요.',
                multiSelect: true,
                required: true,
                options: choice.items.map((item) => ({
                  label: `${item.code} · ${item.printedPages}${item.code === choice.recommended ? ' (Recommended)' : ''}`,
                  description: item.text
                }))
              }
            ]
          }}
          allowOther={false}
          requiresEveryAnswer
          draft={{
            selections: [[choice.items.findIndex((item) => item.code === choice.recommended)]],
            otherText: [''],
            onChange: (picks) => setCount(picks[0]?.length ?? 0)
          }}
          isSubmitting={busy}
          onAnswer={([selection]) => void answer(selection.indices)}
          onCancel={() => void answer([])}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {count
            ? `고른 성취기준 ${count}개로 ‘${choice.folder}’에 교사용 평가 자료와 학생용 활동지를 만들어요.`
            : '성취기준을 한 개 이상 골라 주세요.'}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function StandardsCard() {
  const [choice, setChoice] = useState<Choice>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!jeonbukUI || !scenes.standards) {
      return
    }
    let live = true
    let sequence = 0
    async function read() {
      const id = ++sequence
      try {
        const next: (SchoolDesk & { standardChoice?: Choice }) | undefined =
          await window.api.app.schoolDesk?.({ action: 'standardChoices' })
        if (live && id === sequence) {
          setChoice(next?.standardChoice)
        }
      } catch {
        if (live && id === sequence) {
          setChoice(undefined)
        }
      }
    }
    const off = window.api.app.onSchoolFilesChanged?.(() => void read())
    void read()
    return () => {
      live = false
      off?.()
    }
  }, [revision])
  return choice ? (
    <Choose key={choice.id} choice={choice} refresh={() => setRevision((n) => n + 1)} />
  ) : null
}
