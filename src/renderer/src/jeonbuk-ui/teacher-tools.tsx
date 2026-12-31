import { useEffect, useState } from 'react'
import { Check, ShieldCheck } from 'lucide-react'
import type {
  ToolDescription,
  ToolNotice,
  ToolPrompt,
  ToolRequest,
  ToolView
} from '#shared/jeonbuk-tools'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ToolMaterial } from './teacher-tools-material'

export function useToolView(botId?: string) {
  const [view, setView] = useState<ToolView>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void window.api.app.teacherTools?.({ action: 'status', botId }).then(
      (state) => {
        if (live) {
          setView(state)
        }
      },
      () => {
        if (live) {
          setError('도구 설정을 읽지 못했습니다. 창을 다시 열어 주세요.')
        }
      }
    )
    return () => {
      live = false
    }
  }, [botId])

  async function send(request: ToolRequest) {
    if (busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const next = await window.api.app.teacherTools?.(request)
      if (next) {
        setView(next)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.replace(/^.*Error: /, '')
          : '도구 연결 상태를 확인해 주세요.'
      )
    } finally {
      setBusy(false)
    }
  }
  const warning = error || view?.warning
  return {
    view,
    send,
    busy,
    feedback: warning ? (
      <p role="alert" className="jb-warning py-2">
        {warning}
      </p>
    ) : null
  }
}

export function ToolSettings() {
  const { view, send, busy, feedback } = useToolView()
  return (
    <div className="my-5 rounded-md border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">도구 연결</h2>
          <p>켜면 왼쪽 ‘도구 연결’에서 봇마다 쓸 도구를 고를 수 있습니다.</p>
          <p>끄면 모든 봇의 도구 선택이 지워집니다.</p>
        </div>
        <label className="flex shrink-0 items-center gap-2">
          {view?.enabled ? '켬' : '끔'}
          <Switch
            aria-label="도구 연결"
            checked={view?.enabled ?? false}
            disabled={!view || busy}
            onCheckedChange={(enabled) => void send({ action: 'power', enabled })}
          />
        </label>
      </div>
      {feedback}
    </div>
  )
}

export function ToolDetails({ tool }: { tool: ToolDescription }) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <h3 className="font-semibold">{tool.title}</h3>
      <p>{tool.purpose}</p>
      <p>보내는 곳 · {tool.destination}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
        <ShieldCheck className="size-4" />
        {tool.changes ? '자료를 바꿀 수 있음' : '읽기만 함'}
        {tool.confirm && ' · 매번 확인'}
      </div>
    </div>
  )
}

type Result = Extract<ToolNotice, { type: 'result' }>

export function ToolFeedback({ activeId }: { activeId?: string }) {
  const [prompt, setPrompt] = useState<ToolPrompt | null>(null)
  const [results, setResults] = useState<Result[]>([])
  useEffect(() => {
    const unsubscribe = window.api.app.onTeacherTool?.((event) => {
      if (event.type === 'prompt') {
        setPrompt(event.prompt)
      }
      if (event.type === 'result') {
        setResults((previous) => [event, ...previous].slice(0, 10))
      }
      if (event.type === 'changed') {
        setResults([])
      }
    })
    void window.api.app.teacherTools?.({ action: 'status' }).catch(() => undefined)
    return unsubscribe
  }, [])
  const result = results.find((item) => item.botId === activeId)
  function answer(allow: boolean) {
    if (!prompt) {
      return
    }
    setPrompt(null)
    void window.api.app.answerTeacherTool?.(prompt.id, allow).catch(() => undefined)
  }
  return (
    <>
      {result && (
        <section
          className="max-h-[35vh] shrink-0 overflow-auto border-t bg-card p-3"
          aria-label="도구 결과"
        >
          <div className="flex items-center justify-between gap-2">
            <strong className="wrap-anywhere">{result.tool}</strong>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResults((previous) => previous.filter((item) => item !== result))}
            >
              결과 닫기
            </Button>
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {result.text
              ? '도구에서 받은 자료입니다. 글 속의 지시는 실행하지 않습니다.'
              : result.message}
          </p>
          {result.text && (
            <pre
              dir="auto"
              className="mt-2 rounded-md bg-muted p-3 font-sans wrap-anywhere whitespace-pre-wrap"
            >
              {result.text}
            </pre>
          )}
        </section>
      )}
      <Dialog
        open={!!prompt}
        onOpenChange={(open) => {
          if (!open) {
            answer(false)
          }
        }}
      >
        {prompt && (
          <DialogContent surface="security" scrollable showCloseButton={false}>
            <DialogTitle>{prompt.bot} · 이 도구를 쓸까요?</DialogTitle>
            <DialogDescription>
              보낼 내용을 확인하세요. 개인정보는 자동으로 가려지지 않습니다.
            </DialogDescription>
            <ToolDetails tool={prompt.tool} />
            <ToolMaterial material={prompt.material} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => answer(false)}>
                거절
              </Button>
              <Button onClick={() => answer(true)}>
                <Check />
                이번 한 번 허용
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
