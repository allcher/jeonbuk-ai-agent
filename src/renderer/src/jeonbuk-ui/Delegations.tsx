import { useEffect, useState } from 'react'
import { Check, CircleDashed, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { school, messageOf } from './use-school-folders'

export function Delegations({ noticesOnly = false }: { noticesOnly?: boolean } = {}) {
  const [items, setItems] = useState<SchoolDesk['delegations']>()
  useEffect(() => {
    let live = true
    let timer: number
    function schedule(wait: number) {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, wait)
    }
    async function refresh() {
      let pending = false
      try {
        const next = await school({ action: 'delegations', notify: true })
        if (live) {
          pending = !!next.delegations?.some((item) => item.pending)
          if (!noticesOnly) {
            setItems(next.delegations)
          }
          for (const item of next.delegations ?? []) {
            if (next.notifications?.includes(item.id)) {
              toast(
                `${item.name}봇이 ${item.state === 'done' ? '부탁을 마쳤어요.' : '부탁을 끝내지 못했어요.'}`,
                noticesOnly
                  ? { description: item.notice, duration: 12000, closeButton: true }
                  : undefined
              )
            }
          }
        }
      } catch {
        if (live) {
          setItems(undefined)
        }
      } finally {
        if (live && (!noticesOnly || pending)) {
          schedule(1600)
        }
      }
    }
    const off = noticesOnly ? window.api.app.onSchoolFilesChanged?.(() => schedule(0)) : undefined
    schedule(0)
    return () => {
      live = false
      off?.()
      window.clearTimeout(timer)
    }
  }, [noticesOnly])
  if (noticesOnly || !items?.length) {
    return null
  }
  return (
    <div
      role="status"
      className="max-h-28 shrink-0 overflow-auto border-t bg-muted px-3 py-1 text-sm"
    >
      {items.map((item) => {
        const Icon =
          item.state === 'working' ? CircleDashed : item.state === 'done' ? Check : TriangleAlert
        return (
          <div key={item.id} className="flex items-center gap-2">
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              {item.name}봇
              {item.state === 'working'
                ? '에게 맡겼습니다 · 하는 중'
                : item.state === 'done'
                  ? ' · 끝남'
                  : item.state === 'failed'
                    ? ' · 실패'
                    : ' · 중단'}
              {item.notice && !item.pending && <span className="ml-2">{item.notice}</span>}
            </span>
            {item.state === 'done' && item.file && (
              <Button
                variant="outline"
                size="xs"
                title={item.file}
                onClick={() => {
                  void school({ action: 'openResult', id: item.id }).catch((e) =>
                    toast.error(messageOf(e))
                  )
                }}
              >
                결과 열기
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
