import { refreshSchoolModels } from './school-model-refresh'
import { Button } from '@/components/ui/button'
import { useEffect, useState, type ComponentProps } from 'react'
import { AgentPickerModelRow } from '@/components/agent/AgentPickerModelRow'
import { NativeChatModelCombobox } from '@/components/native-chat/session/options/controls/NativeChatModelCombobox'
import { CommandGroup } from '@/components/ui/command'
import type { ModelEntry, ModelList, SchoolPrice } from '#shared/school-media'

const bounds = { minimum: ' 이상', maximum: ' 이하', approximate: ' 어림', exact: '' }

export function priceLabel(price?: SchoolPrice) {
  return price
    ? `${price.credits.toLocaleString('ko-KR', { maximumFractionDigits: 4 })} 크레딧${bounds[price.bound]}`
    : '값을 모름'
}

type Props = ComponentProps<typeof NativeChatModelCombobox>

function order(title: string) {
  switch (title) {
    case '자주 쓰는 것':
      return 0
    case '그림':
      return 2
    case '동영상':
      return 3
    case '곧 끝남':
      return 4
    default:
      return 1
  }
}

function detail(item: ModelEntry, available: boolean, waiting: boolean) {
  if (item.quoteOnly) {
    if (item.kind === 'llm') {
      return '음성 입력이나 출력이 필요해요'
    }
    return '이 프로그램에서는 아직 만들 수 없어요'
  }
  if (!available) {
    return waiting ? '선택 가능한 모델 확인 중' : '새 대화에서 확인해 주세요'
  }
  if (item.kind === 'image') {
    return '만들기 전 비용 확인'
  }
  if (item.kind === 'video') {
    return '비용만 확인'
  }
  return [item.group === '자주 쓰는 것' ? item.company : undefined, item.status]
    .filter(Boolean)
    .join(' · ')
}

export function SchoolModelPicker(props: Props) {
  const [list, setList] = useState<ModelList>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    void window.api.app.schoolModels?.({ kind: 'all', page: 0 }).then(
      (result) => {
        if (live) {
          setList(result)
        }
      },
      () => {
        if (live) {
          setFailed(true)
        }
      }
    )
    return () => {
      live = false
    }
  }, [])
  const waiting = !!list && props.choices.length <= 1 && list.rows.length > 1
  const [delayed, setDelayed] = useState(false)
  useEffect(() => {
    if (!waiting) {
      return
    }
    const first = window.setTimeout(() => refreshSchoolModels(), 1000)
    const second = window.setTimeout(() => refreshSchoolModels(), 4000)
    const message = window.setTimeout(() => setDelayed(true), 8000)
    return () => {
      window.clearTimeout(first)
      window.clearTimeout(second)
      window.clearTimeout(message)
    }
  }, [waiting])
  const choices = new Map(props.choices.map((choice) => [choice.value, choice]))
  const sections = new Map<string, ModelEntry[]>()
  for (const row of list?.rows ?? []) {
    const title = row.group ?? '기타'
    const entries = sections.get(title) ?? []
    entries.push(row)
    sections.set(title, entries)
  }
  const options: { value: string; label: string; description: string }[] = []
  const groups = [...sections]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([title, rows]) => (
      <CommandGroup key={title} heading={title}>
        {rows
          .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
          .map((row) => {
            const choice =
              choices.get(`jbai/${row.id}`) ??
              choices.get(`jbai-chat/${row.id}`) ??
              choices.get(row.id)
            const id = choice?.value ?? `inactive/${row.id}`
            const info = detail(row, !!choice, waiting && !delayed)
            options.push({
              value: id,
              label: row.label,
              description: [title, row.company, row.id, info].join(' ')
            })
            return (
              <AgentPickerModelRow
                key={id}
                value={id}
                label={row.label}
                detail={info}
                current={props.currentValue === id}
                disabled={props.readOnly || props.busy || !choice || row.quoteOnly}
                onSelect={() => {
                  if (choice && !row.quoteOnly) {
                    props.onSelect(id)
                  }
                }}
              />
            )
          })}
      </CommandGroup>
    ))
  if (!list && !failed) {
    return (
      <p role="status" className="p-3 text-sm">
        모델 목록을 확인하고 있어요.
      </p>
    )
  }
  return (
    <>
      {waiting && delayed && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted-foreground"
        >
          모델 목록을 다 받지 못했어요.
          <Button type="button" size="xs" variant="outline" onClick={() => refreshSchoolModels()}>
            다시 확인
          </Button>
        </div>
      )}
      {(failed || list?.stale) && (
        <p role="status" className="px-3 py-1.5 text-xs text-muted-foreground">
          지금은 목록을 받아오지 못해 이전 목록을 보여 드립니다.
        </p>
      )}
      <NativeChatModelCombobox
        {...props}
        choices={list ? options : props.choices}
        groupedRows={list ? groups : undefined}
        placeholder="모델 이름이나 회사 찾기"
      />
    </>
  )
}
