import { refreshSchoolModels } from '@/jeonbuk-ui/school-model-refresh'
import { SchoolKeyGuide } from '@/jeonbuk-ui/SchoolKeyGuide'
import appIcon from '../../../../../resources/icon.png?url'
import scenes from '../../../../shared/jeonbuk-scenes.json'
import { SortingResultButton } from '@/jeonbuk-ui/SortingCard'
import { Delegations } from '@/jeonbuk-ui/Delegations'
import { Intake } from '@/jeonbuk-ui/Intake'
import { jeonbukUI } from '@/jeonbuk-ui/mode'
import { SchoolFolderDialog } from './SchoolFolderDialog'
import { CreditLine } from './CreditLine'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { accountMessages, jeonbuk, type JeonbukCredits } from '#shared/jeonbuk'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export const schoolWarning =
  '지어낸 자료로만 써 주세요. 학생 이름이나 번호가 든 자료는 아직 넣지 마세요.'

export function JeonbukAccount() {
  const [state, setState] = useState<JeonbukCredits>()
  const [open, setOpen] = useState(false)
  const [forget, setForget] = useState(false)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  useEffect(() => {
    const edit = () => setOpen(true)
    const remove = () => setForget(true)
    const off = window.api.app.onSchoolAccount?.((next) => {
      setState(next)
      if (next.status === 'invalid') {
        setOpen(true)
      }
    })
    window.addEventListener('school-key-edit', edit)
    window.addEventListener('school-key-forget', remove)
    return () => {
      off?.()
      window.removeEventListener('school-key-edit', edit)
      window.removeEventListener('school-key-forget', remove)
    }
  }, [])
  async function erase() {
    if (pending.current) {
      return
    }
    pending.current = true
    setBusy(true)
    try {
      const next = await window.api.app.forgetSchoolKey?.()
      setState(next ?? { status: 'storage' })
    } catch {
      setState({ status: 'storage' })
    } finally {
      setForget(false)
      setOpen(true)
      setBusy(false)
      pending.current = false
    }
  }
  const refresh = useCallback(async (key?: string) => {
    if (pending.current) {
      return
    }
    pending.current = true
    setBusy(true)
    try {
      const next = await window.api.app.jeonbukCredits?.(key)
      if (!next) {
        return
      }
      setState(next)
      if (next.status === 'missing' || next.status === 'invalid') {
        setOpen(true)
      }
      if (key && next.status === 'ready') {
        refreshSchoolModels(true)
        setOpen(false)
      }
    } catch {
      setState({ status: 'storage' })
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refresh()
      }
    }, 120000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const label = !state
    ? '잔액 확인 중'
    : state.status === 'ready'
      ? state.remaining <= 0
        ? accountMessages.empty
        : `${state.remaining.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} 크레딧`
      : accountMessages[state.status]

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <button
        type="button"
        className="truncate rounded px-1 hover:bg-accent"
        onClick={() => setOpen(true)}
      >
        <CreditLine state={state} label={label} />
      </button>
      <button
        type="button"
        className="rounded p-1 hover:bg-accent"
        aria-label="잔액 새로고침"
        disabled={busy}
        onClick={() => void refresh()}
      >
        <RefreshCw className={busy ? 'size-3 animate-spin' : 'size-3'} />
      </button>
      {jeonbukUI && state && !['missing', 'invalid', 'storage'].includes(state.status) && (
        <SchoolFolderDialog approvalsOnly key={state.status === 'ready' ? 'ready' : 'waiting'} />
      )}
      {jeonbukUI && scenes.assistant && state?.status === 'ready' && <Delegations noticesOnly />}
      {state?.status === 'ready' &&
        (jeonbukUI ? scenes.sort && <SortingResultButton /> : <Intake />)}
      <Dialog open={forget} onOpenChange={setForget}>
        <DialogContent size="confirm" busy={busy}>
          <DialogHeader>
            <DialogTitle>이 컴퓨터에서 키를 지울까요?</DialogTitle>
            <DialogDescription>
              진행 중인 작업을 멈추고 이 컴퓨터에 저장한 키를 지웁니다. 대화와 폴더는 남습니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setForget(false)}>
              취소
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void erase()}>
              키 지우기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="form" scrollable busy={busy} data-jb-account="">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <img src={appIcon} alt="" className="size-6" />
              {jeonbuk.name}
            </DialogTitle>
            <DialogDescription>
              <strong className="mb-2 block text-foreground">{schoolWarning}</strong>
              전북AI 키로 수업 자료를 만들어 보세요. 확인된 키는 이 PC의 Windows 계정으로 암호화해
              저장합니다. 키를 바꾸면 새 키가 확인될 때까지 대화를 멈춥니다.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              const key = field.current?.value.trim()
              if (!key || busy) {
                return
              }
              if (field.current) {
                field.current.value = ''
              }
              void refresh(key)
            }}
          >
            <label className="grid gap-2 text-sm">
              전북AI API 키
              <Input
                ref={field}
                type="password"
                autoComplete="off"
                spellCheck={false}
                required
                maxLength={4096}
                placeholder="키를 붙여 넣으세요"
              />
            </label>
            <SchoolKeyGuide />
            <p className="text-sm text-muted-foreground" role="status">
              {state?.status === 'missing' ? '입력한 키는 화면에 점으로 표시됩니다.' : label}
            </p>
            <DialogFooter>
              {state?.status === 'ready' && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setOpen(false)
                    setForget(true)
                  }}
                >
                  키 지우기
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                닫기
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? '확인 중' : '확인하고 저장'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
