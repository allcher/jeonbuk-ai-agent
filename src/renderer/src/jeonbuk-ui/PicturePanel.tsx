import { useEffect, useRef, useState } from 'react'
import { Image, LoaderCircle } from 'lucide-react'
import type { PictureState, PictureRequest } from '#shared/school-media'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { priceLabel } from './SchoolModelPicker'
import { creditText } from '@/components/status-bar/CreditLine'

export function PicturePanel() {
  const [state, setState] = useState<PictureState>()
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<{ id: string; url: string }>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    const api = window.api.app
    const receive = (next: PictureState) => {
      setState(next)
      setNotice('')
      if (next.pending) {
        setOpen(true)
        setPreview(undefined)
      }
    }
    let connected = false
    const off = api.onSchoolPicture?.(receive)
    const credit = api.onCreditReading?.((reading) => {
      if (!reading.last) {
        connected = false
        setState(undefined)
        setPreview(undefined)
        setOpen(false)
      } else if (!connected) {
        connected = true
        void api.schoolPicture?.({ action: 'list' }).then(
          (next) => {
            if (connected) {
              receive(next)
            }
          },
          () => {
            connected = false
          }
        )
      }
    })
    return () => {
      connected = false
      off?.()
      credit?.()
    }
  }, [])
  const pending = state?.pending
  const selected = state?.records.find((entry) => entry.id === preview?.id)
  async function run(input: PictureRequest) {
    if (lock.current) {
      return
    }
    lock.current = true
    setBusy(true)
    setNotice('')
    try {
      const result = await window.api.app.schoolPicture?.(input)
      if (!result) {
        throw new Error('그림 기록을 읽을 수 없습니다.')
      }
      if (input.action === 'preview' && result.image) {
        setPreview({ id: input.id, url: result.image })
      } else if (input.action === 'undo') {
        setPreview(undefined)
      }
      if (input.action !== 'answer') {
        setState(result)
      }
      if (input.action === 'answer' && (!input.allow || pending?.direct)) {
        setOpen(false)
      }
    } catch {
      setNotice('그림을 확인하지 못했습니다. 파일을 옮기거나 고쳤는지 확인해 주세요.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const answer = (allow: boolean) =>
    pending && void run({ action: 'answer', id: pending.id, allow })
  if (!state) {
    return null
  }
  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        onClick={() => {
          setOpen(true)
          void run({ action: 'list' })
        }}
      >
        {state.busy ? <LoaderCircle className="animate-spin" /> : <Image />}
        {state.pending
          ? '그림 확인'
          : state.busy
            ? '그림 준비 중'
            : state.paused
              ? '그림 이어 받기'
              : '그림 기록'}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && pending) {
            answer(false)
          } else {
            setOpen(next)
          }
        }}
      >
        <DialogContent size="form">
          <DialogHeader>
            <DialogTitle>{pending ? '이 그림을 만들까요?' : '그림 기록'}</DialogTitle>
            <DialogDescription>
              {pending
                ? '전북AI에 아래 설명을 보냅니다. 한 번 만들면 크레딧이 차감됩니다.'
                : '직접 고친 파일은 되돌릴 때 지우지 않습니다. 쓴 크레딧은 돌아오지 않습니다.'}
            </DialogDescription>
          </DialogHeader>
          {pending ? (
            <>
              <div className="grid gap-2 text-sm">
                <p className="break-words">
                  {pending.folder} · {pending.model} · {pending.size}
                </p>
                <p className="max-h-36 overflow-y-auto rounded-md bg-muted p-3 break-words">
                  {pending.prompt}
                </p>
                <p className="font-semibold">예상 {priceLabel(pending.price)}</p>
                <p>
                  남은 크레딧{' '}
                  {pending.remaining === undefined ? '확인 못 함' : creditText(pending.remaining)}
                </p>
                {!pending.canCreate && (
                  <p role="alert">값이나 잔액을 확인할 수 없거나 잔액이 부족해 만들 수 없습니다.</p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => answer(false)}>
                  만들지 않기
                </Button>
                <Button disabled={busy || !pending.canCreate} onClick={() => answer(true)}>
                  그림 한 장 만들기
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              {state.message && (
                <p role="status" className="text-sm">
                  {state.message}
                </p>
              )}
              {state.paused && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run({ action: 'resume' })}
                >
                  결과만 다시 확인
                </Button>
              )}
              {preview && selected && (
                <img
                  alt={selected.name}
                  src={preview.url}
                  className="mx-auto max-h-[32vh] max-w-full rounded-md object-contain"
                />
              )}
              <div className="grid max-h-[30vh] gap-2 overflow-y-auto text-sm">
                {!state.records.length && !state.busy && (
                  <p>폴더봇에게 그림을 부탁하면 여기에서 볼 수 있습니다.</p>
                )}
                {state.records.map((item) => (
                  <div key={item.id} className="grid gap-1 rounded-md border p-2">
                    <p className="break-words">
                      {item.folder} · {item.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {item.model} ·{' '}
                      {item.cost === undefined
                        ? '차감액 미확인'
                        : priceLabel({ credits: item.cost, bound: 'exact' })}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void run({ action: 'preview', id: item.id })}
                      >
                        그림 보기
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void run({ action: 'undo', id: item.id })}
                      >
                        그림 만들기 되돌리기
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {notice && (
            <p role="alert" className="text-sm">
              {notice}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
