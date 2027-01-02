import { useEffect, useState } from 'react'
import { LessonButtons } from '@/jeonbuk-ui/LessonButtons'
import { jeonbukUI } from '@/jeonbuk-ui/mode'
import { Button } from '@/components/ui/button'
import { ignoreHeldKey } from '@/components/ui/held-key-guard'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import type { SchoolFolderState, SchoolChange } from '#shared/jeonbuk'

export function SchoolFolderDialog({ approvalsOnly = false }: { approvalsOnly?: boolean }) {
  const [state, setState] = useState<SchoolFolderState>()
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [change, setChange] = useState<SchoolChange | null>(null)
  const deleting = jeonbukUI && change?.action === 'delete'
  useEffect(() => window.api.app.onSchoolChange?.(setChange), [])
  async function run(
    mode: 'choose' | 'status' | 'undo' | 'allow' | 'deny' | 'restore',
    input?: string
  ) {
    if (busy) {
      return
    }
    setBusy(true)
    setNotice('')
    try {
      const next = await window.api.app.schoolFolder?.(mode, input)
      setState(next)
      if (!next?.root) {
        setOpen(true)
      } else if (mode === 'undo' || mode === 'restore') {
        setNotice('원래 자리로 되돌렸습니다.')
      }
    } catch (error) {
      setNotice(
        error instanceof Error
          ? (error.message.split('Error: ').at(-1) ?? '폴더를 확인해 주세요.')
          : '폴더를 확인해 주세요.'
      )
      setOpen(true)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    let live = true
    void window.api.app
      .schoolFolder?.('status')
      .then((next) => {
        if (!live) {
          return
        }
        setState(next)
        window.dispatchEvent(new Event('school-ready'))
      })
      .catch(() => {
        if (live) {
          setNotice('폴더 보호 검사를 확인해 주세요.')
        }
      })
    return () => {
      live = false
    }
  }, [])
  return (
    <>
      {!approvalsOnly && (
        <button
          type="button"
          className="shrink-0 rounded px-1 hover:bg-accent"
          onClick={() => {
            setOpen(true)
            void run('status')
          }}
        >
          작업 폴더
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="form" busy={busy}>
          <DialogHeader>
            <DialogTitle>작업 폴더</DialogTitle>
            <DialogDescription>
              봇은 이 폴더 안의 문서만 정리합니다. 명령 실행은 꺼 두었습니다.
            </DialogDescription>
          </DialogHeader>
          {!state?.root && (
            <p className="text-sm">왼쪽 목록에서 작업할 폴더를 추가하거나 선택해 주세요.</p>
          )}
          {state?.root && (
            <>
              <div className="grid max-h-80 gap-1 overflow-auto text-sm">
                {[state.category ?? '작업 폴더'].map((category) => (
                  <div key={category} className="grid gap-1">
                    <strong>{category}</strong>
                    <span className="flex flex-wrap gap-x-2 text-muted-foreground">
                      {state.files
                        .filter((f) => f.category === category)
                        .map(({ name }) =>
                          /\.html$/i.test(name) ? (
                            <span key={name}>
                              {name} <LessonButtons category={category} name={name} />
                            </span>
                          ) : (
                            <span key={name}>{name}</span>
                          )
                        )}
                      {!state.files.some((f) => f.category === category) && '비어 있음'}
                    </span>
                  </div>
                ))}
              </div>
              {state.change && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run('restore', state.change?.id)}
                >
                  {state.change.name}{' '}
                  {{ delete: '삭제', replace: '수정', move: '이동' }[state.change.action]} 되돌리기
                </Button>
              )}

              <div className="flex gap-2">
                <Button variant="outline" disabled={busy} onClick={() => void run('status')}>
                  새로고침
                </Button>

                <Button disabled={busy} onClick={() => setOpen(false)}>
                  닫기
                </Button>
              </div>
            </>
          )}
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!change}
        onOpenChange={(visible) => {
          if (!visible && change) {
            void run('deny', change.id)
          }
        }}
      >
        <DialogContent size="form" busy={busy} initialFocus={deleting ? 'cancel' : undefined}>
          <DialogHeader>
            <DialogTitle className="break-words">
              {change?.action === 'move'
                ? '파일을 옮길까요?'
                : deleting
                  ? `'${change.name}'를 지울까요?`
                  : change?.action === 'delete'
                    ? `‘${change.name}’ 파일을 지울까요?`
                    : change && !change.hwpxScope && !change.after?.trim()
                      ? `‘${change.name}’의 내용을 모두 비울까요?`
                      : `‘${change?.name}’의 기존 내용을 바꿀까요?`}
            </DialogTitle>
            <DialogDescription>
              {deleting ? (
                '따로 보관해 두니 되돌릴 수 있습니다.'
              ) : (
                <>
                  {change?.category} · {change?.name} — 예를 누르면 바로 적용됩니다. 이전 파일은
                  보관해 되돌릴 수 있습니다.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 overflow-auto text-sm">
            {change?.hwpxScope && (
              <p className="mb-2 whitespace-pre-wrap break-words">{change.hwpxScope}</p>
            )}
            <strong>{change?.action === 'move' ? '파일과 옮길 곳' : '현재 내용'}</strong>
            <pre className="whitespace-pre-wrap break-all">{change?.before}</pre>
            {change?.action === 'replace' && (
              <>
                <strong>
                  {change.hwpxScope
                    ? '고친 뒤'
                    : /\.hwpx$/i.test(change.name)
                      ? '새 한글 문서로 바꾸면 원래 글꼴, 그림, 표 모양이 사라집니다. 다른 이름으로 저장하면 원본을 유지할 수 있습니다.'
                      : '새 내용 (UTF-8)'}
                </strong>
                <pre className="whitespace-pre-wrap break-all">
                  {change.hwpxScope && !change.after ? '지움' : change.after}
                </pre>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              data-dialog-cancel={deleting || undefined}
              disabled={busy}
              variant="outline"
              onClick={() => void run('deny', change?.id)}
            >
              {deleting ? '그만두기' : '아니요'}
            </Button>
            <Button
              disabled={busy}
              onKeyDown={deleting ? ignoreHeldKey<HTMLButtonElement>(undefined) : undefined}
              onClick={() => void run('allow', change?.id)}
            >
              {deleting ? '지우기' : '예'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
