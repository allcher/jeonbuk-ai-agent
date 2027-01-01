import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { answerEvent, requestTodoAnswer, type TodoAnswer } from './chat'
import { todoError } from './use-todos'

export function TodoAnswerBar({ open }: { open: () => void }) {
  const [answer, setAnswer] = useState<TodoAnswer>()
  useEffect(() => {
    function receive(event: Event) {
      if (event instanceof CustomEvent) {
        setAnswer(event.detail)
      }
    }
    window.addEventListener(answerEvent, receive)
    return () => window.removeEventListener(answerEvent, receive)
  }, [])
  if (!answer) {
    return null
  }
  const { session, question, reply } = answer
  const undo = reply.undoId
  return (
    <section
      className="scrollbar-sleek max-h-48 shrink-0 space-y-2 overflow-auto border-t bg-card p-3 text-sm text-card-foreground"
      aria-label="만능봇의 답"
    >
      <div className="flex items-center gap-2">
        <strong className="mr-auto">내 할 일 · 이 컴퓨터에서 처리</strong>
        {undo && (
          <Button
            variant="outline"
            size="xs"
            onClick={async () => {
              try {
                await window.api.app.todos?.({ action: 'undo', id: undo })
                setAnswer({ ...answer, reply: { text: '되돌렸어요.' } })
              } catch (error) {
                toast.error(todoError(error))
              }
            }}
          >
            되돌리기
          </Button>
        )}
        <Button variant="outline" size="xs" onClick={open}>
          목록 보기
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="답 닫기"
          onClick={() => setAnswer(undefined)}
        >
          <X />
        </Button>
      </div>
      <div role="status" className="whitespace-pre-wrap wrap-anywhere">
        {reply.text}
      </div>
      {reply.choices?.map((choice) => (
        <Button
          key={choice.id}
          variant="outline"
          className="mr-2 h-auto whitespace-normal"
          size="sm"
          onClick={() => requestTodoAnswer(session, question, choice)}
        >
          {choice.label}
        </Button>
      ))}
    </section>
  )
}
