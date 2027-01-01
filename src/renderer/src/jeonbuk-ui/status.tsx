import { Check, CircleDashed, Pause, TriangleAlert } from 'lucide-react'
import { AgentStateDot as OriginalDot } from '@/components/agent/status/AgentStateDot'
import { StepIcon as OriginalStep } from '@/components/worktree-creation/WorktreeSetupSteps'
import { jeonbukUI } from './mode'

function TabState({ state }: React.ComponentProps<typeof OriginalDot>) {
  const running = state === 'working' || state === 'monitoring'
  const stopped = state === 'interrupted' || state === 'idle'
  const ok = state === 'done'
  const attention = !running && !stopped && !ok
  const Icon = running ? CircleDashed : stopped ? Pause : ok ? Check : TriangleAlert
  const label = running
    ? '하는 중'
    : stopped
      ? '멈춤'
      : ok
        ? '완료'
        : state === 'permission'
          ? '허락 필요'
          : state === 'failed'
            ? '실패'
            : '확인 필요'
  return (
    <span
      className="jb-state inline-flex shrink-0 items-center gap-1"
      data-warning={attention || undefined}
      role="img"
      aria-label={label}
    >
      <Icon className="size-3.5" aria-hidden />
      <span className="hidden whitespace-nowrap [[data-tab-hover-card]_&]:inline">{label}</span>
    </span>
  )
}

function SetupStep({ state }: React.ComponentProps<typeof OriginalStep>) {
  return state === 'failed' ? (
    <TriangleAlert className="jb-alert size-3.5" aria-label="주의" />
  ) : (
    <OriginalStep state={state} />
  )
}

export const AgentStateDot = jeonbukUI ? TabState : OriginalDot
export const StepIcon = jeonbukUI ? SetupStep : OriginalStep
