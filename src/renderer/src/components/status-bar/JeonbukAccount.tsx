import { refreshSchoolModels } from '@/jeonbuk-ui/school-model-refresh'
import { SchoolKeyGuide } from '@/jeonbuk-ui/SchoolKeyGuide'
import { SchoolWarning } from '@/jeonbuk-ui/SchoolWarning'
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

export function JeonbukAccount() {
  const [state, setState] = useState<JeonbukCredits>()
  const [open, setOpen] = useState(false)
  const [forget, setForget] = useState(false)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  useEffect(() => {
    const edit = () => setOpen(true)
    const remove = () => {
      setOpen(false)
      setForget(true)
    }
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
  const refresh = useCallback(async (key?: string, copyId?: string) => {
    if (pending.current) {
      return
    }
    pending.current = true
    setBusy(true)
    try {
      const next = copyId
        ? await window.api.app.confirmSchoolKey?.(copyId)
        : await window.api.app.jeonbukCredits?.(key)
      if (!next) {
        return
      }
      setState(next)
      if (next.status === 'missing' || next.status === 'invalid') {
        setOpen(true)
      }
      if ((key || copyId) && next.status === 'ready') {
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
            <DialogTitle>전북AI 연결을 끊을까요?</DialogTitle>
            <DialogDescription>
              이 컴퓨터에서 전북AI 키를 지웁니다. 작업실과 대화는 남습니다. 학교 컴퓨터를 넘겨줄 때
              눌러 주세요.
              <br />
              진행 중인 작업은 멈춥니다. 키 자체를 없애려면 전북AI 사이트에서 따로 지워 주세요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setForget(false)}>
              취소
            </Button>
            <Button disabled={busy} onClick={() => void erase()}>
              연결 끊기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="form"
          density="responsive"
          busy={busy}
          data-jb-account=""
          className="group/key max-h-[calc(100dvh-2rem)] grid-rows-[minmax(0,1fr)_auto] gap-2 p-4 has-[[aria-expanded=true]]:grid-rows-[auto_minmax(0,1fr)] [@media(max-height:22rem)]:max-h-[calc(100dvh-1rem)]"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            field.current?.focus({ preventScroll: true })
          }}
        >
          <div
            role="region"
            aria-label="자료 사용과 키 입력 안내"
            tabIndex={0}
            className="scrollbar-sleek min-h-0 space-y-2 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <DialogHeader className="gap-2">
              <DialogTitle className="flex items-center gap-2 whitespace-nowrap">
                <img src={appIcon} alt="" className="size-6" />
                {jeonbuk.name}
              </DialogTitle>
              <DialogDescription
                asChild
                className="[@media(max-height:36rem)]:group-has-[[aria-expanded=true]]/key:sr-only"
              >
                <div className="space-y-2 break-keep">
                  <SchoolWarning />
                  <p>
                    전북AI 키로 수업 자료를 만들어 보세요. 확인된 키는 이 PC의 Windows 계정으로
                    암호화해 저장합니다. 키를 바꾸면 새 키가 확인될 때까지 대화를 멈춥니다.
                  </p>
                </div>
              </DialogDescription>
            </DialogHeader>
          </div>
          <form
            className="grid gap-2 has-[[aria-expanded=true]]:min-h-0 has-[[aria-expanded=true]]:grid-rows-[auto_minmax(0,1fr)_auto_auto]"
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
            <label className="grid items-center gap-2 text-sm [@media(max-height:22rem)]:grid-cols-[auto_minmax(0,1fr)]">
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
            {open && <SchoolKeyGuide busy={busy} confirm={(id) => refresh(undefined, id)} />}
            <p className="text-sm text-muted-foreground" role="status">
              {state?.status === 'missing' ? '입력한 키는 화면에 점으로 표시됩니다.' : label}
            </p>
            <DialogFooter className="mt-0">
              {state?.status === 'ready' && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setOpen(false)
                    setForget(true)
                  }}
                >
                  연결 끊기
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
