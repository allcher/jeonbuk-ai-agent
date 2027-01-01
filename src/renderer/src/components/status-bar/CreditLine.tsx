import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useListNames } from '@/jeonbuk-ui/workroom-files'
import { schoolBotName } from '@/jeonbuk-ui/bot-name'
import { jeonbuk, type CreditReading, type JeonbukCredits } from '#shared/jeonbuk'

export function creditText(n: number): string {
  return n.toLocaleString('ko-KR', { maximumFractionDigits: n < 1 ? 4 : 2 })
}

function amount(value: number, estimated: boolean, unknown: boolean) {
  if (unknown && !value) {
    return '확인 중'
  }
  return `${creditText(value)}${estimated ? ' 어림' : ''}${unknown ? ' 외 일부 미확인' : ''}`
}

export function CreditLine({ state, label }: { state?: JeonbukCredits; label: string }) {
  const [reading, setReading] = useState<CreditReading>()
  useEffect(() => window.api.app.onCreditReading?.(setReading), [])
  const names = useListNames()
  const last = reading?.last
  if (!state || !reading || !last || ['invalid', 'missing', 'storage'].includes(state.status)) {
    return (
      <span className="flex items-center gap-1" title={`${jeonbuk.name} · ${label}`}>
        <span className="shrink-0">{jeonbuk.name}</span>
        <span className="truncate">· {label}</span>
      </span>
    )
  }
  const { bots, active } = reading
  const stale = reading.failed || state.status === 'offline' || state.status === 'unavailable'
  const left = state.status === 'empty' ? 0 : last.remaining
  const time = new Date(last.at).toLocaleTimeString('ko-KR')
  const low = left <= 100
  const total = amount(
    bots.reduce((sum, b) => sum + b.amount, 0),
    bots.some((b) => b.estimated),
    bots.some((b) => b.unknown)
  )
  const byBot = bots
    .map(
      (b) =>
        `${schoolBotName(names.get(b.id) ?? b.name, b.name)} ${amount(b.amount, b.estimated, b.unknown)}`
    )
    .join(' · ')
  return (
    <span role="status" title={`마지막 확인 ${time}\n${byBot}`}>
      {low && (
        <span className="font-semibold text-[var(--status-warning-text)]">
          <TriangleAlert className="mr-1 inline size-4" aria-hidden />
          {left <= 0 ? '잔액 없음' : '잔액 적음'} ·{' '}
        </span>
      )}
      {stale ? `연결 안 됨 · ${time} 확인 ` : '남은 크레딧 '}
      {creditText(left)}
      {bots.length > 0 && (
        <>
          {' '}
          · 이번 {active ? '사용 중 ' : '사용 '}
          {total === '확인 중' && !active ? '확인 못 함' : total}
        </>
      )}
      {bots.length > 1 && <> · {byBot}</>}
    </span>
  )
}
